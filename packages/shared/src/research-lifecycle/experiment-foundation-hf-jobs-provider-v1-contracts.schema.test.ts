import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import { experimentFoundationExecutionBundleContentV3Schema } from './experiment-foundation-real-provider-v2-contracts.js';
import { hfJobsRealProviderProfileV1Schema, hfJobsCreateJobPayloadV1Schema,
  hfJobsExternalJobRefV1Schema, hfJobsNormalizedOutcomeV1Schema } from './experiment-foundation-hf-jobs-provider-v1-contracts.js';
import { paperImplementationExecutableWorkOrderRevisionSnapshotV2Schema, experimentFoundationExecutableTrainingTaskSpecSnapshotV2Schema } from './experiment-foundation-real-provider-v2-contracts.js';
import { canonicalizeExperimentV2Json } from './experiment-v2-canonical-hash.js';
import { serverHashExperimentFoundationV2TrainingTaskSpec, serverHashPaperImplementationExperimentV2WorkOrderRevision,
  type ExperimentFoundationV2TrainingTaskSpecHashInput } from './experiment-v2-canonical-hash.js';
import type { PaperImplementationExecutableWorkOrderRevisionSnapshotV2 } from './experiment-foundation-real-provider-v2-contracts.js';

async function validates(schema: Readonly<Record<string, unknown>>, payload: object) {
  const app = Fastify({ ajv: { customOptions: { removeAdditional: false, coerceTypes: false } } });
  app.post('/', { schema: { body: schema } }, async (request) => request.body);
  const response = await app.inject({ method: 'POST', url: '/', payload });
  await app.close();
  if (response.statusCode === 200) assert.equal(canonicalizeExperimentV2Json(response.json()), canonicalizeExperimentV2Json(payload));
  return response.statusCode === 200;
}

export function hfBundleContent() {
  const pin = {
    repo: { repo_type: 'model' as const, repo_id: 'owner/code', revision: 'a'.repeat(40) },
    path_in_repo: '', pin_digest: `sha256:${'b'.repeat(64)}`,
  };
  return {
    execution_bundle_schema_version: 'v3' as const, code_artifact: pin,
    inputs: [{ ...pin, ordinal: 1, dataset_revision: {
      asset_type: 'Dataset' as const, logical_id: 'data', revision_id: 'data-rev',
      revision_sequence: 1, content_hash: `sha256:${'c'.repeat(64)}`,
    } }],
    container_image: { image_ref: `python@sha256:${'d'.repeat(64)}` },
    permitted_scope: 'hf_jobs_diagnostic' as const, entrypoint: 'python3', arguments: ['/code/main.py'],
    dependency_lock_digest: `sha256:${'e'.repeat(64)}`,
    output_contract: { result_envelope_schema: 'ExperimentFoundationProviderResultEnvelope@v1' as const,
      result_object_name: 'result.json', parser_profile_version: 'v1', parser_profile_hash: `sha256:${'f'.repeat(64)}` },
  };
}

test('v3 bundle requires commit pins, relative paths, image digests and scope binding', async () => {
  const valid = hfBundleContent();
  assert.equal(await validates(experimentFoundationExecutionBundleContentV3Schema, valid), true);
  for (const revision of ['main', 'A'.repeat(40), 'a'.repeat(39)]) {
    assert.equal(await validates(experimentFoundationExecutionBundleContentV3Schema, {
      ...valid, code_artifact: { ...valid.code_artifact, repo: { ...valid.code_artifact.repo, revision } },
    }), false);
  }
  assert.equal(await validates(experimentFoundationExecutionBundleContentV3Schema, {
    ...valid, code_artifact: { ...valid.code_artifact, path_in_repo: "source files/研究 'code'" },
  }), true);
  for (const path_in_repo of ['/code', '../code', 'code/../x', 'code//x', 'code/']) {
    assert.equal(await validates(experimentFoundationExecutionBundleContentV3Schema, {
      ...valid, code_artifact: { ...valid.code_artifact, path_in_repo },
    }), false);
  }
  for (const image_ref of ['python:3.12', 'hf.co/spaces/owner/space', `python:3@sha256:${'d'.repeat(64)}`]) {
    assert.equal(await validates(experimentFoundationExecutionBundleContentV3Schema, {
      ...valid, container_image: { image_ref },
    }), false);
  }
  const scientific = { ...valid, permitted_scope: 'hf_jobs_scientific' };
  assert.equal(await validates(experimentFoundationExecutionBundleContentV3Schema, scientific), false);
  const bound = { ...scientific, output_contract: { ...valid.output_contract,
    scientific_result_schema_version: 'v1', scientific_result_schema_hash: `sha256:${'1'.repeat(64)}` } };
  assert.equal(await validates(experimentFoundationExecutionBundleContentV3Schema, bound), true);
  assert.equal(await validates(experimentFoundationExecutionBundleContentV3Schema, { ...bound, permitted_scope: 'hf_jobs_diagnostic' }), false);
});

