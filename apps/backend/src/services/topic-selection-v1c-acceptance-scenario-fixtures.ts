import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type {
  TopicSelectionAllowedPromotionRefinement,
  TopicSelectionPromotionBridgeHandoff,
  TopicSelectionPromotionCondition,
  TopicSelectionPromotionStopOrReopenCondition,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-human-promotion-decision-contracts';

import { AppError } from '../errors/app-error.js';

export const TOPIC_SELECTION_V1C_ACCEPTANCE_TIMESTAMP = '2026-05-15T00:00:00.000Z';

export function topicSelectionV1cAcceptanceRef(
  refType: string,
  refId: string,
  versionId: string | null = null,
): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: 'title_card_001',
    version_id: versionId,
  };
}

export function createTopicSelectionV1cAcceptanceIdFactory() {
  const counts = new Map<string, number>();
  return (prefix: string) => {
    const next = (counts.get(prefix) ?? 0) + 1;
    counts.set(prefix, next);
    return `${prefix}_${String(next).padStart(3, '0')}`;
  };
}

export function createTopicSelectionV1cPromotionConditionFixture(): TopicSelectionPromotionCondition {
  const action = {
    action_code: 'clarify_contribution_claim',
    severity: 'warning' as const,
    loopback_target: 'package' as const,
    refs: [topicSelectionV1cAcceptanceRef('topic_package', 'topic_package_001')],
    reason: 'Clarify contribution claim before outline lock.',
  };
  return {
    condition_id: 'promotion_condition_001',
    condition_code: 'clarify_contribution_claim',
    owner: {
      actor_type: 'human',
      actor_id: 'reviewer_001',
    },
    required_action: action,
    refs: action.refs,
    early_check_obligations: ['Re-check contribution claim before outline lock.'],
    verification_note: 'Condition is reviewer-visible.',
  };
}

