import { Ajv } from 'ajv';
import {
  n7QuestionReviewBindingV2Schema, TOPIC_SELECTION_QUESTION_CONTRACT_POLICY_V2,
  type N7QuestionReviewBindingV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-research-checkpoint-contracts';
import type { TopicSelectionFunctionalRef } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import { topicSelectionFunctionalRefSchema, topicSelectionRiskFindingRefs } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import { AppError } from '../errors/app-error.js';
import { evaluatePreparedQuestionReviewV2, evaluateQuestionReviewIntentsV2, questionReviewHashV2, N7_QUESTION_REVIEW_CHECKS } from './topic-selection-question-review-v2.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';

export type N7QuestionContractPolicy = 'topic-selection-question-contract@v1' | typeof TOPIC_SELECTION_QUESTION_CONTRACT_POLICY_V2;
/** One server default for question issuance and fresh action approvals; never a request field. */
export const CURRENT_N7_QUESTION_CONTRACT_POLICY: N7QuestionContractPolicy = 'topic-selection-question-contract@v2';

const validBinding = new Ajv({ strict: false, removeAdditional: false, coerceTypes: false })
  .compile<N7QuestionReviewBindingV2>(n7QuestionReviewBindingV2Schema);
const validRef = new Ajv({ strict: false }).compile<TopicSelectionFunctionalRef>(topicSelectionFunctionalRefSchema);
function invalid(): never {
  throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'N7 review binding is missing, drifted or outside its scope.', {
    reason_code: 'N7_QUESTION_REVIEW_BINDING_INVALID',
  });
}

/** Recognize reserved version markers before any legacy fallback, including mixed/unknown tags. */
export function n7QuestionReviewSourceVersion(input: {
  checkpoint_policy: unknown; packet_payload: Record<string, unknown>; packet_policy?: unknown; review_payload?: unknown;
}): 'legacy' | 'v2' {
  const policies = [input.checkpoint_policy, input.packet_policy, input.packet_payload.policy_version_id];
  for (const policy of policies) {
    if (typeof policy === 'string' && policy.startsWith('topic-selection-question-contract@')
      && !['topic-selection-question-contract@v1', TOPIC_SELECTION_QUESTION_CONTRACT_POLICY_V2].includes(policy)) invalid();
  }
  const schema = input.packet_payload.schema_version;
  if (typeof schema === 'string' && schema.startsWith('topic-selection-question-contract-packet@')
    && !['topic-selection-question-contract-packet@v1', 'topic-selection-question-contract-packet@v2'].includes(schema)) invalid();
  const review = input.review_payload;
  const reviewTag = review && typeof review === 'object' && 'review_version' in review ? review.review_version : undefined;
  const reviews = [input.packet_payload.review_version, reviewTag];
  if (reviews.some(tag => typeof tag === 'string' && tag.startsWith('topic-selection-question-review@')
    && tag !== 'topic-selection-question-review@v2')) invalid();
  const versioned = policies.includes(TOPIC_SELECTION_QUESTION_CONTRACT_POLICY_V2)
    || schema === 'topic-selection-question-contract-packet@v2' || reviews.includes('topic-selection-question-review@v2');
  if (versioned && input.checkpoint_policy !== TOPIC_SELECTION_QUESTION_CONTRACT_POLICY_V2) invalid();
  return versioned ? 'v2' : 'legacy';
}

export function validateN7QuestionReviewBinding(value: unknown, expected: {
  contract_ref: Pick<TopicSelectionFunctionalRef, 'ref_id' | 'version_id'> & Partial<TopicSelectionFunctionalRef>;
  confirmed_snapshot_hash: string; deferred: unknown;
}): N7QuestionReviewBindingV2 {
  if (!validBinding(value)) invalid();
  const ref = value.contract_ref;
  if (ref.ref_id !== expected.contract_ref.ref_id || ref.version_id !== expected.contract_ref.version_id
    || (expected.contract_ref.title_card_id !== undefined && ref.title_card_id !== expected.contract_ref.title_card_id)
    || value.checkpoint_ref.title_card_id !== ref.title_card_id || value.decision_ref.title_card_id !== ref.title_card_id
    || value.confirmed_snapshot_hash !== expected.confirmed_snapshot_hash
    || value.review_hash !== questionReviewHashV2(value.confirmed_snapshot_hash, value.review_payload)) invalid();
  if (!evaluateQuestionReviewIntentsV2(expected.deferred, value.review_payload).review_ready) invalid();
  return structuredClone(value);
}