const profile = { schema_version: 'HfJobsRealProviderProfile@v1', provider: 'hf_jobs', namespace: 'owner', flavor: 'cpu-basic',
  timeout_seconds: 600, output_repo_id: 'owner/results', code_mount_path: '/code', input_mount_root: '/inputs',
  output_dir: '/output', token_secret_name: 'HF_TOKEN', hub_client_requirement: 'huggingface_hub==2.2.0' };
const request = { dockerImage: `python@sha256:${'d'.repeat(64)}`, command: ['sh', '-c', 'set -eu\ntrue'], arguments: [],
  environment: { EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON: '{}', EXPERIMENT_FOUNDATION_CODE_DIR: '/code',
    EXPERIMENT_FOUNDATION_OUTPUT_DIR: '/output', EXPERIMENT_FOUNDATION_RESULT_PATH_IN_REPO: `attempts/${'a'.repeat(32)}/result.json`,
    EXPERIMENT_FOUNDATION_OUTPUT_REPO_ID: 'owner/results', EXPERIMENT_FOUNDATION_INPUT_1_DIR: '/inputs/1' },
  secrets: { HF_TOKEN: '__EF_HF_TOKEN_AT_SEND_TIME__' }, flavor: 'cpu-basic', timeoutSeconds: 600, attempts: 1,
  labels: { name: 'ef-test', 'ef-attempt': 'a'.repeat(32) }, volumes: [
    { type: 'model', source: 'owner/code', mountPath: '/code', revision: 'b'.repeat(40), readOnly: true },
    { type: 'dataset', source: 'owner/data', mountPath: '/inputs/1', revision: 'c'.repeat(40), readOnly: true, path: 'train' },
  ] };

test('HF profile and create body enforce exact identities and secret-free materialization', async () => {
  assert.equal(await validates(hfJobsRealProviderProfileV1Schema, profile), true);
  for (const drift of [{ timeout_seconds: 59 }, { timeout_seconds: 604_801 }, { token_secret_name: 'TOKEN' },
    { hub_client_requirement: 'huggingface_hub>=2' }, { flavor: 'T4' }, { output_dir: '/a/../b' }, { code_mount_path: '/..' }, { input_mount_root: '/.' }, { token: 'private' }]) {
    assert.equal(await validates(hfJobsRealProviderProfileV1Schema, { ...profile, ...drift }), false);
  }
  assert.equal(await validates(hfJobsCreateJobPayloadV1Schema, request), true);
  for (const drift of [{ attempts: 2 }, { secrets: { HF_TOKEN: 'hf_private' } }, { arguments: ['x'] },
    { environment: { ...request.environment, HF_TOKEN: 'private' } },
    { labels: { ...request.labels, 'ef-attempt': 'A'.repeat(32) } },
    { volumes: request.volumes.map((volume) => ({ ...volume, readOnly: false })) }]) {
    assert.equal(await validates(hfJobsCreateJobPayloadV1Schema, { ...request, ...drift }), false);
  }
});

test('HF external refs and outcomes are closed and stage/state coupled', async () => {
  const ref = { ref_type: 'hf_jobs_job', job_id: 'job-1', namespace_hash: `sha256:${'a'.repeat(64)}` };
  assert.equal(await validates(hfJobsExternalJobRefV1Schema, ref), true);
  assert.equal(await validates(hfJobsExternalJobRefV1Schema, { ...ref, region_id_hash: ref.namespace_hash }), false);
  const outcome = { outcome_schema_version: 'HfJobsNormalizedOutcome@v1', adapter_identity: 'hf_jobs_http@v1', operation: 'sync',
    provider_idempotency_key: 'attempt-1', payload_hash: ref.namespace_hash, response_hash: ref.namespace_hash,
    external_job_ref: ref, provider_stage: 'RUNNING', normalized_state: 'running', result_manifest_hash: null };
  assert.equal(await validates(hfJobsNormalizedOutcomeV1Schema, outcome), true);
  assert.equal(await validates(hfJobsNormalizedOutcomeV1Schema, { ...outcome, provider_stage: 'COMPLETED' }), false);
  assert.equal(await validates(hfJobsNormalizedOutcomeV1Schema, { ...outcome, provider_stage: 'UNKNOWN' }), false);
});

