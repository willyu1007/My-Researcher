import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateExecutionAuthorizationAdmissionV2
  ,
} from './experiment-foundation-execution-authorization-v2-admission.js';
import {
  executionAuthorizationV2, EXECUTION_AUTHORIZATION_TEST_NOW as now,
} from '../test-support/experiment-foundation-execution-authorization-v2-test-fixture.js';

test('reservation rounds a partial minute up using integer micro-USD', () => {
  assert.deepEqual(evaluateExecutionAuthorizationAdmissionV2({
    authorization: {
      authorization_id: 'auth-1', provider: 'hf_jobs', provider_namespace: 'researcher',
      implementation_project_id: 'pi-1', spend_ceiling_micro_usd: 1_000_000,
      allowed_flavors: ['cpu-basic'], max_concurrency: 2, max_timeout_seconds: 300,
      issued_at: '2026-10-23T00:00:00.000Z', expires_at: '2026-10-24T00:00:00.000Z',
      revoked_at: null, revocation_reason: null, state_version: 1,
    },
    usage: { committed_micro_usd: 0, remaining_micro_usd: 1_000_000, active_reservation_count: 0 },
    request: { flavor: 'cpu-basic', unit_cost_micro_usd_per_minute: 167, timeout_seconds: 61 },
    now: '2026-10-23T12:00:00.000Z',
  }), { admitted: true, reserved_micro_usd: 334 });
});

test('ceil-minute arithmetic is exact above int32 and rejects unsafe integers and products', () => {
  const input = { authorization: executionAuthorizationV2(), usage: { committed_micro_usd: 0, remaining_micro_usd: 10_000_000_000, active_reservation_count: 0 }, request: { flavor: 'cpu-basic', unit_cost_micro_usd_per_minute: 2_000_000_000, timeout_seconds: 60 }, now };
  for (const [timeout, amount] of [[1, 2_000_000_000], [60, 2_000_000_000], [61, 4_000_000_000], [120, 4_000_000_000], [121, 6_000_000_000]]) {
    input.request.timeout_seconds = timeout!;
    assert.deepEqual(evaluateExecutionAuthorizationAdmissionV2(input), { admitted: true, reserved_micro_usd: amount });
  }
  for (const value of [0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => evaluateExecutionAuthorizationAdmissionV2({ ...input, request: { ...input.request, unit_cost_micro_usd_per_minute: value } }), RangeError);
    assert.throws(() => evaluateExecutionAuthorizationAdmissionV2({ ...input, request: { ...input.request, timeout_seconds: value } }), RangeError);
  }
  assert.throws(() => evaluateExecutionAuthorizationAdmissionV2({ ...input, request: { ...input.request, unit_cost_micro_usd_per_minute: Number.MAX_SAFE_INTEGER } }), RangeError);
  assert.throws(() => evaluateExecutionAuthorizationAdmissionV2({ ...input, usage: { ...input.usage, committed_micro_usd: Number.MAX_SAFE_INTEGER + 1 } }), RangeError);
});