export function createTopicSelectionV1cPromotionBridgeHandoffFixture(
  overrides: Partial<TopicSelectionPromotionBridgeHandoff> = {},
): TopicSelectionPromotionBridgeHandoff {
  const promotionInputSnapshotHash = 'd'.repeat(64);
  const decisionRef = topicSelectionV1cAcceptanceRef(
    'promotion_decision',
    'promotion_decision_001',
    promotionInputSnapshotHash,
  );
  const humanRef = topicSelectionV1cAcceptanceRef(
    'human_promotion_decision',
    'human_promotion_decision_001',
    promotionInputSnapshotHash,
  );
  const humanConfirmedRef = topicSelectionV1cAcceptanceRef('human_confirmed_decision', 'human_confirmed_decision_001');
  const commitmentRef = topicSelectionV1cAcceptanceRef(
    'promotion_commitment_profile',
    'promotion_commitment_profile_001',
    promotionInputSnapshotHash,
  );
  const gateRef = topicSelectionV1cAcceptanceRef('promotion_gate_check', 'promotion_gate_check_001');
  const inputRef = topicSelectionV1cAcceptanceRef(
    'promotion_input_snapshot',
    'promotion_input_snapshot_001',
    promotionInputSnapshotHash,
  );
  const evidenceRef = topicSelectionV1cAcceptanceRef('evidence_unit', 'evidence_unit_001');
  const acceptedRiskRef = topicSelectionV1cAcceptanceRef('accepted_risk', 'accepted_risk_001');
  const condition = createTopicSelectionV1cPromotionConditionFixture();
  const snapshotHashes = {
    bundle_hash: 'bundle_hash_001',
    package_snapshot_hash: 'package_snapshot_hash_001',
    package_draft_input_snapshot_hash: 'package_draft_input_snapshot_hash_001',
    promotion_input_snapshot_hash: promotionInputSnapshotHash,
  };
  const sourceRefs = [
    gateRef,
    inputRef,
    topicSelectionV1cAcceptanceRef('topic_package', 'topic_package_001', 'v1'),
    topicSelectionV1cAcceptanceRef('topic_value_assessment', 'topic_value_assessment_001'),
    topicSelectionV1cAcceptanceRef('topic_question', 'topic_question_001'),
    topicSelectionV1cAcceptanceRef('research_slice', 'research_slice_001'),
    topicSelectionV1cAcceptanceRef('validated_need', 'validated_need_001'),
    topicSelectionV1cAcceptanceRef('topic_selection_blocker', 'blocker_001'),
    topicSelectionV1cAcceptanceRef('memory_suggestion', 'memory_suggestion_001'),
    topicSelectionV1cAcceptanceRef('recheck_request', 'recheck_request_001'),
  ];
  const humanDecision = {
    human_promotion_decision_id: 'human_promotion_decision_001',
    human_confirmed_decision_id: 'human_confirmed_decision_001',
    human_promotion_decision_key: 'human_promotion_decision_key_001',
    workspace_id: 'workspace_001',
    title_card_id: 'title_card_001',
    promotion_gate_check_id: 'promotion_gate_check_001',
    promotion_gate_check_ref: gateRef,
    promotion_input_snapshot_id: 'promotion_input_snapshot_001',
    promotion_input_snapshot_hash: promotionInputSnapshotHash,
    decision: 'promote_with_conditions' as const,
    decision_class: 'promote' as const,
    actor: {
      actor_type: 'human' as const,
      actor_id: 'reviewer_001',
    },
    decision_timestamp: TOPIC_SELECTION_V1C_ACCEPTANCE_TIMESTAMP,
    confirmed_snapshot_hash: promotionInputSnapshotHash,
    rationale: 'Ready to promote with one condition.',
    conditions: [condition],
    required_actions: [],
    loopback_target: null,
    loopback_refs: [],
    accepted_risk_refs: [acceptedRiskRef],
    allowed_refinements: [
      {
        refinement_code: 'wording_only',
        scope: 'title_and_abstract_claim_wording',
        refs: [topicSelectionV1cAcceptanceRef('topic_package', 'topic_package_001')],
      },
    ] satisfies TopicSelectionAllowedPromotionRefinement[],
    stop_conditions: [] satisfies TopicSelectionPromotionStopOrReopenCondition[],
    reopen_conditions: [] satisfies TopicSelectionPromotionStopOrReopenCondition[],
    source_refs: sourceRefs,
    artifact_refs: [topicSelectionV1cAcceptanceRef('artifact_ref', 'artifact_ref_human_001')],
    created_at: TOPIC_SELECTION_V1C_ACCEPTANCE_TIMESTAMP,
  };
  const promotionDecision = {
    promotion_decision_id: 'promotion_decision_001',
    promotion_decision_status: 'current' as const,
    current_promotion_input_snapshot_key: 'promotion_input_snapshot_001',
    human_promotion_decision_id: humanDecision.human_promotion_decision_id,
    human_confirmed_decision_id: humanDecision.human_confirmed_decision_id,
    workspace_id: 'workspace_001',
    title_card_id: 'title_card_001',
    promotion_gate_check_id: 'promotion_gate_check_001',
    promotion_input_snapshot_id: 'promotion_input_snapshot_001',
    promotion_input_snapshot_hash: promotionInputSnapshotHash,
    gate_disposition: 'ready_for_human_decision' as const,
    decision: 'promote_with_conditions' as const,
    decision_class: 'promote' as const,
    bridge_eligible: true,
    promotion_commitment_profile_id: 'promotion_commitment_profile_001',
    loopback_target: null,
    required_actions: [],
    accepted_risk_refs: [acceptedRiskRef],
    conditions: [condition],
    source_refs: sourceRefs,
    snapshot_hashes: snapshotHashes,
    artifact_refs: [topicSelectionV1cAcceptanceRef('artifact_ref', 'artifact_ref_decision_001')],
    created_at: TOPIC_SELECTION_V1C_ACCEPTANCE_TIMESTAMP,
  };
  const commitment = {
    promotion_commitment_profile_id: 'promotion_commitment_profile_001',
    promotion_decision_id: 'promotion_decision_001',
    human_promotion_decision_id: humanDecision.human_promotion_decision_id,
    human_confirmed_decision_id: humanDecision.human_confirmed_decision_id,
    workspace_id: 'workspace_001',
    title_card_id: 'title_card_001',
    promotion_gate_check_id: 'promotion_gate_check_001',
    promotion_input_snapshot_id: 'promotion_input_snapshot_001',
    promotion_input_snapshot_hash: promotionInputSnapshotHash,
    topic_package_id: 'topic_package_001',
    package_version: 'v1',
    scope: {
      contribution_summary: 'A focused contribution summary.',
      evaluation_plan: 'A bounded evaluation plan.',
      source_snapshot_excerpt: {
        title: 'Working paper title',
        problem_statement: 'A concise problem statement.',
        contribution_summary: 'A focused contribution summary.',
        evaluation_plan: 'A bounded evaluation plan.',
        selected_evidence_refs: [
          {
            evidence_ref: evidenceRef,
          },
        ],
      },
    },
    claim_ceiling: 'Correlation and mechanism claims only.',
    prohibited_claims: ['Do not claim causal proof.'],
    accepted_risk_refs: [acceptedRiskRef],
    conditions: [condition],
    allowed_refinements: humanDecision.allowed_refinements,
    early_check_obligations: ['Re-check contribution claim before outline lock.'],
    stop_conditions: [],
    reopen_conditions: [],
    source_refs: sourceRefs,
    snapshot_hashes: snapshotHashes,
    artifact_refs: [topicSelectionV1cAcceptanceRef('artifact_ref', 'artifact_ref_commitment_001')],
    created_at: TOPIC_SELECTION_V1C_ACCEPTANCE_TIMESTAMP,
  };
  return {
    promotion_decision_id: 'promotion_decision_001',
    promotion_decision_ref: decisionRef,
    human_promotion_decision_ref: humanRef,
    human_confirmed_decision_ref: humanConfirmedRef,
    promotion_commitment_profile_ref: commitmentRef,
    promotion_gate_check_ref: gateRef,
    promotion_input_snapshot_id: 'promotion_input_snapshot_001',
    promotion_input_snapshot_ref: inputRef,
    promotion_input_snapshot_hash: promotionInputSnapshotHash,
    topic_package_id: 'topic_package_001',
    package_version: 'v1',
    decision: 'promote_with_conditions',
    promotion_decision_status: 'current',
    conditions: [condition],
    accepted_risk_refs: [acceptedRiskRef],
    allowed_refinements: humanDecision.allowed_refinements,
    early_check_obligations: commitment.early_check_obligations,
    stop_conditions: [],
    reopen_conditions: [],
    source_refs: sourceRefs,
    snapshot_hashes: snapshotHashes,
    artifact_refs: [topicSelectionV1cAcceptanceRef('artifact_ref', 'artifact_ref_handoff_001')],
    human_promotion_decision: humanDecision,
    promotion_decision: promotionDecision,
    promotion_commitment_profile: commitment,
    ...overrides,
  };
}

export class TopicSelectionV1cAcceptancePromotionBridgeHandoffProvider {
  constructor(private readonly handoff: TopicSelectionPromotionBridgeHandoff) {}

  async getPromotionBridgeHandoff(
    promotionDecisionId: string,
  ): Promise<TopicSelectionPromotionBridgeHandoff> {
    if (promotionDecisionId !== this.handoff.promotion_decision_id) {
      throw new AppError(404, 'NOT_FOUND', `PromotionDecision ${promotionDecisionId} not found.`);
    }
    return this.handoff;
  }
}
