import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateExecutionAuthorizationAdmissionV2, assertExecutionReservationStillAuthorizedV2,
  ExecutionAuthorizationAdmissionErrorV2,
} from './experiment-foundation-execution-authorization-v2-admission.js';
import {
  executionAuthorizationV2, executionReservationV2, EXECUTION_AUTHORIZATION_TEST_NOW as now,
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

test('admission reports the first failure in the specified order, including exact boundaries', () => {
  const authorization = executionAuthorizationV2({ revoked_at: now, expires_at: now, allowed_flavors: ['t4-small'], max_timeout_seconds: 60, max_concurrency: 1, spend_ceiling_micro_usd: 1 });
  const input = { authorization, usage: { committed_micro_usd: 1, remaining_micro_usd: 0, active_reservation_count: 1 }, request: { flavor: 'cpu-basic', unit_cost_micro_usd_per_minute: 167, timeout_seconds: 61 }, now };
  const expected = [
    'EXECUTION_AUTHORIZATION_REVOKED', 'EXECUTION_AUTHORIZATION_EXPIRED',
    'EXECUTION_AUTHORIZATION_FLAVOR_NOT_ALLOWED', 'EXECUTION_AUTHORIZATION_TIMEOUT_EXCEEDED',
    'EXECUTION_AUTHORIZATION_CONCURRENCY_EXCEEDED', 'EXECUTION_AUTHORIZATION_CEILING_EXCEEDED',
  ];
  for (let index = 0; index < expected.length; index += 1) {
    assert.deepEqual(evaluateExecutionAuthorizationAdmissionV2(input), { admitted: false, reason_code: expected[index] });
    if (index === 0) authorization.revoked_at = null;
    if (index === 1) authorization.expires_at = '2026-10-24T00:00:00.000Z';
    if (index === 2) authorization.allowed_flavors = ['cpu-basic'];
    if (index === 3) authorization.max_timeout_seconds = 61;
    if (index === 4) input.usage.active_reservation_count = 0;
  }
  authorization.spend_ceiling_micro_usd = 335;
  assert.deepEqual(evaluateExecutionAuthorizationAdmissionV2(input), { admitted: true, reserved_micro_usd: 334 });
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

test('worker fence accepts a live reservation and refuses settled, revoked, expired or mismatched authority', () => {
  const input = { authorization: executionAuthorizationV2(), reservation: executionReservationV2(), now };
  assert.doesNotThrow(() => assertExecutionReservationStillAuthorizedV2(input));
  const reason = (expected: string) => (error: unknown) => error instanceof ExecutionAuthorizationAdmissionErrorV2 && error.reasonCode === expected;
  assert.throws(() => assertExecutionReservationStillAuthorizedV2({ ...input, reservation: executionReservationV2({ state: 'settled' }) }), reason('EXECUTION_RESERVATION_NOT_ACTIVE'));
  assert.throws(() => assertExecutionReservationStillAuthorizedV2({ ...input, authorization: executionAuthorizationV2({ revoked_at: now, expires_at: now }) }), reason('EXECUTION_AUTHORIZATION_REVOKED'));
  assert.throws(() => assertExecutionReservationStillAuthorizedV2({ ...input, authorization: executionAuthorizationV2({ expires_at: now }) }), reason('EXECUTION_AUTHORIZATION_EXPIRED'));
  assert.throws(() => assertExecutionReservationStillAuthorizedV2({ ...input, reservation: executionReservationV2({ authorization_id: 'other' }) }), reason('EXECUTION_RESERVATION_NOT_ACTIVE'));
});