/** Normalize trusted owner records; callers still check the current head and immutable envelope. */
export function bindN7QuestionReview(input: {
  title_card_id: string; checkpoint_id: string; contract_ref: TopicSelectionFunctionalRef;
  confirmed_snapshot_hash: string; policy_version_id: string | null | undefined;
  decision_id: string; decision_checkpoint_id: string; decision_title_card_id: string;
  actor_type: string; actor_id: string; decision: string; decision_authority_ref: unknown;
  review_payload: unknown; packet_payload: Record<string, unknown>;
}): N7QuestionReviewBindingV2 {
  const decisionRef = { ref_type: 'research_checkpoint_decision', ref_id: input.decision_id, title_card_id: input.title_card_id };
  if (!input.checkpoint_id || !input.decision_id || input.decision !== 'advance' || input.actor_type !== 'human' || !input.actor_id.trim()
    || input.decision_checkpoint_id !== input.checkpoint_id || input.decision_title_card_id !== input.title_card_id
    || stableStringify(input.decision_authority_ref) !== stableStringify(decisionRef)) invalid();
  const review = evaluatePreparedQuestionReviewV2({ title_card_id: input.title_card_id, checkpoint_kind: 'question_contract',
    policy_version_id: input.policy_version_id, target_ref: input.contract_ref, target_snapshot_hash: input.confirmed_snapshot_hash,
    packet_payload: input.packet_payload, allowed_actions: [] }, input.review_payload);
  if (!review.review_ready) invalid();
  return validateN7QuestionReviewBinding({ schema_version: 'n7_question_review_binding@v2',
    policy_version_id: TOPIC_SELECTION_QUESTION_CONTRACT_POLICY_V2, support_scope: 'phase8_a',
    release_status: input.packet_payload.review_release_status,
    contract_ref: input.contract_ref,
    checkpoint_ref: { ref_type: 'research_checkpoint', ref_id: input.checkpoint_id, title_card_id: input.title_card_id },
    decision_ref: decisionRef, confirmed_snapshot_hash: input.confirmed_snapshot_hash,
    review_hash: review.review_hash, review_payload: review.review_payload },
  { contract_ref: input.contract_ref, confirmed_snapshot_hash: input.confirmed_snapshot_hash, deferred: input.packet_payload.deferred_source });
}

/** Stored in the existing check-details JSON; this is the sole promotion pin. */
export function readPromotionN7QuestionReview(details: unknown): N7QuestionReviewBindingV2 | null {
  if (!Array.isArray(details)) return null;
  const rows: unknown[] = details;
  const candidates = rows.filter(row => row !== null && typeof row === 'object'
    && (('check_key' in row && row.check_key === 'n7_question_review') || 'n7_question_review' in row));
  if (candidates.length === 0) return null;
  const row = candidates[0];
  if (candidates.length !== 1 || row === null || typeof row !== 'object' || !('check_key' in row)
    || row.check_key !== 'n7_question_review' || !('n7_question_review' in row) || !validBinding(row.n7_question_review)) invalid();
  return structuredClone(row.n7_question_review);
}

export function promotionN7ReviewHashProjection(details: unknown) {
  const binding = readPromotionN7QuestionReview(details);
  return binding ? { n7_question_review_hash: sha256Text(stableStringify(binding)) } : {};
}

