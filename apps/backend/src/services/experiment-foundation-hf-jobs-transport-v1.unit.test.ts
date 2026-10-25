import assert from 'node:assert/strict';
import test from 'node:test';
import { ExperimentFoundationHfJobsPayloadV1Service } from './experiment-foundation-hf-jobs-payload-v1-service.js';
import { ExperimentFoundationHfJobsTransportV1 } from './experiment-foundation-hf-jobs-transport-v1.js';
import { createHfJobsFixture } from './experiment-foundation-hf-jobs-v1-test-fixture.js';
import { canonicalizeExperimentV2Json } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import { ExperimentFoundationHfJobsErrorV1 } from './experiment-foundation-hf-jobs-error-v1.js';
import { ExperimentFoundationScientificSourcePreparationServiceV1 } from './experiment-foundation-scientific-source-v1-service.js';
import type { HfJobsStageV1 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-hf-jobs-provider-v1-contracts';

function setup() {
  const fixture = createHfJobsFixture();
  const materialized = new ExperimentFoundationHfJobsPayloadV1Service().materialize(fixture.prerequisite, fixture.profile);
  const input = { materialized, task_spec: fixture.prerequisite.task_spec, provider_idempotency_key: fixture.prerequisite.provider_idempotency_key,
    create_permitted: true, external_job_ref: null };
  return { fixture, input };
}

test('lost create response recovers by label and never creates twice', async () => {
  const { input } = setup();
  let accepted = false;
  let creates = 0;
  const job = { ...input.materialized.create_job_request, id: 'job-1', status: { stage: 'SCHEDULING' } };
  const transport = new ExperimentFoundationHfJobsTransportV1({ tokenProvider: { getToken: async () => 'hf_PRIVATE' },
    fetch: async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path === '/api/datasets/owner/results') return Response.json({ private: true });
      if (path === '/api/whoami-v2') return Response.json({ name: 'owner' });
      if (init?.method === 'POST') { creates += 1; accepted = true; throw new Error('hf_PRIVATE lost response'); }
      return Response.json(path.endsWith('/job-1') ? job : accepted ? [job] : []);
    } });
  const outcome = await transport.submit(input);
  assert.equal(outcome.external_job_ref.job_id, 'job-1');
  await transport.submit({ ...input, create_permitted: false });
  assert.equal(creates, 1);
});

function reason(code: string, retryable: boolean) {
  return (error: unknown) => error instanceof ExperimentFoundationHfJobsErrorV1
    && error.reasonCode === code && error.retryable === retryable && !error.message.includes('hf_PRIVATE');
}

