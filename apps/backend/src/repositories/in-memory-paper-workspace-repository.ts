import path from 'node:path';
import type {
  PaperWorkspaceCommandClaimStatus,
  PaperWorkspaceCommandLedgerRecord,
  PaperWorkspaceFileDiffSnapshotRecord,
  PaperWorkspaceMessageRecord,
  PaperWorkspaceOperatorRunRecord,
  PaperWorkspacePendingProposalRecord,
  PaperWorkspaceProposalStatus,
  PaperWorkspaceRecord,
  PaperWorkspaceThreadEventRecord,
  PaperWorkspaceThreadRecord,
  PaperWorkspaceThreadSnapshot,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import { AppError } from '../errors/app-error.js';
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
} from './paper-workspace-repository.js';

function clone<T>(value: T): T {
  return structuredClone(value);
}

export function normalizeCanonicalDir(dirPath: string): string {
  const resolved = path.resolve(dirPath);
  const trimmed = resolved.replace(/[\\/]+$/, '');
  return trimmed.length > 0 ? trimmed : path.parse(resolved).root;
}

export function directoriesOverlap(dirA: string, dirB: string): boolean {
  const normA = normalizeCanonicalDir(dirA);
  const normB = normalizeCanonicalDir(dirB);
  if (normA === normB) {
    return true;
  }
  const relAtoB = path.relative(normA, normB);
  if (relAtoB.length > 0 && !relAtoB.startsWith('..') && !path.isAbsolute(relAtoB)) {
    return true;
  }
  const relBtoA = path.relative(normB, normA);
  if (relBtoA.length > 0 && !relBtoA.startsWith('..') && !path.isAbsolute(relBtoA)) {
    return true;
  }
  return false;
}

export class InMemoryPaperWorkspaceRepository implements PaperWorkspaceRepository {
  private readonly workspaces = new Map<string, PaperWorkspaceRecord>();
  private readonly threads = new Map<string, PaperWorkspaceThreadRecord>();
  private readonly runs = new Map<string, PaperWorkspaceOperatorRunRecord>();
  private readonly ledgers = new Map<string, PaperWorkspaceCommandLedgerRecord>();
  private readonly proposals = new Map<string, PaperWorkspacePendingProposalRecord>();
  private readonly messages = new Map<string, PaperWorkspaceMessageRecord>();
  private readonly events = new Map<string, PaperWorkspaceThreadEventRecord[]>();
  private readonly diffs = new Map<string, PaperWorkspaceFileDiffSnapshotRecord>();

