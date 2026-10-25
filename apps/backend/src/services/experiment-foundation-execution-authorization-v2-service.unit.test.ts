import assert from 'node:assert/strict';
import test from 'node:test';
import { AppError } from '../errors/app-error.js';
import { InMemoryExperimentFoundationExecutionAuthorizationV2Repository } from '../repositories/in-memory-experiment-foundation-execution-authorization-v2-repository.js';
import { ExperimentFoundationExecutionAuthorizationV2RepositoryConstraintError } from '../repositories/experiment-foundation-execution-authorization-v2.repository.js';
import { ExperimentFoundationExecutionAuthorizationV2Service } from './experiment-foundation-execution-authorization-v2-service.js';
import { executionAuthorizationIssueV2 as issueRequest, EXECUTION_AUTHORIZATION_TEST_NOW as now } from '../test-support/experiment-foundation-execution-authorization-v2-test-fixture.js';

const SETTLED_AT = '2026-10-23T12:00:00.000Z';

test('capability-off checks first and performs zero repository access for all commands and reads', async () => {
  let accesses = 0;
  const repository = new Proxy(new InMemoryExperimentFoundationExecutionAuthorizationV2Repository(), { get() { accesses += 1; throw new Error('unexpected repository access'); } });
  const service = new ExperimentFoundationExecutionAuthorizationV2Service(repository, { enabled: () => false, identityResolver: async () => { throw new Error('unexpected identity lookup'); } });
  for (const operation of [() => service.issue(issueRequest()), () => service.revoke('missing', { business_idempotency_key: '', reason: '' }), () => service.get('missing'), () => service.listByImplementationProject('pi-1')]) {
    await assert.rejects(operation(), reason('EF_V2_EXECUTION_AUTHORIZATION_DISABLED', 409));
  }
  assert.equal(accesses, 0);
});

test('issue/revoke receipts preserve original results, normalize flavors and reject conflicting reuse', async () => {
  const repository = new InMemoryExperimentFoundationExecutionAuthorizationV2Repository();
  let time = now;
  const service = new ExperimentFoundationExecutionAuthorizationV2Service(repository, { enabled: () => true, now: () => time, identityResolver: async () => ({ name: 'researcher' }) });
  const first = await service.issue(issueRequest({ allowed_flavors: ['t4-small', 'cpu-basic'] }));
  const id = first.authorization.authorization_id;
  assert.deepEqual(first.authorization.allowed_flavors, ['cpu-basic', 't4-small']);
  assert.equal(first.replayed, false);
  assert.deepEqual(await service.issue(issueRequest()), { ...first, replayed: true });
  await assert.rejects(service.issue(issueRequest({ spend_ceiling_micro_usd: 1 })), reason('EXECUTION_AUTHORIZATION_IDEMPOTENCY_CONFLICT', 409));
  await assert.rejects(service.issue(issueRequest({ business_idempotency_key: 'other' })), reason('EXECUTION_AUTHORIZATION_ALREADY_ACTIVE', 409));
  time = '2026-10-25T00:00:00.000Z';
  await assert.rejects(service.issue(issueRequest({ business_idempotency_key: 'expired-active', expires_at: '2026-10-26T00:00:00.000Z' })), reason('EXECUTION_AUTHORIZATION_ALREADY_ACTIVE', 409));
  const revoke = { business_idempotency_key: 'revoke-1', reason: 'Stop spending' };
  const revoked = await service.revoke(id, revoke);
  assert.equal(revoked.authorization.state_version, 2);
  assert.equal(revoked.authorization.revoked_at, time);
  assert.deepEqual(await service.revoke(id, revoke), { ...revoked, replayed: true });
  assert.deepEqual(await service.issue(issueRequest()), { ...first, replayed: true });
  await assert.rejects(service.revoke(id, { ...revoke, reason: 'Changed reason' }), reason('EXECUTION_AUTHORIZATION_IDEMPOTENCY_CONFLICT', 409));
  await assert.rejects(service.revoke('other', revoke), reason('EXECUTION_AUTHORIZATION_IDEMPOTENCY_CONFLICT', 409));
  await assert.rejects(service.revoke(id, { ...revoke, business_idempotency_key: 'issue-1' }), reason('EXECUTION_AUTHORIZATION_IDEMPOTENCY_CONFLICT', 409));
  await assert.rejects(service.revoke(id, { ...revoke, business_idempotency_key: 'new-revoke' }), reason('EXECUTION_AUTHORIZATION_ALREADY_REVOKED', 409));
  const second = await service.issue(issueRequest({ business_idempotency_key: 'issue-2', expires_at: '2026-10-26T00:00:00.000Z' }));
  assert.deepEqual((await service.listByImplementationProject('pi-1')).map((entry) => entry.authorization.authorization_id), [second.authorization.authorization_id, id]);
  assert.equal((await service.get(id)).authorization.revocation_reason, 'Stop spending');
  await assert.rejects(service.get('missing'), reason('EXECUTION_AUTHORIZATION_NOT_FOUND', 404));
  await assert.rejects(service.issue(issueRequest({ business_idempotency_key: 'bad-expiry', implementation_project_id: 'other', expires_at: time })), reason('EXECUTION_AUTHORIZATION_COMMAND_INVALID', 400));
});

