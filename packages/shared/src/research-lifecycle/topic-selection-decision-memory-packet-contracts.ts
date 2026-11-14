import { topicSelectionFunctionalRefSchema, type TopicSelectionFunctionalRef } from './topic-selection-control-plane-contracts.js';

// Decision Memory packet (T-123 Phase 4).
//
// Read-side projection of historical negative decisions for one title card, injected as
// NON-AUTHORITY context material into generation/assessment LLM slots (v1b N6 question
// generation dedup material, v1b N8 negative-memory input). The packet never participates
// in authority writes; deterministic gates may use it only to emit warning codes.
//
// Source repositories remain the authority for decisions, risks and prior candidates. The
// projection service freezes a bounded v2 source view in an existing diagnostic ArtifactRef for
// each native N6/N8 attempt; retry uses that snapshot rather than today's history. It creates
// no decision authority. Legacy buildPacket/v1 remains diagnostic/history readback only and
// cannot enter fresh memory consumption. Matching stays normalized exact text, not similarity.

export const TOPIC_SELECTION_DECISION_MEMORY_PACKET_SCHEMA_VERSION =
  'TopicSelectionDecisionMemoryPacket@v1' as const;

export const TOPIC_SELECTION_DECISION_MEMORY_SOURCE_TYPES = [
  'rejected_need_candidate',
  'parked_need_candidate',
  'merged_need_candidate',
  'non_advance_value_disposition',
  'accepted_risk',
  'decision_memory_entry',
  'prior_topic_question_candidate',
] as const;
export type TopicSelectionDecisionMemorySourceType =
  (typeof TOPIC_SELECTION_DECISION_MEMORY_SOURCE_TYPES)[number];

export interface TopicSelectionDecisionMemoryPacketEntry {
  source_type: TopicSelectionDecisionMemorySourceType;
  source_ref: TopicSelectionFunctionalRef;
  title_card_id: string;
  /** Short human-readable statement of what was decided (candidate text / question / risk). */
  summary: string;
  /** Why it was decided (adjudication rationale, disposition rationale, risk rationale). */
  reason: string;
  /** reject / park / merge / drop / refine_question / refine_slice / recheck / risk_acceptance / memory. */
  decision_kind: string;
  severity?: string | null;
  status: string;
  created_at: string;
  /**
   * Normalized exact-match key for deterministic dedup (lowercase, letters/digits only,
   * collapsed whitespace). Null when the source has no comparable candidate text.
   * v1 deliberately does NOT do semantic similarity (see T-123 02-architecture §Decision Memory).
   */
  normalized_text_key: string | null;
  related_refs: TopicSelectionFunctionalRef[];
}

export interface TopicSelectionDecisionMemoryPacket {
  schema_version: typeof TOPIC_SELECTION_DECISION_MEMORY_PACKET_SCHEMA_VERSION;
  title_card_id: string;
  scope: 'title_card';
  /** Entries newest-first, capped by max_entries at build time. */
  entries: TopicSelectionDecisionMemoryPacketEntry[];
  /**
   * Counts per source over the FULL pre-truncation history - intentionally NOT the size of
   * the (capped) entries array. Lets consumers detect how much history the cap dropped;
   * do not 'fix' this to post-truncation counts (gate telemetry relies on full counts).
   */
  entry_counts_by_source: Record<string, number>;
  truncated: boolean;
  /** Memory is input material only — it must never be treated as business authority. */
  non_authority: true;
  evidence_policy: 'not_evidence';
}

export const TOPIC_SELECTION_DECISION_MEMORY_PACKET_V2 = 'TopicSelectionDecisionMemoryPacket@v2' as const;

/** Source-owned fields stay null when not recorded; memory cannot invent a reopening decision. */
export interface TopicSelectionDecisionMemorySourceView {
  target_scope_ref: TopicSelectionFunctionalRef | null;
  applicability_scope: Record<string, unknown> | null;
  effect_policy: string | null;
  expires_at: string | null;
  recheck_condition: string | null;
  reopening_conditions: string[] | null;
  source_details: Record<string, unknown>;
  source_hashes: Record<string, string>;
}

export interface TopicSelectionDecisionMemoryPacketV2 extends Omit<TopicSelectionDecisionMemoryPacket, 'schema_version' | 'entries'> {
  schema_version: typeof TOPIC_SELECTION_DECISION_MEMORY_PACKET_V2;
  entries: Array<TopicSelectionDecisionMemoryPacketEntry & TopicSelectionDecisionMemorySourceView>;
  prepared_for: {
    workspace_id: string | null;
    workflow_run_id: string;
    node_id: string;
    node_attempt_id: string;
    base_frozen_input_hash: string;
  };
}

export const topicSelectionDecisionMemoryPacketV2Schema = {
  type: 'object', additionalProperties: false,
  required: ['schema_version', 'title_card_id', 'scope', 'entries', 'entry_counts_by_source', 'truncated', 'non_authority', 'evidence_policy', 'prepared_for'],
  properties: {
    schema_version: { const: TOPIC_SELECTION_DECISION_MEMORY_PACKET_V2 }, title_card_id: { type: 'string', minLength: 1 },
    scope: { const: 'title_card' }, non_authority: { const: true }, evidence_policy: { const: 'not_evidence' },
    truncated: { type: 'boolean' }, entry_counts_by_source: { type: 'object', additionalProperties: { type: 'integer', minimum: 0 } },
    prepared_for: { type: 'object', additionalProperties: false,
      required: ['workspace_id', 'workflow_run_id', 'node_id', 'node_attempt_id', 'base_frozen_input_hash'],
      properties: { workspace_id: { type: ['string', 'null'] }, workflow_run_id: { type: 'string', minLength: 1 },
        node_id: { enum: ['topic-selection.v1b.generate-topic-question-candidates.v1', 'topic-selection.v1b.assess-topic-value.v1'] },
        node_attempt_id: { type: 'string', minLength: 1 }, base_frozen_input_hash: { type: 'string', pattern: '^[a-f0-9]{64}$' } } },
    entries: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['source_type', 'source_ref', 'title_card_id', 'summary', 'reason', 'decision_kind', 'status', 'created_at',
        'normalized_text_key', 'related_refs', 'target_scope_ref', 'applicability_scope', 'effect_policy', 'expires_at',
        'recheck_condition', 'reopening_conditions', 'source_details', 'source_hashes'],
      properties: { source_type: { enum: [...TOPIC_SELECTION_DECISION_MEMORY_SOURCE_TYPES] }, source_ref: topicSelectionFunctionalRefSchema,
        title_card_id: { type: 'string', minLength: 1 }, summary: { type: 'string' }, reason: { type: 'string' },
        decision_kind: { type: 'string' }, severity: { type: ['string', 'null'] }, status: { type: 'string' }, created_at: { type: 'string' },
        normalized_text_key: { type: ['string', 'null'] }, related_refs: { type: 'array', items: topicSelectionFunctionalRefSchema },
        target_scope_ref: { anyOf: [topicSelectionFunctionalRefSchema, { type: 'null' }] },
        applicability_scope: { type: ['object', 'null'] }, effect_policy: { type: ['string', 'null'] }, expires_at: { type: ['string', 'null'] },
        recheck_condition: { type: ['string', 'null'] }, reopening_conditions: { anyOf: [{ type: 'null' }, { type: 'array', items: { type: 'string' } }] },
        source_details: { type: 'object' }, source_hashes: { type: 'object', minProperties: 1,
          additionalProperties: { type: 'string', pattern: '^[a-f0-9]{64}$' } },
      } } },
  },
} as const;