test('HF create requires an existing private output dataset and discovery skips the guard', async () => {
  for (const entry of [
    { status: 200, body: { private: true }, allowed: true, retryable: false },
    { status: 200, body: { private: false }, allowed: false, retryable: false },
    { status: 200, body: {}, allowed: false, retryable: false },
    { status: 404, body: {}, allowed: false, retryable: false },
    { status: 429, body: {}, allowed: false, retryable: true },
    { status: 503, body: {}, allowed: false, retryable: true },
  ]) {
    const { input } = setup();
    const calls: string[] = [];
    const job = { ...input.materialized.create_job_request, id: 'job-1', status: { stage: 'SCHEDULING' } };
    let accepted = false;
    const transport = new ExperimentFoundationHfJobsTransportV1({ tokenProvider: { getToken: async () => 'hf_PRIVATE' },
      fetch: async (url, init) => {
        const path = new URL(String(url)).pathname;
        calls.push(`${init?.method ?? 'GET'} ${path}`);
        if (path === '/api/whoami-v2') return Response.json({ name: 'owner' });
        if (path === '/api/datasets/owner/results') return Response.json(entry.body, { status: entry.status });
        if (init?.method === 'POST') { accepted = true; return Response.json(job); }
        return Response.json(path.endsWith('/job-1') ? job : accepted ? [job] : []);
      } });
    if (entry.allowed) await transport.submit(input);
    else await assert.rejects(transport.submit(input), reason(entry.retryable
      ? 'REAL_PROVIDER_RESPONSE_INVALID' : 'REAL_PROVIDER_OUTPUT_REPO_NOT_PRIVATE', entry.retryable));
    assert.equal(calls.filter((call) => call === 'GET /api/datasets/owner/results').length, 1);
    assert.equal(calls.includes('POST /api/jobs/owner'), entry.allowed);
    if (entry.allowed) {
      assert.ok(calls.indexOf('GET /api/datasets/owner/results') < calls.indexOf('POST /api/jobs/owner'));
      calls.length = 0;
      await transport.submit({ ...input, create_permitted: false });
      assert.deepEqual(calls, ['GET /api/jobs/owner', 'GET /api/jobs/owner/job-1']);
    }
  }
});
function completedFixture(options: { stage?: HfJobsStageV1; result?: string; missing?: number; sha?: string; head?: string; missingPaths?: number } = {}) {
  const { fixture, input } = setup();
  const ref = { ref_type: 'hf_jobs_job' as const, job_id: 'job-1', namespace_hash: input.materialized.record.redacted_manifest.namespace_hash };
  const envelope = { ...JSON.parse(input.materialized.create_job_request.environment.EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON!), outputs: {} };
  let reads = 0;
  let pathReads = 0;
  let canceled = false;
  const urls: string[] = [];
  const transport = new ExperimentFoundationHfJobsTransportV1({ tokenProvider: { getToken: async () => 'hf_PRIVATE' },
    clock: () => 0, fetch: async (url, init) => {
      const parsed = new URL(String(url));
      urls.push(parsed.pathname);
      if (parsed.pathname.endsWith('/cancel')) { canceled = true; return new Response(null, { status: 204 }); }
      if (parsed.pathname.includes('/api/jobs/')) return Response.json({ ...input.materialized.create_job_request,
        id: 'job-1', status: { stage: canceled ? 'CANCELED' : options.stage ?? 'COMPLETED' } });
      if (parsed.pathname.endsWith('/revision/main')) return Response.json({ sha: options.head ?? options.sha ?? 'c'.repeat(40) });
      if (parsed.pathname.endsWith('/paths-info/main')) {
        assert.equal(init?.method, 'POST');
        assert.equal(new Headers(init.headers).get('Content-Type'), 'application/x-www-form-urlencoded');
        const form = new URLSearchParams(String(init.body));
        assert.deepEqual([...form], [['paths', input.materialized.record.redacted_manifest.result_path], ['expand', 'true']]);
        pathReads += 1;
        return Response.json(pathReads <= (options.missingPaths ?? 0) ? [] : [{
          path: input.materialized.record.redacted_manifest.result_path, lastCommit: { id: options.sha ?? 'c'.repeat(40) },
        }]);
      }
      assert.equal(init?.headers && new Headers(init.headers).get('Authorization'), 'Bearer hf_PRIVATE');
      reads += 1;
      if (reads <= (options.missing ?? 0)) return new Response('missing', { status: 404 });
      return new Response(options.result ?? canonicalizeExperimentV2Json(envelope));
    } });
  return { fixture, input: { ...input, external_job_ref: ref }, transport, envelope, urls, reads: () => reads, pathReads: () => pathReads };
}

test('HF recovery refuses duplicate labels, mismatched specs and recovery-only creation', async () => {
  for (const mode of ['duplicate', 'mismatch', 'absent'] as const) {
    const { input } = setup();
    let creates = 0;
    const job = { ...input.materialized.create_job_request, id: 'job-1', status: { stage: 'RUNNING' } };
    const transport = new ExperimentFoundationHfJobsTransportV1({ tokenProvider: { getToken: async () => 'hf_PRIVATE' },
      fetch: async (url, init) => {
        if (init?.method === 'POST') creates += 1;
        return Response.json(new URL(String(url)).pathname.endsWith('/job-1')
          ? { ...job, flavor: 't4-small' } : mode === 'absent' ? [] : mode === 'duplicate' ? [job, { ...job, id: 'job-2' }] : [job]);
      } });
    await assert.rejects(transport.submit({ ...input, create_permitted: false }), reason(
      mode === 'duplicate' ? 'REAL_PROVIDER_RECOVERY_DUPLICATE' : mode === 'mismatch' ? 'REAL_PROVIDER_PAYLOAD_CONFLICT' : 'REAL_PROVIDER_RECOVERY_NOT_FOUND', mode === 'absent'));
    assert.equal(creates, 0);
  }
});

