import assert from 'node:assert/strict';
import test from 'node:test';

import { InMemoryExperimentFoundationExecutionV2Repository } from '../repositories/in-memory-experiment-foundation-execution-v2-repository.js';
import { DeterministicFakeAliyunPaiDlcTransport } from './experiment-foundation-v2-deterministic-fake-provider.js';
import {
  ExperimentFoundationExecutionV2Service,
} from './experiment-foundation-execution-v2-service.js';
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

test('PB05 retry creates Attempts only for the failed cell and advances its cell-local sequence', async () => {
  const prerequisite = buildPackBExecutionPrerequisite({ retryCeiling: 2 });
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
    idGenerator: deterministicPackBIdGenerator('mixed_retry'),
  });
  const first = await service.startWorkflowSimulation(prerequisite.run.run_id, {
    business_idempotency_key: 'pack-b-mixed-retry-first',
  });
  const transport = new DeterministicFakeAliyunPaiDlcTransport([{
    operation: 'submit',
    invocation: 2,
    kind: 'malformed_response',
  }]);
  const worker = new ExperimentFoundationProviderCommandV2Worker({
    repository,
    transport,
    now: clock.now,
    idGenerator: deterministicPackBWorkerIdGenerator('mixed_retry_worker'),
  });
  await worker.drainUntilIdle();

  const firstCellId = first.execution_attempts[0].run_cell_id;
  const failedCellId = first.execution_attempts[1].run_cell_id;
  const beforeRetry = repository.snapshot();
  assert.equal(
    beforeRetry.attempts.find((attempt) => attempt.run_cell_id === firstCellId)?.lifecycle_state,
    'succeeded',
  );
  assert.equal(
    beforeRetry.attempts.find((attempt) => attempt.run_cell_id === failedCellId)?.lifecycle_state,
    'failed',
  );

  const retry = await service.startWorkflowSimulation(prerequisite.run.run_id, {
    business_idempotency_key: 'pack-b-mixed-retry-second',
  });
  const afterRetry = repository.snapshot();

  assert.equal(retry.execution_attempts.length, 1);
  assert.equal(retry.execution_attempts[0].run_cell_id, failedCellId);
  assert.equal(retry.execution_attempts[0].attempt_sequence, 2);
  assert.equal(afterRetry.attempts.length, 3);
  assert.equal(afterRetry.payloads.length, 2, 'retry exact-reuses the immutable cell payload');
  assert.equal(
    afterRetry.attempts.filter((attempt) => attempt.run_cell_id === firstCellId).length,
    1,
  );
});
