import { topicSelectionFunctionalRefSchema, type TopicSelectionFunctionalRef } from './topic-selection-control-plane-contracts.js';
import { N7_DEFERRED_ACTION_POLICIES, type N7DeferredAction, type N7DeferredCategory } from './n7-deferred-action-policies.js';
import type {
  TopicSelectionQuestionFrameRecord,
  TopicSelectionTopicQuestionAnswerabilityPlanRecord,
  TopicSelectionTopicQuestionAssumptionRefRecord,
  TopicSelectionTopicQuestionBoundaryRefRecord,
  TopicSelectionTopicQuestionFalsificationConditionRecord,
  TopicSelectionTopicQuestionTraceabilityCheckDraft,
  TopicSelectionTopicQuestionType,
} from './topic-selection-v1b-topic-question-contracts.js';

export const TOPIC_SELECTION_QUESTION_CONTRACT_POLICY_V2 = 'topic-selection-question-contract@v2' as const;
export const TOPIC_SELECTION_QUESTION_REVIEW_VERSION_V2 = 'topic-selection-question-review@v2' as const;
export const TOPIC_SELECTION_QUESTION_DEFERRED_FIELDS = ['open_dependencies', 'known_gaps', 'dependency_risks'] as const;
export type N7QuestionReviewReleaseStatus = 'pairing_pending' | 'action_review_required';
export type TopicSelectionQuestionDeferredField = typeof TOPIC_SELECTION_QUESTION_DEFERRED_FIELDS[number];
export interface TopicSelectionQuestionContractPacketV2 extends Record<string, unknown> {
  schema_version: 'topic-selection-question-contract-packet@v2';
  policy_version_id: typeof TOPIC_SELECTION_QUESTION_CONTRACT_POLICY_V2;
  review_version: typeof TOPIC_SELECTION_QUESTION_REVIEW_VERSION_V2;
  support_scope: 'phase8_a';
  review_release_status: N7QuestionReviewReleaseStatus;
  workflow_policy_version: string | null;
  semantic_basis: {
    main_question: string;
    question_type: TopicSelectionTopicQuestionType;
    contribution_hypothesis: TopicSelectionTopicQuestionType;
    evaluation_route: string;
    target_setting: string;
    target_community: string;
    allowed_refinements: string[];
    stop_reopen_conditions: string[];
    accepted_risk_refs: TopicSelectionFunctionalRef[];
    question_frame: TopicSelectionQuestionFrameRecord;
    source_validated_need_refs: TopicSelectionFunctionalRef[];
    traceability_check: TopicSelectionTopicQuestionTraceabilityCheckDraft;
    assumptions: TopicSelectionTopicQuestionAssumptionRefRecord[];
    boundaries: TopicSelectionTopicQuestionBoundaryRefRecord[];
    falsification_conditions: TopicSelectionTopicQuestionFalsificationConditionRecord[];
  };
  answerability_plan: TopicSelectionTopicQuestionAnswerabilityPlanRecord;
  deferred_source: Record<TopicSelectionQuestionDeferredField, string[]>;
  policy_result: 'eligible_for_human_review' | 'loopback_required';
  policy_issue_codes: string[];
}

type TopicSelectionQuestionDeferredItem = {
  source_field: TopicSelectionQuestionDeferredField;
  source_index: number;
  exact_text: string;
  rationale: string;
};
export type TopicSelectionQuestionDeferredItemReview = TopicSelectionQuestionDeferredItem & (
  | { disposition: 'research_unknown' | 'unresolved'; bindings?: never }
  | { disposition: 'deferred_spec'; bindings: Array<{
      category: N7DeferredCategory;
      action: N7DeferredAction;
      completion_evidence_description: string;
    }> }
);
export interface TopicSelectionTopicQuestionReviewPayloadV2 {
  review_kind: 'question_contract';
  review_version: typeof TOPIC_SELECTION_QUESTION_REVIEW_VERSION_V2;
  relation_testability_reviewed: boolean;
  proxy_operationalized: boolean;
  confounds_reviewed: boolean;
  falsification_reviewed: boolean;
  claim_ceiling_reviewed: boolean;
  objections_reviewed: boolean;
  deferred_obligations_reviewed: boolean;
  deferred_item_reviews: TopicSelectionQuestionDeferredItemReview[];
  review_notes: string[];
}

