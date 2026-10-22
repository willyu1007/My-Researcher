import assert from 'node:assert/strict';
import test from 'node:test';
import { ExperimentFoundationHfJobsPayloadV1Service } from './experiment-foundation-hf-jobs-payload-v1-service.js';
import { createHfJobsFixture } from './experiment-foundation-hf-jobs-v1-test-fixture.js';
import { spawnSync } from 'node:child_process';
import { serverHashExperimentFoundationExecutionBundleRevisionV2 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import { ExperimentFoundationHfJobsErrorV1 } from './experiment-foundation-hf-jobs-error-v1.js';

test('HF payload is deterministic and exactly rematerializes without token material', () => {
  const { profile, prerequisite } = createHfJobsFixture();
  const service = new ExperimentFoundationHfJobsPayloadV1Service();
  const payload = service.materialize(prerequisite, profile);
  assert.deepEqual(service.materialize(prerequisite, profile), payload);
  assert.deepEqual(service.rematerializeAndVerify(prerequisite, profile, {
    ...payload.record, id: 'payload-1', created_at: '2026-10-23T00:00:00Z',
  }), payload);
  assert.equal(payload.deterministic_label_value, '1e9867fc166b09dd8925081d70882f6c');
  assert.notEqual(service.materialize({ ...prerequisite, provider_idempotency_key: 'attempt-2:submit:1' }, profile).deterministic_label_value, payload.deterministic_label_value);
  assert.equal(payload.create_job_request.attempts, 1);
  assert.deepEqual(payload.create_job_request.secrets, { HF_TOKEN: '__EF_HF_TOKEN_AT_SEND_TIME__' });
  assert.equal(JSON.stringify(payload.record).includes('__EF_HF_TOKEN_AT_SEND_TIME__'), false);
  assert.equal(payload.create_job_request.volumes[1]?.path, 'train');
  assert.match(payload.create_job_request.command[2], /hf upload/);
});

function refreeze(fixture: ReturnType<typeof createHfJobsFixture>) {
  const bundle = fixture.prerequisite.execution_bundle_revision;
  bundle.content_hash = serverHashExperimentFoundationExecutionBundleRevisionV2(bundle.revision_content);
  fixture.prerequisite.task_spec.execution_bundle.content_hash = bundle.content_hash;
}
function invalid(error: unknown) { return error instanceof ExperimentFoundationHfJobsErrorV1 && error.reasonCode === 'REAL_PROVIDER_PAYLOAD_INVALID'; }

test('HF payload refuses flavor/timeout mismatch, overlapping mounts, stale bundle pins and oversized requests', () => {
  const service = new ExperimentFoundationHfJobsPayloadV1Service();
  for (const change of ['flavor', 'timeout', 'mount', 'size', 'command', 'scope'] as const) {
    const fixture = createHfJobsFixture();
    if (change === 'scope') {
      fixture.prerequisite.task_spec.io_snapshot.scientific_result_schema_version = 'v1';
      fixture.prerequisite.task_spec.io_snapshot.scientific_result_schema_hash = `sha256:${'1'.repeat(64)}`;
    }
    if (change === 'flavor') fixture.prerequisite.task_spec.resource_snapshot.execution_flavor = 't4-small';
    if (change === 'timeout') fixture.profile.timeout_seconds += 60;
    if (change === 'mount') fixture.profile.input_mount_root = `${fixture.profile.code_mount_path}/inputs`;
    if (change === 'size') {
      fixture.prerequisite.execution_bundle_revision.revision_content.arguments.push('x'.repeat(65_536));
      fixture.prerequisite.task_spec.command_snapshot.arguments.splice(-1, 0, 'x'.repeat(65_536));
      refreeze(fixture);
    }
    if (change === 'command') fixture.prerequisite.task_spec.command_snapshot.arguments.push('unexpected');
    assert.throws(() => service.materialize(fixture.prerequisite, fixture.profile), invalid);
  }
  const fixture = createHfJobsFixture();
  fixture.prerequisite.execution_bundle_revision.revision_content.code_artifact.pin_digest = `sha256:${'0'.repeat(64)}`;
  assert.throws(() => service.materialize(fixture.prerequisite, fixture.profile), /pin digest/);
});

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

test('HF rematerialization refuses a changed persisted manifest or payload hash', () => {
  const fixture = createHfJobsFixture();
  const service = new ExperimentFoundationHfJobsPayloadV1Service();
  const payload = service.materialize(fixture.prerequisite, fixture.profile);
  for (const drift of [{ payload_hash: `sha256:${'0'.repeat(64)}` }, { redacted_manifest: {} }]) {
    assert.throws(() => service.rematerializeAndVerify(fixture.prerequisite, fixture.profile,
      { ...payload.record, id: 'p', created_at: '2026-10-23T00:00:00Z', ...drift }),
    (error: unknown) => error instanceof ExperimentFoundationHfJobsErrorV1 && error.reasonCode === 'REAL_PROVIDER_PAYLOAD_CONFLICT');
  }
});
