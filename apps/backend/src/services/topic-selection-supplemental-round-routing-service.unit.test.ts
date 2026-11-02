import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  TopicSelectionCandidateDraftAdmissionDecision,
  TopicSelectionCandidateDraftAdmissionReport,
  TopicSelectionCandidateDraftAdmissionResult,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-need-validation-contracts';
import { TopicSelectionSupplementalRoundRoutingService } from './topic-selection-supplemental-round-routing-service.js';

const routing = new TopicSelectionSupplementalRoundRoutingService();

function report(
  draftResults: TopicSelectionCandidateDraftAdmissionResult[],
  blockingReasonCodes: string[] = [],
): TopicSelectionCandidateDraftAdmissionReport {
  return {
    schema_version: 'v1',
    batch_id: 'draft_batch_001',
    node_attempt_id: 'node_attempt_001',
    terminal_result: 'finalize',
    draft_results: draftResults,
    valid_draft_count: draftResults.filter((result) => result.decision === 'admit').length,
    rejected_draft_count: draftResults.filter((result) =>
      result.decision === 'reject_artifact_only'
      || result.decision === 'require_human_review'
      || result.decision === 'return_for_supplemental_round'
    ).length,
    merge_hint_count: draftResults.filter((result) => result.decision === 'merge_hint_only').length,
    blocking_reason_codes: blockingReasonCodes,
  };
}

function result(input: {
  draft_id: string;
  rank: number;
  decision: TopicSelectionCandidateDraftAdmissionDecision;
  reason_codes?: string[];
  supplemental_questions?: string[];
}): TopicSelectionCandidateDraftAdmissionResult {
  return {
    draft_id: input.draft_id,
    rank: input.rank,
    decision: input.decision,
    reason_codes: input.reason_codes ?? [],
    blocking_reason_codes: [],
    resolved_ref_counts: {
      support: 1,
      challenge: 0,
      baseline: 0,
      context: 0,
    },
    normalized_candidate_key: `key-${input.draft_id}`,
    duplicate_candidate_refs: [],
    required_human_review_points: [],
    supplemental_questions: input.supplemental_questions ?? [],
    admitted_draft_ref: input.decision === 'admit'
      ? { ref_type: 'candidate_draft', ref_id: input.draft_id, title_card_id: 'title_card_001' }
      : null,
    merge_target_ref: null,
  };
}

test('supplemental routing blocks instead of starting a fourth round or using exhausted budget', () => {
  const admissionReport = report([
    result({
      draft_id: 'draft_001',
      rank: 1,
      decision: 'return_for_supplemental_round',
      reason_codes: ['SPECULATIVE_DRAFT_NEEDS_RISK_BOUNDS'],
      supplemental_questions: ['Clarify risk bounds.'],
    }),
  ]);

  const afterRoundThree = routing.createRoutingDecision({
    admission_report: admissionReport,
    current_round_index: 3,
    remaining_round_budget: 1,
  });
  const exhaustedBudget = routing.createRoutingDecision({
    admission_report: admissionReport,
    current_round_index: 2,
    remaining_round_budget: 0,
  });

  assert.equal(afterRoundThree.routing_decision, 'block');
  assert.equal(exhaustedBudget.routing_decision, 'block');
  assert.equal(afterRoundThree.trigger_reason_codes.includes('EXHAUSTED_SUPPLEMENTAL_ROUND_BUDGET'), true);
  assert.equal(exhaustedBudget.trigger_reason_codes.includes('EXHAUSTED_SUPPLEMENTAL_ROUND_BUDGET'), true);
});
