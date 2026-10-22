import {
  experimentFoundationAliyunRealProviderRedactedManifestV1Schema,
  experimentFoundationRealProviderPayloadV2Schema,
  type ExperimentFoundationRealProviderPayloadV2,
  experimentFoundationExecutionBundleContentV3Schema,
  type ExperimentFoundationAliyunNormalizedProviderOutcomeV1,
  type ExperimentFoundationAliyunRealProviderRedactedManifestV1,
} from './experiment-foundation-real-provider-v2-contracts.js';
import { EXPERIMENT_V2_HASH_PATTERN } from './experiment-v2-contract-limits.js';

export const HF_JOBS_PROFILE_SCHEMA_V1 = 'HfJobsRealProviderProfile@v1' as const;
export const HF_JOBS_PAYLOAD_SCHEMA_V1 = 'HfJobsCreateJobPayload@v1' as const;
export const HF_JOBS_ADAPTER_IDENTITY_V1 = 'hf_jobs_http@v1' as const;
export const HF_JOBS_TOKEN_PLACEHOLDER_V1 = '__EF_HF_TOKEN_AT_SEND_TIME__' as const;
export const HF_JOBS_STAGES_V1 = ['SCHEDULING', 'RUNNING', 'COMPLETED', 'CANCELED', 'ERROR', 'DELETED'] as const;
export type HfJobsStageV1 = (typeof HF_JOBS_STAGES_V1)[number];

export interface HfJobsRealProviderProfileV1 {
  schema_version: typeof HF_JOBS_PROFILE_SCHEMA_V1;
  provider: 'hf_jobs';
  namespace: string;
  flavor: string;
  timeout_seconds: number;
  output_repo_id: string;
  code_mount_path: string;
  input_mount_root: string;
  output_dir: string;
  token_secret_name: 'HF_TOKEN';
  hub_client_requirement: string;
}

export interface HfJobsVolumeV1 {
  type: 'model' | 'dataset';
  source: string;
  mountPath: string;
  revision: string;
  readOnly: true;
  path?: string;
}

/** Transient create body. The transport replaces only the fixed secret placeholder. */
export interface HfJobsCreateJobPayloadV1 {
  dockerImage: string;
  command: ['sh', '-c', string];
  arguments: [];
  environment: Record<string, string>;
  secrets: { HF_TOKEN: typeof HF_JOBS_TOKEN_PLACEHOLDER_V1 };
  flavor: string;
  timeoutSeconds: number;
  attempts: 1;
  labels: { name: string; 'ef-attempt': string };
  volumes: HfJobsVolumeV1[];
}

export interface HfJobsRedactedManifestV1 {
  manifest_schema_version: 'v1';
  payload_schema: typeof HF_JOBS_PAYLOAD_SCHEMA_V1;
  adapter_identity: typeof HF_JOBS_ADAPTER_IDENTITY_V1;
  provider_profile_version: typeof HF_JOBS_PROFILE_SCHEMA_V1;
  source_binding: ExperimentFoundationAliyunRealProviderRedactedManifestV1['source_binding'];
  request_summary: { command_hash: string; environment_hash: string; volume_count: number; attempts: 1 };
  profile_hash: string;
  namespace_hash: string;
  image_ref: string;
  flavor: string;
  timeout_seconds: number;
  label_value: string;
  volume_pins: Array<HfJobsVolumeV1 & { pin_digest: string }>;
  result_path: string;
  output_repo_hash: string;
}

export interface HfJobsExternalJobRefV1 {
  ref_type: 'hf_jobs_job';
  job_id: string;
  namespace_hash: string;
}

export interface HfJobsNormalizedOutcomeV1 {
  outcome_schema_version: 'HfJobsNormalizedOutcome@v1';
  adapter_identity: typeof HF_JOBS_ADAPTER_IDENTITY_V1;
  operation: ExperimentFoundationAliyunNormalizedProviderOutcomeV1['operation'];
  provider_idempotency_key: string;
  payload_hash: string;
  normalized_state: ExperimentFoundationAliyunNormalizedProviderOutcomeV1['normalized_state'];
  result_manifest_hash: string | null;
  response_hash: string;
  provider_stage: HfJobsStageV1;
  external_job_ref: HfJobsExternalJobRefV1;
}

