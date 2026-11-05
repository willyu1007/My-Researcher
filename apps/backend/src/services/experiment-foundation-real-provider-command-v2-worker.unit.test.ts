import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import { ExperimentFoundationRealProviderV2Controller } from '../controllers/experiment-foundation-real-provider-v2-controller.js';
import { registerExperimentFoundationRealProviderV2Routes } from '../routes/experiment-foundation-real-provider-v2-routes.js';
import { assertN7HostedFirstAccess } from './n7-hosted-first-access.js';
import { AppError } from '../errors/app-error.js';
import { verifyHostedPreparationSource } from './experiment-preparation-service.js';
import { readN7QueueReceiptSnapshot } from './n7-queue-receipt-snapshot.js';

import {
  InMemoryExperimentFoundationExecutionV2Repository,
} from '../repositories/in-memory-experiment-foundation-execution-v2-repository.js';
import { ExperimentFoundationHfJobsTransportV1 } from './experiment-foundation-hf-jobs-transport-v1.js';
import { HfJobsHttpFake } from '../test-support/experiment-foundation-hf-jobs-http-fake.js';
import { createHfJobsExecutionFixture, issueHfJobsTestAuthorization } from './experiment-foundation-hf-jobs-v1-test-fixture.js';
import {
  createProviderCommandV2Record,
} from './experiment-foundation-execution-v2-service.js';
import {
  ExperimentFoundationRealProviderCommandV2Worker,
} from './experiment-foundation-real-provider-command-v2-worker.js';
import {
  ExperimentFoundationRealProviderIntakeV2Error, ExperimentFoundationRealProviderIntakeV2Service,
} from './experiment-foundation-real-provider-intake-v2-service.js';
import {
  REAL_PROVIDER_TEST_NOW,
} from './experiment-foundation-real-provider-v2-test-fixture.js';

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

