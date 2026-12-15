import { createHash } from 'node:crypto';
import { canonicalizeExperimentV2Json } from './experiment-v2-canonical-hash.js';
import {
  EXPERIMENT_FOUNDATION_V2_ASSET_TYPES,
  experimentFoundationV2ChecksumManifestSnapshotV1Schema,
  experimentFoundationV2DataPolicyDraftContentV1Schema,
  type ExperimentFoundationV2AssetType,
  type ExperimentFoundationV2ChecksumManifestSnapshotV1,
  type ExperimentFoundationV2DataPolicyDraftContentV1,
} from './experiment-foundation-v2-contracts.js';
import { topicSelectionFunctionalRefSchema, type TopicSelectionFunctionalRef } from './topic-selection-control-plane-contracts.js';

export interface PreparationDesign {
  title: string;
  objective: string;
  scientific_intent: string;
}
export type PreparationSource = { kind: 'human_authored'; design: PreparationDesign } | {
  kind: 'admitted_experiment_design'; runtime_artifact_id: string; artifact_hash: string; candidate_id: string;
};
interface PreparationIntentBase {
  branch_key: string;
  source: PreparationSource;
  assertion_refs: TopicSelectionFunctionalRef[];
  execution_intent: 'prepare_only' | 'run_when_ready';
}
export interface AgNewsExperimentPreparationIntent extends PreparationIntentBase {
  template_id: 'hf-ag-news-lora@v1';
  materials: {
    ag_news_commit: string; qwen_commit: string; code_repo_id: string; code_commit: string; image_ref: string;
    training_checksum_manifest: ExperimentFoundationV2ChecksumManifestSnapshotV1;
    evaluation_checksum_manifest: ExperimentFoundationV2ChecksumManifestSnapshotV1;
    data_policy: ExperimentFoundationV2DataPolicyDraftContentV1;
  };
  resources: { execution_flavor: 't4-small' | 'l4x1' | 'a10g-small'; timeout_seconds: number };
}
export interface DiagnosticExperimentPreparationIntent extends PreparationIntentBase {
  template_id: 'hf-jobs-roundtrip-diagnostic@v1';
  materials: Pick<AgNewsExperimentPreparationIntent['materials'], 'code_repo_id' | 'code_commit' | 'image_ref' | 'data_policy'>;
  resources: { execution_flavor: 'cpu-basic'; timeout_seconds: number };
}
interface Paper1ClefTarExperimentPreparationIntentBase extends PreparationIntentBase {
  materials: {
    code_relative_path: string;
    code_digest: string;
    corpus_relative_path: string;
    corpus_checksum_manifest: ExperimentFoundationV2ChecksumManifestSnapshotV1;
    vocab_relative_path: string;
    vocab_checksum_manifest: ExperimentFoundationV2ChecksumManifestSnapshotV1;
    python_version: string;
    data_policy: ExperimentFoundationV2DataPolicyDraftContentV1;
  };
  resources: { execution_flavor: 'local-cpu' | 'local-mps'; timeout_seconds: number };
}
export interface Paper1ClefTarExperimentPreparationIntent extends Paper1ClefTarExperimentPreparationIntentBase {
  template_id: 'paper1-clef-tar-order-preservation@v1';
}
export interface Paper1ClefTarV2ExperimentPreparationIntent extends Paper1ClefTarExperimentPreparationIntentBase {
  template_id: 'paper1-clef-tar-order-preservation@v2';
}
export interface Wing2PmcGate1abExperimentPreparationIntent extends Paper1ClefTarExperimentPreparationIntentBase {
  template_id: 'wing2-pmc-gate1ab@v1';
}
export interface Paper2MuSiQueCycle1AuditExperimentPreparationIntent extends Paper1ClefTarExperimentPreparationIntentBase {
  template_id: 'paper2-musique-cycle1-audit@v1';
}
export const PAPER2_REPLAY_TEMPLATE = 'paper2-musique-cycle1-audit@v2';
export interface Paper2ReplayIntent extends Omit<Paper1ClefTarExperimentPreparationIntentBase, 'source'> {
  template_id: typeof PAPER2_REPLAY_TEMPLATE;
  source: { kind: 'preparation_replay'; preparation_id: string; preview_hash: string };
  execution_intent: 'prepare_only';
  resources: { execution_flavor: 'local-cpu'; timeout_seconds: number };
}
export type ExperimentPreparationIntent =
  | AgNewsExperimentPreparationIntent
  | DiagnosticExperimentPreparationIntent
  | Paper1ClefTarExperimentPreparationIntent
  | Paper1ClefTarV2ExperimentPreparationIntent
  | Wing2PmcGate1abExperimentPreparationIntent
  | Paper2MuSiQueCycle1AuditExperimentPreparationIntent
  | Paper2ReplayIntent;
