import type {
  AdoptPaperWorkspaceRequest,
  ApproveProposalRequest,
  BranchPaperWorkspaceDirectionRequest,
  CreatePaperWorkspaceRequest,
  CreatePaperWorkspaceThreadRequest,
  CreatePaperWorkspaceTurnRequest,
  InterruptPaperWorkspaceThreadRequest,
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
  ReconcileNativeCodexClaimRequest,
  ReconcileWorkspaceCommandRequest,
  RejectProposalRequest,
  UpdatePaperWorkspaceRequest,
  UpdatePaperWorkspaceThreadRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type {
  CreateLiteratureContentProcessingRunResponse,
  GetLiteratureContentProcessingResponse,
  LiteratureCatalogResponse,
  LiteratureCollectionImportRequest,
  LiteratureCollectionImportResponse,
  LiteratureKeyContentCurationBundleResponse,
  LiteratureOverviewResponse,
  RegisterLiteratureContentAssetRequest,
  ResolveLiteratureIdentifierResponse,
  RightsClass,
  UpsertTopicLiteratureScopeRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/literature-contracts';
import type {
  TopicSelectionActorRef,
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type {
  HumanConfirmationInput,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-need-validation-contracts';
import type {
  TopicSelectionResearchArenaAdvisoryReviewInput,
  TopicSelectionResearchArenaAdvisoryReviewResult,
  TopicSelectionResearchCheckpointDecisionInput,
  TopicSelectionResearchCheckpointPacket,
  TopicSelectionResearchObjectionInput,
  TopicSelectionResearchObjectionResolutionInput,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-research-checkpoint-contracts';
import type {
  TopicSelectionSliceLoopbackTarget,
  TopicSelectionSliceSelectionDecision,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-research-slice-contracts';
import type {
  TopicSelectionHumanPromotionDecisionKind,
  TopicSelectionPromotionCondition,
  TopicSelectionPromotionLoopbackTarget,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-human-promotion-decision-contracts';
import type {
  TopicSelectionPromotionGateCheckRecord,
  TopicSelectionPromotionGateRequiredAction,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-promotion-gate-contracts';
import type {
  TitleCardEvidenceBasketDTO,
  TitleCardListResponse,
} from '@paper-engineering-assistant/shared/research-lifecycle/title-card-management-contracts';
import { GovernanceApiError, requestGovernance } from '../literature/shared/api';

export { GovernanceApiError };

export function isDesktopClientAvailable(): boolean {
  return typeof window !== 'undefined' && Boolean(window.desktopApi);
}

async function requestPrivileged<T>(path: string, body?: unknown): Promise<T> {
  const privBridge = window.desktopApi?.requestWorkspacePrivileged;
  if (privBridge) {
    const res = await privBridge({ method: 'POST', path, body: body ?? {} });
    if (!res.ok) {
      const errObj =
        res.payload && typeof res.payload === 'object' && 'error' in res.payload
          ? (res.payload as { error?: { code?: string; message?: string; details?: Record<string, unknown> } }).error
          : undefined;
      const msg = errObj?.message ? String(errObj.message) : `Request failed with HTTP ${res.status}`;
      const details =
        errObj?.details && typeof errObj.details === 'object' && !Array.isArray(errObj.details)
          ? errObj.details
          : undefined;
      throw new GovernanceApiError(
        msg,
        res.status,
        typeof errObj?.code === 'string' ? errObj.code : undefined,
        details,
      );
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

  interruptThread(
    workspaceId: string,
    threadId: string,
    body: InterruptPaperWorkspaceThreadRequest = {},
  ): Promise<{ interrupted_run_id: string | null; stop_confirmed?: boolean }> {
    return requestGovernance({
      method: 'POST',
      path: `/paper-workspaces/${encodeURIComponent(workspaceId)}/threads/${encodeURIComponent(threadId)}/interrupt`,
      body,
    });
  },

  approveProposal(
    workspaceId: string,
    proposalId: string,
    input: ApproveProposalRequest = {},
  ): Promise<{
    proposal: PaperWorkspacePendingProposalRecord;
    command: PaperWorkspaceCommandLedgerRecord;
    chained_steps?: unknown[];
    next_pending_proposal_id?: string | null;
    continuation_error?: { code: string; message: string };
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

  rematerializeN7Checkpoint(
    workspaceId: string,
    input: {
      expected_checkpoint_id: string;
      expected_target_snapshot_hash?: string | null;
      expected_workflow_run_id?: string | null;
    },
  ): Promise<Record<string, unknown>> {
    return requestPrivileged(
      `/paper-workspaces/${encodeURIComponent(workspaceId)}/topic-selection/n7/rematerialize-checkpoint`,
      input,
    );
  },

  submitV1bN9QuestionRefinement(
    workflowRunId: string,
    refinementPayload: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: `/topic-selection/v1b/workflow-runs/${encodeURIComponent(workflowRunId)}/advance`,
      body: {
        retry_node_id: 'topic-selection.v1b.materialize-topic-question-contract.v1',
        max_steps: 1,
        node_inputs: {
          'topic-selection.v1b.materialize-topic-question-contract.v1': {
            refinement_payload: refinementPayload,
          },
        },
      },
    });
  },

  // Native domain reads/actions reused cleanly by inline cards and literature view
  listTitleCards(): Promise<TitleCardListResponse> {
    return requestGovernance({ method: 'GET', path: '/title-cards' });
  },

  getCheckpointPacket(checkpointId: string): Promise<TopicSelectionResearchCheckpointPacket> {
    return requestGovernance({
      method: 'GET',
      path: `/topic-selection/checkpoints/${encodeURIComponent(checkpointId)}/packet`,
    });
  },

  submitCheckpointDecision(
    checkpointId: string,
    body: TopicSelectionResearchCheckpointDecisionInput,
  ): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: `/topic-selection/checkpoints/${encodeURIComponent(checkpointId)}/decisions`,
      body,
    });
  },

  recordCheckpointObjection(
    checkpointId: string,
    body: TopicSelectionResearchObjectionInput,
  ): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: `/topic-selection/checkpoints/${encodeURIComponent(checkpointId)}/objections`,
      body,
    });
  },

  resolveCheckpointObjection(
    objectionId: string,
    body: TopicSelectionResearchObjectionResolutionInput,
  ): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: `/topic-selection/objections/${encodeURIComponent(objectionId)}/resolutions`,
      body,
    });
  },

  recordArenaAdvisoryReview(
    checkpointId: string,
    body: TopicSelectionResearchArenaAdvisoryReviewInput,
  ): Promise<TopicSelectionResearchArenaAdvisoryReviewResult> {
    return requestGovernance({
      method: 'POST',
      path: `/topic-selection/checkpoints/${encodeURIComponent(checkpointId)}/arena-advisory-reviews`,
      body,
    });
  },

  confirmValidatedNeed(
    adjudicationResultId: string,
    body: {
      confirmation_input: HumanConfirmationInput;
      artifact_refs?: TopicSelectionFunctionalRef[];
    },
  ): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: `/topic-selection/v1a/adjudications/${encodeURIComponent(adjudicationResultId)}/human-confirmations`,
      body,
    });
  },

  listResearchSliceOptions(optionSetId: string): Promise<{ items?: Array<Record<string, unknown>> }> {
    return requestGovernance({
      method: 'GET',
      path: `/topic-selection/v1b/research-slice-option-sets/${encodeURIComponent(optionSetId)}/options`,
    });
  },

  submitN2Constraints(
    intakeSnapshotId: string,
    body: {
      actor: TopicSelectionActorRef;
      workflow_run_id?: string | null;
      profile: {
        target_community: string;
        claim_ceiling: string;
        target_venue_class?: string | null;
        method_constraints?: string[];
        resource_constraints?: string[];
        human_constraint_notes?: string | null;
      };
    },
    attemptNonce?: string,
  ): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: `/topic-selection/v1b/intake-snapshots/${encodeURIComponent(intakeSnapshotId)}/constraint-profile/human`,
      body,
      ...(attemptNonce ? { headers: { 'X-Coordinator-Attempt-Nonce': attemptNonce } } : {}),
    });
  },

  submitN5SliceSelection(
    optionSetId: string,
    body: {
      decision: TopicSelectionSliceSelectionDecision;
      selected_option_id: string | null;
      selection_rationale: string;
      actor: TopicSelectionActorRef;
      workflow_run_id?: string | null;
      loopback_target?: TopicSelectionSliceLoopbackTarget | null;
      loopback_reason_code?: string | null;
    },
    attemptNonce?: string,
  ): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: `/topic-selection/v1b/research-slice-option-sets/${encodeURIComponent(optionSetId)}/human-selection`,
      body,
      ...(attemptNonce ? { headers: { 'X-Coordinator-Attempt-Nonce': attemptNonce } } : {}),
    });
  },

  getPromotionGateCheck(gateCheckId: string): Promise<TopicSelectionPromotionGateCheckRecord> {
    return requestGovernance({
      method: 'GET',
      path: `/topic-selection/v1c/promotion-gate-checks/${encodeURIComponent(gateCheckId)}`,
    });
  },

  submitPromotionDecision(body: {
    promotion_gate_check_id: string;
    decision: TopicSelectionHumanPromotionDecisionKind;
    human_actor: TopicSelectionActorRef;
    rationale: string;
    confirmed_snapshot_hash: string;
    conditions?: TopicSelectionPromotionCondition[];
    required_actions?: TopicSelectionPromotionGateRequiredAction[];
    loopback_target?: TopicSelectionPromotionLoopbackTarget | null;
  }): Promise<{
    promotion_decision?: {
      promotion_decision_id: string;
      decision?: string;
      bridge_eligible?: boolean;
    };
    [key: string]: unknown;
  }> {
    return requestGovernance({
      method: 'POST',
      path: '/topic-selection/v1c/promotion-decisions',
      body,
    });
  },

  createPaperProjectBridge(body: {
    promotion_decision_id: string;
  }): Promise<{
    paper_project_bridge?: {
      paper_project_bridge_id: string;
      bridge_payload_hash?: string;
      title_card_id?: string;
    };
    [key: string]: unknown;
  }> {
    return requestGovernance({
      method: 'POST',
      path: '/topic-selection/v1c/paper-project-bridges',
      body,
    });
  },

  listPaperProjectBridgesByTitleCard(titleCardId: string): Promise<{
    items?: Array<{
      paper_project_bridge_id: string;
      source_promotion_decision_id?: string;
      title_card_id?: string;
    }>;
  }> {
    return requestGovernance({
      method: 'GET',
      path: `/topic-selection/v1c/title-cards/${encodeURIComponent(titleCardId)}/paper-project-bridges`,
    });
  },

  getLiteratureCatalog(
    params: { q?: string; limit?: number; offset?: number } = {},
  ): Promise<LiteratureCatalogResponse> {
    const query = new URLSearchParams();
    if (params.q && params.q.trim().length > 0) query.set('q', params.q.trim());
    if (params.limit !== undefined) query.set('limit', String(params.limit));
    if (params.offset !== undefined && params.offset > 0) query.set('offset', String(params.offset));
    const qs = query.toString();
    return requestGovernance({
      method: 'GET',
      path: `/literature/catalog${qs ? `?${qs}` : ''}`,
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

  resolveLiteratureIdentifier(identifier: string): Promise<ResolveLiteratureIdentifierResponse> {
    return requestGovernance({
      method: 'POST',
      path: '/literature/resolve-identifier',
      body: { identifier },
    });
  },

  upsertTopicLiteratureScope(
    topicId: string,
    literatureId: string,
    scopeStatus: 'in_scope' | 'excluded' = 'in_scope',
    reason = 'Added via paper workspace quick add',
  ): Promise<Record<string, unknown>> {
    const body: UpsertTopicLiteratureScopeRequest = {
      actions: [{ literature_id: literatureId, scope_status: scopeStatus, reason }],
    };
    return requestGovernance({
      method: 'POST',
      path: `/topics/${encodeURIComponent(topicId)}/literature-scope`,
      body,
    });
  },

  registerLocalPdfAsset(
    literatureId: string,
    localPath: string,
    rightsClass: RightsClass = 'UNKNOWN',
  ): Promise<Record<string, unknown>> {
    const body: RegisterLiteratureContentAssetRequest = {
      asset_kind: 'raw_fulltext',
      source_kind: 'local_path',
      local_path: localPath,
      mime_type: 'application/pdf',
      rights_class: rightsClass,
    };
    return requestGovernance({
      method: 'POST',
      path: `/literature/${encodeURIComponent(literatureId)}/content-assets`,
      body,
    });
  },

  getLiteratureContentProcessing(
    literatureId: string,
  ): Promise<GetLiteratureContentProcessingResponse> {
    return requestGovernance<GetLiteratureContentProcessingResponse>({
      method: 'GET',
      path: `/literature/${encodeURIComponent(literatureId)}/content-processing`,
    });
  },

  getLiteratureExcerptBundle(
    literatureId: string,
  ): Promise<LiteratureKeyContentCurationBundleResponse> {
    return requestGovernance<LiteratureKeyContentCurationBundleResponse>({
      method: 'GET',
      path: `/literature/${encodeURIComponent(literatureId)}/content-processing/key-content-curation-bundle`,
    });
  },

  reconcileNativeCodexClaim(
    claimArtifactId: string,
    input: ReconcileNativeCodexClaimRequest,
  ): Promise<Record<string, unknown>> {
    return requestPrivileged(
      `/paper-workspaces/native-codex-claims/${encodeURIComponent(claimArtifactId)}/reconcile`,
      input,
    );
  },

  recordLoopbackBudgetRaise(
    workflowRunId: string,
    body: {
      schema_version: 'TopicSelectionLoopbackBudgetRaise@v1';
      raise_id: string;
      workflow_run_id: string;
      node_id: string;
      raised_to: number;
      rationale: string;
      raised_by: { actor_type: 'human'; actor_id: string };
      raised_at: string;
    },
  ): Promise<{ artifact_ref_id: string }> {
    return requestGovernance({
      method: 'POST',
      path: `/topic-selection/v1b/workflow-runs/${encodeURIComponent(workflowRunId)}/loopback-budget-raises`,
      body,
    });
  },

  advanceV1bRunRetry(
    workflowRunId: string,
    retryNodeId: string,
    nodeInputs?: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: `/topic-selection/v1b/workflow-runs/${encodeURIComponent(workflowRunId)}/advance`,
      body: {
        retry_node_id: retryNodeId,
        max_steps: 1,
        run_mode: 'product',
        ...(nodeInputs ? { node_inputs: nodeInputs } : {}),
      },
    });
  },

  previewZoteroCollection(body: {
    library_type: 'users' | 'groups';
    library_id: string;
    api_key?: string;
    query?: string;
    limit?: number;
  }): Promise<{
    fetched_count?: number;
    items?: Array<{
      title?: string;
      authors?: string[];
      year?: number | null;
      doi?: string;
      arxiv_id?: string;
      source_url?: string;
      abstract?: string;
    }>;
  }> {
    return requestGovernance({
      method: 'POST',
      path: '/literature/collections/zotero-preview',
      body,
    });
  },

  importZoteroCollection(body: {
    library_type: 'users' | 'groups';
    library_id: string;
    api_key?: string;
    query?: string;
    limit?: number;
    topic_id?: string;
    scope_status?: 'in_scope' | 'excluded';
    scope_reason?: string;
    rights_class?: RightsClass;
    skip_auto_advance: true;
  }): Promise<{
    imported_count?: number;
    results?: Array<{ literature_id: string; matched_by?: string | null }>;
  }> {
    return requestGovernance({
      method: 'POST',
      path: '/literature/collections/zotero-import',
      body,
    });
  },

  triggerBoundedContentProcessing(
    literatureId: string,
    requestedStages: Array<'ABSTRACT_READY' | 'FULLTEXT_PREPROCESSED'>,
  ): Promise<CreateLiteratureContentProcessingRunResponse> {
    return requestGovernance<CreateLiteratureContentProcessingRunResponse>({
      method: 'POST',
      path: `/literature/${encodeURIComponent(literatureId)}/content-processing/runs`,
      body: {
        requested_stages: requestedStages,
      },
    });
  },

  // Phase 4: PI handoff, experiment preparation, privileged HF identity, EF authorization,
  // pre-start N7 native queue review preview, execution start/cancel, and fixed writing delivery.
  triggerPaperImplementationTopicHandoff(paperProjectBridgeId: string): Promise<{
    status: 'created' | 'resumed';
    lineage: {
      implementation_project_id: string;
      paper_project_ref: { ref_id: string };
    };
  }> {
    return requestGovernance({
      method: 'POST',
      path: '/paper-implementation/topic-handoffs',
      body: { paper_project_bridge_id: paperProjectBridgeId },
    });
  },

  previewExperimentPreparation(
    implementationProjectId: string,
    validationCycleId: string,
    intent: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: `/paper-implementation/projects/${encodeURIComponent(implementationProjectId)}/validation-cycles/${encodeURIComponent(validationCycleId)}/experiment-preparations/preview`,
      body: intent,
    });
  },

  createPiHumanConfirmation(
    implementationProjectId: string,
    body: {
      confirmation_record_id?: string;
      confirmation_scope:
        | 'strong_claim_acceptance'
        | 'motive_portfolio_decision'
        | 'motive_evolution_decision'
        | 'work_order_admission'
        | 'dossier_export'
        | 'expensive_run'
        | 'audit_checkpoint_signoff';
      rationale: string;
      confirmed_by_actor_type: 'human';
      confirmed_by_actor_id: string;
      target_refs: TopicSelectionFunctionalRef[];
      reviewed_sources?: Array<{ source_ref: TopicSelectionFunctionalRef; source_hash: string }>;
    },
  ): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: `/paper-implementation/projects/${encodeURIComponent(implementationProjectId)}/human-confirmations`,
      body,
    });
  },

  listPiHumanConfirmations(
    implementationProjectId: string,
  ): Promise<{ records?: Array<Record<string, unknown>>; items?: Array<Record<string, unknown>> }> {
    return requestGovernance({
      method: 'GET',
      path: `/paper-implementation/projects/${encodeURIComponent(implementationProjectId)}/human-confirmations`,
    });
  },

  listPiDecisionWorkQueue(
    implementationProjectId: string,
  ): Promise<{ items?: Array<Record<string, unknown>> }> {
    return requestGovernance({
      method: 'GET',
      path: `/paper-implementation/projects/${encodeURIComponent(implementationProjectId)}/decision-work-queue`,
    });
  },

  fetchWritingDeliveryJson(jsonEndpoint: string): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'GET',
      path: jsonEndpoint,
    });
  },

  fetchWritingDeliveryCsv(csvEndpoint: string): Promise<{ content_type: string; csv: string }> {
    return requestGovernance({
      method: 'GET',
      path: csvEndpoint,
    });
  },

  acceptExperimentPreparation(
    implementationProjectId: string,
    validationCycleId: string,
    body: {
      intent: Record<string, unknown>;
      expected_preview_hash: string;
      business_idempotency_key: string;
      confirmation_record_id: string;
    },
  ): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: `/paper-implementation/projects/${encodeURIComponent(implementationProjectId)}/validation-cycles/${encodeURIComponent(validationCycleId)}/experiment-preparations`,
      body,
    });
  },

  async checkEfProviderIdentity(): Promise<
    | { provider: 'hf_jobs'; verified: true; provider_namespace: string }
    | { provider: 'hf_jobs'; verified: false; reason_code: 'EXECUTION_AUTHORIZATION_IDENTITY_UNAVAILABLE' }
  > {
    const checkFn = window.desktopApi?.checkEfProviderIdentity;
    if (!checkFn) {
      // Browser fallback never calls HF identity endpoint.
      return {
        provider: 'hf_jobs',
        verified: false,
        reason_code: 'EXECUTION_AUTHORIZATION_IDENTITY_UNAVAILABLE',
      };
    }
    const res = await checkFn();
    if (!res.ok || !res.payload || typeof res.payload !== 'object') {
      return {
        provider: 'hf_jobs',
        verified: false,
        reason_code: 'EXECUTION_AUTHORIZATION_IDENTITY_UNAVAILABLE',
      };
    }
    return res.payload as
      | { provider: 'hf_jobs'; verified: true; provider_namespace: string }
      | { provider: 'hf_jobs'; verified: false; reason_code: 'EXECUTION_AUTHORIZATION_IDENTITY_UNAVAILABLE' };
  },

  issueEfExecutionAuthorization(body: {
    business_idempotency_key: string;
    implementation_project_id: string;
    provider_namespace: string;
    spend_ceiling_micro_usd: number;
    allowed_flavors: string[];
    max_concurrency: number;
    max_timeout_seconds: number;
    expires_at: string;
  }): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: '/experiment-foundation/v2/execution-authorizations',
      body,
    });
  },

  revokeEfExecutionAuthorization(
    authorizationId: string,
    body: { business_idempotency_key: string; reason: string },
  ): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: `/experiment-foundation/v2/execution-authorizations/${encodeURIComponent(authorizationId)}/revocations`,
      body,
    });
  },

  previewEfNativeQueueReview(
    runId: string,
    body: {
      business_idempotency_key: string;
      mapping?: Record<string, unknown>;
    },
  ): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: `/experiment-foundation/v2/runs/${encodeURIComponent(runId)}/native-queue-review-preview`,
      body,
    });
  },

  startEfRealProviderExecution(
    runId: string,
    body: {
      business_idempotency_key: string;
      n7_deferred_review?: {
        confirmation_record_id: string;
        mapping: Record<string, unknown>;
      };
    },
  ): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: `/experiment-foundation/v2/runs/${encodeURIComponent(runId)}/real-provider-executions`,
      body,
    });
  },

  cancelEfRealProviderAttempt(
    attemptId: string,
    body: { business_idempotency_key: string; reason_code?: 'operator_cancelled' },
  ): Promise<Record<string, unknown>> {
    return requestGovernance({
      method: 'POST',
      path: `/experiment-foundation/v2/execution-attempts/${encodeURIComponent(attemptId)}/real-provider-cancel`,
      body,
    });
  },
};
