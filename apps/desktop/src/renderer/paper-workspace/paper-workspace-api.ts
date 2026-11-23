import type {
  AdoptPaperWorkspaceRequest,
  ApproveProposalRequest,
  BranchPaperWorkspaceDirectionRequest,
  CreatePaperWorkspaceRequest,
  CreatePaperWorkspaceThreadRequest,
  CreatePaperWorkspaceTurnRequest,
  PaperWorkspaceAutonomyMode,
  PaperWorkspaceCommandLedgerRecord,
  PaperWorkspaceListItem,
  PaperWorkspaceMaterialDiffResponse,
  PaperWorkspaceMaterialEntry,
  PaperWorkspaceOperatorRunRecord,
  PaperWorkspacePendingProposalRecord,
  PaperWorkspaceProjection,
  PaperWorkspaceRecord,
  PaperWorkspaceThreadRecord,
  PaperWorkspaceThreadSnapshot,
  ReconcileWorkspaceCommandRequest,
  RejectProposalRequest,
  UpdatePaperWorkspaceRequest,
  UpdatePaperWorkspaceThreadRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type {
  LiteratureCollectionImportRequest,
  LiteratureCollectionImportResponse,
  LiteratureOverviewResponse,
} from '@paper-engineering-assistant/shared/research-lifecycle/literature-contracts';
import type {
  TitleCardEvidenceBasketDTO,
  TitleCardListResponse,
} from '@paper-engineering-assistant/shared/research-lifecycle/title-card-management-contracts';
import { requestGovernance } from '../literature/shared/api';

async function requestPrivileged<T>(path: string, body?: unknown): Promise<T> {
  const privBridge = window.desktopApi?.requestWorkspacePrivileged;
  if (privBridge) {
    const res = await privBridge({ method: 'POST', path, body: body ?? {} });
    if (!res.ok) {
      const msg =
        res.payload && typeof res.payload === 'object' && 'error' in res.payload
          ? String((res.payload as { error?: { message?: string } }).error?.message ?? `HTTP ${res.status}`)
          : `Request failed with HTTP ${res.status}`;
      throw new Error(msg);
    }
    return res.payload as T;
  }
  return requestGovernance<T>({ method: 'POST', path, body: body ?? {} });
}

export const paperWorkspaceApi = {
  listWorkspaces(includeArchived = false): Promise<{ items: PaperWorkspaceListItem[] }> {
    const qs = includeArchived ? '?include_archived=true' : '';
    return requestGovernance({ method: 'GET', path: `/paper-workspaces${qs}` });
  },

  createWorkspace(input: CreatePaperWorkspaceRequest): Promise<{
    workspace: PaperWorkspaceRecord;
    thread: PaperWorkspaceThreadRecord;
    projection: PaperWorkspaceProjection;
  }> {
    return requestGovernance({ method: 'POST', path: '/paper-workspaces', body: input });
  },

  adoptWorkspace(input: AdoptPaperWorkspaceRequest): Promise<{
    workspace: PaperWorkspaceRecord;
    threads: PaperWorkspaceThreadRecord[];
    adopted_existing: boolean;
    waiting_run_disambiguation_required: boolean;
    candidate_waiting_workflow_run_ids: string[];
    projection: PaperWorkspaceProjection;
  }> {
    return requestGovernance({ method: 'POST', path: '/paper-workspaces/adopt', body: input });
  },

  getWorkspace(workspaceId: string): Promise<{
    workspace: PaperWorkspaceRecord;
    threads: PaperWorkspaceThreadRecord[];
    projection: PaperWorkspaceProjection;
  }> {
    return requestGovernance({ method: 'GET', path: `/paper-workspaces/${encodeURIComponent(workspaceId)}` });
  },

  updateWorkspace(
    workspaceId: string,
    input: UpdatePaperWorkspaceRequest,
  ): Promise<{ workspace: PaperWorkspaceRecord }> {
    return requestGovernance({
      method: 'PATCH',
      path: `/paper-workspaces/${encodeURIComponent(workspaceId)}`,
      body: input,
    });
  },

  deleteWorkspace(workspaceId: string): Promise<{ deleted_workspace_id: string }> {
    return requestGovernance({
      method: 'DELETE',
      path: `/paper-workspaces/${encodeURIComponent(workspaceId)}?confirm_delete=true`,
      body: { confirm_delete: true },
    });
  },

  branchNewDirection(
    workspaceId: string,
    input: BranchPaperWorkspaceDirectionRequest,
  ): Promise<{
    source_workspace_id: string;
    workspace: PaperWorkspaceRecord;
    thread: PaperWorkspaceThreadRecord;
    projection: PaperWorkspaceProjection;
  }> {
    return requestGovernance({
      method: 'POST',
      path: `/paper-workspaces/${encodeURIComponent(workspaceId)}/branch-new-direction`,
      body: input,
    });
  },

  getProjection(workspaceId: string): Promise<PaperWorkspaceProjection> {
    return requestGovernance({
      method: 'GET',
      path: `/paper-workspaces/${encodeURIComponent(workspaceId)}/projection`,
    });
  },

  listMaterials(workspaceId: string): Promise<{
    workspace_id: string;
    workspace_dir: string;
    entries: PaperWorkspaceMaterialEntry[];
  }> {
    return requestGovernance({
      method: 'GET',
      path: `/paper-workspaces/${encodeURIComponent(workspaceId)}/materials`,
    });
  },

  getMaterialDiff(workspaceId: string, relPath: string): Promise<PaperWorkspaceMaterialDiffResponse> {
    return requestGovernance({
      method: 'GET',
      path: `/paper-workspaces/${encodeURIComponent(workspaceId)}/materials/diff?path=${encodeURIComponent(relPath)}`,
    });
  },

  createThread(
    workspaceId: string,
    input: CreatePaperWorkspaceThreadRequest = {},
  ): Promise<{ thread: PaperWorkspaceThreadRecord }> {
    return requestGovernance({
      method: 'POST',
      path: `/paper-workspaces/${encodeURIComponent(workspaceId)}/threads`,
      body: input,
    });
  },

  updateThread(
    workspaceId: string,
    threadId: string,
    input: UpdatePaperWorkspaceThreadRequest,
  ): Promise<{ thread: PaperWorkspaceThreadRecord }> {
    return requestGovernance({
      method: 'PATCH',
      path: `/paper-workspaces/${encodeURIComponent(workspaceId)}/threads/${encodeURIComponent(threadId)}`,
      body: input,
    });
  },

  getThreadSnapshot(workspaceId: string, threadId: string): Promise<PaperWorkspaceThreadSnapshot> {
    return requestGovernance({
      method: 'GET',
      path: `/paper-workspaces/${encodeURIComponent(workspaceId)}/threads/${encodeURIComponent(threadId)}/snapshot`,
    });
  },

  startTurn(
    workspaceId: string,
    threadId: string,
    input: CreatePaperWorkspaceTurnRequest,
  ): Promise<{
    run: PaperWorkspaceOperatorRunRecord;
    user_message_id: string;
    assistant_message_id: string | null;
    pending_proposal_id: string | null;
    clamped_autonomy_mode: PaperWorkspaceAutonomyMode;
  }> {
    return requestGovernance({
      method: 'POST',
      path: `/paper-workspaces/${encodeURIComponent(workspaceId)}/threads/${encodeURIComponent(threadId)}/turns`,
      body: input,
    });
  },

  interruptThread(workspaceId: string, threadId: string): Promise<{ interrupted_run_id: string | null }> {
    return requestGovernance({
      method: 'POST',
      path: `/paper-workspaces/${encodeURIComponent(workspaceId)}/threads/${encodeURIComponent(threadId)}/interrupt`,
      body: {},
    });
  },

  approveProposal(
    workspaceId: string,
    proposalId: string,
    input: ApproveProposalRequest = {},
  ): Promise<{
    proposal: PaperWorkspacePendingProposalRecord;
    command: PaperWorkspaceCommandLedgerRecord;
  }> {
    return requestPrivileged(
      `/paper-workspaces/${encodeURIComponent(workspaceId)}/proposals/${encodeURIComponent(proposalId)}/approve`,
      input,
    );
  },

  rejectProposal(
    workspaceId: string,
    proposalId: string,
    input: RejectProposalRequest,
  ): Promise<{ proposal: PaperWorkspacePendingProposalRecord }> {
    return requestPrivileged(
      `/paper-workspaces/${encodeURIComponent(workspaceId)}/proposals/${encodeURIComponent(proposalId)}/reject`,
      input,
    );
  },

  reconcileCommand(
    workspaceId: string,
    commandId: string,
    input: ReconcileWorkspaceCommandRequest,
  ): Promise<{ command: PaperWorkspaceCommandLedgerRecord }> {
    return requestPrivileged(
      `/paper-workspaces/${encodeURIComponent(workspaceId)}/commands/${encodeURIComponent(commandId)}/reconcile`,
      input,
    );
  },

  rematerializeN7Checkpoint(workspaceId: string): Promise<Record<string, unknown>> {
    return requestPrivileged(
      `/paper-workspaces/${encodeURIComponent(workspaceId)}/topic-selection/n7/rematerialize-checkpoint`,
      {},
    );
  },

  // Native domain reads/actions reused cleanly by inline cards and literature view
  listTitleCards(): Promise<TitleCardListResponse> {
    return requestGovernance({ method: 'GET', path: '/title-cards' });
  },

  getCheckpointPacket(checkpointId: string): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'GET',
      path: `/topic-selection/checkpoints/${encodeURIComponent(checkpointId)}`,
    });
  },

  submitCheckpointDecision(
    checkpointId: string,
    body: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: `/topic-selection/checkpoints/${encodeURIComponent(checkpointId)}/decisions`,
      body,
    });
  },

  listResearchSliceOptions(optionSetId: string): Promise<{ items?: Array<Record<string, unknown>> }> {
    return requestGovernance({
      method: 'GET',
      path: `/topic-selection/v1b/research-slice-option-sets/${encodeURIComponent(optionSetId)}/options`,
    });
  },

  submitN2Constraints(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: '/topic-selection/v1b/research-constraint-profiles/human',
      body,
    });
  },

  submitN5SliceSelection(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: '/topic-selection/v1b/research-slice-selections/human',
      body,
    });
  },

  getLiteratureOverview(params: {
    topicId?: string | null;
    paperId?: string | null;
  }): Promise<LiteratureOverviewResponse> {
    const query = new URLSearchParams();
    if (params.topicId) query.set('topic_id', params.topicId);
    if (params.paperId) query.set('paper_id', params.paperId);
    const qs = query.toString();
    return requestGovernance({
      method: 'GET',
      path: `/literature/overview${qs ? `?${qs}` : ''}`,
    });
  },

  getEvidenceBasket(titleCardId: string): Promise<TitleCardEvidenceBasketDTO> {
    return requestGovernance({
      method: 'GET',
      path: `/title-cards/${encodeURIComponent(titleCardId)}/evidence-basket`,
    });
  },

  updateEvidenceBasket(
    titleCardId: string,
    input: { add_literature_ids?: string[]; remove_literature_ids?: string[] },
  ): Promise<TitleCardEvidenceBasketDTO> {
    return requestGovernance({
      method: 'PATCH',
      path: `/title-cards/${encodeURIComponent(titleCardId)}/evidence-basket`,
      body: input,
    });
  },

  importLiteratureCollection(
    input: LiteratureCollectionImportRequest,
  ): Promise<LiteratureCollectionImportResponse> {
    return requestGovernance({
      method: 'POST',
      path: '/literature/collections/import',
      body: input,
    });
  },

  upsertTopicLiteratureScope(
    topicId: string,
    literatureId: string,
    scopeStatus: 'in_scope' | 'excluded' = 'in_scope',
  ): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: `/topics/${encodeURIComponent(topicId)}/literature-scopes`,
      body: {
        items: [{ literature_id: literatureId, scope_status: scopeStatus }],
      },
    });
  },

  registerLocalPdfAsset(
    literatureId: string,
    localPath: string,
    rightsClass = 'UNKNOWN',
  ): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: `/literature/${encodeURIComponent(literatureId)}/content-assets`,
      body: {
        asset_kind: 'raw_fulltext',
        source_kind: 'local_upload',
        local_path: localPath,
        mime_type: 'application/pdf',
        rights_class: rightsClass,
      },
    });
  },

  triggerBoundedContentProcessing(
    literatureId: string,
    requestedStages: Array<'ABSTRACT_READY' | 'FULLTEXT_PREPROCESSED'>,
  ): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: `/literature/${encodeURIComponent(literatureId)}/content-processing/runs`,
      body: {
        requested_stages: requestedStages,
      },
    });
  },
};
