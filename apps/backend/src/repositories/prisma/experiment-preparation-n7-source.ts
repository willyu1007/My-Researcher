import type {
  PaperImplementationIntakeSnapshot,
  TopicSelectionPromotionInputSnapshot,
  TopicSelectionInputSnapshot,
  TopicSelectionResearchCheckpoint,
  TopicSelectionResearchCheckpointDecision,
} from '@prisma/client';
import { AppError } from '../../errors/app-error.js';
import { sha256Text, stableStringify } from '../../services/literature-content-processing-utils.js';
import { assertN7QuestionReviewDraft, bindN7QuestionReview, n7BoundPromotionInputHash,
  readPromotionN7QuestionReview, n7PromotionRiskFindingRefs, n7QuestionReviewSourceVersion } from '../../services/n7-question-review-binding.js';
import type { N7NativeDeferredSource } from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';
import { hashImplementationIntakeSnapshot } from '../../services/paper-implementation-intake-bootstrap-service.js';
import { toIntakeSnapshot } from './prisma-paper-implementation-repository.js';

type Intake = PaperImplementationIntakeSnapshot;
type Promotion = Pick<TopicSelectionPromotionInputSnapshot, 'titleCardId' | 'topicPackageId' | 'packageVersion' |
  'promotionInputSnapshotHash' | 'packageDraftInputSnapshotHash' | 'packageDraftInputSnapshot' |
  'topicQuestionContractRef' | 'answerabilityPlanRef'> & {
    bundleHash?: string; closureStatus?: string; packageSnapshotHash?: string;
    checkDetails?: unknown; readinessCheckRefs?: unknown; sourceBundleSnapshot?: unknown;
    artifactRefs?: unknown; sourceBundleRef?: unknown; topicPackageRef?: unknown;
  };
type Checkpoint = Pick<TopicSelectionResearchCheckpoint, 'titleCardId' | 'checkpointKind' | 'targetRefType' |
  'targetRefId' | 'targetVersionId' | 'targetSnapshotHash' | 'packetHash' | 'status' | 'requiredActionRefs'>
  & Partial<Pick<TopicSelectionResearchCheckpoint, 'policyVersionId' | 'id' | 'currentCheckpointKey' |
    'provenanceClass' | 'allowedActions' | 'decisionAuthorityRef'>>;
type FrozenPacket = Pick<TopicSelectionInputSnapshot, 'payload'>;
type Decision = Pick<TopicSelectionResearchCheckpointDecision, 'decision' | 'confirmedSnapshotHash'> & Partial<Pick<TopicSelectionResearchCheckpointDecision,
  'id' | 'researchCheckpointId' | 'titleCardId' | 'checkpointKind' | 'actorType' | 'actorId'>>
  & { reviewPayload?: unknown; requiredActionRefs?: unknown };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isText);
}

function invalidSource(): never {
  throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Preparation requires a current confirmed N7 source.', {
    reason_code: 'PREPARATION_N7_SOURCE_INVALID',
  });
}

