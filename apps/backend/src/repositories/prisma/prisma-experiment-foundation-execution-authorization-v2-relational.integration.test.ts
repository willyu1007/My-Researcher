import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { Prisma } from '@prisma/client';
import {
  ExperimentFoundationExecutionAuthorizationV2RepositoryConstraintError as ConstraintError,
} from '../experiment-foundation-execution-authorization-v2.repository.js';
import { openVerifiedDisposablePostgresTestDatabase } from '../../test-support/disposable-postgres-test-database.js';
import { seedPackAPrerequisite, makeStart } from '../../test-support/experiment-foundation-execution-v2-relational-fixture.js';
import { executionAuthorizationIssueV2 as issueRequest, EXECUTION_AUTHORIZATION_TEST_NOW as now } from '../../test-support/experiment-foundation-execution-authorization-v2-test-fixture.js';
import { PrismaExperimentFoundationExecutionV2Repository } from './prisma-experiment-foundation-execution-v2-repository.js';
import {
  PrismaExperimentFoundationExecutionAuthorizationV2Repository,
  admitAndReserveExecutionAuthorizationV2,
} from './prisma-experiment-foundation-execution-authorization-v2-repository.js';

const SETTLED_AT = '2026-10-23T12:00:00.000Z';

const enabled = process.env.EXPERIMENT_FOUNDATION_EXECUTION_AUTHORIZATION_V2_RELATIONAL_PRISMA === '1';
const skip = enabled ? false : 'set EXPERIMENT_FOUNDATION_EXECUTION_AUTHORIZATION_V2_RELATIONAL_PRISMA=1 with explicit randomized disposable database identity variables';

