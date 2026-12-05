import {
  TOPIC_SELECTION_ACTOR_TYPES,
  type TopicSelectionActorType,
} from './topic-selection-control-plane-contracts.js';

export const AUDIT_CHECKPOINT_KINDS = [
  'data_vocab',
  'theory_proof',
  'manuscript_cold_read',
] as const;
export type AuditCheckpointKind = (typeof AUDIT_CHECKPOINT_KINDS)[number];

export const AUDIT_CHECKPOINT_CHECK_STATUSES = [
  'passed',
  'failed',
  'not_applicable',
] as const;
export type AuditCheckpointCheckStatus = (typeof AUDIT_CHECKPOINT_CHECK_STATUSES)[number];

export const AUDIT_CHECKPOINT_MACHINE_VERDICTS = [
  'passed',
  'passed_with_warnings',
  'blocked',
] as const;
export type AuditCheckpointMachineVerdict = (typeof AUDIT_CHECKPOINT_MACHINE_VERDICTS)[number];

export const CP1_DATA_VOCAB_CANONICAL_CHECK_CODES = [
  'vocab_collision_scan',
  'label_leakage_hygiene',
  'dataset_digest_integrity',
  'split_protocol_alignment',
] as const;
export type Cp1DataVocabCanonicalCheckCode =
  (typeof CP1_DATA_VOCAB_CANONICAL_CHECK_CODES)[number];

export const CP2_THEORY_PROOF_CANONICAL_CHECK_CODES = [
  'counterexample_boundary_check',
  'proof_completeness_check',
  'citation_theorem_number_check',
  'notation_equation_consistency',
] as const;
export type Cp2TheoryProofCanonicalCheckCode =
  (typeof CP2_THEORY_PROOF_CANONICAL_CHECK_CODES)[number];

/**
 * Server-owned deterministic 1-to-1 mapping from canonical CP-4 check codes to
 * the six Writing leaves in `PAPER_WORKSPACE_LEAF_CATALOG`. Callers never supply
 * promoted leaf keys directly.
 */
export const CP4_MANUSCRIPT_COLD_READ_CHECK_TO_WRITING_LEAF = {
  outline_claim_mapping: 'w_local_outline_claims',
  citation_boundary_hygiene: 'w_local_citations_bounds',
  method_experiment_draft_check: 'w_local_method_exp_draft',
  limitations_discussion_check: 'w_local_limitations_rev',
  evidence_number_crosscheck: 'w_local_numbers_audit',
  overclaim_and_submission_hygiene: 'w_local_overclaim_check',
} as const;

export type Cp4ManuscriptColdReadCheckCode =
  keyof typeof CP4_MANUSCRIPT_COLD_READ_CHECK_TO_WRITING_LEAF;
export type WritingAuditLeafKey =
  (typeof CP4_MANUSCRIPT_COLD_READ_CHECK_TO_WRITING_LEAF)[Cp4ManuscriptColdReadCheckCode];

export const CP4_MANUSCRIPT_COLD_READ_CANONICAL_CHECK_CODES = Object.keys(
  CP4_MANUSCRIPT_COLD_READ_CHECK_TO_WRITING_LEAF,
) as Cp4ManuscriptColdReadCheckCode[];

export const AUDIT_CHECKPOINT_SUBJECT_ARTIFACT_ROLES = [
  'dataset_or_vocab_manifest',
  'corpus_manifest',
  'vocab_manifest',
  'training_manifest',
  'evaluation_manifest',
  'fixture_manifest',
  'proof_manuscript',
  'formal_proof_script',
  'theorem_ledger',
  'manuscript_source',
  'manuscript_pdf',
  'crosscheck_report',
  'referee_report',
  'audit_report',
  'supporting_artifact',
] as const;
export type AuditCheckpointSubjectArtifactRole =
  (typeof AUDIT_CHECKPOINT_SUBJECT_ARTIFACT_ROLES)[number];

export const AUDIT_CHECKPOINT_SHA256_PATTERN = '^sha256:[0-9a-f]{64}$';

export interface AuditCheckpointSubjectArtifact {
  artifact_role: AuditCheckpointSubjectArtifactRole;
  artifact_ref_or_path: string;
  sha256_digest: string;
  description?: string | null;
}

export interface AuditCheckpointCheckEntry {
  check_code: string;
  status: AuditCheckpointCheckStatus;
  blocking: boolean;
  summary: string;
  evidence_digests?: string[];
  finding_count?: number | null;
}

