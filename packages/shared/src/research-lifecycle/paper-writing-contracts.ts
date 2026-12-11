/**
 * PaperWriting@v1 contracts (T-160 Phase 1).
 *
 * Browser-safe, zero-Node-dependency domain contracts and strict AJV / CLI
 * JSON Schemas for CS top-conference English LaTeX paper writing management
 * and cross-model heterogeneous multi-round review panels.
 */

export const PAPER_WRITING_SCHEMA_VERSION = 'PaperWriting@v1' as const;
export const PAPER_WRITING_PROJECT_CONTEXT_SCHEMA_VERSION =
  'PaperWritingProjectContext@v1' as const;
export const PAPER_WRITING_REVIEW_PACKET_SCHEMA_VERSION =
  'PaperWritingMultiRoundReviewPacket@v1' as const;
export const PAPER_WRITING_ESCALATION_PACKET_SCHEMA_VERSION =
  'PaperWritingHumanEscalationPacket@v1' as const;

export const PAPER_WRITING_VENUE_IDS = [
  'sigir',
  'acl',
  'vldb',
  'www',
  'neurips',
  'custom',
] as const;
export type PaperWritingVenueId = (typeof PAPER_WRITING_VENUE_IDS)[number];

export const PAPER_WRITING_SOURCE_MODES = [
  'my_researcher_upstream',
  'local_import',
] as const;
export type PaperWritingSourceMode = (typeof PAPER_WRITING_SOURCE_MODES)[number];

export const DEBATE_FINDING_SEVERITIES = ['P0', 'P1', 'P2', 'P3'] as const;
export type DebateFindingSeverity = (typeof DEBATE_FINDING_SEVERITIES)[number];

export const DEBATE_FINDING_CATEGORIES = [
  'theory_math',
  'experiment_data',
  'code_table_consistency',
  'protocol_scope',
  'reproducibility',
  'presentation_layout',
  'double_blind_hygiene',
  'citation_novelty',
] as const;
export type DebateFindingCategory = (typeof DEBATE_FINDING_CATEGORIES)[number];

export const DEBATE_DISPOSITION_STATUSES = [
  'accepted_fix',
  'scoped_clarify',
  'rejected_with_evidence',
  'deferred_human_scope',
] as const;
export type DebateDispositionStatus = (typeof DEBATE_DISPOSITION_STATUSES)[number];

export const PAPER_WRITING_REVIEWER_ROLES = [
  'theory_math_referee',
  'code_table_auditor',
  'venue_area_chair',
  'layout_blind_inspector',
] as const;
export type PaperWritingReviewerRole = (typeof PAPER_WRITING_REVIEWER_ROLES)[number];

export const PAPER_WRITING_AUTHOR_ROLES = [
  'manuscript_writer',
  'author_triage',
  'latex_typesetter',
  'repro_packager',
] as const;
export type PaperWritingAuthorRole = (typeof PAPER_WRITING_AUTHOR_ROLES)[number];

export type PaperWritingRoleSlot = PaperWritingReviewerRole | PaperWritingAuthorRole;

export const PAPER_WRITING_RUNNER_FAMILIES = [
  'codex',
  'claude',
  'gemini',
  'mocked',
] as const;
export type PaperWritingRunnerFamily = (typeof PAPER_WRITING_RUNNER_FAMILIES)[number];

export const PAPER_WRITING_SANDBOX_MODES = ['read-only', 'workspace-write'] as const;
export type PaperWritingSandboxMode = (typeof PAPER_WRITING_SANDBOX_MODES)[number];

export const PAPER_WRITING_REASONING_EFFORTS = [
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
] as const;
export type PaperWritingReasoningEffort = (typeof PAPER_WRITING_REASONING_EFFORTS)[number];

export const PAPER_WRITING_REVIEW_VERDICTS = [
  'strong_accept',
  'weak_accept',
  'borderline',
  'weak_reject',
  'reject',
] as const;
export type PaperWritingReviewVerdict = (typeof PAPER_WRITING_REVIEW_VERDICTS)[number];