  async createWorkspace(input: CreateWorkspaceRecordInput): Promise<PaperWorkspaceRecord> {
    const canonicalDir = normalizeCanonicalDir(input.workspace_dir);
    for (const existing of this.workspaces.values()) {
      if (directoriesOverlap(existing.workspace_dir, canonicalDir)) {
        throw new AppError(
          409,
          'WORKSPACE_DIR_OVERLAP',
          `Workspace directory "${canonicalDir}" overlaps with existing workspace "${existing.id}" (${existing.workspace_dir}).`,
          { existing_workspace_id: existing.id, existing_workspace_dir: existing.workspace_dir },
        );
      }
      if (
        input.lineage_kind === 'topic_card'
        && input.title_card_id
        && existing.lineage_kind === 'topic_card'
        && existing.title_card_id === input.title_card_id
      ) {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `A topic_card workspace already exists for title_card_id "${input.title_card_id}".`,
          { existing_workspace_id: existing.id },
        );
      }
      if (input.accepted_bridge_id && existing.accepted_bridge_id === input.accepted_bridge_id) {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `A workspace already exists for accepted_bridge_id "${input.accepted_bridge_id}".`,
          { existing_workspace_id: existing.id },
        );
      }
      if (input.paper_project_id && existing.paper_project_id === input.paper_project_id) {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `A workspace already exists for paper_project_id "${input.paper_project_id}".`,
          { existing_workspace_id: existing.id },
        );
      }
      if (
        input.implementation_project_id
        && existing.implementation_project_id === input.implementation_project_id
      ) {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `A workspace already exists for implementation_project_id "${input.implementation_project_id}".`,
          { existing_workspace_id: existing.id },
        );
      }
    }

    const record: PaperWorkspaceRecord = {
      id: input.id,
      display_title: input.display_title,
      workspace_dir: canonicalDir,
      shelf_status: input.shelf_status,
      lineage_kind: input.lineage_kind,
      title_card_id: input.title_card_id ?? null,
      literature_topic_id: input.literature_topic_id ?? null,
      accepted_bridge_id: input.accepted_bridge_id ?? null,
      paper_project_id: input.paper_project_id ?? null,
      implementation_project_id: input.implementation_project_id ?? null,
      adopted_waiting_workflow_run_id: input.adopted_waiting_workflow_run_id ?? null,
      default_provider: input.default_provider,
      default_autonomy_mode: input.default_autonomy_mode,
      last_active_thread_id: input.last_active_thread_id ?? null,
      archived_at: input.archived_at ?? null,
      created_at: input.now,
      updated_at: input.now,
    };
    this.workspaces.set(record.id, record);
    return clone(record);
  }

  async createWorkspaceWithInitialThread(
    workspaceInput: CreateWorkspaceRecordInput,
    threadInput: CreateThreadRecordInput,
    sideEffects?: AtomicWorkspaceCreationSideEffects,
  ): Promise<{ workspace: PaperWorkspaceRecord; thread: PaperWorkspaceThreadRecord }> {
    const canonicalDir = normalizeCanonicalDir(workspaceInput.workspace_dir);
    for (const existing of this.workspaces.values()) {
      if (directoriesOverlap(existing.workspace_dir, canonicalDir)) {
        throw new AppError(
          409,
          'WORKSPACE_DIR_OVERLAP',
          `Workspace directory "${canonicalDir}" overlaps with existing workspace "${existing.id}" (${existing.workspace_dir}).`,
          { existing_workspace_id: existing.id, existing_workspace_dir: existing.workspace_dir },
        );
      }
    }
    let titleCardId = workspaceInput.title_card_id ?? null;
    let literatureTopicId = workspaceInput.literature_topic_id ?? null;
    if (sideEffects?.create_title_card?.fallbackCreate) {
      const created = await sideEffects.create_title_card.fallbackCreate();
      titleCardId = created.title_card_id;
    }
    if (sideEffects?.create_topic_profile?.fallbackCreate) {
      const created = await sideEffects.create_topic_profile.fallbackCreate();
      literatureTopicId = created.topic_id;
    }
    const workspace = await this.createWorkspace({
      ...workspaceInput,
      title_card_id: titleCardId,
      literature_topic_id: literatureTopicId,
      last_active_thread_id: workspaceInput.last_active_thread_id ?? threadInput.id,
    });
    const thread = await this.createThread({
      ...threadInput,
      workspace_id: workspace.id,
    });
    return { workspace, thread };
  }

  async findOverlappingWorkspace(workspaceDir: string): Promise<PaperWorkspaceRecord | null> {
    const canonicalDir = normalizeCanonicalDir(workspaceDir);
    for (const existing of this.workspaces.values()) {
      if (directoriesOverlap(existing.workspace_dir, canonicalDir)) {
        return clone(existing);
      }
    }
    return null;
  }

  async findWorkspaceById(workspaceId: string): Promise<PaperWorkspaceRecord | null> {
    const found = this.workspaces.get(workspaceId);
    return found ? clone(found) : null;
  }

  async findWorkspaceByDir(workspaceDir: string): Promise<PaperWorkspaceRecord | null> {
    const canonicalDir = normalizeCanonicalDir(workspaceDir);
    for (const existing of this.workspaces.values()) {
      if (existing.workspace_dir === canonicalDir) {
        return clone(existing);
      }
    }
    return null;
  }

  async findTopicCardWorkspace(titleCardId: string): Promise<PaperWorkspaceRecord | null> {
    for (const existing of this.workspaces.values()) {
      if (existing.lineage_kind === 'topic_card' && existing.title_card_id === titleCardId) {
        return clone(existing);
      }
    }
    return null;
  }

  async findWorkspaceByAcceptedBridgeId(
    acceptedBridgeId: string,
  ): Promise<PaperWorkspaceRecord | null> {
    for (const existing of this.workspaces.values()) {
      if (existing.accepted_bridge_id === acceptedBridgeId) {
        return clone(existing);
      }
    }
    return null;
  }

  async findWorkspaceByPaperProjectId(
    paperProjectId: string,
  ): Promise<PaperWorkspaceRecord | null> {
    for (const existing of this.workspaces.values()) {
      if (existing.paper_project_id === paperProjectId) {
        return clone(existing);
      }
    }
    return null;
  }

  async listWorkspaces(
    options: { includeArchived?: boolean } = {},
  ): Promise<PaperWorkspaceRecord[]> {
    const includeArchived = options.includeArchived ?? false;
    return Array.from(this.workspaces.values())
      .filter((ws) => includeArchived || ws.archived_at === null)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map(clone);
  }

  async updateWorkspace(
    workspaceId: string,
    input: UpdateWorkspaceRecordInput,
  ): Promise<PaperWorkspaceRecord> {
    const current = this.workspaces.get(workspaceId);
    if (!current) {
      throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${workspaceId}" not found.`);
    }

    const nextLineage = input.lineage_kind ?? current.lineage_kind;
    const nextTitleCardId = input.title_card_id !== undefined ? input.title_card_id : current.title_card_id;
    const nextBridgeId = input.accepted_bridge_id !== undefined ? input.accepted_bridge_id : current.accepted_bridge_id;
    const nextPaperId = input.paper_project_id !== undefined ? input.paper_project_id : current.paper_project_id;
    const nextImplId = input.implementation_project_id !== undefined
      ? input.implementation_project_id
      : current.implementation_project_id;

    for (const other of this.workspaces.values()) {
      if (other.id === workspaceId) continue;
      if (
        nextLineage === 'topic_card'
        && nextTitleCardId
        && other.lineage_kind === 'topic_card'
        && other.title_card_id === nextTitleCardId
      ) {
        throw new AppError(409, 'VERSION_CONFLICT', 'Duplicate topic_card workspace for titleCardId.');
      }
      if (nextBridgeId && other.accepted_bridge_id === nextBridgeId) {
        throw new AppError(409, 'VERSION_CONFLICT', 'Duplicate accepted_bridge_id across workspaces.');
      }
      if (nextPaperId && other.paper_project_id === nextPaperId) {
        throw new AppError(409, 'VERSION_CONFLICT', 'Duplicate paper_project_id across workspaces.');
      }
      if (nextImplId && other.implementation_project_id === nextImplId) {
        throw new AppError(409, 'VERSION_CONFLICT', 'Duplicate implementation_project_id across workspaces.');
      }
    }

    const updated: PaperWorkspaceRecord = {
      ...current,
      display_title: input.display_title ?? current.display_title,
      shelf_status: input.shelf_status ?? current.shelf_status,
      lineage_kind: nextLineage,
      title_card_id: nextTitleCardId,
      literature_topic_id:
        input.literature_topic_id !== undefined
          ? input.literature_topic_id
          : current.literature_topic_id,
      accepted_bridge_id: nextBridgeId,
      paper_project_id: nextPaperId,
      implementation_project_id: nextImplId,
      adopted_waiting_workflow_run_id:
        input.adopted_waiting_workflow_run_id !== undefined
          ? input.adopted_waiting_workflow_run_id
          : current.adopted_waiting_workflow_run_id,
      default_provider: input.default_provider ?? current.default_provider,
      default_autonomy_mode: input.default_autonomy_mode ?? current.default_autonomy_mode,
      last_active_thread_id:
        input.last_active_thread_id !== undefined
          ? input.last_active_thread_id
          : current.last_active_thread_id,
      archived_at: input.archived_at !== undefined ? input.archived_at : current.archived_at,
      updated_at: input.now,
    };
    this.workspaces.set(workspaceId, updated);
    return clone(updated);
  }

  async deleteWorkspace(workspaceId: string): Promise<void> {
    if (!this.workspaces.has(workspaceId)) {
      throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${workspaceId}" not found.`);
    }
    const unsettledCount = Array.from(this.ledgers.values()).filter(
      (ledger) =>
        ledger.workspace_id === workspaceId
        && (ledger.claim_status === 'claimed' || ledger.claim_status === 'ambiguous'),
    ).length;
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
    this.workspaces.delete(workspaceId);
    const threadIds = new Set<string>();
    for (const [id, thread] of this.threads.entries()) {
      if (thread.workspace_id === workspaceId) {
        threadIds.add(id);
        this.threads.delete(id);
        this.events.delete(id);
      }
    }
    for (const [id, msg] of this.messages.entries()) {
      if (threadIds.has(msg.thread_id)) this.messages.delete(id);
    }
    for (const [id, run] of this.runs.entries()) {
      if (run.workspace_id === workspaceId) this.runs.delete(id);
    }
    for (const [id, ledger] of this.ledgers.entries()) {
      if (ledger.workspace_id === workspaceId) this.ledgers.delete(id);
    }
    for (const [id, proposal] of this.proposals.entries()) {
      if (proposal.workspace_id === workspaceId) this.proposals.delete(id);
    }
    for (const [id, diff] of this.diffs.entries()) {
      if (diff.workspace_id === workspaceId) this.diffs.delete(id);
    }
  }

  async createThread(input: CreateThreadRecordInput): Promise<PaperWorkspaceThreadRecord> {
    if (!this.workspaces.has(input.workspace_id)) {
      throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${input.workspace_id}" not found.`);
    }
    const record: PaperWorkspaceThreadRecord = {
      id: input.id,
      workspace_id: input.workspace_id,
      title: input.title,
      provider: input.provider,
      provider_thread_id: input.provider_thread_id ?? null,
      autonomy_mode: input.autonomy_mode,
      thread_status: input.thread_status ?? 'idle',
      active_operator_run_id: null,
      materialized_snapshot_seq: 0,
      last_event_seq: 0,
      created_at: input.now,
      updated_at: input.now,
    };
    this.threads.set(record.id, record);
    this.events.set(record.id, []);
    return clone(record);
  }

  async findThreadById(threadId: string): Promise<PaperWorkspaceThreadRecord | null> {
    const found = this.threads.get(threadId);
    return found ? clone(found) : null;
  }

  async listThreadsByWorkspace(
    workspaceId: string,
    options: { includeArchived?: boolean } = {},
  ): Promise<PaperWorkspaceThreadRecord[]> {
    const includeArchived = options.includeArchived ?? false;
    return Array.from(this.threads.values())
      .filter((t) => t.workspace_id === workspaceId && (includeArchived || t.thread_status !== 'archived'))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map(clone);
  }

  async updateThread(
    threadId: string,
    input: UpdateThreadRecordInput,
  ): Promise<PaperWorkspaceThreadRecord> {
    const current = this.threads.get(threadId);
    if (!current) {
      throw new AppError(404, 'NOT_FOUND', `PaperWorkspaceThread "${threadId}" not found.`);
    }
    // R34-P2-2: Atomically guard thread archiving against active/running operator turns under
    // the exact same synchronous store boundary used by createOperatorRun.
    if (input.thread_status === 'archived') {
      if (current.thread_status === 'running') {
        throw new AppError(
          409,
          'CONCURRENT_TURN_ACTIVE',
          `Cannot archive thread "${threadId}" while an operator turn is still running.`,
          { active_run_id: current.active_operator_run_id },
        );
      }
      if (current.active_operator_run_id) {
        const activeRun = this.runs.get(current.active_operator_run_id);
        if (activeRun && activeRun.run_status === 'running') {
          throw new AppError(
            409,
            'CONCURRENT_TURN_ACTIVE',
            `Cannot archive thread "${threadId}" while operator run "${activeRun.id}" is still running.`,
            { active_run_id: activeRun.id },
          );
        }
      }
      const runningRun = Array.from(this.runs.values()).find(
        (run) => run.thread_id === threadId && run.run_status === 'running',
      );
      if (runningRun) {
        throw new AppError(
          409,
          'CONCURRENT_TURN_ACTIVE',
          `Cannot archive thread "${threadId}" while operator run "${runningRun.id}" is still running.`,
          { active_run_id: runningRun.id },
        );
      }
    }
    const updated: PaperWorkspaceThreadRecord = {
      ...current,
      title: input.title ?? current.title,
      provider: input.provider ?? current.provider,
      provider_thread_id:
        input.provider_thread_id !== undefined
          ? input.provider_thread_id
          : current.provider_thread_id,
      autonomy_mode: input.autonomy_mode ?? current.autonomy_mode,
      thread_status: input.thread_status ?? current.thread_status,
      active_operator_run_id:
        input.active_operator_run_id !== undefined
          ? input.active_operator_run_id
          : current.active_operator_run_id,
      updated_at: input.now,
    };
    this.threads.set(threadId, updated);
    return clone(updated);
  }

  async createOperatorRun(input: CreateOperatorRunInput): Promise<PaperWorkspaceOperatorRunRecord> {
    const thread = this.threads.get(input.thread_id);
    if (!thread || thread.workspace_id !== input.workspace_id) {
      throw new AppError(404, 'NOT_FOUND', `Thread "${input.thread_id}" not found in workspace.`);
    }
    if (thread.thread_status === 'archived') {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        `Thread "${input.thread_id}" is archived and cannot accept new runs.`,
      );
    }
    if (input.run_status === 'running') {
      if (thread.thread_status === 'running') {
        throw new AppError(
          409,
          'CONCURRENT_TURN_ACTIVE',
          'This thread already has an active running turn.',
          { active_run_id: thread.active_operator_run_id },
        );
      }
      if (thread.active_operator_run_id) {
        const existingRun = this.runs.get(thread.active_operator_run_id);
        if (existingRun && existingRun.run_status === 'running') {
          throw new AppError(
            409,
            'CONCURRENT_TURN_ACTIVE',
            'This thread already has an active running turn.',
            { active_run_id: existingRun.id },
          );
        }
      }
    }
    const record: PaperWorkspaceOperatorRunRecord = {
      id: input.id,
      workspace_id: input.workspace_id,
      thread_id: input.thread_id,
      origin_channel: input.origin_channel,
      provider: input.provider,
      provider_thread_id: input.provider_thread_id ?? null,
      provider_turn_id: input.provider_turn_id ?? null,
      title_card_id: input.title_card_id ?? null,
      accepted_bridge_id: input.accepted_bridge_id ?? null,
      paper_project_id: input.paper_project_id ?? null,
      implementation_project_id: input.implementation_project_id ?? null,
      originating_workflow_run_id: input.originating_workflow_run_id ?? null,
      last_completed_node: input.last_completed_node ?? null,
      pending_proposal_id: input.pending_proposal_id ?? null,
      selected_artifact_refs: clone(input.selected_artifact_refs ?? []),
      run_status: input.run_status,
      partial_assistant_text: input.partial_assistant_text ?? '',
      orchestrator_trace: clone(input.orchestrator_trace ?? []),
      error_code: null,
      error_message: null,
      started_at: input.now,
      ended_at: null,
      updated_at: input.now,
    };
    this.runs.set(record.id, record);
    thread.active_operator_run_id = record.id;
    thread.thread_status = record.run_status === 'running' ? 'running' : thread.thread_status;
    thread.updated_at = input.now;
    return clone(record);
  }

  async findOperatorRunById(runId: string): Promise<PaperWorkspaceOperatorRunRecord | null> {
    const found = this.runs.get(runId);
    return found ? clone(found) : null;
  }

  async listOperatorRunsByThread(threadId: string): Promise<PaperWorkspaceOperatorRunRecord[]> {
    return Array.from(this.runs.values())
      .filter((r) => r.thread_id === threadId)
      .sort((a, b) => b.started_at.localeCompare(a.started_at))
      .map(clone);
  }

  async listRunningOperatorRuns(): Promise<PaperWorkspaceOperatorRunRecord[]> {
    return Array.from(this.runs.values())
      .filter((r) => r.run_status === 'running')
      .map(clone);
  }

  async updateOperatorRun(
    runId: string,
    input: UpdateOperatorRunInput,
  ): Promise<PaperWorkspaceOperatorRunRecord> {
    const current = this.runs.get(runId);
    if (!current) {
      throw new AppError(404, 'NOT_FOUND', `PaperWorkspaceOperatorRun "${runId}" not found.`);
    }
    const updated: PaperWorkspaceOperatorRunRecord = {
      ...current,
      provider_thread_id:
        input.provider_thread_id !== undefined
          ? input.provider_thread_id
          : current.provider_thread_id,
      provider_turn_id:
        input.provider_turn_id !== undefined ? input.provider_turn_id : current.provider_turn_id,
      originating_workflow_run_id:
        input.originating_workflow_run_id !== undefined
          ? input.originating_workflow_run_id
          : current.originating_workflow_run_id,
      last_completed_node:
        input.last_completed_node !== undefined
          ? input.last_completed_node
          : current.last_completed_node,
      pending_proposal_id:
        input.pending_proposal_id !== undefined
          ? input.pending_proposal_id
          : current.pending_proposal_id,
      selected_artifact_refs:
        input.selected_artifact_refs !== undefined
          ? clone(input.selected_artifact_refs)
          : current.selected_artifact_refs,
      run_status: input.run_status ?? current.run_status,
      partial_assistant_text:
        input.partial_assistant_text !== undefined
          ? input.partial_assistant_text
          : current.partial_assistant_text,
      orchestrator_trace:
        input.orchestrator_trace !== undefined
          ? clone(input.orchestrator_trace)
          : current.orchestrator_trace,
      error_code: input.error_code !== undefined ? input.error_code : current.error_code,
      error_message:
        input.error_message !== undefined ? input.error_message : current.error_message,
      ended_at: input.ended_at !== undefined ? input.ended_at : current.ended_at,
      updated_at: input.now,
    };
    this.runs.set(runId, updated);
    return clone(updated);
  }

  async createCommandLedger(
    input: CreateCommandLedgerInput,
  ): Promise<PaperWorkspaceCommandLedgerRecord> {
    if (input.required_thread_autonomy_modes && input.required_thread_autonomy_modes.length > 0) {
      const thread = this.threads.get(input.thread_id);
      if (!thread) {
        throw new AppError(404, 'NOT_FOUND', `PaperWorkspaceThread "${input.thread_id}" not found.`);
      }
      if (!input.required_thread_autonomy_modes.includes(thread.autonomy_mode)) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          `Automatic workflow step halted because thread autonomy mode changed to "${thread.autonomy_mode}".`,
          {
            reason_code: 'THREAD_AUTONOMY_MODE_RESTRICTED',
            current_autonomy_mode: thread.autonomy_mode,
          },
        );
      }
    }
    const claimStatus = input.claim_status ?? 'claimed';
    for (const existing of this.ledgers.values()) {
      if (
        existing.workspace_id === input.workspace_id
        && existing.idempotency_key === input.idempotency_key
      ) {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `Command ledger entry with idempotency_key "${input.idempotency_key}" already exists.`,
          { existing_command_id: existing.id },
        );
      }
      if (
        (claimStatus === 'claimed' || claimStatus === 'ambiguous')
        && existing.workspace_id === input.workspace_id
        && existing.action_scope === input.action_scope
        && existing.target_source_hash === input.target_source_hash
        && (existing.claim_status === 'claimed' || existing.claim_status === 'ambiguous')
      ) {
        throw new AppError(
          409,
          existing.claim_status === 'ambiguous'
            ? 'WORKSPACE_AMBIGUOUS_COMMAND_BLOCKED'
            : 'CONCURRENT_ADVANCE',
          `An active or ambiguous command ledger entry already holds (${input.action_scope}, ${input.target_source_hash}).`,
          { existing_command_id: existing.id, existing_claim_status: existing.claim_status },
        );
      }
    }

    const record: PaperWorkspaceCommandLedgerRecord = {
      id: input.id,
      operator_run_id: input.operator_run_id,
      workspace_id: input.workspace_id,
      thread_id: input.thread_id,
      action_scope: input.action_scope,
      target_source_hash: input.target_source_hash,
      idempotency_key: input.idempotency_key,
      canonical_request: clone(input.canonical_request),
      request_hash: input.request_hash,
      receipt_ref: null,
      claim_status: claimStatus,
      superseded_by_command_id: null,
      human_disposition: null,
      created_at: input.now,
      updated_at: input.now,
    };
    this.ledgers.set(record.id, record);
    return clone(record);
  }

  async findCommandLedgerById(
    commandId: string,
  ): Promise<PaperWorkspaceCommandLedgerRecord | null> {
    const found = this.ledgers.get(commandId);
    return found ? clone(found) : null;
  }

  async findCommandLedgerByIdempotencyKey(
    workspaceId: string,
    idempotencyKey: string,
  ): Promise<PaperWorkspaceCommandLedgerRecord | null> {
    for (const existing of this.ledgers.values()) {
      if (existing.workspace_id === workspaceId && existing.idempotency_key === idempotencyKey) {
        return clone(existing);
      }
    }
    return null;
  }

  async listCommandLedgersByWorkspace(
    workspaceId: string,
    options: { claimStatuses?: PaperWorkspaceCommandClaimStatus[] } = {},
  ): Promise<PaperWorkspaceCommandLedgerRecord[]> {
    const filterSet = options.claimStatuses ? new Set(options.claimStatuses) : null;
    return Array.from(this.ledgers.values())
      .filter((c) => c.workspace_id === workspaceId && (!filterSet || filterSet.has(c.claim_status)))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(clone);
  }

  async listClaimedOrphanedCommands(): Promise<PaperWorkspaceCommandLedgerRecord[]> {
    return Array.from(this.ledgers.values())
      .filter((c) => c.claim_status === 'claimed')
      .map(clone);
  }

  async updateCommandLedger(
    commandId: string,
    input: UpdateCommandLedgerInput,
  ): Promise<PaperWorkspaceCommandLedgerRecord> {
    const current = this.ledgers.get(commandId);
    if (!current) {
      throw new AppError(404, 'NOT_FOUND', `Command ledger entry "${commandId}" not found.`);
    }
    if (
      input.expected_current_status !== undefined
      && current.claim_status !== input.expected_current_status
    ) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        `Command ledger "${commandId}" expected status "${input.expected_current_status}", found "${current.claim_status}".`,
      );
    }
    const updated: PaperWorkspaceCommandLedgerRecord = {
      ...current,
      claim_status: input.claim_status,
      receipt_ref:
        input.receipt_ref !== undefined ? clone(input.receipt_ref) : current.receipt_ref,
      superseded_by_command_id:
        input.superseded_by_command_id !== undefined
          ? input.superseded_by_command_id
          : current.superseded_by_command_id,
      human_disposition:
        input.human_disposition !== undefined
          ? clone(input.human_disposition)
          : current.human_disposition,
      updated_at: input.now,
    };
    this.ledgers.set(commandId, updated);
    return clone(updated);
  }

  async createPendingProposal(
    input: CreatePendingProposalInput,
  ): Promise<PaperWorkspacePendingProposalRecord> {
    const record: PaperWorkspacePendingProposalRecord = {
      id: input.id,
      workspace_id: input.workspace_id,
      thread_id: input.thread_id,
      operator_run_id: input.operator_run_id,
      proposal_kind: input.proposal_kind,
      command_class: input.command_class,
      implementation_project_id: input.implementation_project_id ?? null,
      validation_cycle_id: input.validation_cycle_id ?? null,
      target_action_scope: input.target_action_scope,
      payload: clone(input.payload),
      preview_hash: input.preview_hash ?? null,
      source_hash: input.source_hash,
      template_hash: input.template_hash ?? null,
      reserved_confirmation_record_id: input.reserved_confirmation_record_id ?? null,
      acceptance_business_idempotency_key: input.acceptance_business_idempotency_key ?? null,
      status: 'pending',
      consumed_at: null,
      created_at: input.now,
      updated_at: input.now,
    };
    this.proposals.set(record.id, record);
    return clone(record);
  }

  async findPendingProposalById(
    proposalId: string,
  ): Promise<PaperWorkspacePendingProposalRecord | null> {
    const found = this.proposals.get(proposalId);
    return found ? clone(found) : null;
  }

  async listPendingProposalsByWorkspace(
    workspaceId: string,
    options: { statuses?: PaperWorkspaceProposalStatus[] } = {},
  ): Promise<PaperWorkspacePendingProposalRecord[]> {
    const filterSet = options.statuses ? new Set(options.statuses) : null;
    return Array.from(this.proposals.values())
      .filter((p) => p.workspace_id === workspaceId && (!filterSet || filterSet.has(p.status)))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map(clone);
  }

  async updatePendingProposal(
    proposalId: string,
    input: UpdatePendingProposalInput,
  ): Promise<PaperWorkspacePendingProposalRecord> {
    const current = this.proposals.get(proposalId);
    if (!current) {
      throw new AppError(404, 'NOT_FOUND', `Pending proposal "${proposalId}" not found.`);
    }
    if (
      input.expected_current_status !== undefined
      && current.status !== input.expected_current_status
    ) {
      throw new AppError(
        409,
        'PROPOSAL_NOT_PENDING',
        `Proposal "${proposalId}" expected status "${input.expected_current_status}", found "${current.status}".`,
      );
    }
    const updated: PaperWorkspacePendingProposalRecord = {
      ...current,
      status: input.status,
      consumed_at: input.consumed_at !== undefined ? input.consumed_at : current.consumed_at,
      reserved_confirmation_record_id:
        input.reserved_confirmation_record_id !== undefined
          ? input.reserved_confirmation_record_id
          : current.reserved_confirmation_record_id,
      acceptance_business_idempotency_key:
        input.acceptance_business_idempotency_key !== undefined
          ? input.acceptance_business_idempotency_key
          : current.acceptance_business_idempotency_key,
      payload: input.payload !== undefined ? clone(input.payload) : current.payload,
      updated_at: input.now,
    };
    this.proposals.set(proposalId, updated);
    return clone(updated);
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
    const current = this.proposals.get(input.proposal_id);
    if (!current || current.workspace_id !== input.workspace_id) {
      throw new AppError(404, 'NOT_FOUND', `Pending proposal "${input.proposal_id}" not found.`);
    }
    if (current.status !== 'pending') {
      throw new AppError(
        409,
        'PROPOSAL_NOT_PENDING',
        `Proposal "${input.proposal_id}" expected status "pending", found "${current.status}".`,
      );
    }
    // R12-P2-2: Block proposal consumption while any command on the workspace is ambiguous.
    const ambiguousCommands = Array.from(this.ledgers.values()).filter(
      (ledger) => ledger.workspace_id === input.workspace_id && ledger.claim_status === 'ambiguous',
    );
    if (ambiguousCommands.length > 0) {
      throw new AppError(
        409,
        'WORKSPACE_AMBIGUOUS_COMMAND_BLOCKED',
        'Workspace has unreconciled ambiguous commands; reconcile them before approving proposals.',
        { ambiguous_command_ids: ambiguousCommands.map((c) => c.id) },
      );
    }
    // Check workspace command mutex & idempotency BEFORE mutating proposal state
    const command = await this.createCommandLedger(input.command);
    const updatedProposal: PaperWorkspacePendingProposalRecord = {
      ...current,
      status: 'consumed',
      consumed_at: input.now,
      updated_at: input.now,
    };
    this.proposals.set(input.proposal_id, updatedProposal);
    return {
      proposal: clone(updatedProposal),
      command,
    };
  }

  async createMessage(input: CreateMessageInput): Promise<PaperWorkspaceMessageRecord> {
    if (!this.threads.has(input.thread_id)) {
      throw new AppError(404, 'NOT_FOUND', `Thread "${input.thread_id}" not found.`);
    }
    const record: PaperWorkspaceMessageRecord = {
      id: input.id,
      thread_id: input.thread_id,
      operator_run_id: input.operator_run_id ?? null,
      role: input.role,
      content_markdown: input.content_markdown,
      orchestrator_trace: input.orchestrator_trace ? clone(input.orchestrator_trace) : null,
      bound_action_ref: input.bound_action_ref ? clone(input.bound_action_ref) : null,
      material_refs: input.material_refs ? clone(input.material_refs) : null,
      created_at: input.now,
    };
    this.messages.set(record.id, record);
    return clone(record);
  }

  async listMessagesByThread(threadId: string): Promise<PaperWorkspaceMessageRecord[]> {
    return Array.from(this.messages.values())
      .filter((m) => m.thread_id === threadId)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map(clone);
  }

  async appendThreadEvent(
    input: AppendThreadEventInput,
  ): Promise<PaperWorkspaceThreadEventRecord> {
    const thread = this.threads.get(input.thread_id);
    if (!thread) {
      throw new AppError(404, 'NOT_FOUND', `Thread "${input.thread_id}" not found.`);
    }
    const nextSeq = thread.last_event_seq + 1;
    thread.last_event_seq = nextSeq;
    thread.updated_at = input.now;

    const eventRecord: PaperWorkspaceThreadEventRecord = {
      thread_id: input.thread_id,
      seq: nextSeq,
      operator_run_id: input.operator_run_id ?? null,
      event_type: input.event_type,
      payload: clone(input.payload),
      created_at: input.now,
    };
    const list = this.events.get(input.thread_id) ?? [];
    list.push(eventRecord);
    this.events.set(input.thread_id, list);

    if (input.materialize) {
      const mat = input.materialize;
      if (mat.run_id) {
        const run = this.runs.get(mat.run_id);
        if (run) {
          if (mat.partial_assistant_text !== undefined) {
            run.partial_assistant_text = mat.partial_assistant_text;
          }
          if (mat.orchestrator_trace !== undefined) {
            run.orchestrator_trace = clone(mat.orchestrator_trace);
          }
          if (mat.run_status !== undefined) {
            run.run_status = mat.run_status;
          }
          if (mat.error_code !== undefined) {
            run.error_code = mat.error_code;
          }
          if (mat.error_message !== undefined) {
            run.error_message = mat.error_message;
          }
          if (mat.ended_at !== undefined) {
            run.ended_at = mat.ended_at;
          }
          run.updated_at = input.now;
        }
      }
      if (mat.message) {
        await this.createMessage({
          ...mat.message,
          thread_id: input.thread_id,
          now: input.now,
        });
      }
      const ownerRunId = mat.run_id ?? input.operator_run_id ?? null;
      const ownsActiveSlot = !ownerRunId || thread.active_operator_run_id === ownerRunId;
      if (ownsActiveSlot) {
        // R24-P2-3: Never overwrite an archived thread status with a terminal run status.
        if (mat.thread_status !== undefined && thread.thread_status !== 'archived') {
          thread.thread_status = mat.thread_status;
        }
        if (mat.clear_active_run) {
          thread.active_operator_run_id = null;
        }
      }
      thread.materialized_snapshot_seq = nextSeq;
    }

    return clone(eventRecord);
  }

  async appendThreadEventIfRunRunning(
    input: AppendThreadEventInput,
  ): Promise<PaperWorkspaceThreadEventRecord | null> {
    if (!input.operator_run_id) {
      return null;
    }
    const thread = this.threads.get(input.thread_id);
    if (!thread || thread.active_operator_run_id !== input.operator_run_id) {
      return null;
    }
    const run = this.runs.get(input.operator_run_id);
    if (!run || run.thread_id !== input.thread_id || run.run_status !== 'running') {
      return null;
    }
    return this.appendThreadEvent(input);
  }

  async listThreadEventsAfter(
    threadId: string,
    afterSeq: number,
    limit = 500,
  ): Promise<PaperWorkspaceThreadEventRecord[]> {
    const list = this.events.get(threadId) ?? [];
    return list
      .filter((evt) => evt.seq > afterSeq)
      .slice(0, limit)
      .map(clone);
  }

  async pruneThreadEventsUpToMaterialized(threadId: string): Promise<number> {
    const thread = this.threads.get(threadId);
    if (!thread) {
      return 0;
    }
    const list = this.events.get(threadId) ?? [];
    const kept = list.filter((evt) => evt.seq > thread.materialized_snapshot_seq);
    const removed = list.length - kept.length;
    this.events.set(threadId, kept);
    return removed;
  }

  async getThreadSnapshotConsistent(
    workspaceId: string,
    threadId: string,
  ): Promise<PaperWorkspaceThreadSnapshot | null> {
    const workspace = this.workspaces.get(workspaceId);
    const thread = this.threads.get(threadId);
    if (!workspace || !thread || thread.workspace_id !== workspaceId) {
      return null;
    }
    const messages = await this.listMessagesByThread(threadId);
    const activeRun = thread.active_operator_run_id
      ? this.runs.get(thread.active_operator_run_id) ?? null
      : null;
    const pendingProposals = Array.from(this.proposals.values())
      .filter((p) => p.workspace_id === workspaceId && p.thread_id === threadId && p.status === 'pending')
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const ambiguousCommands = Array.from(this.ledgers.values())
      .filter((c) => c.workspace_id === workspaceId && c.claim_status === 'ambiguous')
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    return {
      workspace: clone(workspace),
      thread: clone(thread),
      messages,
      active_run: activeRun ? clone(activeRun) : null,
      pending_proposals: pendingProposals.map(clone),
      ambiguous_commands: ambiguousCommands.map(clone),
      snapshot_seq: thread.materialized_snapshot_seq,
    };
  }

  async createFileDiffSnapshot(
    input: CreateFileDiffSnapshotInput,
  ): Promise<PaperWorkspaceFileDiffSnapshotRecord> {
    const record: PaperWorkspaceFileDiffSnapshotRecord = {
      id: input.id,
      workspace_id: input.workspace_id,
      operator_run_id: input.operator_run_id ?? null,
      rel_path: input.rel_path,
      before_sha256: input.before_sha256 ?? null,
      after_sha256: input.after_sha256,
      unified_diff_text: input.unified_diff_text,
      captured_at: input.captured_at,
    };
    this.diffs.set(record.id, record);
    return clone(record);
  }

  async listFileDiffSnapshotsByWorkspace(
    workspaceId: string,
  ): Promise<PaperWorkspaceFileDiffSnapshotRecord[]> {
    return Array.from(this.diffs.values())
      .filter((d) => d.workspace_id === workspaceId)
      .sort((a, b) => b.captured_at.localeCompare(a.captured_at))
      .map(clone);
  }

  async findLatestFileDiffSnapshot(
    workspaceId: string,
    relPath: string,
  ): Promise<PaperWorkspaceFileDiffSnapshotRecord | null> {
    const matching = Array.from(this.diffs.values())
      .filter((d) => d.workspace_id === workspaceId && d.rel_path === relPath)
      .sort((a, b) => b.captured_at.localeCompare(a.captured_at));
    return matching[0] ? clone(matching[0]) : null;
  }
}
