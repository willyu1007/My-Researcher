import assert from 'node:assert/strict';
import test from 'node:test';
import { AppError } from '../errors/app-error.js';
import { InMemoryExperimentFoundationExecutionAuthorizationV2Repository } from '../repositories/in-memory-experiment-foundation-execution-authorization-v2-repository.js';
import { ExperimentFoundationExecutionAuthorizationV2Service } from './experiment-foundation-execution-authorization-v2-service.js';
import { executionAuthorizationIssueV2 as issueRequest, EXECUTION_AUTHORIZATION_TEST_NOW as now } from '../test-support/experiment-foundation-execution-authorization-v2-test-fixture.js';

function reason(expected: string, status: number) {
  return (error: unknown) => error instanceof AppError && error.statusCode === status && error.details?.reason_code === expected;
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