const stringArray = { type: 'array', items: { type: 'string', minLength: 1 } } as const;
const questionReviewText = { type: 'string', minLength: 1, pattern: '\\S' } as const;
const deferredItemReviewProperties = {
  source_field: { enum: [...TOPIC_SELECTION_QUESTION_DEFERRED_FIELDS] },
  source_index: { type: 'integer', minimum: 0 },
  exact_text: questionReviewText,
  rationale: questionReviewText,
} as const;
export const topicSelectionQuestionDeferredItemReviewSchema = {
  oneOf: [
    {
      type: 'object', additionalProperties: false,
      required: ['source_field', 'source_index', 'exact_text', 'rationale', 'disposition'],
      properties: { ...deferredItemReviewProperties, disposition: { enum: ['research_unknown', 'unresolved'] } },
    },
    {
      type: 'object', additionalProperties: false,
      required: ['source_field', 'source_index', 'exact_text', 'rationale', 'disposition', 'bindings'],
      properties: {
        ...deferredItemReviewProperties, disposition: { const: 'deferred_spec' },
        bindings: { type: 'array', minItems: 1, items: {
          type: 'object', additionalProperties: false,
          required: ['category', 'action', 'completion_evidence_description'],
          properties: {
            category: { enum: ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'] },
            action: { enum: Object.keys(N7_DEFERRED_ACTION_POLICIES) },
            completion_evidence_description: questionReviewText,
          },
          oneOf: Object.entries(N7_DEFERRED_ACTION_POLICIES).map(([action, policy]) => ({
            type: 'object',
            properties: { action: { const: action }, category: { enum: [...policy.categories] } },
          })),
        } },
      },
    },
  ],
} as const;

export const topicSelectionTopicQuestionReviewPayloadV2Schema = {
  type: 'object', additionalProperties: false,
  required: ['review_kind', 'review_version', 'relation_testability_reviewed', 'proxy_operationalized',
    'confounds_reviewed', 'falsification_reviewed', 'claim_ceiling_reviewed', 'objections_reviewed',
    'deferred_obligations_reviewed', 'deferred_item_reviews', 'review_notes'],
  properties: {
    review_kind: { const: 'question_contract' },
    review_version: { const: TOPIC_SELECTION_QUESTION_REVIEW_VERSION_V2 },
    relation_testability_reviewed: { type: 'boolean' },
    proxy_operationalized: { type: 'boolean' },
    confounds_reviewed: { type: 'boolean' },
    falsification_reviewed: { type: 'boolean' },
    claim_ceiling_reviewed: { type: 'boolean' },
    objections_reviewed: { type: 'boolean' },
    deferred_obligations_reviewed: { type: 'boolean' },
    deferred_item_reviews: { type: 'array', items: topicSelectionQuestionDeferredItemReviewSchema },
    review_notes: stringArray,
  },
} as const;

/** Frozen review intent. A pairing-pending binding never authorizes an execution or adoption. */
export interface N7QuestionReviewBindingV2 {
  schema_version: 'n7_question_review_binding@v2';
  policy_version_id: typeof TOPIC_SELECTION_QUESTION_CONTRACT_POLICY_V2;
  support_scope: 'phase8_a';
  release_status: N7QuestionReviewReleaseStatus;
  contract_ref: TopicSelectionFunctionalRef;
  checkpoint_ref: TopicSelectionFunctionalRef;
  decision_ref: TopicSelectionFunctionalRef;
  confirmed_snapshot_hash: string;
  review_hash: string;
  review_payload: TopicSelectionTopicQuestionReviewPayloadV2;
}
const bindingRef = (ref_type: string, versioned = false) => ({
  ...topicSelectionFunctionalRefSchema,
  required: ['ref_type', 'ref_id', 'title_card_id', ...(versioned ? ['version_id'] : [])],
  properties: { ...topicSelectionFunctionalRefSchema.properties, ref_type: { const: ref_type },
    ref_id: questionReviewText, title_card_id: questionReviewText,
    ...(versioned ? { version_id: questionReviewText } : {}) },
});
export const n7QuestionReviewBindingV2Schema = {
  type: 'object', additionalProperties: false,
  required: ['schema_version', 'policy_version_id', 'support_scope', 'release_status', 'contract_ref',
    'checkpoint_ref', 'decision_ref', 'confirmed_snapshot_hash', 'review_hash', 'review_payload'],
  properties: {
    schema_version: { const: 'n7_question_review_binding@v2' },
    policy_version_id: { const: TOPIC_SELECTION_QUESTION_CONTRACT_POLICY_V2 },
    support_scope: { const: 'phase8_a' }, release_status: { enum: ['pairing_pending', 'action_review_required'] },
    contract_ref: bindingRef('topic_question_contract', true),
    checkpoint_ref: bindingRef('research_checkpoint'), decision_ref: bindingRef('research_checkpoint_decision'),
    confirmed_snapshot_hash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    review_hash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    review_payload: topicSelectionTopicQuestionReviewPayloadV2Schema,
  },
} as const;
