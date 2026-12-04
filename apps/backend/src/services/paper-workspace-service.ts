import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AdoptPaperWorkspaceRequest,
  BranchPaperWorkspaceDirectionRequest,
  CreatePaperWorkspaceRequest,
  CreatePaperWorkspaceThreadRequest,
  DeletePaperWorkspaceRequest,
  PaperWorkspaceCommandLedgerRecord,
  PaperWorkspaceListItem,
  PaperWorkspaceMaterialDiffResponse,
  PaperWorkspaceMaterialEntry,
  PaperWorkspaceProjection,
  PaperWorkspaceRecord,
  PaperWorkspaceThreadRecord,
  PaperWorkspaceThreadSnapshot,
  UpdatePaperWorkspaceRequest,
  UpdatePaperWorkspaceThreadRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type {
  CreateTitleCardRequest,
  TitleCardDTO,
  UpdateTitleCardRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/title-card-management-contracts';
import { AppError } from '../errors/app-error.js';
import {
  directoriesOverlap,
  normalizeCanonicalDir,
} from '../repositories/in-memory-paper-workspace-repository.js';
import type { PaperWorkspaceRepository } from '../repositories/paper-workspace-repository.js';
import type { ResearchLifecycleRepository } from '../repositories/research-lifecycle-repository.js';
import type { PaperImplementationRepository } from '../repositories/paper-implementation.repository.js';
import type { TopicSelectionV1cPaperProjectBridgeRepository } from '../repositories/topic-selection-v1c-paper-project-bridge.repository.js';
import type { TopicSelectionV1bIntakeRepository } from '../repositories/topic-selection-v1b-intake.repository.js';
import {
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION,
  type TopicSelectionV1bWorkflowHarnessTracePayload,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-workflow-harness-contracts';
import type { TopicSelectionResearchCheckpointRepository } from '../repositories/topic-selection-research-checkpoint.repository.js';
import type { TopicSelectionEvidenceMapRepository } from '../repositories/topic-selection-evidence-map.repository.js';
import type { TopicSelectionNeedValidationRepository } from '../repositories/topic-selection-need-validation.repository.js';
import type { TopicSelectionV1bResearchSliceRepository } from '../repositories/topic-selection-v1b-research-slice.repository.js';
import type { TopicSelectionV1bTopicQuestionRepository } from '../repositories/topic-selection-v1b-topic-question.repository.js';
import type { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import type { TopicSelectionV1bRunCoordinatorService } from './topic-selection-v1b-run-coordinator-service.js';
import type { PaperWorkspaceProjectionService } from './paper-workspace-projection-service.js';

export interface TitleCardManager {
  createTitleCard(input: CreateTitleCardRequest): Promise<TitleCardDTO>;
  getTitleCard(titleCardId: string): Promise<TitleCardDTO>;
  updateTitleCard(titleCardId: string, input: UpdateTitleCardRequest): Promise<TitleCardDTO>;
}

export interface TopicProfileCreator {
  createTopicProfile(input: {
    topic_id: string;
    name: string;
    is_active?: boolean;
    initial_pull_pending?: boolean;
    include_keywords?: string[];
    exclude_keywords?: string[];
    venue_filters?: string[];
  }): Promise<{ topic_id: string }>;
}

export interface WorkspacePathGuard {
  assertWorkspaceDirAllowed(workspaceDir: string): Promise<string>;
  readWorkspaceFileSafe(workspaceDir: string, relPath: string): Promise<Buffer>;
  reserveWorkspaceDir?(ownerId: string, workspaceDir: string): Promise<void>;
  releaseWorkspaceDir?(ownerId: string): Promise<void>;
  reconcileWorkspaceDirReservations?(activeWorkspaceIds: readonly string[]): Promise<number>;
}

export interface PaperWorkspaceServiceDeps {
  workspaceRepo: PaperWorkspaceRepository;
  projectionService: PaperWorkspaceProjectionService;
  titleCardManager?: TitleCardManager;
  titleCardBasketReader?: {
    getEvidenceBasket(titleCardId: string): Promise<{ items: Array<{ literature_id: string }> }>;
  };
  literatureScopeReader?: {
    listTopicScopesByLiteratureId(literatureId: string): Promise<Array<{ topicId: string }>>;
  };
  topicProfileReader?: {
    listTopicProfiles(): Promise<Array<{ id: string; name: string }>>;
  };
  topicProfileCreator?: TopicProfileCreator;
  researchLifecycleRepo?: ResearchLifecycleRepository;
  bridgeRepo?: TopicSelectionV1cPaperProjectBridgeRepository;
  piRepo?: PaperImplementationRepository;
  v1bIntakeRepo?: TopicSelectionV1bIntakeRepository;
  v1bSliceRepo?: TopicSelectionV1bResearchSliceRepository;
  v1bQuestionRepo?: TopicSelectionV1bTopicQuestionRepository;
  evidenceMapRepo?: TopicSelectionEvidenceMapRepository;
  needValidationRepo?: TopicSelectionNeedValidationRepository;
  checkpointRepo?: TopicSelectionResearchCheckpointRepository;
  controlPlane?: TopicSelectionControlPlaneService;
  v1bRunCoordinator?: Pick<TopicSelectionV1bRunCoordinatorService, 'getRunState' | 'inspectPendingHalt'>;
  pathGuard?: WorkspacePathGuard;
  verifyOrphanedCommandOutcome?: (
    cmd: PaperWorkspaceCommandLedgerRecord,
  ) => Promise<{
    claim_status: 'completed' | 'failed_recoverable';
    receipt_ref: Record<string, unknown>;
  } | null>;
  restrictedDirs?: string[];
  now?: () => string;
}

const DEFAULT_RESTRICTED_BASENAMES = new Set(['.git', 'node_modules', 'runtime']);

function sha256Hex(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function validateSafeRelativePath(relPath: string): string {
  const normalized = path.posix.normalize(relPath.replace(/\\/g, '/')).replace(/^\/+/, '');
  if (
    normalized.length === 0
    || normalized === '.'
    || normalized === '..'
    || normalized.startsWith('../')
    || path.isAbsolute(relPath)
  ) {
    throw new AppError(400, 'INVALID_PAYLOAD', `Invalid workspace relative path: "${relPath}".`);
  }
  return normalized;
}

export class PaperWorkspaceService {
  private readonly now: () => string;
  private readonly workspaceUpdateChains = new Map<string, Promise<unknown>>();

  constructor(private readonly deps: PaperWorkspaceServiceDeps) {
    this.now = deps.now ?? (() => new Date().toISOString());
  }

  /**
   * R18-P2-3: Serialize concurrent metadata updates per workspace in-process (complementing the
   * single-transaction advisory lock in PrismaPaperWorkspaceRepository) so concurrent renames
   * commit TitleCard and PaperWorkspace in identical order across both Prisma and in-memory stores.
   */
  private withWorkspaceUpdateLock<T>(workspaceId: string, fn: () => Promise<T>): Promise<T> {
    const prior = this.workspaceUpdateChains.get(workspaceId) ?? Promise.resolve();
    const run = prior.then(fn);
    const tracked = run
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        if (this.workspaceUpdateChains.get(workspaceId) === tracked) {
          this.workspaceUpdateChains.delete(workspaceId);
        }
      });
    this.workspaceUpdateChains.set(workspaceId, tracked);
    return run;
  }

  private async validateAndPrepareWorkspaceDir(rawDir: string): Promise<string> {
    if (typeof rawDir !== 'string' || rawDir.trim().length === 0) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'workspace_dir must be a non-empty absolute path.');
    }
    if (!path.isAbsolute(rawDir.trim())) {
      throw new AppError(400, 'INVALID_PAYLOAD', `workspace_dir must be an absolute path: "${rawDir}".`);
    }

    const canonical = normalizeCanonicalDir(rawDir.trim());
    const parsed = path.parse(canonical);
    if (canonical === parsed.root) {
      throw new AppError(
        400,
        'WORKSPACE_DIR_RESTRICTED',
        'Filesystem root directory cannot be used as a paper workspace directory.',
      );
    }

    for (const restricted of this.deps.restrictedDirs ?? []) {
      if (directoriesOverlap(restricted, canonical)) {
        throw new AppError(
          403,
          'WORKSPACE_DIR_RESTRICTED',
          `Workspace directory "${canonical}" overlaps a restricted system or runtime directory.`,
          { restricted_dir: restricted },
        );
      }
    }

    const verifiedDir = this.deps.pathGuard
      ? await this.deps.pathGuard.assertWorkspaceDirAllowed(canonical)
      : canonical;

    await fs.mkdir(verifiedDir, { recursive: true });
    return normalizeCanonicalDir(verifiedDir);
  }

  async createWorkspace(input: CreatePaperWorkspaceRequest): Promise<{
    workspace: PaperWorkspaceRecord;
    thread: PaperWorkspaceThreadRecord;
    projection: PaperWorkspaceProjection;
  }> {
    const displayTitle = input.display_title.trim();
    if (displayTitle.length === 0) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'display_title cannot be empty.');
    }

    const workspaceDir = await this.validateAndPrepareWorkspaceDir(input.workspace_dir);
    // Pre-check directory overlap before creating any TitleCard or TopicProfile to avoid orphan records
    const overlapping = await this.deps.workspaceRepo.findOverlappingWorkspace(workspaceDir);
    if (overlapping) {
      throw new AppError(
        409,
        'WORKSPACE_DIR_OVERLAP',
        `Workspace directory "${workspaceDir}" overlaps with existing workspace "${overlapping.id}" (${overlapping.workspace_dir}).`,
        {
          existing_workspace_id: overlapping.id,
          existing_workspace_dir: overlapping.workspace_dir,
        },
      );
    }

    const now = this.now();
    const workspaceId = `pw_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const threadId = `pwt_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const defaultProvider = input.default_provider ?? 'codex';
    const defaultAutonomyMode = input.default_autonomy_mode ?? 'stop_at_human_gates';
    const brief = (input.brief ?? input.research_question ?? displayTitle).trim() || displayTitle;
    const explicitTopicId = input.literature_topic_id?.trim() || null;
    const generatedTopicId = `TOPIC-${workspaceId.slice(3, 11).toUpperCase()}`;
    const generatedTitleCardId = `tc_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

    // R9-P1-1: Reserve workspace directory in the shared cross-process filesystem protocol
    // BEFORE DB insertion so two local backends on separate PostgreSQL databases cannot
    // register overlapping workspace directories.
    let dirReserved = false;
    if (this.deps.pathGuard?.reserveWorkspaceDir) {
      await this.deps.pathGuard.reserveWorkspaceDir(workspaceId, workspaceDir);
      dirReserved = true;
    }

    let workspace: PaperWorkspaceRecord;
    let thread: PaperWorkspaceThreadRecord;
    try {
      const created = await this.deps.workspaceRepo.createWorkspaceWithInitialThread(
        {
          id: workspaceId,
          display_title: displayTitle,
          workspace_dir: workspaceDir,
          shelf_status: 'active',
          lineage_kind: 'topic_card',
          title_card_id: null,
          literature_topic_id: explicitTopicId,
          default_provider: defaultProvider,
          default_autonomy_mode: defaultAutonomyMode,
          last_active_thread_id: threadId,
          now,
        },
        {
          id: threadId,
          workspace_id: workspaceId,
          title: input.initial_thread_title?.trim() || '研究方向与问题收敛',
          provider: defaultProvider,
          autonomy_mode: defaultAutonomyMode,
          now,
        },
        {
          create_title_card: this.deps.titleCardManager
            ? {
                id: generatedTitleCardId,
                working_title: displayTitle,
                brief,
                status: 'active',
                fallbackCreate: () =>
                  this.deps.titleCardManager!.createTitleCard({
                    working_title: displayTitle,
                    brief,
                    status: 'active',
                  }),
              }
            : undefined,
          create_topic_profile:
            !explicitTopicId && this.deps.topicProfileCreator
              ? {
                  id: generatedTopicId,
                  name: displayTitle,
                  fallbackCreate: () =>
                    this.deps.topicProfileCreator!.createTopicProfile({
                      topic_id: generatedTopicId,
                      name: displayTitle,
                      is_active: true,
                      initial_pull_pending: false,
                    }),
                }
              : undefined,
        },
      );
      workspace = created.workspace;
      thread = created.thread;
    } catch (err) {
      if (dirReserved) {
        await this.deps.pathGuard?.releaseWorkspaceDir?.(workspaceId).catch(() => {});
      }
      throw err;
    }

    const projection = await this.deps.projectionService.projectWorkspace(workspace);
    return { workspace, thread, projection };
  }

  /**
   * Idempotent adoption of existing domain records (TitleCard, acceptedBridge, or legacy PaperProject).
   */
  async adoptWorkspace(input: AdoptPaperWorkspaceRequest): Promise<{
    workspace: PaperWorkspaceRecord;
    threads: PaperWorkspaceThreadRecord[];
    adopted_existing: boolean;
    waiting_run_disambiguation_required: boolean;
    candidate_waiting_workflow_run_ids: string[];
    projection: PaperWorkspaceProjection;
  }> {
    const hasBridge = Boolean(input.accepted_bridge_id);
    const hasPaperProject = Boolean(input.paper_project_id);
    const hasTitleCard = Boolean(input.title_card_id);

    if (!hasBridge && !hasPaperProject && !hasTitleCard) {
      throw new AppError(
        400,
        'INVALID_PAYLOAD',
        'adoptWorkspace requires at least one of title_card_id, accepted_bridge_id, or paper_project_id.',
      );
    }

    // Check idempotent existing adoption first
    let existing: PaperWorkspaceRecord | null = null;
    if (input.accepted_bridge_id) {
      existing = await this.deps.workspaceRepo.findWorkspaceByAcceptedBridgeId(
        input.accepted_bridge_id,
      );
    } else if (input.paper_project_id && !hasTitleCard) {
      existing = await this.deps.workspaceRepo.findWorkspaceByPaperProjectId(
        input.paper_project_id,
      );
    } else if (input.title_card_id && !hasPaperProject) {
      existing = await this.deps.workspaceRepo.findTopicCardWorkspace(input.title_card_id);
    }

    if (existing) {
      const [threads, projection, liveLineage] = await Promise.all([
        this.deps.workspaceRepo.listThreadsByWorkspace(existing.id),
        this.deps.projectionService.projectWorkspace(existing),
        this.resolveLivePromotedLineage(existing),
      ]);
      const pendingCandidates =
        existing.title_card_id && !existing.adopted_waiting_workflow_run_id
          ? await this.discoverWaitingV1bRunIds(existing.title_card_id)
          : [];
      return {
        workspace: {
          ...existing,
          shelf_status: projection.shelf_status,
          paper_project_id: liveLineage.paper_project_id,
          implementation_project_id: liveLineage.implementation_project_id,
        },
        threads,
        adopted_existing: true,
        waiting_run_disambiguation_required: pendingCandidates.length > 1,
        candidate_waiting_workflow_run_ids: pendingCandidates.length > 1 ? pendingCandidates : [],
        projection,
      };
    }

    const workspaceDir = await this.validateAndPrepareWorkspaceDir(input.workspace_dir);
    const now = this.now();
    const defaultProvider = input.default_provider ?? 'codex';
    const defaultAutonomyMode = input.default_autonomy_mode ?? 'stop_at_human_gates';
    const workspaceId = `pw_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const threadId = `pwt_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

    let lineageKind: PaperWorkspaceRecord['lineage_kind'];
    let displayTitle = input.display_title?.trim() ?? '';
    let shelfStatus: PaperWorkspaceRecord['shelf_status'] = 'active';
    let titleCardId: string | null = input.title_card_id ?? null;
    let acceptedBridgeId: string | null = null;
    let paperProjectId: string | null = null;
    let implementationProjectId: string | null = null;
    let adoptedWaitingWorkflowRunId: string | null = input.adopted_waiting_workflow_run_id ?? null;
    const candidateWaitingRunIds: string[] = [];
    let waitingRunDisambiguationRequired = false;

    if (input.accepted_bridge_id) {
      lineageKind = 'promoted_bridge';
      acceptedBridgeId = input.accepted_bridge_id;
      const bridge = this.deps.bridgeRepo
        ? await this.deps.bridgeRepo.findBridgeById(input.accepted_bridge_id)
        : null;
      if (this.deps.bridgeRepo && !bridge) {
        throw new AppError(
          404,
          'NOT_FOUND',
          `TopicSelectionPaperProjectBridge "${input.accepted_bridge_id}" not found.`,
        );
      }
      if (bridge) {
        titleCardId = bridge.title_card_id;
        paperProjectId = bridge.target_paper_project_ref?.ref_id ?? null;
      }
      if (this.deps.piRepo) {
        const piProject = await this.deps.piRepo
          .findProjectByBridgeId(input.accepted_bridge_id)
          .catch(() => null);
        if (piProject) {
          implementationProjectId = piProject.implementation_project_id;
          if (!paperProjectId && piProject.target_paper_project_ref?.ref_id) {
            paperProjectId = piProject.target_paper_project_ref.ref_id;
          }
        }
      }
      if (!displayTitle && titleCardId && this.deps.titleCardManager) {
        const card = await this.deps.titleCardManager.getTitleCard(titleCardId).catch(() => null);
        if (card) displayTitle = card.working_title;
      }
      if (!displayTitle) {
        displayTitle = `晋升论文 ${acceptedBridgeId.slice(0, 8)}`;
      }
    } else if (input.paper_project_id) {
      lineageKind = 'legacy_direct_paper_project';
      paperProjectId = input.paper_project_id;
      const project = this.deps.researchLifecycleRepo
        ? await this.deps.researchLifecycleRepo.findPaperById(input.paper_project_id)
        : null;
      if (this.deps.researchLifecycleRepo && !project) {
        throw new AppError(404, 'NOT_FOUND', `PaperProject "${input.paper_project_id}" not found.`);
      }
      if (project) {
        // R9-P2-4: Verify whether a directly created legacy PaperProject's titleCardId actually
        // exists as a TitleCard row; leave unbound (null) on confirmed 404, while propagating
        // transient lookup errors so rename/park never fail later with spurious 503s.
        if (project.titleCardId) {
          if (this.deps.titleCardManager) {
            try {
              await this.deps.titleCardManager.getTitleCard(project.titleCardId);
              titleCardId = project.titleCardId;
            } catch (err) {
              if (err instanceof AppError && err.statusCode === 404) {
                titleCardId = null;
              } else {
                throw err;
              }
            }
          } else {
            titleCardId = project.titleCardId;
          }
        }
        if (!displayTitle) displayTitle = project.title;
      }
      if (!displayTitle) {
        displayTitle = `存量论文 ${paperProjectId.slice(0, 8)}`;
      }
    } else {
      lineageKind = 'topic_card';
      titleCardId = input.title_card_id!;
      const card = this.deps.titleCardManager
        ? await this.deps.titleCardManager.getTitleCard(titleCardId)
        : null;
      if (card) {
        if (!displayTitle) displayTitle = card.working_title;
        if (card.research_rejection != null) {
          shelfStatus = 'rejected';
        } else if (card.status === 'parked') {
          shelfStatus = 'parked';
        }
      }
      if (!displayTitle) {
        displayTitle = `选题 ${titleCardId.slice(0, 8)}`;
      }

      // Discover genuinely waiting v1b workflow_run_ids if not explicitly provided
      if (!adoptedWaitingWorkflowRunId && titleCardId) {
        const candidates = await this.discoverWaitingV1bRunIds(titleCardId);
        if (candidates.length === 1) {
          adoptedWaitingWorkflowRunId = candidates[0]!;
        } else if (candidates.length > 1) {
          waitingRunDisambiguationRequired = true;
          candidateWaitingRunIds.push(...candidates);
        }
      }
    }

    // R16-P2-7: Validate explicit adopted_waiting_workflow_run_id ownership before persisting
    // so a nonexistent or foreign TitleCard's workflow run can never be bound onto this workspace.
    if (input.adopted_waiting_workflow_run_id !== undefined && input.adopted_waiting_workflow_run_id !== null) {
      adoptedWaitingWorkflowRunId = await this.assertWorkflowRunBelongsToTitleCard(
        titleCardId,
        input.adopted_waiting_workflow_run_id,
      );
    }

    const overlapping = await this.deps.workspaceRepo.findOverlappingWorkspace(workspaceDir);
    if (overlapping) {
      throw new AppError(
        409,
        'WORKSPACE_DIR_OVERLAP',
        `Workspace directory "${workspaceDir}" overlaps with existing workspace "${overlapping.id}" (${overlapping.workspace_dir}).`,
        {
          existing_workspace_id: overlapping.id,
          existing_workspace_dir: overlapping.workspace_dir,
        },
      );
    }

    // R4-P2-7: Resolve existing literature topic lineage on adoption; leave unresolved scope
    // unbound (null) rather than synthesizing a fresh empty TOPIC-xxxx profile.
    const resolvedTopicId =
      input.literature_topic_id?.trim()
      || (await this.resolveExistingLiteratureTopicId(titleCardId, displayTitle));

    // R9-P1-1: Reserve workspace directory in the shared filesystem protocol on adoption too
    let dirReserved = false;
    if (this.deps.pathGuard?.reserveWorkspaceDir) {
      await this.deps.pathGuard.reserveWorkspaceDir(workspaceId, workspaceDir);
      dirReserved = true;
    }

    let workspace: PaperWorkspaceRecord;
    let thread: PaperWorkspaceThreadRecord;
    try {
      const created = await this.deps.workspaceRepo.createWorkspaceWithInitialThread(
        {
          id: workspaceId,
          display_title: displayTitle,
          workspace_dir: workspaceDir,
          shelf_status: shelfStatus,
          lineage_kind: lineageKind,
          title_card_id: titleCardId,
          literature_topic_id: resolvedTopicId,
          accepted_bridge_id: acceptedBridgeId,
          paper_project_id: paperProjectId,
          implementation_project_id: implementationProjectId,
          adopted_waiting_workflow_run_id: adoptedWaitingWorkflowRunId,
          default_provider: defaultProvider,
          default_autonomy_mode: defaultAutonomyMode,
          last_active_thread_id: threadId,
          now,
        },
        {
          id: threadId,
          workspace_id: workspaceId,
          title: '主研究会话',
          provider: defaultProvider,
          autonomy_mode: defaultAutonomyMode,
          now,
        },
      );
      workspace = created.workspace;
      thread = created.thread;
    } catch (err) {
      if (dirReserved) {
        await this.deps.pathGuard?.releaseWorkspaceDir?.(workspaceId).catch(() => {});
      }
      throw err;
    }

    const projection = await this.deps.projectionService.projectWorkspace(workspace);
    return {
      workspace,
      threads: [thread],
      adopted_existing: false,
      waiting_run_disambiguation_required: waitingRunDisambiguationRequired,
      candidate_waiting_workflow_run_ids: candidateWaitingRunIds,
      projection,
    };
  }

  private async discoverWaitingV1bRunIds(titleCardId: string): Promise<string[]> {
    const runIds = new Set<string>();
    const [allIntakes, allOptionSets, checkpoints, evidenceMaps, validatedNeeds, objections] = await Promise.all([
      this.deps.v1bIntakeRepo?.listIntakeSnapshotsByTitleCardId(titleCardId).catch(() => []) ?? [],
      this.deps.v1bSliceRepo?.listOptionSetsByTitleCardId(titleCardId).catch(() => []) ?? [],
      this.deps.checkpointRepo?.listCheckpointsByTitleCardId(titleCardId).catch(() => []) ?? [],
      this.deps.evidenceMapRepo?.listEvidenceMapsByTitleCardId(titleCardId).catch(() => []) ?? [],
      this.deps.needValidationRepo?.listValidatedNeedsByTitleCardId(titleCardId).catch(() => []) ?? [],
      this.deps.checkpointRepo?.listObjectionsByTitleCardId?.(titleCardId).catch(() => []) ?? [],
    ]);

    // R28-P2-1: Apply the current-gap lineage filter before auto-binding or offering waiting v1b
    // runs for disambiguation so an older superseded gap's run is never bound onto a newer gap.
    const evidenceCheckpoint = checkpoints.find(
      (c) => c.checkpoint_kind === 'evidence_landscape' && c.current_checkpoint_key != null,
    );
    const gapCheckpoint = checkpoints.find(
      (c) => c.checkpoint_kind === 'gap_selection' && c.current_checkpoint_key != null,
    );
    const blockingGapObjections = objections.filter(
      (obj) =>
        obj.checkpoint_kind === 'gap_selection'
        && (obj.severity === 'blocking' || obj.severity === 'critical'),
    );
    let hasOpenBlockingGapObjection = false;
    for (const obj of blockingGapObjections) {
      const resolution = await this.deps.checkpointRepo
        ?.findObjectionResolutionByObjectionId?.(obj.research_objection_id)
        .catch(() => null);
      if (!resolution) {
        hasOpenBlockingGapObjection = true;
        break;
      }
    }
    const currentMap = evidenceMaps.find((m) => m.status === 'ready' && m.freshness_status === 'current') ?? null;
    const currentValidatedNeed =
      !hasOpenBlockingGapObjection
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

    let intakes = allIntakes;
    let optionSets = allOptionSets;
    let allowedRunIds: Set<string> | null = null;
    if (currentValidatedNeed) {
      const bundles = await this.deps.needValidationRepo
        ?.listV1aToV1bInputBundlesByValidatedNeedId(currentValidatedNeed.validated_need_id)
        .catch(() => []) ?? [];
      const currentMatchingBundle =
        bundles.find(
          (bundle) =>
            bundle.evidence_map_ref?.ref_id === currentValidatedNeed.evidence_map_ref?.ref_id
            && bundle.human_decision_ref?.ref_id === currentValidatedNeed.human_decision_id,
        ) ?? null;
      if (!currentMatchingBundle) {
        return [];
      }
      intakes = allIntakes.filter(
        (snap) => snap.v1b_input_bundle_id === currentMatchingBundle.v1b_input_bundle_id,
      );
      if (intakes.length === 0) {
        return [];
      }
      allowedRunIds = new Set(
        intakes
          .map((snap) => snap.workflow_run_id)
          .filter((id): id is string => typeof id === 'string' && id.trim().length > 0),
      );
      optionSets = allOptionSets.filter(
        (optSet) =>
          (optSet.workflow_run_id != null && allowedRunIds!.has(optSet.workflow_run_id))
          || (!optSet.workflow_run_id
            && optSet.v1b_input_bundle_id === currentMatchingBundle.v1b_input_bundle_id),
      );
    } else if (
      hasOpenBlockingGapObjection
      || evidenceCheckpoint?.status === 'pending'
      || gapCheckpoint?.status === 'pending'
      || evidenceMaps.length > 0
    ) {
      return [];
    }
    for (const intake of intakes) {
      if (!intake.workflow_run_id) continue;
      // R9-P1-2: Resolve N2 completion strictly for THIS run's intake / admitted N2 authority
      // so a profile created by Run A on a shared input bundle never masks Run B's pending N2 gate!
      let runHasAdmittedN2: boolean | null = null;
      if (this.deps.v1bRunCoordinator) {
        const state = await this.deps.v1bRunCoordinator
          .getRunState(intake.workflow_run_id)
          .catch(() => null);
        if (state && state.nodes.some((n) => n.attempt_count > 0)) {
          const n2Node = state.nodes.find(
            (n) => n.node_id === 'topic-selection.v1b.record-research-constraint-profile.v1',
          );
          runHasAdmittedN2 = Boolean(n2Node?.latest_admitted?.authority_ref?.ref_id);
        }
      }
      if (runHasAdmittedN2 === null && this.deps.controlPlane) {
        const artifacts = await this.deps.controlPlane
          .listArtifactRefsByWorkflowRunId(intake.workflow_run_id)
          .catch(() => []);
        const traceArtifacts = artifacts.filter((art) => {
          const trace = art.payload as unknown as TopicSelectionV1bWorkflowHarnessTracePayload | null;
          return (
            art.artifact_kind === 'trace'
            && trace?.payload_schema === TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION
          );
        });
        if (traceArtifacts.length > 0) {
          runHasAdmittedN2 = traceArtifacts.some((art) => {
            const trace = art.payload as unknown as TopicSelectionV1bWorkflowHarnessTracePayload;
            return (
              trace.node_id === 'topic-selection.v1b.record-research-constraint-profile.v1'
              && Boolean(trace.result?.authority_ref?.ref_id)
              && (trace.result.gate_status === 'admitted'
                || trace.result.gate_status === 'admitted_with_warnings'
                || trace.result.route_decision === 'invoke_next')
            );
          });
        }
      }
      if (runHasAdmittedN2 === false) {
        runIds.add(intake.workflow_run_id);
        continue;
      }
      if (runHasAdmittedN2 === null) {
        const profiles = await this.deps.v1bIntakeRepo
          ?.listResearchConstraintProfilesByBundleId(intake.v1b_input_bundle_id)
          .catch(() => []) ?? [];
        const intakeProfiles = profiles.filter(
          (p) => !p.v1b_intake_snapshot_id || p.v1b_intake_snapshot_id === intake.v1b_intake_snapshot_id,
        );
        if (intakeProfiles.length === 0) {
          runIds.add(intake.workflow_run_id);
        }
      }
    }
    for (const optSet of optionSets) {
      if (optSet.status === 'ready_for_selection' && optSet.workflow_run_id) {
        runIds.add(optSet.workflow_run_id);
      }
    }
    // R6-P2-4: Also discover any run waiting at a pending N7 question_contract checkpoint
    // via its frozen contract record or admitted N7 trace so adoption triggers disambiguation.
    const pendingN7Checkpoint = checkpoints.find(
      (c) => c.checkpoint_kind === 'question_contract' && c.current_checkpoint_key != null && c.status === 'pending',
    );
    if (pendingN7Checkpoint?.target_ref?.ref_id) {
      const contractId = pendingN7Checkpoint.target_ref.ref_id;
      const contract = await this.deps.v1bQuestionRepo
        ?.findTopicQuestionContractById(contractId)
        .catch(() => null);
      if (contract?.created_by_workflow_run_id) {
        if (!allowedRunIds || allowedRunIds.has(contract.created_by_workflow_run_id)) {
          runIds.add(contract.created_by_workflow_run_id);
        }
      } else if (this.deps.controlPlane) {
        for (const intake of intakes) {
          if (!intake.workflow_run_id || runIds.has(intake.workflow_run_id)) continue;
          const artifacts = await this.deps.controlPlane
            .listArtifactRefsByWorkflowRunId(intake.workflow_run_id)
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
            runIds.add(intake.workflow_run_id);
          }
        }
      }
    }
    if (this.deps.v1bRunCoordinator) {
      for (const intake of intakes) {
        if (!intake.workflow_run_id || runIds.has(intake.workflow_run_id)) continue;
        const runState = await this.deps.v1bRunCoordinator
          .getRunState(intake.workflow_run_id)
          .catch(() => null);
        const pendingHalt = runState
          ? this.deps.v1bRunCoordinator.inspectPendingHalt?.(runState) ?? null
          : null;
        if (
          pendingHalt
          && pendingHalt.node_id === 'topic-selection.v1b.decide-value-disposition.v1'
          && pendingHalt.loopback_target_node_id === 'topic-selection.v1b.materialize-topic-question-contract.v1'
        ) {
          runIds.add(intake.workflow_run_id);
        }
      }
    }
    return Array.from(runIds);
  }

  private async resolveExistingLiteratureTopicId(
    titleCardId: string | null,
    displayTitle: string,
  ): Promise<string | null> {
    if (titleCardId && this.deps.titleCardBasketReader && this.deps.literatureScopeReader) {
      const basket = await this.deps.titleCardBasketReader
        .getEvidenceBasket(titleCardId)
        .catch(() => null);
      const candidateTopics = new Set<string>();
      for (const item of basket?.items ?? []) {
        const scopes = await this.deps.literatureScopeReader
          .listTopicScopesByLiteratureId(item.literature_id)
          .catch(() => []);
        for (const scope of scopes) {
          if (scope.topicId) {
            candidateTopics.add(scope.topicId);
          }
        }
      }
      if (candidateTopics.size === 1) {
        return Array.from(candidateTopics)[0]!;
      }
      if (candidateTopics.size > 1) {
        // Ambiguous across multiple topics -> leave unresolved rather than guessing
        return null;
      }
    }

    const trimmedTitle = displayTitle.trim().toLowerCase();
    if (trimmedTitle && this.deps.topicProfileReader) {
      const profiles = await this.deps.topicProfileReader.listTopicProfiles().catch(() => []);
      const exactMatches = profiles.filter(
        (profile) => profile.name.trim().toLowerCase() === trimmedTitle,
      );
      if (exactMatches.length === 1) {
        return exactMatches[0]!.id;
      }
    }

    return null;
  }

  private async resolveLivePromotedLineage(workspace: PaperWorkspaceRecord): Promise<{
    paper_project_id: string | null;
    implementation_project_id: string | null;
  }> {
    if (typeof this.deps.projectionService.resolveLivePromotedLineage === 'function') {
      return this.deps.projectionService.resolveLivePromotedLineage(workspace);
    }
    let paperProjectId = workspace.paper_project_id ?? null;
    let implementationProjectId = workspace.implementation_project_id ?? null;
    if (!workspace.accepted_bridge_id || (paperProjectId && implementationProjectId)) {
      return {
        paper_project_id: paperProjectId,
        implementation_project_id: implementationProjectId,
      };
    }
    const [bridge, piProject] = await Promise.all([
      !paperProjectId && this.deps.bridgeRepo
        ? this.deps.bridgeRepo.findBridgeById(workspace.accepted_bridge_id).catch(() => null)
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

  /**
   * R16-P2-7: Verify that a requested adopted_waiting_workflow_run_id exists and belongs to the
   * workspace's TitleCard before binding it, preventing cross-TitleCard projection leakage.
   */
  private async assertWorkflowRunBelongsToTitleCard(
    titleCardId: string | null,
    rawWorkflowRunId: string,
  ): Promise<string> {
    const workflowRunId = rawWorkflowRunId.trim();
    if (!workflowRunId) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'adopted_waiting_workflow_run_id cannot be empty.');
    }
    if (!titleCardId) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        `Cannot bind adopted_waiting_workflow_run_id "${workflowRunId}" on a workspace without an associated TitleCard.`,
      );
    }

    let matchedOwner = false;
    let foreignTitleCardId: string | null = null;

    if (this.deps.v1bRunCoordinator) {
      const runState = await this.deps.v1bRunCoordinator
        .getRunState(workflowRunId)
        .catch(() => null);
      if (runState) {
        if (runState.title_card_id && runState.title_card_id !== titleCardId) {
          foreignTitleCardId = runState.title_card_id;
        } else if (
          runState.title_card_id === titleCardId
          && runState.nodes.some((node) => node.attempt_count > 0)
        ) {
          matchedOwner = true;
        }
      }
    }

    if (!foreignTitleCardId && !matchedOwner && this.deps.v1bIntakeRepo) {
      const intakes = await this.deps.v1bIntakeRepo
        .listIntakeSnapshotsByTitleCardId(titleCardId)
        .catch(() => []);
      if (intakes.some((intake) => intake.workflow_run_id === workflowRunId)) {
        matchedOwner = true;
      }
    }

    if (!foreignTitleCardId && !matchedOwner && this.deps.v1bSliceRepo) {
      const optionSets = await this.deps.v1bSliceRepo
        .listOptionSetsByTitleCardId(titleCardId)
        .catch(() => []);
      if (optionSets.some((optSet) => optSet.workflow_run_id === workflowRunId)) {
        matchedOwner = true;
      }
    }

    if (!foreignTitleCardId && this.deps.controlPlane) {
      const artifacts = await this.deps.controlPlane
        .listArtifactRefsByWorkflowRunId(workflowRunId)
        .catch(() => []);
      for (const art of artifacts) {
        const artTitleCardId =
          typeof art.title_card_id === 'string' && art.title_card_id.trim().length > 0
            ? art.title_card_id.trim()
            : null;
        if (artTitleCardId && artTitleCardId !== titleCardId) {
          foreignTitleCardId = artTitleCardId;
          break;
        }
        if (artTitleCardId === titleCardId) {
          matchedOwner = true;
        }
      }
    }

    if (foreignTitleCardId) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        `Workflow run "${workflowRunId}" belongs to TitleCard "${foreignTitleCardId}", not "${titleCardId}".`,
      );
    }
    if (!matchedOwner) {
      throw new AppError(
        404,
        'NOT_FOUND',
        `Workflow run "${workflowRunId}" was not found for TitleCard "${titleCardId}".`,
      );
    }
    return workflowRunId;
  }

  async listWorkspaces(
    options: { includeArchived?: boolean } = {},
  ): Promise<PaperWorkspaceListItem[]> {
    const workspaces = await this.deps.workspaceRepo.listWorkspaces(options);
    return Promise.all(
      workspaces.map(async (workspace) => {
        const [threads, projection, liveLineage, ambiguous] = await Promise.all([
          this.deps.workspaceRepo.listThreadsByWorkspace(workspace.id),
          this.deps.projectionService.projectWorkspace(workspace, {
            includeRuntimeSlotCoverage: false,
          }),
          this.resolveLivePromotedLineage(workspace),
          this.deps.workspaceRepo.listCommandLedgersByWorkspace(workspace.id, {
            claimStatuses: ['ambiguous'],
          }),
        ]);
        const visibleLastActiveThreadId =
          workspace.last_active_thread_id
          && threads.some((t) => t.id === workspace.last_active_thread_id)
            ? workspace.last_active_thread_id
            : (threads[0]?.id ?? null);
        const effectiveWorkspace: PaperWorkspaceRecord = {
          ...workspace,
          last_active_thread_id: visibleLastActiveThreadId,
          shelf_status: projection.shelf_status,
          paper_project_id: liveLineage.paper_project_id,
          implementation_project_id: liveLineage.implementation_project_id,
        };
        return {
          workspace: effectiveWorkspace,
          threads,
          stage_badge: projection.current_stage_label,
          has_pending_human_gate: projection.active_gate.gate_kind !== 'none',
          has_ambiguous_command: ambiguous.length > 0,
          delete_eligibility: projection.delete_eligibility,
        };
      }),
    );
  }

  async getWorkspace(workspaceId: string): Promise<{
    workspace: PaperWorkspaceRecord;
    threads: PaperWorkspaceThreadRecord[];
    projection: PaperWorkspaceProjection;
  }> {
    const workspace = await this.deps.workspaceRepo.findWorkspaceById(workspaceId);
    if (!workspace) {
      throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${workspaceId}" not found.`);
    }
    const [threads, projection, liveLineage] = await Promise.all([
      this.deps.workspaceRepo.listThreadsByWorkspace(workspace.id),
      this.deps.projectionService.projectWorkspace(workspace),
      this.resolveLivePromotedLineage(workspace),
    ]);
    const visibleLastActiveThreadId =
      workspace.last_active_thread_id
      && threads.some((t) => t.id === workspace.last_active_thread_id)
        ? workspace.last_active_thread_id
        : (threads[0]?.id ?? null);
    return {
      workspace: {
        ...workspace,
        last_active_thread_id: visibleLastActiveThreadId,
        shelf_status: projection.shelf_status,
        paper_project_id: liveLineage.paper_project_id,
        implementation_project_id: liveLineage.implementation_project_id,
      },
      threads,
      projection,
    };
  }

  async getProjection(workspaceId: string): Promise<PaperWorkspaceProjection> {
    const workspace = await this.deps.workspaceRepo.findWorkspaceById(workspaceId);
    if (!workspace) {
      throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${workspaceId}" not found.`);
    }
    return this.deps.projectionService.projectWorkspace(workspace);
  }

  /**
   * D12 per-paper status management:
   * - Rename syncs TitleCard.working_title + PaperWorkspace.displayTitle.
   * - Park / reactivate delegates to TitleCard.status ('active' <-> 'parked') while protecting rejected audit records.
   * - Archive-hide sets/clears PaperWorkspace.archivedAt without erasing any audit/cost lineage.
   */
  async updateWorkspace(
    workspaceId: string,
    input: UpdatePaperWorkspaceRequest,
  ): Promise<PaperWorkspaceRecord> {
    return this.withWorkspaceUpdateLock(workspaceId, () =>
      this.updateWorkspaceSerialized(workspaceId, input),
    );
  }

  private async updateWorkspaceSerialized(
    workspaceId: string,
    input: UpdatePaperWorkspaceRequest,
  ): Promise<PaperWorkspaceRecord> {
    const workspace = await this.deps.workspaceRepo.findWorkspaceById(workspaceId);
    if (!workspace) {
      throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${workspaceId}" not found.`);
    }

    const now = this.now();
    const nextTitle = input.display_title !== undefined ? input.display_title.trim() : undefined;
    if (nextTitle !== undefined && nextTitle.length === 0) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'display_title cannot be empty.');
    }

    const wantsMetadataMutation =
      nextTitle !== undefined
      || input.shelf_status !== undefined
      || input.accepted_bridge_id !== undefined;

    let existingCard: TitleCardDTO | null = null;
    if (workspace.title_card_id && this.deps.titleCardManager) {
      try {
        existingCard = await this.deps.titleCardManager.getTitleCard(workspace.title_card_id);
      } catch (err) {
        if (wantsMetadataMutation) {
          throw new AppError(
            503,
            'VERSION_CONFLICT',
            'Unable to verify authoritative TitleCard rejection state before mutating workspace metadata.',
            { cause: err instanceof Error ? err.message : String(err) },
          );
        }
        existingCard = null;
      }
    }

    const authoritativelyRejected =
      workspace.shelf_status === 'rejected' || existingCard?.research_rejection != null;

    if (wantsMetadataMutation && authoritativelyRejected) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        'A research-rejected paper is audit-read-only and cannot be renamed or reactivated. Use branch-new-direction or archive-hide instead.',
      );
    }

    let nextLineageKind: PaperWorkspaceRecord['lineage_kind'] | undefined;
    let nextAcceptedBridgeId: string | null | undefined = input.accepted_bridge_id;
    // R8-P2-3: Once a workspace is bound to an accepted_bridge_id, freeze its bridge lineage:
    // forbid clearing to null or reassigning to another bridge (only allow exact idempotent replay).
    if (input.accepted_bridge_id !== undefined && workspace.accepted_bridge_id != null) {
      const normalizedRequested =
        typeof input.accepted_bridge_id === 'string' ? input.accepted_bridge_id.trim() : null;
      if (normalizedRequested !== workspace.accepted_bridge_id) {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `Workspace "${workspaceId}" is already bound to bridge "${workspace.accepted_bridge_id}" and cannot be reassigned or cleared; adopt additional bridges in a separate workspace.`,
        );
      }
      nextAcceptedBridgeId = workspace.accepted_bridge_id;
    } else if (typeof input.accepted_bridge_id === 'string') {
      const trimmedBridgeId = input.accepted_bridge_id.trim();
      if (!trimmedBridgeId) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'accepted_bridge_id cannot be empty.');
      }
      // R46-P2-2: Restrict first-time promotion-bridge binding to a matching topic_card workspace
      // so a legacy_direct_paper_project workspace (or unlinked workspace) can never attach a
      // foreign bridge while retaining its original paper_project_id.
      if (workspace.lineage_kind !== 'topic_card' || !workspace.title_card_id) {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `Workspace "${workspaceId}" (lineage "${workspace.lineage_kind}") cannot bind promotion bridge "${trimmedBridgeId}"; adopt the bridge in a separate workspace.`,
        );
      }
      if (this.deps.bridgeRepo) {
        const bridge = await this.deps.bridgeRepo.findBridgeById(trimmedBridgeId);
        if (!bridge) {
          throw new AppError(
            404,
            'NOT_FOUND',
            `PaperProjectBridge "${trimmedBridgeId}" not found.`,
          );
        }
        if (bridge.title_card_id !== workspace.title_card_id) {
          throw new AppError(
            409,
            'VERSION_CONFLICT',
            `PaperProjectBridge "${trimmedBridgeId}" belongs to TitleCard "${bridge.title_card_id}", not "${workspace.title_card_id}".`,
          );
        }
        const bridgePaperProjectId = bridge.target_paper_project_ref?.ref_id ?? null;
        if (workspace.paper_project_id && bridgePaperProjectId !== workspace.paper_project_id) {
          throw new AppError(
            409,
            'VERSION_CONFLICT',
            `PaperProjectBridge "${trimmedBridgeId}" targets PaperProject "${bridgePaperProjectId ?? 'none'}", not "${workspace.paper_project_id}".`,
          );
        }
        if (workspace.implementation_project_id && this.deps.piRepo) {
          const piProject = await this.deps.piRepo
            .findProjectByBridgeId(trimmedBridgeId)
            .catch(() => null);
          if (
            piProject?.implementation_project_id
            && piProject.implementation_project_id !== workspace.implementation_project_id
          ) {
            throw new AppError(
              409,
              'VERSION_CONFLICT',
              `PaperProjectBridge "${trimmedBridgeId}" belongs to ImplementationProject "${piProject.implementation_project_id}", not "${workspace.implementation_project_id}".`,
            );
          }
        }
      }
      const existingOwner = await this.deps.workspaceRepo.findWorkspaceByAcceptedBridgeId(
        trimmedBridgeId,
      );
      if (existingOwner && existingOwner.id !== workspaceId) {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `PaperProjectBridge "${trimmedBridgeId}" is already bound to another workspace.`,
        );
      }
      nextAcceptedBridgeId = trimmedBridgeId;
      nextLineageKind = 'promoted_bridge';
    }

    // R17-P2-1: Validate EVERY mutable binding field (workflow run ownership, thread ownership)
    // BEFORE mutating the native TitleCard so an invalid PATCH never leaves TitleCard and
    // PaperWorkspace out of sync.
    let nextAdoptedWaitingWorkflowRunId: string | null | undefined =
      input.adopted_waiting_workflow_run_id;
    if (typeof input.adopted_waiting_workflow_run_id === 'string') {
      nextAdoptedWaitingWorkflowRunId = await this.assertWorkflowRunBelongsToTitleCard(
        workspace.title_card_id,
        input.adopted_waiting_workflow_run_id,
      );
    }

    let nextLastActiveThreadId: string | null | undefined = input.last_active_thread_id;
    if (typeof input.last_active_thread_id === 'string') {
      const trimmedThreadId = input.last_active_thread_id.trim();
      if (!trimmedThreadId) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'last_active_thread_id cannot be empty.');
      }
      const thread = await this.deps.workspaceRepo.findThreadById(trimmedThreadId);
      if (!thread || thread.workspace_id !== workspaceId) {
        throw new AppError(
          404,
          'NOT_FOUND',
          `Thread "${trimmedThreadId}" was not found in workspace "${workspaceId}".`,
        );
      }
      if (thread.thread_status === 'archived') {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          `Thread "${trimmedThreadId}" is archived and cannot be set as last_active_thread_id.`,
        );
      }
      // R18-P3-1: Persist the validated trimmed thread ID rather than raw whitespace-padded input.
      nextLastActiveThreadId = trimmedThreadId;
    }

    const cardPatch: UpdateTitleCardRequest = {};
    const rollbackCardPatch: UpdateTitleCardRequest = {};
    // R44-P2-3: Only sync working_title & active/parked status back to the native TitleCard for
    // the primary topic_card workspace so sibling promoted_bridge papers sharing a TitleCard never
    // overwrite each other's shelf status or title.
    if (workspace.title_card_id && workspace.lineage_kind === 'topic_card') {
      if (nextTitle !== undefined) {
        cardPatch.working_title = nextTitle;
        rollbackCardPatch.working_title = existingCard?.working_title ?? workspace.display_title;
      }
      if (input.shelf_status === 'active' || input.shelf_status === 'parked') {
        cardPatch.status = input.shelf_status;
        if (existingCard?.status === 'active' || existingCard?.status === 'parked') {
          rollbackCardPatch.status = existingCard.status;
        } else if (workspace.shelf_status === 'active' || workspace.shelf_status === 'parked') {
          rollbackCardPatch.status = workspace.shelf_status;
        }
      }
    }

    const useAtomicRepoSync = Boolean(
      this.deps.workspaceRepo.supportsAtomicTitleCardSync
      && workspace.title_card_id
      && Object.keys(cardPatch).length > 0,
    );
    if (!useAtomicRepoSync && workspace.title_card_id && this.deps.titleCardManager && Object.keys(cardPatch).length > 0) {
      await this.deps.titleCardManager.updateTitleCard(workspace.title_card_id, cardPatch);
    }

    const archivedAt =
      input.archived === undefined
        ? undefined
        : input.archived
          ? now
          : null;

    let updated: PaperWorkspaceRecord;
    try {
      updated = await this.deps.workspaceRepo.updateWorkspace(workspaceId, {
        display_title: nextTitle,
        shelf_status: input.shelf_status,
        lineage_kind: nextLineageKind,
        accepted_bridge_id: nextAcceptedBridgeId,
        archived_at: archivedAt,
        default_provider: input.default_provider,
        default_autonomy_mode: input.default_autonomy_mode,
        last_active_thread_id: nextLastActiveThreadId,
        adopted_waiting_workflow_run_id: nextAdoptedWaitingWorkflowRunId,
        ...(useAtomicRepoSync && workspace.title_card_id
          ? {
              sync_title_card: {
                title_card_id: workspace.title_card_id,
                working_title: cardPatch.working_title,
                status: cardPatch.status === 'active' || cardPatch.status === 'parked' ? cardPatch.status : undefined,
              },
            }
          : {}),
        now,
      });
    } catch (updateErr) {
      if (
        !useAtomicRepoSync
        && workspace.title_card_id
        && this.deps.titleCardManager
        && Object.keys(cardPatch).length > 0
        && Object.keys(rollbackCardPatch).length > 0
      ) {
        await this.deps.titleCardManager
          .updateTitleCard(workspace.title_card_id, rollbackCardPatch)
          .catch(() => {});
      }
      throw updateErr;
    }
    const liveLineage = await this.resolveLivePromotedLineage(updated);
    return {
      ...updated,
      paper_project_id: liveLineage.paper_project_id,
      implementation_project_id: liveLineage.implementation_project_id,
    };
  }

  /**
   * D12 layered guarded deletion:
   * Refuses physical deletion with 409 if the paper has ANY experiment runs/work orders,
   * execution authorizations/reservations, writing deliveries, or research_rejection audit record.
   */
  async deleteWorkspace(
    workspaceId: string,
    input: DeletePaperWorkspaceRequest,
  ): Promise<{ deleted_workspace_id: string }> {
    if (input.confirm_delete !== true) {
      throw new AppError(
        400,
        'INVALID_PAYLOAD',
        'Deleting a paper workspace requires explicit confirm_delete: true.',
      );
    }
    const workspace = await this.deps.workspaceRepo.findWorkspaceById(workspaceId);
    if (!workspace) {
      throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${workspaceId}" not found.`);
    }

    const eligibility = await this.deps.projectionService.evaluateDeleteEligibility(workspace);
    if (!eligibility.can_delete) {
      throw new AppError(
        409,
        'WORKSPACE_DELETE_FORBIDDEN_AUDIT_RETAINED',
        eligibility.blocked_reason_codes.includes('HAS_UNSETTLED_COMMANDS')
          ? '该论文存在尚未结算或结果未明的高影响命令记录，禁止物理删除；请先核对和解或使用「归档隐藏」以保留完整溯源。'
          : '该论文包含受保护的实验、授权/费用、写作交付或研究拒绝记录，禁止物理删除；请使用「归档隐藏」以保留完整溯源。',
        {
          blocked_reason_codes: eligibility.blocked_reason_codes,
          recommended_action: 'archive_hide',
        },
      );
    }

    await this.deps.workspaceRepo.deleteWorkspace(workspaceId);
    await this.deps.pathGuard?.releaseWorkspaceDir?.(workspaceId).catch(() => {});
    return { deleted_workspace_id: workspaceId };
  }

  /**
   * D12: Creates a fresh paper workspace & title card inspired by an existing (e.g. rejected) paper,
   * preserving the original rejection audit record completely untouched.
   */
  async branchNewDirection(
    sourceWorkspaceId: string,
    input: BranchPaperWorkspaceDirectionRequest,
  ): Promise<{
    source_workspace_id: string;
    workspace: PaperWorkspaceRecord;
    thread: PaperWorkspaceThreadRecord;
    projection: PaperWorkspaceProjection;
  }> {
    const source = await this.deps.workspaceRepo.findWorkspaceById(sourceWorkspaceId);
    if (!source) {
      throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${sourceWorkspaceId}" not found.`);
    }
    const created = await this.createWorkspace({
      display_title: input.display_title,
      workspace_dir: input.workspace_dir,
      brief:
        input.brief
        ?? input.research_question
        ?? `基于「${source.display_title}」另起的新研究方向`,
      literature_topic_id: source.literature_topic_id,
      default_provider: source.default_provider,
      default_autonomy_mode: source.default_autonomy_mode,
      initial_thread_title: '新研究方向探索',
    });
    return {
      source_workspace_id: sourceWorkspaceId,
      ...created,
    };
  }

  async listThreads(
    workspaceId: string,
    options?: { includeArchived?: boolean },
  ): Promise<PaperWorkspaceThreadRecord[]> {
    const workspace = await this.deps.workspaceRepo.findWorkspaceById(workspaceId);
    if (!workspace) {
      throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${workspaceId}" not found.`);
    }
    return this.deps.workspaceRepo.listThreadsByWorkspace(workspaceId, options);
  }

  async createThread(
    workspaceId: string,
    input: CreatePaperWorkspaceThreadRequest,
  ): Promise<PaperWorkspaceThreadRecord> {
    const workspace = await this.deps.workspaceRepo.findWorkspaceById(workspaceId);
    if (!workspace) {
      throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${workspaceId}" not found.`);
    }
    const now = this.now();
    const threadId = `pwt_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const thread = await this.deps.workspaceRepo.createThread({
      id: threadId,
      workspace_id: workspaceId,
      title: input.title?.trim() || '新研究对话',
      provider: input.provider ?? workspace.default_provider,
      autonomy_mode: input.autonomy_mode ?? workspace.default_autonomy_mode,
      now,
    });
    await this.deps.workspaceRepo.updateWorkspace(workspaceId, {
      last_active_thread_id: thread.id,
      now,
    });
    return thread;
  }

  async updateThread(
    workspaceId: string,
    threadId: string,
    input: UpdatePaperWorkspaceThreadRequest,
  ): Promise<PaperWorkspaceThreadRecord> {
    return this.withWorkspaceUpdateLock(workspaceId, async () => {
      const thread = await this.deps.workspaceRepo.findThreadById(threadId);
      if (!thread || thread.workspace_id !== workspaceId) {
        throw new AppError(404, 'NOT_FOUND', `Thread "${threadId}" not found in workspace.`);
      }
      const nextTitle = input.title !== undefined ? input.title.trim() : undefined;
      if (nextTitle !== undefined && nextTitle.length === 0) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'Thread title cannot be empty.');
      }
      // R24-P2-3: Refuse archiving a thread while an operator turn is actively running.
      if (input.archived && thread.active_operator_run_id) {
        const activeRun = await this.deps.workspaceRepo.findOperatorRunById(
          thread.active_operator_run_id,
        );
        if (activeRun && activeRun.run_status === 'running') {
          throw new AppError(
            409,
            'CONCURRENT_TURN_ACTIVE',
            `Cannot archive thread "${threadId}" while operator run "${activeRun.id}" is still running.`,
          );
        }
      }
      const now = this.now();
      const updated = await this.deps.workspaceRepo.updateThread(threadId, {
        title: nextTitle,
        provider: input.provider,
        autonomy_mode: input.autonomy_mode,
        thread_status: input.archived ? 'archived' : undefined,
        now,
      });
      // R23-P2-3: When archiving the workspace's last_active_thread_id, replace it with the
      // most recent remaining non-archived thread (or null) so reopen never restores an archived thread.
      if (input.archived) {
        const workspace = await this.deps.workspaceRepo.findWorkspaceById(workspaceId);
        if (workspace && workspace.last_active_thread_id === threadId) {
          const remaining = await this.deps.workspaceRepo.listThreadsByWorkspace(workspaceId, {
            includeArchived: false,
          });
          const nextActiveId = remaining.find((t) => t.id !== threadId)?.id ?? null;
          await this.deps.workspaceRepo.updateWorkspace(workspaceId, {
            last_active_thread_id: nextActiveId,
            now,
          });
        }
      }
      return updated;
    });
  }

  async getThreadSnapshot(
    workspaceId: string,
    threadId: string,
  ): Promise<PaperWorkspaceThreadSnapshot> {
    const snapshot = await this.deps.workspaceRepo.getThreadSnapshotConsistent(
      workspaceId,
      threadId,
    );
    if (!snapshot) {
      throw new AppError(
        404,
        'NOT_FOUND',
        `Thread "${threadId}" not found in workspace "${workspaceId}".`,
      );
    }
    return snapshot;
  }

  async listMaterials(workspaceId: string): Promise<{
    workspace_id: string;
    workspace_dir: string;
    entries: PaperWorkspaceMaterialEntry[];
  }> {
    const workspace = await this.deps.workspaceRepo.findWorkspaceById(workspaceId);
    if (!workspace) {
      throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${workspaceId}" not found.`);
    }

    const snapshots = await this.deps.workspaceRepo.listFileDiffSnapshotsByWorkspace(workspaceId);
    const latestDiffByPath = new Map<string, (typeof snapshots)[number]>();
    for (const snap of snapshots) {
      if (!latestDiffByPath.has(snap.rel_path)) {
        latestDiffByPath.set(snap.rel_path, snap);
      }
    }

    const entries: PaperWorkspaceMaterialEntry[] = [];
    const rootDir = normalizeCanonicalDir(workspace.workspace_dir);

    const walk = async (currentDir: string, prefix: string, depth: number): Promise<void> => {
      if (depth > 4 || entries.length >= 200) {
        return;
      }
      let dirEntries;
      try {
        dirEntries = await fs.readdir(currentDir, { withFileTypes: true });
      } catch {
        return;
      }

      for (const dirent of dirEntries) {
        if (entries.length >= 200) break;
        if (dirent.isSymbolicLink()) continue;
        if (DEFAULT_RESTRICTED_BASENAMES.has(dirent.name) || dirent.name.startsWith('.')) {
          continue;
        }
        const relPath = prefix ? `${prefix}/${dirent.name}` : dirent.name;
        const fullPath = path.join(currentDir, dirent.name);
        if (dirent.isDirectory()) {
          await walk(fullPath, relPath, depth + 1);
        } else if (dirent.isFile()) {
          const stat = await fs.stat(fullPath).catch(() => null);
          if (!stat) continue;
          const diffSnap = latestDiffByPath.get(relPath) ?? null;
          let currentSha: string | null = null;
          if (stat.size <= 2 * 1024 * 1024) {
            const buf = this.deps.pathGuard
              ? await this.deps.pathGuard.readWorkspaceFileSafe(rootDir, relPath).catch(() => null)
              : await fs.readFile(fullPath).catch(() => null);
            if (buf) currentSha = sha256Hex(buf);
          }
          const staleExternal =
            diffSnap !== null && currentSha !== null && currentSha !== diffSnap.after_sha256;
          entries.push({
            rel_path: relPath,
            kind: 'file',
            size_bytes: stat.size,
            sha256: currentSha,
            modified_at: stat.mtime.toISOString(),
            has_diff_snapshot: diffSnap !== null,
            diff_stale_external_edit: staleExternal,
            latest_diff_id: diffSnap?.id ?? null,
          });
        }
      }
    };

    await walk(rootDir, '', 0);
    entries.sort((a, b) => a.rel_path.localeCompare(b.rel_path));
    return {
      workspace_id: workspace.id,
      workspace_dir: workspace.workspace_dir,
      entries,
    };
  }

  async getMaterialDiff(
    workspaceId: string,
    rawRelPath: string,
  ): Promise<PaperWorkspaceMaterialDiffResponse> {
    const workspace = await this.deps.workspaceRepo.findWorkspaceById(workspaceId);
    if (!workspace) {
      throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${workspaceId}" not found.`);
    }
    const relPath = validateSafeRelativePath(rawRelPath);
    const snapshot = await this.deps.workspaceRepo.findLatestFileDiffSnapshot(workspaceId, relPath);

    const rootDir = normalizeCanonicalDir(workspace.workspace_dir);
    const absPath = path.resolve(rootDir, relPath);
    if (path.relative(rootDir, absPath).startsWith('..')) {
      throw new AppError(403, 'FORBIDDEN', 'Path escapes workspace root.');
    }

    let currentSha256: string | null = null;
    try {
      const content = this.deps.pathGuard
        ? await this.deps.pathGuard.readWorkspaceFileSafe(rootDir, relPath)
        : await fs.readFile(absPath);
      currentSha256 = sha256Hex(content);
    } catch {
      currentSha256 = null;
    }

    const staleExternalEdit =
      snapshot !== null && currentSha256 !== snapshot.after_sha256;

    return {
      workspace_id: workspace.id,
      rel_path: relPath,
      snapshot,
      current_sha256: currentSha256,
      stale_external_edit: staleExternalEdit,
      stale_reason: staleExternalEdit
        ? '文件已被外部修改，Diff 已过期（磁盘当前内容哈希与快照基线不一致）。'
        : null,
    };
  }

  /**
   * Startup orphan recovery (runs after acquiring single-writer lease and before opening HTTP):
   * - Any orphaned claimed CommandLedger transitions to 'ambiguous' (fail-closed) unless verified complete.
   * - Any running OperatorRun transitions to 'interrupted_ambiguous' (if ambiguous commands exist) or 'interrupted_recoverable'.
   */
  async reconcileOrphanedOnStartup(): Promise<{
    ambiguous_commands_marked: number;
    recovered_commands_settled: number;
    interrupted_runs_marked: number;
    orphaned_dir_reservations_released: number;
  }> {
    const now = this.now();
    // R11-P2-5: Reconcile provisional workspace_dir reservations owned strictly by THIS store
    // (left behind by a crash between reserveWorkspaceDir and createWorkspaceWithInitialThread),
    // without touching reservations owned by backends on other databases or N7 protections.
    let orphanedDirReservationsReleased = 0;
    if (this.deps.pathGuard?.reconcileWorkspaceDirReservations) {
      const existingWorkspaces = await this.deps.workspaceRepo.listWorkspaces({
        includeArchived: true,
      });
      orphanedDirReservationsReleased =
        await this.deps.pathGuard.reconcileWorkspaceDirReservations(
          existingWorkspaces.map((ws) => ws.id),
        );
    }

    const orphanedCommands = await this.deps.workspaceRepo.listClaimedOrphanedCommands();
    const ambiguousRunIds = new Set<string>();
    let ambiguousMarked = 0;
    let recoveredSettled = 0;

    for (const cmd of orphanedCommands) {
      // R7-P2-6: Match durable native receipts or authoritative traces to orphaned claims BEFORE
      // falling back to 'ambiguous' so verified completions/non-dispatches never unnecessarily block turns.
      const verified = this.deps.verifyOrphanedCommandOutcome
        ? await this.deps.verifyOrphanedCommandOutcome(cmd).catch(() => null)
        : null;
      if (verified) {
        await this.deps.workspaceRepo.updateCommandLedger(cmd.id, {
          expected_current_status: 'claimed',
          claim_status: verified.claim_status,
          receipt_ref: verified.receipt_ref,
          now,
        });
        recoveredSettled += 1;
        continue;
      }
      await this.deps.workspaceRepo.updateCommandLedger(cmd.id, {
        expected_current_status: 'claimed',
        claim_status: 'ambiguous',
        now,
      });
      ambiguousMarked += 1;
      ambiguousRunIds.add(cmd.operator_run_id);
    }

    const runningRuns = await this.deps.workspaceRepo.listRunningOperatorRuns();
    for (const run of runningRuns) {
      const nextStatus = ambiguousRunIds.has(run.id)
        ? 'interrupted_ambiguous'
        : 'interrupted_recoverable';
      await this.deps.workspaceRepo.updateOperatorRun(run.id, {
        run_status: nextStatus,
        error_code:
          nextStatus === 'interrupted_ambiguous'
            ? 'WORKSPACE_AMBIGUOUS_COMMAND_BLOCKED'
            : 'OPERATOR_RUN_INTERRUPTED',
        error_message:
          nextStatus === 'interrupted_ambiguous'
            ? '后端重启前存在未结算的高影响命令，需要人工核对后和解。'
            : '后端重启中断了进行中的对话回合，可从已保存检查点安全继续。',
        ended_at: now,
        now,
      });
      await this.deps.workspaceRepo.updateThread(run.thread_id, {
        thread_status: nextStatus,
        now,
      });
    }

    return {
      ambiguous_commands_marked: ambiguousMarked,
      recovered_commands_settled: recoveredSettled,
      interrupted_runs_marked: runningRuns.length,
      orphaned_dir_reservations_released: orphanedDirReservationsReleased,
    };
  }
}