const text = { type: 'string', minLength: 1 } as const;
const hash = { type: 'string', pattern: EXPERIMENT_V2_HASH_PATTERN } as const;
const flavor = { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,63}$' } as const;
const namespace = { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$' } as const;
const repo = { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,95}/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$' } as const;
const mount = { type: 'string', maxLength: 256,
  pattern: '^/(?!\\.{1,2}(?:/|$))[A-Za-z0-9._-]+(?:/(?!\\.{1,2}(?:/|$))[A-Za-z0-9._-]+)*$' } as const;
const timeout = { type: 'integer', minimum: 60, maximum: 604_800 } as const;
const resultPath = { type: 'string', pattern: '^attempts/[a-f0-9]{32}/result\\.json$' } as const;
const image = experimentFoundationExecutionBundleContentV3Schema.properties.container_image.properties.image_ref;
const volumeProperties = {
  type: { type: 'string', enum: ['model', 'dataset'] }, source: repo, mountPath: mount,
  revision: { type: 'string', pattern: '^[a-f0-9]{40}$' }, readOnly: { type: 'boolean', const: true },
  path: experimentFoundationExecutionBundleContentV3Schema.properties.code_artifact.properties.path_in_repo,
} as const;
const volume = { type: 'object', additionalProperties: false,
  required: ['type', 'source', 'mountPath', 'revision', 'readOnly'], properties: volumeProperties } as const;

export const hfJobsRealProviderProfileV1Schema = {
  type: 'object', additionalProperties: false,
  required: ['schema_version', 'provider', 'namespace', 'flavor', 'timeout_seconds', 'output_repo_id',
    'code_mount_path', 'input_mount_root', 'output_dir', 'token_secret_name', 'hub_client_requirement'],
  properties: {
    schema_version: { const: HF_JOBS_PROFILE_SCHEMA_V1 }, provider: { const: 'hf_jobs' }, namespace,
    flavor, timeout_seconds: timeout, output_repo_id: repo, code_mount_path: mount,
    input_mount_root: mount, output_dir: mount, token_secret_name: { const: 'HF_TOKEN' },
    hub_client_requirement: { type: 'string', pattern: '^huggingface_hub==[0-9]+\\.[0-9]+\\.[0-9]+$' },
  },
} as const;

export const hfJobsCreateJobPayloadV1Schema = {
  type: 'object', additionalProperties: false,
  required: ['dockerImage', 'command', 'arguments', 'environment', 'secrets', 'flavor',
    'timeoutSeconds', 'attempts', 'labels', 'volumes'],
  properties: {
    dockerImage: image,
    command: { type: 'array', minItems: 3, maxItems: 3,
      items: [{ const: 'sh' }, { const: '-c' }, text], additionalItems: false },
    arguments: { type: 'array', maxItems: 0 },
    environment: {
      type: 'object', additionalProperties: false,
      required: ['EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON', 'EXPERIMENT_FOUNDATION_CODE_DIR',
        'EXPERIMENT_FOUNDATION_OUTPUT_DIR', 'EXPERIMENT_FOUNDATION_RESULT_PATH_IN_REPO', 'EXPERIMENT_FOUNDATION_OUTPUT_REPO_ID'],
      properties: {
        EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON: text, EXPERIMENT_FOUNDATION_CODE_DIR: mount,
        EXPERIMENT_FOUNDATION_OUTPUT_DIR: mount, EXPERIMENT_FOUNDATION_RESULT_PATH_IN_REPO: resultPath,
        EXPERIMENT_FOUNDATION_OUTPUT_REPO_ID: repo,
      },
      patternProperties: { '^EXPERIMENT_FOUNDATION_INPUT_([1-9]|[12][0-9]|3[0-2])_DIR$': mount },
    },
    secrets: { type: 'object', additionalProperties: false, required: ['HF_TOKEN'],
      properties: { HF_TOKEN: { const: HF_JOBS_TOKEN_PLACEHOLDER_V1 } } },
    flavor, timeoutSeconds: timeout, attempts: { const: 1 },
    labels: { type: 'object', additionalProperties: false, required: ['name', 'ef-attempt'], properties: {
      name: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,62}$' },
      'ef-attempt': { type: 'string', pattern: '^[a-f0-9]{32}$' },
    } },
    volumes: { type: 'array', minItems: 2, maxItems: 33, items: volume },
  },
} as const;

