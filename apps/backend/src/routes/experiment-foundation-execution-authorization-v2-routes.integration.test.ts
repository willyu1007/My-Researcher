import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type {
  ExperimentFoundationExecutionAuthorizationV2CommandResponse,
  ExperimentFoundationExecutionAuthorizationV2ReadResponse,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-authorization-v2-contracts';
import { ExperimentFoundationExecutionAuthorizationV2Controller } from '../controllers/experiment-foundation-execution-authorization-v2-controller.js';
import { InMemoryExperimentFoundationExecutionAuthorizationV2Repository } from '../repositories/in-memory-experiment-foundation-execution-authorization-v2-repository.js';
import { ExperimentFoundationExecutionAuthorizationV2Service } from '../services/experiment-foundation-execution-authorization-v2-service.js';
import { registerExperimentFoundationExecutionAuthorizationV2Routes } from './experiment-foundation-execution-authorization-v2-routes.js';
import { executionAuthorizationIssueV2 as issueRequest, EXECUTION_AUTHORIZATION_TEST_NOW as now } from '../test-support/experiment-foundation-execution-authorization-v2-test-fixture.js';

const base = '/experiment-foundation/v2/execution-authorizations';
const list = '/experiment-foundation/v2/implementation-projects/pi-1/execution-authorizations';

test('four authorization routes issue, replay, read usage, list newest first and revoke', async () => {
  const app = await application(true);
  try {
    const issued = await app.inject({ method: 'POST', url: base, payload: issueRequest({ allowed_flavors: ['t4-small', 'cpu-basic'] }) });
    assert.equal(issued.statusCode, 201);
    const result = issued.json<ExperimentFoundationExecutionAuthorizationV2CommandResponse>();
    const id = result.authorization.authorization_id;
    assert.deepEqual(result.authorization.allowed_flavors, ['cpu-basic', 't4-small']);
    assert.deepEqual(result.usage, { committed_micro_usd: 0, remaining_micro_usd: 10_000_000_000, active_reservation_count: 0 });
    const replay = await app.inject({ method: 'POST', url: base, payload: issueRequest() });
    assert.equal(replay.statusCode, 200);
    assert.deepEqual(replay.json(), { ...result, replayed: true });
    const conflict = await app.inject({ method: 'POST', url: base, payload: issueRequest({ business_idempotency_key: 'other' }) });
    assert.equal(conflict.statusCode, 409);
    assert.equal(conflict.json().error.details.reason_code, 'EXECUTION_AUTHORIZATION_ALREADY_ACTIVE');
    const read = await app.inject({ method: 'GET', url: `${base}/${id}` });
    assert.equal(read.statusCode, 200);
    assert.deepEqual(read.json(), { authorization: result.authorization, usage: result.usage });
    const revoke = await app.inject({ method: 'POST', url: `${base}/${id}/revocations`, payload: { business_idempotency_key: 'revoke-1', reason: 'Done' } });
    assert.equal(revoke.statusCode, 200);
    assert.equal(revoke.json().authorization.revocation_reason, 'Done');
    assert.equal(revoke.json().authorization.state_version, 2);
    const second = await app.inject({ method: 'POST', url: base, payload: issueRequest({ business_idempotency_key: 'issue-2' }) });
    assert.equal(second.statusCode, 201);
    const listed = await app.inject({ method: 'GET', url: list });
    assert.equal(listed.statusCode, 200);
    assert.equal(listed.json<ExperimentFoundationExecutionAuthorizationV2ReadResponse[]>().length, 2);
    const missing = await app.inject({ method: 'GET', url: `${base}/missing` });
    assert.equal(missing.statusCode, 404);
    assert.equal(missing.json().error.details.reason_code, 'EXECUTION_AUTHORIZATION_NOT_FOUND');
  } finally { await app.close(); }
});

test('authorization routes reject invalid bounds, expiry, duplicates and caller-authored fields', async () => {
  const app = await application(true);
  try {
    for (const patch of [
      { provider_namespace: '-bad' }, { provider_namespace: 'x'.repeat(97) },
      { allowed_flavors: [] }, { allowed_flavors: ['cpu-basic', 'cpu-basic'] }, { allowed_flavors: ['CPU'] },
      { allowed_flavors: Array.from({ length: 17 }, (_, index) => `flavor-${index}`) },
      { spend_ceiling_micro_usd: 0 }, { spend_ceiling_micro_usd: 1_000_000_000_001 },
      { spend_ceiling_micro_usd: 1.5 }, { max_concurrency: 17 }, { max_timeout_seconds: 59 },
      { max_timeout_seconds: 604_801 }, { expires_at: now }, { expires_at: 'tomorrow' },
      { authorization_id: 'caller' }, { provider: 'hf_jobs' }, { usage: {} },
    ]) {
      const response = await app.inject({ method: 'POST', url: base, payload: { ...issueRequest(), ...patch } });
      assert.equal(response.statusCode, 400, JSON.stringify(patch));
      assert.equal(response.json().error.details.reason_code, 'EXECUTION_AUTHORIZATION_COMMAND_INVALID');
    }
    for (const reason of ['', 'x'.repeat(501)]) {
      assert.equal((await app.inject({ method: 'POST', url: `${base}/missing/revocations`, payload: { business_idempotency_key: 'revoke', reason } })).statusCode, 400);
    }
  } finally { await app.close(); }
});

test('all four routes return the stable disabled shape without repository access', async () => {
  const app = await application(false);
  try {
    for (const request of [
      { method: 'POST' as const, url: base, payload: issueRequest() },
      { method: 'POST' as const, url: `${base}/missing/revocations`, payload: { business_idempotency_key: 'revoke', reason: 'Done' } },
      { method: 'GET' as const, url: `${base}/missing` },
      { method: 'GET' as const, url: list },
    ]) {
      const response = await app.inject(request);
      assert.equal(response.statusCode, 409);
      assert.equal(response.json().error.code, 'VERSION_CONFLICT');
      assert.equal(response.json().error.details.reason_code, 'EF_V2_EXECUTION_AUTHORIZATION_DISABLED');
    }
  } finally { await app.close(); }
});

async function application(enabled: boolean, identityResolver = async () => ({ name: 'researcher' })) {
  const app = Fastify({ logger: false });
  const repository = enabled ? new InMemoryExperimentFoundationExecutionAuthorizationV2Repository()
    : new Proxy(new InMemoryExperimentFoundationExecutionAuthorizationV2Repository(), { get() { throw new Error('unexpected repository access'); } });
  const service = new ExperimentFoundationExecutionAuthorizationV2Service(repository, { enabled: () => enabled, now: () => now, identityResolver });
  await registerExperimentFoundationExecutionAuthorizationV2Routes(app, new ExperimentFoundationExecutionAuthorizationV2Controller(service));
  return app;
}


test('authorization route refuses mismatched and unavailable token identities without issuing a receipt', async () => {
  let unavailable = false;
  let owner = 'other';
  let lookups = 0;
  const app = await application(true, async () => {
    lookups += 1;
    if (unavailable) throw new Error('hf_PRIVATE');
    return { name: owner };
  });
  try {
    for (const code of ['EXECUTION_AUTHORIZATION_NAMESPACE_MISMATCH', 'EXECUTION_AUTHORIZATION_IDENTITY_UNAVAILABLE']) {
      const response = await app.inject({ method: 'POST', url: base, payload: issueRequest() });
      assert.equal(response.statusCode, 409);
      assert.equal(response.json().error.details.reason_code, code);
      assert.equal(response.body.includes('hf_PRIVATE'), false);
      assert.deepEqual((await app.inject({ method: 'GET', url: list })).json(), []);
      unavailable = true;
    }
    unavailable = false;
    owner = 'researcher';
    assert.equal((await app.inject({ method: 'POST', url: base, payload: issueRequest() })).statusCode, 201);
    unavailable = true;
    assert.equal((await app.inject({ method: 'POST', url: base, payload: issueRequest() })).statusCode, 200);
    assert.equal(lookups, 3);
  } finally { await app.close(); }
});