export interface AuditCheckpointRecord {
  audit_checkpoint_id: string;
  append_sequence?: number;
  implementation_project_id: string;
  checkpoint_kind: AuditCheckpointKind;
  validation_cycle_id: string | null;
  preparation_id: string | null;
  preparation_preview_hash: string | null;
  preparation_source_hash: string | null;
  resolved_materials_hash: string | null;
  writing_entry_packet_id: string | null;
  writing_delivery_hash: string | null;
  primary_subject_digest: string;
  business_idempotency_key: string;
  auditor_actor_type: TopicSelectionActorType;
  auditor_actor_id: string | null;
  auditor_profile: string | null;
  subject_artifacts: AuditCheckpointSubjectArtifact[];
  checks: AuditCheckpointCheckEntry[];
  machine_verdict: AuditCheckpointMachineVerdict;
  summary: string;
  record_content_hash: string;
  confirmation_record_id: string | null;
  signed_off_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateAuditCheckpointRecordRequest {
  audit_checkpoint_id?: string;
  checkpoint_kind: AuditCheckpointKind;
  business_idempotency_key: string;
  validation_cycle_id?: string | null;
  preparation_id?: string | null;
  preparation_preview_hash?: string | null;
  preparation_source_hash?: string | null;
  resolved_materials_hash?: string | null;
  writing_entry_packet_id?: string | null;
  writing_delivery_hash?: string | null;
  auditor_actor_type: TopicSelectionActorType;
  auditor_actor_id?: string | null;
  auditor_profile?: string | null;
  subject_artifacts: AuditCheckpointSubjectArtifact[];
  checks: AuditCheckpointCheckEntry[];
  summary: string;
}

export interface CreateAuditCheckpointRecordResponse {
  checkpoint: AuditCheckpointRecord;
  replayed: boolean;
}

export interface SignOffAuditCheckpointRequest {
  confirmation_record_id: string;
}

export interface SignOffAuditCheckpointResponse {
  checkpoint: AuditCheckpointRecord;
  replayed: boolean;
}

export interface ListAuditCheckpointRecordsQuery {
  checkpoint_kind?: AuditCheckpointKind;
  validation_cycle_id?: string;
  preparation_id?: string;
  writing_entry_packet_id?: string;
}

export interface ListAuditCheckpointRecordsResponse {
  items: AuditCheckpointRecord[];
}

const nonEmptyString = { type: 'string', minLength: 1, pattern: '\\S' } as const;
const nullableNonEmptyString = { anyOf: [nonEmptyString, { type: 'null' }] } as const;
const sha256String = { type: 'string', pattern: AUDIT_CHECKPOINT_SHA256_PATTERN } as const;
const nullableSha256String = { anyOf: [sha256String, { type: 'null' }] } as const;

export const auditCheckpointSubjectArtifactSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['artifact_role', 'artifact_ref_or_path', 'sha256_digest'],
  properties: {
    artifact_role: { enum: [...AUDIT_CHECKPOINT_SUBJECT_ARTIFACT_ROLES] },
    artifact_ref_or_path: nonEmptyString,
    sha256_digest: sha256String,
    description: nullableNonEmptyString,
  },
} as const;

export const auditCheckpointCheckEntrySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['check_code', 'status', 'blocking', 'summary'],
  properties: {
    check_code: nonEmptyString,
    status: { enum: [...AUDIT_CHECKPOINT_CHECK_STATUSES] },
    blocking: { type: 'boolean' },
    summary: nonEmptyString,
    evidence_digests: {
      type: 'array',
      items: sha256String,
    },
    finding_count: {
      anyOf: [
        { type: 'integer', minimum: 0, maximum: 2147483647 },
        { type: 'null' },
      ],
    },
  },
} as const;

export const createAuditCheckpointRecordRequestSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'checkpoint_kind',
    'business_idempotency_key',
    'auditor_actor_type',
    'subject_artifacts',
    'checks',
    'summary',
  ],
  properties: {
    audit_checkpoint_id: nonEmptyString,
    checkpoint_kind: { enum: [...AUDIT_CHECKPOINT_KINDS] },
    business_idempotency_key: nonEmptyString,
    validation_cycle_id: nullableNonEmptyString,
    preparation_id: nullableNonEmptyString,
    preparation_preview_hash: nullableSha256String,
    preparation_source_hash: nullableSha256String,
    resolved_materials_hash: nullableSha256String,
    writing_entry_packet_id: nullableNonEmptyString,
    writing_delivery_hash: nullableSha256String,
    auditor_actor_type: { enum: [...TOPIC_SELECTION_ACTOR_TYPES] },
    auditor_actor_id: nullableNonEmptyString,
    auditor_profile: nullableNonEmptyString,
    subject_artifacts: {
      type: 'array',
      minItems: 1,
      items: auditCheckpointSubjectArtifactSchema,
    },
    checks: {
      type: 'array',
      minItems: 1,
      items: auditCheckpointCheckEntrySchema,
    },
    summary: nonEmptyString,
  },
} as const;

export const signOffAuditCheckpointRequestSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['confirmation_record_id'],
  properties: {
    confirmation_record_id: nonEmptyString,
  },
} as const;

export const listAuditCheckpointRecordsQuerySchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    checkpoint_kind: { enum: [...AUDIT_CHECKPOINT_KINDS] },
    validation_cycle_id: nonEmptyString,
    preparation_id: nonEmptyString,
    writing_entry_packet_id: nonEmptyString,
  },
} as const;
