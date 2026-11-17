import { n7ActionReviewSourceFixture } from './test-fixtures/n7-question-review-v2.fixture.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { N7OfflineAccessService, digestN7Bytes, readN7ManagedReceiptByReference, type N7OfflineProtocol } from './n7-offline-access-service.js';
import { ExperimentFoundationRealProviderV2Controller } from '../controllers/experiment-foundation-real-provider-v2-controller.js';
import { registerExperimentFoundationRealProviderV2Routes } from '../routes/experiment-foundation-real-provider-v2-routes.js';
import { assertN7HostedFirstAccess } from './n7-hosted-first-access.js';
import { AppError } from '../errors/app-error.js';
import { verifyHostedPreparationSource } from './experiment-preparation-service.js';
import { readN7QueueReceiptSnapshot, hashN7QueueReview, n7QueueAuthorizationRef } from './n7-queue-receipt-snapshot.js';
import { createN7DeferredCatalogue } from './n7-deferred-obligation-service.js';
import type { N7QueueDeferredReview } from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';
import { InMemoryPaperImplementationHumanConfirmationRepository } from '../repositories/in-memory-paper-implementation-human-confirmation-repository.js';

import {
  InMemoryExperimentFoundationExecutionV2Repository,
} from '../repositories/in-memory-experiment-foundation-execution-v2-repository.js';
import { ExperimentFoundationHfJobsTransportV1 } from './experiment-foundation-hf-jobs-transport-v1.js';
import { ExperimentFoundationScientificSourcePreparationServiceV1 } from './experiment-foundation-scientific-source-v1-service.js';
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

test('a real HF worker refuses missing source sealing before provider dispatch', async () => {
  const harness = await createHarness();
  assert.throws(() => harness.worker({ scientificSourcePreparationService: undefined }),
    /source preparation is required/i);
  assert.equal(harness.client.createCount, 0);
  assert.ok(harness.repository.snapshot().commands.every((command) => command.state === 'pending'));
});

