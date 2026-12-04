import {
  experimentFoundationAliyunRealProviderRedactedManifestV1Schema,
  experimentFoundationRealProviderPayloadV2Schema,
  type ExperimentFoundationAliyunNormalizedProviderOutcomeV1,
  type ExperimentFoundationAliyunRealProviderRedactedManifestV1,
  type ExperimentFoundationRealProviderPayloadV2,
} from './experiment-foundation-real-provider-v2-contracts.js';
import { EXPERIMENT_V2_HASH_PATTERN } from './experiment-v2-contract-limits.js';

export const LOCAL_PROCESS_PROFILE_SCHEMA_V1 = 'LocalProcessRealProviderProfile@v1' as const;
export const LOCAL_PROCESS_PAYLOAD_SCHEMA_V1 = 'LocalProcessRunPayload@v1' as const;
export const LOCAL_PROCESS_ADAPTER_IDENTITY_V1 = 'local_process_runner@v1' as const;
export const LOCAL_PROCESS_STAGES_V1 = ['PREPARING', 'RUNNING', 'COMPLETED', 'CANCELED', 'ERROR'] as const;
export type LocalProcessStageV1 = (typeof LOCAL_PROCESS_STAGES_V1)[number];

export interface LocalProcessRealProviderProfileV1 {
  schema_version: typeof LOCAL_PROCESS_PROFILE_SCHEMA_V1;
  provider: 'local_process';
  namespace: string;
  flavor: 'local-cpu' | 'local-mps';
  timeout_seconds: number;
  workspace_root: string;
  runs_root: string;
  python_executable: string;
}

export interface LocalProcessInputMountV1 {
  ordinal: number;
  relative_path: string;
  resolved_dir: string;
  content_digest: string;
  pin_digest: string;
}

/** Deterministic local execution payload. Re-verified against on-disk SHA-256 digests prior to spawn. */
export interface LocalProcessRunPayloadV1 {
  command: string[];
  cwd: string;
  environment: Record<string, string>;
  flavor: 'local-cpu' | 'local-mps';
  timeoutSeconds: number;
  attempts: 1;
  label: string;
  code_dir: string;
  code_digest: string;
  code_pin_digest: string;
  input_mounts: LocalProcessInputMountV1[];
  output_dir: string;
  result_path: string;
}

export interface LocalProcessRedactedManifestV1 {
  manifest_schema_version: 'v1';
  payload_schema: typeof LOCAL_PROCESS_PAYLOAD_SCHEMA_V1;
  adapter_identity: typeof LOCAL_PROCESS_ADAPTER_IDENTITY_V1;
  provider_profile_version: typeof LOCAL_PROCESS_PROFILE_SCHEMA_V1;
  source_binding: ExperimentFoundationAliyunRealProviderRedactedManifestV1['source_binding'];
  request_summary: { command_hash: string; environment_hash: string; input_count: number; attempts: 1 };
  profile_hash: string;
  namespace_hash: string;
  flavor: 'local-cpu' | 'local-mps';
  timeout_seconds: number;
  label_value: string;
  code_pin_digest: string;
  input_pin_digests: string[];
  result_path: string;
}

export interface LocalProcessExternalJobRefV1 {
  ref_type: 'local_process_job';
  job_id: string;
  namespace_hash: string;
}

export interface LocalProcessNormalizedOutcomeV1 {
  outcome_schema_version: 'LocalProcessNormalizedOutcome@v1';
  adapter_identity: typeof LOCAL_PROCESS_ADAPTER_IDENTITY_V1;
  operation: ExperimentFoundationAliyunNormalizedProviderOutcomeV1['operation'];
  provider_idempotency_key: string;
  payload_hash: string;
  normalized_state: ExperimentFoundationAliyunNormalizedProviderOutcomeV1['normalized_state'];
  result_manifest_hash: string | null;
  response_hash: string;
  provider_stage: LocalProcessStageV1;
  external_job_ref: LocalProcessExternalJobRefV1;
}