test('HF submit sends the token only at HTTP send time and validates namespace owner', async () => {
  for (const owner of ['owner', 'someone-else']) {
    const { input } = setup();
    let creates = 0;
    const transport = new ExperimentFoundationHfJobsTransportV1({ tokenProvider: { getToken: async () => 'hf_PRIVATE' },
      fetch: async (url, init) => {
        if (new URL(String(url)).pathname === '/api/datasets/owner/results') return Response.json({ private: true });
        if (new URL(String(url)).pathname === '/api/whoami-v2') return Response.json({ name: owner });
        if (init?.method !== 'POST') return Response.json([]);
        creates += 1;
        const body: unknown = JSON.parse(String(init.body));
        assert.deepEqual(body, { ...input.materialized.create_job_request, secrets: { HF_TOKEN: 'hf_PRIVATE' } });
        return Response.json({ ...input.materialized.create_job_request, id: 'created-job', status: { stage: 'SCHEDULING' } });
      } });
    if (owner === 'owner') assert.equal((await transport.submit(input)).normalized_state, 'submitted');
    else await assert.rejects(transport.submit(input), reason('REAL_PROVIDER_PAYLOAD_CONFLICT', false));
    assert.equal(creates, owner === 'owner' ? 1 : 0);
    assert.equal(input.materialized.canonical_payload_bytes.includes('hf_PRIVATE'), false);
  }
});

test('an uncertain create stays fenced even when discovery remains empty', async () => {
  const { input } = setup();
  let creates = 0;
  const transport = new ExperimentFoundationHfJobsTransportV1({ tokenProvider: { getToken: async () => 'hf_PRIVATE' },
    fetch: async (url, init) => {
      if (String(url).endsWith('/api/datasets/owner/results')) return Response.json({ private: true });
      if (String(url).endsWith('/whoami-v2')) return Response.json({ name: 'owner' });
      if (init?.method === 'POST') { creates += 1; throw new Error('hf_PRIVATE'); }
      return Response.json([]);
    } });
  await assert.rejects(transport.submit(input), reason('REAL_PROVIDER_RECOVERY_NOT_FOUND', true));
  await assert.rejects(transport.submit(input), reason('REAL_PROVIDER_RECOVERY_NOT_FOUND', true));
  assert.equal(creates, 1);
});

test('HF sync maps every stage and cancellation verifies the terminal stage', async () => {
  const stages = { SCHEDULING: 'submitted', RUNNING: 'running', COMPLETED: 'succeeded', ERROR: 'failed', CANCELED: 'cancelled', DELETED: 'failed' } as const;
  for (const stage of Object.keys(stages) as HfJobsStageV1[]) {
    const { transport, input } = completedFixture({ stage });
    assert.equal((await transport.sync(input)).normalized_state, stages[stage]);
    assert.equal((await transport.reconcile(input)).provider_stage, stage);
  }
  const { transport, input, urls } = completedFixture({ stage: 'RUNNING' });
  assert.equal((await transport.cancel(input)).normalized_state, 'cancelled');
  assert.ok(urls.includes('/api/jobs/owner/job-1/cancel'));
});

test('HF collect hands canonical bytes to the real scientific source verifier and binds the commit locator', async () => {
  const { transport, input, fixture, urls } = completedFixture({ missing: 1 });
  const collected = await transport.collect(input);
  assert.equal(collected.outcome.normalized_state, 'succeeded');
  const preparation = new ExperimentFoundationScientificSourcePreparationServiceV1({ protocolResolver: async () => null });
  assert.deepEqual(await preparation.prepare({ collect_success: collected, collection_attempt_id: 'collection-1',
    execution_attempt_id: 'attempt-1', run_manifest_hash: fixture.prerequisite.run.run_manifest_hash,
    run_cell: fixture.prerequisite.run_cell, task_spec: fixture.prerequisite.task_spec }),
  { status: 'not_scientific', reason: 'scientific_contract_absent' });
  assert.ok(urls.includes(`/datasets/owner/results/resolve/${'c'.repeat(40)}/${input.materialized.record.redacted_manifest.result_path}`));
  const otherCommit = completedFixture({ sha: 'd'.repeat(40) });
  assert.notEqual((await otherCommit.transport.collect(otherCommit.input)).outcome.result_manifest_hash, collected.outcome.result_manifest_hash);
});