export function n7BoundPromotionInputHash(input: {
  bundle_hash: string; closure_status: string; package_draft_input_snapshot_hash: string; package_snapshot_hash: string;
  readiness_check_refs: unknown; risk_finding_refs: unknown; source_bundle_ref: unknown; topic_package_ref: unknown;
  check_details?: unknown;
}): string {
  const { check_details, ...base } = input;
  return sha256Text(stableStringify({ ...base, ...promotionN7ReviewHashProjection(check_details) }));
}

export function assertN7ReviewActionAvailable(source: { schema_version?: string; question_review?: N7QuestionReviewBindingV2 }) {
  if (source.schema_version === 'n7_native_deferred_source@v2' || source.question_review) {
    const binding = source.question_review;
    if (!binding || !validBinding(binding)) invalid();
    if (binding.review_hash !== questionReviewHashV2(binding.confirmed_snapshot_hash, binding.review_payload)
      || !N7_QUESTION_REVIEW_CHECKS.every(check => binding.review_payload[check])) invalid();
    if (binding.release_status === 'action_review_required') return;
    throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Pairing-pending N7 snapshots cannot authorize actions; rematerialize through native N7 and complete exact Human review.', {
      reason_code: 'N7_V2_PAIRING_PENDING',
    });
  }
}

/** Fresh approvals use the current policy. Existing owners separately verify original approval recovery. */
export function assertN7ReviewForNewAction(
  source: { schema_version?: string; question_review?: N7QuestionReviewBindingV2 },
  policy: N7QuestionContractPolicy = CURRENT_N7_QUESTION_CONTRACT_POLICY,
) {
  if (!['topic-selection-question-contract@v1', TOPIC_SELECTION_QUESTION_CONTRACT_POLICY_V2].includes(policy)) invalid();
  assertN7ReviewActionAvailable(source);
  if (policy === TOPIC_SELECTION_QUESTION_CONTRACT_POLICY_V2
    && (!['n7_native_deferred_source@v2', 'n7_deferred_catalogue@v2'].includes(source.schema_version ?? '')
      || !source.question_review)) {
    throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'A fresh action approval requires the current exact N7 review.',
      { reason_code: 'N7_CURRENT_REVIEW_REQUIRED' });
  }
}

export function assertN7QuestionReviewDraft(packet: Record<string, unknown>, contract: unknown, plan: unknown): void {
  const basis = packet.semantic_basis;
  const boundary = packet.claim_boundary;
  if (!contract || typeof contract !== 'object' || Array.isArray(contract)
    || !basis || typeof basis !== 'object' || Array.isArray(basis)
    || !boundary || typeof boundary !== 'object' || Array.isArray(boundary)
    || stableStringify(packet.answerability_plan) !== stableStringify(plan)) invalid();
  for (const key of ['main_question', 'question_type', 'contribution_hypothesis', 'evaluation_route', 'target_setting',
    'target_community', 'allowed_refinements', 'stop_reopen_conditions', 'accepted_risk_refs']) {
    if (!(key in basis) || !(key in contract) || stableStringify(Reflect.get(basis, key)) !== stableStringify(Reflect.get(contract, key))) invalid();
  }
  for (const key of ['expected_claim', 'fallback_claim', 'max_claim_strength', 'claim_ceiling', 'prohibited_claims']) {
    if (!(key in boundary) || !(key in contract) || stableStringify(Reflect.get(boundary, key)) !== stableStringify(Reflect.get(contract, key))) invalid();
  }
}

export function n7PromotionRiskFindingRefs(sourceBundle: unknown, artifactRefs: unknown) {
  if (!sourceBundle || typeof sourceBundle !== 'object' || Array.isArray(sourceBundle) || !Array.isArray(artifactRefs)) invalid();
  const raw: unknown[] = [];
  for (const list of [Reflect.get(sourceBundle, 'risk_finding_refs') ?? [], Reflect.get(sourceBundle, 'artifact_refs') ?? [], artifactRefs]) {
    if (!Array.isArray(list)) invalid();
    raw.push(...list);
  }
  const refs = raw.map(value => { if (!validRef(value)) invalid(); return value; });
  return topicSelectionRiskFindingRefs(refs);
}
