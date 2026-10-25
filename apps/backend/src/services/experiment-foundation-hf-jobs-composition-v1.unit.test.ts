import assert from 'node:assert/strict';
import test from 'node:test';
import { composeHfJobsRealProviderV1, createHfJobsPriceSourceV1, createHfJobsIdentityResolverV1 } from './experiment-foundation-hf-jobs-composition-v1.js';
import { ExperimentFoundationHfJobsTransportV1 } from './experiment-foundation-hf-jobs-transport-v1.js';
import { createHfJobsExecutionFixture, issueHfJobsTestAuthorization } from './experiment-foundation-hf-jobs-v1-test-fixture.js';
import { InMemoryExperimentFoundationExecutionAuthorizationV2Repository } from '../repositories/in-memory-experiment-foundation-execution-authorization-v2-repository.js';

test('HF composition is capability-gated, lazy and requires an explicit output repo', async () => {
  const env = new Proxy({}, { get: () => { throw new Error('must not read env'); } });
  const fetcher: typeof fetch = async () => { throw new Error('must not fetch at composition'); };
  assert.deepEqual(composeHfJobsRealProviderV1({ intakeEnabled: false, drainEnabled: false, env, fetch: fetcher }), {});
  assert.throws(() => composeHfJobsRealProviderV1({ intakeEnabled: true, drainEnabled: true, env: {} }), /OUTPUT_REPO/);
  const composition = composeHfJobsRealProviderV1({ intakeEnabled: true, drainEnabled: true,
    env: { EXPERIMENT_FOUNDATION_V2_HF_JOBS_OUTPUT_REPO: 'owner/private-results' }, fetch: fetcher });
  assert.ok(composition.transport instanceof ExperimentFoundationHfJobsTransportV1);
  const { prerequisite } = createHfJobsExecutionFixture();
  const { authorization } = await issueHfJobsTestAuthorization(new InMemoryExperimentFoundationExecutionAuthorizationV2Repository());
  prerequisite.cells[0]!.task_spec.retry_snapshot.timeout_seconds = 7200;
  prerequisite.cells[0]!.task_spec.resource_snapshot.execution_flavor = 't4-small';
  assert.deepEqual(await composition.profileResolver!(prerequisite, authorization), {
    schema_version: 'HfJobsRealProviderProfile@v1', provider: 'hf_jobs', namespace: 'owner', flavor: 't4-small',
    timeout_seconds: 7200, output_repo_id: 'owner/private-results', code_mount_path: '/mnt/pea-code',
    input_mount_root: '/mnt/pea-input', output_dir: '/mnt/pea-output', token_secret_name: 'HF_TOKEN',
    hub_client_requirement: 'huggingface_hub==2.2.0',
  });
  const drain = composeHfJobsRealProviderV1({ intakeEnabled: false, drainEnabled: true,
    env: { EXPERIMENT_FOUNDATION_V2_HF_JOBS_OUTPUT_REPO: 'owner/private-results' }, fetch: fetcher });
  assert.ok(drain.transport instanceof ExperimentFoundationHfJobsTransportV1);
  assert.equal(composeHfJobsRealProviderV1({ intakeEnabled: false, drainEnabled: true, env: {},
    transport: composition.transport, profileResolver: composition.profileResolver }).transport, composition.transport);
});

test('HF pricing fetch is unauthenticated and only accepts a known integer per-minute price', async () => {
  const source = createHfJobsPriceSourceV1(async (url, init) => {
    assert.equal(String(url), 'https://huggingface.co/api/jobs/hardware');
    assert.equal(new Headers(init?.headers).has('Authorization'), false);
    return Response.json([{ name: 'cpu-basic', unitLabel: 'minute', unitCostMicroUSD: 167 },
      { name: 'hourly', unitLabel: 'hour', unitCostMicroUSD: 100 },
      { name: 'fraction', unitLabel: 'minute', unitCostMicroUSD: 1.5 }]);
  });
  assert.equal(await source('cpu-basic'), 167);
  for (const unknown of ['missing', 'hourly', 'fraction']) assert.equal(await source(unknown), null);
});


test('HF issuance identity resolver lazily reads the token and uses whoami name', async () => {
  let reads = 0;
  let calls = 0;
  const env = new Proxy({ HF_TOKEN: 'hf_TEST_ONLY' }, { get(target, key) {
    reads += 1;
    return Reflect.get(target, key);
  } });
  const resolve = createHfJobsIdentityResolverV1({ env, fetch: async (url, init) => {
    calls += 1;
    assert.equal(String(url), 'https://huggingface.co/api/whoami-v2');
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer hf_TEST_ONLY');
    return Response.json({ name: 'verified-owner' });
  } });
  assert.equal(reads, 0);
  assert.equal(calls, 0);
  assert.deepEqual(await resolve(), { name: 'verified-owner' });
  assert.ok(reads > 0);
  assert.equal(calls, 1);
});
