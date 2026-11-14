import type { ImplementationIntakeSnapshot } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-contracts';
import type { TopicSelectionFunctionalRef } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import { AppError } from '../errors/app-error.js';
import type { PaperImplementationRepository } from '../repositories/paper-implementation.repository.js';
import type { TopicSelectionPromotionInputSnapshotRecord } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-promotion-input-contracts';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';
import type { N7ReceiptSource } from '@paper-engineering-assistant/shared/research-lifecycle/n7-action-receipt-contracts';
import type { TopicSelectionResearchCheckpointRepository } from '../repositories/topic-selection-research-checkpoint.repository.js';
import type { TopicSelectionResearchCheckpointService } from './topic-selection-research-checkpoint-service.js';
import type { TopicSelectionResearchCheckpointPacket } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-research-checkpoint-contracts';
import type { N7DeferredCatalogue } from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';
import { createN7DeferredCatalogue } from './n7-deferred-obligation-service.js';
import { hashImplementationIntakeSnapshot } from './paper-implementation-intake-bootstrap-service.js';
import { assertN7QuestionReviewDraft, n7BoundPromotionInputHash, readPromotionN7QuestionReview, n7QuestionReviewSourceVersion } from './n7-question-review-binding.js';
import type { N7QuestionReviewBindingV2 } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-research-checkpoint-contracts';

interface FrozenTopicScope {
  promotion_input_snapshot_id: string;
  promotion_input_snapshot_hash: string;
  title_card_id: string;
  topic_package_id: string;
  package_version: string;
  contract_ref: TopicSelectionFunctionalRef;
  prohibited_claims: string[];
}

type FrozenQuestionContract = TopicSelectionPromotionInputSnapshotRecord['package_draft_input_snapshot']['question_contract'];
type FrozenAnswerabilityPlan = TopicSelectionPromotionInputSnapshotRecord['package_draft_input_snapshot']['answerability_plan'];
export interface PaperImplementationTopicScopeReader {
  getPromotionInputSnapshot(id: string): Promise<Pick<TopicSelectionPromotionInputSnapshotRecord,
    'promotion_input_snapshot_id' | 'promotion_input_snapshot_hash' | 'title_card_id' | 'topic_package_id' | 'package_version' | 'topic_question_contract_ref'> & {
      package_draft_input_snapshot_hash?: string;
      check_details?: unknown; bundle_hash?: string; closure_status?: string; package_snapshot_hash?: string;
      readiness_check_refs?: unknown; risk_finding_refs?: unknown; source_bundle_ref?: unknown; topic_package_ref?: unknown;
      package_draft_input_snapshot: {
        question_contract: Pick<FrozenQuestionContract, 'topic_question_contract_id' | 'prohibited_claims'>;
        answerability_plan?: Pick<FrozenAnswerabilityPlan, 'topic_question_answerability_plan_id' | 'topic_question_contract_id'
          | 'title_card_id' | 'open_dependencies' | 'known_gaps' | 'dependency_risks'>;
      };
    }>;
}

