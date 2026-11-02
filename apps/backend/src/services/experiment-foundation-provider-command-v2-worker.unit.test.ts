import assert from 'node:assert/strict';
import test from 'node:test';

import type {
  ExperimentFoundationV2TrainingTaskOutputKey,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-v2-contracts';

import { InMemoryExperimentFoundationExecutionV2Repository } from '../repositories/in-memory-experiment-foundation-execution-v2-repository.js';
import {
  DeterministicFakeAliyunPaiDlcTransport,
} from './experiment-foundation-v2-deterministic-fake-provider.js';
import { ExperimentFoundationExecutionV2Service } from './experiment-foundation-execution-v2-service.js';
import {
  buildPackBExecutionPrerequisite,
  deterministicPackBIdGenerator,
  deterministicPackBWorkerIdGenerator,
  mutablePackBClock,
  passingPackBReadinessRevalidator,
} from '../test-support/experiment-foundation-execution-v2-test-fixture.js';
import { ExperimentFoundationProviderCommandV2Worker } from './experiment-foundation-provider-command-v2-worker.js';

const OPEN_CYCLE_LOOKUP = {
  async isCycleClosed() {
    return false;
  },
};

function createHarness(options: {
  cellCount?: number;
  outputKeys?: ExperimentFoundationV2TrainingTaskOutputKey[];
  transport?: DeterministicFakeAliyunPaiDlcTransport;
} = {}) {
  const prerequisite = buildPackBExecutionPrerequisite({
    cellCount: options.cellCount ?? 1,
  });
  if (options.outputKeys) {
    prerequisite.cells[0]!.task_spec.io_snapshot.output_keys = [...options.outputKeys];
  }
  const repository = new InMemoryExperimentFoundationExecutionV2Repository({
    prerequisites: [prerequisite],
  });
  const clock = mutablePackBClock();
  const service = new ExperimentFoundationExecutionV2Service({
    repository,
    cycleClosureLookup: OPEN_CYCLE_LOOKUP,
    readinessRevalidator: passingPackBReadinessRevalidator(prerequisite),
    intakeEnabled: () => true,
    now: clock.now,
    idGenerator: deterministicPackBIdGenerator('worker_harness_service'),
  });
  const transport = options.transport ?? new DeterministicFakeAliyunPaiDlcTransport();
  const worker = new ExperimentFoundationProviderCommandV2Worker({
    repository,
    transport,
    leaseOwner: 'pack-b-worker-one',
    now: clock.now,
    idGenerator: deterministicPackBWorkerIdGenerator('worker_harness_worker'),
  });
  return { prerequisite, repository, clock, service, transport, worker };
}

test('PB07 durable worker runs submit -> sync -> reconcile -> collection -> collect for every exact cell', async () => {
  const harness = createHarness({ cellCount: 2 });
  const started = await harness.service.startWorkflowSimulation(
    harness.prerequisite.run.run_id,
    { business_idempotency_key: 'pack-b-worker-golden' },
  );

  const result = await harness.worker.drainUntilIdle();
  const snapshot = harness.repository.snapshot();

  assert.deepEqual(result, {
    claimed_count: 8,
    completed_count: 8,
    released_count: 0,
    terminal_count: 0,
  });
  assert.equal(snapshot.attempts.length, 2);
  assert.ok(snapshot.attempts.every((attempt) => (
    attempt.lifecycle_state === 'succeeded'
    && attempt.state_version === 3
    && attempt.terminal_reason_code === 'simulation_succeeded'
    && attempt.external_job_ref !== null
  )));
  assert.equal(snapshot.commands.length, 8);
  assert.ok(snapshot.commands.every((command) => command.state === 'succeeded'));
  assert.equal(snapshot.collections.length, 2);
  assert.ok(snapshot.collections.every((collection) => (
    collection.collection_state === 'collected'
    && collection.state_version === 1
  )));
  assert.equal(snapshot.outputs.length, 2);
  assert.ok(snapshot.outputs.every((output) => output.output_class === 'diagnostic_only'));
  assert.equal(snapshot.events.length, 12);

  const ledger = harness.transport.getOperationLedger();
  assert.equal(ledger.length, 8);
  for (const attempt of started.execution_attempts) {
    const attemptLedger = ledger.filter(
      (entry) => entry.provider_idempotency_key === attempt.provider_idempotency_key,
    );
    assert.deepEqual(
      attemptLedger.map((entry) => entry.operation),
      ['submit', 'sync', 'reconcile', 'collect'],
    );
    assert.ok(attemptLedger.every((entry) => (
      entry.payload_hash === attempt.provider_payload_hash
      && entry.provider_idempotency_key === attempt.provider_idempotency_key
      && entry.external_job_ref === attemptLedger[0].external_job_ref
      && entry.real_network_request_count === 0
      && entry.create_job_call_count === 0
    )));
  }
  assert.deepEqual(harness.transport.getNetworkCensus(), {
    real_network_request_count: 0,
    create_job_call_count: 0,
  });
});

test('PB10 cancel during a leased submit persists and converges after submit recovery', async () => {
  const harness = createHarness();
  const started = await harness.service.startWorkflowSimulation(
    harness.prerequisite.run.run_id,
    { business_idempotency_key: 'pack-b-cancel-during-submit-lease' },
  );
  const attemptId = started.execution_attempts[0].execution_attempt_id;
  const claimedAt = harness.clock.now();
  const leasedSubmit = (await harness.repository.claimCommands({
    lease_owner: 'crashed-submit-worker',
    claimed_at: claimedAt,
    lease_expires_at: new Date(Date.parse(claimedAt) + 30_000).toISOString(),
    limit: 1,
    command_kinds: ['submit'],
  }))[0]!;
  assert.equal(leasedSubmit.operation, 'submit');

  const request = {
    business_idempotency_key: 'pack-b-cancel-during-submit-control',
    reason_code: 'operator_cancelled' as const,
  };
  const pending = await harness.service.cancelExecutionAttempt(attemptId, request);
  const replay = await harness.service.cancelExecutionAttempt(attemptId, request);
  const afterIntent = harness.repository.snapshot();
  assert.equal(pending.lifecycle_state, 'prepared');
  assert.equal(replay.lifecycle_state, 'prepared');
  assert.deepEqual(afterIntent.events.map((event) => event.event_type), ['created']);
  assert.deepEqual(
    afterIntent.commands.map((command) => [
      command.command_sequence,
      command.operation,
      command.state,
    ]),
    [
      [1, 'submit', 'claimed'],
      [2, 'cancel', 'pending'],
    ],
  );

  assert.deepEqual(await harness.worker.runOnce(), {
    claimed_count: 0,
    completed_count: 0,
    released_count: 0,
    terminal_count: 0,
  });
  harness.clock.advance(30_001);
  const recoveredSubmit = await harness.worker.runOnce();
  assert.equal(recoveredSubmit.completed_count, 1);
  const afterSubmit = harness.repository.snapshot();
  assert.equal(afterSubmit.attempts[0].lifecycle_state, 'submitted');
  assert.deepEqual(
    afterSubmit.commands.map((command) => [command.command_sequence, command.operation]),
    [[1, 'submit'], [2, 'cancel'], [3, 'sync']],
  );

  const cancelled = await harness.worker.runOnce();
  const final = harness.repository.snapshot();
  assert.deepEqual(cancelled, {
    claimed_count: 2,
    completed_count: 1,
    released_count: 0,
    terminal_count: 1,
  });
  assert.equal(final.attempts[0].lifecycle_state, 'cancelled');
  assert.deepEqual(
    final.events.map((event) => event.event_type),
    ['created', 'submitted', 'cancelled'],
  );
  assert.deepEqual(
    harness.transport.getOperationLedger().map((entry) => entry.operation),
    ['submit', 'cancel'],
  );
  assert.equal(final.commands.filter((command) => command.operation === 'cancel').length, 1);
});

test('PB15 committed commands keep draining after the branch head advances', async () => {
  const prerequisite = buildPackBExecutionPrerequisite({ cellCount: 1 });
  const repository = new InMemoryExperimentFoundationExecutionV2Repository({
    prerequisites: [prerequisite],
  });
  const clock = mutablePackBClock();
  const service = new ExperimentFoundationExecutionV2Service({
    repository,
    cycleClosureLookup: OPEN_CYCLE_LOOKUP,
    readinessRevalidator: passingPackBReadinessRevalidator(prerequisite),
    intakeEnabled: () => true,
    now: clock.now,
    idGenerator: deterministicPackBIdGenerator('head_advance_service'),
  });
  await service.startWorkflowSimulation(
    prerequisite.run.run_id,
    { business_idempotency_key: 'pack-b-committed-before-head-advance' },
  );

  repository.seedPrerequisite({
    ...prerequisite,
    latest_branch_head_acknowledgement: {
      ...prerequisite.latest_branch_head_acknowledgement,
      inbox_id: 'ef_inbox_v2_newer_branch_head',
      event_id: 'pi_outbox_v2_newer_branch_head',
      event_payload_hash: `sha256:${'f'.repeat(64)}`,
      work_order_revision_id: 'pi_revision_v2_newer',
      work_order_revision_hash: `sha256:${'e'.repeat(64)}`,
      revision_sequence: prerequisite.run.external_pi_branch_revision_sequence + 1,
      run_id: 'ef_run_v2_newer',
      run_manifest_hash: `sha256:${'d'.repeat(64)}`,
    },
  });
  const transport = new DeterministicFakeAliyunPaiDlcTransport();
  const worker = new ExperimentFoundationProviderCommandV2Worker({
    repository,
    transport,
    leaseOwner: 'pack-b-worker-after-head-advance',
    now: clock.now,
    idGenerator: deterministicPackBWorkerIdGenerator('head_advance_worker'),
  });

  const drained = await worker.drainUntilIdle();
  const snapshot = repository.snapshot();
  assert.equal(drained.terminal_count, 0);
  assert.equal(snapshot.attempts[0].lifecycle_state, 'succeeded');
  assert.equal(snapshot.collections[0].collection_state, 'collected');
  assert.ok(snapshot.commands.every((command) => command.state === 'succeeded'));
  assert.equal(transport.getOperationLedger().length, 4);
});
