import type { ImplementationIntakeSnapshot } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-contracts';
import type { TopicSelectionFunctionalRef } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import { AppError } from '../errors/app-error.js';
import type { PaperImplementationRepository } from '../repositories/paper-implementation.repository.js';
import type { TopicSelectionPromotionInputSnapshotRecord } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-promotion-input-contracts';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';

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
export interface PaperImplementationTopicScopeReader {
  getPromotionInputSnapshot(id: string): Promise<Pick<TopicSelectionPromotionInputSnapshotRecord,
    'promotion_input_snapshot_id' | 'promotion_input_snapshot_hash' | 'title_card_id' | 'topic_package_id' | 'package_version' | 'topic_question_contract_ref'> & {
      package_draft_input_snapshot: {
        question_contract: Pick<FrozenQuestionContract, 'topic_question_contract_id' | 'prohibited_claims'>;
      };
    }>;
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
  }) {}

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
    return resolvePaperImplementationTopicContext(intake, {
      promotion_input_snapshot_id: source.promotion_input_snapshot_id,
      promotion_input_snapshot_hash: source.promotion_input_snapshot_hash,
      title_card_id: source.title_card_id,
      topic_package_id: source.topic_package_id,
      package_version: source.package_version,
      contract_ref: source.topic_question_contract_ref,
      prohibited_claims: source.package_draft_input_snapshot.question_contract.prohibited_claims,
    });
  }
}