export interface ExperimentPreparationPreview {
  implementation_project_id: string;
  validation_cycle_id: string;
  intent: ExperimentPreparationIntent;
  design: PreparationDesign;
  source_hash: string;
  template_hash: string;
  preview_hash: string;
  limitations: string[];
  semantic_plan: { hash: string; graph: Record<string, unknown> };
}
export interface AcceptExperimentPreparationRequest {
  intent: ExperimentPreparationIntent;
  expected_preview_hash: string;
  business_idempotency_key: string;
  confirmation_record_id: string;
}
export interface ExperimentPreparationBinding {
  schema_version: 'preparation_binding@v1';
  preparation_id: string;
  confirmation_record_id: string;
  preview_hash: string;
  source_hash: string;
  resolved_materials_hash: string;
}
export interface ExperimentPreparationReceipt {
  preparation_id: string;
  implementation_project_id: string;
  validation_cycle_id: string;
  branch_key: string;
  business_idempotency_key: string;
  command_hash: string;
  confirmation_record_id: string;
  preview: ExperimentPreparationPreview;
  completed_branch_id: string | null;
  completed_revision_id: string | null;
  lease_owner: string | null;
  lease_version: number;
  lease_expires_at: string | null;
  last_error_code: string | null;
  accepted_at: string;
}

export interface ExperimentPreparationAssetConflictDetails {
  asset_type: ExperimentFoundationV2AssetType;
  family_key: string;
  requested_logical_id: string;
  existing_logical_id: string;
  existing_current_revision_id: string | null;
  existing_draft_state_version: number;
}

export interface ExperimentPreparationBlocker {
  code: string;
  retryable: boolean;
  details?: ExperimentPreparationAssetConflictDetails;
}

const text = { type: 'string', minLength: 1, maxLength: 4096 } as const;
const hash = { type: 'string', pattern: '^sha256:[a-f0-9]{64}$' } as const;
const commit = { type: 'string', pattern: '^[a-f0-9]{40}$' } as const;
const designSchema = { type: 'object', additionalProperties: false,
  required: ['title', 'objective', 'scientific_intent'],
  properties: { title: text, objective: text, scientific_intent: text } } as const;
const agNewsPreparationIntentSchema = {
  type: 'object', additionalProperties: false,
  required: ['template_id', 'branch_key', 'source', 'assertion_refs', 'execution_intent', 'materials', 'resources'],
  properties: {
    template_id: { const: 'hf-ag-news-lora@v1' },
    branch_key: { type: 'string', pattern: '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$' },
    source: { anyOf: [
      { type: 'object', additionalProperties: false, required: ['kind', 'design'],
        properties: { kind: { const: 'human_authored' }, design: designSchema } },
      { type: 'object', additionalProperties: false,
        required: ['kind', 'runtime_artifact_id', 'artifact_hash', 'candidate_id'],
        properties: { kind: { const: 'admitted_experiment_design' }, runtime_artifact_id: text,
          artifact_hash: { type: 'string', pattern: '^(sha256:)?[a-f0-9]{64}$' }, candidate_id: text } },
    ] },
    assertion_refs: { type: 'array', minItems: 1, maxItems: 32, items: topicSelectionFunctionalRefSchema },
    execution_intent: { enum: ['prepare_only', 'run_when_ready'] },
    materials: { type: 'object', additionalProperties: false,
      required: ['ag_news_commit', 'qwen_commit', 'code_repo_id', 'code_commit', 'image_ref',
        'training_checksum_manifest', 'evaluation_checksum_manifest', 'data_policy'],
      properties: { ag_news_commit: commit, qwen_commit: commit, code_commit: commit,
        code_repo_id: { type: 'string', pattern: '^[a-zA-Z0-9][a-zA-Z0-9_.-]*/[a-zA-Z0-9][a-zA-Z0-9_.-]*$' },
        image_ref: { type: 'string', pattern: '^\\S+@sha256:[a-f0-9]{64}$' },
        training_checksum_manifest: experimentFoundationV2ChecksumManifestSnapshotV1Schema,
        evaluation_checksum_manifest: experimentFoundationV2ChecksumManifestSnapshotV1Schema,
        data_policy: experimentFoundationV2DataPolicyDraftContentV1Schema } },
    resources: { type: 'object', additionalProperties: false, required: ['execution_flavor', 'timeout_seconds'],
      properties: { execution_flavor: { enum: ['t4-small', 'l4x1', 'a10g-small'] },
        timeout_seconds: { type: 'integer', minimum: 60, maximum: 14400 } } },
  },
} as const;
const relativePath = {
  type: 'string',
  minLength: 1,
  maxLength: 1024,
  pattern: '^(?!\\.{1,2}(?:/|$))[^/\\\\\\u0000-\\u001f]+(?:/(?!\\.{1,2}(?:/|$))[^/\\\\\\u0000-\\u001f]+)*$',
} as const;