export const hfJobsRedactedManifestV1Schema = {
  type: 'object', additionalProperties: false,
  required: ['manifest_schema_version', 'payload_schema', 'adapter_identity', 'provider_profile_version',
    'source_binding', 'request_summary', 'profile_hash', 'namespace_hash', 'image_ref', 'flavor',
    'timeout_seconds', 'label_value', 'volume_pins', 'result_path', 'output_repo_hash'],
  properties: {
    manifest_schema_version: { const: 'v1' }, payload_schema: { const: HF_JOBS_PAYLOAD_SCHEMA_V1 },
    adapter_identity: { const: HF_JOBS_ADAPTER_IDENTITY_V1 }, provider_profile_version: { const: HF_JOBS_PROFILE_SCHEMA_V1 },
    source_binding: experimentFoundationAliyunRealProviderRedactedManifestV1Schema.properties.source_binding,
    request_summary: { type: 'object', additionalProperties: false,
      required: ['command_hash', 'environment_hash', 'volume_count', 'attempts'], properties: {
        command_hash: hash, environment_hash: hash, volume_count: { type: 'integer', minimum: 2, maximum: 33 }, attempts: { const: 1 },
      } },
    profile_hash: hash, namespace_hash: hash, image_ref: image, flavor, timeout_seconds: timeout,
    label_value: { type: 'string', pattern: '^[a-f0-9]{32}$' },
    volume_pins: { type: 'array', minItems: 2, maxItems: 33, items: {
      ...volume, required: [...volume.required, 'pin_digest'], properties: { ...volumeProperties, pin_digest: hash },
    } },
    result_path: resultPath, output_repo_hash: hash,
  },
} as const;

export const hfJobsExternalJobRefV1Schema = {
  type: 'object', additionalProperties: false, required: ['ref_type', 'job_id', 'namespace_hash'],
  properties: { ref_type: { const: 'hf_jobs_job' }, job_id: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,256}$' }, namespace_hash: hash },
} as const;

const stageStates = { SCHEDULING: 'submitted', RUNNING: 'running', COMPLETED: 'succeeded',
  CANCELED: 'cancelled', ERROR: 'failed', DELETED: 'failed' } as const;
export const hfJobsNormalizedOutcomeV1Schema = {
  type: 'object', additionalProperties: false,
  required: ['outcome_schema_version', 'adapter_identity', 'operation', 'provider_idempotency_key', 'payload_hash',
    'normalized_state', 'result_manifest_hash', 'response_hash', 'provider_stage', 'external_job_ref'],
  properties: {
    outcome_schema_version: { const: 'HfJobsNormalizedOutcome@v1' }, adapter_identity: { const: HF_JOBS_ADAPTER_IDENTITY_V1 },
    operation: { enum: ['submit', 'sync', 'reconcile', 'cancel', 'collect'] }, provider_idempotency_key: text,
    payload_hash: hash, normalized_state: { enum: ['submitted', 'running', 'succeeded', 'failed', 'cancelled', 'acceptance_ambiguous'] },
    result_manifest_hash: { anyOf: [hash, { type: 'null' }] }, response_hash: hash,
    provider_stage: { enum: HF_JOBS_STAGES_V1 }, external_job_ref: hfJobsExternalJobRefV1Schema,
  },
  allOf: Object.entries(stageStates).map(([stage, state]) => ({
    if: { properties: { provider_stage: { const: stage } } },
    then: { properties: { normalized_state: { const: state } } },
  })),
} as const;

export interface HfJobsProviderPayloadV1 extends Omit<ExperimentFoundationRealProviderPayloadV2,
  'payload_schema' | 'adapter_identity' | 'redacted_manifest'> {
  payload_schema: typeof HF_JOBS_PAYLOAD_SCHEMA_V1;
  adapter_identity: typeof HF_JOBS_ADAPTER_IDENTITY_V1;
  redacted_manifest: HfJobsRedactedManifestV1;
}
export const hfJobsProviderPayloadV1Schema = {
  ...experimentFoundationRealProviderPayloadV2Schema,
  properties: {
    ...experimentFoundationRealProviderPayloadV2Schema.properties,
    payload_schema: { const: HF_JOBS_PAYLOAD_SCHEMA_V1 }, adapter_identity: { const: HF_JOBS_ADAPTER_IDENTITY_V1 },
    provider_profile_version: { const: HF_JOBS_PROFILE_SCHEMA_V1 }, redacted_manifest: hfJobsRedactedManifestV1Schema,
  },
} as const;
