import assert from 'node:assert/strict';
import test from 'node:test';

import type {
  ScientificSourceManifestV1,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-scientific-source-v1-contracts';

import {
  InMemoryExperimentFoundationExecutionV2Repository,
} from '../repositories/in-memory-experiment-foundation-execution-v2-repository.js';
import { ExperimentFoundationHfJobsTransportV1 } from './experiment-foundation-hf-jobs-transport-v1.js';
import { HfJobsHttpFake } from '../test-support/experiment-foundation-hf-jobs-http-fake.js';
import { createHfJobsExecutionFixture, issueHfJobsTestAuthorization } from './experiment-foundation-hf-jobs-v1-test-fixture.js';
import {
  createProviderCommandV2Record,
  ExperimentFoundationExecutionV2Service,
} from './experiment-foundation-execution-v2-service.js';
import { AppError } from '../errors/app-error.js';
import {
  ExperimentFoundationRealProviderCommandV2Worker,
} from './experiment-foundation-real-provider-command-v2-worker.js';
import {
  ExperimentFoundationScientificSourcePreparationErrorV1,
  type ExperimentFoundationScientificSourcePreparationInputV1,
} from './experiment-foundation-scientific-source-v1-service.js';
import {
  ExperimentFoundationRealProviderIntakeV2Error,
  ExperimentFoundationRealProviderIntakeV2Service,
} from './experiment-foundation-real-provider-intake-v2-service.js';
import {
  REAL_PROVIDER_TEST_NOW,
} from './experiment-foundation-real-provider-v2-test-fixture.js';

test('M7-04 control drain capability-off claims nothing and performs no provider call', async () => {
  const harness = await createHarness();
  const before = harness.repository.snapshot();
  const worker = harness.worker({ controlDrainEnabled: () => false });

  assert.deepEqual(await worker.runOnce(), {
    claimed_count: 0, completed_count: 0, released_count: 0, terminal_count: 0,
  });
  assert.deepEqual(harness.repository.snapshot(), before);
  assert.equal(harness.client.createCount, 0);
  assert.equal(harness.client.listCount, 0);
});

test('M7-06/10 real worker converges two exact cells through durable collection manifests', async () => {
  const harness = await createHarness();
  const worker = harness.worker();

  assert.deepEqual(await worker.runOnce(), {
    claimed_count: 2, completed_count: 2, released_count: 0, terminal_count: 0,
  });
  assert.equal(harness.client.createCount, 2);
  for (const job of harness.client.jobs.values()) job.stage = 'COMPLETED';
  assert.equal((await worker.runOnce()).completed_count, 2);
  assert.equal((await worker.runOnce()).completed_count, 2);

  const snapshot = harness.repository.snapshot();
  assert.ok(snapshot.attempts.every((attempt) => (
    attempt.lifecycle_state === 'succeeded'
    && attempt.terminal_reason_code === 'real_provider_succeeded'
    && attempt.external_job_ref_type === 'hf_jobs_job'
  )));
  assert.equal(snapshot.collections.length, 2);
  assert.ok(snapshot.collections.every((collection) => collection.collection_state === 'collected'));
  assert.equal(snapshot.outputs.length, 2);
  assert.ok(snapshot.outputs.every((output) => (
    output.output_kind === 'real_provider_result_envelope'
    && output.output_class === 'diagnostic_only'
    && 'redacted_locator' in output.redacted_manifest
    && String(output.redacted_manifest.redacted_locator).startsWith('result-manifest://sha256:')
  )));
  assert.equal(JSON.stringify(snapshot).includes('workspace-secret-ref'), false);
});

test('P1 collection atomically appends a sealed scientific source after diagnostics', async () => {
  const harness = await createHarness();
  const worker = harness.worker({
    scientificSourcePreparationService: {
      prepare: async (input) => ({
        status: 'sealed' as const,
        source_output_id: `scientific_source_${input.collection_attempt_id}`,
        source_output_hash: testHash('2'),
        manifest: sourceManifestForWorker(input),
      }),
    },
  });
  await worker.runOnce();
  for (const job of harness.client.jobs.values()) job.stage = 'COMPLETED';
  await worker.runOnce();
  await worker.runOnce();

  const snapshot = harness.repository.snapshot();
  assert.equal(snapshot.outputs.length, 4);
  for (const collection of snapshot.collections) {
    const outputs = snapshot.outputs
      .filter((output) => output.collection_attempt_id === collection.id)
      .sort((left, right) => left.ordinal - right.ordinal);
    assert.deepEqual(
      outputs.map((output) => [output.ordinal, output.output_class, output.output_kind]),
      [
        [1, 'diagnostic_only', 'real_provider_result_envelope'],
        [2, 'scientific_source', 'scientific_result_manifest'],
      ],
    );
  }
});

test('P1 failed scientific collection terminalizes without assigning a collected timestamp', async () => {
  const harness = await createHarness();
  const worker = harness.worker({
    scientificSourcePreparationService: {
      prepare: async () => {
        throw new ExperimentFoundationScientificSourcePreparationErrorV1(
          'SCIENTIFIC_SOURCE_PREPARATION_FAILED',
          false,
          'Synthetic deterministic preparation failure.',
        );
      },
    },
  });
  await worker.runOnce();
  for (const job of harness.client.jobs.values()) job.stage = 'COMPLETED';
  await worker.runOnce();
  const failed = await worker.runOnce();

  assert.equal(failed.terminal_count, 2);
  const snapshot = harness.repository.snapshot();
  assert.ok(snapshot.collections.every((collection) => (
    collection.collection_state === 'failed'
    && collection.terminal_at === null
  )));
  assert.ok(snapshot.commands
    .filter((command) => command.operation === 'collect')
    .every((command) => (
      command.state === 'terminal'
      && command.last_error_code === 'SCIENTIFIC_SOURCE_PREPARATION_FAILED'
      && command.lease_owner === null
    )));
});

test('QR-2 production-default worker ids are deterministic and distinct across cells and sequences', async () => {
  const [left, right] = await Promise.all([createHarness(), createHarness()]);
  const leftWorker = left.worker({ idGenerator: undefined });
  const rightWorker = right.worker({ idGenerator: undefined });

  await Promise.all([leftWorker.runOnce(), rightWorker.runOnce()]);
  for (const job of left.client.jobs.values()) job.stage = 'COMPLETED';
  for (const job of right.client.jobs.values()) job.stage = 'COMPLETED';
  await Promise.all([leftWorker.runOnce(), rightWorker.runOnce()]);
  await Promise.all([leftWorker.runOnce(), rightWorker.runOnce()]);

  const leftSnapshot = left.repository.snapshot();
  const rightSnapshot = right.repository.snapshot();
  const projectWorkerAuthority = (snapshot: typeof leftSnapshot) => ({
    events: snapshot.events
      .filter((event) => event.event_sequence > 1)
      .map((event) => ({
        id: event.id,
        execution_attempt_id: event.execution_attempt_id,
        event_sequence: event.event_sequence,
        event_hash: event.event_hash,
      })),
    commands: snapshot.commands
      .filter((command) => command.command_sequence > 1)
      .map((command) => ({
        id: command.id,
        execution_attempt_id: command.execution_attempt_id,
        command_sequence: command.command_sequence,
        command_hash: command.command_hash,
      })),
    collections: snapshot.collections.map((collection) => ({
      id: collection.id,
      execution_attempt_id: collection.execution_attempt_id,
      request_hash: collection.request_hash,
    })),
  });
  const authority = projectWorkerAuthority(leftSnapshot);

  assert.deepEqual(authority, projectWorkerAuthority(rightSnapshot));
  assert.equal(new Set(authority.events.map(({ id }) => id)).size, authority.events.length);
  assert.equal(new Set(authority.commands.map(({ id }) => id)).size, authority.commands.length);
  assert.equal(
    new Set(authority.collections.map(({ id }) => id)).size,
    authority.collections.length,
  );
  assert.ok(authority.events.every(
    ({ id }) => /^ef_v2_real_event_[a-f0-9]{40}$/.test(id),
  ));
  assert.ok(authority.commands.every(
    ({ id }) => /^ef_v2_real_command_[a-f0-9]{40}$/.test(id),
  ));
  assert.ok(authority.collections.every(
    ({ id }) => /^ef_v2_real_collection_[a-f0-9]{40}$/.test(id),
  ));
  assert.ok(leftSnapshot.attempts.every((attempt) => (
    new Set(authority.events
      .filter((event) => event.execution_attempt_id === attempt.id)
      .map((event) => event.id)).size > 1
  )));
});

test('M7-07 accepted-response loss retries discovery only and never issues a second HF create', async () => {
  let clock = REAL_PROVIDER_TEST_NOW;
  const harness = await createHarness({ now: () => clock });
  harness.client.loseCreateResponse = true;
  harness.client.visibleAfterListCount = Number.MAX_SAFE_INTEGER;
  const worker = harness.worker({ now: () => clock, maximumCommandAttempts: 3 });

  const first = await worker.runOnce();
  assert.deepEqual(first, {
    claimed_count: 2, completed_count: 0, released_count: 2, terminal_count: 0,
  });
  assert.equal(harness.client.createCount, 2);

  harness.client.visibleAfterListCount = 0;
  clock = '2026-07-23T00:00:10.000Z';
  const recovered = await worker.runOnce();
  assert.equal(recovered.completed_count, 2);
  assert.equal(harness.client.createCount, 2);
  assert.ok(harness.repository.snapshot().attempts.every(
    (attempt) => attempt.lifecycle_state === 'submitted',
  ));
});

test('M7-09 wall-clock watchdog timeout verifies HF cancel cleanup before failing Attempt', async () => {
  let clock = REAL_PROVIDER_TEST_NOW;
  const harness = await createHarness({ now: () => clock });
  harness.client.initialStatus = 'RUNNING';
  // maximumCommandAttempts=1 must NOT time a healthy job out: the watchdog is
  // wall-clock against the frozen TaskSpec timeout_seconds, not a poll count.
  const worker = harness.worker({
    now: () => clock,
    maximumCommandAttempts: 1,
    watchdogGraceMs: 0,
  });

  assert.equal((await worker.runOnce()).completed_count, 2);
  clock = '2026-07-23T00:05:00.000Z';
  const healthy = await worker.runOnce();
  assert.equal(healthy.released_count, 2);
  assert.equal(healthy.terminal_count, 0);
  assert.equal(harness.client.stopCount, 0);

  clock = '2026-07-23T00:10:00.001Z';
  const timeout = await worker.runOnce();
  assert.equal(timeout.terminal_count, 2);
  assert.equal(harness.client.stopCount, 2);
  assert.ok(harness.repository.snapshot().attempts.every((attempt) => (
    attempt.lifecycle_state === 'failed'
    && attempt.terminal_reason_code === 'real_provider_timeout'
  )));
});

test('QR-3 cancel racing a Succeeded provider job defers convergence to the pending reconcile', async () => {
  const harness = await createHarness();
  const worker = harness.worker();

  assert.equal((await worker.runOnce()).completed_count, 2);
  for (const job of harness.client.jobs.values()) job.stage = 'COMPLETED';

  for (const attempt of harness.repository.snapshot().attempts) {
    const commands = await harness.repository.listAttemptCommands(attempt.id);
    await harness.repository.enqueueControlCommand({
      attempt_id: attempt.id,
      expected_attempt_state_version: attempt.state_version,
      command: createProviderCommandV2Record({
        id: `cancel-${attempt.id}`,
        attempt,
        sequence: Math.max(...commands.map((command) => command.command_sequence)) + 1,
        operation: 'cancel',
        providerIdempotencyKey: `${attempt.id}:cancel:race-test`,
        externalJobRef: attempt.external_job_ref,
        collectionAttemptId: null,
        cancellationReason: 'operator_cancelled',
        now: REAL_PROVIDER_TEST_NOW,
      }),
    });
  }

  // One pass claims both cancels (priority) and both reconciles: the cancels
  // terminalize as state conflicts without HF cancel, the reconciles freeze
  // success and prepare collection.
  const race = await worker.runOnce();
  assert.equal(race.terminal_count, 2);
  assert.equal(race.completed_count, 2);
  assert.equal(harness.client.stopCount, 0);
  assert.equal((await worker.runOnce()).completed_count, 2);

  const snapshot = harness.repository.snapshot();
  assert.ok(snapshot.attempts.every((attempt) => (
    attempt.lifecycle_state === 'succeeded'
    && attempt.terminal_reason_code === 'real_provider_succeeded'
  )));
  assert.ok(snapshot.collections.every(
    (collection) => collection.collection_state === 'collected',
  ));
});

test('QR-3 a retryable transport error beyond the attempt cap releases inside the watchdog deadline', async () => {
  let clock = REAL_PROVIDER_TEST_NOW;
  const harness = await createHarness({ now: () => clock });
  harness.client.initialStatus = 'RUNNING';
  const worker = harness.worker({
    now: () => clock,
    maximumCommandAttempts: 1,
    watchdogGraceMs: 0,
  });

  assert.equal((await worker.runOnce()).completed_count, 2);
  harness.client.failGetJobBodies = 2;
  clock = '2026-07-23T00:05:00.000Z';
  const flaky = await worker.runOnce();
  assert.equal(flaky.released_count, 2);
  assert.equal(flaky.terminal_count, 0);

  for (const job of harness.client.jobs.values()) job.stage = 'COMPLETED';
  clock = '2026-07-23T00:06:30.000Z';
  assert.equal((await worker.runOnce()).completed_count, 2);
  assert.ok(harness.repository.snapshot().attempts.every(
    (attempt) => attempt.lifecycle_state === 'succeeded',
  ));
});

test('M7-14 disabling intake does not stop the control drain for already committed commands', async () => {
  const harness = await createHarness();
  const disabledIntake = new ExperimentFoundationRealProviderIntakeV2Service({
    repository: harness.repository,
    authorizationRepository: harness.repository.authorizationRepository,
    priceSource: async () => 167,
    cycleClosureLookup: { isCycleClosed: async () => false },
    executionBundleResolver: {
      resolveActiveReadyExact: async () => ({ revision: harness.fixture.bundle }),
    },
    profileResolver: async () => harness.fixture.profile,
    intakeEnabled: () => false,
  });

  await assert.rejects(
    disabledIntake.start(harness.fixture.prerequisite.run.run_id, 'disabled-new-intake'),
    (error: unknown) => (
      error instanceof Error
      && 'reasonCode' in error
      && error.reasonCode
        === 'EF_V2_REAL_PROVIDER_INTAKE_DISABLED'
    ),
  );
  assert.equal((await harness.worker().runOnce()).completed_count, 2);
  assert.equal(harness.client.createCount, 2);
});

function sourceManifestForWorker(
  input: ExperimentFoundationScientificSourcePreparationInputV1,
): ScientificSourceManifestV1 {
  return {
    manifest_schema_version: 'ExperimentFoundationScientificSourceManifest@v1',
    output_kind: 'scientific_result_manifest',
    output_class: 'scientific_source',
    authority: {
      collection_attempt_id: input.collection_attempt_id,
      execution_attempt_id: input.execution_attempt_id,
      provenance: 'real_provider',
    },
    execution_lineage: {
      execution_bundle_revision_id:
        input.task_spec.execution_bundle.execution_bundle_revision_id,
      execution_bundle_revision_hash: input.task_spec.execution_bundle.content_hash,
      run_id: input.run_cell.run_id,
      run_manifest_hash: input.run_manifest_hash,
      run_cell_id: input.run_cell.run_cell_id,
      cell_key: input.run_cell.cell_key,
      cell_ordinal: input.run_cell.ordinal,
      training_task_spec_id: input.task_spec.training_task_spec_id,
      training_task_spec_hash: input.task_spec.task_spec_hash,
    },
    evaluation_protocol: {
      evaluation_protocol_id: 'protocol-1',
      revision_id: 'protocol-revision-1',
      revision_sequence: 1,
      content_hash: testHash('3'),
    },
    interpretation_binding: {
      provider_result_envelope_schema: input.task_spec.io_snapshot.result_envelope_schema,
      parser_profile_version: input.task_spec.io_snapshot.parser_profile_version,
      parser_profile_hash: input.task_spec.io_snapshot.parser_profile_hash,
      scientific_result_schema_version: 'ExperimentFoundationScientificResultPayload@v1',
      scientific_result_schema_hash: testHash('4'),
    },
    upstream: {
      provider_result_manifest_hash: input.collect_success.outcome.result_manifest_hash,
    },
    ordered_observations: [{
      observation_id: `observation-${input.run_cell.ordinal}`,
      observation_key: 'quality',
      ordinal: 1,
      metric_key: 'quality',
      split_key: 'test',
      value: 0.8,
      value_type: 'percentage',
      unit: 'score',
      statistic: { kind: 'point', sample_size: 1 },
      uncertainty: { kind: 'none', reason: 'not_required_by_protocol' },
    }],
    ordered_artifacts: [],
  };
}

function testHash(character: string): string {
  return `sha256:${character.repeat(64)}`;
}

async function createHarness(options: { now?: () => string; controlEnabled?: () => boolean } = {}) {
  const fixture = createHfJobsExecutionFixture();
  const repository = new InMemoryExperimentFoundationExecutionV2Repository({
    realProviderPrerequisites: [fixture.prerequisite],
  });
  const counters = new Map<string, number>();
  const nextId = (kind: string) => {
    const next = (counters.get(kind) ?? 0) + 1;
    counters.set(kind, next);
    return `${kind}-${next}`;
  };
  const intakeIdGenerator = (kind: 'payload' | 'attempt' | 'event' | 'command') => (
    nextId(kind)
  );
  const workerIdGenerator = (
    kind: 'event' | 'command' | 'collection',
    _seed: string,
  ) => nextId(kind);
  const now = options.now ?? (() => REAL_PROVIDER_TEST_NOW);
  await issueHfJobsTestAuthorization(repository.authorizationRepository);
  const intake = new ExperimentFoundationRealProviderIntakeV2Service({
    repository,
    authorizationRepository: repository.authorizationRepository,
    priceSource: async () => 167,
    cycleClosureLookup: { isCycleClosed: async () => false },
    executionBundleResolver: {
      resolveActiveReadyExact: async () => ({ revision: fixture.bundle }),
    },
    profileResolver: async () => fixture.profile,
    intakeEnabled: () => true,
    controlEnabled: options.controlEnabled ?? (() => true),
    now,
    idGenerator: intakeIdGenerator,
  });
  await intake.start(fixture.prerequisite.run.run_id, 'real-worker-test');
  const client = new HfJobsHttpFake();
  const transport = new ExperimentFoundationHfJobsTransportV1({ fetch: client.fetch, tokenProvider: client.tokenProvider });
  return {
    fixture,
    repository,
    intake,
    client,
    worker: (overrides: Partial<ConstructorParameters<
      typeof ExperimentFoundationRealProviderCommandV2Worker
    >[0]> = {}) => new ExperimentFoundationRealProviderCommandV2Worker({
      repository,
      transport,
      authorizationRepository: repository.authorizationRepository,
      executionBundleResolver: {
        resolveActiveReadyExact: async () => ({ revision: fixture.bundle }),
      },
      profileResolver: async () => fixture.profile,
      controlDrainEnabled: () => true,
      now,
      idGenerator: workerIdGenerator,
      ...overrides,
    }),
  };
}

for (const reason of ['revoked', 'expired'] as const) {
  test(`HF submit refuses ${reason} authorization before transport or token access`, async () => {
    let clock = REAL_PROVIDER_TEST_NOW;
    const harness = await createHarness({ now: () => clock });
    const ledger = harness.repository.authorizationRepository;
    const [current] = await ledger.listByImplementationProject('project-1');
    assert.ok(current);
    if (reason === 'revoked') await ledger.revoke(current.authorization.authorization_id,
      { business_idempotency_key: 'revoke', reason: 'stop new spend' }, clock);
    else clock = '2026-07-24T00:00:00.000Z';
    assert.equal((await harness.worker().runOnce()).terminal_count, 2);
    assert.equal(harness.client.tokenReads, 0);
    assert.equal(harness.client.listCount, 0);
    assert.equal(harness.client.createCount, 0);
    assert.ok(harness.repository.snapshot().commands.every((command) => command.last_error_code ===
      (reason === 'revoked' ? 'EXECUTION_AUTHORIZATION_REVOKED' : 'EXECUTION_AUTHORIZATION_EXPIRED')));
    assert.ok(harness.repository.snapshot().attempts.every((attempt) => attempt.terminal_reason_code === 'real_provider_failed'));
    const usage = (await ledger.get(current.authorization.authorization_id))?.usage;
    assert.equal(usage?.active_reservation_count, 0);
    // Refused before any HF call: no job ran, so nothing is charged against the envelope.
    assert.equal(usage?.committed_micro_usd, 0);
  });
}

test('HF revocation permits cancellation and collection of jobs already submitted', async () => {
  const harness = await createHarness();
  harness.client.initialStatus = 'RUNNING';
  const worker = harness.worker();
  await worker.runOnce();
  const ledger = harness.repository.authorizationRepository;
  const [current] = await ledger.listByImplementationProject('project-1');
  assert.ok(current);
  await ledger.revoke(current.authorization.authorization_id, { business_idempotency_key: 'revoke', reason: 'stop new spend' }, REAL_PROVIDER_TEST_NOW);
  const attempt = harness.repository.snapshot().attempts[0]!;
  await harness.repository.enqueueControlCommand({ attempt_id: attempt.id, expected_attempt_state_version: attempt.state_version,
    command: createProviderCommandV2Record({ id: 'cancel-revoked', attempt, sequence: 3, operation: 'cancel',
      providerIdempotencyKey: 'cancel-revoked', externalJobRef: attempt.external_job_ref,
      collectionAttemptId: null, cancellationReason: 'operator_cancelled', now: REAL_PROVIDER_TEST_NOW }) });
  harness.client.jobs.get('job-2')!.stage = 'COMPLETED';
  await worker.runOnce();
  await worker.runOnce();
  assert.equal(harness.client.stopCount, 1);
  assert.equal(harness.repository.snapshot().attempts[0]!.lifecycle_state, 'cancelled');
  assert.equal(harness.repository.snapshot().collections[0]!.collection_state, 'collected');
});

test('HF terminal settlement rounds minutes, caps costs, and reserves conservatively without timestamps', async () => {
  for (const duration of [undefined, 61_000, 7_200_000]) {
    for (const stage of ['COMPLETED', 'ERROR', 'CANCELED'] as const) {
      const harness = await createHarness();
      const worker = harness.worker();
      await worker.runOnce();
      for (const job of harness.client.jobs.values()) {
        job.stage = stage;
        if (duration !== undefined) {
          // Billing counts from createdAt (Starting precedes startedAt), so a later startedAt must not shrink it.
          job.createdAt = REAL_PROVIDER_TEST_NOW;
          job.startedAt = new Date(Date.parse(REAL_PROVIDER_TEST_NOW) + 30_000).toISOString();
          job.finishedAt = new Date(Date.parse(REAL_PROVIDER_TEST_NOW) + duration).toISOString();
        }
      }
      await worker.runOnce();
      const ledger = harness.repository.authorizationRepository;
      for (const attempt of harness.repository.snapshot().attempts) {
        const binding = await ledger.findByExecutionAttempt(attempt.id);
        assert.ok(binding);
        const expected = duration === 61_000 ? 334 : 1670;
        assert.equal(binding.reservation.state, 'settled');
        assert.equal(binding.reservation.settled_micro_usd, expected);
        assert.deepEqual(await ledger.settleReservation(binding.reservation.reservation_id, expected, REAL_PROVIDER_TEST_NOW), binding.reservation);
      }
      assert.equal(JSON.stringify(harness.repository.snapshot()).includes('billable_time'), false);
    }
  }
});

test('HF terminal transition failure rolls back its reservation settlement', async () => {
  const harness = await createHarness();
  const worker = harness.worker();
  await worker.runOnce();
  harness.client.succeedAll();
  harness.repository.failNext('prepareCollection');
  await assert.rejects(worker.runOnce(), /INJECTED_prepareCollection/);
  const attempt = harness.repository.snapshot().attempts[0]!;
  assert.equal(attempt.lifecycle_state, 'submitted');
  assert.equal((await harness.repository.authorizationRepository.findByExecutionAttempt(attempt.id))?.reservation.state, 'reserved');
});


test('HF lost create response is adopted after authorization revocation on a discovery-only retry', async () => {
  let clock = REAL_PROVIDER_TEST_NOW;
  const harness = await createHarness({ now: () => clock });
  harness.client.loseCreateResponse = true;
  harness.client.visibleAfterListCount = Number.MAX_SAFE_INTEGER;
  const worker = harness.worker();
  assert.equal((await worker.runOnce()).released_count, 2);
  assert.equal(harness.client.createCount, 2);
  const ledger = harness.repository.authorizationRepository;
  const [current] = await ledger.listByImplementationProject('project-1');
  assert.ok(current);
  await ledger.revoke(current.authorization.authorization_id,
    { business_idempotency_key: 'revoke-lost-response', reason: 'stop new spend' }, clock);
  harness.client.visibleAfterListCount = 0;
  clock = new Date(Date.parse(clock) + 5_000).toISOString();
  assert.deepEqual(await worker.runOnce(), {
    claimed_count: 2, completed_count: 2, released_count: 0, terminal_count: 0,
  });
  assert.equal(harness.client.createCount, 2);
  assert.ok(harness.repository.snapshot().attempts.every((attempt) =>
    attempt.lifecycle_state === 'submitted' && attempt.external_job_ref !== null));
  const usage = (await ledger.get(current.authorization.authorization_id))!.usage;
  assert.equal(usage.active_reservation_count, 2);
  assert.ok(usage.committed_micro_usd > 0);
  harness.client.succeedAll();
  await worker.runOnce();
  await worker.runOnce();
  assert.ok(harness.repository.snapshot().collections.every((collection) => collection.collection_state === 'collected'));
});

test('HF cancel capability-off refuses before any repository read or write', async () => {
  const harness = await createHarness({ controlEnabled: () => false });
  const before = harness.repository.snapshot();
  await assert.rejects(
    harness.intake.cancelForApi(before.attempts[0]!.id, { business_idempotency_key: 'cancel-off' }),
    (error) => error instanceof ExperimentFoundationRealProviderIntakeV2Error
      && error.reasonCode === 'EF_V2_REAL_PROVIDER_CONTROL_DISABLED',
  );
  assert.deepEqual(harness.repository.snapshot(), before);
});

test('HF pre-submit cancel terminates immediately, settles at zero and replays', async () => {
  const harness = await createHarness();
  const [first, second] = harness.repository.snapshot().attempts;
  const cancelled = await harness.intake.cancelForApi(first!.id, { business_idempotency_key: 'cancel-1' });
  const replay = await harness.intake.cancelForApi(first!.id, { business_idempotency_key: 'cancel-1' });
  await assert.rejects(
    harness.intake.cancelForApi(first!.id, { business_idempotency_key: 'cancel-2' }),
    (error) => error instanceof AppError && error.details?.reason_code === 'EXECUTION_ATTEMPT_STATE_CONFLICT',
  );

  assert.equal(cancelled.lifecycle_state, 'cancelled');
  assert.equal(cancelled.terminal_reason_code, 'operator_cancelled');
  assert.deepEqual(replay, cancelled);
  const binding = await harness.repository.authorizationRepository.findByExecutionAttempt(first!.id);
  assert.equal(binding?.reservation.state, 'settled');
  assert.equal(binding?.reservation.settled_micro_usd, 0);
  assert.equal(harness.repository.snapshot().commands.filter((command) => (
    command.execution_attempt_id === first!.id && command.operation === 'cancel')).length, 1);

  await harness.worker().runOnce();
  assert.equal(harness.client.createCount, 1);
  const submitted = harness.repository.snapshot().attempts.find((attempt) => attempt.id === second!.id)!;
  assert.equal(submitted.lifecycle_state, 'submitted');
  assert.equal(submitted.external_job_ref, 'job-1');
});

test('HF running cancel reaches HF after authorization revocation and settles billable minutes', async () => {
  const harness = await createHarness();
  harness.client.initialStatus = 'RUNNING';
  const worker = harness.worker();
  await worker.runOnce();
  const ledger = harness.repository.authorizationRepository;
  const [current] = await ledger.listByImplementationProject('project-1');
  await ledger.revoke(current!.authorization.authorization_id,
    { business_idempotency_key: 'revoke', reason: 'stop new spend' }, REAL_PROVIDER_TEST_NOW);
  const attempt = harness.repository.snapshot().attempts[0]!;
  const job = harness.client.jobs.get(attempt.external_job_ref!)!;
  job.createdAt = REAL_PROVIDER_TEST_NOW;
  job.finishedAt = new Date(Date.parse(REAL_PROVIDER_TEST_NOW) + 61_000).toISOString();

  const intent = await harness.intake.cancelForApi(attempt.id, { business_idempotency_key: 'cancel-running' });
  assert.equal(intent.lifecycle_state, 'submitted');
  assert.equal(harness.client.stopCount, 0);
  await worker.runOnce();

  assert.equal(harness.client.stopCount, 1);
  assert.equal(job.stage, 'CANCELED');
  const after = harness.repository.snapshot().attempts.find((item) => item.id === attempt.id)!;
  assert.equal(after.lifecycle_state, 'cancelled');
  assert.equal(after.terminal_reason_code, 'operator_cancelled');
  const binding = await ledger.findByExecutionAttempt(attempt.id);
  assert.equal(binding?.reservation.state, 'settled');
  assert.equal(binding?.reservation.settled_micro_usd, 334);
});

test('HF cancel after a lost create response stays durable until discovery adopts and stops the job', async () => {
  let clock = REAL_PROVIDER_TEST_NOW;
  const harness = await createHarness({ now: () => clock });
  harness.client.loseCreateResponse = true;
  harness.client.visibleAfterListCount = Number.MAX_SAFE_INTEGER;
  const worker = harness.worker({ now: () => clock });
  assert.equal((await worker.runOnce()).released_count, 2);
  const attempt = harness.repository.snapshot().attempts[0]!;

  const intent = await harness.intake.cancelForApi(attempt.id, { business_idempotency_key: 'cancel-lost' });
  assert.equal(intent.lifecycle_state, 'prepared');
  const reserved = await harness.repository.authorizationRepository.findByExecutionAttempt(attempt.id);
  assert.equal(reserved?.reservation.state, 'reserved');

  harness.client.visibleAfterListCount = 0;
  for (let pass = 0; pass < 3; pass += 1) {
    clock = new Date(Date.parse(clock) + 10_000).toISOString();
    await worker.runOnce();
  }
  assert.equal(harness.client.createCount, 2);
  assert.equal(harness.client.stopCount, 1);
  const after = harness.repository.snapshot().attempts.find((item) => item.id === attempt.id)!;
  assert.equal(after.lifecycle_state, 'cancelled');
  assert.notEqual(after.external_job_ref, null);
});

test('HF submit outcome losing its command sequence to a cancel on its last allowed claim still adopts and cancels the job', async () => {
  let clock = REAL_PROVIDER_TEST_NOW;
  const harness = await createHarness({ now: () => clock });
  const attempt = harness.repository.snapshot().attempts[0]!;
  const commit = harness.repository.commitCommandOutcome.bind(harness.repository);
  let injected = false;
  harness.repository.commitCommandOutcome = async (input) => {
    if (!injected && input.next_attempt?.id === attempt.id) {
      injected = true;
      await harness.intake.cancelForApi(attempt.id, { business_idempotency_key: 'cancel-race' });
    }
    return commit(input);
  };
  const worker = harness.worker({ now: () => clock, maximumCommandAttempts: 1 });

  const first = await worker.runOnce();
  assert.equal(first.released_count, 1);
  assert.equal(first.terminal_count, 0);
  for (let pass = 0; pass < 3; pass += 1) {
    clock = new Date(Date.parse(clock) + 10_000).toISOString();
    await worker.runOnce();
  }
  assert.equal(harness.client.createCount, 2);
  assert.equal(harness.client.stopCount, 1);
  const after = harness.repository.snapshot().attempts.find((item) => item.id === attempt.id)!;
  assert.equal(after.lifecycle_state, 'cancelled');
  assert.equal(after.terminal_reason_code, 'operator_cancelled');
});

test('HF cancel arriving between a Succeeded reconcile and collection lets the reconcile collect', async () => {
  let clock = REAL_PROVIDER_TEST_NOW;
  const harness = await createHarness({ now: () => clock });
  const worker = harness.worker({ now: () => clock });
  assert.equal((await worker.runOnce()).completed_count, 2);
  harness.client.succeedAll();
  const attempt = harness.repository.snapshot().attempts[0]!;
  const prepare = harness.repository.prepareCollection.bind(harness.repository);
  let injected = false;
  harness.repository.prepareCollection = async (input) => {
    if (!injected && input.collection.execution_attempt_id === attempt.id) {
      injected = true;
      await harness.intake.cancelForApi(attempt.id, { business_idempotency_key: 'cancel-completed' });
    }
    return prepare(input);
  };

  const race = await worker.runOnce();
  assert.equal(race.released_count, 1);
  assert.equal(race.terminal_count, 0);
  for (let pass = 0; pass < 4; pass += 1) {
    clock = new Date(Date.parse(clock) + 10_000).toISOString();
    await worker.runOnce();
  }
  assert.equal(harness.client.stopCount, 0);
  const snapshot = harness.repository.snapshot();
  assert.ok(snapshot.attempts.every((item) => item.lifecycle_state === 'succeeded'));
  assert.ok(snapshot.collections.every((collection) => collection.collection_state === 'collected'));
  const binding = await harness.repository.authorizationRepository.findByExecutionAttempt(attempt.id);
  assert.equal(binding?.reservation.state, 'settled');
});

test('HF reconcile fenced by a cancel that another worker finishes first still collects', async () => {
  let clock = REAL_PROVIDER_TEST_NOW;
  const harness = await createHarness({ now: () => clock });
  const worker = harness.worker({ now: () => clock });
  const otherWorker = harness.worker({ now: () => clock, leaseOwner: 'other-worker' });
  assert.equal((await worker.runOnce()).completed_count, 2);
  harness.client.succeedAll();
  const attempt = harness.repository.snapshot().attempts[0]!;
  const prepare = harness.repository.prepareCollection.bind(harness.repository);
  let injected = false;
  harness.repository.prepareCollection = async (input) => {
    if (injected || input.collection.execution_attempt_id !== attempt.id) return prepare(input);
    injected = true;
    await harness.intake.cancelForApi(attempt.id, { business_idempotency_key: 'cancel-finished-first' });
    try {
      return await prepare(input);
    } finally {
      // The other worker claims only the cancel, finds HF COMPLETED and terminalizes it.
      assert.equal((await otherWorker.runOnce()).terminal_count, 1);
    }
  };

  assert.equal((await worker.runOnce()).released_count, 1);
  for (let pass = 0; pass < 3; pass += 1) {
    clock = new Date(Date.parse(clock) + 10_000).toISOString();
    await worker.runOnce();
  }
  const snapshot = harness.repository.snapshot();
  assert.ok(snapshot.attempts.every((item) => item.lifecycle_state === 'succeeded'));
  assert.equal((await harness.repository.authorizationRepository.findByExecutionAttempt(attempt.id))
    ?.reservation.state, 'settled');
});

test('Pack B simulation controls refuse real-provider Attempts before any write', async () => {
  const harness = await createHarness();
  const before = harness.repository.snapshot();
  const simulation = new ExperimentFoundationExecutionV2Service({
    repository: harness.repository,
    readinessRevalidator: { revalidateReadiness: async () => { throw new Error('unused'); } },
    intakeEnabled: () => true,
    cycleClosureLookup: { isCycleClosed: async () => false },
  });
  for (const control of ['cancelExecutionAttempt', 'reconcileExecutionAttempt'] as const) {
    await assert.rejects(
      simulation[control](before.attempts[0]!.id, { business_idempotency_key: `sim-${control}` }),
      (error) => error instanceof AppError && error.details?.reason_code === 'EXECUTION_SCOPE_DRIFT',
    );
  }
  assert.deepEqual(harness.repository.snapshot(), before);
});

test('a withdrawn preparation source refuses first submit before credentials and settles the reservation at zero', async () => {
  const harness = await createHarness();
  const result = await harness.worker({ canSubmitSource: async () => false }).runOnce();
  assert.equal(result.terminal_count, 2);
  assert.equal(harness.client.tokenReads, 0);
  assert.equal(harness.client.createCount, 0);
  const [authorization] = await harness.repository.authorizationRepository.listByImplementationProject('project-1');
  assert.equal(authorization?.usage.active_reservation_count, 0);
  assert.equal(authorization?.usage.committed_micro_usd, 0);
});