export const DEBATE_EVIDENCE_REF_KINDS = [
  'manuscript_line',
  'code_line',
  'data_artifact',
  'theorem_step',
  'gate_report',
  'upstream_record',
  'command_output',
] as const;
export type DebateEvidenceRefKind = (typeof DEBATE_EVIDENCE_REF_KINDS)[number];

export const MULTI_ROUND_CONVERGENCE_DECISIONS = [
  'converged',
  'continue_delta_round',
  'escalate_to_human',
] as const;
export type MultiRoundConvergenceDecision = (typeof MULTI_ROUND_CONVERGENCE_DECISIONS)[number];

export const HUMAN_ESCALATION_REASONS = [
  'round_cap_with_open_p0_p1',
  'human_scope_decision_required',
  'deterministic_gate_blocked',
  'runner_panel_unavailable',
  'invalid_disposition_coverage',
] as const;
export type HumanEscalationReason = (typeof HUMAN_ESCALATION_REASONS)[number];

export const PAPER_WRITING_RUNNER_ERROR_CODES = [
  'CLI_BINARY_NOT_FOUND',
  'CLI_TIMEOUT',
  'CLI_EXIT_FAILURE',
  'CLI_INVALID_JSON_OUTPUT',
  'CLI_SCHEMA_VALIDATION_FAILED',
  'CLI_AUTH_OR_QUOTA_ERROR',
  'CLI_SANDBOX_VIOLATION',
] as const;
export type PaperWritingRunnerErrorCode = (typeof PAPER_WRITING_RUNNER_ERROR_CODES)[number];

export interface VenueProfile {
  venue_id: PaperWritingVenueId;
  display_name: string;
  body_page_limit: number;
  references_unlimited: boolean;
  double_blind: boolean;
  latex_class: string;
  overfull_pt_limit: number;
  default_max_rounds: number;
  references_heading_pattern: string;
}

export const PAPER_WRITING_VENUE_PRESETS: Readonly<Record<PaperWritingVenueId, VenueProfile>> =
  Object.freeze({
    sigir: Object.freeze({
      venue_id: 'sigir',
      display_name: 'ACM SIGIR Full Research Paper',
      body_page_limit: 9,
      references_unlimited: true,
      double_blind: true,
      latex_class: 'acmart',
      overfull_pt_limit: 0,
      default_max_rounds: 4,
      references_heading_pattern: '^\\s*REFERENCES\\s*$',
    }),
    acl: Object.freeze({
      venue_id: 'acl',
      display_name: 'ACL / EMNLP Long Paper',
      body_page_limit: 8,
      references_unlimited: true,
      double_blind: true,
      latex_class: 'acl',
      overfull_pt_limit: 0,
      default_max_rounds: 4,
      references_heading_pattern: '^\\s*References\\s*$',
    }),
    vldb: Object.freeze({
      venue_id: 'vldb',
      display_name: 'PVLDB Research Track',
      body_page_limit: 12,
      references_unlimited: true,
      double_blind: true,
      latex_class: 'vldb',
      overfull_pt_limit: 0,
      default_max_rounds: 4,
      references_heading_pattern: '^\\s*REFERENCES\\s*$',
    }),
    www: Object.freeze({
      venue_id: 'www',
      display_name: 'ACM Web Conference (WWW) Research Track',
      body_page_limit: 9,
      references_unlimited: true,
      double_blind: true,
      latex_class: 'acmart',
      overfull_pt_limit: 0,
      default_max_rounds: 4,
      references_heading_pattern: '^\\s*REFERENCES\\s*$',
    }),
    neurips: Object.freeze({
      venue_id: 'neurips',
      display_name: 'NeurIPS Main Conference Paper',
      body_page_limit: 9,
      references_unlimited: true,
      double_blind: true,
      latex_class: 'neurips',
      overfull_pt_limit: 0,
      default_max_rounds: 4,
      references_heading_pattern: '^\\s*References\\s*$',
    }),
    custom: Object.freeze({
      venue_id: 'custom',
      display_name: 'Custom CS English LaTeX Conference',
      body_page_limit: 10,
      references_unlimited: true,
      double_blind: true,
      latex_class: 'article',
      overfull_pt_limit: 1,
      default_max_rounds: 4,
      references_heading_pattern: '^\\s*(REFERENCES|References)\\s*$',
    }),
  });