const standardLocalTemplates = [
  'paper1-clef-tar-order-preservation@v1',
  'paper1-clef-tar-order-preservation@v2',
  'wing2-pmc-gate1ab@v1',
  'paper2-musique-cycle1-audit@v1',
] as const;
export const LOCAL_PREPARATION_TEMPLATES = [...standardLocalTemplates, PAPER2_REPLAY_TEMPLATE] as const;
export function isLocalPreparationTemplate(id: unknown): id is typeof LOCAL_PREPARATION_TEMPLATES[number] {
  return LOCAL_PREPARATION_TEMPLATES.some((value) => value === id);
}
export function isLocalPreparationIntent(intent: ExperimentPreparationIntent):
  intent is Extract<ExperimentPreparationIntent, { template_id: typeof LOCAL_PREPARATION_TEMPLATES[number] }> {
  return isLocalPreparationTemplate(intent.template_id);
}

const localPreparationIntentSchema = {
  ...agNewsPreparationIntentSchema,
  properties: { ...agNewsPreparationIntentSchema.properties,
    template_id: { enum: standardLocalTemplates },
    materials: {
      type: 'object',
      additionalProperties: false,
      required: [
        'code_relative_path',
        'code_digest',
        'corpus_relative_path',
        'corpus_checksum_manifest',
        'vocab_relative_path',
        'vocab_checksum_manifest',
        'python_version',
        'data_policy',
      ],
      properties: {
        code_relative_path: relativePath,
        code_digest: hash,
        corpus_relative_path: relativePath,
        corpus_checksum_manifest: experimentFoundationV2ChecksumManifestSnapshotV1Schema,
        vocab_relative_path: relativePath,
        vocab_checksum_manifest: experimentFoundationV2ChecksumManifestSnapshotV1Schema,
        python_version: { type: 'string', pattern: '^3\\.[0-9]+(?:\\.[0-9]+)?$' },
        data_policy: experimentFoundationV2DataPolicyDraftContentV1Schema,
      },
    },
    resources: {
      type: 'object',
      additionalProperties: false,
      required: ['execution_flavor', 'timeout_seconds'],
      properties: {
        execution_flavor: { enum: ['local-cpu', 'local-mps'] },
        timeout_seconds: { type: 'integer', minimum: 60, maximum: 14400 },
      },
    },
  },
} as const;
const paper2ReplayIntentSchema = {
  ...localPreparationIntentSchema,
  properties: {
    ...localPreparationIntentSchema.properties,
    template_id: { const: PAPER2_REPLAY_TEMPLATE },
    execution_intent: { const: 'prepare_only' },
    source: {
      type: 'object', additionalProperties: false,
      required: ['kind', 'preparation_id', 'preview_hash'],
      properties: { kind: { const: 'preparation_replay' }, preparation_id: text, preview_hash: hash },
    },
    resources: {
      ...localPreparationIntentSchema.properties.resources,
      properties: {
        ...localPreparationIntentSchema.properties.resources.properties,
        execution_flavor: { const: 'local-cpu' },
      },
    },
  },
} as const;

