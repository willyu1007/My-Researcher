/**
 * PaperWritingKnowledgeBundle@v1 contracts (T-160 Phase 2).
 *
 * Browser-safe, zero-Node-dependency schemas for:
 * - `CompiledWritingKnowledgeBundle`: unified, hash-verified upstream knowledge projection
 *   shared identically by `my_researcher_upstream` compilation and `local_import` parity;
 * - `UpstreamKnowledgeRawSnapshot`: self-contained JSON intake format for CLI offline compilation;
 * - `KnowledgeQueryRequest` & `KnowledgeQueryResult`: deterministic read-only on-demand lookup
 *   used by writing agents, review panelists, and CLI `query-knowledge`.
 */

import {
  PAPER_WRITING_SOURCE_MODES,
  debateEvidenceRefSchema,
  type DebateEvidenceRef,
  type PaperWritingSourceMode,
} from './paper-writing-contracts.js';

export const PAPER_WRITING_KNOWLEDGE_BUNDLE_SCHEMA_VERSION =
  'PaperWritingKnowledgeBundle@v1' as const;
export const PAPER_WRITING_UPSTREAM_SNAPSHOT_SCHEMA_VERSION =
  'PaperWritingUpstreamSnapshot@v1' as const;

export const KNOWLEDGE_QUERY_SECTIONS = [
  'all',
  'literature',
  'fulltext_excerpts',
  'motives',
  'claims',
  'numeric_rows',
  'risks_conflicts',
  'negative_results',
  'audit_checkpoints',
] as const;
export type KnowledgeQuerySection = (typeof KNOWLEDGE_QUERY_SECTIONS)[number];

export interface UpstreamKnowledgeAnchors {
  workspace_id: string | null;
  title_card_id: string | null;
  literature_topic_id: string | null;
  paper_project_id: string | null;
  implementation_project_id: string | null;
  topic_package_id: string | null;
  dossier_id: string | null;
  dossier_hash: string | null;
  writing_entry_packet_id: string | null;
  scientific_delivery_content_hash: string | null;
}

export interface CompiledLiteratureEntry {
  literature_id: string;
  bibtex_key: string;
  entry_type: 'article' | 'inproceedings' | 'misc';
  title: string;
  authors: string[];
  year: number | null;
  venue: string | null;
  doi: string | null;
  arxiv_id: string | null;
  rights_class: string;
  citation_status: string;
  abstract_text: string | null;
  key_content_digest: string | null;
  fulltext_excerpt_count: number;
  source_sha256: string;
}

export interface CompiledFulltextExcerpt {
  excerpt_id: string;
  literature_id: string;
  bibtex_key: string;
  section_title: string | null;
  locator: string;
  text: string;
  checksum: string;
}

export interface CompiledMotivationEntry {
  motive_id: string;
  source_kind: 'topic_package' | 'core_motive_version' | 'local_section';
  short_name: string;
  motivation_claim: string;
  problem_pressure: string;
  current_solution_insufficiency: string;
  unmet_or_failure_mechanism: string;
  expected_contribution_path: string;
  maximum_allowed_claim: string | null;
  forbidden_overclaims: string[];
  non_goals: string[];
  source_ref: string;
}

export interface CompiledRiskOrConflictEntry {
  entry_id: string;
  source_kind: 'evidence_conflict_set' | 'accepted_risk' | 'decision_memory' | 'topic_key_risk';
  severity: string;
  title: string;
  detail: string;
  mitigation_or_rationale: string;
  status: string;
  source_ref: string;
}

export interface CompiledAdmittedClaim {
  claim_id: string;
  claim_type: string;
  claim_statement: string;
  claim_strength: string;
  claim_status: string;
  boundary_gate_status: string;
  population_scope: string;
  method_scope: string;
  dataset_scope: string;
  metric_scope: string;
  negative_scope_notes: string[];
  excluded_scope_notes: string[];
  forbidden_overclaims: string[];
  evidence_refs: DebateEvidenceRef[];
}

export interface CompiledSealedNumericRow {
  row_key: string;
  value: number;
  unit: string;
  display_value: string;
  display_unit: 'percent' | 'percentage_points' | 'raw';
  source_locator: string;
  observation_hashes: string[];
  delivery_content_hash: string;
}

