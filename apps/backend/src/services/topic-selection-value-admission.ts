import { Ajv } from 'ajv';
import {
  TOPIC_SELECTION_VALUE_ADMISSION_POLICY_V2, TOPIC_SELECTION_MATERIALITY_POLICY_V2,
  TOPIC_SELECTION_VALUE_DRAFT_V2, topicSelectionAssessTopicValueLlmOutputSchema,
  topicSelectionValueAssessmentDraftV2Schema, n8ValueAdmissionProjectionV2Schema, n8ValueAdmissionBindingV2Schema,
  type TopicSelectionAssessTopicValueLlmOutput, type TopicSelectionValueAssessmentDraftV2,
  type TopicSelectionValueRiskSourceReview, type N8ValueAdmissionProjectionV2, type N8ValueAdmissionBindingV2,
  type TopicSelectionTopicValueAssessmentRecord, type TopicSelectionValueReasoningMemoRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-value-assessment-contracts';
import type { N7QuestionReviewBindingV2 } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-research-checkpoint-contracts';
import type { TopicSelectionFunctionalRef, TopicSelectionInputSnapshotRecord } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import { AppError } from '../errors/app-error.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';
import { assertN7ReviewActionAvailable } from './n7-question-review-binding.js';

const ajv = new Ajv({ strict: false, coerceTypes: false, removeAdditional: false });
const legacyDraft = ajv.compile<TopicSelectionAssessTopicValueLlmOutput>(topicSelectionAssessTopicValueLlmOutputSchema);
const v2Draft = ajv.compile<TopicSelectionValueAssessmentDraftV2>(topicSelectionValueAssessmentDraftV2Schema);
const projectionShape = ajv.compile<N8ValueAdmissionProjectionV2>(n8ValueAdmissionProjectionV2Schema);
const bindingShape = ajv.compile<N8ValueAdmissionBindingV2>(n8ValueAdmissionBindingV2Schema);
const hash = (value: unknown) => sha256Text(stableStringify(value));
const refKey = (ref: TopicSelectionFunctionalRef) => stableStringify([ref.ref_type, ref.ref_id, ref.title_card_id ?? null, ref.version_id ?? null]);
function invalid(message: string): never {
  throw new AppError(409, 'GATE_CONSTRAINT_FAILED', message, { reason_code: 'N8_VALUE_SOURCE_INVALID' });
}

/** Strict historical/current readers; a reserved v2 field can never fall back to v1. */
export function readTopicValueAssessmentDraft(contract: string, value: unknown) {
  if (contract === 'TopicValueAssessmentDraft@v1' && legacyDraft(value)) return { version: 'legacy' as const, draft: value };
  if (contract === TOPIC_SELECTION_VALUE_DRAFT_V2 && v2Draft(value)) return { version: 'v2' as const, draft: value };
  return invalid('Value draft contract, version or strict payload is invalid.');
}

export function valueRiskOccurrences(draft: TopicSelectionAssessTopicValueLlmOutput) {
  const fields = [
    ['risk_notes', draft.risk_notes], ['reviewer_objections', draft.reviewer_objections],
    ['reasoning_memo.reviewer_risks', draft.reasoning_memo.reviewer_risks],
    ['reasoning_memo.top_objections', draft.reasoning_memo.top_objections],
  ] as const;
  return [
    ...fields.flatMap(([source_field, items]) => items.map((exact_text, source_index) =>
      ({ source_field, source_index, exact_text, gate: null }))),
    ...draft.hard_gates.flatMap((gate, source_index) => gate.verdict === 'pass' ? [] :
      [{ source_field: 'hard_gates' as const, source_index, exact_text: gate.rationale, gate }]),
  ];
}

/** Validates attribution and existing deterministic constraints, never scientific truth or risk acceptance. */
export function validateValueRiskSources(draft: TopicSelectionValueAssessmentDraftV2, input: {
  n7_review: N7QuestionReviewBindingV2; admissible_refs: TopicSelectionFunctionalRef[];
}): TopicSelectionValueRiskSourceReview[] {
  if (!v2Draft(draft)) invalid('Value risk source review has an invalid strict shape.');
  assertN7ReviewActionAvailable({ question_review: input.n7_review });
  const sources = valueRiskOccurrences(draft);
  if (sources.length !== draft.risk_source_reviews.length) invalid('Every value risk source occurrence requires one review.');
  const known = new Set(input.admissible_refs.map(refKey));
  const seen = new Set<string>();
  if (draft.blocker_refs.some(ref => !draft.risk_source_reviews.some(item => item.classification === 'current_blocker'
    && item.refs.some(candidate => refKey(candidate) === refKey(ref))))) {
    invalid('A current blocker reference cannot be omitted or relabelled in the source reviews.');
  }
  for (const item of draft.risk_source_reviews) {
    const key = `${item.source_field}:${item.source_index}`;
    const source = sources.find(row => row.source_field === item.source_field && row.source_index === item.source_index);
    if (seen.has(key) || !source || source.exact_text !== item.exact_text) invalid('Value risk source coordinates or exact text drifted.');
    seen.add(key);
    if (item.refs.some(ref => !known.has(refKey(ref)))) invalid('Value risk source cites an unknown frozen reference.');
    if ((item.classification === 'material_risk' || item.classification === 'current_blocker') && item.refs.length === 0) {
      invalid('Material risks and current blockers require their own supporting references.');
    }
    if (source.gate?.verdict === 'pass_with_risk' && item.classification !== 'material_risk') {
      invalid('A pass-with-risk gate cannot be relabelled as an unknown or deferred specification.');
    }
    if (source.gate?.verdict === 'fail' && source.gate.severity === 'blocking' && item.classification !== 'current_blocker') {
      invalid('A blocking gate requires a current-blocker source review.');
    }
    if (item.classification === 'current_blocker') {
      const backed = draft.blocker_refs.some(ref => item.refs.some(candidate => refKey(candidate) === refKey(ref)))
        || draft.hard_gates.some(gate => gate.verdict === 'fail' && gate.severity === 'blocking'
          && gate.refs.some(ref => item.refs.some(candidate => refKey(candidate) === refKey(ref))));
      if (!backed || ['ready', 'ready_with_accepted_risk'].includes(draft.readiness_status)
        || draft.recommended_disposition === 'advance_to_package') invalid('Current blocker conflicts with readiness, disposition or blocking sources.');
    }
    if (item.classification === 'deferred_spec') {
      const deferred = item.deferred_item;
      if (deferred.review_hash !== input.n7_review.review_hash || !input.n7_review.review_payload.deferred_item_reviews.some(row =>
        row.disposition === 'deferred_spec' && row.source_field === deferred.source_field
        && row.source_index === deferred.source_index && row.exact_text === deferred.exact_text)) {
        invalid('Deferred value specification does not match the exact Human-reviewed N7 intent.');
      }
    }
  }
  return structuredClone(draft.risk_source_reviews);
}

export function prepareValueAdmissionProjection(input: {
  contract_ref: TopicSelectionFunctionalRef; draft_ref: TopicSelectionFunctionalRef; draft: TopicSelectionValueAssessmentDraftV2;
  n7_review: N7QuestionReviewBindingV2; admissible_refs: TopicSelectionFunctionalRef[];
  source_hashes: Record<string, string>; prompt_identity: N8ValueAdmissionProjectionV2['prompt_identity'];
}): N8ValueAdmissionProjectionV2 {
  validateValueRiskSources(input.draft, input);
  if (refKey(input.contract_ref) !== refKey(input.n7_review.contract_ref)
    || input.draft_ref.ref_type !== 'artifact_ref' || input.draft_ref.version_id !== TOPIC_SELECTION_VALUE_DRAFT_V2
    || input.draft_ref.title_card_id !== input.contract_ref.title_card_id) invalid('Value source scope or draft contract does not match N7.');
  const projection: N8ValueAdmissionProjectionV2 = {
    schema_version: 'n8_value_admission_projection@v2', policy_version_id: TOPIC_SELECTION_VALUE_ADMISSION_POLICY_V2,
    materiality_policy_version: TOPIC_SELECTION_MATERIALITY_POLICY_V2, support_scope: 'phase8_a',
    release_status: 'pairing_pending', generation_qualified: false,
    contract_ref: input.contract_ref, draft_ref: input.draft_ref, draft_hash: hash(input.draft),
    n7_review: input.n7_review, admissible_refs: input.admissible_refs,
    source_hashes: input.source_hashes, prompt_identity: input.prompt_identity,
    risk_source_reviews_hash: hash(input.draft.risk_source_reviews),
  };
  if (!projectionShape(projection)) invalid('Value source projection shape is invalid.');
  return structuredClone(projection);
}

export function valueAdmissionBinding(projection: N8ValueAdmissionProjectionV2): N8ValueAdmissionBindingV2 {
  readValueAdmissionProjection(projection);
  return { schema_version: 'n8_value_admission_binding@v2', policy_version_id: projection.policy_version_id,
    materiality_policy_version: projection.materiality_policy_version, support_scope: projection.support_scope,
    release_status: projection.release_status, projection_hash: hash(projection) };
}

export function readValueAdmissionProjection(value: unknown): N8ValueAdmissionProjectionV2 {
  if (!projectionShape(value)) invalid('Value policy projection is unknown, mixed or malformed.');
  assertN7ReviewActionAvailable({ question_review: value.n7_review });
  if (refKey(value.contract_ref) !== refKey(value.n7_review.contract_ref)
    || value.draft_ref.ref_type !== 'artifact_ref' || value.draft_ref.version_id !== TOPIC_SELECTION_VALUE_DRAFT_V2
    || value.draft_ref.title_card_id !== value.contract_ref.title_card_id
    || value.source_hashes.admissible_refs !== hash(value.admissible_refs)) invalid('Value projection source scope or reference set drifted.');
  return structuredClone(value);
}

/** InputSnapshot is the existing durable carrier. Its full hash is never included in P or a handoff binding. */
export function readValueAdmissionPreparation(snapshot: TopicSelectionInputSnapshotRecord, draft: unknown) {
  const projection = readValueAdmissionProjection(snapshot.payload.value_admission);
  const snapshotHash = hash({ context_policy_version_id: snapshot.context_policy_version_id ?? null,
    payload: snapshot.payload, permission_refs: snapshot.permission_refs, policy_version: snapshot.policy_version ?? null,
    source_refs: snapshot.source_refs, target_ref: snapshot.target_ref });
  if (projection.release_status !== 'pairing_pending' || projection.generation_qualified
    || snapshotHash !== snapshot.snapshot_hash || snapshot.payload.schema_version !== 'n8_value_source_preparation@v2'
    || !projectionShape(projection) || snapshot.policy_version !== projection.policy_version_id
    || snapshot.payload.projection_hash !== hash(projection) || refKey(snapshot.target_ref) !== refKey(projection.contract_ref)
    || snapshot.title_card_id !== projection.contract_ref.title_card_id || snapshot.created_by !== 'system'
    || snapshot.permission_refs.length !== 0 || hash(snapshot.source_refs) !== hash([
      projection.contract_ref, projection.draft_ref, projection.n7_review.checkpoint_ref, projection.n7_review.decision_ref])
    || snapshot.input_snapshot_id !== `n8_value_source_${hash(projection)}`) invalid('Value source preparation is missing, mixed or drifted.');
  const parsed = readTopicValueAssessmentDraft(TOPIC_SELECTION_VALUE_DRAFT_V2, draft);
  if (parsed.version !== 'v2' || projection.draft_hash !== hash(parsed.draft)
    || projection.risk_source_reviews_hash !== hash(parsed.draft.risk_source_reviews)) invalid('Prepared value draft or risk sources drifted.');
  validateValueRiskSources(parsed.draft, projection);
  return { projection: structuredClone(projection), binding: valueAdmissionBinding(projection), snapshot: structuredClone(snapshot) };
}

/** A valid binding still requires its owner-frozen projection and current-source verification. */
export function assertValueAdmissionActionAvailable(binding: unknown): asserts binding is N8ValueAdmissionBindingV2 {
  if (!bindingShape(binding)) invalid('Value action binding is unknown or malformed.');
  if (binding.release_status !== 'action_review_required') {
    throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Value source preparation cannot authorize advancement before complete pairing.',
      { reason_code: 'N8_VALUE_PAIRING_PENDING' });
  }
}