export interface DebateEvidenceRef {
  ref_kind: DebateEvidenceRefKind;
  locator: string;
  summary: string;
  sha256: string | null;
}

export interface ClaimNumericAssertion {
  label: string;
  manuscript_value: string;
  source_value: string;
  source_locator: string;
  verified: boolean;
}

export interface ClaimEvidenceEntry {
  claim_id: string;
  manuscript_locator: string;
  claim_text: string;
  evidence_refs: DebateEvidenceRef[];
  numeric_assertions: ClaimNumericAssertion[];
}

export interface WritingProjectContext {
  schema_version: typeof PAPER_WRITING_PROJECT_CONTEXT_SCHEMA_VERSION;
  project_id: string;
  title: string;
  source_mode: PaperWritingSourceMode;
  venue_profile: VenueProfile;
  workspace_root: string;
  manuscript_entry_tex: string;
  proof_note_tex: string | null;
  supplement_root: string | null;
  claim_evidence_ledger: ClaimEvidenceEntry[];
  forbidden_identity_terms: string[];
  repro_command: string | null;
  repro_timeout_ms: number;
  max_rounds: number;
  created_at: string;
}

export interface ReviewFinding {
  finding_id: string;
  reviewer_role: PaperWritingReviewerRole;
  runner_family: PaperWritingRunnerFamily;
  severity: DebateFindingSeverity;
  category: DebateFindingCategory;
  title: string;
  locator: string;
  claim_or_issue: string;
  reviewer_challenge: string;
  falsifiable_evidence: DebateEvidenceRef[];
  suggested_fix: string;
  requires_human_scope_decision: boolean;
}

export interface FindingDisposition {
  finding_id: string;
  verified_severity: DebateFindingSeverity;
  disposition: DebateDispositionStatus;
  factual_verification: string;
  evidence_refs: DebateEvidenceRef[];
  edit_summary: string | null;
  off_limits_after_close: boolean;
}

export interface PanelistReviewOutput {
  reviewer_role: PaperWritingReviewerRole;
  runner_family: PaperWritingRunnerFamily;
  model_id: string;
  overall_verdict: PaperWritingReviewVerdict;
  summary: string;
  findings: ReviewFinding[];
  checked_off_limits_ids: string[];
}

export interface AuthorTriageOutput {
  round_index: number;
  dispositions: FindingDisposition[];
  delta_summary: string;
  requires_manuscript_edit: boolean;
}

export interface WriterRevisionOutput {
  round_index: number;
  applied_finding_ids: string[];
  modified_files: string[];
  revision_summary: string;
  notes_for_next_delta_review: string[];
}

export interface HeterogeneousRunnerUsage {
  input_tokens: number | null;
  output_tokens: number | null;
  cached_input_tokens: number | null;
  duration_ms: number;
}

export interface HeterogeneousRunnerSuccessOutcome {
  status: 'succeeded';
  runner_family: PaperWritingRunnerFamily;
  runner_version: string;
  model_id: string;
  role_slot: PaperWritingRoleSlot;
  sandbox_mode: PaperWritingSandboxMode;
  reasoning_effort: PaperWritingReasoningEffort;
  structured_output: unknown;
  raw_message: string;
  usage: HeterogeneousRunnerUsage;
  trace_artifact_ref: string;
  stderr_tail: string;
}

export interface HeterogeneousRunnerFailureOutcome {
  status: 'failed';
  runner_family: PaperWritingRunnerFamily;
  runner_version: string;
  model_id: string;
  role_slot: PaperWritingRoleSlot;
  sandbox_mode: PaperWritingSandboxMode;
  reasoning_effort: PaperWritingReasoningEffort;
  error_code: PaperWritingRunnerErrorCode;
  error_message: string;
  usage: HeterogeneousRunnerUsage;
  trace_artifact_ref: string;
  stderr_tail: string;
}