function resolveDeferredCatalogue(
  source: Awaited<ReturnType<PaperImplementationTopicScopeReader['getPromotionInputSnapshot']>>,
  packet: TopicSelectionResearchCheckpointPacket, intake: ImplementationIntakeSnapshot, n7Source: N7ReceiptSource,
  questionReview?: N7QuestionReviewBindingV2 | null,
): { catalogue: N7DeferredCatalogue | null; reason: string | null } {
  const plan = source.package_draft_input_snapshot.answerability_plan;
  if (!plan) return { catalogue: null, reason: 'N7_DEFERRED_SOURCE_UNAVAILABLE' };
  const frozenEvaluation = packet.packet_payload.evaluation_design;
  if (plan.topic_question_contract_id !== n7Source.contract.ref_id || plan.title_card_id !== intake.title_card_id
    || sha256Text(stableStringify(source.package_draft_input_snapshot)) !== source.package_draft_input_snapshot_hash
    || hashImplementationIntakeSnapshot(intake) !== intake.intake_snapshot_hash
    || !packet.source_refs.some((item) => item.ref_type === 'topic_question_answerability_plan'
      && item.ref_id === plan.topic_question_answerability_plan_id && item.title_card_id === intake.title_card_id)
    || !frozenEvaluation || typeof frozenEvaluation !== 'object' || Array.isArray(frozenEvaluation)
    || !('open_dependencies' in frozenEvaluation) || !('known_gaps' in frozenEvaluation)
    || stableStringify(frozenEvaluation.open_dependencies) !== stableStringify(plan.open_dependencies)
    || stableStringify(frozenEvaluation.known_gaps) !== stableStringify(plan.known_gaps)) {
    return { catalogue: null, reason: 'N7_DEFERRED_SOURCE_INVALID' };
  }
  try {
    return { catalogue: createN7DeferredCatalogue({ ...n7Source,
      ...(questionReview ? { schema_version: 'n7_native_deferred_source@v2', question_review: questionReview } : {}),
      promotion_snapshot_hash: source.promotion_input_snapshot_hash, answerability_plan_id: plan.topic_question_answerability_plan_id,
      deferred: { open_dependencies: plan.open_dependencies, known_gaps: plan.known_gaps,
        dependency_risks: plan.dependency_risks, early_check_obligations: intake.early_check_obligations } }), reason: null };
  } catch (error) {
    if (!(error instanceof AppError) || error.details?.reason_code !== 'N7_DEFERRED_SOURCE_INVALID') throw error;
    return { catalogue: null, reason: 'N7_DEFERRED_SOURCE_INVALID' };
  }
}

/** A derived consumer view; the admitted intake and its hashes remain immutable. */
export function resolvePaperImplementationTopicContext(
  intake: ImplementationIntakeSnapshot,
  source: FrozenTopicScope,
) {
  if (
    intake.promotion_input_snapshot_id !== source.promotion_input_snapshot_id
    || intake.promotion_input_snapshot_hash !== source.promotion_input_snapshot_hash
    || intake.title_card_id !== source.title_card_id
    || intake.topic_package_id !== source.topic_package_id
    || intake.package_version !== source.package_version
    || source.contract_ref.title_card_id !== intake.title_card_id
    || !intake.source_refs.some((ref) =>
      ref.ref_id === source.contract_ref.ref_id
      && ref.ref_type === source.contract_ref.ref_type
      && (ref.title_card_id ?? null) === (source.contract_ref.title_card_id ?? null)
      && (ref.version_id ?? null) === (source.contract_ref.version_id ?? null))
  ) throw new AppError(409, 'VERSION_CONFLICT', 'Frozen topic scope lineage does not match the admitted intake.');
  const workingCopy = structuredClone(intake.working_copy_payload);
  const restored = source.prohibited_claims.filter((claim) => !workingCopy.prohibited_claims.includes(claim));
  workingCopy.prohibited_claims = [...new Set([...workingCopy.prohibited_claims, ...source.prohibited_claims])];
  return {
    implementation_project_id: intake.implementation_project_id,
    intake_snapshot_id: intake.intake_snapshot_id,
    promotion_input_snapshot_id: source.promotion_input_snapshot_id,
    promotion_input_snapshot_hash: source.promotion_input_snapshot_hash,
    intake_working_copy_payload_hash: intake.working_copy_payload_hash,
    source_contract_ref: source.contract_ref,
    resolution_mode: 'frozen_question_contract' as const,
    restored_prohibited_claims: restored,
    working_copy_payload: workingCopy,
    working_copy_payload_hash: sha256Text(stableStringify(workingCopy)),
  };
}

export class PaperImplementationTopicContextService {
  constructor(private readonly options: {
    projectRepository: Pick<PaperImplementationRepository, 'findProjectById' | 'findIntakeSnapshotByProjectId'>;
    promotionInput: PaperImplementationTopicScopeReader;
    checkpoints?: Pick<TopicSelectionResearchCheckpointRepository, 'findCurrentCheckpoint'>;
    checkpointControl?: Pick<TopicSelectionResearchCheckpointService, 'getPacket'> & Partial<Pick<TopicSelectionResearchCheckpointService, 'getQuestionReviewBinding'>>;
  }) {}