async function createHarness(options: { now?: () => string; controlEnabled?: () => boolean;
  canStartSource?: ConstructorParameters<typeof ExperimentFoundationRealProviderIntakeV2Service>[0]['canStartSource'];
  n7QueueReview?: ConstructorParameters<typeof ExperimentFoundationRealProviderIntakeV2Service>[0]['n7QueueReview'];
  start?: boolean;
  questionContractPolicy?: 'topic-selection-question-contract@v1' | 'topic-selection-question-contract@v2';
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
  const intakeOptions: ConstructorParameters<typeof ExperimentFoundationRealProviderIntakeV2Service>[0] = {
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
    n7QueueReview: options.n7QueueReview,
    idGenerator: intakeIdGenerator,
    // Fixture issuance models historical acceptances unless explicitly qualifying v2.
    questionContractPolicy: options.questionContractPolicy ?? 'topic-selection-question-contract@v1',
  };
  const intake = new ExperimentFoundationRealProviderIntakeV2Service(intakeOptions);
  if (options.start !== false) await intake.start(fixture.prerequisite.run.run_id, 'real-worker-test');
  const client = new HfJobsHttpFake();
  const transport = new ExperimentFoundationHfJobsTransportV1({ fetch: client.fetch, tokenProvider: client.tokenProvider, writerTokenProvider: client.writerTokenProvider });
  return {
    fixture,
    repository,
    intake,
    intakeForPolicy: (questionContractPolicy: 'topic-selection-question-contract@v1' | 'topic-selection-question-contract@v2') =>
      new ExperimentFoundationRealProviderIntakeV2Service({ ...intakeOptions, questionContractPolicy }),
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
      scientificSourcePreparationService: new ExperimentFoundationScientificSourcePreparationServiceV1({
        protocolResolver: async () => null,
      }),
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


for (const version of ['legacy', 'v2'] as const) {
test(`native queue obligations cannot be skipped by an otherwise executable Run (${version})`, async () => {
  const confirmations = new InMemoryPaperImplementationHumanConfirmationRepository();
  const legacySource = { contract: { ref_id: 'question', version_id: 'v2' }, confirmed_snapshot_hash: 'frozen',
    promotion_snapshot_hash: 'promotion', answerability_plan_id: 'plan', preparation_id: 'prep', preparation_source_hash: 'source',
    deferred: { open_dependencies: ['Review the exact execution configuration'], known_gaps: ['Freeze the applicable budget authority'],
      dependency_risks: ['Whether the scientific effect exists remains unknown'], early_check_obligations: [] } };
  const source = version === 'v2' ? n7ActionReviewSourceFixture(legacySource, {
    open_dependencies: { category: 'D1', action: 'queue_execution' }, known_gaps: { category: 'D3', action: 'queue_execution' } }) : legacySource;
  let sourceReads = 0;
  let nativeDrift = false;
  let withdrawn = false;
  const harness = await createHarness({ start: false, canStartSource: async (input) => {
    sourceReads++;
    if (withdrawn) return false;
    return verifyHostedPreparationSource({ branchId: input.branch_id, revisionId: input.work_order_revision_id,
      binding: { schema_version: 'preparation_binding@v1', preparation_id: 'prep', source_hash: 'source', confirmation_record_id: 'prep-review',
        preview_hash: 'preview', resolved_materials_hash: 'materials' } },
      async () => ({ completed_revision_id: input.work_order_revision_id, completed_branch_id: input.branch_id,
        confirmation_record_id: 'prep-review', branch_key: 'experiment', preview: { preview_hash: 'preview', source_hash: 'source' } }),
      async () => ({ ...source, promotion_snapshot_hash: nativeDrift && sourceReads > 1 ? 'changed-promotion' : source.promotion_snapshot_hash }),
      async () => input.work_order_revision_id);
  },
    n7QueueReview: { confirmations }, questionContractPolicy: version === 'legacy' ? 'topic-selection-question-contract@v1' : 'topic-selection-question-contract@v2' });
  await assert.rejects(harness.intake.startForApi(harness.fixture.prerequisite.run.run_id,
    { business_idempotency_key: 'native-unreviewed' }), (error: unknown) => error instanceof AppError
      && error.details?.reason_code === 'N7_DEFERRED_MAPPING_REQUIRED');
  assert.equal(harness.repository.snapshot().attempts.length, 0);
  const [authorization] = await harness.repository.authorizationRepository.listByImplementationProject('project-1');
  assert.equal(authorization!.usage.active_reservation_count, 0);
  assert.equal(harness.client.createCount, 0);
  const run = harness.fixture.prerequisite.run;
  const catalogue = createN7DeferredCatalogue(source);
  const review: N7QueueDeferredReview = { confirmation_record_id: 'queue-review', mapping: {
    schema_version: 'n7_deferred_mapping@v1', catalogue_hash: catalogue.catalogue_hash,
    entries: catalogue.items.map((item, index) => index === 2 ? { item_id: item.item_id, disposition: 'research_unknown',
      rationale: 'The effect is to be explored, not assumed before execution.' } : {
      item_id: item.item_id, disposition: 'deferred_spec', rationale: 'Configuration and budget are due before this Run.',
      bindings: [{ category: index === 0 ? 'D1' : 'D3', action: 'queue_execution',
        target_ref: { ref_type: 'experiment_run', ref_id: run.run_id, version_id: run.run_manifest_hash },
        required_evidence_refs: [index === 0 ? { ref_type: 'work_order_revision', ref_id: run.external_pi_work_order_revision_id,
          version_id: run.external_pi_work_order_revision_hash } : n7QueueAuthorizationRef(authorization!.authorization)] }] }) } };
  await assert.rejects(harness.intake.startForApi(run.run_id, { business_idempotency_key: 'native-unreviewed', n7_deferred_review: review }),
    (error: unknown) => error instanceof AppError && error.details?.reason_code === 'N7_QUEUE_REVIEW_REQUIRED');
  const reviewedHash = hashN7QueueReview(run, 'native-unreviewed', { source, review,
    authorization_ref: n7QueueAuthorizationRef(authorization!.authorization) });
  await confirmations.createHumanConfirmationRecord({ confirmation_record_id: 'queue-review', implementation_project_id: 'project-1',
    confirmation_scope: 'work_order_admission', target_refs: [{ ref_type: 'experiment_run', ref_id: run.run_id, version_id: run.run_manifest_hash }],
    reviewed_sources: [{ source_ref: { ref_type: 'n7_queue_execution', ref_id: run.run_id }, source_hash: reviewedHash }],
    gate_result_refs: [], rationale: 'Reviewed exact mapping, execution tuple and budget.', confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'reviewer', status: 'active', created_at: REAL_PROVIDER_TEST_NOW });
  const request = { business_idempotency_key: 'native-unreviewed', n7_deferred_review: review };
  const expectedFailure = (reason: string) => (error: unknown) => error instanceof AppError && error.details?.reason_code === reason;
  const scopeDrift = structuredClone(request);
  const entry = scopeDrift.n7_deferred_review.mapping.entries[0]!;
  if (entry.disposition !== 'deferred_spec') throw new Error('Expected due binding.');
  entry.bindings[0]!.target_ref.ref_id = 'another-run';
  await assert.rejects(harness.intake.startForApi(run.run_id, scopeDrift), expectedFailure('N7_DEFERRED_MAPPING_SCOPE_DRIFT'));
  const staleEvidence = structuredClone(request);
  const staleEntry = staleEvidence.n7_deferred_review.mapping.entries[0]!;
  if (staleEntry.disposition !== 'deferred_spec') throw new Error('Expected due binding.');
  staleEntry.bindings[0]!.required_evidence_refs = [{ ref_type: 'work_order_revision', ref_id: run.external_pi_work_order_revision_id, version_id: 'stale' }];
  await assert.rejects(harness.intake.startForApi(run.run_id, staleEvidence), expectedFailure('N7_DEFERRED_EVIDENCE_UNVERIFIED'));
  const changedReview = structuredClone(request);
  changedReview.n7_deferred_review.mapping.entries[0]!.rationale = 'A different classification.';
  await assert.rejects(harness.intake.startForApi(run.run_id, changedReview), expectedFailure('N7_QUEUE_REVIEW_REQUIRED'));
  nativeDrift = true;
  sourceReads = 0;
  await assert.rejects(harness.intake.startForApi(run.run_id, request), expectedFailure('N7_SOURCE_DRIFT'));
  assert.equal(harness.repository.snapshot().attempts.length, 0);
  assert.equal((await confirmations.findHumanConfirmationRecordById('project-1', 'queue-review'))?.consumed_at ?? null, null);
  assert.equal((await harness.repository.authorizationRepository.listByImplementationProject('project-1'))[0]!.usage.active_reservation_count, 0);
  nativeDrift = false;
  const queued = await harness.intake.startForApi(run.run_id, request);
  assert.equal(queued.obligation_receipts?.[0]?.native_obligation_ids?.length, 1);
  assert.equal(queued.obligation_receipts?.[1]?.native_obligation_ids?.length, 1);
  assert.equal(queued.recorded_obligation_receipt?.native_review?.reviewed_hash, reviewedHash);
  assert.ok((await confirmations.findHumanConfirmationRecordById('project-1', 'queue-review'))?.consumed_at);
  const currentIntake = harness.intakeForPolicy('topic-selection-question-contract@v2');
  if (version === 'legacy') {
    await assert.rejects(currentIntake.startForApi(run.run_id, { ...request, business_idempotency_key: 'fresh-after-cutover' }),
      expectedFailure('N7_CURRENT_REVIEW_REQUIRED'));
    assert.equal((await currentIntake.inspectStart(run.run_id, { readOnly: true })).reason_code, 'N7_CURRENT_REVIEW_REQUIRED');
  }
  const beforeReplay = harness.repository.snapshot();
  const readsBeforeReplay = sourceReads;
  withdrawn = true;
  const replayed = await currentIntake.startForApi(run.run_id, request);
  assert.equal(replayed.replayed, true);
  assert.deepEqual(replayed.recorded_obligation_receipt, queued.recorded_obligation_receipt);
  assert.deepEqual(harness.repository.snapshot(), beforeReplay);
  assert.equal(sourceReads, readsBeforeReplay, 'Same-key history does not reapprove or revalidate a withdrawn source.');
  await assert.rejects(currentIntake.startForApi(run.run_id, changedReview), expectedFailure('N7_QUEUE_REPLAY_CONFLICT'));
  await assert.rejects(currentIntake.startForApi(run.run_id, { business_idempotency_key: request.business_idempotency_key }),
    expectedFailure('N7_QUEUE_REPLAY_CONFLICT'));
  const app = Fastify();
  try {
    await registerExperimentFoundationRealProviderV2Routes(app, new ExperimentFoundationRealProviderV2Controller(currentIntake));
    const history = await app.inject({ method: 'POST', url: `/experiment-foundation/v2/runs/${run.run_id}/real-provider-executions`, payload: request });
    assert.equal(history.statusCode, 200, history.body);
    assert.deepEqual(history.json().recorded_obligation_receipt, queued.recorded_obligation_receipt);
    const conflict = await app.inject({ method: 'POST', url: `/experiment-foundation/v2/runs/${run.run_id}/real-provider-executions`, payload: changedReview });
    assert.equal(conflict.statusCode, 409, conflict.body);
    assert.equal(conflict.json().error.details.reason_code, 'N7_QUEUE_REPLAY_CONFLICT');
  } finally { await app.close(); }
  assert.deepEqual(harness.repository.snapshot(), beforeReplay);
  withdrawn = false;
  harness.client.loseCreateResponse = true;
  harness.client.visibleAfterListCount = Number.MAX_SAFE_INTEGER;
  assert.equal((await harness.worker({ canSubmitSource: async () => source }).runOnce()).released_count, 2);
  assert.equal(harness.client.createCount, 2);
  harness.client.visibleAfterListCount = 0;
  const submitted = await harness.worker({ now: () => '2026-07-23T00:00:10.000Z',
    canSubmitSource: async () => { throw new Error('Discovery must not demand a new source or approval.'); } }).runOnce();
  assert.equal(submitted.completed_count, 2, 'Consumed queue approval authorizes exact first execution without reapproval.');
  assert.equal(harness.client.createCount, 2, 'Recovery does not create again.');
  for (const attempt of harness.repository.snapshot().attempts) {
    const event = (await harness.repository.listAttemptEvents(attempt.id)).find((item) => item.event_type === 'submitted');
    assert.deepEqual(event?.event_snapshot.n7_queue_acceptance_ref, queued.recorded_obligation_receipt?.receipt_ref);
  }
  const outcome = await harness.repository.findRealProviderExecutionStart(run.run_id, request.business_idempotency_key);
  assert.ok(outcome);
  const anchor = outcome.events.find((event) => event.event_snapshot.n7_queue_receipt)!;
  const snapshot = anchor.event_snapshot.n7_queue_receipt as import('@paper-engineering-assistant/shared/research-lifecycle/n7-action-receipt-contracts').N7QueueReceiptSnapshot;
  snapshot.native_review!.review.mapping.entries[0]!.rationale = 'Changed history';
  assert.throws(() => readN7QueueReceiptSnapshot(outcome, request.business_idempotency_key), /snapshot is invalid/);
});
}

test('first submit refuses missing, drifted or wrong-scope queue acceptance before any provider access', async () => {
  const source = { contract: { ref_id: 'question', version_id: 'v2' }, confirmed_snapshot_hash: 'frozen',
    promotion_snapshot_hash: 'promotion', answerability_plan_id: 'plan', preparation_id: 'prep', preparation_source_hash: 'source',
    deferred: { open_dependencies: ['Effect remains unknown'], known_gaps: [], dependency_risks: [], early_check_obligations: [] } };
  for (const fault of ['missing', 'source', 'preparation', 'authorization', 'wrong-attempt', 'recovery'] as const) {
    const confirmations = new InMemoryPaperImplementationHumanConfirmationRepository();
    const harness = await createHarness({ start: false, canStartSource: async () => source, n7QueueReview: { confirmations } });
    const run = harness.fixture.prerequisite.run;
    const authorization = (await harness.repository.authorizationRepository.listByImplementationProject('project-1'))[0]!.authorization;
    const catalogue = createN7DeferredCatalogue(source);
    const review: N7QueueDeferredReview = { confirmation_record_id: 'review', mapping: {
      schema_version: 'n7_deferred_mapping@v1', catalogue_hash: catalogue.catalogue_hash,
      entries: catalogue.items.map((item) => ({ item_id: item.item_id, disposition: 'research_unknown', rationale: 'Outcome is unknown.' })) } };
    await confirmations.createHumanConfirmationRecord({ confirmation_record_id: 'review', implementation_project_id: 'project-1',
      confirmation_scope: 'work_order_admission', target_refs: [{ ref_type: 'experiment_run', ref_id: run.run_id, version_id: run.run_manifest_hash }],
      reviewed_sources: [{ source_ref: { ref_type: 'n7_queue_execution', ref_id: run.run_id },
        source_hash: hashN7QueueReview(run, 'first-submit', { source, review, authorization_ref: n7QueueAuthorizationRef(authorization) }) }],
      gate_result_refs: [], rationale: 'Reviewed execution.', confirmed_by_actor_type: 'human', confirmed_by_actor_id: 'reviewer',
      status: 'active', created_at: REAL_PROVIDER_TEST_NOW });
    await harness.intake.startForApi(run.run_id, { business_idempotency_key: 'first-submit', n7_deferred_review: review });
    if (fault === 'recovery') {
      harness.client.loseCreateResponse = true;
      harness.client.visibleAfterListCount = Number.MAX_SAFE_INTEGER;
      assert.equal((await harness.worker({ canSubmitSource: async () => source }).runOnce()).released_count, 2);
      harness.client.visibleAfterListCount = 0;
    }
    const find = harness.repository.findRealProviderExecutionStart.bind(harness.repository);
    harness.repository.findRealProviderExecutionStart = async (...args) => {
      const outcome = await find(...args);
      assert.ok(outcome);
      if (fault === 'missing') outcome.events = outcome.events.filter((event) => !event.event_snapshot.n7_queue_receipt);
      if (fault === 'recovery') outcome.events.find((event) => event.event_snapshot.n7_queue_receipt)!.event_hash = 'drifted';
      if (fault === 'wrong-attempt') outcome.attempts[0]!.workflow_request_hash = 'another-request';
      if (fault === 'authorization') {
        const snapshot = readN7QueueReceiptSnapshot(outcome, 'first-submit');
        assert.ok(snapshot?.native_review);
        snapshot.native_review.authorization_ref.version_id = 'old-budget';
        const anchor = outcome.events.find((event) => event.event_snapshot.n7_queue_receipt)!;
        anchor.event_snapshot = { ...anchor.event_snapshot, n7_queue_receipt: snapshot };
      }
      return outcome;
    };
    const current = { ...source, ...(fault === 'source' ? { promotion_snapshot_hash: 'changed' } : {}),
      ...(fault === 'preparation' ? { preparation_id: 'other-prep' } : {}) };
    const worker = harness.worker({ canSubmitSource: async () => current, now: () => '2026-07-23T00:00:10.000Z' });
    const result = await worker.runOnce();
    if (fault === 'recovery') {
      assert.equal(result.completed_count, 2);
      assert.equal(harness.client.createCount, 2);
      for (const attempt of harness.repository.snapshot().attempts) {
        const submitted = (await harness.repository.listAttemptEvents(attempt.id)).find((event) => event.event_type === 'submitted');
        assert.equal(submitted?.event_snapshot.n7_queue_acceptance_ref, undefined);
        assert.equal(submitted?.event_snapshot.reason_code, 'N7_QUEUE_ACCEPTANCE_UNVERIFIED');
        await harness.intake.cancelForApi(attempt.id, { business_idempotency_key: `cancel-${attempt.id}` });
      }
      await worker.runOnce();
      assert.equal(harness.client.stopCount, 2);
      assert.equal(harness.client.createCount, 2);
      continue;
    }
    assert.equal(result.terminal_count, 2, fault);
    assert.equal(harness.client.tokenReads, 0, fault);
    assert.equal(harness.client.createCount, 0, fault);
    assert.ok(harness.repository.snapshot().attempts.every((attempt) => attempt.terminal_reason_code === 'real_provider_failed'));
  }
});

for (const version of ['legacy', 'v2'] as const) {
test(`native D2 and D4 queue duties require original managed evidence bound to the preparation (${version})`, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'n7-queue-evidence-'));
  try {
    const confirmations = new InMemoryPaperImplementationHumanConfirmationRepository();
    const legacySource = { contract: { ref_id: 'question', version_id: 'v2' }, confirmed_snapshot_hash: 'frozen',
      promotion_snapshot_hash: 'promotion', answerability_plan_id: 'plan', preparation_id: 'prep', preparation_source_hash: 'source',
      deferred: { open_dependencies: ['Review exact materials', 'Review bounded batch'], known_gaps: [], dependency_risks: [], early_check_obligations: [] } };
    const source = version === 'v2' ? n7ActionReviewSourceFixture(legacySource, { open_dependencies: [
      { category: 'D2', action: 'offline_measurement' }, { category: 'D4', action: 'offline_measurement' } ] }) : legacySource;
    const catalogue = createN7DeferredCatalogue(source);
    const pin = async (name: string) => { const path = join(dir, name); await writeFile(path, name); return { path, sha256: digestN7Bytes(name) }; };
    const journal = join(dir, 'journal');
    await writeFile(journal, '');
    const protocol: N7OfflineProtocol = { protocol_id: 'material-batch', preparation_id: 'prep', source_hash: 'source', partition_id: 'batch',
      targets: { offline_measurement: [await pin('material')] }, evidence: { D2: await pin('materials-review'), D3: await pin('interface'), D4: await pin('batch-review') } };
    protocol.deferred_mapping = { schema_version: 'n7_deferred_mapping@v1', catalogue_hash: catalogue.catalogue_hash,
      entries: catalogue.items.map((item, index) => ({ item_id: item.item_id, disposition: 'deferred_spec', rationale: 'Reviewed at managed material handoff.',
        bindings: [{ category: index === 0 ? 'D2' : 'D4', action: 'offline_measurement',
          target_ref: { ref_type: 'n7_access_partition', ref_id: 'batch' }, required_evidence: [index === 0 ? protocol.evidence.D2! : protocol.evidence.D4!] }] })) };
    const access = new N7OfflineAccessService(journal, { resolve: async () => ({ sourceHash: 'source', frozenAt: '2026-07-22T00:00:00Z', n7Source: source }),
      now: () => REAL_PROVIDER_TEST_NOW });
    const delivered = await access.offlineMeasurement(protocol, 'release');
    assert.ok(delivered.recorded_obligation_receipt);
    const evidenceRef = delivered.recorded_obligation_receipt.receipt_ref;
    let evidenceAvailable = false;
    const harness = await createHarness({ start: false, canStartSource: async () => source,
      questionContractPolicy: version === 'v2' ? 'topic-selection-question-contract@v2' : 'topic-selection-question-contract@v1',
      n7QueueReview: { confirmations, readManagedReceipt: async (ref) => {
        if (!evidenceAvailable) throw new Error('Owner is unavailable.');
        return readN7ManagedReceiptByReference(journal, ref);
      } } });
    const run = harness.fixture.prerequisite.run;
    const review: N7QueueDeferredReview = { confirmation_record_id: 'material-queue-review', mapping: {
      schema_version: 'n7_deferred_mapping@v1', catalogue_hash: catalogue.catalogue_hash,
      entries: catalogue.items.map((item, index) => ({ item_id: item.item_id, disposition: 'deferred_spec', rationale: 'Use the exact managed report at this Run.',
        bindings: [...(version === 'v2' ? [{ category: index === 0 ? 'D2' as const : 'D4' as const,
          action: 'offline_measurement' as const, target_ref: { ref_type: 'n7_access_partition', ref_id: 'batch' },
          required_evidence: [index === 0 ? protocol.evidence.D2! : protocol.evidence.D4!] }] : []), { category: index === 0 ? 'D2' : 'D4', action: 'queue_execution',
          target_ref: { ref_type: 'experiment_run', ref_id: run.run_id, version_id: run.run_manifest_hash }, required_evidence_refs: [evidenceRef] }] })) } };
    const request = { business_idempotency_key: 'managed-evidence-queue', n7_deferred_review: review };
    const failedEvidence = (error: unknown) => error instanceof AppError && error.details?.reason_code === 'N7_DEFERRED_EVIDENCE_UNVERIFIED';
    await assert.rejects(harness.intake.startForApi(run.run_id, request), failedEvidence);
    evidenceAvailable = true;
    source.preparation_source_hash = 'different-preparation-source';
    await assert.rejects(harness.intake.startForApi(run.run_id, request), failedEvidence);
    source.preparation_source_hash = 'source';
    assert.equal(harness.repository.snapshot().attempts.length, 0);
    const authorization = (await harness.repository.authorizationRepository.listByImplementationProject('project-1'))[0]!;
    assert.equal(authorization.usage.active_reservation_count, 0);
    const reviewedHash = hashN7QueueReview(run, request.business_idempotency_key, { source, review,
      authorization_ref: n7QueueAuthorizationRef(authorization.authorization) });
    await confirmations.createHumanConfirmationRecord({ confirmation_record_id: review.confirmation_record_id, implementation_project_id: 'project-1',
      confirmation_scope: 'work_order_admission', target_refs: [{ ref_type: 'experiment_run', ref_id: run.run_id, version_id: run.run_manifest_hash }],
      reviewed_sources: [{ source_ref: { ref_type: 'n7_queue_execution', ref_id: run.run_id }, source_hash: reviewedHash }],
      gate_result_refs: [], rationale: 'Reviewed the original managed reports against this Run and source.', confirmed_by_actor_type: 'human',
      confirmed_by_actor_id: 'reviewer', status: 'active', created_at: REAL_PROVIDER_TEST_NOW });
    const history = await readFile(journal, 'utf8');
    await writeFile(journal, history.replace('"preparation_id":"prep"', '"preparation_id":"tampered-prep"'));
    await assert.rejects(harness.intake.startForApi(run.run_id, request), failedEvidence);
    assert.equal((await confirmations.findHumanConfirmationRecordById('project-1', review.confirmation_record_id))?.consumed_at ?? null, null);
    await writeFile(journal, history);
    const queued = await harness.intake.startForApi(run.run_id, request);
    assert.deepEqual(queued.obligation_receipts?.filter((item) => item.category === 'D2' || item.category === 'D4')
      .map(({ category, status, native_obligation_ids }) => [category, status, native_obligation_ids?.length]),
    [['D2', 'accepted', 1], ['D4', 'accepted', 1]]);
    assert.equal(await readFile(journal, 'utf8'), history, 'Queue reads evidence metadata without another material access.');
    assert.equal(harness.client.createCount, 0);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
}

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

test('a legacy queue acceptance cannot authorize newly applicable native obligations at first create', async () => {
  const source = { contract: { ref_id: 'question', version_id: 'v2' }, confirmed_snapshot_hash: 'frozen' };
  const harness = await createHarness({ start: false, canStartSource: async () => source });
  await harness.intake.startForApi(harness.fixture.prerequisite.run.run_id, { business_idempotency_key: 'legacy-native' });
  const full = { ...source, promotion_snapshot_hash: 'promotion', answerability_plan_id: 'plan',
    preparation_id: 'prep', preparation_source_hash: 'source',
    deferred: { open_dependencies: ['Review the execution configuration'], known_gaps: [], dependency_risks: [], early_check_obligations: [] } };
  assert.equal((await harness.worker({ canSubmitSource: async () => full }).runOnce()).terminal_count, 2);
  assert.equal(harness.client.createCount, 0);
  assert.equal(harness.client.tokenReads, 0);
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