export interface CompiledNegativeResultEntry {
  entry_id: string;
  kind: 'failed_run' | 'inconclusive_run' | 'negative_result' | 'experiment_limitation';
  summary: string;
  source_ref: string;
}

export interface CompiledAuditCheckpointSummary {
  audit_checkpoint_id: string;
  checkpoint_kind: string;
  machine_verdict: string;
  summary: string;
  record_content_hash: string;
  signed_off: boolean;
}

export interface CompiledWritingKnowledgeBundle {
  schema_version: typeof PAPER_WRITING_KNOWLEDGE_BUNDLE_SCHEMA_VERSION;
  project_id: string;
  source_mode: PaperWritingSourceMode;
  compiled_at: string;
  upstream_anchors: UpstreamKnowledgeAnchors;
  claim_ceiling: string | null;
  global_forbidden_overclaims: string[];
  literature_catalog: CompiledLiteratureEntry[];
  fulltext_excerpts: CompiledFulltextExcerpt[];
  compiled_bibtex: string;
  motivation_and_problem: CompiledMotivationEntry[];
  prior_risks_and_conflicts: CompiledRiskOrConflictEntry[];
  admitted_claims: CompiledAdmittedClaim[];
  rejected_claim_summaries: Array<{ claim_id: string; statement: string; reason: string }>;
  sealed_numeric_rows: CompiledSealedNumericRow[];
  negative_results_and_limitations: CompiledNegativeResultEntry[];
  audit_checkpoints: CompiledAuditCheckpointSummary[];
  bundle_hash: string;
}

export interface KnowledgeQueryRequest {
  section: KnowledgeQuerySection;
  query?: string;
  exact_id?: string;
  limit?: number;
}

export interface KnowledgeQueryHit {
  section: Exclude<KnowledgeQuerySection, 'all'>;
  id: string;
  title: string;
  snippet: string;
  provenance_ref: string;
  sha256: string | null;
  payload: Record<string, unknown>;
}

export interface KnowledgeQueryResult {
  project_id: string;
  bundle_hash: string;
  section: KnowledgeQuerySection;
  query: string | null;
  total_matches: number;
  hits: KnowledgeQueryHit[];
}

// ---------------------------------------------------------------------------
// Strict AJV JSON Schemas
// ---------------------------------------------------------------------------

const nonEmptyText = { type: 'string', minLength: 1 } as const;
const nullableText = { type: ['string', 'null'] } as const;
const sha256Hash = { type: 'string', pattern: '^sha256:[a-f0-9]{64}$' } as const;
const nullableSha256 = {
  anyOf: [{ type: 'string', pattern: '^sha256:[a-f0-9]{64}$' }, { type: 'null' }],
} as const;

export const upstreamKnowledgeAnchorsSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'workspace_id',
    'title_card_id',
    'literature_topic_id',
    'paper_project_id',
    'implementation_project_id',
    'topic_package_id',
    'dossier_id',
    'dossier_hash',
    'writing_entry_packet_id',
    'scientific_delivery_content_hash',
  ],
  properties: {
    workspace_id: nullableText,
    title_card_id: nullableText,
    literature_topic_id: nullableText,
    paper_project_id: nullableText,
    implementation_project_id: nullableText,
    topic_package_id: nullableText,
    dossier_id: nullableText,
    dossier_hash: nullableSha256,
    writing_entry_packet_id: nullableText,
    scientific_delivery_content_hash: nullableSha256,
  },
} as const;

export const compiledLiteratureEntrySchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'literature_id',
    'bibtex_key',
    'entry_type',
    'title',
    'authors',
    'year',
    'venue',
    'doi',
    'arxiv_id',
    'rights_class',
    'citation_status',
    'abstract_text',
    'key_content_digest',
    'fulltext_excerpt_count',
    'source_sha256',
  ],
  properties: {
    literature_id: nonEmptyText,
    bibtex_key: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$' },
    entry_type: { enum: ['article', 'inproceedings', 'misc'] },
    title: nonEmptyText,
    authors: { type: 'array', items: nonEmptyText },
    year: { type: ['integer', 'null'] },
    venue: nullableText,
    doi: nullableText,
    arxiv_id: nullableText,
    rights_class: nonEmptyText,
    citation_status: nonEmptyText,
    abstract_text: nullableText,
    key_content_digest: nullableText,
    fulltext_excerpt_count: { type: 'integer', minimum: 0 },
    source_sha256: sha256Hash,
  },
} as const;

