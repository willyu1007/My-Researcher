import assert from 'node:assert/strict';
import test from 'node:test';
import { ExperimentFoundationHfJobsPayloadV1Service } from './experiment-foundation-hf-jobs-payload-v1-service.js';
import { createHfJobsFixture } from './experiment-foundation-hf-jobs-v1-test-fixture.js';
import { spawnSync } from 'node:child_process';
import { serverHashExperimentFoundationExecutionBundleRevisionV2 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';

function refreeze(fixture: ReturnType<typeof createHfJobsFixture>) {
  const bundle = fixture.prerequisite.execution_bundle_revision;
  bundle.content_hash = serverHashExperimentFoundationExecutionBundleRevisionV2(bundle.revision_content);
  fixture.prerequisite.task_spec.execution_bundle.content_hash = bundle.content_hash;
}

test('HF command preserves POSIX argument bytes and fails the pipeline on any failed step', () => {
  const fixture = createHfJobsFixture();
  const args = ['%s\n', "space quote' $(printf INJECTED) `printf ALSO` ; &", '/mnt/pea-code/file'];
  fixture.prerequisite.execution_bundle_revision.revision_content.entrypoint = 'printf';
  fixture.prerequisite.execution_bundle_revision.revision_content.arguments = args;
  fixture.prerequisite.task_spec.command_snapshot = { command: 'printf', arguments: [...args, '--cell-key=cell-a'] };
  refreeze(fixture);
  const payload = new ExperimentFoundationHfJobsPayloadV1Service().materialize(fixture.prerequisite, fixture.profile);
  const script = payload.create_job_request.command[2];
  const command = script.split('\n').slice(4, -1).join('\n');
  const result = spawnSync('sh', ['-c', command], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, `${args.slice(1).join('\n')}\n--cell-key=cell-a\n`);
  assert.ok(script.startsWith('set -eu\n'));
  assert.match(script, /python3 -m pip install --quiet huggingface_hub==2\.2\.0/);
  assert.match(script, /hf upload "\$EXPERIMENT_FOUNDATION_OUTPUT_REPO_ID"/);
});
