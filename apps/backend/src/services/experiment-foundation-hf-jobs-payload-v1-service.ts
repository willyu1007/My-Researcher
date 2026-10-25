import { isDeepStrictEqual } from 'node:util';
import { Ajv } from 'ajv';
import {
  HF_JOBS_ADAPTER_IDENTITY_V1, HF_JOBS_PAYLOAD_SCHEMA_V1, HF_JOBS_PROFILE_SCHEMA_V1,
  HF_JOBS_TOKEN_PLACEHOLDER_V1, hfJobsCreateJobPayloadV1Schema, hfJobsRealProviderProfileV1Schema,
  type HfJobsCreateJobPayloadV1, type HfJobsRealProviderProfileV1, type HfJobsRedactedManifestV1,
  type HfJobsVolumeV1,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-hf-jobs-provider-v1-contracts';
import {
  EXPERIMENT_FOUNDATION_REAL_PROVIDER_PAYLOAD_HASH_PROFILE_V2,
  type ExperimentFoundationExecutableTrainingTaskSpecV2,
  type ExperimentFoundationExecutionBundleRevisionV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-real-provider-v2-contracts';
import type { ExperimentFoundationRunCellV2, ExperimentFoundationRunV2 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-v2-contracts';
import { canonicalizeExperimentV2Json, serverHashExperimentFoundationExecutionBundleRevisionV2,
  serverHashExperimentV2SemanticContent } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import type { ExperimentFoundationProviderPayloadV2Record } from '../repositories/experiment-foundation-execution-v2.repository.js';
import { assertBundleContent } from './experiment-foundation-execution-bundle-v2-service.js';
import { ExperimentFoundationHfJobsErrorV1 } from './experiment-foundation-hf-jobs-error-v1.js';

export interface HfJobsPayloadPrerequisiteV1 {
  run: ExperimentFoundationRunV2;
  run_cell: ExperimentFoundationRunCellV2;
  task_spec: ExperimentFoundationExecutableTrainingTaskSpecV2;
  execution_bundle_revision: ExperimentFoundationExecutionBundleRevisionV2;
  provider_idempotency_key: string;
}
export interface MaterializedHfJobsPayloadV1 {
  record: Omit<ExperimentFoundationProviderPayloadV2Record, 'id' | 'created_at' | 'redacted_manifest'> & {
    payload_schema: typeof HF_JOBS_PAYLOAD_SCHEMA_V1;
    adapter_identity: typeof HF_JOBS_ADAPTER_IDENTITY_V1;
    execution_mode: 'real_provider';
    provenance: 'real_provider';
    provider_profile_version: typeof HF_JOBS_PROFILE_SCHEMA_V1;
    redacted_manifest: HfJobsRedactedManifestV1;
  };
  create_job_request: HfJobsCreateJobPayloadV1;
  canonical_payload_bytes: string;
  namespace: string;
  deterministic_label_value: string;
}
const ajv = new Ajv({ strict: false, allErrors: true, removeAdditional: false });
const profileValid = ajv.compile<HfJobsRealProviderProfileV1>(hfJobsRealProviderProfileV1Schema);
const requestValid = ajv.compile<HfJobsCreateJobPayloadV1>(hfJobsCreateJobPayloadV1Schema);

export class ExperimentFoundationHfJobsPayloadV1Service {
  materialize(input: HfJobsPayloadPrerequisiteV1, profile: HfJobsRealProviderProfileV1): MaterializedHfJobsPayloadV1 {
    const { run, run_cell: cell, task_spec: task, execution_bundle_revision: bundle } = input;
    const content = bundle.revision_content;
    assertBundleContent(content);
    if (content.execution_bundle_schema_version !== 'v3' || bundle.schema_version !== 'v3'
      || serverHashExperimentFoundationExecutionBundleRevisionV2(content) !== bundle.content_hash
      || !profileValid(profile)
      || (task.resource_snapshot.execution_flavor ?? 'cpu-basic') !== profile.flavor
      || task.retry_snapshot.timeout_seconds !== profile.timeout_seconds) {
      throw invalid('HF profile, flavor, timeout or frozen v3 bundle is invalid.');
    }
    if (cell.run_id !== run.run_id || cell.training_task_spec_id !== task.training_task_spec_id
      || cell.training_task_spec_hash !== task.task_spec_hash
      || cell.external_pi_cell_id !== task.external_pi_cell_id || cell.external_pi_cell_hash !== task.external_pi_cell_hash
      || task.external_pi_work_order_revision_id !== run.external_pi_work_order_revision_id
      || task.external_pi_work_order_revision_hash !== run.external_pi_work_order_revision_hash
      || !isDeepStrictEqual(task.execution_bundle, {
        execution_bundle_id: bundle.execution_bundle_id, execution_bundle_revision_id: bundle.execution_bundle_revision_id,
        revision_sequence: bundle.revision_sequence, content_hash: bundle.content_hash,
      }) || input.provider_idempotency_key.trim().length === 0) {
      throw invalid('HF payload prerequisite exact lineage drifted.');
    }
    if (!isDeepStrictEqual(task.command_snapshot, { command: content.entrypoint,
      arguments: [...content.arguments, `--cell-key=${cell.cell_key}`] })
      || !isDeepStrictEqual(task.io_snapshot.input_mirror_ordinals, content.inputs.map((part) => part.ordinal))
      || content.output_contract.result_object_name !== 'result.json'
      || task.io_snapshot.scientific_result_schema_version !== content.output_contract.scientific_result_schema_version
      || task.io_snapshot.scientific_result_schema_hash !== content.output_contract.scientific_result_schema_hash
      || Object.entries(content.output_contract).some(([key, value]) => (
        task.io_snapshot[key as keyof typeof task.io_snapshot] !== value
      ))) {
      throw invalid('HF TaskSpec command or output contract drifted from its exact bundle.');
    }
    const roots = [profile.code_mount_path, profile.input_mount_root, profile.output_dir];
    if (roots.some((path, i) => roots.some((other, j) => i !== j && (
      path === other || path.startsWith(`${other}/`) || other.startsWith(`${path}/`)
    )))) throw invalid('HF mount roots must be absolute, canonical and disjoint.');
    if (![task.command_snapshot.command, ...task.command_snapshot.arguments].some(
      (arg) => arg === profile.code_mount_path || arg.startsWith(`${profile.code_mount_path}/`),
    )) throw invalid('HF command must execute from the exact code mount.');
    if ([task.command_snapshot.command, ...task.command_snapshot.arguments].some((arg) => arg.includes('\0'))) {
      throw invalid('HF command contains an invalid POSIX argument.');
    }
    const source = {
      execution_bundle_revision_id: bundle.execution_bundle_revision_id, execution_bundle_revision_hash: bundle.content_hash,
      run_id: run.run_id, run_manifest_hash: run.run_manifest_hash, run_cell_id: cell.run_cell_id, cell_key: cell.cell_key,
      training_task_spec_id: task.training_task_spec_id, training_task_spec_hash: task.task_spec_hash,
    };
    const label = hfJobsAttemptLabelV1(input.provider_idempotency_key);
    const resultPath = `attempts/${label}/result.json`;
    const environment: Record<string, string> = {
      EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON: canonicalizeExperimentV2Json({
        result_envelope_schema: task.io_snapshot.result_envelope_schema, ...source,
        parser_profile_version: task.io_snapshot.parser_profile_version, parser_profile_hash: task.io_snapshot.parser_profile_hash,
      }),
      EXPERIMENT_FOUNDATION_CODE_DIR: profile.code_mount_path, EXPERIMENT_FOUNDATION_OUTPUT_DIR: profile.output_dir,
      EXPERIMENT_FOUNDATION_RESULT_PATH_IN_REPO: resultPath, EXPERIMENT_FOUNDATION_OUTPUT_REPO_ID: profile.output_repo_id,
    };
    // Inputs mount at their ordinal so the mount and EXPERIMENT_FOUNDATION_INPUT_<n>_DIR share one source.
    const pins = [
      { pin: content.code_artifact, mountPath: profile.code_mount_path },
      ...content.inputs.map((part) => ({ pin: part, mountPath: `${profile.input_mount_root}/${part.ordinal}` })),
    ];
    const volumes: HfJobsVolumeV1[] = pins.map(({ pin, mountPath }) => ({
      type: pin.repo.repo_type, source: pin.repo.repo_id, revision: pin.repo.revision, readOnly: true, mountPath,
      ...(pin.path_in_repo === '' ? {} : { path: pin.path_in_repo }),
    }));
    content.inputs.forEach((part) => { environment[`EXPERIMENT_FOUNDATION_INPUT_${part.ordinal}_DIR`] = `${profile.input_mount_root}/${part.ordinal}`; });
    const script = [
      'set -eu',
      `python3 -m pip install --quiet ${posixQuote(profile.hub_client_requirement)}`,
      `mkdir -p ${posixQuote(profile.output_dir)}`,
      `cd ${posixQuote(profile.code_mount_path)}`,
      [task.command_snapshot.command, ...task.command_snapshot.arguments].map(posixQuote).join(' '),
      'hf upload "$EXPERIMENT_FOUNDATION_OUTPUT_REPO_ID" "$EXPERIMENT_FOUNDATION_OUTPUT_DIR/result.json" "$EXPERIMENT_FOUNDATION_RESULT_PATH_IN_REPO" --repo-type dataset',
    ].join('\n');
    const request: HfJobsCreateJobPayloadV1 = {
      dockerImage: content.container_image.image_ref, command: ['sh', '-c', script], arguments: [], environment,
      secrets: { HF_TOKEN: HF_JOBS_TOKEN_PLACEHOLDER_V1 }, flavor: profile.flavor, timeoutSeconds: profile.timeout_seconds,
      attempts: 1, labels: { name: `ef-${label.slice(0, 24)}`, 'ef-attempt': label }, volumes,
    };
    if (!requestValid(request)) throw invalid('HF create request failed its exact schema.');
    const canonical = canonicalizeExperimentV2Json(request);
    const byteSize = Buffer.byteLength(canonical, 'utf8');
    if (byteSize > 65_536) throw invalid('HF create request exceeds the exact byte-size ceiling.');
    const manifest: HfJobsRedactedManifestV1 = {
      manifest_schema_version: 'v1', payload_schema: HF_JOBS_PAYLOAD_SCHEMA_V1, adapter_identity: HF_JOBS_ADAPTER_IDENTITY_V1,
      provider_profile_version: HF_JOBS_PROFILE_SCHEMA_V1, source_binding: source,
      request_summary: { command_hash: hashHfJobsPayloadV1('HfJobsCommand', request.command),
        environment_hash: hashHfJobsPayloadV1('HfJobsEnvironment', environment), volume_count: volumes.length, attempts: 1 },
      profile_hash: hashHfJobsPayloadV1('HfJobsRealProviderProfile', profile), namespace_hash: hfJobsNamespaceHashV1(profile.namespace),
      image_ref: request.dockerImage, flavor: profile.flavor, timeout_seconds: profile.timeout_seconds, label_value: label,
      volume_pins: volumes.map((volume, i) => ({ ...volume, pin_digest: pins[i]!.pin.pin_digest })),
      result_path: resultPath, output_repo_hash: hashHfJobsPayloadV1('HfJobsOutputRepo', profile.output_repo_id),
    };
    return {
      record: {
        materialization_key: hashHfJobsPayloadV1('HfJobsProviderPayloadMaterialization', manifest),
        run_id: run.run_id, run_manifest_hash: run.run_manifest_hash, run_cell_id: cell.run_cell_id, cell_key: cell.cell_key,
        training_task_spec_id: task.training_task_spec_id, training_task_spec_hash: task.task_spec_hash,
        payload_schema: HF_JOBS_PAYLOAD_SCHEMA_V1, adapter_identity: HF_JOBS_ADAPTER_IDENTITY_V1,
        execution_mode: 'real_provider', provenance: 'real_provider', provider_profile_version: HF_JOBS_PROFILE_SCHEMA_V1,
        redacted_manifest: manifest, payload_hash: hashHfJobsPayloadV1('HfJobsCreateJobPayload', request), payload_byte_size: byteSize,
      },
      create_job_request: request, canonical_payload_bytes: canonical, namespace: profile.namespace, deterministic_label_value: label,
    };
  }

  rematerializeAndVerify(input: HfJobsPayloadPrerequisiteV1, profile: HfJobsRealProviderProfileV1,
    persisted: ExperimentFoundationProviderPayloadV2Record): MaterializedHfJobsPayloadV1 {
    const materialized = this.materialize(input, profile);
    const { id: _id, created_at: _created, ...record } = persisted;
    if (!isDeepStrictEqual(materialized.record, record)) {
      throw new ExperimentFoundationHfJobsErrorV1('REAL_PROVIDER_PAYLOAD_CONFLICT', false,
        'Persisted HF ProviderPayload drifted from exact rematerialization.');
    }
    return materialized;
  }
}

export function hashHfJobsPayloadV1(recordKind: string, content: unknown): string {
  return serverHashExperimentV2SemanticContent({ record_kind: recordKind, schema_version: 'v1',
    hash_profile: EXPERIMENT_FOUNDATION_REAL_PROVIDER_PAYLOAD_HASH_PROFILE_V2, content });
}
export function hfJobsAttemptLabelV1(key: string): string {
  return hashHfJobsPayloadV1('HfJobsAttemptLabel', { provider_idempotency_key: key }).slice(7, 39);
}
export function hfJobsNamespaceHashV1(namespace: string): string {
  return hashHfJobsPayloadV1('HfJobsNamespace', { namespace });
}
function posixQuote(value: string): string {
  if (/^[A-Za-z0-9_@%+=:,./-]+$/u.test(value)) return value;
  return `'${value.replaceAll("'", `'"'"'`)}'`;
}
function invalid(message: string) {
  return new ExperimentFoundationHfJobsErrorV1('REAL_PROVIDER_PAYLOAD_INVALID', false, message);
}