export const compiledFulltextExcerptSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['excerpt_id', 'literature_id', 'bibtex_key', 'section_title', 'locator', 'text', 'checksum'],
  properties: {
    excerpt_id: nonEmptyText,
    literature_id: nonEmptyText,
    bibtex_key: nonEmptyText,
    section_title: nullableText,
    locator: nonEmptyText,
    text: nonEmptyText,
    checksum: nonEmptyText,
  },
} as const;

export const compiledMotivationEntrySchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'motive_id',
    'source_kind',
    'short_name',
    'motivation_claim',
    'problem_pressure',
    'current_solution_insufficiency',
    'unmet_or_failure_mechanism',
    'expected_contribution_path',
    'maximum_allowed_claim',
    'forbidden_overclaims',
    'non_goals',
    'source_ref',
  ],
  properties: {
    motive_id: nonEmptyText,
    source_kind: { enum: ['topic_package', 'core_motive_version', 'local_section'] },
    short_name: nonEmptyText,
    motivation_claim: nonEmptyText,
    problem_pressure: { type: 'string' },
    current_solution_insufficiency: { type: 'string' },
    unmet_or_failure_mechanism: { type: 'string' },
    expected_contribution_path: { type: 'string' },
    maximum_allowed_claim: nullableText,
    forbidden_overclaims: { type: 'array', items: nonEmptyText },
    non_goals: { type: 'array', items: nonEmptyText },
    source_ref: nonEmptyText,
  },
} as const;

export const compiledRiskOrConflictEntrySchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'entry_id',
    'source_kind',
    'severity',
    'title',
    'detail',
    'mitigation_or_rationale',
    'status',
    'source_ref',
  ],
  properties: {
    entry_id: nonEmptyText,
    source_kind: {
      enum: ['evidence_conflict_set', 'accepted_risk', 'decision_memory', 'topic_key_risk'],
    },
    severity: nonEmptyText,
    title: nonEmptyText,
    detail: nonEmptyText,
    mitigation_or_rationale: { type: 'string' },
    status: nonEmptyText,
    source_ref: nonEmptyText,
  },
} as const;

export const compiledAdmittedClaimSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'claim_id',
    'claim_type',
    'claim_statement',
    'claim_strength',
    'claim_status',
    'boundary_gate_status',
    'population_scope',
    'method_scope',
    'dataset_scope',
    'metric_scope',
    'negative_scope_notes',
    'excluded_scope_notes',
    'forbidden_overclaims',
    'evidence_refs',
  ],
  properties: {
    claim_id: nonEmptyText,
    claim_type: nonEmptyText,
    claim_statement: nonEmptyText,
    claim_strength: nonEmptyText,
    claim_status: nonEmptyText,
    boundary_gate_status: nonEmptyText,
    population_scope: { type: 'string' },
    method_scope: { type: 'string' },
    dataset_scope: { type: 'string' },
    metric_scope: { type: 'string' },
    negative_scope_notes: { type: 'array', items: { type: 'string' } },
    excluded_scope_notes: { type: 'array', items: { type: 'string' } },
    forbidden_overclaims: { type: 'array', items: { type: 'string' } },
    evidence_refs: { type: 'array', items: debateEvidenceRefSchema },
  },
} as const;

export const compiledSealedNumericRowSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'row_key',
    'value',
    'unit',
    'display_value',
    'display_unit',
    'source_locator',
    'observation_hashes',
    'delivery_content_hash',
  ],
  properties: {
    row_key: nonEmptyText,
    value: { type: 'number' },
    unit: nonEmptyText,
    display_value: nonEmptyText,
    display_unit: { enum: ['percent', 'percentage_points', 'raw'] },
    source_locator: nonEmptyText,
    observation_hashes: { type: 'array', items: nonEmptyText },
    delivery_content_hash: sha256Hash,
  },
} as const;

