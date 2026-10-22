import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import {
  experimentFoundationExecutionAuthorizationV2IssueRequestSchema,
  experimentFoundationExecutionAuthorizationV2RevokeRequestSchema,
  experimentFoundationExecutionAuthorizationV2Schema,
  experimentFoundationExecutionReservationV2Schema,
  experimentFoundationExecutionAuthorizationV2ReadResponseSchema,
  experimentFoundationExecutionAuthorizationV2ListResponseSchema,
} from './experiment-foundation-execution-authorization-v2-contracts.js';

const now = '2026-10-23T00:00:00.000Z';
const envelope = {
  implementation_project_id: 'pi-1', provider_namespace: 'User.name-1', spend_ceiling_micro_usd: 1_000_000_000_000,
  allowed_flavors: ['cpu-basic'], max_concurrency: 16, max_timeout_seconds: 604_800, expires_at: now,
};

test('authorization contracts accept large integer totals and strictly bounded envelope input', async () => {
  const request = { ...envelope, business_idempotency_key: 'issue-1' };
  assert.equal(await validates(experimentFoundationExecutionAuthorizationV2IssueRequestSchema, request), true);
  for (const patch of [{ provider_namespace: '_bad' }, { allowed_flavors: ['a', 'a'] }, { allowed_flavors: [] }, { allowed_flavors: ['a_b'] }, { max_concurrency: 0 }, { max_timeout_seconds: 604_801 }, { spend_ceiling_micro_usd: 1_000_000_000_001 }, { extra: true }]) {
    assert.equal(await validates(experimentFoundationExecutionAuthorizationV2IssueRequestSchema, { ...request, ...patch }), false);
  }
  assert.equal(await validates(experimentFoundationExecutionAuthorizationV2RevokeRequestSchema, { business_idempotency_key: 'revoke', reason: 'Stop' }), true);
  assert.equal(await validates(experimentFoundationExecutionAuthorizationV2RevokeRequestSchema, { business_idempotency_key: 'revoke', reason: '' }), false);
});

test('authorization, usage, reservation and list schemas close every object boundary', async () => {
  const authorization = { ...envelope, authorization_id: 'auth-1', provider: 'hf_jobs', issued_at: now, revoked_at: null, revocation_reason: null, state_version: 1 };
  const usage = { committed_micro_usd: 4_000_000_000, remaining_micro_usd: 996_000_000_000, active_reservation_count: 1 };
  const read = { authorization, usage };
  const reservation = { reservation_id: 'reservation-1', authorization_id: 'auth-1', execution_attempt_id: 'attempt-1', flavor: 'cpu-basic', unit_cost_micro_usd_per_minute: 2_000_000_000, timeout_seconds: 61, reserved_micro_usd: 4_000_000_000, state: 'reserved', settled_micro_usd: null, created_at: now, settled_at: null };
  assert.equal(await validates(experimentFoundationExecutionAuthorizationV2Schema, authorization), true);
  assert.equal(await validates(experimentFoundationExecutionReservationV2Schema, reservation), true);
  assert.equal(await validates(experimentFoundationExecutionReservationV2Schema, { ...reservation, state: 'settled', settled_micro_usd: 0, settled_at: now }), true);
  assert.equal(await validates(experimentFoundationExecutionReservationV2Schema, { ...reservation, settled_micro_usd: -1 }), false);
  assert.equal(await validates(experimentFoundationExecutionReservationV2Schema, { ...reservation, unit_cost_micro_usd_per_minute: Number.MAX_SAFE_INTEGER + 1 }), false);
  assert.equal(await validates(experimentFoundationExecutionAuthorizationV2ReadResponseSchema, read), true);
  assert.equal(await validates(experimentFoundationExecutionAuthorizationV2ListResponseSchema, [read]), true);
  for (const invalid of [{ ...read, extra: true }, { ...read, authorization: { ...authorization, extra: true } }, { ...read, usage: { ...usage, extra: true } }]) {
    assert.equal(await validates(experimentFoundationExecutionAuthorizationV2ReadResponseSchema, invalid), false);
  }
});

async function validates(schema: Record<string, unknown>, payload: object): Promise<boolean> {
  const app = Fastify({ logger: false, ajv: { customOptions: { removeAdditional: false, coerceTypes: false } } });
  app.post('/validate', { schema: { body: schema } }, async () => ({ ok: true }));
  try { return (await app.inject({ method: 'POST', url: '/validate', payload })).statusCode === 200; }
  finally { await app.close(); }
}