test('Serializable authorization ledger enforces concurrent limits, receipts, attempt FK and transaction rollback', { skip, timeout: 120_000 }, async () => {
  const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'packb');
  const repository = new PrismaExperimentFoundationExecutionAuthorizationV2Repository(prisma);
  const prefix = randomUUID();
  try {
    const fixture = await seedPackAPrerequisite(prisma, 6);
    const execution = new PrismaExperimentFoundationExecutionV2Repository(prisma);
    const prerequisite = await execution.resolveRunPrerequisite(fixture.runId);
    assert.ok(prerequisite);
    const start = makeStart(prerequisite, fixture);
    await execution.startWorkflowSimulation(start);
    const issue = (suffix: string, overrides: Parameters<typeof issueRequest>[0] = {}) => repository.issue(issueRequest({
      business_idempotency_key: `${prefix}-${suffix}`, implementation_project_id: `${prefix}-${suffix}`, ...overrides,
    }), now);
    const input = (authorization_id: string, index: number) => ({
      authorization_id, execution_attempt_id: start.attempts[index]!.id,
      flavor: 'cpu-basic', unit_cost_micro_usd_per_minute: 167, timeout_seconds: 61, now,
    });
    const concurrency = await issue('concurrency', { max_concurrency: 1, spend_ceiling_micro_usd: 1_000 });
    const concurrent = await Promise.allSettled([0, 1].map((index) => repository.admitAndReserve(input(concurrency.authorization.authorization_id, index))));
    assertRace(concurrent, 'EXECUTION_AUTHORIZATION_CONCURRENCY_EXCEEDED');
    assert.equal((await repository.get(concurrency.authorization.authorization_id))?.usage.active_reservation_count, 1);

    const ceiling = await issue('ceiling', { max_concurrency: 16, spend_ceiling_micro_usd: 500 });
    const spending = await Promise.allSettled([2, 3].map((index) => repository.admitAndReserve(input(ceiling.authorization.authorization_id, index))));
    assertRace(spending, 'EXECUTION_AUTHORIZATION_CEILING_EXCEEDED');
    assert.deepEqual((await repository.get(ceiling.authorization.authorization_id))?.usage, { committed_micro_usd: 334, remaining_micro_usd: 166, active_reservation_count: 1 });

    const big = await issue('big');
    const bigInput = { ...input(big.authorization.authorization_id, 4), unit_cost_micro_usd_per_minute: 2_000_000_000 };
    const [left, right] = await Promise.all([repository.admitAndReserve(bigInput), repository.admitAndReserve(bigInput)]);
    assert.deepEqual(left, right);
    assert.equal(left.reserved_micro_usd, 4_000_000_000);
    await assert.rejects(repository.admitAndReserve({ ...bigInput, timeout_seconds: 60 }), reason('EXECUTION_RESERVATION_CONFLICT'));
    const settled = await repository.settleReservation(left.reservation_id, 3_000_000_000, SETTLED_AT);
    assert.deepEqual(await repository.settleReservation(left.reservation_id, 3_000_000_000, SETTLED_AT), settled);
    await assert.rejects(repository.settleReservation(left.reservation_id, 2_000_000_000, SETTLED_AT), reason('EXECUTION_RESERVATION_SETTLEMENT_CONFLICT'));
    assert.deepEqual((await repository.get(big.authorization.authorization_id))?.usage, { committed_micro_usd: 3_000_000_000, remaining_micro_usd: 7_000_000_000, active_reservation_count: 0 });

    const rollbackInput = input(big.authorization.authorization_id, 5);
    await assert.rejects(prisma.$transaction(async (transaction) => {
      await admitAndReserveExecutionAuthorizationV2(transaction, rollbackInput);
      throw new Error('rollback outer intake transaction');
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }), /rollback outer intake transaction/);
    assert.equal((await repository.get(big.authorization.authorization_id))?.usage.active_reservation_count, 0);
    await assert.rejects(repository.admitAndReserve({ ...rollbackInput, execution_attempt_id: 'nonexistent-attempt' }), reason('EXECUTION_RESERVATION_CONFLICT'));
    assert.equal((await repository.get(big.authorization.authorization_id))?.usage.active_reservation_count, 0);

    const activeRequest = issueRequest({ business_idempotency_key: `${prefix}-active-1`, implementation_project_id: `${prefix}-active` });
    const activeRace = await Promise.allSettled([
      repository.issue(activeRequest, now),
      repository.issue({ ...activeRequest, business_idempotency_key: `${prefix}-active-2` }, now),
    ]);
    assertRace(activeRace, 'EXECUTION_AUTHORIZATION_ALREADY_ACTIVE');
    const winner = activeRace.find((entry) => entry.status === 'fulfilled');
    assert.ok(winner?.status === 'fulfilled');
    const activeId = winner.value.authorization.authorization_id;
    await assert.rejects(repository.issue({ ...activeRequest, business_idempotency_key: `${prefix}-expired`, expires_at: '2026-10-26T00:00:00.000Z' }, '2026-10-25T00:00:00.000Z'), reason('EXECUTION_AUTHORIZATION_ALREADY_ACTIVE'));
    const revokeRequest = { business_idempotency_key: `${prefix}-revoke`, reason: 'Stop' };
    const revoked = await repository.revoke(activeId, revokeRequest, now);
    assert.deepEqual(await repository.revoke(activeId, revokeRequest, now), { ...revoked, replayed: true });
    await assert.rejects(repository.revoke(activeId, { ...revokeRequest, reason: 'Changed' }, now), reason('EXECUTION_AUTHORIZATION_IDEMPOTENCY_CONFLICT'));
    const replayRequest = { ...activeRequest, business_idempotency_key: activeRace[0]!.status === 'fulfilled' ? activeRequest.business_idempotency_key : `${prefix}-active-2` };
    assert.deepEqual(await repository.issue(replayRequest, '2026-10-25T00:00:00.000Z'), { ...winner.value, replayed: true });
    await repository.issue({ ...activeRequest, business_idempotency_key: `${prefix}-replacement` }, now);
    assert.equal((await repository.listByImplementationProject(activeRequest.implementation_project_id)).length, 2);
  } finally { await prisma.$disconnect(); }
});

function assertRace<T>(results: PromiseSettledResult<T>[], expected: string) {
  assert.equal(results.filter((entry) => entry.status === 'fulfilled').length, 1);
  const rejected = results.find((entry) => entry.status === 'rejected');
  assert.ok(rejected?.status === 'rejected');
  assert.ok(reason(expected)(rejected.reason));
}

function reason(expected: string) {
  return (error: unknown) => error instanceof ConstraintError && error.reasonCode === expected;
}