test('optional flavor validates without adding defaults to legacy resources', async () => {
  const legacy = { cpu_cores: 1, memory_mb: 512 };
  const bytes = '{"cpu_cores":1,"memory_mb":512}';
  for (const schema of [paperImplementationExecutableWorkOrderRevisionSnapshotV2Schema.properties.resource_snapshot,
    experimentFoundationExecutableTrainingTaskSpecSnapshotV2Schema.properties.resource_snapshot]) {
    assert.equal(await validates(schema, legacy), true);
    assert.equal(canonicalizeExperimentV2Json(legacy), bytes);
    assert.equal(await validates(schema, { ...legacy, execution_flavor: 't4-small' }), true);
    assert.equal(await validates(schema, { ...legacy, execution_flavor: 'GPU_big' }), false);
  }

});

test('complete legacy executable WorkOrder and TaskSpec snapshots retain their stored bytes and hashes', async () => {
  const hash = `sha256:${'1'.repeat(64)}`;
  const bundle = { execution_bundle_id: 'bundle', execution_bundle_revision_id: 'bundle-rev', revision_sequence: 1, content_hash: hash };
  const workOrder: PaperImplementationExecutableWorkOrderRevisionSnapshotV2 = {
    work_order_schema_version: 'v2', title: 'Legacy', objective: 'Compatibility', readiness_attestation_id: 'ready',
    readiness_attestation_hash: hash, asset_dependencies: [{ asset_type: 'Dataset', logical_id: 'data', revision_id: 'data-rev', revision_sequence: 1, content_hash: hash }],
    execution_bundle: bundle, resource_snapshot: { cpu_cores: 1, memory_mb: 512 },
    run_policy: { max_attempts_per_cell: 1, timeout_seconds: 600 },
  };
  const snapshot = {
    schema_version: 'v2', execution_bundle: bundle, command_snapshot: { command: 'python3', arguments: ['/code/main.py', '--cell-key=cell'] },
    io_snapshot: { input_keys: ['data'], output_keys: ['real_provider_result_envelope'], input_mirror_ordinals: [1], result_object_name: 'result.json',
      result_envelope_schema: 'ExperimentFoundationProviderResultEnvelope@v1', parser_profile_version: 'v1', parser_profile_hash: hash },
    resource_snapshot: { cpu_cores: 1, memory_mb: 512 }, retry_snapshot: { max_attempts: 1, timeout_seconds: 600 },
  } as const;
  // Use mutable arrays as required by the persisted contract; JSON itself has no readonly distinction.
  const task: ExperimentFoundationV2TrainingTaskSpecHashInput = {
    task_spec_schema_version: 'v2', execution_bundle: bundle, materialization_key: 'materialization', run_recipe_id: 'recipe',
    external_pi_work_order_revision_id: 'work-order-rev', external_pi_work_order_revision_hash: hash,
    external_pi_cell_id: 'pi-cell', external_pi_cell_hash: hash,
    admitted_cell: { ordinal: 1, work_order_cell_id: 'pi-cell', cell_key: 'cell', cell_hash: hash, seed: 1, repeat_index: 1,
      parameters: [], required_result_contract: { metrics: [], artifacts: [] } },
    command_snapshot: { command: snapshot.command_snapshot.command, arguments: [...snapshot.command_snapshot.arguments] },
    io_snapshot: { ...snapshot.io_snapshot, input_keys: [...snapshot.io_snapshot.input_keys], output_keys: [...snapshot.io_snapshot.output_keys],
      input_mirror_ordinals: [...snapshot.io_snapshot.input_mirror_ordinals] },
    resource_snapshot: snapshot.resource_snapshot, retry_snapshot: snapshot.retry_snapshot,
  };
  const storedOrder = canonicalizeExperimentV2Json(workOrder);
  const storedTask = canonicalizeExperimentV2Json(snapshot);
  assert.equal(await validates(paperImplementationExecutableWorkOrderRevisionSnapshotV2Schema, JSON.parse(storedOrder)), true);
  assert.equal(await validates(experimentFoundationExecutableTrainingTaskSpecSnapshotV2Schema, JSON.parse(storedTask)), true);
  assert.equal(serverHashPaperImplementationExperimentV2WorkOrderRevision(workOrder), 'sha256:03927cbf1730a8c20291a7c5678cceecfe4c04c7470ef185e043abcedcc82757');
  assert.equal(serverHashExperimentFoundationV2TrainingTaskSpec(task), 'sha256:88394367fba8d75a37cb237a230443e056e30f8c9db1586f31f52c3c3b66381d');
  assert.equal(storedOrder.includes('execution_flavor'), false);
  assert.equal(storedTask.includes('execution_flavor'), false);
});
