import { createHfJobsExecutionFixture, issueHfJobsTestAuthorization } from '../services/experiment-foundation-hf-jobs-v1-test-fixture.js';
import assert from 'node:assert/strict';
import test from 'node:test';

import Fastify from 'fastify';

import {
  ExperimentFoundationRealProviderV2Controller,
} from '../controllers/experiment-foundation-real-provider-v2-controller.js';
import {
  InMemoryExperimentFoundationExecutionV2Repository,
} from '../repositories/in-memory-experiment-foundation-execution-v2-repository.js';
import {
  ExperimentFoundationRealProviderIntakeV2Service,
} from '../services/experiment-foundation-real-provider-intake-v2-service.js';
import {
  REAL_PROVIDER_TEST_NOW,
} from '../services/experiment-foundation-real-provider-v2-test-fixture.js';
import {
  registerExperimentFoundationRealProviderV2Routes,
} from './experiment-foundation-real-provider-v2-routes.js';

test('M7 real-provider product route remains zero-write while intake capability is off', async () => {
  const harness = await createRouteHarness(false);
  const response = await harness.app.inject({
    method: 'POST',
    url: `/experiment-foundation/v2/runs/${harness.runId}/real-provider-executions`,
    payload: { business_idempotency_key: 'route-real-1' },
  });

  assert.equal(response.statusCode, 409);
  assert.equal(response.json().error.details.reason_code, 'EF_V2_REAL_PROVIDER_INTAKE_DISABLED');
  assert.equal(harness.repository.snapshot().attempts.length, 0);
  await harness.app.close();
});

test('M7 real-provider product route creates one exact two-cell intake and replays', async () => {
  const harness = await createRouteHarness(true);
  const url = `/experiment-foundation/v2/runs/${harness.runId}/real-provider-executions`;
  const first = await harness.app.inject({
    method: 'POST',
    url,
    payload: { business_idempotency_key: 'route-real-1' },
  });
  const replay = await harness.app.inject({
    method: 'POST',
    url,
    payload: { business_idempotency_key: 'route-real-1' },
  });
  const forbidden = await harness.app.inject({
    method: 'POST',
    url,
    payload: {
      business_idempotency_key: 'route-real-2',
      payload_hash: `sha256:${'f'.repeat(64)}`,
    },
  });

  assert.equal(first.statusCode, 201);
  assert.equal(replay.statusCode, 200);
  assert.equal(forbidden.statusCode, 400);
  assert.equal(first.json().execution_attempts.length, 2);
  assert.equal(first.json().provider_payloads[0].payload_schema, 'HfJobsCreateJobPayload@v1');
  assert.ok(first.json().execution_attempts.every(
    (attempt: { execution_mode: string }) => attempt.execution_mode === 'real_provider',
  ));
  assert.equal(JSON.stringify(first.json()).includes('workspace-secret-ref'), false);
  assert.equal(harness.repository.snapshot().attempts.length, 2);
  await harness.app.close();
});

async function createRouteHarness(enabled: boolean, authorized = true, controlEnabled = false) {
  const fixture = createHfJobsExecutionFixture();
  const repository = new InMemoryExperimentFoundationExecutionV2Repository({
    realProviderPrerequisites: [fixture.prerequisite],
  });
  if (authorized) await issueHfJobsTestAuthorization(repository.authorizationRepository);
  let sequence = 0;
  const service = new ExperimentFoundationRealProviderIntakeV2Service({
    repository,
    authorizationRepository: repository.authorizationRepository,
    priceSource: async () => 167,
    cycleClosureLookup: { isCycleClosed: async () => false },
    executionBundleResolver: {
      resolveActiveReadyExact: async () => ({ revision: fixture.bundle }),
    },
    profileResolver: async () => fixture.profile,
    intakeEnabled: () => enabled,
    controlEnabled: () => controlEnabled,
    now: () => REAL_PROVIDER_TEST_NOW,
    idGenerator: (kind) => `${kind}-${sequence += 1}`,
  });
  const app = Fastify({ logger: false });
  await registerExperimentFoundationRealProviderV2Routes(
    app,
    new ExperimentFoundationRealProviderV2Controller(service),
  );
  await app.ready();
  return { app, repository, runId: fixture.prerequisite.run.run_id };
}


test('HF admission refusal survives the route response serializer with its precise reason', async () => {
  const harness = await createRouteHarness(true, false);
  try {
    const response = await harness.app.inject({ method: 'POST',
      url: `/experiment-foundation/v2/runs/${harness.runId}/real-provider-executions`,
      payload: { business_idempotency_key: 'not-authorized' } });
    assert.equal(response.statusCode, 422);
    assert.equal(response.json().error.details.reason_code, 'EXECUTION_AUTHORIZATION_NOT_FOUND');
    assert.equal(harness.repository.snapshot().attempts.length, 0);
  } finally { await harness.app.close(); }
});

test('real-provider cancel route is zero-write while control capability is off', async () => {
  const harness = await createRouteHarness(true);
  try {
    const response = await harness.app.inject({ method: 'POST',
      url: '/experiment-foundation/v2/execution-attempts/attempt-1/real-provider-cancel',
      payload: { business_idempotency_key: 'cancel-off' } });
    assert.equal(response.statusCode, 409);
    assert.equal(response.json().error.details.reason_code, 'EF_V2_REAL_PROVIDER_CONTROL_DISABLED');
    assert.equal(harness.repository.snapshot().commands.length, 0);
  } finally { await harness.app.close(); }
});

test('real-provider cancel route cancels a pre-submit Attempt, replays, and refuses terminal re-cancel', async () => {
  const harness = await createRouteHarness(true, true, true);
  try {
    const started = await harness.app.inject({ method: 'POST',
      url: `/experiment-foundation/v2/runs/${harness.runId}/real-provider-executions`,
      payload: { business_idempotency_key: 'route-real-1' } });
    const attemptId: string = started.json().execution_attempts[0].execution_attempt_id;
    const url = `/experiment-foundation/v2/execution-attempts/${attemptId}/real-provider-cancel`;
    const first = await harness.app.inject({ method: 'POST', url, payload: { business_idempotency_key: 'cancel-1' } });
    const replay = await harness.app.inject({ method: 'POST', url, payload: { business_idempotency_key: 'cancel-1' } });
    const other = await harness.app.inject({ method: 'POST', url, payload: { business_idempotency_key: 'cancel-2' } });
    const missing = await harness.app.inject({ method: 'POST',
      url: '/experiment-foundation/v2/execution-attempts/missing/real-provider-cancel',
      payload: { business_idempotency_key: 'cancel-1' } });
    const badReason = await harness.app.inject({ method: 'POST', url,
      payload: { business_idempotency_key: 'cancel-3', reason_code: 'manual_reconcile' } });

    assert.equal(first.statusCode, 202);
    assert.equal(first.json().execution_attempt.lifecycle_state, 'cancelled');
    assert.equal(first.json().execution_attempt.execution_mode, 'real_provider');
    assert.equal(replay.statusCode, 202);
    assert.deepEqual(replay.json(), first.json());
    assert.equal(other.statusCode, 409);
    assert.equal(missing.statusCode, 404);
    assert.equal(badReason.statusCode, 400);
    assert.equal(harness.repository.snapshot().commands.filter((command) => command.operation === 'cancel').length, 1);
  } finally { await harness.app.close(); }
});