export type HeterogeneousRunnerOutcome =
  | HeterogeneousRunnerSuccessOutcome
  | HeterogeneousRunnerFailureOutcome;

export interface OverfullHboxWarning {
  file_hint: string | null;
  line: number | null;
  badness_pt: number;
  raw_line: string;
}

export interface BlindLeakHit {
  file_path: string;
  line: number | null;
  matched_term: string;
  snippet: string;
}

export interface DeterministicSubmissionGateReport {
  checked_at: string;
  manuscript_tex_path: string;
  compiled_pdf_path: string | null;
  compile_ok: boolean;
  compile_errors: string[];
  overfull_hbox_count: number;
  overfull_hbox_warnings: OverfullHboxWarning[];
  total_page_count: number | null;
  body_page_count: number | null;
  references_start_page: number | null;
  page_budget_ok: boolean;
  page_budget_detail: string;
  rendered_page_pngs: string[];
  blind_leak_hits: BlindLeakHit[];
  blind_hygiene_ok: boolean;
  repro_check_status: 'passed' | 'failed' | 'skipped';
  repro_check_detail: string;
  all_gates_passed: boolean;
}

export interface DebateRoundConvergenceEvaluation {
  round_index: number;
  max_rounds: number;
  finding_batch_valid: boolean;
  disposition_coverage_valid: boolean;
  validation_errors: string[];
  reopened_off_limits_ids: string[];
  ungrounded_p0_p1_ids: string[];
  verified_p0_p1_fix_ids: string[];
  verified_p2_p3_fix_ids: string[];
  rejected_finding_ids: string[];
  human_scope_finding_ids: string[];
  open_p0_p1_count: number;
  next_off_limits_finding_ids: string[];
  fixed_pending_delta_verification_ids: string[];
  decision: MultiRoundConvergenceDecision;
  escalation_reason: HumanEscalationReason | null;
  loop_transcript_hash: string;
}

export interface MultiRoundReviewRoundRecord {
  schema_version: typeof PAPER_WRITING_REVIEW_PACKET_SCHEMA_VERSION;
  project_id: string;
  round_index: number;
  started_at: string;
  completed_at: string;
  delta_base_hash: string;
  prior_off_limits_ids: string[];
  pre_review_gate_report: DeterministicSubmissionGateReport;
  panelist_outcomes: HeterogeneousRunnerOutcome[];
  panelist_outputs: PanelistReviewOutput[];
  author_triage_outcome: HeterogeneousRunnerOutcome | null;
  dispositions: FindingDisposition[];
  writer_revision_outcome: HeterogeneousRunnerOutcome | null;
  post_edit_gate_report: DeterministicSubmissionGateReport | null;
  evaluation: DebateRoundConvergenceEvaluation;
}

export interface HumanEscalationPacket {
  schema_version: typeof PAPER_WRITING_ESCALATION_PACKET_SCHEMA_VERSION;
  project_id: string;
  escalated_at: string;
  escalated_at_round: number;
  max_rounds: number;
  reason: HumanEscalationReason;
  summary: string;
  open_p0_p1_findings: ReviewFinding[];
  human_scope_findings: ReviewFinding[];
  gate_failures: string[];
  runner_failures: Array<{
    role_slot: PaperWritingRoleSlot;
    runner_family: PaperWritingRunnerFamily;
    error_code: PaperWritingRunnerErrorCode;
    error_message: string;
  }>;
  recommended_options: string[];
}

// ---------------------------------------------------------------------------
// Strict JSON Schemas (AJV + Codex/Claude structured output compatible)
// ---------------------------------------------------------------------------

const nonEmptyText = { type: 'string', minLength: 1 } as const;
const nullableText = { type: ['string', 'null'] } as const;
const nullableSha256 = {
  anyOf: [
    { type: 'string', pattern: '^sha256:[a-f0-9]{64}$' },
    { type: 'null' },
  ],
} as const;
const sha256Hash = { type: 'string', pattern: '^sha256:[a-f0-9]{64}$' } as const;

