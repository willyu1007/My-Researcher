import type {
  PaperImplementationIntakeSnapshot,
  TopicSelectionPromotionInputSnapshot,
  TopicSelectionInputSnapshot,
  TopicSelectionResearchCheckpoint,
  TopicSelectionResearchCheckpointDecision,
} from '@prisma/client';
import { AppError } from '../../errors/app-error.js';
import { sha256Text, stableStringify } from '../../services/literature-content-processing-utils.js';

type Intake = Pick<PaperImplementationIntakeSnapshot, 'titleCardId' | 'topicPackageId' | 'packageVersion' |
  'sourceStatus' | 'promotionInputSnapshotHash' | 'sourceRefs' | 'earlyCheckObligations'>;
type Promotion = Pick<TopicSelectionPromotionInputSnapshot, 'titleCardId' | 'topicPackageId' | 'packageVersion' |
  'promotionInputSnapshotHash' | 'packageDraftInputSnapshotHash' | 'packageDraftInputSnapshot' |
  'topicQuestionContractRef' | 'answerabilityPlanRef'>;
type Checkpoint = Pick<TopicSelectionResearchCheckpoint, 'titleCardId' | 'checkpointKind' | 'targetRefType' |
  'targetRefId' | 'targetVersionId' | 'targetSnapshotHash' | 'packetHash' | 'status' | 'requiredActionRefs'>;
type FrozenPacket = Pick<TopicSelectionInputSnapshot, 'payload'>;
type Decision = Pick<TopicSelectionResearchCheckpointDecision, 'decision' | 'confirmedSnapshotHash'>;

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
) {
  if (!promotion || !checkpoint || !decision || !frozen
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

  return {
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
}