test('HF collect rejects missing, oversized, noncanonical, invalid-schema and drifted bindings', async () => {
  const base = completedFixture();
  const cases = [
    { options: { missing: 99 }, code: 'REAL_PROVIDER_RESULT_READ_FAILED', retryable: true },
    { options: { result: 'x'.repeat(4 * 1024 * 1024 + 1) }, code: 'REAL_PROVIDER_RESULT_INVALID', retryable: false },
    { options: { result: JSON.stringify(base.envelope, null, 2) }, code: 'REAL_PROVIDER_RESULT_INVALID', retryable: false },
    { options: { result: '{}' }, code: 'REAL_PROVIDER_RESULT_INVALID', retryable: false },
    { options: { result: canonicalizeExperimentV2Json(base.envelope).replace('"outputs":{}', '"outputs":{"overflow":1e999}') }, code: 'REAL_PROVIDER_RESULT_INVALID', retryable: false },
    { options: { result: canonicalizeExperimentV2Json({ ...base.envelope, run_id: 'wrong-run' }) }, code: 'REAL_PROVIDER_RESULT_BINDING_DRIFT', retryable: false },
    { options: { stage: 'RUNNING' as const }, code: 'REAL_PROVIDER_RESULT_INVALID', retryable: false },
  ];
  for (const entry of cases) {
    const current = completedFixture(entry.options);
    await assert.rejects(current.transport.collect(current.input), reason(entry.code, entry.retryable));
    if (entry.options.missing) assert.equal(current.reads(), 3);
    if (entry.options.stage) assert.equal(current.reads(), 0);
  }
});

test('HF HTTP status and network errors are classified without exposing tokens', async () => {
  for (const status of [400, 401, 403, 404, 429, 500, 503, 0]) {
    const { input } = setup();
    const transport = new ExperimentFoundationHfJobsTransportV1({ tokenProvider: { getToken: async () => 'hf_PRIVATE' },
      fetch: async () => { if (status === 0) throw new Error('hf_PRIVATE'); return new Response('hf_PRIVATE', { status }); } });
    await assert.rejects(transport.submit(input), reason('REAL_PROVIDER_RESPONSE_INVALID', status === 0 || status === 429 || status >= 500));
  }
});

test('HF label recovery follows bounded same-origin pagination and refuses spec drift on inspect', async () => {
  const { input } = setup();
  let lists = 0;
  const job = { ...input.materialized.create_job_request, id: 'job-1', status: { stage: 'RUNNING' } };
  const transport = new ExperimentFoundationHfJobsTransportV1({ tokenProvider: { getToken: async () => 'hf_PRIVATE' }, fetch: async (url) => {
    if (new URL(String(url)).pathname.endsWith('/job-1')) return Response.json(job);
    lists += 1;
    return lists === 1 ? Response.json([], { headers: { link: `<https://huggingface.co/api/jobs/owner?label=ef-attempt%3D${input.materialized.deterministic_label_value}&page=2>; rel="next"` } }) : Response.json([job]);
  } });
  assert.equal((await transport.reconcile({ ...input, create_permitted: false })).external_job_ref.job_id, 'job-1');
  assert.equal(lists, 2);
  const mismatch = new ExperimentFoundationHfJobsTransportV1({ tokenProvider: { getToken: async () => 'hf_PRIVATE' }, fetch: async () => Response.json({ ...job, environment: {} }) });
  await assert.rejects(mismatch.sync({ ...input, external_job_ref: { ref_type: 'hf_jobs_job', job_id: 'job-1', namespace_hash: input.materialized.record.redacted_manifest.namespace_hash } }), reason('REAL_PROVIDER_PAYLOAD_CONFLICT', false));
});

