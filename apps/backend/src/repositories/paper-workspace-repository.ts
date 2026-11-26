import type {
  PaperWorkspaceAutonomyMode,
  PaperWorkspaceCommandClaimStatus,
  PaperWorkspaceCommandLedgerRecord,
  PaperWorkspaceCommandClass,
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

export interface CreateWorkspaceRecordInput {
  id: string;
  display_title: string;
  workspace_dir: string;
  shelf_status: PaperWorkspaceShelfStatus;
  lineage_kind: PaperWorkspaceLineageKind;
  title_card_id?: string | null;
  literature_topic_id?: string | null;
  accepted_bridge_id?: string | null;
  paper_project_id?: string | null;
  implementation_project_id?: string | null;
  adopted_waiting_workflow_run_id?: string | null;
  default_provider: PaperWorkspaceProvider;
  default_autonomy_mode: PaperWorkspaceAutonomyMode;
  last_active_thread_id?: string | null;
  archived_at?: string | null;
  now: string;
}

export interface UpdateWorkspaceRecordInput {
  display_title?: string;
  shelf_status?: PaperWorkspaceShelfStatus;
  lineage_kind?: PaperWorkspaceLineageKind;
  title_card_id?: string | null;
  literature_topic_id?: string | null;
  accepted_bridge_id?: string | null;
  paper_project_id?: string | null;
  implementation_project_id?: string | null;
  adopted_waiting_workflow_run_id?: string | null;
  default_provider?: PaperWorkspaceProvider;
  default_autonomy_mode?: PaperWorkspaceAutonomyMode;
  last_active_thread_id?: string | null;
  archived_at?: string | null;
  sync_title_card?: {
    title_card_id: string;
    working_title?: string;
    status?: 'active' | 'parked';
  };
  now: string;
}

export interface CreateThreadRecordInput {
  id: string;
  workspace_id: string;
  title: string;
  provider: PaperWorkspaceProvider;
  provider_thread_id?: string | null;
  autonomy_mode: PaperWorkspaceAutonomyMode;
  thread_status?: PaperWorkspaceThreadStatus;
  now: string;
}

export interface UpdateThreadRecordInput {
  title?: string;
  provider?: PaperWorkspaceProvider;
  provider_thread_id?: string | null;
  autonomy_mode?: PaperWorkspaceAutonomyMode;
  thread_status?: PaperWorkspaceThreadStatus;
  active_operator_run_id?: string | null;
  now: string;
}

export interface CreateOperatorRunInput {
  id: string;
  workspace_id: string;
  thread_id: string;
  origin_channel: PaperWorkspaceOriginChannel;
  provider: PaperWorkspaceProvider;
  provider_thread_id?: string | null;
  provider_turn_id?: string | null;
  title_card_id?: string | null;
  accepted_bridge_id?: string | null;
  paper_project_id?: string | null;
  implementation_project_id?: string | null;
  originating_workflow_run_id?: string | null;
  last_completed_node?: string | null;
  pending_proposal_id?: string | null;
  selected_artifact_refs?: unknown[];
  run_status: PaperWorkspaceRunStatus;
  partial_assistant_text?: string;
  orchestrator_trace?: PaperWorkspaceOrchestratorTraceStep[];
  now: string;
}

export interface UpdateOperatorRunInput {
  provider_thread_id?: string | null;
  provider_turn_id?: string | null;
  originating_workflow_run_id?: string | null;
  last_completed_node?: string | null;
  pending_proposal_id?: string | null;
  selected_artifact_refs?: unknown[];
  run_status?: PaperWorkspaceRunStatus;
  partial_assistant_text?: string;
  orchestrator_trace?: PaperWorkspaceOrchestratorTraceStep[];
  error_code?: string | null;
  error_message?: string | null;
  ended_at?: string | null;
  now: string;
}

export interface CreateCommandLedgerInput {
  id: string;
  operator_run_id: string;
  workspace_id: string;
  thread_id: string;
  action_scope: string;
  target_source_hash: string;
  idempotency_key: string;
  canonical_request: Record<string, unknown>;
  request_hash: string;
  claim_status?: PaperWorkspaceCommandClaimStatus;
  required_thread_autonomy_modes?: readonly PaperWorkspaceAutonomyMode[];
  now: string;
}

export interface UpdateCommandLedgerInput {
  expected_current_status?: PaperWorkspaceCommandClaimStatus;
  claim_status: PaperWorkspaceCommandClaimStatus;
  receipt_ref?: Record<string, unknown> | null;
  superseded_by_command_id?: string | null;
  human_disposition?: Record<string, unknown> | null;
  now: string;
}

export interface CreatePendingProposalInput {
  id: string;
  workspace_id: string;
  thread_id: string;
  operator_run_id: string;
  proposal_kind: PaperWorkspaceProposalKind;
  command_class: PaperWorkspaceCommandClass;
  implementation_project_id?: string | null;
  validation_cycle_id?: string | null;
  target_action_scope: string;
  payload: Record<string, unknown>;
  preview_hash?: string | null;
  source_hash: string;
  template_hash?: string | null;
  reserved_confirmation_record_id?: string | null;
  acceptance_business_idempotency_key?: string | null;
  now: string;
}

export interface UpdatePendingProposalInput {
  expected_current_status?: PaperWorkspaceProposalStatus;
  status: PaperWorkspaceProposalStatus;
  consumed_at?: string | null;
  reserved_confirmation_record_id?: string | null;
  acceptance_business_idempotency_key?: string | null;
  payload?: Record<string, unknown>;
  now: string;
}

export interface CreateMessageInput {
  id: string;
  thread_id: string;
  operator_run_id?: string | null;
  role: PaperWorkspaceMessageRole;
  content_markdown: string;
  orchestrator_trace?: PaperWorkspaceOrchestratorTraceStep[] | null;
  bound_action_ref?: Record<string, unknown> | null;
  material_refs?: Array<Record<string, unknown>> | null;
  now: string;
}

export interface AppendThreadEventInput {
  thread_id: string;
  operator_run_id?: string | null;
  event_type: string;
  payload: Record<string, unknown>;
  materialize?: {
    run_id?: string;
    partial_assistant_text?: string;
    orchestrator_trace?: PaperWorkspaceOrchestratorTraceStep[];
    run_status?: PaperWorkspaceRunStatus;
    error_code?: string | null;
    error_message?: string | null;
    ended_at?: string | null;
    thread_status?: PaperWorkspaceThreadStatus;
    clear_active_run?: boolean;
    message?: Omit<CreateMessageInput, 'thread_id' | 'now'>;
  };
  now: string;
}

export interface CreateFileDiffSnapshotInput {
  id: string;
  workspace_id: string;
  operator_run_id?: string | null;
  rel_path: string;
  before_sha256?: string | null;
  after_sha256: string;
  unified_diff_text: string;
  captured_at: string;
}

export interface AtomicWorkspaceCreationSideEffects {
  create_title_card?: {
    id: string;
    working_title: string;
    brief: string;
    status: 'draft' | 'active';
    /** In-memory repository callback; Prisma commits the row in the same SQL transaction. */
    fallbackCreate?: () => Promise<{ title_card_id: string }>;
  };
  create_topic_profile?: {
    id: string;
    name: string;
    /** In-memory repository callback; Prisma commits the row in the same SQL transaction. */
    fallbackCreate?: () => Promise<{ topic_id: string }>;
  };
}

export interface PaperWorkspaceRepository {
  readonly supportsAtomicTitleCardSync?: boolean;
  createWorkspace(input: CreateWorkspaceRecordInput): Promise<PaperWorkspaceRecord>;
  createWorkspaceWithInitialThread(
    workspaceInput: CreateWorkspaceRecordInput,
    threadInput: CreateThreadRecordInput,
    sideEffects?: AtomicWorkspaceCreationSideEffects,
  ): Promise<{ workspace: PaperWorkspaceRecord; thread: PaperWorkspaceThreadRecord }>;
  findOverlappingWorkspace(workspaceDir: string): Promise<PaperWorkspaceRecord | null>;
  findWorkspaceById(workspaceId: string): Promise<PaperWorkspaceRecord | null>;
  findWorkspaceByDir(workspaceDir: string): Promise<PaperWorkspaceRecord | null>;
  findTopicCardWorkspace(titleCardId: string): Promise<PaperWorkspaceRecord | null>;
  findWorkspaceByAcceptedBridgeId(acceptedBridgeId: string): Promise<PaperWorkspaceRecord | null>;
  findWorkspaceByPaperProjectId(paperProjectId: string): Promise<PaperWorkspaceRecord | null>;
  listWorkspaces(options?: { includeArchived?: boolean }): Promise<PaperWorkspaceRecord[]>;
  updateWorkspace(
    workspaceId: string,
    input: UpdateWorkspaceRecordInput,
  ): Promise<PaperWorkspaceRecord>;
  deleteWorkspace(workspaceId: string): Promise<void>;

  createThread(input: CreateThreadRecordInput): Promise<PaperWorkspaceThreadRecord>;
  findThreadById(threadId: string): Promise<PaperWorkspaceThreadRecord | null>;
  listThreadsByWorkspace(
    workspaceId: string,
    options?: { includeArchived?: boolean },
  ): Promise<PaperWorkspaceThreadRecord[]>;
  updateThread(
    threadId: string,
    input: UpdateThreadRecordInput,
  ): Promise<PaperWorkspaceThreadRecord>;

  createOperatorRun(input: CreateOperatorRunInput): Promise<PaperWorkspaceOperatorRunRecord>;
  findOperatorRunById(runId: string): Promise<PaperWorkspaceOperatorRunRecord | null>;
  listOperatorRunsByThread(threadId: string): Promise<PaperWorkspaceOperatorRunRecord[]>;
  listRunningOperatorRuns(): Promise<PaperWorkspaceOperatorRunRecord[]>;
  updateOperatorRun(
    runId: string,
    input: UpdateOperatorRunInput,
  ): Promise<PaperWorkspaceOperatorRunRecord>;

  createCommandLedger(input: CreateCommandLedgerInput): Promise<PaperWorkspaceCommandLedgerRecord>;
  findCommandLedgerById(commandId: string): Promise<PaperWorkspaceCommandLedgerRecord | null>;
  findCommandLedgerByIdempotencyKey(
    workspaceId: string,
    idempotencyKey: string,
  ): Promise<PaperWorkspaceCommandLedgerRecord | null>;
  listCommandLedgersByWorkspace(
    workspaceId: string,
    options?: { claimStatuses?: PaperWorkspaceCommandClaimStatus[] },
  ): Promise<PaperWorkspaceCommandLedgerRecord[]>;
  listClaimedOrphanedCommands(): Promise<PaperWorkspaceCommandLedgerRecord[]>;
  updateCommandLedger(
    commandId: string,
    input: UpdateCommandLedgerInput,
  ): Promise<PaperWorkspaceCommandLedgerRecord>;

  createPendingProposal(
    input: CreatePendingProposalInput,
  ): Promise<PaperWorkspacePendingProposalRecord>;
  findPendingProposalById(proposalId: string): Promise<PaperWorkspacePendingProposalRecord | null>;
  listPendingProposalsByWorkspace(
    workspaceId: string,
    options?: { statuses?: PaperWorkspaceProposalStatus[] },
  ): Promise<PaperWorkspacePendingProposalRecord[]>;
  updatePendingProposal(
    proposalId: string,
    input: UpdatePendingProposalInput,
  ): Promise<PaperWorkspacePendingProposalRecord>;
  claimProposalAndCreateCommandLedger(input: {
    proposal_id: string;
    workspace_id: string;
    command: CreateCommandLedgerInput;
    now: string;
  }): Promise<{
    proposal: PaperWorkspacePendingProposalRecord;
    command: PaperWorkspaceCommandLedgerRecord;
  }>;

  createMessage(input: CreateMessageInput): Promise<PaperWorkspaceMessageRecord>;
  listMessagesByThread(threadId: string): Promise<PaperWorkspaceMessageRecord[]>;

  appendThreadEvent(input: AppendThreadEventInput): Promise<PaperWorkspaceThreadEventRecord>;
  appendThreadEventIfRunRunning(
    input: AppendThreadEventInput,
  ): Promise<PaperWorkspaceThreadEventRecord | null>;
  listThreadEventsAfter(
    threadId: string,
    afterSeq: number,
    limit?: number,
  ): Promise<PaperWorkspaceThreadEventRecord[]>;
  pruneThreadEventsUpToMaterialized(threadId: string): Promise<number>;

  getThreadSnapshotConsistent(
    workspaceId: string,
    threadId: string,
  ): Promise<PaperWorkspaceThreadSnapshot | null>;

  createFileDiffSnapshot(
    input: CreateFileDiffSnapshotInput,
  ): Promise<PaperWorkspaceFileDiffSnapshotRecord>;
  listFileDiffSnapshotsByWorkspace(
    workspaceId: string,
  ): Promise<PaperWorkspaceFileDiffSnapshotRecord[]>;
  findLatestFileDiffSnapshot(
    workspaceId: string,
    relPath: string,
  ): Promise<PaperWorkspaceFileDiffSnapshotRecord | null>;
}
