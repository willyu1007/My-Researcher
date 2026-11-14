import { Ajv } from 'ajv';
import {
  TOPIC_SELECTION_QUESTION_CONTRACT_POLICY_V2,
  TOPIC_SELECTION_QUESTION_REVIEW_VERSION_V2,
  TOPIC_SELECTION_QUESTION_DEFERRED_FIELDS,
  topicSelectionTopicQuestionReviewPayloadV2Schema,
  type TopicSelectionTopicQuestionReviewPayloadV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-research-checkpoint-contracts';
import { N7_DEFERRED_ACTION_POLICIES } from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';
import { AppError } from '../errors/app-error.js';
import type { MaterializeResearchCheckpointInput } from './topic-selection-research-checkpoint-service.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';

const validateReview = new Ajv({ strict: false, removeAdditional: false, coerceTypes: false })
  .compile<TopicSelectionTopicQuestionReviewPayloadV2>(topicSelectionTopicQuestionReviewPayloadV2Schema);
export const N7_QUESTION_REVIEW_CHECKS = ['relation_testability_reviewed', 'proxy_operationalized', 'confounds_reviewed',
  'falsification_reviewed', 'claim_ceiling_reviewed', 'objections_reviewed', 'deferred_obligations_reviewed'] as const;
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function textList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string' && item.trim().length > 0);
}
function invalidSource(message: string): never {
  throw new AppError(409, 'VERSION_CONFLICT', message, { reason_code: 'N7_V2_REVIEW_SOURCE_INVALID' });
}

/** Pure review readiness: neither an execution receipt nor authority to advance N7. */
export function evaluatePreparedQuestionReviewV2(prepared: MaterializeResearchCheckpointInput, value: unknown) {
  const packet = prepared.packet_payload;
  if (prepared.checkpoint_kind !== 'question_contract'
    || prepared.policy_version_id !== TOPIC_SELECTION_QUESTION_CONTRACT_POLICY_V2
    || packet?.policy_version_id !== prepared.policy_version_id
    || packet.schema_version !== 'topic-selection-question-contract-packet@v2'
    || packet.review_version !== TOPIC_SELECTION_QUESTION_REVIEW_VERSION_V2
    || packet.support_scope !== 'phase8_a'
    || (packet.review_release_status !== 'pairing_pending' && packet.review_release_status !== 'action_review_required')) {
    invalidSource('Question review version or policy does not match the prepared v2 snapshot.');
  }
  if (sha256Text(stableStringify(packet)) !== prepared.target_snapshot_hash) {
    invalidSource('Prepared question snapshot has drifted.');
  }
  if (stableStringify(prepared.target_ref) !== stableStringify(packet.topic_question_contract_ref)
    || prepared.target_ref.title_card_id !== prepared.title_card_id) {
    invalidSource('Prepared question identifies a different frozen source target.');
  }
  const source = packet.deferred_source;
  const plan = packet.answerability_plan;
  if (!isRecord(source) || !isRecord(plan) || !textList(packet.policy_issue_codes)) {
    invalidSource('Prepared question has no complete frozen source.');
  }
  for (const field of TOPIC_SELECTION_QUESTION_DEFERRED_FIELDS) {
    if (stableStringify(source[field]) !== stableStringify(plan[field])) invalidSource('Deferred items do not match the frozen source plan.');
  }
  const review = evaluateQuestionReviewIntentsV2(source, value);
  const issueCodes = [...new Set([...packet.policy_issue_codes, ...review.issue_codes])];
  return { ...review, review_ready: issueCodes.length === 0, issue_codes: issueCodes,
    confirmed_snapshot_hash: prepared.target_snapshot_hash,
    review_hash: questionReviewHashV2(prepared.target_snapshot_hash, review.review_payload),
    admission: packet.review_release_status === 'pairing_pending' ? 'blocked' as const : 'requires_owner_confirmation' as const,
    reason_code: packet.review_release_status === 'pairing_pending' ? 'N7_V2_PAIRING_PENDING' as const : 'N7_V2_ACTION_REVIEW_REQUIRED' as const };
}

export function questionReviewHashV2(confirmed_snapshot_hash: string, review_payload: unknown): string {
  return sha256Text(stableStringify({ policy_version_id: TOPIC_SELECTION_QUESTION_CONTRACT_POLICY_V2,
    confirmed_snapshot_hash, review_payload }));
}

export function evaluateQuestionReviewIntentsV2(source: unknown, value: unknown) {
  if (!validateReview(value)) {
    throw new AppError(400, 'INVALID_PAYLOAD', 'Question v2 Human review schema is invalid.', {
      reason_code: 'N7_V2_REVIEW_INVALID',
    });
  }
  if (!isRecord(source)) invalidSource('Question deferred source is missing.');
  const expected = TOPIC_SELECTION_QUESTION_DEFERRED_FIELDS.flatMap(source_field => {
    const items = source[source_field];
    if (!textList(items)) {
      invalidSource('Deferred items do not match the frozen source plan.');
    }
    return items.map((exact_text, source_index) => ({ source_field, source_index, exact_text }));
  });
  const expectedByKey = new Map(expected.map(item => [`${item.source_field}:${item.source_index}`, item]));
  const seen = new Set<string>();
  const deferredSpecifications = value.deferred_item_reviews.flatMap(item => {
    const key = `${item.source_field}:${item.source_index}`;
    if (seen.has(key)) invalidSource('Question review contains a duplicate deferred occurrence.');
    seen.add(key);
    if (expectedByKey.get(key)?.exact_text !== item.exact_text) {
      invalidSource('Question deferred review does not match the frozen source occurrence.');
    }
    if (item.disposition !== 'deferred_spec') return [];
    const bindingKeys = new Set<string>();
    return item.bindings.map(binding => {
      const bindingKey = `${binding.category}:${binding.action}`;
      if (bindingKeys.has(bindingKey)) invalidSource('Question review contains a duplicate action binding.');
      bindingKeys.add(bindingKey);
      const policy = N7_DEFERRED_ACTION_POLICIES[binding.action];
      return { source_field: item.source_field, source_index: item.source_index, exact_text: item.exact_text,
        ...binding, owner: policy.owner, deadline: policy.deadline };
    });
  });
  const unresolved = value.deferred_item_reviews.some(item => item.disposition === 'unresolved');
  const issueCodes = [
    ...(!N7_QUESTION_REVIEW_CHECKS.every(check => value[check]) ? ['N7_HUMAN_REVIEW_INCOMPLETE'] : []),
    ...(seen.size !== expected.length ? ['N7_DEFERRED_REVIEW_INCOMPLETE'] : []),
    ...(unresolved ? ['N7_DEFERRED_ITEM_UNRESOLVED'] : []),
  ];
  return { review_ready: issueCodes.length === 0, issue_codes: issueCodes,
    review_payload: structuredClone(value), deferred_item_reviews: structuredClone(value.deferred_item_reviews),
    deferred_specifications: deferredSpecifications };
}