test('concurrent submits share an atomic create fence across asynchronous identity lookup', async () => {
  const { input } = setup();
  let creates = 0;
  let lookups = 0;
  let release: (() => void) | undefined;
  const bothLookups = new Promise<void>((resolve) => { release = resolve; });
  const transport = new ExperimentFoundationHfJobsTransportV1({ tokenProvider: { getToken: async () => 'hf_PRIVATE' }, fetch: async (url, init) => {
    if (String(url).endsWith('/api/datasets/owner/results')) return Response.json({ private: true });
    if (String(url).endsWith('/whoami-v2')) {
      lookups += 1;
      if (lookups === 2) release!();
      await bothLookups;
      return Response.json({ name: 'owner' });
    }
    if (init?.method !== 'POST') return Response.json([]);
    creates += 1;
    return Response.json({ ...input.materialized.create_job_request, id: 'only-job', status: { stage: 'RUNNING' } });
  } });
  const results = await Promise.allSettled([transport.submit(input), transport.submit(input)]);
  assert.equal(creates, 1);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  const rejected = results.find((result) => result.status === 'rejected');
  assert.ok(rejected && reason('REAL_PROVIDER_RECOVERY_NOT_FOUND', true)(rejected.reason));
});

test('malformed UTF-8 result bytes fail without retry or leaked diagnostics', async () => {
  const { input } = setup();
  const ref = { ref_type: 'hf_jobs_job' as const, job_id: 'job-1', namespace_hash: input.materialized.record.redacted_manifest.namespace_hash };
  const transport = new ExperimentFoundationHfJobsTransportV1({ tokenProvider: { getToken: async () => 'hf_PRIVATE' }, fetch: async (url) => {
    if (String(url).includes('/api/jobs/')) return Response.json({ ...input.materialized.create_job_request, id: ref.job_id, status: { stage: 'COMPLETED' } });
    if (String(url).endsWith('/paths-info/main')) return Response.json([{
      path: input.materialized.record.redacted_manifest.result_path, lastCommit: { id: 'c'.repeat(40) },
    }]);
    return new Response(new Uint8Array([0xff]));
  } });
  await assert.rejects(transport.collect({ ...input, external_job_ref: ref }), reason('REAL_PROVIDER_RESULT_INVALID', false));
});

test('HF discovery refuses malformed or foreign pagination before creating, and rejects echoed platform retries', async () => {
  for (const mode of ['malformed', 'foreign', 'attempts', 'retry'] as const) {
    const { input } = setup();
    let creates = 0;
    const job = { ...input.materialized.create_job_request, attempts: 2, id: 'job-1', status: { stage: 'RUNNING' } };
    const transport = new ExperimentFoundationHfJobsTransportV1({ tokenProvider: { getToken: async () => 'hf_PRIVATE' }, fetch: async (url, init) => {
      if (init?.method === 'POST') creates += 1;
      if (String(url).includes('/job-1')) return Response.json(mode === 'retry' ? { ...job, attempts: undefined, retry: 2 } : job);
      if (mode === 'attempts' || mode === 'retry') return Response.json([job]);
      return Response.json([], { headers: { link: mode === 'malformed' ? 'hf_PRIVATE; rel="next"' : '<https://evil.example/jobs>; rel="next"' } });
    } });
    await assert.rejects(transport.submit(input), reason(mode === 'attempts' || mode === 'retry' ? 'REAL_PROVIDER_PAYLOAD_CONFLICT' : 'REAL_PROVIDER_RESPONSE_INVALID', false));
    assert.equal(creates, 0);
  }
});


test('HF collect pins the result path last commit despite unrelated later repo commits', async () => {
  const before = completedFixture({ head: 'd'.repeat(40) });
  const after = completedFixture({ head: 'e'.repeat(40) });
  const first = await before.transport.collect(before.input);
  const second = await after.transport.collect(after.input);
  assert.equal(first.outcome.result_manifest_hash, second.outcome.result_manifest_hash);
  assert.deepEqual(first.validated_result, second.validated_result);
  for (const current of [before, after]) {
    assert.ok(current.urls.includes(`/datasets/owner/results/resolve/${'c'.repeat(40)}/${current.input.materialized.record.redacted_manifest.result_path}`));
    assert.equal(current.urls.some((url) => url.endsWith('/revision/main')), false);
  }
});

test('HF missing result path retries within the bounded visibility window', async () => {
  const delayed = completedFixture({ missingPaths: 2 });
  await delayed.transport.collect(delayed.input);
  assert.equal(delayed.pathReads(), 3);
  assert.equal(delayed.reads(), 1);
  const missing = completedFixture({ missingPaths: 99 });
  await assert.rejects(missing.transport.collect(missing.input), reason('REAL_PROVIDER_RESULT_READ_FAILED', true));
  assert.equal(missing.pathReads(), 3);
  assert.equal(missing.reads(), 0);
});
