import type { HfJobsRealProviderProfileV1 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-hf-jobs-provider-v1-contracts';
import type { ExperimentFoundationExecutionBundleContentV3 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-real-provider-v2-contracts';
import { serverHashExperimentFoundationExecutionBundleRevisionV2, serverHashExperimentFoundationHfRepoPinV1 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import { createRealProviderV2TestFixture } from './experiment-foundation-real-provider-v2-test-fixture.js';

export function createHfJobsFixture() {
  const legacy = createRealProviderV2TestFixture();
  const pin = { repo: { repo_type: 'model' as const, repo_id: 'owner/code', revision: 'a'.repeat(40) }, path_in_repo: '' };
  const inputPin = { repo: { repo_type: 'dataset' as const, repo_id: 'owner/data', revision: 'b'.repeat(40) }, path_in_repo: 'train' };
  const content: ExperimentFoundationExecutionBundleContentV3 = {
    execution_bundle_schema_version: 'v3', code_artifact: { ...pin, pin_digest: serverHashExperimentFoundationHfRepoPinV1(pin) },
    inputs: [{ ...inputPin, pin_digest: serverHashExperimentFoundationHfRepoPinV1(inputPin), ordinal: 1,
      dataset_revision: { asset_type: 'Dataset', logical_id: 'dataset-1', revision_id: 'dataset-revision-1', revision_sequence: 1, content_hash: `sha256:${'4'.repeat(64)}` } }],
    container_image: { image_ref: `python@sha256:${'d'.repeat(64)}` },
    permitted_scope: 'hf_jobs_diagnostic', entrypoint: 'python3', arguments: ['/mnt/pea-code/entrypoint.py'],
    dependency_lock_digest: `sha256:${'6'.repeat(64)}`, output_contract: legacy.bundle.revision_content.output_contract,
  };
  const bundle = { ...legacy.bundle, schema_version: 'v3' as const, revision_content: content,
    content_hash: serverHashExperimentFoundationExecutionBundleRevisionV2(content) };
  const cell = legacy.prerequisite.cells[0]!;
  const task = { ...cell.task_spec, execution_bundle: { ...cell.task_spec.execution_bundle, content_hash: bundle.content_hash } };
  const profile: HfJobsRealProviderProfileV1 = {
    schema_version: 'HfJobsRealProviderProfile@v1', provider: 'hf_jobs', namespace: 'owner', flavor: 'cpu-basic',
    timeout_seconds: 600, output_repo_id: 'owner/results', code_mount_path: '/mnt/pea-code',
    input_mount_root: '/mnt/pea-input', output_dir: '/mnt/pea-output', token_secret_name: 'HF_TOKEN',
    hub_client_requirement: 'huggingface_hub==2.2.0',
  };
  return { profile, prerequisite: { run: legacy.prerequisite.run, run_cell: cell.run_cell, task_spec: task,
    execution_bundle_revision: bundle, provider_idempotency_key: 'attempt-1:submit:1' } };
}