export function issueValueAdmissionProjection(input: {
  prepared: N8ValueAdmissionProjectionV2; prompt_identity: N8ValueAdmissionProjectionV2['prompt_identity'];
  generation: Extract<N8ValueAdmissionProjectionV2, { generation_qualified: true }>['generation'];
}): N8ValueAdmissionProjectionV2 {
  if (input.prepared.release_status !== 'pairing_pending') invalid('Only a new verified generation can issue a value projection.');
  return readValueAdmissionProjection({ ...input.prepared, prompt_identity: input.prompt_identity,
    release_status: 'action_review_required', generation_qualified: true, generation: input.generation });
}

/** All draft-owned scientific content must match the original output, beyond the historical authority hash. */
export function assertValueBodiesMatchDraft(draft: TopicSelectionValueAssessmentDraftV2,
  assessment: TopicSelectionTopicValueAssessmentRecord, memo: TopicSelectionValueReasoningMemoRecord): void {
  const { reasoning_memo, recommended_disposition: _disposition, risk_source_reviews: _reviews, ...value } = draft;
  const actual = Object.fromEntries(Object.keys(value).map(key => [key,
    key === 'fallback_claim_if_success' ? assessment.fallback_claim_if_success ?? null : assessment[key as keyof typeof assessment]]));
  const expected = { ...value, fallback_claim_if_success: value.fallback_claim_if_success ?? null };
  const actualMemo = Object.fromEntries(Object.keys(reasoning_memo).map(key => [key, memo[key as keyof typeof memo]]));
  if (hash(actual) !== hash(expected) || hash(actualMemo) !== hash(reasoning_memo)) invalid('Value assessment or memo content drifted from the exact generated draft.');
}