export const experimentPreparationIntentSchema = { anyOf: [agNewsPreparationIntentSchema, {
  ...agNewsPreparationIntentSchema,
  properties: { ...agNewsPreparationIntentSchema.properties,
    template_id: { const: 'hf-jobs-roundtrip-diagnostic@v1' },
    materials: { type: 'object', additionalProperties: false,
      required: ['code_repo_id', 'code_commit', 'image_ref', 'data_policy'],
      properties: { code_repo_id: agNewsPreparationIntentSchema.properties.materials.properties.code_repo_id,
        code_commit: commit, image_ref: agNewsPreparationIntentSchema.properties.materials.properties.image_ref,
        data_policy: experimentFoundationV2DataPolicyDraftContentV1Schema } },
    resources: { type: 'object', additionalProperties: false, required: ['execution_flavor', 'timeout_seconds'],
      properties: { execution_flavor: { const: 'cpu-basic' }, timeout_seconds: { type: 'integer', minimum: 60, maximum: 1200 } } },
  },
}, localPreparationIntentSchema, paper2ReplayIntentSchema] } as const;
export const experimentPreparationPreviewSchema = {
  type: 'object', additionalProperties: false,
  required: ['implementation_project_id', 'validation_cycle_id', 'intent', 'design', 'source_hash', 'template_hash', 'preview_hash', 'limitations', 'semantic_plan'],
  properties: { implementation_project_id: text, validation_cycle_id: text, intent: experimentPreparationIntentSchema,
    design: designSchema, source_hash: hash, template_hash: hash, preview_hash: hash,
    limitations: { type: 'array', items: text }, semantic_plan: { type: 'object', additionalProperties: false,
      required: ['hash', 'graph'], properties: { hash, graph: { type: 'object' } } } },
} as const;
export const acceptExperimentPreparationRequestSchema = {
  type: 'object', additionalProperties: false,
  required: ['intent', 'expected_preview_hash', 'business_idempotency_key', 'confirmation_record_id'],
  properties: { intent: experimentPreparationIntentSchema, expected_preview_hash: hash,
    business_idempotency_key: text, confirmation_record_id: text },
} as const;
export const experimentPreparationBindingSchema = {
  type: 'object', additionalProperties: false,
  required: ['schema_version', 'preparation_id', 'confirmation_record_id', 'preview_hash', 'source_hash', 'resolved_materials_hash'],
  properties: { schema_version: { const: 'preparation_binding@v1' }, preparation_id: text,
    confirmation_record_id: text, preview_hash: hash, source_hash: hash, resolved_materials_hash: hash },
} as const;

const nullableText = { anyOf: [text, { type: 'null' }] } as const;
export const experimentPreparationReceiptSchema = {
  type: 'object', additionalProperties: false,
  required: ['preparation_id', 'implementation_project_id', 'validation_cycle_id', 'branch_key', 'business_idempotency_key',
    'command_hash', 'confirmation_record_id', 'preview', 'completed_branch_id', 'completed_revision_id', 'lease_owner',
    'lease_version', 'lease_expires_at', 'last_error_code', 'accepted_at'],
  properties: { preparation_id: text, implementation_project_id: text, validation_cycle_id: text, branch_key: text,
    business_idempotency_key: text, command_hash: hash, confirmation_record_id: text, preview: experimentPreparationPreviewSchema,
    completed_branch_id: nullableText, completed_revision_id: nullableText, lease_owner: nullableText,
    lease_version: { type: 'integer', minimum: 0 }, lease_expires_at: nullableText, last_error_code: nullableText, accepted_at: text },
} as const;
export const experimentPreparationAssetConflictDetailsSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'asset_type',
    'family_key',
    'requested_logical_id',
    'existing_logical_id',
    'existing_current_revision_id',
    'existing_draft_state_version',
  ],
  properties: {
    asset_type: { type: 'string', enum: [...EXPERIMENT_FOUNDATION_V2_ASSET_TYPES] },
    family_key: text,
    requested_logical_id: text,
    existing_logical_id: text,
    existing_current_revision_id: nullableText,
    existing_draft_state_version: { type: 'integer', minimum: 1 },
  },
} as const;
export const experimentPreparationOutcomeSchema = {
  type: 'object', additionalProperties: false, required: ['preparation', 'blocker'], properties: {
    preparation: experimentPreparationReceiptSchema,
    blocker: { anyOf: [{ type: 'null' }, { type: 'object', additionalProperties: false, required: ['code', 'retryable'],
      properties: { code: text, retryable: { type: 'boolean' }, details: experimentPreparationAssetConflictDetailsSchema } }] },
  },
} as const;

export function hashExperimentPreparation(value: unknown): string {
  return `sha256:${createHash('sha256').update(canonicalizeExperimentV2Json({
    hash_profile: 'pi-experiment-preparation-json@v1', content: value,
  }), 'utf8').digest('hex')}`;
}