export const debateEvidenceRefSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['ref_kind', 'locator', 'summary', 'sha256'],
  properties: {
    ref_kind: { enum: DEBATE_EVIDENCE_REF_KINDS },
    locator: nonEmptyText,
    summary: nonEmptyText,
    sha256: nullableSha256,
  },
} as const;

export const venueProfileSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'venue_id',
    'display_name',
    'body_page_limit',
    'references_unlimited',
    'double_blind',
    'latex_class',
    'overfull_pt_limit',
    'default_max_rounds',
    'references_heading_pattern',
  ],
  properties: {
    venue_id: { enum: PAPER_WRITING_VENUE_IDS },
    display_name: nonEmptyText,
    body_page_limit: { type: 'integer', minimum: 1, maximum: 50 },
    references_unlimited: { type: 'boolean' },
    double_blind: { type: 'boolean' },
    latex_class: nonEmptyText,
    overfull_pt_limit: { type: 'number', minimum: 0 },
    default_max_rounds: { type: 'integer', minimum: 1, maximum: 6 },
    references_heading_pattern: nonEmptyText,
  },
} as const;

export const claimNumericAssertionSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['label', 'manuscript_value', 'source_value', 'source_locator', 'verified'],
  properties: {
    label: nonEmptyText,
    manuscript_value: nonEmptyText,
    source_value: nonEmptyText,
    source_locator: nonEmptyText,
    verified: { type: 'boolean' },
  },
} as const;

export const claimEvidenceEntrySchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'claim_id',
    'manuscript_locator',
    'claim_text',
    'evidence_refs',
    'numeric_assertions',
  ],
  properties: {
    claim_id: nonEmptyText,
    manuscript_locator: nonEmptyText,
    claim_text: nonEmptyText,
    evidence_refs: { type: 'array', items: debateEvidenceRefSchema },
    numeric_assertions: { type: 'array', items: claimNumericAssertionSchema },
  },
} as const;

export const writingProjectContextSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'schema_version',
    'project_id',
    'title',
    'source_mode',
    'venue_profile',
    'workspace_root',
    'manuscript_entry_tex',
    'proof_note_tex',
    'supplement_root',
    'claim_evidence_ledger',
    'forbidden_identity_terms',
    'repro_command',
    'repro_timeout_ms',
    'max_rounds',
    'created_at',
  ],
  properties: {
    schema_version: { const: PAPER_WRITING_PROJECT_CONTEXT_SCHEMA_VERSION },
    project_id: { type: 'string', pattern: '^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$' },
    title: nonEmptyText,
    source_mode: { enum: PAPER_WRITING_SOURCE_MODES },
    venue_profile: venueProfileSchema,
    workspace_root: nonEmptyText,
    manuscript_entry_tex: nonEmptyText,
    proof_note_tex: nullableText,
    supplement_root: nullableText,
    claim_evidence_ledger: { type: 'array', items: claimEvidenceEntrySchema },
    forbidden_identity_terms: { type: 'array', items: nonEmptyText },
    repro_command: nullableText,
    repro_timeout_ms: { type: 'integer', minimum: 1000, maximum: 1800000 },
    max_rounds: { type: 'integer', minimum: 1, maximum: 6 },
    created_at: nonEmptyText,
  },
} as const;

export const reviewFindingSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'finding_id',
    'reviewer_role',
    'runner_family',
    'severity',
    'category',
    'title',
    'locator',
    'claim_or_issue',
    'reviewer_challenge',
    'falsifiable_evidence',
    'suggested_fix',
    'requires_human_scope_decision',
  ],
  properties: {
    finding_id: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$' },
    reviewer_role: { enum: PAPER_WRITING_REVIEWER_ROLES },
    runner_family: { enum: PAPER_WRITING_RUNNER_FAMILIES },
    severity: { enum: DEBATE_FINDING_SEVERITIES },
    category: { enum: DEBATE_FINDING_CATEGORIES },
    title: nonEmptyText,
    locator: nonEmptyText,
    claim_or_issue: nonEmptyText,
    reviewer_challenge: nonEmptyText,
    falsifiable_evidence: { type: 'array', items: debateEvidenceRefSchema },
    suggested_fix: nonEmptyText,
    requires_human_scope_decision: { type: 'boolean' },
  },
} as const;