const text = { type: 'string', minLength: 1 } as const;
const hash = { type: 'string', pattern: EXPERIMENT_V2_HASH_PATTERN } as const;
const localFlavor = { type: 'string', enum: ['local-cpu', 'local-mps'] } as const;
const namespace = { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$' } as const;
const absPath = { type: 'string', minLength: 1, maxLength: 1024, pattern: '^/[^\\u0000\\n\\r]+$' } as const;
const relPath = {
  type: 'string',
  maxLength: 1024,
  pattern: '^(?:(?!\\.{1,2}(?:/|$))[^/\\\\\\u0000-\\u001f]+(?:/(?!\\.{1,2}(?:/|$))[^/\\\\\\u0000-\\u001f]+)*)$',
} as const;
const timeout = { type: 'integer', minimum: 60, maximum: 604_800 } as const;
const resultPath = { type: 'string', pattern: '^attempts/[a-f0-9]{32}/result\\.json$' } as const;

const inputMountSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['ordinal', 'relative_path', 'resolved_dir', 'content_digest', 'pin_digest'],
  properties: {
    ordinal: { type: 'integer', minimum: 1, maximum: 32 },
    relative_path: relPath,
    resolved_dir: absPath,
    content_digest: hash,
    pin_digest: hash,
  },
} as const;

export const localProcessRealProviderProfileV1Schema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'schema_version',
    'provider',
    'namespace',
    'flavor',
    'timeout_seconds',
    'workspace_root',
    'runs_root',
    'python_executable',
  ],
  properties: {
    schema_version: { const: LOCAL_PROCESS_PROFILE_SCHEMA_V1 },
    provider: { const: 'local_process' },
    namespace,
    flavor: localFlavor,
    timeout_seconds: timeout,
    workspace_root: absPath,
    runs_root: absPath,
    python_executable: text,
  },
} as const;

export const localProcessRunPayloadV1Schema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'command',
    'cwd',
    'environment',
    'flavor',
    'timeoutSeconds',
    'attempts',
    'label',
    'code_dir',
    'code_digest',
    'code_pin_digest',
    'input_mounts',
    'output_dir',
    'result_path',
  ],
  properties: {
    command: { type: 'array', minItems: 1, maxItems: 64, items: text },
    cwd: absPath,
    environment: {
      type: 'object',
      additionalProperties: false,
      required: [
        'EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON',
        'EXPERIMENT_FOUNDATION_CODE_DIR',
        'EXPERIMENT_FOUNDATION_OUTPUT_DIR',
        'EXPERIMENT_FOUNDATION_PYTHON',
      ],
      properties: {
        EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON: text,
        EXPERIMENT_FOUNDATION_CODE_DIR: absPath,
        EXPERIMENT_FOUNDATION_OUTPUT_DIR: absPath,
        EXPERIMENT_FOUNDATION_PYTHON: text,
      },
      patternProperties: {
        '^EXPERIMENT_FOUNDATION_INPUT_([1-9]|[12][0-9]|3[0-2])_DIR$': absPath,
      },
    },
    flavor: localFlavor,
    timeoutSeconds: timeout,
    attempts: { const: 1 },
    label: { type: 'string', pattern: '^[a-f0-9]{32}$' },
    code_dir: absPath,
    code_digest: hash,
    code_pin_digest: hash,
    input_mounts: { type: 'array', minItems: 1, maxItems: 32, items: inputMountSchema },
    output_dir: absPath,
    result_path: resultPath,
  },
} as const;