export const compiledNegativeResultEntrySchema = {
  type: 'object',
  additionalProperties: false,
  required: ['entry_id', 'kind', 'summary', 'source_ref'],
  properties: {
    entry_id: nonEmptyText,
    kind: { enum: ['failed_run', 'inconclusive_run', 'negative_result', 'experiment_limitation'] },
    summary: nonEmptyText,
    source_ref: nonEmptyText,
  },
} as const;

export const compiledAuditCheckpointSummarySchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'audit_checkpoint_id',
    'checkpoint_kind',
    'machine_verdict',
    'summary',
    'record_content_hash',
    'signed_off',
  ],
  properties: {
    audit_checkpoint_id: nonEmptyText,
    checkpoint_kind: nonEmptyText,
    machine_verdict: nonEmptyText,
    summary: nonEmptyText,
    record_content_hash: nonEmptyText,
    signed_off: { type: 'boolean' },
  },
} as const;

export const compiledWritingKnowledgeBundleSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'schema_version',
    'project_id',
    'source_mode',
    'compiled_at',
    'upstream_anchors',
    'claim_ceiling',
    'global_forbidden_overclaims',
    'literature_catalog',
    'fulltext_excerpts',
    'compiled_bibtex',
    'motivation_and_problem',
    'prior_risks_and_conflicts',
    'admitted_claims',
    'rejected_claim_summaries',
    'sealed_numeric_rows',
    'negative_results_and_limitations',
    'audit_checkpoints',
    'bundle_hash',
  ],
  properties: {
    schema_version: { const: PAPER_WRITING_KNOWLEDGE_BUNDLE_SCHEMA_VERSION },
    project_id: { type: 'string', pattern: '^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$' },
    source_mode: { enum: PAPER_WRITING_SOURCE_MODES },
    compiled_at: nonEmptyText,
    upstream_anchors: upstreamKnowledgeAnchorsSchema,
    claim_ceiling: nullableText,
    global_forbidden_overclaims: { type: 'array', items: nonEmptyText },
    literature_catalog: { type: 'array', items: compiledLiteratureEntrySchema },
    fulltext_excerpts: { type: 'array', items: compiledFulltextExcerptSchema },
    compiled_bibtex: { type: 'string' },
    motivation_and_problem: { type: 'array', items: compiledMotivationEntrySchema },
    prior_risks_and_conflicts: { type: 'array', items: compiledRiskOrConflictEntrySchema },
    admitted_claims: { type: 'array', items: compiledAdmittedClaimSchema },
    rejected_claim_summaries: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['claim_id', 'statement', 'reason'],
        properties: {
          claim_id: nonEmptyText,
          statement: nonEmptyText,
          reason: nonEmptyText,
        },
      },
    },
    sealed_numeric_rows: { type: 'array', items: compiledSealedNumericRowSchema },
    negative_results_and_limitations: { type: 'array', items: compiledNegativeResultEntrySchema },
    audit_checkpoints: { type: 'array', items: compiledAuditCheckpointSummarySchema },
    bundle_hash: sha256Hash,
  },
} as const;

export const knowledgeQueryRequestSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['section'],
  properties: {
    section: { enum: KNOWLEDGE_QUERY_SECTIONS },
    query: { type: 'string' },
    exact_id: { type: 'string' },
    limit: { type: 'integer', minimum: 1, maximum: 100 },
  },
} as const;

export const knowledgeQueryResultSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['project_id', 'bundle_hash', 'section', 'query', 'total_matches', 'hits'],
  properties: {
    project_id: nonEmptyText,
    bundle_hash: sha256Hash,
    section: { enum: KNOWLEDGE_QUERY_SECTIONS },
    query: nullableText,
    total_matches: { type: 'integer', minimum: 0 },
    hits: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['section', 'id', 'title', 'snippet', 'provenance_ref', 'sha256', 'payload'],
        properties: {
          section: { enum: KNOWLEDGE_QUERY_SECTIONS.filter((s) => s !== 'all') },
          id: nonEmptyText,
          title: nonEmptyText,
          snippet: { type: 'string' },
          provenance_ref: nonEmptyText,
          sha256: nullableSha256,
          payload: { type: 'object', additionalProperties: true },
        },
      },
    },
  },
} as const;
