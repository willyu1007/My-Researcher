import assert from 'node:assert/strict';
import test from 'node:test';
import { InMemoryExperimentFoundationExecutionAuthorizationV2Repository } from '../repositories/in-memory-experiment-foundation-execution-authorization-v2-repository.js';
import { InMemoryExperimentFoundationExecutionV2Repository } from '../repositories/in-memory-experiment-foundation-execution-v2-repository.js';
import { ExperimentFoundationRealProviderIntakeV2Service } from './experiment-foundation-real-provider-intake-v2-service.js';
import { createHfJobsExecutionFixture } from './experiment-foundation-hf-jobs-v1-test-fixture.js';
import { REAL_PROVIDER_TEST_NOW } from './experiment-foundation-real-provider-v2-test-fixture.js';

test('HF intake refuses missing authorization before profile, price or token access and writes nothing', async () => {
  const { prerequisite, bundle } = createHfJobsExecutionFixture();
  const authorizationRepository = new InMemoryExperimentFoundationExecutionAuthorizationV2Repository();
  const repository = new InMemoryExperimentFoundationExecutionV2Repository({ realProviderPrerequisites: [prerequisite], authorizationRepository });
  const service = new ExperimentFoundationRealProviderIntakeV2Service({
    repository, authorizationRepository, cycleClosureLookup: { isCycleClosed: async () => false },
    executionBundleResolver: { resolveActiveReadyExact: async () => ({ revision: bundle }) },
    profileResolver: async () => { throw new Error('must not resolve profile'); },
    priceSource: async () => { throw new Error('must not fetch price'); },
    intakeEnabled: () => true, now: () => REAL_PROVIDER_TEST_NOW,
  });
  await assert.rejects(service.start(prerequisite.run.run_id, 'missing'), { reasonCode: 'EXECUTION_AUTHORIZATION_NOT_FOUND' });
  assert.equal(repository.snapshot().attempts.length, 0);
  assert.deepEqual(await authorizationRepository.listByImplementationProject('project-1'), []);
});

async function setup(overrides: Partial<Parameters<InMemoryExperimentFoundationExecutionAuthorizationV2Repository['issue']>[0]> = {}) {
  const fixture = createHfJobsExecutionFixture();
  const authorizationRepository = new InMemoryExperimentFoundationExecutionAuthorizationV2Repository();
  const issued = await authorizationRepository.issue({ business_idempotency_key: 'auth', implementation_project_id: 'project-1',
    provider_namespace: 'owner', spend_ceiling_micro_usd: 100_000, allowed_flavors: ['cpu-basic'], max_concurrency: 2,
    max_timeout_seconds: 7200, expires_at: '2026-07-24T00:00:00.000Z', ...overrides }, REAL_PROVIDER_TEST_NOW);
  const repository = new InMemoryExperimentFoundationExecutionV2Repository({ realProviderPrerequisites: [fixture.prerequisite], authorizationRepository });
  const options = { repository, authorizationRepository, cycleClosureLookup: { isCycleClosed: async () => false },
    executionBundleResolver: { resolveActiveReadyExact: async () => ({ revision: fixture.bundle }) },
    profileResolver: async () => fixture.profile, priceSource: async (): Promise<number | null> => 167,
    intakeEnabled: () => true, now: () => REAL_PROVIDER_TEST_NOW };
  return { ...fixture, repository, authorizationRepository, authorization: issued.authorization, options,
    start: () => new ExperimentFoundationRealProviderIntakeV2Service(options).start(fixture.prerequisite.run.run_id, 'start') };
}

test('HF intake refuses ambiguous authorization and unknown hardware price without writes', async () => {
  const ambiguous = await setup();
  await ambiguous.authorizationRepository.issue({ business_idempotency_key: 'second', implementation_project_id: 'project-1',
    provider_namespace: 'another-owner', spend_ceiling_micro_usd: 100_000, allowed_flavors: ['cpu-basic'], max_concurrency: 2,
    max_timeout_seconds: 7200, expires_at: '2026-07-24T00:00:00.000Z' }, REAL_PROVIDER_TEST_NOW);
  await assert.rejects(ambiguous.start(), { reasonCode: 'EXECUTION_AUTHORIZATION_AMBIGUOUS' });
  assert.equal(ambiguous.repository.snapshot().attempts.length, 0);
  const unknown = await setup();
  unknown.options.priceSource = async () => null;
  await assert.rejects(unknown.start(), { reasonCode: 'EXECUTION_FLAVOR_PRICE_UNKNOWN' });
  assert.equal(unknown.repository.snapshot().attempts.length, 0);
  assert.equal((await unknown.authorizationRepository.get(unknown.authorization.authorization_id))?.usage.committed_micro_usd, 0);
});