export function resolvePreparationN7Source(
  intake: Intake, promotion: Promotion | null, checkpoint: Checkpoint | null, decision: Decision | null, frozen: FrozenPacket | null,
): N7NativeDeferredSource & { package_draft_snapshot_hash: string } {
  if (!promotion || !checkpoint || !decision || !frozen
    || hashImplementationIntakeSnapshot(toIntakeSnapshot(intake)) !== intake.intakeSnapshotHash
    || intake.sourceStatus !== 'active' || promotion.titleCardId !== intake.titleCardId
    || promotion.topicPackageId !== intake.topicPackageId || promotion.packageVersion !== intake.packageVersion
    || promotion.promotionInputSnapshotHash !== intake.promotionInputSnapshotHash
    || sha256Text(stableStringify(promotion.packageDraftInputSnapshot)) !== promotion.packageDraftInputSnapshotHash) invalidSource();

  const ref = promotion.topicQuestionContractRef;
  const planRef = promotion.answerabilityPlanRef;
  const draft = promotion.packageDraftInputSnapshot;
  if (!isRecord(ref) || ref.ref_type !== 'topic_question_contract' || ref.title_card_id !== intake.titleCardId
    || !isText(ref.ref_id) || !isText(ref.version_id)
    || !Array.isArray(intake.sourceRefs) || !intake.sourceRefs.some((source) =>
      isRecord(source) && source.ref_type === ref.ref_type && source.ref_id === ref.ref_id
      && source.title_card_id === ref.title_card_id && source.version_id === ref.version_id)
    || checkpoint.titleCardId !== intake.titleCardId || checkpoint.checkpointKind !== 'question_contract'
    || checkpoint.targetRefType !== ref.ref_type || checkpoint.targetRefId !== ref.ref_id
    || checkpoint.targetVersionId !== ref.version_id || checkpoint.status !== 'decided'
    || !Array.isArray(checkpoint.requiredActionRefs) || checkpoint.requiredActionRefs.length !== 0
    || decision.decision !== 'advance' || !isText(checkpoint.targetSnapshotHash)
    || decision.confirmedSnapshotHash !== checkpoint.targetSnapshotHash
    || !isRecord(draft) || !isRecord(draft.question_contract) || !isRecord(draft.answerability_plan)
    || !isRecord(planRef) || planRef.ref_type !== 'topic_question_answerability_plan'
    || !isText(planRef.ref_id) || planRef.title_card_id !== intake.titleCardId) invalidSource();

  const packet = frozen.payload;
  if (!isRecord(packet) || !isRecord(packet.packet_payload)
    || sha256Text(stableStringify(packet)) !== checkpoint.packetHash
    || sha256Text(stableStringify(packet.packet_payload)) !== checkpoint.targetSnapshotHash
    || !Array.isArray(packet.source_refs) || !packet.source_refs.some((source) =>
      isRecord(source) && source.ref_type === planRef.ref_type && source.ref_id === planRef.ref_id
      && source.title_card_id === planRef.title_card_id)) invalidSource();
  const evaluation = packet.packet_payload.evaluation_design;
  const contract = draft.question_contract;
  const plan = draft.answerability_plan;
  if (contract.topic_question_contract_id !== ref.ref_id || contract.version !== ref.version_id
    || contract.title_card_id !== intake.titleCardId || !isText(contract.topic_question_id)
    || plan.topic_question_answerability_plan_id !== planRef.ref_id || plan.topic_question_contract_id !== ref.ref_id
    || plan.title_card_id !== intake.titleCardId || plan.topic_question_id !== contract.topic_question_id
    || !isTextList(plan.open_dependencies) || !isTextList(plan.known_gaps)
    || !isTextList(plan.dependency_risks) || !isTextList(intake.earlyCheckObligations)
    || !isRecord(evaluation)
    || stableStringify(evaluation.open_dependencies) !== stableStringify(plan.open_dependencies)
    || stableStringify(evaluation.known_gaps) !== stableStringify(plan.known_gaps)) invalidSource();

  const base = {
    contract: { ref_id: ref.ref_id, version_id: ref.version_id },
    confirmed_snapshot_hash: checkpoint.targetSnapshotHash,
    promotion_snapshot_hash: promotion.promotionInputSnapshotHash,
    package_draft_snapshot_hash: promotion.packageDraftInputSnapshotHash,
    answerability_plan_id: planRef.ref_id,
    deferred: {
      open_dependencies: plan.open_dependencies,
      known_gaps: plan.known_gaps,
      dependency_risks: plan.dependency_risks,
      early_check_obligations: intake.earlyCheckObligations,
    },
  };
  try {
    const pinned = readPromotionN7QuestionReview(promotion.checkDetails);
    const policies = [checkpoint.policyVersionId, packet.policy_version_id, packet.packet_payload.policy_version_id];
    const versioned = n7QuestionReviewSourceVersion({ checkpoint_policy: checkpoint.policyVersionId,
      packet_policy: packet.policy_version_id, packet_payload: packet.packet_payload, review_payload: decision.reviewPayload }) === 'v2';
    if (!versioned) {
      if (pinned) invalidSource();
      return base;
    }
    if (!pinned || policies.some(policy => policy !== 'topic-selection-question-contract@v2')
      || !isText(checkpoint.id) || checkpoint.currentCheckpointKey !== `${intake.titleCardId}:question_contract`
      || checkpoint.provenanceClass !== 'native' || !checkpoint.allowedActions?.includes('advance')
      || !isText(decision.id) || !isText(decision.researchCheckpointId) || !isText(decision.titleCardId)
      || decision.checkpointKind !== 'question_contract' || !isText(decision.actorType) || !isText(decision.actorId)
      || !Array.isArray(decision.requiredActionRefs) || decision.requiredActionRefs.length !== 0) invalidSource();
    const binding = bindN7QuestionReview({ title_card_id: intake.titleCardId, checkpoint_id: checkpoint.id,
      contract_ref: { ref_type: 'topic_question_contract', ref_id: ref.ref_id, title_card_id: intake.titleCardId, version_id: ref.version_id },
      confirmed_snapshot_hash: checkpoint.targetSnapshotHash, policy_version_id: checkpoint.policyVersionId,
      decision_id: decision.id, decision_checkpoint_id: decision.researchCheckpointId, decision_title_card_id: decision.titleCardId,
      actor_type: decision.actorType, actor_id: decision.actorId, decision: decision.decision,
      decision_authority_ref: checkpoint.decisionAuthorityRef, review_payload: decision.reviewPayload, packet_payload: packet.packet_payload });
    if (stableStringify(pinned) !== stableStringify(binding)) invalidSource();
    assertN7QuestionReviewDraft(packet.packet_payload, contract, plan);
    if (!isText(promotion.bundleHash) || !isText(promotion.closureStatus) || !isText(promotion.packageSnapshotHash)
      || !Array.isArray(promotion.readinessCheckRefs)
      || !isRecord(promotion.sourceBundleRef) || !isRecord(promotion.topicPackageRef)) invalidSource();
    const promotionHash = n7BoundPromotionInputHash({ bundle_hash: promotion.bundleHash, closure_status: promotion.closureStatus,
      package_draft_input_snapshot_hash: promotion.packageDraftInputSnapshotHash, package_snapshot_hash: promotion.packageSnapshotHash,
      readiness_check_refs: promotion.readinessCheckRefs,
      risk_finding_refs: n7PromotionRiskFindingRefs(promotion.sourceBundleSnapshot, promotion.artifactRefs),
      source_bundle_ref: promotion.sourceBundleRef, topic_package_ref: promotion.topicPackageRef,
      check_details: promotion.checkDetails });
    if (promotionHash !== promotion.promotionInputSnapshotHash) invalidSource();
    return { ...base, schema_version: 'n7_native_deferred_source@v2' as const, question_review: binding } satisfies N7NativeDeferredSource;
  } catch (error) {
    if (error instanceof AppError) invalidSource();
    throw error;
  }
}
