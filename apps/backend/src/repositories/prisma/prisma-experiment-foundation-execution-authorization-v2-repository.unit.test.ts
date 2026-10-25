import assert from 'node:assert/strict';
import test from 'node:test';
import type { Prisma, PrismaClient } from '@prisma/client';
import { PrismaExperimentFoundationExecutionAuthorizationV2Repository } from './prisma-experiment-foundation-execution-authorization-v2-repository.js';
import { executionAuthorizationIssueV2, EXECUTION_AUTHORIZATION_TEST_NOW } from '../../test-support/experiment-foundation-execution-authorization-v2-test-fixture.js';

test('Prisma issuance verifies identity outside the transaction and skips verification on receipt replay', async () => {
  let active = false;
  let writes = 0;
  let lookups = 0;
  let receipt: { commandHash: string; authorizationId: string; resultJson: unknown } | null = null;
  const database = {
    experimentFoundationExecutionAuthorizationCommandReceiptV2: {
      findUnique: async () => receipt,
      create: async ({ data }: { data: Prisma.ExperimentFoundationExecutionAuthorizationCommandReceiptV2UncheckedCreateInput }) => {
        assert.equal(active, true);
        receipt = { commandHash: data.commandHash, authorizationId: data.authorizationId, resultJson: data.resultJson };
      },
    },
    experimentFoundationExecutionAuthorizationV2: {
      findFirst: async () => null,
      create: async () => { assert.equal(active, true); writes += 1; },
    },
    async $transaction<T>(operation: (transaction: Prisma.TransactionClient) => Promise<T>): Promise<T> {
      active = true;
      try { return await operation(database as unknown as Prisma.TransactionClient); }
      finally { active = false; }
    },
  };
  const repository = new PrismaExperimentFoundationExecutionAuthorizationV2Repository(database as unknown as PrismaClient);
  const verify = async () => {
    lookups += 1;
    assert.equal(active, false, 'HF HTTP must not consume the interactive transaction timeout');
  };
  const first = await repository.issue(executionAuthorizationIssueV2(), EXECUTION_AUTHORIZATION_TEST_NOW, verify);
  assert.equal(first.replayed, false);
  assert.equal(writes, 1);
  assert.deepEqual(await repository.issue(executionAuthorizationIssueV2(), EXECUTION_AUTHORIZATION_TEST_NOW, verify), { ...first, replayed: true });
  assert.equal(lookups, 1);
  assert.equal(writes, 1);
});
