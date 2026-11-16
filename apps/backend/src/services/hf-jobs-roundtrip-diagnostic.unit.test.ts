import assert from 'node:assert/strict';
import test from 'node:test';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, readFile, writeFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { Ajv } from 'ajv';
import { experimentFoundationV2EvaluationProtocolDraftContentV2Schema, type ExperimentFoundationV2EvaluationProtocolDraftContentV2 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-v2-contracts';
import { serverHashExperimentFoundationExecutionBundleRevisionV2 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import { diagnosticPreparationIntent } from '../test-support/experiment-preparation-fixture.js';
import { preparationSemanticPlan } from './experiment-preparation-template.js';
import { createHfJobsFixture } from './experiment-foundation-hf-jobs-v1-test-fixture.js';
import { ExperimentFoundationHfJobsPayloadV1Service } from './experiment-foundation-hf-jobs-payload-v1-service.js';
import { ExperimentFoundationHfJobsTransportV1 } from './experiment-foundation-hf-jobs-transport-v1.js';
import { ExperimentFoundationScientificSourcePreparationServiceV1 } from './experiment-foundation-scientific-source-v1-service.js';

const workload = fileURLToPath(new URL('../../../../workloads/hf-jobs-roundtrip-diagnostic/', import.meta.url));
const run = promisify(execFile);
async function fixture(cellKey = 'upload-roundtrip') {
  const intent = diagnosticPreparationIntent();
  if (intent.source.kind !== 'human_authored') throw new Error('manual source expected');
  const plan = preparationSemanticPlan(intent, intent.source.design);
  const protocol = plan.graph.assets.find((node) => node.asset_type === 'EvaluationProtocol');
  const protocolRef = plan.graph.admission.work_order_revision.asset_dependencies.find((ref) => ref.asset_type === 'EvaluationProtocol');
  assert.ok(protocol && protocolRef);
  const validate = new Ajv({ strict: false }).compile<ExperimentFoundationV2EvaluationProtocolDraftContentV2>(experimentFoundationV2EvaluationProtocolDraftContentV2Schema);
  assert.ok(validate(protocol.content));
  const exactProtocol = { evaluation_protocol: { ...protocolRef, asset_type: 'EvaluationProtocol' as const }, protocol_snapshot: protocol.content };
  const original = createHfJobsFixture();
  const content = plan.graph.execution_bundle;
  const bundle = { ...original.prerequisite.execution_bundle_revision, revision_content: content,
    content_hash: serverHashExperimentFoundationExecutionBundleRevisionV2(content) };
  const task = { ...original.prerequisite.task_spec, resource_snapshot: { cpu_cores: 2, memory_mb: 16384, execution_flavor: 'cpu-basic' },
    retry_snapshot: { max_attempts: 1, timeout_seconds: 1200 },
    execution_bundle: { ...original.prerequisite.task_spec.execution_bundle, content_hash: bundle.content_hash },
    command_snapshot: { command: content.entrypoint, arguments: [...content.arguments, `--cell-key=${cellKey}`] },
    io_snapshot: { ...original.prerequisite.task_spec.io_snapshot, ...content.output_contract, input_mirror_ordinals: [1] } };
  const prerequisite = { ...original.prerequisite, execution_bundle_revision: bundle, task_spec: task,
    run_cell: { ...original.prerequisite.run_cell, cell_key: cellKey } };
  const materialized = new ExperimentFoundationHfJobsPayloadV1Service().materialize(prerequisite, { ...original.profile, timeout_seconds: 1200 });
  const root = await mkdtemp(join(tmpdir(), 'ef-diagnostic-'));
  const input = join(root, 'input'); const output = join(root, 'output');
  await mkdir(input); await mkdir(output);
  await writeFile(join(input, 'fixture.txt'), await readFile(join(workload, 'fixtures/fixture.txt')));
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, ...materialized.create_job_request.environment,
    EXPERIMENT_FOUNDATION_CODE_DIR: workload, EXPERIMENT_FOUNDATION_INPUT_1_DIR: input,
    EXPERIMENT_FOUNDATION_OUTPUT_DIR: output, HF_TOKEN: 'hf_DIAGNOSTIC_SENTINEL' };
  return { root, input, output, env, prerequisite, materialized, exactProtocol, cellKey };
}

test('fixed diagnostic completes exact private-output collection but cannot seal scientific evidence', async () => {
  const f = await fixture();
  try {
    await access(join(workload, 'entrypoint.py'));
    const result = await run('python3', [join(workload, 'entrypoint.py'), `--cell-key=${f.cellKey}`], { env: f.env });
    assert.equal(result.stdout + result.stderr, '');
    const raw = await readFile(join(f.output, 'result.json'), 'utf8');
    assert.equal(raw.includes('hf_DIAGNOSTIC_SENTINEL'), false);
    const envelope = JSON.parse(raw);
    assert.equal(envelope.outputs.scientific_result, undefined);
    assert.equal(envelope.outputs.diagnostic.fixture_bytes, 34);
    const ref = { ref_type: 'hf_jobs_job' as const, job_id: 'diagnostic-job', namespace_hash: f.materialized.record.redacted_manifest.namespace_hash };
    const transport = new ExperimentFoundationHfJobsTransportV1({ tokenProvider: { getToken: async () => 'hf_JOBS' },
      writerTokenProvider: { getToken: async () => 'hf_WRITER' }, fetch: async (url, init) => {
        const path = new URL(String(url)).pathname;
        const token = new Headers(init?.headers).get('Authorization');
        if (path.includes('/api/jobs/')) {
          assert.equal(token, 'Bearer hf_JOBS');
          return Response.json({ ...f.materialized.create_job_request, id: ref.job_id, status: { stage: 'COMPLETED' } });
        }
        assert.equal(token, 'Bearer hf_WRITER');
        if (path.endsWith('/revision/main')) return Response.json({ sha: 'c'.repeat(40) });
        if (path.endsWith('/paths-info/main')) return Response.json([{ path: f.materialized.record.redacted_manifest.result_path, lastCommit: { id: 'b'.repeat(40) } }]);
        assert.ok(path.includes(`/resolve/${'b'.repeat(40)}/`));
        return new Response(raw);
      } });
    const collected = await transport.collect({ materialized: f.materialized, task_spec: f.prerequisite.task_spec,
      provider_idempotency_key: f.prerequisite.provider_idempotency_key, create_permitted: false, external_job_ref: ref });
    assert.ok('validated_result' in collected);
    const source = new ExperimentFoundationScientificSourcePreparationServiceV1({ protocolResolver: async () => f.exactProtocol });
    assert.deepEqual(await source.prepare({ collect_success: collected, collection_attempt_id: 'diagnostic-collection',
      execution_attempt_id: 'diagnostic-attempt', run_manifest_hash: f.prerequisite.run.run_manifest_hash,
      run_cell: f.prerequisite.run_cell, task_spec: f.prerequisite.task_spec }),
    { status: 'not_scientific', reason: 'scientific_contract_absent' });
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test('diagnostic refuses changed fixture bytes and mismatched source without a completion output', async () => {
  for (const change of ['fixture', 'source'] as const) {
    const f = await fixture();
    try {
      if (change === 'fixture') await writeFile(join(f.input, 'fixture.txt'), Buffer.concat([await readFile(join(workload, 'fixtures/fixture.txt')), Buffer.from('trailing-byte')]));
      else f.env.EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON = JSON.stringify({ ...JSON.parse(f.env.EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON!), cell_key: 'cancel-wait' });
      await assert.rejects(run('python3', [join(workload, 'entrypoint.py'), '--cell-key=upload-roundtrip'], { env: f.env }), /fixture|binding/);
      await assert.rejects(access(join(f.output, 'result.json')));
    } finally { await rm(f.root, { recursive: true, force: true }); }
  }
});

test('diagnostic bounds each fixture read to 35 bytes before checking content', async () => {
  const f = await fixture();
  try {
    const guardedRead = `
import io, runpy, sys
from pathlib import Path
from unittest.mock import patch
class BoundedReader(io.BytesIO):
    def read(self, size=-1):
        assert 0 <= size <= 35, 'unbounded fixture read'
        return super().read(size)
original = Path.open
def guarded(path, *args, **kwargs):
    if path.name == 'fixture.txt':
        with open(path, 'rb') as source:
            return BoundedReader(source.read(35))
    return original(path, *args, **kwargs)
sys.argv = sys.argv[1:]
with patch.object(Path, 'open', guarded):
    runpy.run_path(sys.argv[0], run_name='__main__')
`;
    await run('python3', ['-c', guardedRead, join(workload, 'entrypoint.py'), '--cell-key=upload-roundtrip'], { env: f.env });
    assert.equal(JSON.parse(await readFile(join(f.output, 'result.json'), 'utf8')).outputs.diagnostic.fixture_bytes, 34);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test('cancel diagnostic stays alive until termination and never writes a successful result', { timeout: 10000 }, async (t) => {
  const f = await fixture('cancel-wait');
  const child = spawn('python3', [join(workload, 'entrypoint.py'), '--cell-key=cancel-wait'], { env: f.env, signal: t.signal });
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
  try {
    const done = new Promise<[number | null, NodeJS.Signals | null]>((resolve, reject) => {
      child.once('error', reject); child.once('exit', (code, signal) => resolve([code, signal]));
    });
    const ready = new Promise<void>((resolve) => child.stdout.on('data', (chunk: Buffer) => {
      if (chunk.toString().includes('diagnostic_cancel_ready')) resolve();
    }));
    await Promise.race([ready, done.then(() => assert.fail('cancel workload exited before readiness'))]);
    child.kill('SIGTERM');
    assert.deepEqual(await done, [null, 'SIGTERM']);
    await assert.rejects(access(join(f.output, 'result.json')));
  } finally { child.kill('SIGKILL'); await closed; await rm(f.root, { recursive: true, force: true }); }
});