  async getConfirmedN7ReceiptSource(implementationProjectId: string): Promise<N7ReceiptSource> {
    const context = await this.get(implementationProjectId);
    if (!context.n7_receipt_source) throw new AppError(409, 'GATE_CONSTRAINT_FAILED',
      'A current confirmed N7 receipt source is required.', { reason_code: context.n7_receipt_source_reason_code });
    return context.n7_receipt_source;
  }

  async getConfirmedN7DeferredCatalogue(implementationProjectId: string): Promise<N7DeferredCatalogue> {
    const context = await this.get(implementationProjectId);
    if (!context.n7_deferred_catalogue) throw new AppError(409, 'GATE_CONSTRAINT_FAILED',
      'A current frozen native N7 catalogue is required.', { reason_code: context.n7_deferred_catalogue_reason_code });
    return context.n7_deferred_catalogue;
  }

  async get(implementationProjectId: string) {
    const project = await this.options.projectRepository.findProjectById(implementationProjectId);
    const intake = await this.options.projectRepository.findIntakeSnapshotByProjectId(implementationProjectId);
    if (!project || !intake) throw new AppError(404, 'NOT_FOUND', 'Implementation intake not found.');
    if (
      project.intake_snapshot_id !== intake.intake_snapshot_id
      || project.paper_project_bridge_id !== intake.paper_project_bridge_id
      || project.bridge_payload_hash !== intake.bridge_payload_hash
      || project.title_card_id !== intake.title_card_id
      || project.lifecycle_status !== 'active'
      || project.source_status !== 'active'
      || project.freshness_status !== 'fresh'
      || intake.source_status !== 'active'
    ) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Topic context requires a fresh, correctly bound implementation intake.');
    const source = await this.options.promotionInput.getPromotionInputSnapshot(intake.promotion_input_snapshot_id);
    if (source.topic_question_contract_ref.ref_id !== source.package_draft_input_snapshot.question_contract.topic_question_contract_id) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Frozen question contract lineage does not match its source ref.');
    }
    const context = resolvePaperImplementationTopicContext(intake, {
      promotion_input_snapshot_id: source.promotion_input_snapshot_id,
      promotion_input_snapshot_hash: source.promotion_input_snapshot_hash,
      title_card_id: source.title_card_id,
      topic_package_id: source.topic_package_id,
      package_version: source.package_version,
      contract_ref: source.topic_question_contract_ref,
      prohibited_claims: source.package_draft_input_snapshot.question_contract.prohibited_claims,
    });
    let n7Source: N7ReceiptSource | null = null;
    let sourceReason: string | null = 'N7_CONFIRMED_SOURCE_MISSING';
    let catalogue: N7DeferredCatalogue | null = null;
    let catalogueReason: string | null = 'N7_DEFERRED_SOURCE_UNAVAILABLE';
    if (this.options.checkpoints && this.options.checkpointControl) {
      const checkpoint = await this.options.checkpoints.findCurrentCheckpoint(intake.title_card_id, 'question_contract');
      if (checkpoint) {
        let packet: TopicSelectionResearchCheckpointPacket;
        try {
          packet = await this.options.checkpointControl.getPacket(checkpoint.research_checkpoint_id);
        } catch (error) {
          if (!(error instanceof AppError) || (error.errorCode !== 'VERSION_CONFLICT' && error.errorCode !== 'NOT_FOUND')) throw error;
          return { ...context, n7_receipt_source: null, n7_receipt_source_reason_code: 'N7_SOURCE_DRIFT',
            n7_deferred_catalogue: null, n7_deferred_catalogue_reason_code: 'N7_SOURCE_DRIFT' };
        }
        const ref = source.topic_question_contract_ref;
        if (checkpoint.status !== 'decided' || checkpoint.target_ref.ref_type !== 'topic_question_contract'
          || checkpoint.target_ref.ref_id !== ref.ref_id || checkpoint.target_ref.version_id !== ref.version_id
          || checkpoint.title_card_id !== intake.title_card_id || !ref.version_id
          || packet.decision?.decision !== 'advance'
          || packet.required_action_refs.length !== 0 || !packet.allowed_actions.includes('advance')
          || packet.target_snapshot_hash !== checkpoint.target_snapshot_hash
          || packet.decision.confirmed_snapshot_hash !== checkpoint.target_snapshot_hash
          || sha256Text(stableStringify(packet.packet_payload)) !== checkpoint.target_snapshot_hash) {
          sourceReason = 'N7_SOURCE_DRIFT';
        } else {
          const latest = await this.options.checkpoints.findCurrentCheckpoint(intake.title_card_id, 'question_contract');
          if (latest?.research_checkpoint_id !== checkpoint.research_checkpoint_id || latest.status !== 'decided'
            || latest.target_snapshot_hash !== checkpoint.target_snapshot_hash) {
            sourceReason = 'N7_SOURCE_DRIFT';
          } else {
            let questionReview: N7QuestionReviewBindingV2 | null = null;
            try {
              const pinned = readPromotionN7QuestionReview(source.check_details);
              const ownerBinding = await this.options.checkpointControl.getQuestionReviewBinding?.(intake.title_card_id, ref) ?? null;
              if (n7QuestionReviewSourceVersion({ checkpoint_policy: checkpoint.policy_version_id,
                packet_payload: packet.packet_payload, review_payload: packet.decision?.review_payload }) === 'v2') {
                questionReview = ownerBinding;
                if (!questionReview || stableStringify(pinned) !== stableStringify(questionReview)
                  || !source.bundle_hash || !source.closure_status || !source.package_snapshot_hash
                  || !source.package_draft_input_snapshot_hash || !Array.isArray(source.readiness_check_refs)
                  || !Array.isArray(source.risk_finding_refs) || !source.source_bundle_ref || !source.topic_package_ref
                  || n7BoundPromotionInputHash({ bundle_hash: source.bundle_hash, closure_status: source.closure_status,
                    package_draft_input_snapshot_hash: source.package_draft_input_snapshot_hash, package_snapshot_hash: source.package_snapshot_hash,
                    readiness_check_refs: source.readiness_check_refs, risk_finding_refs: source.risk_finding_refs,
                    source_bundle_ref: source.source_bundle_ref, topic_package_ref: source.topic_package_ref,
                    check_details: source.check_details }) !== source.promotion_input_snapshot_hash) {
                  throw new AppError(409, 'VERSION_CONFLICT', 'Frozen N7 promotion review has drifted.');
                }
                assertN7QuestionReviewDraft(packet.packet_payload, source.package_draft_input_snapshot.question_contract,
                  source.package_draft_input_snapshot.answerability_plan);
              } else if (ownerBinding || pinned || (checkpoint.policy_version_id?.startsWith('topic-selection-question-contract@')
                && checkpoint.policy_version_id !== 'topic-selection-question-contract@v1')) {
                throw new AppError(409, 'VERSION_CONFLICT', 'N7 review policy does not match the frozen promotion.');
              }
            } catch (error) {
              if (!(error instanceof AppError)) throw error;
              return { ...context, n7_receipt_source: null, n7_receipt_source_reason_code: 'N7_QUESTION_REVIEW_BINDING_INVALID',
                n7_deferred_catalogue: null, n7_deferred_catalogue_reason_code: 'N7_QUESTION_REVIEW_BINDING_INVALID' };
            }
            n7Source = { contract: { ref_id: ref.ref_id, version_id: ref.version_id },
              confirmed_snapshot_hash: checkpoint.target_snapshot_hash };
            sourceReason = null;
            const deferred = resolveDeferredCatalogue(source, packet, intake, n7Source, questionReview);
            catalogue = deferred.catalogue;
            catalogueReason = deferred.reason;
            if (questionReview && !catalogue) { n7Source = null; sourceReason = catalogueReason; }
          }
        }
      }
    }
    return { ...context, n7_receipt_source: n7Source, n7_receipt_source_reason_code: sourceReason,
      n7_deferred_catalogue: catalogue, n7_deferred_catalogue_reason_code: sourceReason ?? catalogueReason };
  }
}