export const findingDispositionSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'finding_id',
    'verified_severity',
    'disposition',
    'factual_verification',
    'evidence_refs',
    'edit_summary',
    'off_limits_after_close',
  ],
  properties: {
    finding_id: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$' },
    verified_severity: { enum: DEBATE_FINDING_SEVERITIES },
    disposition: { enum: DEBATE_DISPOSITION_STATUSES },
    factual_verification: nonEmptyText,
    evidence_refs: { type: 'array', items: debateEvidenceRefSchema },
    edit_summary: nullableText,
    off_limits_after_close: { type: 'boolean' },
  },
} as const;

export const panelistReviewOutputSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'reviewer_role',
    'runner_family',
    'model_id',
    'overall_verdict',
    'summary',
    'findings',
    'checked_off_limits_ids',
  ],
  properties: {
    reviewer_role: { enum: PAPER_WRITING_REVIEWER_ROLES },
    runner_family: { enum: PAPER_WRITING_RUNNER_FAMILIES },
    model_id: nonEmptyText,
    overall_verdict: { enum: PAPER_WRITING_REVIEW_VERDICTS },
    summary: nonEmptyText,
    findings: { type: 'array', items: reviewFindingSchema },
    checked_off_limits_ids: { type: 'array', items: nonEmptyText },
  },
} as const;

export const authorTriageOutputSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['round_index', 'dispositions', 'delta_summary', 'requires_manuscript_edit'],
  properties: {
    round_index: { type: 'integer', minimum: 1 },
    dispositions: { type: 'array', items: findingDispositionSchema },
    delta_summary: nonEmptyText,
    requires_manuscript_edit: { type: 'boolean' },
  },
} as const;

export const writerRevisionOutputSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'round_index',
    'applied_finding_ids',
    'modified_files',
    'revision_summary',
    'notes_for_next_delta_review',
  ],
  properties: {
    round_index: { type: 'integer', minimum: 1 },
    applied_finding_ids: { type: 'array', items: nonEmptyText },
    modified_files: { type: 'array', items: nonEmptyText },
    revision_summary: nonEmptyText,
    notes_for_next_delta_review: { type: 'array', items: nonEmptyText },
  },
} as const;

const runnerUsageSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['input_tokens', 'output_tokens', 'cached_input_tokens', 'duration_ms'],
  properties: {
    input_tokens: { type: ['integer', 'null'], minimum: 0 },
    output_tokens: { type: ['integer', 'null'], minimum: 0 },
    cached_input_tokens: { type: ['integer', 'null'], minimum: 0 },
    duration_ms: { type: 'number', minimum: 0 },
  },
} as const;

const allRoleSlots = [...PAPER_WRITING_REVIEWER_ROLES, ...PAPER_WRITING_AUTHOR_ROLES] as const;

export const heterogeneousRunnerOutcomeSchema = {
  oneOf: [
    {
      type: 'object',
      additionalProperties: false,
      required: [
        'status',
        'runner_family',
        'runner_version',
        'model_id',
        'role_slot',
        'sandbox_mode',
        'reasoning_effort',
        'structured_output',
        'raw_message',
        'usage',
        'trace_artifact_ref',
        'stderr_tail',
      ],
      properties: {
        status: { const: 'succeeded' },
        runner_family: { enum: PAPER_WRITING_RUNNER_FAMILIES },
        runner_version: nonEmptyText,
        model_id: nonEmptyText,
        role_slot: { enum: allRoleSlots },
        sandbox_mode: { enum: PAPER_WRITING_SANDBOX_MODES },
        reasoning_effort: { enum: PAPER_WRITING_REASONING_EFFORTS },
        structured_output: {},
        raw_message: { type: 'string' },
        usage: runnerUsageSchema,
        trace_artifact_ref: nonEmptyText,
        stderr_tail: { type: 'string' },
      },
    },
    {
      type: 'object',
      additionalProperties: false,
      required: [
        'status',
        'runner_family',
        'runner_version',
        'model_id',
        'role_slot',
        'sandbox_mode',
        'reasoning_effort',
        'error_code',
        'error_message',
        'usage',
        'trace_artifact_ref',
        'stderr_tail',
      ],
      properties: {
        status: { const: 'failed' },
        runner_family: { enum: PAPER_WRITING_RUNNER_FAMILIES },
        runner_version: nonEmptyText,
        model_id: nonEmptyText,
        role_slot: { enum: allRoleSlots },
        sandbox_mode: { enum: PAPER_WRITING_SANDBOX_MODES },
        reasoning_effort: { enum: PAPER_WRITING_REASONING_EFFORTS },
        error_code: { enum: PAPER_WRITING_RUNNER_ERROR_CODES },
        error_message: nonEmptyText,
        usage: runnerUsageSchema,
        trace_artifact_ref: nonEmptyText,
        stderr_tail: { type: 'string' },
      },
    },
  ],
} as const;

export const deterministicSubmissionGateReportSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'checked_at',
    'manuscript_tex_path',
    'compiled_pdf_path',
    'compile_ok',
    'compile_errors',
    'overfull_hbox_count',
    'overfull_hbox_warnings',
    'total_page_count',
    'body_page_count',
    'references_start_page',
    'page_budget_ok',
    'page_budget_detail',
    'rendered_page_pngs',
    'blind_leak_hits',
    'blind_hygiene_ok',
    'repro_check_status',
    'repro_check_detail',
    'all_gates_passed',
  ],
  properties: {
    checked_at: nonEmptyText,
    manuscript_tex_path: nonEmptyText,
    compiled_pdf_path: nullableText,
    compile_ok: { type: 'boolean' },
    compile_errors: { type: 'array', items: { type: 'string' } },
    overfull_hbox_count: { type: 'integer', minimum: 0 },
    overfull_hbox_warnings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['file_hint', 'line', 'badness_pt', 'raw_line'],
        properties: {
          file_hint: nullableText,
          line: { type: ['integer', 'null'] },
          badness_pt: { type: 'number', minimum: 0 },
          raw_line: { type: 'string' },
        },
      },
    },
    total_page_count: { type: ['integer', 'null'], minimum: 0 },
    body_page_count: { type: ['integer', 'null'], minimum: 0 },
    references_start_page: { type: ['integer', 'null'], minimum: 1 },
    page_budget_ok: { type: 'boolean' },
    page_budget_detail: nonEmptyText,
    rendered_page_pngs: { type: 'array', items: nonEmptyText },
    blind_leak_hits: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['file_path', 'line', 'matched_term', 'snippet'],
        properties: {
          file_path: nonEmptyText,
          line: { type: ['integer', 'null'] },
          matched_term: nonEmptyText,
          snippet: { type: 'string' },
        },
      },
    },
    blind_hygiene_ok: { type: 'boolean' },
    repro_check_status: { enum: ['passed', 'failed', 'skipped'] },
    repro_check_detail: nonEmptyText,
    all_gates_passed: { type: 'boolean' },
  },
} as const;

export const debateRoundConvergenceEvaluationSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'round_index',
    'max_rounds',
    'finding_batch_valid',
    'disposition_coverage_valid',
    'validation_errors',
    'reopened_off_limits_ids',
    'ungrounded_p0_p1_ids',
    'verified_p0_p1_fix_ids',
    'verified_p2_p3_fix_ids',
    'rejected_finding_ids',
    'human_scope_finding_ids',
    'open_p0_p1_count',
    'next_off_limits_finding_ids',
    'fixed_pending_delta_verification_ids',
    'decision',
    'escalation_reason',
    'loop_transcript_hash',
  ],
  properties: {
    round_index: { type: 'integer', minimum: 1 },
    max_rounds: { type: 'integer', minimum: 1, maximum: 6 },
    finding_batch_valid: { type: 'boolean' },
    disposition_coverage_valid: { type: 'boolean' },
    validation_errors: { type: 'array', items: nonEmptyText },
    reopened_off_limits_ids: { type: 'array', items: nonEmptyText },
    ungrounded_p0_p1_ids: { type: 'array', items: nonEmptyText },
    verified_p0_p1_fix_ids: { type: 'array', items: nonEmptyText },
    verified_p2_p3_fix_ids: { type: 'array', items: nonEmptyText },
    rejected_finding_ids: { type: 'array', items: nonEmptyText },
    human_scope_finding_ids: { type: 'array', items: nonEmptyText },
    open_p0_p1_count: { type: 'integer', minimum: 0 },
    next_off_limits_finding_ids: { type: 'array', items: nonEmptyText },
    fixed_pending_delta_verification_ids: { type: 'array', items: nonEmptyText },
    decision: { enum: MULTI_ROUND_CONVERGENCE_DECISIONS },
    escalation_reason: {
      anyOf: [{ enum: HUMAN_ESCALATION_REASONS }, { type: 'null' }],
    },
    loop_transcript_hash: sha256Hash,
  },
} as const;

export const humanEscalationPacketSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'schema_version',
    'project_id',
    'escalated_at',
    'escalated_at_round',
    'max_rounds',
    'reason',
    'summary',
    'open_p0_p1_findings',
    'human_scope_findings',
    'gate_failures',
    'runner_failures',
    'recommended_options',
  ],
  properties: {
    schema_version: { const: PAPER_WRITING_ESCALATION_PACKET_SCHEMA_VERSION },
    project_id: nonEmptyText,
    escalated_at: nonEmptyText,
    escalated_at_round: { type: 'integer', minimum: 1 },
    max_rounds: { type: 'integer', minimum: 1, maximum: 6 },
    reason: { enum: HUMAN_ESCALATION_REASONS },
    summary: nonEmptyText,
    open_p0_p1_findings: { type: 'array', items: reviewFindingSchema },
    human_scope_findings: { type: 'array', items: reviewFindingSchema },
    gate_failures: { type: 'array', items: nonEmptyText },
    runner_failures: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['role_slot', 'runner_family', 'error_code', 'error_message'],
        properties: {
          role_slot: { enum: allRoleSlots },
          runner_family: { enum: PAPER_WRITING_RUNNER_FAMILIES },
          error_code: { enum: PAPER_WRITING_RUNNER_ERROR_CODES },
          error_message: nonEmptyText,
        },
      },
    },
    recommended_options: { type: 'array', items: nonEmptyText },
  },
} as const;

export const multiRoundReviewRoundRecordSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'schema_version',
    'project_id',
    'round_index',
    'started_at',
    'completed_at',
    'delta_base_hash',
    'prior_off_limits_ids',
    'pre_review_gate_report',
    'panelist_outcomes',
    'panelist_outputs',
    'author_triage_outcome',
    'dispositions',
    'writer_revision_outcome',
    'post_edit_gate_report',
    'evaluation',
  ],
  properties: {
    schema_version: { const: PAPER_WRITING_REVIEW_PACKET_SCHEMA_VERSION },
    project_id: nonEmptyText,
    round_index: { type: 'integer', minimum: 1 },
    started_at: nonEmptyText,
    completed_at: nonEmptyText,
    delta_base_hash: sha256Hash,
    prior_off_limits_ids: { type: 'array', items: nonEmptyText },
    pre_review_gate_report: deterministicSubmissionGateReportSchema,
    panelist_outcomes: { type: 'array', items: heterogeneousRunnerOutcomeSchema },
    panelist_outputs: { type: 'array', items: panelistReviewOutputSchema },
    author_triage_outcome: {
      anyOf: [heterogeneousRunnerOutcomeSchema, { type: 'null' }],
    },
    dispositions: { type: 'array', items: findingDispositionSchema },
    writer_revision_outcome: {
      anyOf: [heterogeneousRunnerOutcomeSchema, { type: 'null' }],
    },
    post_edit_gate_report: {
      anyOf: [deterministicSubmissionGateReportSchema, { type: 'null' }],
    },
    evaluation: debateRoundConvergenceEvaluationSchema,
  },
} as const;
