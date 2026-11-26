import {
  Prisma,
  type PaperWorkspace as PrismaPaperWorkspace,
  type PaperWorkspaceCommandLedger as PrismaCommandLedger,
  type PaperWorkspaceFileDiffSnapshot as PrismaFileDiffSnapshot,
  type PaperWorkspaceMessage as PrismaMessage,
  type PaperWorkspaceOperatorRun as PrismaOperatorRun,
  type PaperWorkspacePendingProposal as PrismaPendingProposal,
  type PaperWorkspaceThread as PrismaThread,
  type PaperWorkspaceThreadEvent as PrismaThreadEvent,
  type PrismaClient,
} from '@prisma/client';
import type {
  PaperWorkspaceAutonomyMode,
  PaperWorkspaceCommandClaimStatus,
  PaperWorkspaceCommandClass,
  PaperWorkspaceCommandLedgerRecord,
  PaperWorkspaceFileDiffSnapshotRecord,
  PaperWorkspaceLineageKind,
  PaperWorkspaceMessageRecord,
  PaperWorkspaceMessageRole,
  PaperWorkspaceOperatorRunRecord,
  PaperWorkspaceOrchestratorTraceStep,
  PaperWorkspaceOriginChannel,
  PaperWorkspacePendingProposalRecord,
  PaperWorkspaceProposalKind,
  PaperWorkspaceProposalStatus,
  PaperWorkspaceProvider,
  PaperWorkspaceRecord,
  PaperWorkspaceRunStatus,
  PaperWorkspaceShelfStatus,
  PaperWorkspaceThreadEventRecord,
  PaperWorkspaceThreadRecord,
  PaperWorkspaceThreadSnapshot,
  PaperWorkspaceThreadStatus,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import { AppError } from '../../errors/app-error.js';
import {
  directoriesOverlap,
  normalizeCanonicalDir,
} from '../in-memory-paper-workspace-repository.js';
import type {
  AppendThreadEventInput,
  AtomicWorkspaceCreationSideEffects,
  CreateCommandLedgerInput,
  CreateFileDiffSnapshotInput,
  CreateMessageInput,
  CreateOperatorRunInput,
  CreatePendingProposalInput,
  CreateThreadRecordInput,
  CreateWorkspaceRecordInput,
  PaperWorkspaceRepository,
  UpdateCommandLedgerInput,
  UpdateOperatorRunInput,
  UpdatePendingProposalInput,
  UpdateThreadRecordInput,
  UpdateWorkspaceRecordInput,
} from '../paper-workspace-repository.js';
import {
  acquireWorkspaceCommandLock,
  acquireWorkspaceDirRegLock,
  runReadOnlySnapshotTransaction,
  withWriterEpochFence,
  type WriterLeaseManager,
} from './writer-lease.js';

function asJsonRecord(value: Prisma.JsonValue | null | undefined): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function asNullableJsonRecord(
  value: Prisma.JsonValue | null | undefined,
): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function asJsonArray<T = unknown>(value: Prisma.JsonValue | null | undefined): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function toJsonInput(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function toNullableJsonInput(
  value: unknown | null | undefined,
): Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput | undefined {
  if (value === undefined) return undefined;
  if (value === null) return Prisma.JsonNull;
  return value as Prisma.InputJsonValue;
}

function mapWorkspace(row: PrismaPaperWorkspace): PaperWorkspaceRecord {
  return {
    id: row.id,
    display_title: row.displayTitle,
    workspace_dir: row.workspaceDir,
    shelf_status: row.shelfStatus as PaperWorkspaceShelfStatus,
    lineage_kind: row.lineageKind as PaperWorkspaceLineageKind,
    title_card_id: row.titleCardId,
    literature_topic_id: row.literatureTopicId,
    accepted_bridge_id: row.acceptedBridgeId,
    paper_project_id: row.paperProjectId,
    implementation_project_id: row.implementationProjectId,
    adopted_waiting_workflow_run_id: row.adoptedWaitingWorkflowRunId,
    default_provider: row.defaultProvider as PaperWorkspaceProvider,
    default_autonomy_mode: row.defaultAutonomyMode as PaperWorkspaceAutonomyMode,
    last_active_thread_id: row.lastActiveThreadId,
    archived_at: row.archivedAt ? row.archivedAt.toISOString() : null,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

function mapThread(row: PrismaThread): PaperWorkspaceThreadRecord {
  return {
    id: row.id,
    workspace_id: row.workspaceId,
    title: row.title,
    provider: row.provider as PaperWorkspaceProvider,
    provider_thread_id: row.providerThreadId,
    autonomy_mode: row.autonomyMode as PaperWorkspaceAutonomyMode,
    thread_status: row.threadStatus as PaperWorkspaceThreadStatus,
    active_operator_run_id: row.activeOperatorRunId,
    materialized_snapshot_seq: row.materializedSnapshotSeq,
    last_event_seq: row.lastEventSeq,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

function mapOperatorRun(row: PrismaOperatorRun): PaperWorkspaceOperatorRunRecord {
  return {
    id: row.id,
    workspace_id: row.workspaceId,
    thread_id: row.threadId,
    origin_channel: row.originChannel as PaperWorkspaceOriginChannel,
    provider: row.provider as PaperWorkspaceProvider,
    provider_thread_id: row.providerThreadId,
    provider_turn_id: row.providerTurnId,
    title_card_id: row.titleCardId,
    accepted_bridge_id: row.acceptedBridgeId,
    paper_project_id: row.paperProjectId,
    implementation_project_id: row.implementationProjectId,
    originating_workflow_run_id: row.originatingWorkflowRunId,
    last_completed_node: row.lastCompletedNode,
    pending_proposal_id: row.pendingProposalId,
    selected_artifact_refs: asJsonArray(row.selectedArtifactRefsJson),
    run_status: row.runStatus as PaperWorkspaceRunStatus,
    partial_assistant_text: row.partialAssistantText,
    orchestrator_trace: asJsonArray<PaperWorkspaceOrchestratorTraceStep>(row.orchestratorTraceJson),
    error_code: row.errorCode,
    error_message: row.errorMessage,
    started_at: row.startedAt.toISOString(),
    ended_at: row.endedAt ? row.endedAt.toISOString() : null,
    updated_at: row.updatedAt.toISOString(),
  };
}

function mapCommandLedger(row: PrismaCommandLedger): PaperWorkspaceCommandLedgerRecord {
  return {
    id: row.id,
    operator_run_id: row.operatorRunId,
    workspace_id: row.workspaceId,
    thread_id: row.threadId,
    action_scope: row.actionScope,
    target_source_hash: row.targetSourceHash,
    idempotency_key: row.idempotencyKey,
    canonical_request: asJsonRecord(row.canonicalRequestJson),
    request_hash: row.requestHash,
    receipt_ref: asNullableJsonRecord(row.receiptRefJson),
    claim_status: row.claimStatus as PaperWorkspaceCommandClaimStatus,
    superseded_by_command_id: row.supersededByCommandId,
    human_disposition: asNullableJsonRecord(row.humanDispositionJson),
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

function mapPendingProposal(row: PrismaPendingProposal): PaperWorkspacePendingProposalRecord {
  return {
    id: row.id,
    workspace_id: row.workspaceId,
    thread_id: row.threadId,
    operator_run_id: row.operatorRunId,
    proposal_kind: row.proposalKind as PaperWorkspaceProposalKind,
    command_class: row.commandClass as PaperWorkspaceCommandClass,
    implementation_project_id: row.implementationProjectId,
    validation_cycle_id: row.validationCycleId,
    target_action_scope: row.targetActionScope,
    payload: asJsonRecord(row.payloadJson),
    preview_hash: row.previewHash,
    source_hash: row.sourceHash,
    template_hash: row.templateHash,
    reserved_confirmation_record_id: row.reservedConfirmationRecordId,
    acceptance_business_idempotency_key: row.acceptanceBusinessIdempotencyKey,
    status: row.status as PaperWorkspaceProposalStatus,
    consumed_at: row.consumedAt ? row.consumedAt.toISOString() : null,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

function mapMessage(row: PrismaMessage): PaperWorkspaceMessageRecord {
  return {
    id: row.id,
    thread_id: row.threadId,
    operator_run_id: row.operatorRunId,
    role: row.role as PaperWorkspaceMessageRole,
    content_markdown: row.contentMarkdown,
    orchestrator_trace: row.orchestratorTraceJson
      ? asJsonArray<PaperWorkspaceOrchestratorTraceStep>(row.orchestratorTraceJson)
      : null,
    bound_action_ref: asNullableJsonRecord(row.boundActionRefJson),
    material_refs: row.materialRefsJson
      ? asJsonArray<Record<string, unknown>>(row.materialRefsJson)
      : null,
    created_at: row.createdAt.toISOString(),
  };
}

function mapThreadEvent(row: PrismaThreadEvent): PaperWorkspaceThreadEventRecord {
  return {
    thread_id: row.threadId,
    seq: row.seq,
    operator_run_id: row.operatorRunId,
    event_type: row.eventType,
    payload: asJsonRecord(row.payloadJson),
    created_at: row.createdAt.toISOString(),
  };
}

function mapFileDiff(row: PrismaFileDiffSnapshot): PaperWorkspaceFileDiffSnapshotRecord {
  return {
    id: row.id,
    workspace_id: row.workspaceId,
    operator_run_id: row.operatorRunId,
    rel_path: row.relPath,
    before_sha256: row.beforeSha256,
    after_sha256: row.afterSha256,
    unified_diff_text: row.unifiedDiffText,
    captured_at: row.capturedAt.toISOString(),
  };
}

export class PrismaPaperWorkspaceRepository implements PaperWorkspaceRepository {
  readonly supportsAtomicTitleCardSync = true;
  constructor(
    private readonly prisma: PrismaClient,
    private readonly leaseManager?: WriterLeaseManager | null,
  ) {}

  private fence<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
    isolationLevel?: Prisma.TransactionIsolationLevel,
  ): Promise<T> {
    return withWriterEpochFence(this.prisma, fn, {
      leaseManager: this.leaseManager,
      isolationLevel,
    });
  }

  async createWorkspace(input: CreateWorkspaceRecordInput): Promise<PaperWorkspaceRecord> {
    const canonicalDir = normalizeCanonicalDir(input.workspace_dir);
    try {
      const created = await this.fence(async (tx) => {
        await acquireWorkspaceDirRegLock(tx);
        const existingDirs = await tx.paperWorkspace.findMany({
          select: { id: true, workspaceDir: true },
        });
        for (const existing of existingDirs) {
          if (directoriesOverlap(existing.workspaceDir, canonicalDir)) {
            throw new AppError(
              409,
              'WORKSPACE_DIR_OVERLAP',
              `Workspace directory "${canonicalDir}" overlaps with existing workspace "${existing.id}" (${existing.workspaceDir}).`,
              { existing_workspace_id: existing.id, existing_workspace_dir: existing.workspaceDir },
            );
          }
        }

        return tx.paperWorkspace.create({
          data: {
            id: input.id,
            displayTitle: input.display_title,
            workspaceDir: canonicalDir,
            shelfStatus: input.shelf_status,
            lineageKind: input.lineage_kind,
            titleCardId: input.title_card_id ?? null,
            literatureTopicId: input.literature_topic_id ?? null,
            acceptedBridgeId: input.accepted_bridge_id ?? null,
            paperProjectId: input.paper_project_id ?? null,
            implementationProjectId: input.implementation_project_id ?? null,
            adoptedWaitingWorkflowRunId: input.adopted_waiting_workflow_run_id ?? null,
            defaultProvider: input.default_provider,
            defaultAutonomyMode: input.default_autonomy_mode,
            lastActiveThreadId: input.last_active_thread_id ?? null,
            archivedAt: input.archived_at ? new Date(input.archived_at) : null,
            createdAt: new Date(input.now),
            updatedAt: new Date(input.now),
          },
        });
      });
      return mapWorkspace(created);
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          'A PaperWorkspace with the same unique identity or directory already exists.',
          { target: error.meta?.target ?? null },
        );
      }
      throw error;
    }
  }

  async createWorkspaceWithInitialThread(
    workspaceInput: CreateWorkspaceRecordInput,
    threadInput: CreateThreadRecordInput,
    sideEffects?: AtomicWorkspaceCreationSideEffects,
  ): Promise<{ workspace: PaperWorkspaceRecord; thread: PaperWorkspaceThreadRecord }> {
    const canonicalDir = normalizeCanonicalDir(workspaceInput.workspace_dir);
    try {
      const result = await this.fence(async (tx) => {
        await acquireWorkspaceDirRegLock(tx);
        const existingDirs = await tx.paperWorkspace.findMany({
          select: { id: true, workspaceDir: true },
        });
        for (const existing of existingDirs) {
          if (directoriesOverlap(existing.workspaceDir, canonicalDir)) {
            throw new AppError(
              409,
              'WORKSPACE_DIR_OVERLAP',
              `Workspace directory "${canonicalDir}" overlaps with existing workspace "${existing.id}" (${existing.workspaceDir}).`,
              { existing_workspace_id: existing.id, existing_workspace_dir: existing.workspaceDir },
            );
          }
        }

        const nowDate = new Date(workspaceInput.now);
        let titleCardId = workspaceInput.title_card_id ?? null;
        if (sideEffects?.create_title_card) {
          const card = await tx.titleCard.create({
            data: {
              id: sideEffects.create_title_card.id,
              workingTitle: sideEffects.create_title_card.working_title,
              brief: sideEffects.create_title_card.brief,
              status: sideEffects.create_title_card.status,
              basketUpdatedAt: nowDate,
              createdAt: nowDate,
              updatedAt: nowDate,
            },
          });
          titleCardId = card.id;
        }

        let literatureTopicId = workspaceInput.literature_topic_id ?? null;
        if (sideEffects?.create_topic_profile) {
          const existingTopic = await tx.topicProfile.findUnique({
            where: { id: sideEffects.create_topic_profile.id },
            select: { id: true },
          });
          if (!existingTopic) {
            const topic = await tx.topicProfile.create({
              data: {
                id: sideEffects.create_topic_profile.id,
                name: sideEffects.create_topic_profile.name,
                isActive: true,
                initialPullPending: false,
                includeKeywords: [],
                excludeKeywords: [],
                venueFilters: [],
                defaultLookbackDays: 30,
                createdAt: nowDate,
                updatedAt: nowDate,
              },
            });
            literatureTopicId = topic.id;
          } else {
            literatureTopicId = existingTopic.id;
          }
        }

        const workspace = await tx.paperWorkspace.create({
          data: {
            id: workspaceInput.id,
            displayTitle: workspaceInput.display_title,
            workspaceDir: canonicalDir,
            shelfStatus: workspaceInput.shelf_status,
            lineageKind: workspaceInput.lineage_kind,
            titleCardId,
            literatureTopicId,
            acceptedBridgeId: workspaceInput.accepted_bridge_id ?? null,
            paperProjectId: workspaceInput.paper_project_id ?? null,
            implementationProjectId: workspaceInput.implementation_project_id ?? null,
            adoptedWaitingWorkflowRunId: workspaceInput.adopted_waiting_workflow_run_id ?? null,
            defaultProvider: workspaceInput.default_provider,
            defaultAutonomyMode: workspaceInput.default_autonomy_mode,
            lastActiveThreadId: workspaceInput.last_active_thread_id ?? threadInput.id,
            archivedAt: workspaceInput.archived_at ? new Date(workspaceInput.archived_at) : null,
            createdAt: nowDate,
            updatedAt: nowDate,
          },
        });

        const thread = await tx.paperWorkspaceThread.create({
          data: {
            id: threadInput.id,
            workspaceId: workspace.id,
            title: threadInput.title,
            provider: threadInput.provider,
            providerThreadId: threadInput.provider_thread_id ?? null,
            autonomyMode: threadInput.autonomy_mode,
            threadStatus: threadInput.thread_status ?? 'idle',
            createdAt: new Date(threadInput.now),
            updatedAt: new Date(threadInput.now),
          },
        });

        return { workspace, thread };
      });
      return {
        workspace: mapWorkspace(result.workspace),
        thread: mapThread(result.thread),
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          'A PaperWorkspace with the same unique identity or directory already exists.',
          { target: error.meta?.target ?? null },
        );
      }
      throw error;
    }
  }

  async findOverlappingWorkspace(workspaceDir: string): Promise<PaperWorkspaceRecord | null> {
    const canonicalDir = normalizeCanonicalDir(workspaceDir);
    const rows = await this.prisma.paperWorkspace.findMany();
    for (const row of rows) {
      if (directoriesOverlap(row.workspaceDir, canonicalDir)) {
        return mapWorkspace(row);
      }
    }
    return null;
  }

  async findWorkspaceById(workspaceId: string): Promise<PaperWorkspaceRecord | null> {
    const row = await this.prisma.paperWorkspace.findUnique({ where: { id: workspaceId } });
    return row ? mapWorkspace(row) : null;
  }

  async findWorkspaceByDir(workspaceDir: string): Promise<PaperWorkspaceRecord | null> {
    const canonicalDir = normalizeCanonicalDir(workspaceDir);
    const row = await this.prisma.paperWorkspace.findUnique({
      where: { workspaceDir: canonicalDir },
    });
    return row ? mapWorkspace(row) : null;
  }

  async findTopicCardWorkspace(titleCardId: string): Promise<PaperWorkspaceRecord | null> {
    const row = await this.prisma.paperWorkspace.findFirst({
      where: { lineageKind: 'topic_card', titleCardId },
    });
    return row ? mapWorkspace(row) : null;
  }

  async findWorkspaceByAcceptedBridgeId(
    acceptedBridgeId: string,
  ): Promise<PaperWorkspaceRecord | null> {
    const row = await this.prisma.paperWorkspace.findUnique({
      where: { acceptedBridgeId },
    });
    return row ? mapWorkspace(row) : null;
  }

  async findWorkspaceByPaperProjectId(
    paperProjectId: string,
  ): Promise<PaperWorkspaceRecord | null> {
    const row = await this.prisma.paperWorkspace.findUnique({
      where: { paperProjectId },
    });
    return row ? mapWorkspace(row) : null;
  }

  async listWorkspaces(
    options: { includeArchived?: boolean } = {},
  ): Promise<PaperWorkspaceRecord[]> {
    const rows = await this.prisma.paperWorkspace.findMany({
      where: options.includeArchived ? undefined : { archivedAt: null },
      orderBy: { updatedAt: 'desc' },
    });
    return rows.map(mapWorkspace);
  }

  async updateWorkspace(
    workspaceId: string,
    input: UpdateWorkspaceRecordInput,
  ): Promise<PaperWorkspaceRecord> {
    try {
      const updated = await this.fence(async (tx) => {
        // R18-P2-3: Serialize concurrent metadata PATCHes per workspace and commit paired
        // TitleCard + PaperWorkspace updates atomically in one transaction so concurrent renames
        // can never diverge between TitleCard.workingTitle and PaperWorkspace.displayTitle.
        await acquireWorkspaceCommandLock(tx, workspaceId);
        const existing = await tx.paperWorkspace.findUnique({ where: { id: workspaceId } });
        if (!existing) {
          throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${workspaceId}" not found.`);
        }
        if (input.sync_title_card) {
          const cardUpdateData: Prisma.TitleCardUpdateInput = {
            updatedAt: new Date(input.now),
            ...(input.sync_title_card.working_title !== undefined
              ? { workingTitle: input.sync_title_card.working_title }
              : {}),
            ...(input.sync_title_card.status !== undefined
              ? { status: input.sync_title_card.status }
              : {}),
          };
          const existingCard = await tx.titleCard.findUnique({
            where: { id: input.sync_title_card.title_card_id },
          });
          if (!existingCard) {
            throw new AppError(
              404,
              'NOT_FOUND',
              `TitleCard "${input.sync_title_card.title_card_id}" not found.`,
            );
          }
          await tx.titleCard.update({
            where: { id: input.sync_title_card.title_card_id },
            data: cardUpdateData,
          });
        }
        return tx.paperWorkspace.update({
          where: { id: workspaceId },
          data: {
            displayTitle: input.display_title,
            shelfStatus: input.shelf_status,
            lineageKind: input.lineage_kind,
            titleCardId: input.title_card_id,
            literatureTopicId: input.literature_topic_id,
            acceptedBridgeId: input.accepted_bridge_id,
            paperProjectId: input.paper_project_id,
            implementationProjectId: input.implementation_project_id,
            adoptedWaitingWorkflowRunId: input.adopted_waiting_workflow_run_id,
            defaultProvider: input.default_provider,
            defaultAutonomyMode: input.default_autonomy_mode,
            lastActiveThreadId: input.last_active_thread_id,
            archivedAt:
              input.archived_at === undefined
                ? undefined
                : input.archived_at === null
                  ? null
                  : new Date(input.archived_at),
            updatedAt: new Date(input.now),
          },
        });
      });
      return mapWorkspace(updated);
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppError(409, 'VERSION_CONFLICT', 'Workspace update violates unique lineage constraint.');
      }
      throw error;
    }
  }

  async deleteWorkspace(workspaceId: string): Promise<void> {
    await this.fence(async (tx) => {
      await acquireWorkspaceCommandLock(tx, workspaceId);
      const existing = await tx.paperWorkspace.findUnique({ where: { id: workspaceId } });
      if (!existing) {
        throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${workspaceId}" not found.`);
      }
      // R12-P1-3: Refuse physical deletion atomically under the per-workspace command lock
      // whenever any claimed or ambiguous command ledger exists on this workspace.
      const unsettledCount = await tx.paperWorkspaceCommandLedger.count({
        where: {
          workspaceId,
          claimStatus: { in: ['claimed', 'ambiguous'] },
        },
      });
      if (unsettledCount > 0) {
        throw new AppError(
          409,
          'WORKSPACE_DELETE_FORBIDDEN_AUDIT_RETAINED',
          '该论文存在尚未结算或结果未明的高影响命令记录，禁止物理删除；请先核对和解或使用「归档隐藏」以保留完整溯源。',
          {
            blocked_reason_codes: ['HAS_UNSETTLED_COMMANDS'],
            recommended_action: 'archive_hide',
            unsettled_command_count: unsettledCount,
          },
        );
      }
      await tx.paperWorkspace.delete({ where: { id: workspaceId } });
    });
  }

  async createThread(input: CreateThreadRecordInput): Promise<PaperWorkspaceThreadRecord> {
    const created = await this.fence(async (tx) => {
      const workspace = await tx.paperWorkspace.findUnique({ where: { id: input.workspace_id } });
      if (!workspace) {
        throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${input.workspace_id}" not found.`);
      }
      return tx.paperWorkspaceThread.create({
        data: {
          id: input.id,
          workspaceId: input.workspace_id,
          title: input.title,
          provider: input.provider,
          providerThreadId: input.provider_thread_id ?? null,
          autonomyMode: input.autonomy_mode,
          threadStatus: input.thread_status ?? 'idle',
          activeOperatorRunId: null,
          materializedSnapshotSeq: 0,
          lastEventSeq: 0,
          createdAt: new Date(input.now),
          updatedAt: new Date(input.now),
        },
      });
    });
    return mapThread(created);
  }

  async findThreadById(threadId: string): Promise<PaperWorkspaceThreadRecord | null> {
    const row = await this.prisma.paperWorkspaceThread.findUnique({ where: { id: threadId } });
    return row ? mapThread(row) : null;
  }

  async listThreadsByWorkspace(
    workspaceId: string,
    options: { includeArchived?: boolean } = {},
  ): Promise<PaperWorkspaceThreadRecord[]> {
    const rows = await this.prisma.paperWorkspaceThread.findMany({
      where: {
        workspaceId,
        ...(options.includeArchived ? {} : { threadStatus: { not: 'archived' } }),
      },
      orderBy: { updatedAt: 'desc' },
    });
    return rows.map(mapThread);
  }

  async updateThread(
    threadId: string,
    input: UpdateThreadRecordInput,
  ): Promise<PaperWorkspaceThreadRecord> {
    const updated = await this.fence(async (tx) => {
      // R34-P2-2: Lock the thread row FOR UPDATE (matching createOperatorRun) so archiving
      // cannot race past concurrent turn admission and hide a running turn.
      const lockedThreads = await tx.$queryRaw<
        Array<{
          id: string;
          threadStatus: string;
          activeOperatorRunId: string | null;
        }>
      >`
        SELECT "id", "threadStatus", "activeOperatorRunId"
        FROM "PaperWorkspaceThread"
        WHERE "id" = ${threadId}
        FOR UPDATE
      `;
      const existing = lockedThreads[0];
      if (!existing) {
        throw new AppError(404, 'NOT_FOUND', `PaperWorkspaceThread "${threadId}" not found.`);
      }
      if (input.thread_status === 'archived') {
        if (existing.threadStatus === 'running') {
          throw new AppError(
            409,
            'CONCURRENT_TURN_ACTIVE',
            `Cannot archive thread "${threadId}" while an operator turn is still running.`,
            { active_run_id: existing.activeOperatorRunId },
          );
        }
        const runningRun = await tx.paperWorkspaceOperatorRun.findFirst({
          where: { threadId, runStatus: 'running' },
          select: { id: true },
        });
        if (runningRun) {
          throw new AppError(
            409,
            'CONCURRENT_TURN_ACTIVE',
            `Cannot archive thread "${threadId}" while operator run "${runningRun.id}" is still running.`,
            { active_run_id: runningRun.id },
          );
        }
      }
      return tx.paperWorkspaceThread.update({
        where: { id: threadId },
        data: {
          title: input.title,
          provider: input.provider,
          providerThreadId: input.provider_thread_id,
          autonomyMode: input.autonomy_mode,
          threadStatus: input.thread_status,
          activeOperatorRunId: input.active_operator_run_id,
          updatedAt: new Date(input.now),
        },
      });
    });
    return mapThread(updated);
  }

  async createOperatorRun(input: CreateOperatorRunInput): Promise<PaperWorkspaceOperatorRunRecord> {
    const created = await this.fence(async (tx) => {
      const lockedThreads = await tx.$queryRaw<
        Array<{
          id: string;
          workspaceId: string;
          threadStatus: string;
          activeOperatorRunId: string | null;
        }>
      >`
        SELECT "id", "workspaceId", "threadStatus", "activeOperatorRunId"
        FROM "PaperWorkspaceThread"
        WHERE "id" = ${input.thread_id}
        FOR UPDATE
      `;
      const thread = lockedThreads[0];
      if (!thread || thread.workspaceId !== input.workspace_id) {
        throw new AppError(404, 'NOT_FOUND', `Thread "${input.thread_id}" not found in workspace.`);
      }
      if (thread.threadStatus === 'archived') {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          `Thread "${input.thread_id}" is archived and cannot accept new runs.`,
        );
      }
      if (input.run_status === 'running') {
        if (thread.threadStatus === 'running') {
          throw new AppError(
            409,
            'CONCURRENT_TURN_ACTIVE',
            'This thread already has an active running turn.',
            { active_run_id: thread.activeOperatorRunId },
          );
        }
        if (thread.activeOperatorRunId) {
          const existingRun = await tx.paperWorkspaceOperatorRun.findUnique({
            where: { id: thread.activeOperatorRunId },
            select: { id: true, runStatus: true },
          });
          if (existingRun && existingRun.runStatus === 'running') {
            throw new AppError(
              409,
              'CONCURRENT_TURN_ACTIVE',
              'This thread already has an active running turn.',
              { active_run_id: existingRun.id },
            );
          }
        }
      }
      const run = await tx.paperWorkspaceOperatorRun.create({
        data: {
          id: input.id,
          workspaceId: input.workspace_id,
          threadId: input.thread_id,
          originChannel: input.origin_channel,
          provider: input.provider,
          providerThreadId: input.provider_thread_id ?? null,
          providerTurnId: input.provider_turn_id ?? null,
          titleCardId: input.title_card_id ?? null,
          acceptedBridgeId: input.accepted_bridge_id ?? null,
          paperProjectId: input.paper_project_id ?? null,
          implementationProjectId: input.implementation_project_id ?? null,
          originatingWorkflowRunId: input.originating_workflow_run_id ?? null,
          lastCompletedNode: input.last_completed_node ?? null,
          pendingProposalId: input.pending_proposal_id ?? null,
          selectedArtifactRefsJson: toJsonInput(input.selected_artifact_refs ?? []),
          runStatus: input.run_status,
          partialAssistantText: input.partial_assistant_text ?? '',
          orchestratorTraceJson: toJsonInput(input.orchestrator_trace ?? []),
          startedAt: new Date(input.now),
          updatedAt: new Date(input.now),
        },
      });
      await tx.paperWorkspaceThread.update({
        where: { id: input.thread_id },
        data: {
          activeOperatorRunId: run.id,
          threadStatus: input.run_status === 'running' ? 'running' : thread.threadStatus,
          updatedAt: new Date(input.now),
        },
      });
      return run;
    });
    return mapOperatorRun(created);
  }

  async findOperatorRunById(runId: string): Promise<PaperWorkspaceOperatorRunRecord | null> {
    const row = await this.prisma.paperWorkspaceOperatorRun.findUnique({ where: { id: runId } });
    return row ? mapOperatorRun(row) : null;
  }

  async listOperatorRunsByThread(threadId: string): Promise<PaperWorkspaceOperatorRunRecord[]> {
    const rows = await this.prisma.paperWorkspaceOperatorRun.findMany({
      where: { threadId },
      orderBy: { startedAt: 'desc' },
    });
    return rows.map(mapOperatorRun);
  }

  async listRunningOperatorRuns(): Promise<PaperWorkspaceOperatorRunRecord[]> {
    const rows = await this.prisma.paperWorkspaceOperatorRun.findMany({
      where: { runStatus: 'running' },
    });
    return rows.map(mapOperatorRun);
  }

  async updateOperatorRun(
    runId: string,
    input: UpdateOperatorRunInput,
  ): Promise<PaperWorkspaceOperatorRunRecord> {
    const updated = await this.fence(async (tx) => {
      const existing = await tx.paperWorkspaceOperatorRun.findUnique({ where: { id: runId } });
      if (!existing) {
        throw new AppError(404, 'NOT_FOUND', `PaperWorkspaceOperatorRun "${runId}" not found.`);
      }
      return tx.paperWorkspaceOperatorRun.update({
        where: { id: runId },
        data: {
          providerThreadId: input.provider_thread_id,
          providerTurnId: input.provider_turn_id,
          originatingWorkflowRunId: input.originating_workflow_run_id,
          lastCompletedNode: input.last_completed_node,
          pendingProposalId: input.pending_proposal_id,
          selectedArtifactRefsJson:
            input.selected_artifact_refs !== undefined
              ? toJsonInput(input.selected_artifact_refs)
              : undefined,
          runStatus: input.run_status,
          partialAssistantText: input.partial_assistant_text,
          orchestratorTraceJson:
            input.orchestrator_trace !== undefined
              ? toJsonInput(input.orchestrator_trace)
              : undefined,
          errorCode: input.error_code,
          errorMessage: input.error_message,
          endedAt:
            input.ended_at === undefined
              ? undefined
              : input.ended_at === null
                ? null
                : new Date(input.ended_at),
          updatedAt: new Date(input.now),
        },
      });
    });
    return mapOperatorRun(updated);
  }

  async createCommandLedger(
    input: CreateCommandLedgerInput,
  ): Promise<PaperWorkspaceCommandLedgerRecord> {
    try {
      const created = await this.fence(async (tx) => {
        await acquireWorkspaceCommandLock(tx, input.workspace_id);
        // R49-P1-1: Verify live thread autonomy atomically under a FOR SHARE row lock on the
        // PaperWorkspaceThread row (serializing with updateThread's FOR UPDATE) inside the same
        // transaction that inserts the command claim so a concurrent switch to discuss_only or
        // confirm_each_step cannot race past automatic workflow dispatch.
        if (input.required_thread_autonomy_modes && input.required_thread_autonomy_modes.length > 0) {
          const lockedThreads = await tx.$queryRaw<Array<{ autonomyMode: string }>>`
            SELECT "autonomyMode"
            FROM "PaperWorkspaceThread"
            WHERE "id" = ${input.thread_id}
            FOR SHARE
          `;
          const liveMode = lockedThreads[0]?.autonomyMode as PaperWorkspaceAutonomyMode | undefined;
          if (!liveMode) {
            throw new AppError(404, 'NOT_FOUND', `PaperWorkspaceThread "${input.thread_id}" not found.`);
          }
          if (!input.required_thread_autonomy_modes.includes(liveMode)) {
            throw new AppError(
              409,
              'GATE_CONSTRAINT_FAILED',
              `Automatic workflow step halted because thread autonomy mode changed to "${liveMode}".`,
              {
                reason_code: 'THREAD_AUTONOMY_MODE_RESTRICTED',
                current_autonomy_mode: liveMode,
              },
            );
          }
        }
        return tx.paperWorkspaceCommandLedger.create({
          data: {
            id: input.id,
            operatorRunId: input.operator_run_id,
            workspaceId: input.workspace_id,
            threadId: input.thread_id,
            actionScope: input.action_scope,
            targetSourceHash: input.target_source_hash,
            idempotencyKey: input.idempotency_key,
            canonicalRequestJson: toJsonInput(input.canonical_request),
            requestHash: input.request_hash,
            claimStatus: input.claim_status ?? 'claimed',
            createdAt: new Date(input.now),
            updatedAt: new Date(input.now),
          },
        });
      });
      return mapCommandLedger(created);
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existingActive = await this.prisma.paperWorkspaceCommandLedger.findFirst({
          where: {
            workspaceId: input.workspace_id,
            actionScope: input.action_scope,
            targetSourceHash: input.target_source_hash,
            claimStatus: { in: ['claimed', 'ambiguous'] },
          },
        });
        if (existingActive) {
          throw new AppError(
            409,
            existingActive.claimStatus === 'ambiguous'
              ? 'WORKSPACE_AMBIGUOUS_COMMAND_BLOCKED'
              : 'CONCURRENT_ADVANCE',
            `An active or ambiguous command ledger entry already holds (${input.action_scope}, ${input.target_source_hash}).`,
            {
              existing_command_id: existingActive.id,
              existing_claim_status: existingActive.claimStatus,
            },
          );
        }
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `Command ledger entry with idempotency_key "${input.idempotency_key}" already exists.`,
        );
      }
      throw error;
    }
  }

  async findCommandLedgerById(
    commandId: string,
  ): Promise<PaperWorkspaceCommandLedgerRecord | null> {
    const row = await this.prisma.paperWorkspaceCommandLedger.findUnique({
      where: { id: commandId },
    });
    return row ? mapCommandLedger(row) : null;
  }

  async findCommandLedgerByIdempotencyKey(
    workspaceId: string,
    idempotencyKey: string,
  ): Promise<PaperWorkspaceCommandLedgerRecord | null> {
    const row = await this.prisma.paperWorkspaceCommandLedger.findUnique({
      where: { workspaceId_idempotencyKey: { workspaceId, idempotencyKey } },
    });
    return row ? mapCommandLedger(row) : null;
  }

  async listCommandLedgersByWorkspace(
    workspaceId: string,
    options: { claimStatuses?: PaperWorkspaceCommandClaimStatus[] } = {},
  ): Promise<PaperWorkspaceCommandLedgerRecord[]> {
    const rows = await this.prisma.paperWorkspaceCommandLedger.findMany({
      where: {
        workspaceId,
        ...(options.claimStatuses ? { claimStatus: { in: options.claimStatuses } } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapCommandLedger);
  }

  async listClaimedOrphanedCommands(): Promise<PaperWorkspaceCommandLedgerRecord[]> {
    const rows = await this.prisma.paperWorkspaceCommandLedger.findMany({
      where: { claimStatus: 'claimed' },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(mapCommandLedger);
  }

  async updateCommandLedger(
    commandId: string,
    input: UpdateCommandLedgerInput,
  ): Promise<PaperWorkspaceCommandLedgerRecord> {
    const updated = await this.fence(async (tx) => {
      if (input.expected_current_status !== undefined) {
        const count = await tx.paperWorkspaceCommandLedger.updateMany({
          where: { id: commandId, claimStatus: input.expected_current_status },
          data: {
            claimStatus: input.claim_status,
            receiptRefJson: toNullableJsonInput(input.receipt_ref),
            supersededByCommandId: input.superseded_by_command_id,
            humanDispositionJson: toNullableJsonInput(input.human_disposition),
            updatedAt: new Date(input.now),
          },
        });
        if (count.count === 0) {
          const existing = await tx.paperWorkspaceCommandLedger.findUnique({
            where: { id: commandId },
          });
          if (!existing) {
            throw new AppError(404, 'NOT_FOUND', `Command ledger entry "${commandId}" not found.`);
          }
          throw new AppError(
            409,
            'VERSION_CONFLICT',
            `Command ledger "${commandId}" expected status "${input.expected_current_status}", found "${existing.claimStatus}".`,
          );
        }
        const refreshed = await tx.paperWorkspaceCommandLedger.findUniqueOrThrow({
          where: { id: commandId },
        });
        return refreshed;
      }

      const existing = await tx.paperWorkspaceCommandLedger.findUnique({
        where: { id: commandId },
      });
      if (!existing) {
        throw new AppError(404, 'NOT_FOUND', `Command ledger entry "${commandId}" not found.`);
      }
      return tx.paperWorkspaceCommandLedger.update({
        where: { id: commandId },
        data: {
          claimStatus: input.claim_status,
          receiptRefJson: toNullableJsonInput(input.receipt_ref),
          supersededByCommandId: input.superseded_by_command_id,
          humanDispositionJson: toNullableJsonInput(input.human_disposition),
          updatedAt: new Date(input.now),
        },
      });
    });
    return mapCommandLedger(updated);
  }

  async createPendingProposal(
    input: CreatePendingProposalInput,
  ): Promise<PaperWorkspacePendingProposalRecord> {
    const created = await this.fence(async (tx) =>
      tx.paperWorkspacePendingProposal.create({
        data: {
          id: input.id,
          workspaceId: input.workspace_id,
          threadId: input.thread_id,
          operatorRunId: input.operator_run_id,
          proposalKind: input.proposal_kind,
          commandClass: input.command_class,
          implementationProjectId: input.implementation_project_id ?? null,
          validationCycleId: input.validation_cycle_id ?? null,
          targetActionScope: input.target_action_scope,
          payloadJson: toJsonInput(input.payload),
          previewHash: input.preview_hash ?? null,
          sourceHash: input.source_hash,
          templateHash: input.template_hash ?? null,
          reservedConfirmationRecordId: input.reserved_confirmation_record_id ?? null,
          acceptanceBusinessIdempotencyKey: input.acceptance_business_idempotency_key ?? null,
          status: 'pending',
          createdAt: new Date(input.now),
          updatedAt: new Date(input.now),
        },
      }),
    );
    return mapPendingProposal(created);
  }

  async findPendingProposalById(
    proposalId: string,
  ): Promise<PaperWorkspacePendingProposalRecord | null> {
    const row = await this.prisma.paperWorkspacePendingProposal.findUnique({
      where: { id: proposalId },
    });
    return row ? mapPendingProposal(row) : null;
  }

  async listPendingProposalsByWorkspace(
    workspaceId: string,
    options: { statuses?: PaperWorkspaceProposalStatus[] } = {},
  ): Promise<PaperWorkspacePendingProposalRecord[]> {
    const rows = await this.prisma.paperWorkspacePendingProposal.findMany({
      where: {
        workspaceId,
        ...(options.statuses ? { status: { in: options.statuses } } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapPendingProposal);
  }

  async updatePendingProposal(
    proposalId: string,
    input: UpdatePendingProposalInput,
  ): Promise<PaperWorkspacePendingProposalRecord> {
    const updated = await this.fence(async (tx) => {
      if (input.expected_current_status !== undefined) {
        const result = await tx.paperWorkspacePendingProposal.updateMany({
          where: { id: proposalId, status: input.expected_current_status },
          data: {
            status: input.status,
            consumedAt:
              input.consumed_at === undefined
                ? undefined
                : input.consumed_at === null
                  ? null
                  : new Date(input.consumed_at),
            reservedConfirmationRecordId: input.reserved_confirmation_record_id,
            acceptanceBusinessIdempotencyKey: input.acceptance_business_idempotency_key,
            payloadJson: input.payload !== undefined ? toJsonInput(input.payload) : undefined,
            updatedAt: new Date(input.now),
          },
        });
        if (result.count === 0) {
          const existing = await tx.paperWorkspacePendingProposal.findUnique({
            where: { id: proposalId },
          });
          if (!existing) {
            throw new AppError(404, 'NOT_FOUND', `Pending proposal "${proposalId}" not found.`);
          }
          throw new AppError(
            409,
            'PROPOSAL_NOT_PENDING',
            `Proposal "${proposalId}" expected status "${input.expected_current_status}", found "${existing.status}".`,
          );
        }
        return tx.paperWorkspacePendingProposal.findUniqueOrThrow({ where: { id: proposalId } });
      }
      const existing = await tx.paperWorkspacePendingProposal.findUnique({
        where: { id: proposalId },
      });
      if (!existing) {
        throw new AppError(404, 'NOT_FOUND', `Pending proposal "${proposalId}" not found.`);
      }
      return tx.paperWorkspacePendingProposal.update({
        where: { id: proposalId },
        data: {
          status: input.status,
          consumedAt:
            input.consumed_at === undefined
              ? undefined
              : input.consumed_at === null
                ? null
                : new Date(input.consumed_at),
          reservedConfirmationRecordId: input.reserved_confirmation_record_id,
          acceptanceBusinessIdempotencyKey: input.acceptance_business_idempotency_key,
          payloadJson: input.payload !== undefined ? toJsonInput(input.payload) : undefined,
          updatedAt: new Date(input.now),
        },
      });
    });
    return mapPendingProposal(updated);
  }

  async claimProposalAndCreateCommandLedger(input: {
    proposal_id: string;
    workspace_id: string;
    command: CreateCommandLedgerInput;
    now: string;
  }): Promise<{
    proposal: PaperWorkspacePendingProposalRecord;
    command: PaperWorkspaceCommandLedgerRecord;
  }> {
    try {
      const result = await this.fence(async (tx) => {
        await acquireWorkspaceCommandLock(tx, input.workspace_id);
        // R12-P2-2: Recheck workspace-wide ambiguous commands at the locked claim boundary
        // BEFORE consuming the proposal or creating a command ledger row.
        const ambiguousCommands = await tx.paperWorkspaceCommandLedger.findMany({
          where: {
            workspaceId: input.workspace_id,
            claimStatus: 'ambiguous',
          },
          select: { id: true },
        });
        if (ambiguousCommands.length > 0) {
          throw new AppError(
            409,
            'WORKSPACE_AMBIGUOUS_COMMAND_BLOCKED',
            'Workspace has unreconciled ambiguous commands; reconcile them before approving proposals.',
            { ambiguous_command_ids: ambiguousCommands.map((c) => c.id) },
          );
        }
        const consumedCount = await tx.paperWorkspacePendingProposal.updateMany({
          where: {
            id: input.proposal_id,
            workspaceId: input.workspace_id,
            status: 'pending',
          },
          data: {
            status: 'consumed',
            consumedAt: new Date(input.now),
            updatedAt: new Date(input.now),
          },
        });
        if (consumedCount.count === 0) {
          const existing = await tx.paperWorkspacePendingProposal.findUnique({
            where: { id: input.proposal_id },
          });
          if (!existing || existing.workspaceId !== input.workspace_id) {
            throw new AppError(404, 'NOT_FOUND', `Pending proposal "${input.proposal_id}" not found.`);
          }
          throw new AppError(
            409,
            'PROPOSAL_NOT_PENDING',
            `Proposal "${input.proposal_id}" expected status "pending", found "${existing.status}".`,
          );
        }

        const cmd = input.command;
        const createdCommand = await tx.paperWorkspaceCommandLedger.create({
          data: {
            id: cmd.id,
            operatorRunId: cmd.operator_run_id,
            workspaceId: cmd.workspace_id,
            threadId: cmd.thread_id,
            actionScope: cmd.action_scope,
            targetSourceHash: cmd.target_source_hash,
            idempotencyKey: cmd.idempotency_key,
            canonicalRequestJson: toJsonInput(cmd.canonical_request),
            requestHash: cmd.request_hash,
            claimStatus: cmd.claim_status ?? 'claimed',
            createdAt: new Date(cmd.now),
            updatedAt: new Date(cmd.now),
          },
        });

        const updatedProposal = await tx.paperWorkspacePendingProposal.findUniqueOrThrow({
          where: { id: input.proposal_id },
        });
        return { proposal: updatedProposal, command: createdCommand };
      });

      return {
        proposal: mapPendingProposal(result.proposal),
        command: mapCommandLedger(result.command),
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existingActive = await this.prisma.paperWorkspaceCommandLedger.findFirst({
          where: {
            workspaceId: input.command.workspace_id,
            actionScope: input.command.action_scope,
            targetSourceHash: input.command.target_source_hash,
            claimStatus: { in: ['claimed', 'ambiguous'] },
          },
        });
        if (existingActive) {
          throw new AppError(
            409,
            existingActive.claimStatus === 'ambiguous'
              ? 'WORKSPACE_AMBIGUOUS_COMMAND_BLOCKED'
              : 'CONCURRENT_ADVANCE',
            `An active or ambiguous command ledger entry already holds (${input.command.action_scope}, ${input.command.target_source_hash}).`,
            {
              existing_command_id: existingActive.id,
              existing_claim_status: existingActive.claimStatus,
            },
          );
        }
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `Command ledger entry with idempotency_key "${input.command.idempotency_key}" already exists.`,
        );
      }
      throw error;
    }
  }

  async createMessage(input: CreateMessageInput): Promise<PaperWorkspaceMessageRecord> {
    const created = await this.fence(async (tx) =>
      tx.paperWorkspaceMessage.create({
        data: {
          id: input.id,
          threadId: input.thread_id,
          operatorRunId: input.operator_run_id ?? null,
          role: input.role,
          contentMarkdown: input.content_markdown,
          orchestratorTraceJson: toNullableJsonInput(input.orchestrator_trace),
          boundActionRefJson: toNullableJsonInput(input.bound_action_ref),
          materialRefsJson: toNullableJsonInput(input.material_refs),
          createdAt: new Date(input.now),
        },
      }),
    );
    return mapMessage(created);
  }

  async listMessagesByThread(threadId: string): Promise<PaperWorkspaceMessageRecord[]> {
    const rows = await this.prisma.paperWorkspaceMessage.findMany({
      where: { threadId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(mapMessage);
  }

  async appendThreadEvent(
    input: AppendThreadEventInput,
  ): Promise<PaperWorkspaceThreadEventRecord> {
    const created = await this.fence(async (tx) => {
      const updatedThread = await tx.paperWorkspaceThread.update({
        where: { id: input.thread_id },
        data: {
          lastEventSeq: { increment: 1 },
          updatedAt: new Date(input.now),
        },
      });
      const nextSeq = updatedThread.lastEventSeq;

      const eventRow = await tx.paperWorkspaceThreadEvent.create({
        data: {
          threadId: input.thread_id,
          seq: nextSeq,
          operatorRunId: input.operator_run_id ?? null,
          eventType: input.event_type,
          payloadJson: toJsonInput(input.payload),
          createdAt: new Date(input.now),
        },
      });

      if (input.materialize) {
        const mat = input.materialize;
        if (mat.run_id) {
          await tx.paperWorkspaceOperatorRun.update({
            where: { id: mat.run_id },
            data: {
              partialAssistantText: mat.partial_assistant_text,
              orchestratorTraceJson:
                mat.orchestrator_trace !== undefined
                  ? toJsonInput(mat.orchestrator_trace)
                  : undefined,
              runStatus: mat.run_status,
              errorCode: mat.error_code,
              errorMessage: mat.error_message,
              endedAt:
                mat.ended_at === undefined
                  ? undefined
                  : mat.ended_at === null
                    ? null
                    : new Date(mat.ended_at),
              updatedAt: new Date(input.now),
            },
          });
        }
        if (mat.message) {
          await tx.paperWorkspaceMessage.create({
            data: {
              id: mat.message.id,
              threadId: input.thread_id,
              operatorRunId: mat.message.operator_run_id ?? null,
              role: mat.message.role,
              contentMarkdown: mat.message.content_markdown,
              orchestratorTraceJson: toNullableJsonInput(mat.message.orchestrator_trace),
              boundActionRefJson: toNullableJsonInput(mat.message.bound_action_ref),
              materialRefsJson: toNullableJsonInput(mat.message.material_refs),
              createdAt: new Date(input.now),
            },
          });
        }
        const ownerRunId = mat.run_id ?? input.operator_run_id ?? null;
        const ownsActiveSlot = !ownerRunId || updatedThread.activeOperatorRunId === ownerRunId;
        await tx.paperWorkspaceThread.update({
          where: { id: input.thread_id },
          data: {
            materializedSnapshotSeq: nextSeq,
            ...(ownsActiveSlot
              ? {
                  // R24-P2-3: Never overwrite an archived thread status with a terminal run status.
                  threadStatus:
                    updatedThread.threadStatus === 'archived'
                      ? 'archived'
                      : mat.thread_status,
                  activeOperatorRunId: mat.clear_active_run ? null : undefined,
                }
              : {}),
            updatedAt: new Date(input.now),
          },
        });
      }

      return eventRow;
    });

    return mapThreadEvent(created);
  }

  async appendThreadEventIfRunRunning(
    input: AppendThreadEventInput,
  ): Promise<PaperWorkspaceThreadEventRecord | null> {
    const targetRunId = input.operator_run_id;
    if (!targetRunId) {
      return null;
    }
    const created = await this.fence(async (tx) => {
      // R43-P1-1: Lock the thread row and verify the target run is still active & running inside
      // the same transaction as the event append so a late Stop event can never receive a higher
      // sequence than turn_completed / turn_cancelled / turn_failed.
      const threadRows = await tx.$queryRaw<
        Array<{ id: string; active_operator_run_id: string | null }>
      >`SELECT "id", "activeOperatorRunId" AS active_operator_run_id FROM "PaperWorkspaceThread" WHERE "id" = ${input.thread_id} FOR UPDATE`;
      const threadRow = threadRows[0];
      if (!threadRow || threadRow.active_operator_run_id !== targetRunId) {
        return null;
      }
      const runRow = await tx.paperWorkspaceOperatorRun.findUnique({
        where: { id: targetRunId },
      });
      if (!runRow || runRow.threadId !== input.thread_id || runRow.runStatus !== 'running') {
        return null;
      }

      const updatedThread = await tx.paperWorkspaceThread.update({
        where: { id: input.thread_id },
        data: {
          lastEventSeq: { increment: 1 },
          updatedAt: new Date(input.now),
        },
      });
      const nextSeq = updatedThread.lastEventSeq;

      const eventRow = await tx.paperWorkspaceThreadEvent.create({
        data: {
          threadId: input.thread_id,
          seq: nextSeq,
          operatorRunId: input.operator_run_id ?? null,
          eventType: input.event_type,
          payloadJson: toJsonInput(input.payload),
          createdAt: new Date(input.now),
        },
      });

      if (input.materialize) {
        const mat = input.materialize;
        if (mat.run_id) {
          await tx.paperWorkspaceOperatorRun.update({
            where: { id: mat.run_id },
            data: {
              partialAssistantText: mat.partial_assistant_text,
              orchestratorTraceJson:
                mat.orchestrator_trace !== undefined
                  ? toJsonInput(mat.orchestrator_trace)
                  : undefined,
              runStatus: mat.run_status,
              errorCode: mat.error_code,
              errorMessage: mat.error_message,
              endedAt:
                mat.ended_at === undefined
                  ? undefined
                  : mat.ended_at === null
                    ? null
                    : new Date(mat.ended_at),
              updatedAt: new Date(input.now),
            },
          });
        }
        if (mat.message) {
          await tx.paperWorkspaceMessage.create({
            data: {
              id: mat.message.id,
              threadId: input.thread_id,
              operatorRunId: mat.message.operator_run_id ?? null,
              role: mat.message.role,
              contentMarkdown: mat.message.content_markdown,
              orchestratorTraceJson: toNullableJsonInput(mat.message.orchestrator_trace),
              boundActionRefJson: toNullableJsonInput(mat.message.bound_action_ref),
              materialRefsJson: toNullableJsonInput(mat.message.material_refs),
              createdAt: new Date(input.now),
            },
          });
        }
        const ownerRunId = mat.run_id ?? input.operator_run_id ?? null;
        const ownsActiveSlot = !ownerRunId || updatedThread.activeOperatorRunId === ownerRunId;
        await tx.paperWorkspaceThread.update({
          where: { id: input.thread_id },
          data: {
            materializedSnapshotSeq: nextSeq,
            ...(ownsActiveSlot
              ? {
                  threadStatus:
                    updatedThread.threadStatus === 'archived'
                      ? 'archived'
                      : mat.thread_status,
                  activeOperatorRunId: mat.clear_active_run ? null : undefined,
                }
              : {}),
            updatedAt: new Date(input.now),
          },
        });
      }

      return eventRow;
    });

    return created ? mapThreadEvent(created) : null;
  }

  async listThreadEventsAfter(
    threadId: string,
    afterSeq: number,
    limit = 500,
  ): Promise<PaperWorkspaceThreadEventRecord[]> {
    const rows = await this.prisma.paperWorkspaceThreadEvent.findMany({
      where: { threadId, seq: { gt: afterSeq } },
      orderBy: { seq: 'asc' },
      take: limit,
    });
    return rows.map(mapThreadEvent);
  }

  async pruneThreadEventsUpToMaterialized(threadId: string): Promise<number> {
    return this.fence(async (tx) => {
      const thread = await tx.paperWorkspaceThread.findUnique({ where: { id: threadId } });
      if (!thread) return 0;
      const deleted = await tx.paperWorkspaceThreadEvent.deleteMany({
        where: { threadId, seq: { lte: thread.materializedSnapshotSeq } },
      });
      return deleted.count;
    });
  }

  async getThreadSnapshotConsistent(
    workspaceId: string,
    threadId: string,
  ): Promise<PaperWorkspaceThreadSnapshot | null> {
    return runReadOnlySnapshotTransaction(
      this.prisma,
      async (tx) => {
        await tx.$executeRawUnsafe('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const workspace = await tx.paperWorkspace.findUnique({ where: { id: workspaceId } });
        const thread = await tx.paperWorkspaceThread.findUnique({ where: { id: threadId } });
        if (!workspace || !thread || thread.workspaceId !== workspaceId) {
          return null;
        }
        const [messages, activeRun, pendingProposals, ambiguousCommands] = await Promise.all([
          tx.paperWorkspaceMessage.findMany({
            where: { threadId },
            orderBy: { createdAt: 'asc' },
          }),
          thread.activeOperatorRunId
            ? tx.paperWorkspaceOperatorRun.findUnique({ where: { id: thread.activeOperatorRunId } })
            : Promise.resolve(null),
          tx.paperWorkspacePendingProposal.findMany({
            where: { workspaceId, threadId, status: 'pending' },
            orderBy: { createdAt: 'desc' },
          }),
          tx.paperWorkspaceCommandLedger.findMany({
            where: { workspaceId, claimStatus: 'ambiguous' },
            orderBy: { createdAt: 'desc' },
          }),
        ]);
        return {
          workspace: mapWorkspace(workspace),
          thread: mapThread(thread),
          messages: messages.map(mapMessage),
          active_run: activeRun ? mapOperatorRun(activeRun) : null,
          pending_proposals: pendingProposals.map(mapPendingProposal),
          ambiguous_commands: ambiguousCommands.map(mapCommandLedger),
          snapshot_seq: thread.materializedSnapshotSeq,
        };
      },
    );
  }

  async createFileDiffSnapshot(
    input: CreateFileDiffSnapshotInput,
  ): Promise<PaperWorkspaceFileDiffSnapshotRecord> {
    const created = await this.fence(async (tx) =>
      tx.paperWorkspaceFileDiffSnapshot.create({
        data: {
          id: input.id,
          workspaceId: input.workspace_id,
          operatorRunId: input.operator_run_id ?? null,
          relPath: input.rel_path,
          beforeSha256: input.before_sha256 ?? null,
          afterSha256: input.after_sha256,
          unifiedDiffText: input.unified_diff_text,
          capturedAt: new Date(input.captured_at),
        },
      }),
    );
    return mapFileDiff(created);
  }

  async listFileDiffSnapshotsByWorkspace(
    workspaceId: string,
  ): Promise<PaperWorkspaceFileDiffSnapshotRecord[]> {
    const rows = await this.prisma.paperWorkspaceFileDiffSnapshot.findMany({
      where: { workspaceId },
      orderBy: { capturedAt: 'desc' },
    });
    return rows.map(mapFileDiff);
  }

  async findLatestFileDiffSnapshot(
    workspaceId: string,
    relPath: string,
  ): Promise<PaperWorkspaceFileDiffSnapshotRecord | null> {
    const row = await this.prisma.paperWorkspaceFileDiffSnapshot.findFirst({
      where: { workspaceId, relPath },
      orderBy: { capturedAt: 'desc' },
    });
    return row ? mapFileDiff(row) : null;
  }
}