async function createHarness(options: { now?: () => string; controlEnabled?: () => boolean;
  canStartSource?: ConstructorParameters<typeof ExperimentFoundationRealProviderIntakeV2Service>[0]['canStartSource'];
  start?: boolean;
} = {}) {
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
    canStartSource: options.canStartSource,
    idGenerator: intakeIdGenerator,
  });
  if (options.start !== false) await intake.start(fixture.prerequisite.run.run_id, 'real-worker-test');
  const client = new HfJobsHttpFake();
  const transport = new ExperimentFoundationHfJobsTransportV1({ fetch: client.fetch, tokenProvider: client.tokenProvider, writerTokenProvider: client.writerTokenProvider });
  return {
    fixture,
    repository,
    intake,
    client,
    transport,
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

test('writer outage pauses fresh submit and collection without blocking Jobs control', async () => {
  let clock = REAL_PROVIDER_TEST_NOW;
  const harness = await createHarness({ now: () => clock });
  const { client, repository } = harness;
  const worker = harness.worker();
  client.writerAvailable = false;
  assert.equal((await worker.runOnce()).released_count, 2);
  assert.equal(client.createCount, 0);
  const before = repository.snapshot();
  assert.ok(before.commands.every((command) => command.state === 'pending' && command.attempt_count === 0));
  assert.doesNotMatch(JSON.stringify(before), /hf_TEST_ONLY|hf_TEST_WRITER/u);

  client.writerAvailable = true;
  clock = new Date(Date.parse(clock) + 2_000).toISOString();
  assert.equal((await harness.worker().runOnce()).completed_count, 2);
  assert.equal(client.createCount, 2);
  assert.deepEqual(repository.snapshot().attempts.map((attempt) => attempt.id), before.attempts.map((attempt) => attempt.id));

  client.writerAvailable = false;
  client.succeedAll();
  assert.equal((await worker.runOnce()).completed_count, 2);
  assert.equal((await worker.runOnce()).released_count, 2);
  client.writerAvailable = true;
  clock = new Date(Date.parse(clock) + 2_000).toISOString();
  assert.equal((await harness.worker().runOnce()).completed_count, 2);
  assert.equal(client.createCount, 2);
  assert.doesNotMatch(JSON.stringify(repository.snapshot()), /hf_TEST_ONLY|hf_TEST_WRITER/u);
});

test('restoring a missing writer does not bypass revocation of the same Attempt', async () => {
  let clock = REAL_PROVIDER_TEST_NOW;
  const harness = await createHarness({ now: () => clock });
  harness.client.writerAvailable = false;
  assert.equal((await harness.worker().runOnce()).released_count, 2);
  const ledger = harness.repository.authorizationRepository;
  const [current] = await ledger.listByImplementationProject('project-1');
  assert.ok(current);
  await ledger.revoke(current.authorization.authorization_id, {
    business_idempotency_key: 'revoke-writer-wait', reason: 'stop new spend',
  }, clock);
  harness.client.writerAvailable = true;
  clock = new Date(Date.parse(clock) + 2_000).toISOString();
  assert.equal((await harness.worker().runOnce()).terminal_count, 2);
  assert.equal(harness.client.createCount, 0);
});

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


test('hosted source binding is required before queueing and revalidated before the first submit', async () => {
  const n7Source = { contract: { ref_id: 'question', version_id: 'v2' }, confirmed_snapshot_hash: 'frozen-question' };
  const binding = {
    schema_version: 'preparation_binding@v1' as const, preparation_id: 'prepared', confirmation_record_id: 'confirmation',
    preview_hash: 'preview', source_hash: 'n7-bound-source', resolved_materials_hash: 'materials',
  };
  let hasBinding = false;
  let currentSourceHash = binding.source_hash;
  type Source = Parameters<NonNullable<ConstructorParameters<typeof ExperimentFoundationRealProviderIntakeV2Service>[0]['canStartSource']>>[0];
  const canStartSource = (source: Source) => verifyHostedPreparationSource(
    { branchId: source.branch_id, revisionId: source.work_order_revision_id, binding: hasBinding ? binding : undefined },
    async () => ({ completed_revision_id: source.work_order_revision_id, completed_branch_id: source.branch_id,
      confirmation_record_id: 'confirmation', branch_key: 'experiment',
      preview: { preview_hash: 'preview', source_hash: 'n7-bound-source' } }),
    async (receipt) => {
      if (receipt.preview.source_hash !== currentSourceHash) {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Preparation source drifted.');
      }
      return n7Source;
    },
    async () => source.work_order_revision_id,
  );
  const harness = await createHarness({ start: false, canStartSource });
  const run = harness.fixture.prerequisite.run.run_id;
  await assert.rejects(harness.intake.startForApi(run, { business_idempotency_key: 'missing-binding' }),
    (error: unknown) => error instanceof ExperimentFoundationRealProviderIntakeV2Error
      && error.obligationReceipts?.some(({ category, status }) => category === 'D1' && status === 'blocked') === true);
  assert.equal(harness.repository.snapshot().attempts.length, 0);
  hasBinding = true;
  currentSourceHash = 'new-n7-source';
  await assert.rejects(harness.intake.startForApi(run, { business_idempotency_key: 'drift-before-queue' }),
    (error: unknown) => error instanceof ExperimentFoundationRealProviderIntakeV2Error
      && error.obligationReceipts?.some(({ category, status, reason_code }) =>
        category === 'D1' && status === 'blocked' && reason_code === 'EXECUTION_SCOPE_DRIFT') === true);
  assert.equal(harness.repository.snapshot().attempts.length, 0);
  currentSourceHash = binding.source_hash;
  const queued = await harness.intake.startForApi(run, { business_idempotency_key: 'source-matches' });
  assert.deepEqual(queued.obligation_receipts?.map(({ category, status }) => [category, status]),
    [['D1', 'accepted'], ['D3', 'accepted']]);
  assert.deepEqual(queued.obligation_receipts?.map((receipt) => receipt.source), [n7Source, n7Source]);
  assert.ok(queued.recorded_obligation_receipt);
  const replay = await harness.intake.startForApi(run, { business_idempotency_key: 'source-matches' });
  assert.equal(replay.replayed, true);
  assert.equal(replay.obligation_receipts, undefined);
  assert.deepEqual(replay.recorded_obligation_receipt, queued.recorded_obligation_receipt);

  currentSourceHash = 'new-n7-source';
  const beforeRead = harness.repository.snapshot();
  const app = Fastify();
  try {
    await registerExperimentFoundationRealProviderV2Routes(app, new ExperimentFoundationRealProviderV2Controller(harness.intake));
    const history = await app.inject({ method: 'POST', url: `/experiment-foundation/v2/runs/${run}/real-provider-executions`,
      payload: { business_idempotency_key: 'source-matches' } });
    assert.equal(history.statusCode, 200, history.body);
    assert.equal(history.json().obligation_receipts, undefined);
    assert.deepEqual(history.json().recorded_obligation_receipt, queued.recorded_obligation_receipt);
  } finally {
    await app.close();
  }
  assert.deepEqual(harness.repository.snapshot(), beforeRead, 'Historical replay performs no queue writes.');
  const outcome = await harness.repository.findRealProviderExecutionStart(run, 'source-matches');
  assert.ok(outcome);
  assert.throws(() => readN7QueueReceiptSnapshot(outcome, 'another-key'), /snapshot is invalid/);
  const corrupted = structuredClone(outcome);
  const anchor = corrupted.events.find((event) => event.event_snapshot.n7_queue_receipt);
  assert.ok(anchor);
  anchor.event_hash = 'invalid-event-hash';
  assert.throws(() => readN7QueueReceiptSnapshot(corrupted, 'source-matches'), /snapshot is invalid/);
  anchor.event_hash = outcome.events.find((event) => event.id === anchor.id)!.event_hash;
  anchor.event_snapshot = { ...anchor.event_snapshot, n7_queue_receipt: {
    ...queued.recorded_obligation_receipt, run_manifest_hash: 'changed-run',
  } };
  assert.throws(() => readN7QueueReceiptSnapshot(corrupted, 'source-matches'), /snapshot is invalid/);
  const result = await harness.worker({ canSubmitSource: async (attempt) => Boolean(await canStartSource({
    implementation_project_id: attempt.implementation_project_id, validation_cycle_id: attempt.validation_cycle_id,
    branch_id: attempt.external_pi_branch_id, work_order_revision_id: attempt.external_pi_work_order_revision_id,
  })) }).runOnce();
  assert.equal(result.terminal_count, 2);
  assert.equal(harness.client.tokenReads, 0);
  assert.equal(harness.client.createCount, 0);
  const [authorization] = await harness.repository.authorizationRepository.listByImplementationProject('project-1');
  assert.equal(authorization?.usage.active_reservation_count, 0);
  assert.equal(authorization?.usage.committed_micro_usd, 0);
});

test('legacy queue replay does not manufacture an N7 receipt snapshot', async () => {
  const harness = await createHarness();
  const replay = await harness.intake.startForApi(harness.fixture.prerequisite.run.run_id,
    { business_idempotency_key: 'real-worker-test' });
  assert.equal(replay.replayed, true);
  assert.equal(replay.obligation_receipts, undefined);
  assert.equal(replay.recorded_obligation_receipt, undefined);
});

test('queue admission returns a blocked D3 receipt when standing budget authority is absent', async () => {
  const harness = await createHarness({ start: false, canStartSource: async () => true });
  const ledger = harness.repository.authorizationRepository;
  const [current] = await ledger.listByImplementationProject('project-1');
  assert.ok(current);
  await ledger.revoke(current.authorization.authorization_id, {
    business_idempotency_key: 'withdraw-queue-approval', reason: 'Do not reserve more funds',
  }, REAL_PROVIDER_TEST_NOW);
  const app = Fastify();
  try {
    await registerExperimentFoundationRealProviderV2Routes(app, new ExperimentFoundationRealProviderV2Controller(harness.intake));
    const response = await app.inject({
      method: 'POST', url: `/experiment-foundation/v2/runs/${harness.fixture.prerequisite.run.run_id}/real-provider-executions`,
      payload: { business_idempotency_key: 'no-budget' },
    });
    assert.equal(response.statusCode, 422, response.body);
    assert.deepEqual(response.json().error.details.obligation_receipts.map(
      ({ category, status, reason_code }: { category: string; status: string; reason_code: string }) =>
        [category, status, reason_code]), [['D3', 'blocked', 'EXECUTION_AUTHORIZATION_NOT_FOUND']]);
  } finally {
    await app.close();
  }
  assert.equal(harness.repository.snapshot().attempts.length, 0);
  assert.equal(harness.client.createCount, 0);
});

test('N7 contract drift during queue preparation refuses all attempts and reservations', async () => {
  let checks = 0;
  const harness = await createHarness({ start: false, canStartSource: async () => ({
    contract: { ref_id: 'question', version_id: ++checks === 1 ? 'v2' : 'v3' }, confirmed_snapshot_hash: 'snapshot',
  }) });
  await assert.rejects(harness.intake.startForApi(harness.fixture.prerequisite.run.run_id, {
    business_idempotency_key: 'contract-changed-during-preparation',
  }), (error) => error instanceof ExperimentFoundationRealProviderIntakeV2Error
    && error.obligationReceipts?.some(({ category, status }) => category === 'D1' && status === 'blocked') === true);
  assert.equal(harness.repository.snapshot().attempts.length, 0);
  const [authorization] = await harness.repository.authorizationRepository.listByImplementationProject('project-1');
  assert.equal(authorization?.usage.active_reservation_count, 0);
  assert.equal(harness.client.createCount, 0);
});

test('a hosted result without confirmation access qualification stops before collection', async () => {
  const harness = await createHarness();
  let reads = 0;
  const collect = harness.transport.collect.bind(harness.transport);
  harness.transport.collect = (input) => { reads += 1; return collect(input); };
  const worker = harness.worker({ canCollectResult: async (attempt) => {
    const scope = {
      preparation_source_hash: 'source', protocol_hash: 'frozen-protocol', run_manifest_hash: attempt.run_manifest_hash,
      run_cell_id: attempt.run_cell_id, partition_id: 'holdout', input_pin_hash: 'input', result_slot: 'results',
    };
    try {
      assertN7HostedFirstAccess(scope, {
        scope, complete_from_provisioning: true, frozen_at: '2026-07-22T12:00:00Z',
        events: [{ sequence: 1, at: '2026-07-22T11:59:59Z', action: 'data_release' }],
      }, 'result_read', REAL_PROVIDER_TEST_NOW);
      return true;
    } catch {
      return false;
    }
  } });
  assert.equal((await worker.runOnce()).completed_count, 2);
  harness.client.succeedAll();
  assert.equal((await worker.runOnce()).completed_count, 2);
  harness.client.writerAvailable = false;
  assert.equal((await worker.runOnce()).terminal_count, 2);
  assert.equal(reads, 0);
  assert.ok(harness.repository.snapshot().collections.every((item) => item.collection_state === 'failed'));
});