test('reservation replay, usage, concurrency and bounded settlement share one ledger', async () => {
  const repository = new InMemoryExperimentFoundationExecutionAuthorizationV2Repository();
  const issued = await repository.issue(issueRequest({ max_concurrency: 1, spend_ceiling_micro_usd: 1_000 }), now);
  const id = issued.authorization.authorization_id;
  const input = { authorization_id: id, execution_attempt_id: 'attempt-1', flavor: 'cpu-basic', unit_cost_micro_usd_per_minute: 167, timeout_seconds: 61, now };
  const reserved = await repository.admitAndReserve(input);
  assert.equal(reserved.reserved_micro_usd, 334);
  assert.deepEqual(await repository.admitAndReserve(input), reserved);
  await assert.rejects(repository.admitAndReserve({ ...input, flavor: 't4-small' }), constraint('EXECUTION_RESERVATION_CONFLICT'));
  await assert.rejects(repository.admitAndReserve({ ...input, execution_attempt_id: 'attempt-2' }), constraint('EXECUTION_AUTHORIZATION_CONCURRENCY_EXCEEDED'));
  assert.deepEqual((await repository.get(id))?.usage, { committed_micro_usd: 334, remaining_micro_usd: 666, active_reservation_count: 1 });
  for (const invalid of [-1, 335, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    await assert.rejects(repository.settleReservation(reserved.reservation_id, invalid, SETTLED_AT), constraint('EXECUTION_RESERVATION_SETTLEMENT_CONFLICT'));
  }
  const settled = await repository.settleReservation(reserved.reservation_id, 100, SETTLED_AT);
  assert.deepEqual(await repository.settleReservation(reserved.reservation_id, 100, SETTLED_AT), settled);
  assert.deepEqual(await repository.admitAndReserve(input), settled);
  await assert.rejects(repository.settleReservation(reserved.reservation_id, 99, SETTLED_AT), constraint('EXECUTION_RESERVATION_SETTLEMENT_CONFLICT'));
  assert.deepEqual((await repository.get(id))?.usage, { committed_micro_usd: 100, remaining_micro_usd: 900, active_reservation_count: 0 });
  await assert.rejects(repository.admitAndReserve({ ...input, execution_attempt_id: 'too-expensive', unit_cost_micro_usd_per_minute: 451 }), constraint('EXECUTION_AUTHORIZATION_CEILING_EXCEEDED'));
  const second = await repository.admitAndReserve({ ...input, execution_attempt_id: 'attempt-2' });
  await repository.settleReservation(second.reservation_id, 0, SETTLED_AT);
  assert.deepEqual((await repository.get(id))?.usage, { committed_micro_usd: 100, remaining_micro_usd: 900, active_reservation_count: 0 });
  assert.equal(await repository.get('missing'), null);
  assert.deepEqual(await repository.listByImplementationProject('other'), []);
  await assert.rejects(repository.settleReservation('missing', 0, SETTLED_AT), constraint('EXECUTION_RESERVATION_NOT_FOUND'));
});

function reason(expected: string, status: number) {
  return (error: unknown) => error instanceof AppError && error.statusCode === status && error.details?.reason_code === expected;
}
function constraint(expected: string) {
  return (error: unknown) => error instanceof ExperimentFoundationExecutionAuthorizationV2RepositoryConstraintError && error.reasonCode === expected;
}


test('new authorization verifies token identity before writes while receipt replay needs no identity', async () => {
  const repository = new InMemoryExperimentFoundationExecutionAuthorizationV2Repository();
  let owner = 'different-owner';
  let unavailable = false;
  let lookups = 0;
  const service = new ExperimentFoundationExecutionAuthorizationV2Service(repository, {
    enabled: () => true, now: () => now,
    identityResolver: async () => {
      lookups += 1;
      if (unavailable) throw new Error('hf_PRIVATE unavailable');
      return { name: owner };
    },
  });
  await assert.rejects(service.issue(issueRequest()), reason('EXECUTION_AUTHORIZATION_NAMESPACE_MISMATCH', 409));
  assert.deepEqual(await service.listByImplementationProject('pi-1'), []);
  unavailable = true;
  await assert.rejects(service.issue(issueRequest()), reason('EXECUTION_AUTHORIZATION_IDENTITY_UNAVAILABLE', 409));
  assert.deepEqual(await service.listByImplementationProject('pi-1'), []);
  unavailable = false;
  owner = issueRequest().provider_namespace;
  const issued = await service.issue(issueRequest());
  assert.equal(issued.replayed, false);
  assert.equal(lookups, 3);
  unavailable = true;
  assert.deepEqual(await service.issue(issueRequest()), { ...issued, replayed: true });
  await service.revoke(issued.authorization.authorization_id, { business_idempotency_key: 'revoke-identity', reason: 'done' });
  assert.deepEqual(await service.issue(issueRequest()), { ...issued, replayed: true });
  assert.equal(lookups, 3);
});
