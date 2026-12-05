import crypto from 'node:crypto';
import {
  PAPER_WORKSPACE_LEAF_CATALOG,
  PAPER_WORKSPACE_TOTAL_LEAF_COUNT,
  type PaperWorkspaceActiveGateSummary,
  type PaperWorkspaceAuditCheckpointsSummary,
  type PaperWorkspaceDeleteEligibility,
  type PaperWorkspaceGapCandidateSummary,
  type PaperWorkspaceLeafAuthority,
  type PaperWorkspaceLeafProjection,
  type PaperWorkspaceLeafStatus,
  type PaperWorkspacePhaseProjection,
  type PaperWorkspaceProjection,
  type PaperWorkspaceRecord,
  type PaperWorkspaceSliceOptionSummary,
  type PaperWorkspaceStepProjection,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import {
  TOPIC_SELECTION_QUESTION_CONTRACT_POLICY_V2,
  type TopicSelectionResearchCheckpointPacket,
  type TopicSelectionResearchCheckpointRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-research-checkpoint-contracts';
import {
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION,
  type TopicSelectionV1bWorkflowHarnessTracePayload,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-workflow-harness-contracts';
import type { TitleCardDTO } from '@paper-engineering-assistant/shared/research-lifecycle/title-card-management-contracts';
import type { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import type { TopicSelectionV1bRunCoordinatorService } from './topic-selection-v1b-run-coordinator-service.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';
import type { PaperWorkspaceRepository } from '../repositories/paper-workspace-repository.js';
import type { TopicSelectionEvidenceMapRepository } from '../repositories/topic-selection-evidence-map.repository.js';
import type { TopicSelectionNeedValidationRepository } from '../repositories/topic-selection-need-validation.repository.js';
import type { TopicSelectionResearchCheckpointRepository } from '../repositories/topic-selection-research-checkpoint.repository.js';
import type { TopicSelectionSearchResourceRepository } from '../repositories/topic-selection-search-resource.repository.js';
import type { TopicSelectionV1bIntakeRepository } from '../repositories/topic-selection-v1b-intake.repository.js';
import type { TopicSelectionV1bResearchSliceRepository } from '../repositories/topic-selection-v1b-research-slice.repository.js';
import type { TopicSelectionV1bTopicPackageRepository } from '../repositories/topic-selection-v1b-topic-package.repository.js';
import type { TopicSelectionV1bTopicQuestionRepository } from '../repositories/topic-selection-v1b-topic-question.repository.js';
import type { TopicSelectionV1bValueAssessmentRepository } from '../repositories/topic-selection-v1b-value-assessment.repository.js';
import type { TopicSelectionV1cHumanPromotionDecisionRepository } from '../repositories/topic-selection-v1c-human-promotion-decision.repository.js';
import type { TopicSelectionV1cPaperProjectBridgeRepository } from '../repositories/topic-selection-v1c-paper-project-bridge.repository.js';
import type { TopicSelectionV1cPromotionInputRepository } from '../repositories/topic-selection-v1c-promotion-input.repository.js';
import type { TopicSelectionV1cPromotionGateRepository } from '../repositories/topic-selection-v1c-promotion-gate.repository.js';
import type { PaperImplementationRepository } from '../repositories/paper-implementation.repository.js';
import type { PaperImplementationMotiveRepository } from '../repositories/paper-implementation-motive.repository.js';
import type { PaperImplementationValidationRepository } from '../repositories/paper-implementation-validation.repository.js';
import type { PaperImplementationWorkOrderRepository } from '../repositories/paper-implementation-workorder.repository.js';
import type { PaperImplementationResultClaimDossierRepository } from '../repositories/paper-implementation-result-claim-dossier.repository.js';
import type { PaperImplementationExperimentLineageV2Repository } from '../repositories/paper-implementation-experiment-lineage-v2.repository.js';
import type { PaperImplementationHumanConfirmationRepository } from '../repositories/paper-implementation-human-confirmation.repository.js';
import type { PaperImplementationAuditCheckpointRepository } from '../repositories/paper-implementation-audit-checkpoint.repository.js';
import type { PaperImplementationTraceRepository } from '../repositories/paper-implementation-trace.repository.js';
import type {
  HumanConfirmationRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-human-confirmation-contracts';
import type {
  PaperImplementationStoredValidationCycleClosureV2,
  PaperImplementationValidationCycleClosureV2Repository,
} from '../repositories/paper-implementation-validation-cycle-closure-v2.repository.js';
import {
  humanConfirmationConsumedByDossier,
  humanConfirmationCoversRiskyResultSources,
  humanConfirmationTargetsDossier,
  isRiskyResultReviewTarget,
  type RiskyResultReviewTarget,
} from './paper-implementation-governance-gate-refs.js';
import { normalizedPaperImplementationRefType } from './paper-implementation-runtime-utils.js';
import type { ExperimentFoundationExecutionAuthorizationV2Repository } from '../repositories/experiment-foundation-execution-authorization-v2.repository.js';
import type { ExperimentFoundationExecutionV2Repository } from '../repositories/experiment-foundation-execution-v2.repository.js';
import type { ExperimentFoundationScientificValidationV2Repository } from '../repositories/experiment-foundation-scientific-validation-v2.repository.js';
import type { ExperimentPreparationRepository } from '../repositories/experiment-preparation.repository.js';
import {
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import {
  extractScientificClosureProposalWatermarkHash,
  type PaperImplementationRuntimeAdmissionCoverageSummary,
  type PaperImplementationRuntimeArtifactCoverageSummary,
  type PaperImplementationRuntimeRepository,
} from '../repositories/paper-implementation-runtime.repository.js';
import type { PaperImplementationExperimentSpineV2Repository } from '../repositories/experiment-spine-v2.repository.js';
import type { ScientificInterpretationInvocationRepository } from '../repositories/scientific-interpretation-invocation.repository.js';
import type { ExperimentFoundationRealProviderIntakeV2Service } from './experiment-foundation-real-provider-intake-v2-service.js';
import type { PaperImplementationCycleReadinessV2Service } from './paper-implementation-cycle-readiness-v2-service.js';
import {
  buildExperimentAndWritingProjection,
  selectActiveWorkspaceValidationCycleId,
} from './paper-workspace-experiment-projection.js';
import {
  buildPaperWorkspaceRuntimeSlotCoverage,
  type BuildRuntimeSlotCoverageInput,
} from './paper-workspace-runtime-slot-coverage.js';
import {
  buildPaperWorkspaceAuditCheckpointProjection,
  type PaperWorkspaceAuditCheckpointProjectionResult,
} from './paper-workspace-audit-checkpoint-projection.js';

export interface TitleCardReader {
  getTitleCard(titleCardId: string): Promise<TitleCardDTO>;
}

export interface CheckpointPacketReader {
  getPacket(checkpointId: string): Promise<TopicSelectionResearchCheckpointPacket>;
}

export interface PaperWorkspaceProjectionDeps {
  workspaceRepo: PaperWorkspaceRepository;
  titleCardReader?: TitleCardReader;
  checkpointService?: CheckpointPacketReader;
  searchResourceRepo?: TopicSelectionSearchResourceRepository;
  evidenceMapRepo?: TopicSelectionEvidenceMapRepository;
  checkpointRepo?: TopicSelectionResearchCheckpointRepository;
  needValidationRepo?: TopicSelectionNeedValidationRepository;
  v1bIntakeRepo?: TopicSelectionV1bIntakeRepository;
  v1bSliceRepo?: TopicSelectionV1bResearchSliceRepository;
  v1bQuestionRepo?: TopicSelectionV1bTopicQuestionRepository;
  v1bValueRepo?: TopicSelectionV1bValueAssessmentRepository;
  v1bPackageRepo?: TopicSelectionV1bTopicPackageRepository;
  v1bRunCoordinator?: Pick<TopicSelectionV1bRunCoordinatorService, 'getRunState' | 'inspectPendingHalt'>;
  v1cInputRepo?: Pick<TopicSelectionV1cPromotionInputRepository, 'findSnapshotByBundleId'>;
  v1cGateRepo?: TopicSelectionV1cPromotionGateRepository;
  v1cDecisionRepo?: TopicSelectionV1cHumanPromotionDecisionRepository;
  v1cBridgeRepo?: TopicSelectionV1cPaperProjectBridgeRepository;
  controlPlane?: TopicSelectionControlPlaneService;
  piRepo?: PaperImplementationRepository;
  piMotiveRepo?: PaperImplementationMotiveRepository;
  piValidationRepo?: PaperImplementationValidationRepository;
  piWorkorderRepo?: PaperImplementationWorkOrderRepository;
  piDossierRepo?: PaperImplementationResultClaimDossierRepository;
  piTraceRepo?: Pick<
    PaperImplementationTraceRepository,
    'findTraceGateResultById' | 'listClaimTracePackets' | 'listCitationCandidates'
  >;
  piHumanConfirmRepo?: Pick<PaperImplementationHumanConfirmationRepository, 'listHumanConfirmationRecords'>;
  piAuditCheckpointRepo?: Pick<PaperImplementationAuditCheckpointRepository, 'listAuditCheckpointRecords'>;
  piClosureV2Repo?: Pick<PaperImplementationValidationCycleClosureV2Repository, 'isCycleClosed'>
    & Partial<Pick<PaperImplementationValidationCycleClosureV2Repository, 'withTransaction'>>;
  piRuntimeRepo?: Partial<
    Pick<
      PaperImplementationRuntimeRepository,
      | 'listRuntimeArtifacts'
      | 'listAdmissionRecords'
      | 'listRuntimeArtifactCoverageSummaries'
      | 'listAdmissionRecordCoverageSummaries'
      | 'listResultAnalysisProposalWatermarks'
    >
  >;
  piCycleReadinessService?: Pick<PaperImplementationCycleReadinessV2Service, 'evaluate'>;
  piScientificInvocationRepo?: Partial<
    Pick<ScientificInterpretationInvocationRepository, 'listByCycle' | 'listCycleArtifactWatermarks'>
  >;
  efAuthRepo?: ExperimentFoundationExecutionAuthorizationV2Repository;
  efExecutionV2Repo?: Pick<
    ExperimentFoundationExecutionV2Repository,
    'hasImplementationProjectAttempts'
  > & Partial<
    Pick<
      ExperimentFoundationExecutionV2Repository,
      | 'resolveRealProviderRunPrerequisite'
      | 'findRealProviderExecutionStart'
      | 'listRunAttempts'
      | 'listAttemptCommands'
      | 'listAttemptCollections'
      | 'readRunProjectionFacts'
      | 'listAttemptProvisionalOutputs'
    >
  >;
  efScientificValidationRepo?: Pick<
    ExperimentFoundationScientificValidationV2Repository,
    'loadSourceBoundRunResults'
  >;
  efRealProviderIntakeService?: Pick<ExperimentFoundationRealProviderIntakeV2Service, 'inspectStart'>;
  piExperimentLineageV2Repo?: Pick<
    PaperImplementationExperimentLineageV2Repository,
    'listProjectValidationCycles'
  > & Partial<
    Pick<
      PaperImplementationExperimentLineageV2Repository,
      'findValidationCycleExperimentLineage'
    >
  >;
  piExperimentSpineV2Repo?: Pick<PaperImplementationExperimentSpineV2Repository, 'findRevisionBundle'>;
  experimentPreparationRepo?: Pick<ExperimentPreparationRepository, 'find'>;
}

export class PaperWorkspaceProjectionService {
  constructor(private readonly deps: PaperWorkspaceProjectionDeps) {}

  /**
   * R16-P2-3: Resolve live downstream paper_project_id & implementation_project_id for a
   * promoted workspace whose bridge was bound before native paper-project intake or PI bootstrap.
   */
  async resolveLivePromotedLineage(workspace: PaperWorkspaceRecord): Promise<{
    paper_project_id: string | null;
    implementation_project_id: string | null;
  }> {
    let paperProjectId = workspace.paper_project_id ?? null;
    let implementationProjectId = workspace.implementation_project_id ?? null;
    if (!workspace.accepted_bridge_id || (paperProjectId && implementationProjectId)) {
      return {
        paper_project_id: paperProjectId,
        implementation_project_id: implementationProjectId,
      };
    }

    const [bridge, piProject] = await Promise.all([
      !paperProjectId && this.deps.v1cBridgeRepo
        ? this.deps.v1cBridgeRepo.findBridgeById(workspace.accepted_bridge_id).catch(() => null)
        : null,
      this.deps.piRepo
        ? this.deps.piRepo.findProjectByBridgeId(workspace.accepted_bridge_id).catch(() => null)
        : null,
    ]);

    if (!implementationProjectId && piProject?.implementation_project_id) {
      implementationProjectId = piProject.implementation_project_id;
    }
    if (!paperProjectId) {
      paperProjectId =
        bridge?.target_paper_project_ref?.ref_id
        ?? piProject?.target_paper_project_ref?.ref_id
        ?? null;
    }
    return {
      paper_project_id: paperProjectId,
      implementation_project_id: implementationProjectId,
    };
  }

  async evaluateDeleteEligibility(
    workspace: PaperWorkspaceRecord,
    cachedTitleCard?: TitleCardDTO | null,
  ): Promise<PaperWorkspaceDeleteEligibility> {
    const blocked = new Set<PaperWorkspaceDeleteEligibility['blocked_reason_codes'][number]>();

    let titleCard = cachedTitleCard;
    if (titleCard === undefined && workspace.title_card_id && this.deps.titleCardReader) {
      try {
        titleCard = await this.deps.titleCardReader.getTitleCard(workspace.title_card_id);
      } catch {
        // Fail closed when protected TitleCard / rejection state cannot be verified.
        blocked.add('DELETE_ELIGIBILITY_UNVERIFIED');
        titleCard = null;
      }
    }

    if (workspace.shelf_status === 'rejected' || titleCard?.research_rejection != null) {
      blocked.add('HAS_RESEARCH_REJECTION');
    }

    // R12-P1-3: Block deletion while any claimed or ambiguous command ledger exists on the
    // workspace so cascade delete never destroys the record needed to judge in-flight / ambiguous work.
    try {
      const unsettledCommands = await this.deps.workspaceRepo.listCommandLedgersByWorkspace(
        workspace.id,
        { claimStatuses: ['claimed', 'ambiguous'] },
      );
      if (unsettledCommands.length > 0) {
        blocked.add('HAS_UNSETTLED_COMMANDS');
      }
    } catch {
      blocked.add('DELETE_ELIGIBILITY_UNVERIFIED');
    }

    // Resolve live implementation project lineage (even if workspace.implementation_project_id was null at adopt time).
    const implIds = new Set<string>();
    if (workspace.implementation_project_id) {
      implIds.add(workspace.implementation_project_id);
    }

    const bridgeIds = new Set<string>();
    if (workspace.accepted_bridge_id) {
      bridgeIds.add(workspace.accepted_bridge_id);
    } else if (
      // R20-P2-5: Only fan out across all bridges on the TitleCard for an unbound topic-card
      // workspace; a workspace already bound to its own bridge or implementation project must
      // check ONLY its own bridge/project so sibling promoted workspaces do not block each other.
      !workspace.implementation_project_id
      && workspace.title_card_id
      && this.deps.v1cBridgeRepo
    ) {
      try {
        const bridges = await this.deps.v1cBridgeRepo.listBridgesByTitleCardId(
          workspace.title_card_id,
        );
        for (const bridge of bridges) {
          bridgeIds.add(bridge.paper_project_bridge_id);
        }
      } catch {
        blocked.add('DELETE_ELIGIBILITY_UNVERIFIED');
      }
    }

    if (bridgeIds.size > 0 && this.deps.piRepo) {
      for (const bridgeId of bridgeIds) {
        try {
          const piProject = await this.deps.piRepo.findProjectByBridgeId(bridgeId);
          if (piProject) {
            implIds.add(piProject.implementation_project_id);
          }
        } catch {
          blocked.add('DELETE_ELIGIBILITY_UNVERIFIED');
        }
      }
    } else if (bridgeIds.size > 0 && !this.deps.piRepo) {
      blocked.add('DELETE_ELIGIBILITY_UNVERIFIED');
    }

    for (const implId of implIds) {
      if (this.deps.piWorkorderRepo) {
        try {
          const workOrders = await this.deps.piWorkorderRepo.listWorkOrders(implId);
          if (workOrders.length > 0) {
            blocked.add('HAS_EXPERIMENT_RUNS');
          }
        } catch {
          blocked.add('DELETE_ELIGIBILITY_UNVERIFIED');
        }
      } else {
        blocked.add('DELETE_ELIGIBILITY_UNVERIFIED');
      }

      // R19-P1-1: Block permanent deletion whenever v2 experiment execution attempts (including
      // workflow simulation attempts that never create legacy work orders or EF authorizations)
      // or v2 experiment lineage runs/branches exist on the implementation project.
      if (this.deps.efExecutionV2Repo) {
        try {
          const hasV2Attempts = await this.deps.efExecutionV2Repo.hasImplementationProjectAttempts(implId);
          if (hasV2Attempts) {
            blocked.add('HAS_EXPERIMENT_RUNS');
          }
        } catch {
          blocked.add('DELETE_ELIGIBILITY_UNVERIFIED');
        }
      } else {
        blocked.add('DELETE_ELIGIBILITY_UNVERIFIED');
      }

      if (this.deps.piExperimentLineageV2Repo) {
        try {
          const projectCycles = await this.deps.piExperimentLineageV2Repo.listProjectValidationCycles(implId);
          if (
            projectCycles?.cycles.some(
              (cycle) =>
                cycle.total_run_count > 0
                || cycle.active_real_attempt_count > 0
                || cycle.branch_count > 0,
            )
          ) {
            blocked.add('HAS_EXPERIMENT_RUNS');
          }
        } catch {
          blocked.add('DELETE_ELIGIBILITY_UNVERIFIED');
        }
      } else {
        blocked.add('DELETE_ELIGIBILITY_UNVERIFIED');
      }

      if (this.deps.efAuthRepo) {
        try {
          const authorizations = await this.deps.efAuthRepo.listByImplementationProject(implId);
          if (authorizations.length > 0) {
            blocked.add('HAS_EXECUTION_AUTHORIZATION_OR_RESERVATION');
          }
        } catch {
          blocked.add('DELETE_ELIGIBILITY_UNVERIFIED');
        }
      } else {
        blocked.add('DELETE_ELIGIBILITY_UNVERIFIED');
      }

      if (this.deps.piDossierRepo) {
        try {
          const [dossiers, writingPackets] = await Promise.all([
            this.deps.piDossierRepo.listImplementationDossiers(implId),
            this.deps.piDossierRepo.listWritingEntryPackets(implId),
          ]);
          if (dossiers.length > 0 || writingPackets.length > 0) {
            blocked.add('HAS_WRITING_DELIVERY');
          }
        } catch {
          blocked.add('DELETE_ELIGIBILITY_UNVERIFIED');
        }
      } else {
        blocked.add('DELETE_ELIGIBILITY_UNVERIFIED');
      }
    }

    const blockedCodes = Array.from(blocked);
    const canDelete = blockedCodes.length === 0;
    return {
      can_delete: canDelete,
      recommended_action: canDelete ? 'delete' : 'archive_hide',
      blocked_reason_codes: blockedCodes,
    };
  }

  async projectWorkspace(
    workspace: PaperWorkspaceRecord,
    options: { includeRuntimeSlotCoverage?: boolean } = {},
  ): Promise<PaperWorkspaceProjection> {
    const includeRuntimeSlotCoverage = options.includeRuntimeSlotCoverage ?? true;
    const leafStatus = new Map<string, { status: PaperWorkspaceLeafStatus; detail: string | null }>();
    const setLeaf = (
      key: string,
      status: PaperWorkspaceLeafStatus,
      detail: string | null = null,
    ) => {
      leafStatus.set(key, { status, detail });
    };

    const alerts: PaperWorkspaceProjection['alerts'] = [];

    let titleCard: TitleCardDTO | null | undefined = undefined;
    let titleCardReadFailed = false;
    if (workspace.title_card_id && this.deps.titleCardReader) {
      try {
        titleCard = await this.deps.titleCardReader.getTitleCard(workspace.title_card_id);
      } catch {
        titleCard = null;
        titleCardReadFailed = true;
      }
    } else {
      titleCard = null;
    }

    const [ambiguousCommands, deleteEligibility] = await Promise.all([
      this.deps.workspaceRepo.listCommandLedgersByWorkspace(workspace.id, {
        claimStatuses: ['ambiguous'],
      }),
      titleCardReadFailed
        ? this.evaluateDeleteEligibility(workspace, undefined)
        : this.evaluateDeleteEligibility(workspace, titleCard),
    ]);

    let activeGate: PaperWorkspaceActiveGateSummary = {
      gate_kind: 'none',
      label: '无待处理人工关卡',
      checkpoint_id: null,
      workflow_run_id: workspace.adopted_waiting_workflow_run_id,
      option_set_id: null,
      requires_rematerialize: false,
      allowed_actions: [],
      summary: '当前没有阻断推进的人工确认关卡。',
    };

    const titleCardId = workspace.title_card_id;
    let topicPhaseDone = false;
    let writingDeliveryDone = false;

    // ------------------------------------------------------------------
    // Phase 1: Topic Selection (27 leaves across 6 steps)
    // ------------------------------------------------------------------
    const isPromotedBridgeLineage =
      workspace.lineage_kind === 'promoted_bridge' && workspace.accepted_bridge_id != null;

    if (isPromotedBridgeLineage) {
      // R6-P1-4: A promoted workspace stays frozen on its accepted bridge lineage and never
      // displays newer TitleCard-wide promotion gates or upstream checkpoints from later cycles.
      const frozenBridge =
        (await this.deps.v1cBridgeRepo
          ?.findBridgeById(workspace.accepted_bridge_id!)
          .catch(() => null)) ?? null;
      const frozenDecision =
        frozenBridge?.source_promotion_decision_id && this.deps.v1cDecisionRepo
          ? await this.deps.v1cDecisionRepo
              .findPromotionDecisionById(frozenBridge.source_promotion_decision_id)
              .catch(() => null)
          : null;
      if (frozenBridge || workspace.accepted_bridge_id) {
        for (const phase of PAPER_WORKSPACE_LEAF_CATALOG) {
          if (phase.key !== 'topic_selection') continue;
          for (const step of phase.steps) {
            for (const leaf of step.leaves) {
              setLeaf(leaf.key, 'done');
            }
          }
        }
        if (frozenDecision && !['promote_to_paper_project', 'promote_with_conditions'].includes(frozenDecision.decision)) {
          setLeaf('ts_v1c_promotion_decision', 'blocked');
        }
        topicPhaseDone = true;
      }
    } else if (titleCardId) {
      const [
        topicSeeds,
        searchPlans,
        evidenceMaps,
        checkpoints,
        needCandidates,
        adjudications,
        validatedNeeds,
        intakeSnapshots,
        sliceOptionSets,
        questionCandidateSets,
        valueAssessments,
        valueDispositions,
        topicPackages,
        promotionGates,
        promotionDecisions,
        bridges,
      ] = await Promise.all([
        this.deps.searchResourceRepo?.listTopicSeedsByTitleCardId(titleCardId).catch(() => []) ?? [],
        this.deps.searchResourceRepo?.listSearchPlansByTitleCardId(titleCardId).catch(() => []) ?? [],
        this.deps.evidenceMapRepo?.listEvidenceMapsByTitleCardId(titleCardId).catch(() => []) ?? [],
        this.deps.checkpointRepo?.listCheckpointsByTitleCardId(titleCardId).catch(() => []) ?? [],
        this.deps.needValidationRepo?.listNeedCandidatesByTitleCardId(titleCardId).catch(() => []) ?? [],
        this.deps.needValidationRepo?.listAdjudicationResultsByTitleCardId(titleCardId).catch(() => []) ?? [],
        this.deps.needValidationRepo?.listValidatedNeedsByTitleCardId(titleCardId).catch(() => []) ?? [],
        this.deps.v1bIntakeRepo?.listIntakeSnapshotsByTitleCardId(titleCardId).catch(() => []) ?? [],
        this.deps.v1bSliceRepo?.listOptionSetsByTitleCardId(titleCardId).catch(() => []) ?? [],
        this.deps.v1bQuestionRepo?.listCandidateSetsByTitleCardId(titleCardId).catch(() => []) ?? [],
        this.deps.v1bValueRepo?.listAssessmentsByTitleCardId(titleCardId).catch(() => []) ?? [],
        this.deps.v1bValueRepo?.listDispositionDecisionsByTitleCardId(titleCardId).catch(() => []) ?? [],
        this.deps.v1bPackageRepo?.listPackagesByTitleCardId(titleCardId).catch(() => []) ?? [],
        this.deps.v1cGateRepo?.listGateChecksByTitleCardId(titleCardId).catch(() => []) ?? [],
        this.deps.v1cDecisionRepo?.listPromotionDecisionsByTitleCardId(titleCardId).catch(() => []) ?? [],
        this.deps.v1cBridgeRepo?.listBridgesByTitleCardId(titleCardId).catch(() => []) ?? [],
      ]);

      // Step 1: 证据版图 (6 leaves) — check each leaf against its own persisted artifact
      const latestSearchRun =
        searchPlans.length > 0 && this.deps.searchResourceRepo
          ? await this.deps.searchResourceRepo
              .findSearchRunBySearchPlanId(searchPlans[0]!.search_plan_id)
              .catch(() => null)
          : null;
      if (topicSeeds.length > 0 || searchPlans.length > 0 || evidenceMaps.length > 0) {
        setLeaf('ts_seed', 'done');
      }
      if (searchPlans.length > 0 || evidenceMaps.length > 0) {
        setLeaf('ts_sample_set', 'done');
        setLeaf('ts_pool_snapshot', 'done');
      }
      if (latestSearchRun || evidenceMaps.length > 0) {
        setLeaf('ts_search_plan_run', 'done');
      } else if (searchPlans.length > 0) {
        setLeaf('ts_search_plan_run', 'active');
      }
      const currentMap = evidenceMaps.find((m) => m.status === 'ready' && m.freshness_status === 'current')
        ?? evidenceMaps[0];
      if (currentMap) {
        setLeaf('ts_evidence_map', currentMap.status === 'ready' ? 'done' : 'active');
      }
      // R10-P2-4: Distinguish advancing decisions ('advance' with no open required actions) from
      // non-advancing outcomes ('loopback', 'hold', 'reject') so non-advancing checkpoint decisions
      // never falsely mark a human review gate complete or increment workspace progress.
      const resolveDecidedCheckpointLeafStatus = async (
        checkpoint: TopicSelectionResearchCheckpointRecord,
      ): Promise<PaperWorkspaceLeafStatus> => {
        const decision = await this.deps.checkpointRepo
          ?.findDecisionByCheckpointId?.(checkpoint.research_checkpoint_id)
          .catch(() => null);
        if (decision) {
          if (decision.decision === 'advance' && checkpoint.required_action_refs.length === 0) {
            return 'done';
          }
          if (decision.decision === 'reject') {
            return 'rejected';
          }
          return 'active';
        }
        if (
          checkpoint.checkpoint_kind === 'gap_selection'
          && Boolean(checkpoint.decision_authority_ref)
          && checkpoint.required_action_refs.length === 0
        ) {
          return 'done';
        }
        return 'active';
      };

      const evCheckpoint = checkpoints.find(
        (c) => c.checkpoint_kind === 'evidence_landscape' && c.current_checkpoint_key != null,
      );
      const evCheckpointMatchesCurrentMap =
        !currentMap
        || !evCheckpoint
        || evCheckpoint.target_ref?.ref_id === currentMap.evidence_map_id;
      if (evCheckpoint && evCheckpointMatchesCurrentMap) {
        if (evCheckpoint.status === 'decided') {
          setLeaf(
            'ts_evidence_landscape_gate',
            await resolveDecidedCheckpointLeafStatus(evCheckpoint),
          );
        } else if (evCheckpoint.status === 'pending') {
          setLeaf('ts_evidence_landscape_gate', 'waiting_human');
          activeGate = {
            gate_kind: 'evidence_landscape',
            label: '证据景观确认',
            checkpoint_id: evCheckpoint.research_checkpoint_id,
            workflow_run_id: null,
            option_set_id: null,
            requires_rematerialize: false,
            allowed_actions: [...evCheckpoint.allowed_actions],
            summary: '请审阅当前证据版图与局限说明后决定是否进入研究需求形成。',
          };
        }
      }

      // Step 2: 研究需求 (5 leaves)
      const gapCheckpoint = checkpoints.find(
        (c) => c.checkpoint_kind === 'gap_selection' && c.current_checkpoint_key != null,
      );
      // R29-P1-1: Verify the gap_selection checkpoint belongs to the live current EvidenceMap so
      // a retired map's still-pending gap review never hides a replacement map's evidence review.
      const gapCheckpointMapRefs = gapCheckpoint
        ? (gapCheckpoint.source_refs ?? []).filter(
            (ref) => ref.ref_type.toLowerCase().replace(/[^a-z0-9]/g, '') === 'evidencemap',
          )
        : [];
      const gapCheckpointMatchesCurrentMap =
        !currentMap
        || !gapCheckpoint
        || gapCheckpointMapRefs.length === 0
        || gapCheckpointMapRefs.some((ref) => ref.ref_id === currentMap.evidence_map_id);
      const currentMapNeedCandidates = currentMap
        ? needCandidates.filter(
            (candidate) =>
              !candidate.evidence_map_ref?.ref_id
              || candidate.evidence_map_ref.ref_id === currentMap.evidence_map_id,
          )
        : needCandidates;
      const currentMapCandidateIds = new Set(
        currentMapNeedCandidates.map((candidate) => candidate.need_candidate_id),
      );
      const currentMapAdjudications = adjudications.filter((adj) =>
        currentMapCandidateIds.has(adj.need_candidate_id),
      );
      if (currentMapNeedCandidates.length > 0) {
        setLeaf('ts_evidence_convergence', 'done');
        setLeaf('ts_need_candidates', 'done');
      }
      if (currentMapAdjudications.length > 0) {
        setLeaf('ts_need_validation', 'done');
      }
      const adjudicatedCandidateIds = new Set(
        currentMapAdjudications.map((adj) => adj.need_candidate_id),
      );
      const hasValidatedGapCandidate = currentMapAdjudications.some(
        (adj) => adj.final_decision === 'validate',
      );
      const hasUnadjudicatedGapCandidates = currentMapNeedCandidates.some(
        (candidate) => !adjudicatedCandidateIds.has(candidate.need_candidate_id),
      );
      const rawTitleCardObjections = await this.deps.checkpointRepo
        ?.listObjectionsByTitleCardId?.(titleCardId)
        .catch(() => []) ?? [];
      const openBlockingGapObjections: typeof rawTitleCardObjections = [];
      for (const obj of rawTitleCardObjections) {
        if (
          obj.checkpoint_kind !== 'gap_selection'
          || (obj.severity !== 'blocking' && obj.severity !== 'critical')
        ) {
          continue;
        }
        const resolution = await this.deps.checkpointRepo
          ?.findObjectionResolutionByObjectionId?.(obj.research_objection_id)
          .catch(() => null);
        if (!resolution) {
          openBlockingGapObjections.push(obj);
        }
      }
      openBlockingGapObjections.sort((left, right) =>
        right.created_at.localeCompare(left.created_at)
        || right.research_objection_id.localeCompare(left.research_objection_id),
      );
      const latestBlockingGapObjection = openBlockingGapObjections[0] ?? null;
      const gapLoopbackPendingForCurrentCheckpoint =
        Boolean(gapCheckpoint && gapCheckpoint.status === 'pending' && latestBlockingGapObjection)
        && latestBlockingGapObjection!.target_snapshot_hash === gapCheckpoint!.target_snapshot_hash;

      const postObjectionTimeMs = latestBlockingGapObjection
        ? Date.parse(latestBlockingGapObjection.created_at ?? '')
        : Number.NaN;
      const postObjectionCandidates =
        latestBlockingGapObjection
        && gapCheckpoint
        && latestBlockingGapObjection.target_snapshot_hash !== gapCheckpoint.target_snapshot_hash
        && Number.isFinite(postObjectionTimeMs)
          ? currentMapNeedCandidates.filter((c) => Date.parse(c.created_at ?? '') > postObjectionTimeMs)
          : [];
      const postObjectionCandidateIds = new Set(postObjectionCandidates.map((c) => c.need_candidate_id));
      const postObjectionAwaitingAdjudication =
        postObjectionCandidates.length > 0
        && !currentMapAdjudications.some(
          (adj) => postObjectionCandidateIds.has(adj.need_candidate_id) && adj.final_decision === 'validate',
        )
        && postObjectionCandidates.some((c) => !adjudicatedCandidateIds.has(c.need_candidate_id));

      // R15-P1-1: The native candidate-batch writer opens a pending gap_selection checkpoint before
      // any candidate is adjudicated. Keep machine adjudication eligible until at least one
      // candidate receives a 'validate' adjudication (or all candidates have been adjudicated).
      const gapAwaitingMachineAdjudication =
        postObjectionAwaitingAdjudication
        || (currentMapNeedCandidates.length > 0
          && !hasValidatedGapCandidate
          && hasUnadjudicatedGapCandidates);

      if (gapCheckpoint && gapCheckpointMatchesCurrentMap) {
        if (gapCheckpoint.status === 'decided') {
          setLeaf('ts_gap_selection_gate', await resolveDecidedCheckpointLeafStatus(gapCheckpoint));
        } else if (gapCheckpoint.status === 'pending' && gapLoopbackPendingForCurrentCheckpoint) {
          // R23-P1-1: Blocking objection recorded on this exact gap_selection snapshot -> clear the
          // stale human gate so the operator can execute the selected native loopback to build a
          // replacement checkpoint instead of stalling on the unconfirmable gate.
          setLeaf('ts_gap_selection_gate', 'active');
          const targetLabel =
            latestBlockingGapObjection?.required_loopback === 'gap_selection'
              ? '重生成候选研究需求'
              : '证据版图补充检索';
          alerts.push({
            code: 'GAP_SELECTION_LOOPBACK_REQUIRED',
            severity: 'warning',
            message: `已记录研究需求阻断异议，正等待执行回退（${targetLabel}）以生成修订后的审阅检查点。`,
          });
        } else if (gapCheckpoint.status === 'pending' && gapAwaitingMachineAdjudication) {
          setLeaf('ts_need_validation', 'active');
          alerts.push({
            code: 'GAP_ADJUDICATION_PENDING',
            severity: 'info',
            message: '候选研究需求已生成，正等待机审裁决完成后开启研究需求人工确认。',
          });
        } else if (gapCheckpoint.status === 'pending' && activeGate.gate_kind === 'none') {
          setLeaf('ts_gap_selection_gate', 'waiting_human');
          const gapPacket = await this.deps.checkpointService
            ?.getPacket(gapCheckpoint.research_checkpoint_id)
            .catch(() => null);
          const rawArenaAdvisory = gapPacket?.packet_payload?.arena_advisory;
          const gapArenaAdvisorySnapshotHash =
            rawArenaAdvisory && typeof rawArenaAdvisory === 'object'
              ? sha256Text(stableStringify(rawArenaAdvisory))
              : null;
          const gapCandidates: PaperWorkspaceGapCandidateSummary[] = await Promise.all(
            currentMapNeedCandidates.map(async (candidate) => {
              const candidateAdjudications = currentMapAdjudications.filter(
                (adj) => adj.need_candidate_id === candidate.need_candidate_id,
              );
              const preferredAdj =
                candidateAdjudications.find((adj) => adj.final_decision === 'validate')
                ?? candidateAdjudications[0]
                ?? null;
              const supportPackets = await this.deps.needValidationRepo
                ?.listValidationDecisionSupportPacketsByNeedCandidateId(candidate.need_candidate_id)
                .catch(() => []) ?? [];
              const supportPacket = preferredAdj
                ? supportPackets.find(
                    (pkt) => pkt.validation_support_packet_id === preferredAdj.support_packet_id,
                  ) ?? supportPackets[0] ?? null
                : supportPackets[0] ?? null;
              const riskRefs: Array<Record<string, unknown>> = [
                ...(supportPacket?.residual_risk_refs ?? []),
                ...(preferredAdj?.residual_risk_refs ?? []),
              ].map((ref) => ({ ...ref }));
              return {
                need_candidate_id: candidate.need_candidate_id,
                label: candidate.candidate_need || candidate.unmet_need_statement,
                adjudication_result_id: preferredAdj?.adjudication_result_id ?? null,
                final_decision: preferredAdj?.final_decision ?? null,
                output_validated_need_id: preferredAdj?.output_validated_need_id ?? null,
                support_packet_id: supportPacket?.validation_support_packet_id ?? null,
                required_human_checks: [...(supportPacket?.required_human_checks ?? [])],
                required_risk_refs: riskRefs,
              };
            }),
          );
          activeGate = {
            gate_kind: 'gap_selection',
            label: '研究需求确认',
            checkpoint_id: gapCheckpoint.research_checkpoint_id,
            workflow_run_id: null,
            option_set_id: null,
            gap_input_snapshot_id: gapCheckpoint.input_snapshot_id,
            gap_arena_advisory_snapshot_hash: gapArenaAdvisorySnapshotHash,
            gap_selection_candidates: gapCandidates,
            requires_rematerialize: false,
            allowed_actions: [...(gapPacket?.allowed_actions ?? gapCheckpoint.allowed_actions)],
            summary: '请审阅候选研究需求缺口与强弱结论，选定进入问题形成的研究需求。',
          };
        }
      }
      // R23-P1-2: Scope validated-need & v1a->v1b handoff leaf completion strictly to the live
      // current EvidenceMap (and advancing gap_selection checkpoint when present) so replacing
      // an EvidenceMap does not treat a historical need as current completion.
      const currentValidatedNeed =
        openBlockingGapObjections.length === 0
        && (!currentMap ? evidenceMaps.length === 0 : true)
        && (!gapCheckpoint
          || (gapCheckpoint.status === 'decided'
            && gapCheckpoint.required_action_refs.length === 0
            && Boolean(gapCheckpoint.decision_authority_ref?.ref_id)))
          ? (validatedNeeds.find((need) => {
              if (currentMap && need.evidence_map_ref?.ref_id !== currentMap.evidence_map_id) {
                return false;
              }
              if (gapCheckpoint?.decision_authority_ref?.ref_id) {
                const authId = gapCheckpoint.decision_authority_ref.ref_id;
                if (need.human_decision_id !== authId && need.human_decision_ref?.ref_id !== authId) {
                  return false;
                }
              }
              return true;
            }) ?? null)
          : null;
      const adoptedRunId = workspace.adopted_waiting_workflow_run_id?.trim() || null;
      let currentMatchingBundleId: string | null = null;
      let currentGapIntakes = intakeSnapshots;
      // R27-P1-1 & R28-P1-1: Scope unbound workspaces to the current research gap whenever either
      // a current ValidatedNeed is confirmed OR v1a has an active/pending/unconfirmed gap or
      // EvidenceMap decision, so historical v1b runs can never hide a pending gap decision.
      const hasUnconfirmedCurrentV1a =
        !adoptedRunId
        && currentValidatedNeed === null
        && (activeGate.gate_kind === 'evidence_landscape'
          || activeGate.gate_kind === 'gap_selection'
          || openBlockingGapObjections.length > 0
          || evCheckpoint?.status === 'pending'
          || gapCheckpoint?.status === 'pending'
          || evidenceMaps.length > 0);
      const currentGapScoped = !adoptedRunId && (currentValidatedNeed !== null || hasUnconfirmedCurrentV1a);
      if (hasUnconfirmedCurrentV1a) {
        currentGapIntakes = [];
      }
      if (currentValidatedNeed) {
        setLeaf('ts_gap_selection_gate', 'done');
        const bundles = await this.deps.needValidationRepo
          ?.listV1aToV1bInputBundlesByValidatedNeedId(currentValidatedNeed.validated_need_id)
          .catch(() => []) ?? [];
        const currentMatchingBundle =
          bundles.find(
            (bundle) =>
              bundle.evidence_map_ref?.ref_id === currentValidatedNeed.evidence_map_ref?.ref_id
              && bundle.human_decision_ref?.ref_id === currentValidatedNeed.human_decision_id,
          ) ?? null;
        currentMatchingBundleId = currentMatchingBundle?.v1b_input_bundle_id ?? null;
        currentGapIntakes = currentMatchingBundleId
          ? intakeSnapshots.filter((snap) => snap.v1b_input_bundle_id === currentMatchingBundleId)
          : [];
        // R27-P1-1: Count v1a->v1b handoff complete ONLY when the current confirmed gap has its
        // own handoff bundle or intake snapshot — never from an unrelated historical intake.
        if (currentMatchingBundle || currentGapIntakes.length > 0) {
          setLeaf('ts_v1a_to_v1b_handoff', 'done');
        }
      }

      // Step 3: 约束与研究切片 (5 leaves) — strictly scoped to adopted_waiting_workflow_run_id
      // when bound, OR to the currently confirmed research gap's intake lineage when unbound (R27-P1-1),
      // and withheld while multiple waiting v1b runs remain ambiguous.
      const scopedIntakeSnapshots = adoptedRunId
        ? intakeSnapshots.filter((s) => s.workflow_run_id === adoptedRunId)
        : currentGapScoped
          ? currentGapIntakes
          : intakeSnapshots;
      const scopedRunIds: Set<string> | null = adoptedRunId
        ? new Set([adoptedRunId])
        : currentGapScoped
          ? new Set(
              currentGapIntakes
                .map((s) => s.workflow_run_id)
                .filter((id): id is string => typeof id === 'string' && id.trim().length > 0),
            )
          : null;
      const matchesScopedRun = (runId: string | null | undefined): boolean =>
        scopedRunIds === null || (typeof runId === 'string' && scopedRunIds.has(runId));

      const scopedOptionSets =
        scopedRunIds !== null
          ? sliceOptionSets.filter(
              (o) =>
                (o.workflow_run_id != null && scopedRunIds.has(o.workflow_run_id))
                || (!adoptedRunId
                  && currentMatchingBundleId != null
                  && !o.workflow_run_id
                  && o.v1b_input_bundle_id === currentMatchingBundleId),
            )
          : sliceOptionSets;

      const waitingV1bRunIds = new Set<string>();
      const resolveAdmittedN2ProfileIdForRun = async (
        snap: (typeof intakeSnapshots)[number],
      ): Promise<{ determined: boolean; admittedProfileId: string | null }> => {
        if (snap.workflow_run_id && this.deps.v1bRunCoordinator) {
          const state = await this.deps.v1bRunCoordinator
            .getRunState(snap.workflow_run_id)
            .catch(() => null);
          if (state && state.nodes.some((n) => n.attempt_count > 0)) {
            const n2Node = state.nodes.find(
              (n) => n.node_id === 'topic-selection.v1b.record-research-constraint-profile.v1',
            );
            return {
              determined: true,
              admittedProfileId: n2Node?.latest_admitted?.authority_ref?.ref_id ?? null,
            };
          }
        }
        if (snap.workflow_run_id && this.deps.controlPlane) {
          const artifacts = await this.deps.controlPlane
            .listArtifactRefsByWorkflowRunId(snap.workflow_run_id)
            .catch(() => []);
          const traceArtifacts = artifacts.filter((art) => {
            const trace = art.payload as unknown as TopicSelectionV1bWorkflowHarnessTracePayload | null;
            return (
              art.artifact_kind === 'trace'
              && trace?.payload_schema === TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION
            );
          });
          if (traceArtifacts.length > 0) {
            const admittedN2 = [...traceArtifacts].reverse().find((art) => {
              const trace = art.payload as unknown as TopicSelectionV1bWorkflowHarnessTracePayload;
              return (
                trace.node_id === 'topic-selection.v1b.record-research-constraint-profile.v1'
                && Boolean(trace.result?.authority_ref?.ref_id)
                && (trace.result.gate_status === 'admitted'
                  || trace.result.gate_status === 'admitted_with_warnings'
                  || trace.result.route_decision === 'invoke_next')
              );
            });
            const admittedTrace = admittedN2?.payload as unknown as TopicSelectionV1bWorkflowHarnessTracePayload | undefined;
            return {
              determined: true,
              admittedProfileId: admittedTrace?.result?.authority_ref?.ref_id ?? null,
            };
          }
        }
        return { determined: false, admittedProfileId: null };
      };

      const intakeProfileBySnapshotId = new Map<
        string,
        { hasProfile: boolean; profileId: string | null; profileVersion: string | null }
      >();
      for (const snap of scopedIntakeSnapshots) {
        const snapProfiles = await this.deps.v1bIntakeRepo
          ?.listResearchConstraintProfilesByBundleId(snap.v1b_input_bundle_id)
          .catch(() => []) ?? [];
        const runN2 = await resolveAdmittedN2ProfileIdForRun(snap);
        let matchedProfile: (typeof snapProfiles)[number] | null = null;
        let hasProfile = false;
        if (runN2.determined) {
          hasProfile = runN2.admittedProfileId !== null;
          if (runN2.admittedProfileId) {
            matchedProfile =
              snapProfiles.find((p) => p.research_constraint_profile_id === runN2.admittedProfileId)
              ?? null;
          }
        } else {
          // R9-P1-2: Match profiles strictly to THIS intake snapshot (not another run sharing the bundle)
          const intakeScopedProfiles = snapProfiles.filter(
            (p) => !p.v1b_intake_snapshot_id || p.v1b_intake_snapshot_id === snap.v1b_intake_snapshot_id,
          );
          matchedProfile = intakeScopedProfiles[0] ?? null;
          hasProfile = intakeScopedProfiles.length > 0;
        }
        intakeProfileBySnapshotId.set(snap.v1b_intake_snapshot_id, {
          hasProfile,
          profileId: matchedProfile?.research_constraint_profile_id ?? runN2.admittedProfileId,
          profileVersion: matchedProfile?.profile_version ?? null,
        });
        if (!hasProfile && snap.workflow_run_id) {
          waitingV1bRunIds.add(snap.workflow_run_id);
        }
      }
      for (const optSet of scopedOptionSets) {
        if (optSet.status === 'ready_for_selection' && optSet.workflow_run_id) {
          waitingV1bRunIds.add(optSet.workflow_run_id);
        }
      }
      const resolveQuestionCheckpointOwnerRunId = async (
        checkpoint: (typeof checkpoints)[number],
      ): Promise<string | null> => {
        const contractId = checkpoint.target_ref?.ref_id;
        if (!contractId) return null;
        const contract = await this.deps.v1bQuestionRepo
          ?.findTopicQuestionContractById(contractId)
          .catch(() => null);
        if (contract?.created_by_workflow_run_id) {
          return contract.created_by_workflow_run_id;
        }
        if (this.deps.controlPlane) {
          for (const snap of scopedIntakeSnapshots) {
            if (!snap.workflow_run_id) continue;
            const artifacts = await this.deps.controlPlane
              .listArtifactRefsByWorkflowRunId(snap.workflow_run_id)
              .catch(() => []);
            const matchedN7 = artifacts.some((art) => {
              const trace = art.payload as unknown as TopicSelectionV1bWorkflowHarnessTracePayload | null;
              return (
                art.artifact_kind === 'trace'
                && trace?.payload_schema === TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION
                && trace.node_id === 'topic-selection.v1b.materialize-topic-question-contract.v1'
                && trace.result?.authority_ref?.ref_id === contractId
              );
            });
            if (matchedN7) {
              return snap.workflow_run_id;
            }
          }
        }
        return null;
      };

      // R6-P2-4: Include any scoped run waiting on a pending N7 question_contract checkpoint in ambiguity detection.
      const pendingQCheckpoint = checkpoints.find(
        (c) => c.checkpoint_kind === 'question_contract' && c.current_checkpoint_key != null && c.status === 'pending',
      );
      if (pendingQCheckpoint) {
        const pendingOwnerRunId = await resolveQuestionCheckpointOwnerRunId(pendingQCheckpoint);
        if (pendingOwnerRunId && matchesScopedRun(pendingOwnerRunId)) {
          waitingV1bRunIds.add(pendingOwnerRunId);
        }
      }
      // R8-P1-3: Detect any scoped v1b run halted at N9 refine_question loopback to N7 (requires researcher refinement_payload).
      const pendingN9RefinementByRunId = new Map<string, string>();
      if (this.deps.v1bRunCoordinator) {
        for (const snap of scopedIntakeSnapshots) {
          if (!snap.workflow_run_id) continue;
          const runState = await this.deps.v1bRunCoordinator
            .getRunState(snap.workflow_run_id)
            .catch(() => null);
          const pendingHalt = runState
            ? this.deps.v1bRunCoordinator.inspectPendingHalt?.(runState) ?? null
            : null;
          if (
            pendingHalt
            && pendingHalt.node_id === 'topic-selection.v1b.decide-value-disposition.v1'
            && pendingHalt.loopback_target_node_id === 'topic-selection.v1b.materialize-topic-question-contract.v1'
          ) {
            waitingV1bRunIds.add(snap.workflow_run_id);
            pendingN9RefinementByRunId.set(
              snap.workflow_run_id,
              pendingHalt.message || 'N9 价值处置要求修订研究问题契约，请提交人工修订内容以推进 N7。',
            );
          }
        }
      }
      const waitingRunsAmbiguous = !adoptedRunId && waitingV1bRunIds.size > 1;

      const selectedIntake = scopedIntakeSnapshots[0] ?? null;
      if (selectedIntake) {
        setLeaf('ts_n1_intake', 'done');
        const resolvedN2 = intakeProfileBySnapshotId.get(selectedIntake.v1b_intake_snapshot_id) ?? {
          hasProfile: false,
          profileId: null,
          profileVersion: null,
        };
        if (resolvedN2.hasProfile) {
          setLeaf('ts_n2_constraints', 'done');
          const readiness =
            resolvedN2.profileId && resolvedN2.profileVersion
              ? await this.deps.v1bIntakeRepo
                  ?.findReadinessAssessmentBySnapshotAndProfile(
                    selectedIntake.v1b_intake_snapshot_id,
                    resolvedN2.profileId,
                    resolvedN2.profileVersion,
                  )
                  .catch(() => null)
              : null;
          if (readiness) {
            setLeaf('ts_n3_readiness', 'done');
          }
        } else if (!waitingRunsAmbiguous) {
          setLeaf('ts_n2_constraints', 'waiting_human');
          activeGate = {
            gate_kind: 'n2_constraints',
            label: '研究约束画像',
            checkpoint_id: null,
            workflow_run_id: selectedIntake.workflow_run_id ?? adoptedRunId,
            option_set_id: null,
            intake_snapshot_id: selectedIntake.v1b_intake_snapshot_id,
            requires_rematerialize: false,
            allowed_actions: ['submit_constraints'],
            summary: '请确认研究周期、目标社区、主张上限与资源约束，以启动研究切片生成。',
          };
        }
      }

      const scopedQuestionCandidateSets =
        scopedRunIds !== null
          ? questionCandidateSets.filter(
              (set) => set.workflow_run_id != null && scopedRunIds.has(set.workflow_run_id),
            )
          : questionCandidateSets;

      const selectedOptionSet = scopedOptionSets[0] ?? null;
      if (selectedOptionSet) {
        setLeaf('ts_n4_slice_options', 'done');
        // R6-P2-5 & R27-P1-1: Mark slice selection 'done' ONLY when a ResearchSlice was actually
        // selected (or downstream N6 candidates already exist for the active scoped lineage), never
        // on non-selection outcomes like needs_more_options, parked, or rejected!
        const hasSelectedSlice =
          (selectedOptionSet.status === 'selected' && selectedOptionSet.selected_option_id != null)
          || (!adoptedRunId && scopedQuestionCandidateSets.length > 0);
        if (hasSelectedSlice) {
          setLeaf('ts_n5_slice_selection', 'done');
        } else if (selectedOptionSet.status === 'needs_more_options') {
          setLeaf('ts_n5_slice_selection', 'active');
        } else if (selectedOptionSet.status === 'parked') {
          setLeaf('ts_n5_slice_selection', 'parked');
        } else if (selectedOptionSet.status === 'rejected') {
          setLeaf('ts_n5_slice_selection', 'rejected');
        } else if (selectedOptionSet.status === 'ready_for_selection' && !waitingRunsAmbiguous) {
          setLeaf('ts_n5_slice_selection', 'waiting_human');
          const rawOptions = await this.deps.v1bSliceRepo
            ?.listOptionsByOptionSetId(selectedOptionSet.research_slice_option_set_id)
            .catch(() => []) ?? [];
          const optionSummaries: PaperWorkspaceSliceOptionSummary[] = rawOptions.map((opt) => ({
            option_id: opt.research_slice_option_id,
            label: opt.option_key || `方案 ${opt.option_ordinal}`,
            summary: opt.slice_statement,
            status: opt.status,
            option_ref: {
              ref_type: 'research_slice_option',
              ref_id: opt.research_slice_option_id,
              title_card_id: opt.title_card_id,
            },
            option_hash: crypto
              .createHash('sha256')
              .update(
                JSON.stringify({
                  research_slice_option_id: opt.research_slice_option_id,
                  slice_statement: opt.slice_statement,
                  expected_claim: opt.expected_claim,
                }),
              )
              .digest('hex'),
          }));
          activeGate = {
            gate_kind: 'n5_slice_selection',
            label: '研究切片选择',
            checkpoint_id: null,
            workflow_run_id: selectedOptionSet.workflow_run_id ?? adoptedRunId,
            option_set_id: selectedOptionSet.research_slice_option_set_id,
            option_set_options: optionSummaries,
            requires_rematerialize: false,
            allowed_actions: ['select', 'request_more_options', 'park', 'reject'],
            summary: '请比较候选研究切片后决定选定哪条方向、要求补充候选、搁置或拒绝。',
          };
        }
      }

      if (waitingRunsAmbiguous) {
        activeGate = {
          gate_kind: 'none',
          label: '需指定待继续的选题工作流运行',
          checkpoint_id: null,
          workflow_run_id: null,
          option_set_id: null,
          requires_rematerialize: false,
          allowed_actions: [],
          summary: `检测到 ${waitingV1bRunIds.size} 条等待人工判断的选题工作流运行（${[...waitingV1bRunIds].join(', ')}），请先绑定目标工作流运行后再执行门控操作。`,
        };
      }

      // Step 4: 研究问题与探索契约 (3 leaves)
      if (scopedQuestionCandidateSets.length > 0) {
        setLeaf('ts_n6_question_debate', 'done');
      }
      const qCheckpoint = checkpoints.find(
        (c) => c.checkpoint_kind === 'question_contract' && c.current_checkpoint_key != null,
      );
      // R7-P2-1 & R27-P1-1: Scope the N7 question_contract checkpoint strictly to its verified
      // owning workflow run whenever an adopted run or current-gap lineage scope is active.
      const qCheckpointOwnerRunId = qCheckpoint
        ? await resolveQuestionCheckpointOwnerRunId(qCheckpoint)
        : null;
      const qCheckpointMatchesScope =
        scopedRunIds === null
        || (qCheckpointOwnerRunId != null && scopedRunIds.has(qCheckpointOwnerRunId));
      if (qCheckpoint && qCheckpointMatchesScope) {
        setLeaf('ts_n7_contract_materialize', 'done');
        if (qCheckpoint.status === 'decided') {
          setLeaf('ts_n7_contract_gate', await resolveDecidedCheckpointLeafStatus(qCheckpoint));
        } else if (
          qCheckpoint.status === 'pending'
          && !waitingRunsAmbiguous
          && activeGate.gate_kind === 'none'
        ) {
          const qPacket = await this.deps.checkpointService
            ?.getPacket(qCheckpoint.research_checkpoint_id)
            .catch(() => null);
          const isLegacyOrPairing =
            qCheckpoint.policy_version_id !== TOPIC_SELECTION_QUESTION_CONTRACT_POLICY_V2
            || qPacket?.packet_payload?.review_release_status === 'pairing_pending'
            || qCheckpoint.allowed_actions.length === 0;
          setLeaf('ts_n7_contract_gate', 'waiting_human');
          activeGate = {
            gate_kind: 'n7_question_contract',
            label: '问题契约与方向确认',
            checkpoint_id: qCheckpoint.research_checkpoint_id,
            checkpoint_snapshot_hash: qCheckpoint.target_snapshot_hash,
            workflow_run_id: qCheckpointOwnerRunId,
            option_set_id: null,
            requires_rematerialize: isLegacyOrPairing,
            allowed_actions: [...qCheckpoint.allowed_actions],
            summary: isLegacyOrPairing
              ? '当前问题契约检查点为旧版快照，须先重物化新版审阅包后再执行核验。'
              : '请逐项核验探索问题契约与开放依赖处置后决定推进、回退、搁置或拒绝。',
          };
        }
      }

      // Step 5: 价值与可行性 (2 leaves)
      // R13-P2-4: Derive N7–N9 progress strictly from the selected workflow run's admitted
      // artifacts / matching contract so an older run's N8/N9 records never overwrite a newer
      // run's pending N7 checkpoint gate with 'done'.
      const selectedWorkflowRunId =
        adoptedRunId
        ?? (qCheckpoint && qCheckpointMatchesScope && qCheckpoint.status === 'pending' && qCheckpointOwnerRunId
          ? qCheckpointOwnerRunId
          : !waitingRunsAmbiguous && waitingV1bRunIds.size === 1
            ? [...waitingV1bRunIds][0]!
            : currentGapScoped && scopedIntakeSnapshots[0]?.workflow_run_id
              ? scopedIntakeSnapshots[0].workflow_run_id
              : null);
      const selectedContractId =
        qCheckpoint && qCheckpointMatchesScope ? (qCheckpoint.target_ref?.ref_id ?? null) : null;
      const n7GateIsPending =
        activeGate.gate_kind === 'n7_question_contract'
        || Boolean(qCheckpoint && qCheckpointMatchesScope && qCheckpoint.status === 'pending');

      let runAdmittedN8 = false;
      let runAdmittedN9 = false;
      if (selectedWorkflowRunId && this.deps.v1bRunCoordinator) {
        const selectedRunState = await this.deps.v1bRunCoordinator
          .getRunState(selectedWorkflowRunId)
          .catch(() => null);
        if (selectedRunState?.nodes) {
          const n8Node = selectedRunState.nodes.find(
            (n) => n.node_id === 'topic-selection.v1b.assess-value-and-feasibility.v1',
          );
          const n9Node = selectedRunState.nodes.find(
            (n) => n.node_id === 'topic-selection.v1b.decide-value-disposition.v1',
          );
          runAdmittedN8 = Boolean(n8Node?.latest_admitted);
          runAdmittedN9 = Boolean(n9Node?.latest_admitted);
        }
      }
      const scopedValueAssessments = selectedWorkflowRunId
        ? valueAssessments.filter((assessment) =>
            assessment.workflow_run_id
              ? assessment.workflow_run_id === selectedWorkflowRunId
              : selectedContractId
                ? assessment.topic_question_contract_id === selectedContractId
                : false,
          )
        : scopedRunIds !== null
          ? valueAssessments.filter(
              (assessment) => assessment.workflow_run_id != null && scopedRunIds.has(assessment.workflow_run_id),
            )
          : selectedContractId && n7GateIsPending
            ? valueAssessments.filter(
                (assessment) => assessment.topic_question_contract_id === selectedContractId,
              )
            : valueAssessments;
      const scopedValueDispositions = selectedWorkflowRunId
        ? valueDispositions.filter((disposition) =>
            disposition.workflow_run_id
              ? disposition.workflow_run_id === selectedWorkflowRunId
              : selectedContractId
                ? disposition.topic_question_contract_id === selectedContractId
                : false,
          )
        : scopedRunIds !== null
          ? valueDispositions.filter(
              (disposition) => disposition.workflow_run_id != null && scopedRunIds.has(disposition.workflow_run_id),
            )
          : selectedContractId && n7GateIsPending
            ? valueDispositions.filter(
                (disposition) => disposition.topic_question_contract_id === selectedContractId,
              )
            : valueDispositions;

      if (runAdmittedN8 || scopedValueAssessments.length > 0) {
        setLeaf('ts_n8_value_assessment', 'done');
        setLeaf('ts_n7_contract_materialize', 'done');
        if (!n7GateIsPending) {
          setLeaf('ts_n7_contract_gate', 'done');
        }
      }
      if (runAdmittedN9 || scopedValueDispositions.length > 0) {
        setLeaf('ts_n9_value_disposition', 'done');
      }
      // R8-P1-3: Surface the N9 -> N7 human refinement gate whenever the active/adopted run is
      // halted at N9 refine_question (broker declines to fabricate human refinement_payload).
      if (!waitingRunsAmbiguous && activeGate.gate_kind === 'none' && pendingN9RefinementByRunId.size > 0) {
        const matchedRefinementRunId = adoptedRunId
          ? (pendingN9RefinementByRunId.has(adoptedRunId) ? adoptedRunId : null)
          : [...pendingN9RefinementByRunId.keys()][0] ?? null;
        if (matchedRefinementRunId) {
          const refinementReason = pendingN9RefinementByRunId.get(matchedRefinementRunId) ?? null;
          setLeaf('ts_n9_value_disposition', 'waiting_human');
          activeGate = {
            gate_kind: 'n9_refine_question',
            label: '问题契约人工修订（N9→N7）',
            checkpoint_id: null,
            workflow_run_id: matchedRefinementRunId,
            option_set_id: null,
            n9_refinement_reason: refinementReason,
            requires_rematerialize: false,
            allowed_actions: ['submit_n9_refinement'],
            summary:
              refinementReason
              ?? 'N9 价值处置要求修订研究问题契约，请填写修订理由与具体更新项并提交至 N7。',
          };
        }
      }

      // Step 6: 选题包与立项晋升 (6 leaves)
      // R14-P1-4, R27-P1-1 & R28-P1-2: Scope package & promotion gate projection strictly to the
      // adopted workflow run OR current gap lineage, AND resolve promotion gates from the active
      // ready_for_promotion_review package/bundle/snapshot so a superseded package's gate never
      // blocks or misleads a replacement package that does not yet have its own gate.
      const scopedTopicPackages =
        scopedRunIds !== null
          ? topicPackages.filter(
              (pkg) =>
                (pkg.workflow_run_id != null && scopedRunIds.has(pkg.workflow_run_id))
                || (!adoptedRunId
                  && currentValidatedNeed != null
                  && scopedIntakeSnapshots.length > 0
                  && !pkg.workflow_run_id
                  && Array.isArray(pkg.validated_need_refs)
                  && pkg.validated_need_refs.some(
                    (ref) => ref.ref_id === currentValidatedNeed.validated_need_id,
                  )),
            )
          : topicPackages;
      const activeReadyPackages = scopedTopicPackages.filter(
        (pkg) =>
          pkg.package_readiness_status == null
          || pkg.package_readiness_status === 'ready_for_promotion_review',
      );
      const supersededPackageIds = new Set(
        scopedTopicPackages
          .filter((pkg) => pkg.package_readiness_status === 'superseded')
          .map((pkg) => pkg.topic_package_id),
      );

      let activePromotionPackageId: string | null = null;
      let activePromotionSnapshotId: string | null = null;
      let activePackageNeedsSnapshot = false;
      if (activeReadyPackages.length > 0 && this.deps.v1bPackageRepo?.findV1cInputBundleByPackageId) {
        for (const pkg of activeReadyPackages) {
          const bundle = await this.deps.v1bPackageRepo
            .findV1cInputBundleByPackageId(pkg.topic_package_id)
            .catch(() => null);
          if (!bundle) continue;
          if (bundle.bundle_status != null && bundle.bundle_status !== 'ready_for_promotion_review') {
            continue;
          }
          activePromotionPackageId = pkg.topic_package_id;
          if (this.deps.v1cInputRepo) {
            const snap = await this.deps.v1cInputRepo
              .findSnapshotByBundleId(bundle.v1b_to_v1c_input_bundle_id)
              .catch(() => null);
            activePromotionSnapshotId = snap?.promotion_input_snapshot_id ?? null;
            activePackageNeedsSnapshot = snap == null;
          }
          break;
        }
      }

      const activeReadyPackageIds = new Set(
        activePromotionPackageId
          ? [activePromotionPackageId]
          : activeReadyPackages.map((pkg) => pkg.topic_package_id),
      );
      const gateMatchesActivePackage = (gate: (typeof promotionGates)[number]): boolean => {
        if (activePromotionSnapshotId) {
          return gate.promotion_input_snapshot_id === activePromotionSnapshotId;
        }
        if (activePackageNeedsSnapshot) {
          // Active replacement package has a ready bundle with NO PromotionInputSnapshot yet ->
          // do NOT project an older superseded package's gate as the active promotion gate!
          return false;
        }
        const gatePkgRefs = (gate.source_refs ?? []).filter((ref) => ref.ref_type === 'topic_package');
        if (gatePkgRefs.length > 0) {
          if (gatePkgRefs.some((ref) => supersededPackageIds.has(ref.ref_id))) {
            return false;
          }
          if (activeReadyPackageIds.size > 0) {
            return gatePkgRefs.some((ref) => activeReadyPackageIds.has(ref.ref_id));
          }
        }
        return true;
      };

      const scopedPromotionGates = (
        scopedRunIds !== null
          ? promotionGates.filter(
              (gate) =>
                (gate.workflow_run_id != null && scopedRunIds.has(gate.workflow_run_id))
                || (gate.source_refs ?? []).some(
                  (ref) => ref.ref_type === 'topic_package' && activeReadyPackageIds.has(ref.ref_id),
                ),
            )
          : promotionGates
      ).filter(gateMatchesActivePackage);

      if (scopedTopicPackages.length > 0) {
        setLeaf('ts_n10_n11_package', 'done');
      }
      if (scopedPromotionGates.length > 0) {
        setLeaf('ts_v1c_input_snapshot', 'done');
        setLeaf('ts_v1c_support_dossier', 'done');
        setLeaf('ts_v1c_gate_check', 'done');
      }
      const latestGate = scopedPromotionGates[0] ?? null;
      const decisionForLatestGate = latestGate
        ? promotionDecisions.find(
            (decision) => decision.promotion_gate_check_id === latestGate.promotion_gate_check_id,
          )
        : null;
      const promoteDecisionNeedsBridgePublish =
        decisionForLatestGate != null
        && (decisionForLatestGate.decision === 'promote_to_paper_project'
          || decisionForLatestGate.decision === 'promote_with_conditions')
        && !workspace.accepted_bridge_id
        && workspace.lineage_kind === 'topic_card';
      if (decisionForLatestGate) {
        setLeaf('ts_v1c_promotion_decision', 'done');
        // R8-P2-2: Keep bridge publication & in-place binding retryable when the promotion decision
        // already persisted but the workspace has not yet bound its accepted_bridge_id.
        if (promoteDecisionNeedsBridgePublish && latestGate && activeGate.gate_kind === 'none') {
          setLeaf('ts_v1c_bridge_handoff', 'waiting_human');
          activeGate = {
            gate_kind: 'promotion',
            label: '完成立项桥接发布',
            checkpoint_id: latestGate.promotion_gate_check_id,
            workflow_run_id: latestGate.workflow_run_id ?? null,
            option_set_id: null,
            promotion_gate_check_id: latestGate.promotion_gate_check_id,
            promotion_input_snapshot_id: latestGate.promotion_input_snapshot_id,
            promotion_input_snapshot_hash: latestGate.promotion_input_snapshot_hash,
            promotion_gate_disposition: latestGate.disposition,
            existing_promotion_decision_id: decisionForLatestGate.promotion_decision_id,
            requires_rematerialize: false,
            allowed_actions: ['publish_promotion_bridge'],
            summary: '立项晋升决定已保存，但工作区尚未完成晋升桥接发布与原地绑定；点击下方按钮即可幂等重试并绑定。',
          };
        }
      } else if (latestGate && activeGate.gate_kind === 'none') {
        setLeaf('ts_v1c_promotion_decision', 'waiting_human');
        activeGate = {
          gate_kind: 'promotion',
          label: '附条件立项决定',
          checkpoint_id: latestGate.promotion_gate_check_id,
          workflow_run_id: latestGate.workflow_run_id ?? null,
          option_set_id: null,
          promotion_gate_check_id: latestGate.promotion_gate_check_id,
          promotion_input_snapshot_id: latestGate.promotion_input_snapshot_id,
          promotion_input_snapshot_hash: latestGate.promotion_input_snapshot_hash,
          promotion_gate_disposition: latestGate.disposition,
          requires_rematerialize: false,
          allowed_actions: latestGate.promote_allowed
            ? [
                'promote_to_paper_project',
                'promote_with_conditions',
                'refine_package',
                'reassess_value',
                'revise_question',
                'revise_slice',
                'recheck_evidence_or_search',
                'park',
                'drop',
              ]
            : [
                'refine_package',
                'reassess_value',
                'revise_question',
                'revise_slice',
                'recheck_evidence_or_search',
                'park',
                'drop',
              ],
          summary: '请审阅晋升支持包与门控结果后做出立项决定。',
        };
      }

      // R15-P2-6 & R28-P2-2: Never inherit an older TitleCard-wide promotion bridge when bound to
      // an adopted run OR when an unbound workspace is scoped to the current research gap.
      const scopedGateIds = new Set(scopedPromotionGates.map((gate) => gate.promotion_gate_check_id));
      const scopedDecisionIds = new Set(
        promotionDecisions
          .filter((decision) => scopedGateIds.has(decision.promotion_gate_check_id))
          .map((decision) => decision.promotion_decision_id),
      );
      const matchedBridge = workspace.accepted_bridge_id
        ? bridges.find((b) => b.paper_project_bridge_id === workspace.accepted_bridge_id)
        : scopedRunIds !== null
          ? bridges.find((b) => scopedDecisionIds.has(b.source_promotion_decision_id))
          : bridges[0];
      if (matchedBridge || workspace.accepted_bridge_id) {
        setLeaf('ts_v1c_bridge_handoff', 'done');
        topicPhaseDone = true;
      }
    }

    // R16-P2-3: Resolve live promoted downstream lineage from accepted_bridge_id so native
    // paper-project intake or PI bootstrap completed after workspace adoption clears handoff
    // pending and projects Phase 2 implementation progress immediately.
    const livePromotedLineage = await this.resolveLivePromotedLineage(workspace);

    if (workspace.lineage_kind === 'promoted_bridge' && !livePromotedLineage.implementation_project_id) {
      alerts.push({
        code: 'PI_HANDOFF_PENDING',
        severity: 'info',
        message: '已立项晋升 · 论文实施待承接，请触发移交引导以绑定论文实施项目。',
      });
      if (activeGate.gate_kind === 'none') {
        activeGate = {
          gate_kind: 'pi_handoff_pending',
          label: '论文实施承接引导',
          checkpoint_id: null,
          workflow_run_id: null,
          option_set_id: null,
          requires_rematerialize: false,
          allowed_actions: ['trigger_pi_handoff'],
          summary: '晋升桥接尚未完成论文实施项目承接，点击即可幂等创建并绑定实施工作区。',
        };
      }
    }

    if (workspace.lineage_kind === 'legacy_direct_paper_project') {
      alerts.push({
        code: 'LEGACY_DIRECT_PAPER_PROJECT',
        severity: 'info',
        message: '该工作区由存量直建论文项目纳管，不附带选题晋升桥接或 PI 实验血缘。',
      });
    }

    // ------------------------------------------------------------------
    // Phase 2: Paper Implementation (17 leaves across 6 steps)
    // ------------------------------------------------------------------
    const implId = livePromotedLineage.implementation_project_id;
    let writingPacketsForDelivery: Awaited<
      ReturnType<NonNullable<PaperWorkspaceProjectionDeps['piDossierRepo']>['listWritingEntryPackets']>
    > = [];
    let selectedCycleIdForProjection: string | null | undefined = undefined;
    let slotCoverageContext: Omit<BuildRuntimeSlotCoverageInput, 'latestPreparation'> | null = null;
    if (implId) {
      setLeaf('pi_bridge_intake', 'done');
      let legacyCycleReadFailed = false;
      let v2CycleReadFailed = false;
      const [
        motiveIdentities,
        motiveBoards,
        cycles,
        v2Cycles,
        workOrders,
        authorizations,
        interpretationPackets,
        claimCandidates,
        claimTracePackets,
        citationCandidates,
        humanConfirmations,
        dossiers,
        writingPackets,
      ] = await Promise.all([
        this.deps.piMotiveRepo?.listMotiveIdentities(implId).catch(() => []) ?? [],
        this.deps.piMotiveRepo?.listMotiveEvidenceBoards(implId).catch(() => []) ?? [],
        this.deps.piValidationRepo
          ? this.deps.piValidationRepo.listValidationCycles(implId).catch(() => {
              legacyCycleReadFailed = true;
              return [];
            })
          : [],
        this.deps.piExperimentLineageV2Repo
          ? this.deps.piExperimentLineageV2Repo.listProjectValidationCycles(implId).catch(() => {
              v2CycleReadFailed = true;
              return null;
            })
          : null,
        this.deps.piWorkorderRepo?.listWorkOrders(implId).catch(() => []) ?? [],
        this.deps.efAuthRepo?.listByImplementationProject(implId).catch(() => []) ?? [],
        this.deps.piDossierRepo?.listResultInterpretationPackets(implId).catch(() => []) ?? [],
        this.deps.piDossierRepo?.listClaimCandidates(implId).catch(() => []) ?? [],
        this.deps.piTraceRepo?.listClaimTracePackets(implId).catch(() => []) ?? [],
        this.deps.piTraceRepo?.listCitationCandidates(implId).catch(() => []) ?? [],
        this.deps.piHumanConfirmRepo?.listHumanConfirmationRecords(implId).catch(() => []) ?? [],
        this.deps.piDossierRepo?.listImplementationDossiers(implId).catch(() => []) ?? [],
        this.deps.piDossierRepo?.listWritingEntryPackets(implId).catch(() => []) ?? [],
      ]);
      const harnessRunLists = this.deps.piWorkorderRepo
        ? await Promise.all(
            workOrders.map((wo) =>
              this.deps.piWorkorderRepo!.listHarnessRuns(implId, wo.work_order_id).catch(() => []),
            ),
          )
        : [];
      const harnessRuns = harnessRunLists.flat();

      if (motiveIdentities.length > 0) {
        setLeaf('pi_core_motive', 'done');
        setLeaf('pi_trace_manifest', 'done');
      }
      if (motiveBoards.length > 0) {
        setLeaf('pi_evidence_board_build', 'done');
        setLeaf('pi_precedent_gap', 'done');
        setLeaf('pi_evidence_hygiene', 'done');
      }
      const v2CyclesList = v2Cycles?.cycles ?? [];
      if (cycles.length > 0 || v2CyclesList.length > 0) {
        setLeaf('pi_cycle_draft', 'done');
        setLeaf('pi_cycle_scope_admission', 'done');
      }
      if (workOrders.length > 0) {
        setLeaf('pi_exp_preview', 'done');
      }
      if (authorizations.length > 0) {
        setLeaf('pi_exp_workorder_auth', 'done');
      }
      if (harnessRuns.length > 0) {
        setLeaf('pi_exp_ef_run', 'done');
      }

      // R23-P2-2 & T-159 PI-GAP-01/02: Resolve one canonical active ValidationCycle (excluding
      // aborted/superseded) and share it across gate, experiment, and runtime-slot coverage.
      const allKnownCycleIds = Array.from(
        new Set([
          ...cycles.map((c) => c.validation_cycle_id),
          ...v2CyclesList.map((c) => c.validation_cycle_id),
        ]),
      );
      const hasKnownCycles = allKnownCycleIds.length > 0;
      const cycleDiscoveryUnavailable =
        !hasKnownCycles
        && (
          (Boolean(this.deps.piValidationRepo) && legacyCycleReadFailed)
          || (Boolean(this.deps.piExperimentLineageV2Repo) && v2CycleReadFailed)
        )
        && (!this.deps.piValidationRepo || legacyCycleReadFailed)
        && (!this.deps.piExperimentLineageV2Repo || v2CycleReadFailed);
      const selectedCycleId = selectActiveWorkspaceValidationCycleId([
        ...cycles.map((cycle) => ({
          validation_cycle_id: cycle.validation_cycle_id,
          created_at: cycle.created_at,
          status: cycle.lifecycle_status ?? null,
        })),
        ...v2CyclesList.map((cycle) => ({
          validation_cycle_id: cycle.validation_cycle_id,
          created_at: cycle.created_at,
          status: cycle.lifecycle_status ?? null,
        })),
      ]);
      selectedCycleIdForProjection = selectedCycleId;

      const closureCache = new Map<string, PaperImplementationStoredValidationCycleClosureV2 | null>();
      const loadStoredClosure = async (
        cycleId: string,
      ): Promise<PaperImplementationStoredValidationCycleClosureV2 | null> => {
        if (closureCache.has(cycleId)) {
          return closureCache.get(cycleId) ?? null;
        }
        let stored: PaperImplementationStoredValidationCycleClosureV2 | null = null;
        if (this.deps.piClosureV2Repo?.withTransaction) {
          stored = await this.deps.piClosureV2Repo
            .withTransaction((tx) => tx.findStoredClosureByCycle(cycleId))
            .catch(() => null);
        }
        closureCache.set(cycleId, stored);
        return stored;
      };

      let selectedClosure: PaperImplementationStoredValidationCycleClosureV2 | null = null;
      let selectedCycleClosed = false;
      if (selectedCycleId && this.deps.piClosureV2Repo) {
        selectedClosure = await loadStoredClosure(selectedCycleId);
        selectedCycleClosed = selectedClosure !== null;
        if (!selectedCycleClosed) {
          selectedCycleClosed = await this.deps.piClosureV2Repo
            .isCycleClosed(selectedCycleId)
            .catch(() => false);
        }
      }
      if (selectedCycleClosed) {
        setLeaf('pi_cycle_close_snapshot', 'done');
      }

      const scopedPackets = selectedCycleId
        ? interpretationPackets.filter((packet) => {
            if (packet.validation_cycle_id !== selectedCycleId) return false;
            if (selectedClosure) {
              return (
                packet.closure_id === selectedClosure.closure.closure_id
                && packet.closure_snapshot_hash === selectedClosure.closure.closure_snapshot_hash
                && typeof packet.packet_content_hash === 'string'
                && packet.packet_content_hash.length > 0
              );
            }
            return true;
          })
        : hasKnownCycles || cycleDiscoveryUnavailable
          ? []
          : interpretationPackets;
      if (scopedPackets.length > 0) {
        setLeaf('pi_interpretation_pack', 'done');
      }
      const scopedPacketIds = new Set(
        scopedPackets.map((packet) => packet.result_interpretation_packet_id),
      );
      const scopedClaims = selectedCycleId
        ? claimCandidates.filter((claim) =>
            claim.result_interpretation_packet_refs.some((ref) => scopedPacketIds.has(ref.ref_id)),
          )
        : hasKnownCycles || cycleDiscoveryUnavailable
          ? []
          : claimCandidates;

      const scopedDossiers = selectedCycleId
        ? dossiers.filter((dossier) =>
            Boolean(
              dossier.source.closed_validation_cycle_snapshot_refs?.some(
                (ref) => ref.validation_cycle_id === selectedCycleId,
              )
              || dossier.source.validation_cycle_refs.some((ref) => ref.ref_id === selectedCycleId)
              || dossier.source.result_interpretation_packet_refs.some((ref) =>
                scopedPacketIds.has(ref.ref_id),
              ),
            ),
          )
        : hasKnownCycles || cycleDiscoveryUnavailable
          ? []
          : dossiers;

      const selectedDisposition = selectedClosure?.closure.scientific_disposition ?? null;
      const selectedCycleHasRiskyClosure =
        selectedDisposition === 'negative' || selectedDisposition === 'inconclusive';
      const selectedCycleRiskyPackets = scopedPackets.filter((packet) =>
        isRiskyResultReviewTarget({
          interpretation_gate_status: packet.interpretation_gate_status,
          scientific_disposition: selectedDisposition,
        }),
      );
      const selectedCycleIsRisky =
        selectedCycleHasRiskyClosure || selectedCycleRiskyPackets.length > 0;

      const riskyTargets: RiskyResultReviewTarget[] = selectedCycleRiskyPackets.flatMap((packet) => {
        const packetHash = packet.packet_content_hash ?? null;
        const closureId = selectedClosure?.closure.closure_id ?? packet.closure_id ?? null;
        const closureHash =
          selectedClosure?.closure.closure_snapshot_hash ?? packet.closure_snapshot_hash ?? null;
        if (!packetHash || !closureId || !closureHash) return [];
        return [{
          validation_cycle_id: packet.validation_cycle_id,
          result_interpretation_packet_id: packet.result_interpretation_packet_id,
          packet_content_hash: packetHash,
          closure_id: closureId,
          closure_snapshot_hash: closureHash,
          interpretation_gate_status: packet.interpretation_gate_status,
          scientific_disposition: selectedDisposition,
        }];
      });

      const scopedReadyDossierIds = new Set(
        scopedDossiers
          .filter((d) => d.dossier_status === 'ready_for_writing')
          .map((d) => d.dossier_id),
      );
      const confirmationsById = new Map(
        humanConfirmations.map((rec) => [rec.confirmation_record_id, rec]),
      );
      const isValidCycleRiskyConfirmation = (rec: HumanConfirmationRecord): boolean => {
        if (
          rec.status !== 'active'
          || rec.confirmed_by_actor_type !== 'human'
          || rec.confirmation_scope !== 'dossier_export'
          || !rec.target_refs.some(
            (ref) =>
              normalizedPaperImplementationRefType(ref.ref_type) === 'implementationdossier'
              && ref.ref_id.trim().length > 0
              && (ref.title_card_id == null
                || !workspace.title_card_id
                || ref.title_card_id === workspace.title_card_id),
          )
        ) {
          return false;
        }
        if (riskyTargets.length === 0) return false;
        if (
          !humanConfirmationCoversRiskyResultSources(rec, riskyTargets, workspace.title_card_id)
            .covered
        ) {
          return false;
        }
        if (!rec.consumed_at) {
          return true;
        }
        return [...scopedReadyDossierIds].some((dossierId) =>
          humanConfirmationTargetsDossier(rec, dossierId, workspace.title_card_id)
          && humanConfirmationConsumedByDossier(rec, dossierId, workspace.title_card_id),
        );
      };

      const hasCycleRiskyReviewConfirmation =
        selectedCycleIsRisky
        && selectedCycleRiskyPackets.length > 0
        && riskyTargets.length === selectedCycleRiskyPackets.length
        && humanConfirmations.some(isValidCycleRiskyConfirmation);

      if (selectedCycleIsRisky) {
        if (hasCycleRiskyReviewConfirmation) {
          setLeaf(
            'pi_negative_result_review',
            'done',
            '已完成本轮风险/负结果人工审阅并绑定 dossier_export 确认',
          );
        } else {
          setLeaf(
            'pi_negative_result_review',
            'waiting_human',
            '本轮验证周期存在风险解释或负/不确定结论，导出前须人工审阅并提交 dossier_export 确认',
          );
          if (activeGate.gate_kind === 'none') {
            activeGate = {
              gate_kind: 'pi_negative_result_review',
              label: '结论与负结果人工审阅',
              checkpoint_id: selectedClosure?.closure.closure_id ?? selectedCycleId,
              checkpoint_snapshot_hash: selectedClosure?.closure.closure_snapshot_hash ?? null,
              workflow_run_id: null,
              option_set_id: null,
              implementation_project_id: implId,
              validation_cycle_id: selectedCycleId,
              closure_id: selectedClosure?.closure.closure_id ?? null,
              closure_snapshot_hash: selectedClosure?.closure.closure_snapshot_hash ?? null,
              scientific_disposition: selectedDisposition,
              risky_result_packet_ids: selectedCycleRiskyPackets.map(
                (packet) => packet.result_interpretation_packet_id,
              ),
              requires_rematerialize: false,
              allowed_actions: ['confirm_dossier_export'],
              summary:
                '当前验证周期包含负结果、不确定结论或 passed_with_risk 结果解释包，请人工审阅对应关闭快照与解释包哈希后提交 dossier_export 确认。',
            };
          }
        }
      } else if (
        selectedCycleClosed
        && scopedPackets.length > 0
        && (selectedClosure !== null
          || scopedPackets.every((packet) => packet.interpretation_gate_status === 'passed'))
      ) {
        setLeaf(
          'pi_negative_result_review',
          'done',
          '本轮验证周期结果为正向且解释门控已通过，无需额外风险审阅',
        );
      }

      const tracePacketsById = new Map(
        claimTracePackets.map((packet) => [packet.claim_trace_packet_id, packet]),
      );
      const citationById = new Map(
        citationCandidates.map((citation) => [citation.citation_candidate_id, citation]),
      );
      let matchedClaimTraceCount = 0;
      const referencedCitationIds = new Set<string>();
      const resolvedCitationIds = new Set<string>();
      for (const claim of scopedClaims) {
        if (!claim.claim_trace_packet_id) continue;
        const packet = tracePacketsById.get(claim.claim_trace_packet_id);
        if (
          !packet
          || normalizedPaperImplementationRefType(packet.claim_ref.ref_type) !== 'claimcandidate'
          || packet.claim_ref.ref_id !== claim.claim_candidate_id
        ) {
          continue;
        }
        matchedClaimTraceCount += 1;
        for (const citationRef of packet.lineage.literature.citation_candidate_refs) {
          referencedCitationIds.add(citationRef.ref_id);
          if (citationById.has(citationRef.ref_id)) {
            resolvedCitationIds.add(citationRef.ref_id);
          }
        }
      }
      let hasCompleteClaimTracePack = false;
      if (scopedClaims.length > 0) {
        const allReferencedCitationsResolved =
          resolvedCitationIds.size === referencedCitationIds.size;
        if (matchedClaimTraceCount === scopedClaims.length && allReferencedCitationsResolved) {
          hasCompleteClaimTracePack = true;
          const detail = resolvedCitationIds.size > 0
            ? `已绑定 ${matchedClaimTraceCount} 条主张追溯包（关联 ${resolvedCitationIds.size} 条引用候选）`
            : `已绑定 ${matchedClaimTraceCount} 条主张追溯包（纯实证主张，无需文献引用候选）`;
          setLeaf('pi_claim_trace_pack', 'done', detail);
        } else if (matchedClaimTraceCount > 0) {
          setLeaf(
            'pi_claim_trace_pack',
            'active',
            `已绑定 ${matchedClaimTraceCount}/${scopedClaims.length} 条主张追溯包`,
          );
        }
      }

      const passingClaimBoundaryStatuses = new Set([
        'allow_tentative',
        'allow_moderate',
        'allow_strong_with_confirmation',
      ]);
      if (scopedClaims.some((claim) => passingClaimBoundaryStatuses.has(claim.boundary_gate_status))) {
        setLeaf('pi_claim_strength_rating', 'done');
      }
      const packetsById = new Map(
        interpretationPackets.map((packet) => [packet.result_interpretation_packet_id, packet]),
      );
      let hasReadyVerifiedDossier = false;
      let hasVerifiedCleanDossier = false;
      let hasVerifiedHumanReviewedRiskyDossier = false;
      let hasUnreviewedRiskyReadyDossier = false;
      let hasUnresolvedReadyDossier = false;
      for (const dossier of scopedDossiers) {
        if (
          dossier.dossier_status !== 'ready_for_writing'
          || dossier.dossier_trace_status !== 'complete'
        ) {
          continue;
        }
        const readinessGateResultId =
          dossier.readiness_gate_result_id ?? dossier.readiness?.readiness_gate_result_id ?? null;
        if (!readinessGateResultId || !this.deps.piTraceRepo) {
          continue;
        }
        const gateResult = await this.deps.piTraceRepo
          .findTraceGateResultById(implId, readinessGateResultId)
          .catch(() => null);
        if (
          !gateResult
          || gateResult.gate_status !== 'passed'
          || gateResult.trace_manifest_id !== dossier.trace_manifest_id
        ) {
          continue;
        }

        // Evaluate the dossier's own complete frozen source set (including multi-cycle dossiers)
        // so workspace readiness matches fresh WritingEntryPacket export verification.
        const dossierPacketRefs = dossier.source.result_interpretation_packet_refs;
        let dossierSourcesResolved = dossierPacketRefs.length > 0;
        const dossierRiskyTargets: RiskyResultReviewTarget[] = [];
        const coveredClosureByCycle = new Map<
          string,
          { closure_id: string; closure_snapshot_hash: string }
        >();
        for (const packetRef of dossierPacketRefs) {
          const packet = packetsById.get(packetRef.ref_id);
          if (!packet) {
            dossierSourcesResolved = false;
            break;
          }
          const packetClosure = await loadStoredClosure(packet.validation_cycle_id);
          const packetHash = packet.packet_content_hash ?? null;
          const pinnedPacketHash =
            typeof packetRef.version_id === 'string' && packetRef.version_id.trim().length > 0
              ? packetRef.version_id
              : null;
          if (
            !packetClosure
            || !packetHash
            || !pinnedPacketHash
            || packetHash !== pinnedPacketHash
            || packet.closure_id !== packetClosure.closure.closure_id
            || packet.closure_snapshot_hash !== packetClosure.closure.closure_snapshot_hash
          ) {
            dossierSourcesResolved = false;
            break;
          }
          coveredClosureByCycle.set(packet.validation_cycle_id, {
            closure_id: packetClosure.closure.closure_id,
            closure_snapshot_hash: packetClosure.closure.closure_snapshot_hash,
          });
          const packetDisposition = packetClosure.closure.scientific_disposition;
          if (
            isRiskyResultReviewTarget({
              interpretation_gate_status: packet.interpretation_gate_status,
              scientific_disposition: packetDisposition,
            })
          ) {
            dossierRiskyTargets.push({
              validation_cycle_id: packet.validation_cycle_id,
              result_interpretation_packet_id: packet.result_interpretation_packet_id,
              packet_content_hash: packetHash,
              closure_id: packetClosure.closure.closure_id,
              closure_snapshot_hash: packetClosure.closure.closure_snapshot_hash,
              interpretation_gate_status: packet.interpretation_gate_status,
              scientific_disposition: packetDisposition,
            });
          }
        }
        if (dossierSourcesResolved) {
          for (const closureRef of dossier.source.closed_validation_cycle_snapshot_refs ?? []) {
            const coveredClosure = coveredClosureByCycle.get(closureRef.validation_cycle_id);
            if (coveredClosure) {
              if (
                coveredClosure.closure_id !== closureRef.closure_id
                || coveredClosure.closure_snapshot_hash !== closureRef.closure_snapshot_hash
              ) {
                dossierSourcesResolved = false;
                break;
              }
              continue;
            }
            const storedClosure = await loadStoredClosure(closureRef.validation_cycle_id);
            if (
              !storedClosure
              || storedClosure.closure.closure_id !== closureRef.closure_id
              || storedClosure.closure.closure_snapshot_hash !== closureRef.closure_snapshot_hash
            ) {
              dossierSourcesResolved = false;
              break;
            }
            if (
              storedClosure.closure.scientific_disposition === 'negative'
              || storedClosure.closure.scientific_disposition === 'inconclusive'
            ) {
              // No confirmation can make a frozen dossier with an uncovered negative/inconclusive
              // closure exportable; report as unresolved source blocker rather than waiting_human.
              dossierSourcesResolved = false;
              break;
            }
          }
        }
        if (!dossierSourcesResolved) {
          hasUnresolvedReadyDossier = true;
          continue;
        }
        // Require a verified frozen packet/closure link to the selected cycle before granting
        // positive readiness or coverage (a loose validation_cycle_refs entry alone cannot qualify).
        if (selectedCycleId && !coveredClosureByCycle.has(selectedCycleId)) {
          continue;
        }
        if (dossierRiskyTargets.length > 0) {
          const confirmId = dossier.readiness?.human_confirmation_ref?.ref_id ?? null;
          const confirmRecord = confirmId ? confirmationsById.get(confirmId) ?? null : null;
          const dossierHasValidRiskyProof = Boolean(
            confirmRecord
            && confirmRecord.status === 'active'
            && confirmRecord.confirmed_by_actor_type === 'human'
            && confirmRecord.confirmation_scope === 'dossier_export'
            && humanConfirmationTargetsDossier(confirmRecord, dossier.dossier_id, workspace.title_card_id)
            && humanConfirmationConsumedByDossier(confirmRecord, dossier.dossier_id, workspace.title_card_id)
            && humanConfirmationCoversRiskyResultSources(
              confirmRecord,
              dossierRiskyTargets,
              workspace.title_card_id,
            ).covered,
          );
          if (!dossierHasValidRiskyProof) {
            hasUnreviewedRiskyReadyDossier = true;
            continue;
          }
          hasReadyVerifiedDossier = true;
          hasVerifiedHumanReviewedRiskyDossier = true;
          break;
        }
        hasReadyVerifiedDossier = true;
        hasVerifiedCleanDossier = true;
        break;
      }
      if (hasReadyVerifiedDossier) {
        setLeaf('pi_dossier_ready_gate', 'done');
      } else if (hasUnreviewedRiskyReadyDossier) {
        setLeaf(
          'pi_dossier_ready_gate',
          'waiting_human',
          '当前就绪档案包含未绑定有效 dossier_export 人工确认的风险/负结果，需重新审阅确认',
        );
      } else if (hasUnresolvedReadyDossier) {
        setLeaf(
          'pi_dossier_ready_gate',
          'blocked',
          '当前就绪档案存在缺失、未钉住哈希或无法解析的冻结来源，无法验证导出就绪性',
        );
      } else if (scopedDossiers.length > 0) {
        setLeaf('pi_dossier_ready_gate', 'active');
      }
      writingPacketsForDelivery = writingPackets;
      if (writingPackets.some((packet) => packet.packet_status === 'current')) {
        setLeaf('w_delivery_materialize', 'done');
        setLeaf('w_delivery_tables_lock', 'done');
        writingDeliveryDone = true;
      }

      if (includeRuntimeSlotCoverage) {
        let runtimeArtifactSummaries: PaperImplementationRuntimeArtifactCoverageSummary[] | null = [];
        let runtimeAdmissionSummaries: PaperImplementationRuntimeAdmissionCoverageSummary[] | null = [];
        let runtimeEvidenceUnavailable = false;
        if (this.deps.piRuntimeRepo) {
          try {
            const readArtifacts = async (): Promise<PaperImplementationRuntimeArtifactCoverageSummary[]> => {
              if (this.deps.piRuntimeRepo?.listRuntimeArtifactCoverageSummaries) {
                return this.deps.piRuntimeRepo.listRuntimeArtifactCoverageSummaries(implId);
              }
              if (this.deps.piRuntimeRepo?.listRuntimeArtifacts) {
                const full = await this.deps.piRuntimeRepo.listRuntimeArtifacts(implId);
                return full.map((artifact) => ({
                  runtime_artifact_id: artifact.runtime_artifact_id,
                  artifact_identity_hash: artifact.artifact_identity_hash,
                  slot_id: artifact.slot_id,
                  artifact_scope: artifact.artifact_scope,
                  target_ref: {
                    ref_type: artifact.target_ref.ref_type,
                    ref_id: artifact.target_ref.ref_id,
                    version_id: artifact.target_ref.version_id ?? null,
                  },
                  input_snapshot_ref: {
                    ref_type: artifact.input_snapshot_ref?.ref_type ?? '',
                    ref_id: artifact.input_snapshot_ref?.ref_id ?? '',
                  },
                  source_refs: (artifact.source_refs ?? []).map((ref) => ({
                    ref_type: ref.ref_type,
                    ref_id: ref.ref_id,
                  })),
                  source_hash_bundle_hash: artifact.source_hash_bundle_hash,
                  final_artifact_hash: artifact.final_artifact_hash,
                  scientific_closure_proposal_watermark_hash:
                    extractScientificClosureProposalWatermarkHash(artifact.artifact_payload),
                  execution_mode: artifact.execution_mode,
                  run_mode: artifact.run_mode,
                  model_profile_id: artifact.model_profile_id,
                  model_option_id: artifact.model_option_id,
                  provider_call_count: artifact.provider_call_count,
                  runtime_status: artifact.runtime_status,
                  blocker_codes: [...artifact.blocker_codes],
                  created_at: artifact.created_at,
                }));
              }
              return [];
            };
            const readAdmissions = async (): Promise<PaperImplementationRuntimeAdmissionCoverageSummary[]> => {
              if (this.deps.piRuntimeRepo?.listAdmissionRecordCoverageSummaries) {
                return this.deps.piRuntimeRepo.listAdmissionRecordCoverageSummaries(implId);
              }
              if (this.deps.piRuntimeRepo?.listAdmissionRecords) {
                const full = await this.deps.piRuntimeRepo.listAdmissionRecords(implId);
                return full.map((record) => ({
                  admission_record_id: record.admission_record_id,
                  slot_id: record.slot_id,
                  admission_scope: record.admission_scope,
                  runtime_artifact_id: record.runtime_artifact_id,
                  runtime_artifact_hash: record.runtime_artifact_hash,
                  target_ref: {
                    ref_type: record.target_ref.ref_type,
                    ref_id: record.target_ref.ref_id,
                    version_id: record.target_ref.version_id ?? null,
                  },
                  expected_source_hash_bundle_hash: record.expected_source_hash_bundle_hash,
                  observed_source_hash_bundle_hash: record.observed_source_hash_bundle_hash,
                  expected_final_artifact_hash: record.expected_final_artifact_hash,
                  admitted_artifact_hash: record.admitted_artifact_hash,
                  admission_status: record.admission_status,
                  issue_codes: [...record.issue_codes],
                  created_at: record.created_at,
                }));
              }
              return [];
            };
            [runtimeArtifactSummaries, runtimeAdmissionSummaries] = await Promise.all([
              readArtifacts(),
              readAdmissions(),
            ]);
          } catch {
            runtimeEvidenceUnavailable = true;
            runtimeArtifactSummaries = null;
            runtimeAdmissionSummaries = null;
            alerts.push({
              code: 'RUNTIME_SLOT_COVERAGE_UNAVAILABLE',
              severity: 'warning',
              message: '运行时多智能体槽位审阅覆盖读取失败，已降级为暂不可用（未推算为未运行或已通过）。',
            });
          }
        }

        if (!runtimeEvidenceUnavailable && runtimeArtifactSummaries && runtimeAdmissionSummaries) {
          let currentOpenCycleWatermarkHash: string | null = null;
          const failedWatermarkLookupArtifactIds = new Set<string>();
          let scientificInvocationWatermarksByArtifactId: Map<string, string> | undefined;
          if (selectedCycleId && !selectedClosure) {
            const openCycleRaCandidates = runtimeArtifactSummaries.filter(
              (artifact) => {
                if (
                  artifact.slot_id !== PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID
                  || artifact.artifact_scope !== 'final'
                  || artifact.runtime_status !== 'passed'
                ) {
                  return false;
                }
                const refType = normalizedPaperImplementationRefType(artifact.target_ref.ref_type);
                return (
                  (refType === 'validationcycle' && artifact.target_ref.ref_id === selectedCycleId)
                  || (refType === 'resultinterpretationpacket' && scopedPacketIds.has(artifact.target_ref.ref_id))
                );
              },
            );
            if (openCycleRaCandidates.length > 0) {
              const resolvedWatermarks = new Map<string, string>();
              for (const candidate of openCycleRaCandidates) {
                if (candidate.scientific_closure_proposal_watermark_hash) {
                  resolvedWatermarks.set(
                    candidate.runtime_artifact_id,
                    candidate.scientific_closure_proposal_watermark_hash,
                  );
                }
              }
              const missingPayloadWatermarkIds = openCycleRaCandidates
                .filter((candidate) => !resolvedWatermarks.has(candidate.runtime_artifact_id))
                .map((candidate) => candidate.runtime_artifact_id);
              if (
                missingPayloadWatermarkIds.length > 0
                && this.deps.piRuntimeRepo?.listResultAnalysisProposalWatermarks
              ) {
                try {
                  const projected = await this.deps.piRuntimeRepo.listResultAnalysisProposalWatermarks(
                    implId,
                    missingPayloadWatermarkIds,
                  );
                  for (const [artifactId, watermark] of projected) {
                    resolvedWatermarks.set(artifactId, watermark);
                  }
                } catch {
                  for (const id of missingPayloadWatermarkIds) {
                    failedWatermarkLookupArtifactIds.add(id);
                  }
                }
              }
              const receiptLookupCandidateIds = new Set(
                openCycleRaCandidates
                  .filter(
                    (candidate) =>
                      !resolvedWatermarks.has(candidate.runtime_artifact_id)
                      && !failedWatermarkLookupArtifactIds.has(candidate.runtime_artifact_id),
                  )
                  .map((candidate) => candidate.runtime_artifact_id),
              );
              if (receiptLookupCandidateIds.size > 0 && this.deps.piScientificInvocationRepo) {
                try {
                  if (this.deps.piScientificInvocationRepo.listCycleArtifactWatermarks) {
                    const watermarks = await this.deps.piScientificInvocationRepo.listCycleArtifactWatermarks(
                      implId,
                      selectedCycleId,
                    );
                    for (const item of watermarks) {
                      if (
                        receiptLookupCandidateIds.has(item.final_artifact_id)
                        && !resolvedWatermarks.has(item.final_artifact_id)
                      ) {
                        resolvedWatermarks.set(item.final_artifact_id, item.watermark_hash);
                      }
                    }
                  } else if (this.deps.piScientificInvocationRepo.listByCycle) {
                    const receipts = await this.deps.piScientificInvocationRepo.listByCycle(
                      implId,
                      selectedCycleId,
                    );
                    for (const receipt of receipts) {
                      const finalArtifactId = receipt.result?.final_runtime_artifact?.runtime_artifact_id;
                      if (
                        finalArtifactId
                        && receiptLookupCandidateIds.has(finalArtifactId)
                        && !resolvedWatermarks.has(finalArtifactId)
                      ) {
                        resolvedWatermarks.set(finalArtifactId, receipt.watermark_hash);
                      }
                    }
                  }
                } catch {
                  for (const id of receiptLookupCandidateIds) {
                    failedWatermarkLookupArtifactIds.add(id);
                  }
                }
              }
              if (resolvedWatermarks.size > 0) {
                scientificInvocationWatermarksByArtifactId = resolvedWatermarks;
              }
              const hasScientificProposalCandidate =
                resolvedWatermarks.size > 0
                || openCycleRaCandidates.some(
                  (candidate) =>
                    !failedWatermarkLookupArtifactIds.has(candidate.runtime_artifact_id)
                    && /\.scientific\.(sha256:[a-f0-9]{64})$/u.test(candidate.input_snapshot_ref.ref_id),
                );
              if (hasScientificProposalCandidate && this.deps.piCycleReadinessService) {
                const readiness = await this.deps.piCycleReadinessService
                  .evaluate(selectedCycleId)
                  .catch(() => null);
                currentOpenCycleWatermarkHash = readiness?.watermark.closure_input_hash ?? null;
              }
            }
          }

          const motiveIdentityIds = new Set(motiveIdentities.map((m) => m.motive_id));
          let hasVerifiedConsumedMotiveEvolutionDecision = false;
          for (const rec of humanConfirmations) {
            if (
              rec.status !== 'active'
              || rec.confirmed_by_actor_type !== 'human'
              || rec.confirmation_scope !== 'motive_evolution_decision'
              || !rec.consumed_at
              || !rec.consumed_by_ref
              || normalizedPaperImplementationRefType(rec.consumed_by_ref.ref_type) !== 'motiveevolutiondecision'
              || rec.consumed_by_ref.ref_id.trim().length === 0
              || motiveIdentityIds.size === 0
            ) {
              continue;
            }
            const coveredMotiveTargetIds = new Set(
              rec.target_refs
                .filter(
                  (ref) =>
                    normalizedPaperImplementationRefType(ref.ref_type) === 'coremotive'
                    && motiveIdentityIds.has(ref.ref_id)
                    && (ref.title_card_id == null
                      || !workspace.title_card_id
                      || ref.title_card_id === workspace.title_card_id),
                )
                .map((ref) => ref.ref_id),
            );
            if (coveredMotiveTargetIds.size === 0) continue;
            if (!this.deps.piMotiveRepo?.findMotiveEvolutionDecisionById) continue;
            const decision = await this.deps.piMotiveRepo
              .findMotiveEvolutionDecisionById(implId, rec.consumed_by_ref.ref_id)
              .catch(() => null);
            if (!decision) continue;
            const decisionConfRef = decision.confirmation_ref ?? null;
            const pointsBackToRecord = Boolean(
              decisionConfRef
              && normalizedPaperImplementationRefType(decisionConfRef.ref_type) === 'humanconfirmationrecord'
              && decisionConfRef.ref_id === rec.confirmation_record_id
              && (decisionConfRef.title_card_id == null
                || !workspace.title_card_id
                || decisionConfRef.title_card_id === workspace.title_card_id),
            );
            if (!pointsBackToRecord) continue;
            const sourceMotives = decision.source_motive_refs ?? [];
            const allSourcesCovered =
              sourceMotives.length > 0
              && sourceMotives.every(
                (srcRef) =>
                  normalizedPaperImplementationRefType(srcRef.ref_type) === 'coremotive'
                  && coveredMotiveTargetIds.has(srcRef.ref_id),
              );
            if (!allSourcesCovered) continue;
            hasVerifiedConsumedMotiveEvolutionDecision = true;
            break;
          }

          const scopedClaimIdSet = new Set(scopedClaims.map((claim) => claim.claim_candidate_id));
          const otherCycleClaimIds = new Set(
            claimCandidates
              .filter((claim) => !scopedClaimIdSet.has(claim.claim_candidate_id))
              .map((claim) => claim.claim_candidate_id),
          );
          const scopedDossierIdSet = new Set(scopedDossiers.map((dossier) => dossier.dossier_id));
          const otherCycleDossierIds = new Set(
            dossiers
              .filter((dossier) => !scopedDossierIdSet.has(dossier.dossier_id))
              .map((dossier) => dossier.dossier_id),
          );
          slotCoverageContext = {
            titleCardId: workspace.title_card_id,
            selectedCycleId,
            allKnownCycleIds,
            selectedClosure,
            selectedCycleIsRisky,
            currentOpenCycleWatermarkHash,
            cycleDiscoveryUnavailable,
            failedWatermarkLookupArtifactIds,
            scientificInvocationWatermarksByArtifactId,
            scopedPackets,
            scopedClaims,
            otherCycleClaimIds,
            scopedDossiers,
            otherCycleDossierIds,
            hasVerifiedCleanDossier,
            hasVerifiedHumanReviewedRiskyDossier,
            hasCompleteClaimTracePack,
            hasVerifiedConsumedMotiveEvolutionDecision,
            humanConfirmations,
            artifacts: runtimeArtifactSummaries,
            admissions: runtimeAdmissionSummaries,
          };
        }
      }
    }

    const { experiment: experimentProjection, writing_delivery: writingDeliverySummary } =
      await buildExperimentAndWritingProjection(
        {
          efAuthRepo: this.deps.efAuthRepo,
          efExecutionV2Repo: this.deps.efExecutionV2Repo,
          efScientificValidationRepo: this.deps.efScientificValidationRepo,
          efRealProviderIntakeService: this.deps.efRealProviderIntakeService,
          piExperimentLineageV2Repo: this.deps.piExperimentLineageV2Repo,
          piExperimentSpineV2Repo: this.deps.piExperimentSpineV2Repo,
          experimentPreparationRepo: this.deps.experimentPreparationRepo,
        },
        implId,
        writingPacketsForDelivery,
        selectedCycleIdForProjection,
      );

    const runtimeSlotCoverage = slotCoverageContext
      ? buildPaperWorkspaceRuntimeSlotCoverage({
          ...slotCoverageContext,
          latestPreparation: experimentProjection?.latest_preparation
            ? {
                preparation_id: experimentProjection.latest_preparation.preparation_id,
                confirmation_record_id: experimentProjection.latest_preparation.confirmation_record_id,
                source_kind: experimentProjection.latest_preparation.source_kind,
              }
            : null,
        })
      : null;

    if (experimentProjection) {
      if (experimentProjection.latest_preparation) {
        setLeaf('pi_exp_preview', 'done');
      }
      if (
        experimentProjection.has_historical_authorization_provenance
        || experimentProjection.authorization_state.flow_state === 'single_usable_pending_identity'
      ) {
        setLeaf('pi_exp_workorder_auth', 'done');
      } else if (
        experimentProjection.latest_preparation
        && !experimentProjection.has_non_real_provider_attempt
      ) {
        setLeaf('pi_exp_workorder_auth', 'waiting_human');
      }
      if (experimentProjection.latest_run?.queue_obligation_receipts_error) {
        alerts.push({
          code: 'N7_QUEUE_RECEIPT_VERIFICATION_FAILED',
          severity: 'warning',
          message: `最新实验 Run 的 N7 队列回执校验失败：${experimentProjection.latest_run.queue_obligation_receipts_error}`,
        });
      }
      if (experimentProjection.has_ambiguous_ef_attempt) {
        setLeaf('pi_exp_ef_run', 'blocked');
        alerts.push({
          code: 'EF_AMBIGUOUS_REMOTE_ATTEMPT',
          severity: 'error',
          message: '存在远端状态未核验或歧义中断的实验尝试，请先人工核查远端作业状态。',
        });
      } else if (
        !experimentProjection.has_non_real_provider_attempt
        && experimentProjection.latest_run
        && experimentProjection.latest_run.cells.length > 0
        && experimentProjection.latest_run.cells.every(
          (c) =>
            c.latest_attempt?.execution_mode === 'real_provider'
            && c.latest_attempt?.provenance === 'real_provider'
            && c.latest_attempt?.lifecycle_state === 'succeeded',
        )
      ) {
        setLeaf('pi_exp_ef_run', 'done');
      } else if (
        !experimentProjection.has_non_real_provider_attempt
        && experimentProjection.latest_run
        && experimentProjection.latest_run.cells.some(
          (c) =>
            c.latest_attempt != null
            && c.latest_attempt.execution_mode === 'real_provider'
            && c.latest_attempt.provenance === 'real_provider',
        )
      ) {
        setLeaf('pi_exp_ef_run', 'active');
      }
    }

    let auditCheckpointProjection: PaperWorkspaceAuditCheckpointProjectionResult | null = null;
    if (implId && this.deps.piAuditCheckpointRepo) {
      try {
        const auditRecords = await this.deps.piAuditCheckpointRepo.listAuditCheckpointRecords(implId);
        auditCheckpointProjection = buildPaperWorkspaceAuditCheckpointProjection({
          records: auditRecords,
          activeValidationCycleId: selectedCycleIdForProjection ?? null,
          activePreparationId: experimentProjection?.latest_preparation?.preparation_id ?? null,
          writingPackets: writingPacketsForDelivery,
        });
      } catch {
        auditCheckpointProjection = null;
        alerts.push({
          code: 'AUDIT_CHECKPOINTS_UNAVAILABLE',
          severity: 'warning',
          message: '审计检查点记录暂时不可读取，写作阶段暂按本地未纳管展示。',
        });
      }
    }

    if (activeGate.gate_kind === 'none' && auditCheckpointProjection?.pendingSignOffGate) {
      activeGate = auditCheckpointProjection.pendingSignOffGate;
    }

    // Ambiguous command overrides active gate priority so operator never bypasses reconciliation
    if (ambiguousCommands.length > 0) {
      alerts.push({
        code: 'WORKSPACE_AMBIGUOUS_COMMAND_BLOCKED',
        severity: 'error',
        message: `存在 ${ambiguousCommands.length} 条结果未明的高影响命令，请先人工核对并和解后再继续推进。`,
      });
      activeGate = {
        gate_kind: 'ambiguous_command_reconcile',
        label: '结果未明命令人工和解',
        checkpoint_id: ambiguousCommands[0].id,
        workflow_run_id: null,
        option_set_id: null,
        requires_rematerialize: false,
        allowed_actions: ['reconcile'],
        summary: '上一次高影响命令在完成前中断，请核对回执状态后执行和解。',
      };
    }

    // Materialize the 3-phase x 16-step x 52-leaf tree
    let totalCompleted = 0;
    // R44-P2-3: Only the primary topic_card workspace shares mutable active/parked shelf status
    // with its TitleCard. Downstream sibling papers (promoted_bridge / legacy_direct_paper_project)
    // keep independent workspace.shelf_status while still inheriting shared research_rejection.
    const effectiveShelfStatus: PaperWorkspaceProjection['shelf_status'] =
      workspace.shelf_status === 'rejected' || titleCard?.research_rejection != null
        ? 'rejected'
        : workspace.lineage_kind === 'topic_card' && titleCard
          ? titleCard.status === 'parked'
            ? 'parked'
            : 'active'
          : workspace.shelf_status;

    let writingPhaseDone = false;
    const phases: PaperWorkspacePhaseProjection[] = PAPER_WORKSPACE_LEAF_CATALOG.map((phaseDef) => {
      let phaseCompleted = 0;
      let phaseTotal = 0;
      let phaseHasActive = false;
      let phaseHasWaiting = false;
      let phaseHasBlocked = false;

      const steps: PaperWorkspaceStepProjection[] = phaseDef.steps.map((stepDef) => {
        let stepCompleted = 0;
        let stepHasActive = false;
        let stepHasWaiting = false;
        let stepHasBlocked = false;

        const leaves: PaperWorkspaceLeafProjection[] = stepDef.leaves.map((leafDef) => {
          const resolved = leafStatus.get(leafDef.key);
          const auditOverride = auditCheckpointProjection?.writingLeafOverrides.get(leafDef.key) ?? null;
          const authority: PaperWorkspaceLeafAuthority =
            auditOverride ? auditOverride.authority : stepDef.authority;
          const status: PaperWorkspaceLeafStatus = auditOverride
            ? auditOverride.status
            : stepDef.authority === 'local_unmanaged'
              ? 'todo'
              : (resolved?.status ?? 'todo');
          const detail = auditOverride ? auditOverride.detail : (resolved?.detail ?? null);

          if (status === 'done') stepCompleted += 1;
          if (status === 'active') stepHasActive = true;
          if (status === 'waiting_human') stepHasWaiting = true;
          if (status === 'blocked') stepHasBlocked = true;

          return {
            key: leafDef.key,
            label: leafDef.label,
            status,
            authority,
            human_gate: leafDef.human_gate,
            detail,
          };
        });

        phaseCompleted += stepCompleted;
        phaseTotal += leaves.length;
        if (stepHasActive) phaseHasActive = true;
        if (stepHasWaiting) phaseHasWaiting = true;
        if (stepHasBlocked) phaseHasBlocked = true;

        const stepAuthority: PaperWorkspaceLeafAuthority =
          stepDef.authority === 'backend_proven'
          || leaves.some((leaf) => leaf.authority === 'backend_proven')
            ? 'backend_proven'
            : 'local_unmanaged';

        const stepStatus: PaperWorkspaceLeafStatus =
          stepCompleted === leaves.length
            ? 'done'
            : stepHasBlocked
              ? 'blocked'
              : stepHasWaiting
                ? 'waiting_human'
                : stepHasActive || stepCompleted > 0
                  ? 'active'
                  : 'todo';

        return {
          key: stepDef.key,
          label: stepDef.label,
          status: stepStatus,
          authority: stepAuthority,
          completed_count: stepCompleted,
          total_count: leaves.length,
          leaves,
        };
      });

      totalCompleted += phaseCompleted;

      let statusTag = '未开始';
      let phaseStatus: PaperWorkspaceLeafStatus = 'todo';
      if (phaseDef.key === 'topic_selection') {
        if (effectiveShelfStatus === 'rejected') {
          statusTag = '研究已拒绝';
          phaseStatus = 'rejected';
        } else if (effectiveShelfStatus === 'parked') {
          statusTag = '已搁置';
          phaseStatus = 'parked';
        } else if (topicPhaseDone || phaseCompleted === phaseTotal) {
          statusTag = '已立项';
          phaseStatus = 'done';
        } else if (phaseHasWaiting) {
          statusTag = '待研究判断';
          phaseStatus = 'waiting_human';
        } else if (phaseHasActive || phaseCompleted > 0) {
          statusTag = '进行中';
          phaseStatus = 'active';
        }
      } else if (phaseDef.key === 'paper_implementation') {
        if (phaseCompleted === phaseTotal) {
          statusTag = '已收口';
          phaseStatus = 'done';
        } else if (phaseHasWaiting) {
          statusTag = '待研究判断';
          phaseStatus = 'waiting_human';
        } else if (implId || phaseCompleted > 0) {
          statusTag = '进行中';
          phaseStatus = 'active';
        }
      } else if (phaseDef.key === 'writing') {
        const cp4AggregateBlocked =
          auditCheckpointProjection?.summary.cp4_manuscript_cold_read.status === 'blocked';
        if (phaseHasBlocked || cp4AggregateBlocked) {
          statusTag = '审计阻塞';
          phaseStatus = 'blocked';
        } else if (phaseCompleted === phaseTotal && phaseTotal > 0) {
          statusTag = '已收口';
          phaseStatus = 'done';
          writingPhaseDone = true;
        } else if (phaseHasWaiting) {
          statusTag = '待研究判断';
          phaseStatus = 'waiting_human';
        } else if (writingDeliveryDone || phaseHasActive || phaseCompleted > 0) {
          statusTag = '进行中';
          phaseStatus = 'active';
        }
      }

      return {
        key: phaseDef.key,
        label: phaseDef.label,
        status_tag: statusTag,
        status: phaseStatus,
        completed_count: phaseCompleted,
        total_count: phaseTotal,
        steps,
      };
    });

    const currentPhase: PaperWorkspaceProjection['current_phase'] = writingDeliveryDone
      ? 'writing'
      : topicPhaseDone || implId
        ? 'paper_implementation'
        : 'topic_selection';

    const currentStageLabel =
      effectiveShelfStatus === 'rejected'
        ? '选题 · 研究已拒绝'
        : effectiveShelfStatus === 'parked'
          ? '选题 · 已搁置'
          : currentPhase === 'writing'
            ? '正文起草与核验'
            : currentPhase === 'paper_implementation'
              ? '论文实施与实验验证'
              : activeGate.gate_kind !== 'none'
                ? activeGate.label
                : '选题与研究问题收敛';

    const statusBadge =
      ambiguousCommands.length > 0
        ? '需要人工核对'
        : effectiveShelfStatus === 'rejected'
          ? '研究已拒绝'
          : effectiveShelfStatus === 'parked'
            ? '已搁置'
            : activeGate.gate_kind !== 'none'
              ? '需要你的研究判断'
              : writingPhaseDone
                ? '写作已收口'
                : writingDeliveryDone
                  ? '写作交付包已就绪'
                  : '就绪';

    const auditCheckpoints: PaperWorkspaceAuditCheckpointsSummary | null =
      auditCheckpointProjection?.summary ?? null;

    return {
      workspace_id: workspace.id,
      lineage_kind: workspace.lineage_kind,
      shelf_status: effectiveShelfStatus,
      current_phase: currentPhase,
      current_stage_label: currentStageLabel,
      status_badge: statusBadge,
      next_stop_label: activeGate.gate_kind !== 'none' ? activeGate.label : '按研究进度继续推进',
      active_gate: activeGate,
      alerts,
      delete_eligibility: deleteEligibility,
      total_leaf_count: PAPER_WORKSPACE_TOTAL_LEAF_COUNT,
      completed_leaf_count: totalCompleted,
      phases,
      experiment: experimentProjection,
      writing_delivery: writingDeliverySummary,
      runtime_slot_coverage: runtimeSlotCoverage,
      audit_checkpoints: auditCheckpoints,
    };
  }
}
