import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Ajv } from 'ajv';
import { experimentFoundationProviderResultEnvelopeV1Schema } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-real-provider-v2-contracts';
import { experimentFoundationScientificResultPayloadV1Schema } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-scientific-source-v1-contracts';
import { canonicalizeExperimentV2Json } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';

const workload = fileURLToPath(new URL('../../../../workloads/paper2-musique-cycle1-audit/', import.meta.url));
const study = process.env.P516_FACT;

test('disconnected Paper 2 arithmetic fixture satisfies both EF payload contracts', { skip: !study }, (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'paper2-replay-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const python = process.env.P516_PYTHON ?? join(workload, '.venv/bin/python');
  const target = join(temp, 'inputs');
  const code = join(target, 'code');
  execFileSync(python, ['-B', '-c',
    'import stage,sys; from pathlib import Path; stage.prepare(Path(sys.argv[1]),Path(sys.argv[2]))',
    study!, target], { cwd: join(workload, 'prepare-v2') });
  const hash = `sha256:${'a'.repeat(64)}`;
  const ajv = new Ajv({ strict: false });
  const envelope = ajv.compile(experimentFoundationProviderResultEnvelopeV1Schema);
  const result = ajv.compile(experimentFoundationScientificResultPayloadV1Schema);
  for (const [cell, count] of [['guarded-review', 12], ['legacy-exact', 6]] as const) {
    const output = join(temp, cell);
    const binding = {
      result_envelope_schema: 'ExperimentFoundationProviderResultEnvelope@v1',
      execution_bundle_revision_id: 'fixture-bundle', execution_bundle_revision_hash: hash,
      run_id: 'fixture-run', run_manifest_hash: hash, run_cell_id: 'fixture-' + cell, cell_key: cell,
      training_task_spec_id: 'fixture-task', training_task_spec_hash: hash,
      parser_profile_version: 'scientific_result_parser@v1',
      parser_profile_hash: 'sha256:96f287cdaf36ceb92df971a9b917f183423bd13d7045fda32445ed68b52ab519',
    };
    execFileSync('/bin/sh', ['run.sh', '--cell-key', cell], { cwd: code, timeout: 300_000,
      env: {
        EXPERIMENT_FOUNDATION_PYTHON: python, EXPERIMENT_FOUNDATION_CODE_DIR: code,
        EXPERIMENT_FOUNDATION_OUTPUT_DIR: output, EXPERIMENT_FOUNDATION_INPUT_1_DIR: join(target, 'corpus'),
        EXPERIMENT_FOUNDATION_INPUT_2_DIR: join(target, 'protocol'),
        EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON: JSON.stringify(binding),
      } });
    const raw = readFileSync(join(output, 'result.json'), 'utf8');
    const payload = JSON.parse(raw);
    const { outputs, ...source } = payload;
    assert.equal(canonicalizeExperimentV2Json(payload), raw);
    assert.deepEqual(source, binding);
    assert.ok(envelope(payload), ajv.errorsText(envelope.errors));
    const scientific = outputs.scientific_result;
    assert.ok(result(scientific), ajv.errorsText(result.errors));
    assert.equal(scientific.observations[0].value, count);
    assert.deepEqual(scientific.observations[0].statistic, { kind: 'sum', sample_size: 18 });
    const bytes = readFileSync(join(output, 'paper2_replay.json'));
    assert.equal(scientific.artifacts[0].content_hash, 'sha256:' + createHash('sha256').update(bytes).digest('hex'));
    assert.equal(scientific.artifacts[0].byte_size, bytes.length);
    const report = JSON.parse(bytes.toString('utf8'));
    assert.equal(report.assessment.status, 'hold');
    assert.equal(report.assessment.normal_min_units, 2991);
    assert.equal(report.measurement['QC.both'].kappa, null);
    assert.equal(report.certificates.assignments, 67142);
    assert.equal(report.certificates.retained, 10);
    assert.equal(report.certificates.nonmechanical, 1);
    assert.equal(report.certificates.blocks.graphs, 838);
    assert.equal(report.certificates.exhaustive.partial, 870552);
    assert.equal(report.certificates.pivotal[0].id, 'Q02');
  }
});