export const localProcessRedactedManifestV1Schema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'manifest_schema_version',
    'payload_schema',
    'adapter_identity',
    'provider_profile_version',
    'source_binding',
    'request_summary',
    'profile_hash',
    'namespace_hash',
    'flavor',
    'timeout_seconds',
    'label_value',
    'code_pin_digest',
    'input_pin_digests',
    'result_path',
  ],
  properties: {
    manifest_schema_version: { const: 'v1' },
    payload_schema: { const: LOCAL_PROCESS_PAYLOAD_SCHEMA_V1 },
    adapter_identity: { const: LOCAL_PROCESS_ADAPTER_IDENTITY_V1 },
    provider_profile_version: { const: LOCAL_PROCESS_PROFILE_SCHEMA_V1 },
    source_binding: experimentFoundationAliyunRealProviderRedactedManifestV1Schema.properties.source_binding,
    request_summary: {
      type: 'object',
      additionalProperties: false,
      required: ['command_hash', 'environment_hash', 'input_count', 'attempts'],
      properties: {
        command_hash: hash,
        environment_hash: hash,
        input_count: { type: 'integer', minimum: 1, maximum: 32 },
        attempts: { const: 1 },
      },
    },
    profile_hash: hash,
    namespace_hash: hash,
    flavor: localFlavor,
    timeout_seconds: timeout,
    label_value: { type: 'string', pattern: '^[a-f0-9]{32}$' },
    code_pin_digest: hash,
    input_pin_digests: { type: 'array', minItems: 1, maxItems: 32, items: hash },
    result_path: resultPath,
  },
} as const;

export const localProcessExternalJobRefV1Schema = {
  type: 'object',
  additionalProperties: false,
  required: ['ref_type', 'job_id', 'namespace_hash'],
  properties: {
    ref_type: { const: 'local_process_job' },
    job_id: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,256}$' },
    namespace_hash: hash,
  },
} as const;

const stageStates = {
  PREPARING: 'submitted',
  RUNNING: 'running',
  COMPLETED: 'succeeded',
  CANCELED: 'cancelled',
  ERROR: 'failed',
} as const;

export const localProcessNormalizedOutcomeV1Schema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'outcome_schema_version',
    'adapter_identity',
    'operation',
    'provider_idempotency_key',
    'payload_hash',
    'normalized_state',
    'result_manifest_hash',
    'response_hash',
    'provider_stage',
    'external_job_ref',
  ],
  properties: {
    outcome_schema_version: { const: 'LocalProcessNormalizedOutcome@v1' },
    adapter_identity: { const: LOCAL_PROCESS_ADAPTER_IDENTITY_V1 },
    operation: { enum: ['submit', 'sync', 'reconcile', 'cancel', 'collect'] },
    provider_idempotency_key: text,
    payload_hash: hash,
    normalized_state: { enum: ['submitted', 'running', 'succeeded', 'failed', 'cancelled', 'acceptance_ambiguous'] },
    result_manifest_hash: { anyOf: [hash, { type: 'null' }] },
    response_hash: hash,
    provider_stage: { enum: LOCAL_PROCESS_STAGES_V1 },
    external_job_ref: localProcessExternalJobRefV1Schema,
  },
  allOf: Object.entries(stageStates).map(([stage, state]) => ({
    if: { properties: { provider_stage: { const: stage } } },
    then: { properties: { normalized_state: { const: state } } },
  })),
} as const;

export interface LocalProcessProviderPayloadV1 extends Omit<
  ExperimentFoundationRealProviderPayloadV2,
  'payload_schema' | 'adapter_identity' | 'redacted_manifest'
> {
  payload_schema: typeof LOCAL_PROCESS_PAYLOAD_SCHEMA_V1;
  adapter_identity: typeof LOCAL_PROCESS_ADAPTER_IDENTITY_V1;
  redacted_manifest: LocalProcessRedactedManifestV1;
}

export const localProcessProviderPayloadV1Schema = {
  ...experimentFoundationRealProviderPayloadV2Schema,
  properties: {
    ...experimentFoundationRealProviderPayloadV2Schema.properties,
    payload_schema: { const: LOCAL_PROCESS_PAYLOAD_SCHEMA_V1 },
    adapter_identity: { const: LOCAL_PROCESS_ADAPTER_IDENTITY_V1 },
    provider_profile_version: { const: LOCAL_PROCESS_PROFILE_SCHEMA_V1 },
    redacted_manifest: localProcessRedactedManifestV1Schema,
  },
} as const;