const refusedAdmissions: Array<[string, Partial<Parameters<InMemoryExperimentFoundationExecutionAuthorizationV2Repository['issue']>[0]>]> = [
  ['EXECUTION_AUTHORIZATION_EXPIRED', {}], ['EXECUTION_AUTHORIZATION_REVOKED', {}],
  ['EXECUTION_AUTHORIZATION_FLAVOR_NOT_ALLOWED', { allowed_flavors: ['t4-small'] }],
  ['EXECUTION_AUTHORIZATION_TIMEOUT_EXCEEDED', { max_timeout_seconds: 599 }],
  ['EXECUTION_AUTHORIZATION_CONCURRENCY_EXCEEDED', { max_concurrency: 1 }],
  ['EXECUTION_AUTHORIZATION_CEILING_EXCEEDED', { spend_ceiling_micro_usd: 3000 }],
];
for (const [reason, overrides] of refusedAdmissions) {
  test(`HF admission ${reason} rolls back the whole batch`, async () => {
    const harness = await setup(overrides);
    if (reason === 'EXECUTION_AUTHORIZATION_EXPIRED') harness.options.now = () => '2026-07-24T00:00:00.000Z';
    if (reason === 'EXECUTION_AUTHORIZATION_REVOKED') {
      let revoked = false;
      harness.options.priceSource = async () => {
        if (!revoked) {
          await harness.authorizationRepository.revoke(harness.authorization.authorization_id, { business_idempotency_key: 'revoke', reason: 'test' }, REAL_PROVIDER_TEST_NOW);
          revoked = true;
        }
        return 167;
      };
    }
    const before = harness.repository.snapshot();
    await assert.rejects(harness.start(), { reasonCode: reason });
    assert.deepEqual(harness.repository.snapshot(), before);
    assert.equal((await harness.authorizationRepository.get(harness.authorization.authorization_id))?.usage.committed_micro_usd, 0);
  });
}

test('HF intake rollback after reservation and replay preserve ledger atomicity', async () => {
  const harness = await setup();
  harness.repository.failNext('startWorkflowSimulation');
  await assert.rejects(harness.start(), /INJECTED/);
  assert.equal((await harness.authorizationRepository.get(harness.authorization.authorization_id))?.usage.committed_micro_usd, 0);
  assert.equal(harness.repository.snapshot().attempts.length, 0);
  await harness.start();
  assert.equal((await harness.start()).replayed, true);
  assert.deepEqual((await harness.authorizationRepository.get(harness.authorization.authorization_id))?.usage,
    { committed_micro_usd: 3340, remaining_micro_usd: 96660, active_reservation_count: 2 });
  for (const attempt of harness.repository.snapshot().attempts) {
    assert.equal((await harness.authorizationRepository.findByExecutionAttempt(attempt.id))?.reservation.reserved_micro_usd, 1670);
  }
});

test('concurrent HF batches sharing a ledger cannot exceed concurrency or spend ceiling', async () => {
  for (const bounds of [{ max_concurrency: 2 }, { max_concurrency: 4, spend_ceiling_micro_usd: 4000 }]) {
    const harness = await setup(bounds);
    const other = structuredClone(harness.prerequisite);
    other.run.run_id = 'another-run';
    for (const cell of other.cells) { cell.run_cell.run_id = other.run.run_id; cell.run_cell.run_cell_id += '-other'; }
    harness.repository.seedRealProviderPrerequisite(other);
    const service = new ExperimentFoundationRealProviderIntakeV2Service(harness.options);
    const outcomes = await Promise.allSettled([harness.start(), service.start(other.run.run_id, 'other')]);
    assert.equal(outcomes.filter((outcome) => outcome.status === 'fulfilled').length, 1);
    assert.equal(harness.repository.snapshot().attempts.length, 2);
    assert.equal((await harness.authorizationRepository.get(harness.authorization.authorization_id))?.usage.committed_micro_usd, 3340);
  }
});

test('HF intake admits timeouts beyond the retired 60-minute cap within the envelope', async () => {
  const harness = await setup({ max_timeout_seconds: 7200, spend_ceiling_micro_usd: 100_000 });
  for (const cell of harness.prerequisite.cells) cell.task_spec.retry_snapshot.timeout_seconds = 7200;
  harness.repository.seedRealProviderPrerequisite(harness.prerequisite);
  harness.profile.timeout_seconds = 7200;
  await harness.start();
  assert.equal((await harness.authorizationRepository.get(harness.authorization.authorization_id))?.usage.committed_micro_usd, 40_080);
});

test('HF intake samples admission time after the price fetch', async () => {
  const harness = await setup();
  let clock = REAL_PROVIDER_TEST_NOW;
  harness.options.now = () => clock;
  harness.options.priceSource = async () => { clock = '2026-07-24T00:00:00.000Z'; return 167; };
  await assert.rejects(harness.start(), { reasonCode: 'EXECUTION_AUTHORIZATION_EXPIRED' });
  assert.equal(harness.repository.snapshot().attempts.length, 0);
});
