export type PaperWorkspaceShelfStatus = 'active' | 'parked' | 'rejected';

export type PaperWorkspaceLineageKind =
  | 'topic_card'
  | 'promoted_bridge'
  | 'legacy_direct_paper_project';

export type PaperWorkspaceProvider = 'codex' | 'claude' | 'cursor';

export type PaperWorkspaceAutonomyMode =
  | 'stop_at_human_gates'
  | 'confirm_each_step'
  | 'discuss_only'
  | 'auto_safe';

export type PaperWorkspaceThreadStatus =
  | 'idle'
  | 'running'
  | 'waiting_human'
  | 'interrupted_recoverable'
  | 'interrupted_ambiguous'
  | 'archived';

export type PaperWorkspaceOriginChannel = 'desktop_privileged' | 'browser_fallback';

export type PaperWorkspaceRunStatus =
  | 'running'
  | 'waiting_human'
  | 'completed'
  | 'interrupted_recoverable'
  | 'interrupted_ambiguous'
  | 'failed'
  | 'cancelled';

export type PaperWorkspaceCommandClaimStatus =
  | 'claimed'
  | 'completed'
  | 'failed_recoverable'
  | 'ambiguous'
  | 'disposed_superseded';

export type PaperWorkspaceProposalKind =
  | 'experiment_preparation'
  | 'delegated_promotion_candidate'
  | 'domain_action_confirm'
  | 'workspace_write_confirm';

export type PaperWorkspaceCommandClass =
  | 'workflow_continuing'
  | 'boundary_safe_preview'
  | 'workspace_write';

export type PaperWorkspaceProposalStatus =
  | 'pending'
  | 'stale'
  | 'consumed'
  | 'rejected'
  | 'superseded';

export type PaperWorkspaceMessageRole = 'user' | 'assistant' | 'system';

export type PaperWorkspaceLeafStatus =
  | 'done'
  | 'active'
  | 'waiting_human'
  | 'blocked'
  | 'rejected'
  | 'parked'
  | 'todo';

export type PaperWorkspaceLeafAuthority = 'backend_proven' | 'local_unmanaged';

export interface PaperWorkspaceRecord {
  id: string;
  display_title: string;
  workspace_dir: string;
  shelf_status: PaperWorkspaceShelfStatus;
  lineage_kind: PaperWorkspaceLineageKind;
  title_card_id: string | null;
  literature_topic_id: string | null;
  accepted_bridge_id: string | null;
  paper_project_id: string | null;
  implementation_project_id: string | null;
  adopted_waiting_workflow_run_id: string | null;
  default_provider: PaperWorkspaceProvider;
  default_autonomy_mode: PaperWorkspaceAutonomyMode;
  last_active_thread_id: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaperWorkspaceThreadRecord {
  id: string;
  workspace_id: string;
  title: string;
  provider: PaperWorkspaceProvider;
  provider_thread_id: string | null;
  autonomy_mode: PaperWorkspaceAutonomyMode;
  thread_status: PaperWorkspaceThreadStatus;
  active_operator_run_id: string | null;
  materialized_snapshot_seq: number;
  last_event_seq: number;
  created_at: string;
  updated_at: string;
}

export interface PaperWorkspaceOrchestratorTraceStep {
  id: string;
  label: string;
  status: 'running' | 'completed' | 'failed' | 'blocked';
  detail?: string | null;
  node_id?: string | null;
  recorded_at: string;
}

export interface PaperWorkspaceOperatorRunRecord {
  id: string;
  workspace_id: string;
  thread_id: string;
  origin_channel: PaperWorkspaceOriginChannel;
  provider: PaperWorkspaceProvider;
  provider_thread_id: string | null;
  provider_turn_id: string | null;
  title_card_id: string | null;
  accepted_bridge_id: string | null;
  paper_project_id: string | null;
  implementation_project_id: string | null;
  originating_workflow_run_id: string | null;
  last_completed_node: string | null;
  pending_proposal_id: string | null;
  selected_artifact_refs: unknown[];
  run_status: PaperWorkspaceRunStatus;
  partial_assistant_text: string;
  orchestrator_trace: PaperWorkspaceOrchestratorTraceStep[];
  error_code: string | null;
  error_message: string | null;
  started_at: string;
  ended_at: string | null;
  updated_at: string;
}

export interface PaperWorkspaceCommandLedgerRecord {
  id: string;
  operator_run_id: string;
  workspace_id: string;
  thread_id: string;
  action_scope: string;
  target_source_hash: string;
  idempotency_key: string;
  canonical_request: Record<string, unknown>;
  request_hash: string;
  receipt_ref: Record<string, unknown> | null;
  claim_status: PaperWorkspaceCommandClaimStatus;
  superseded_by_command_id: string | null;
  human_disposition: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface PaperWorkspacePendingProposalRecord {
  id: string;
  workspace_id: string;
  thread_id: string;
  operator_run_id: string;
  proposal_kind: PaperWorkspaceProposalKind;
  command_class: PaperWorkspaceCommandClass;
  implementation_project_id: string | null;
  validation_cycle_id: string | null;
  target_action_scope: string;
  payload: Record<string, unknown>;
  preview_hash: string | null;
  source_hash: string;
  template_hash: string | null;
  reserved_confirmation_record_id: string | null;
  acceptance_business_idempotency_key: string | null;
  status: PaperWorkspaceProposalStatus;
  consumed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaperWorkspaceMessageRecord {
  id: string;
  thread_id: string;
  operator_run_id: string | null;
  role: PaperWorkspaceMessageRole;
  content_markdown: string;
  orchestrator_trace: PaperWorkspaceOrchestratorTraceStep[] | null;
  bound_action_ref: Record<string, unknown> | null;
  material_refs: Array<Record<string, unknown>> | null;
  created_at: string;
}

export interface PaperWorkspaceThreadEventRecord {
  thread_id: string;
  seq: number;
  operator_run_id: string | null;
  event_type: string;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface PaperWorkspaceThreadSnapshot {
  workspace: PaperWorkspaceRecord;
  thread: PaperWorkspaceThreadRecord;
  messages: PaperWorkspaceMessageRecord[];
  active_run: PaperWorkspaceOperatorRunRecord | null;
  pending_proposals: PaperWorkspacePendingProposalRecord[];
  ambiguous_commands: PaperWorkspaceCommandLedgerRecord[];
  snapshot_seq: number;
}

export interface PaperWorkspaceFileDiffSnapshotRecord {
  id: string;
  workspace_id: string;
  operator_run_id: string | null;
  rel_path: string;
  before_sha256: string | null;
  after_sha256: string;
  unified_diff_text: string;
  captured_at: string;
}

export interface PaperWorkspaceMaterialEntry {
  rel_path: string;
  kind: 'file' | 'directory';
  size_bytes: number;
  sha256: string | null;
  modified_at: string;
  has_diff_snapshot: boolean;
  diff_stale_external_edit: boolean;
  latest_diff_id: string | null;
}

export interface PaperWorkspaceMaterialDiffResponse {
  workspace_id: string;
  rel_path: string;
  snapshot: PaperWorkspaceFileDiffSnapshotRecord | null;
  current_sha256: string | null;
  stale_external_edit: boolean;
  stale_reason: string | null;
}

export interface PaperWorkspaceDeleteEligibility {
  can_delete: boolean;
  recommended_action: 'delete' | 'archive_hide';
  blocked_reason_codes: Array<
    | 'HAS_EXPERIMENT_RUNS'
    | 'HAS_EXECUTION_AUTHORIZATION_OR_RESERVATION'
    | 'HAS_WRITING_DELIVERY'
    | 'HAS_RESEARCH_REJECTION'
    | 'HAS_UNSETTLED_COMMANDS'
    | 'DELETE_ELIGIBILITY_UNVERIFIED'
  >;
}

export interface PaperWorkspaceLeafProjection {
  key: string;
  label: string;
  status: PaperWorkspaceLeafStatus;
  authority: PaperWorkspaceLeafAuthority;
  human_gate: boolean;
  detail: string | null;
}

export interface PaperWorkspaceStepProjection {
  key: string;
  label: string;
  status: PaperWorkspaceLeafStatus;
  authority: PaperWorkspaceLeafAuthority;
  completed_count: number;
  total_count: number;
  leaves: PaperWorkspaceLeafProjection[];
}

export interface PaperWorkspacePhaseProjection {
  key: 'topic_selection' | 'paper_implementation' | 'writing';
  label: string;
  status_tag: string;
  status: PaperWorkspaceLeafStatus;
  completed_count: number;
  total_count: number;
  steps: PaperWorkspaceStepProjection[];
}

export interface PaperWorkspaceSliceOptionSummary {
  option_id: string;
  label: string;
  summary: string;
  status?: string;
  option_ref: Record<string, unknown>;
  option_hash: string;
}

export interface PaperWorkspaceGapCandidateSummary {
  need_candidate_id: string;
  label: string;
  adjudication_result_id: string | null;
  final_decision: string | null;
  output_validated_need_id: string | null;
  support_packet_id: string | null;
  required_human_checks: string[];
  required_risk_refs: Array<Record<string, unknown>>;
}

export interface PaperWorkspaceActiveGateSummary {
  gate_kind:
    | 'evidence_landscape'
    | 'gap_selection'
    | 'n2_constraints'
    | 'n5_slice_selection'
    | 'n7_question_contract'
    | 'n9_refine_question'
    | 'promotion'
    | 'pi_handoff_pending'
    | 'pi_negative_result_review'
    | 'audit_checkpoint_signoff'
    | 'ambiguous_command_reconcile'
    | 'none';
  label: string;
  checkpoint_id: string | null;
  checkpoint_snapshot_hash?: string | null;
  workflow_run_id: string | null;
  option_set_id: string | null;
  intake_snapshot_id?: string | null;
  promotion_gate_check_id?: string | null;
  promotion_input_snapshot_id?: string | null;
  promotion_input_snapshot_hash?: string | null;
  promotion_gate_disposition?: string | null;
  existing_promotion_decision_id?: string | null;
  n9_refinement_reason?: string | null;
  gap_input_snapshot_id?: string | null;
  gap_arena_advisory_snapshot_hash?: string | null;
  gap_selection_candidates?: PaperWorkspaceGapCandidateSummary[];
  option_set_options?: PaperWorkspaceSliceOptionSummary[];
  implementation_project_id?: string | null;
  validation_cycle_id?: string | null;
  closure_id?: string | null;
  closure_snapshot_hash?: string | null;
  scientific_disposition?: 'positive' | 'negative' | 'inconclusive' | null;
  risky_result_packet_ids?: string[];
  requires_rematerialize: boolean;
  allowed_actions: string[];
  summary: string;
}

export interface PaperWorkspaceExperimentAuthorizationItem {
  authorization_id: string;
  provider: 'hf_jobs' | 'local_process';
  provider_namespace: string;
  spend_ceiling_micro_usd: number;
  committed_micro_usd: number;
  remaining_micro_usd: number;
  active_reservation_count: number;
  settled_micro_usd: number | null;
  active_reserved_micro_usd: number | null;
  allowed_flavors: string[];
  max_concurrency: number;
  max_timeout_seconds: number;
  expires_at: string;
  expired: boolean;
  static_issues: string[];
}

export type PaperWorkspaceAuthorizationFlowState =
  | 'none'
  | 'single_usable_pending_identity'
  | 'single_wait_in_flight'
  | 'single_invalid_replace'
  | 'ambiguous_multiple';

export interface PaperWorkspaceExperimentCellAttemptProjection {
  attempt_id: string;
  attempt_sequence: number;
  execution_mode: 'real_provider' | 'simulation';
  provenance: string;
  lifecycle_state: string;
  external_job_ref: string | null;
  terminal_reason_code: string | null;
  axis_a_status: string;
  axis_a_label: string;
  axis_a_is_ambiguous: boolean;
  queued_cancel_pending: boolean;
  axis_b_status: string | null;
  axis_b_label: string | null;
  can_retry_real_provider: boolean;
}

export interface PaperWorkspaceExperimentCellProjection {
  run_cell_id: string;
  cell_key: string;
  execution_flavor: string | null;
  timeout_seconds: number | null;
  retry_ceiling: number;
  latest_attempt: PaperWorkspaceExperimentCellAttemptProjection | null;
}

export interface PaperWorkspaceN7QueueObligationReceiptSummary {
  business_idempotency_key: string;
  receipt_ref: {
    ref_type: string;
    ref_id: string;
    version_id?: string | null;
    title_card_id?: string | null;
  };
  obligation_count: number;
  categories: Array<'D1' | 'D2' | 'D3' | 'D4' | 'D7'>;
  confirmed_by_record_id: string | null;
}

export interface PaperWorkspaceExperimentBranchSummary {
  branch_id: string;
  branch_key: string;
  current_admitted_revision_id: string;
  current_admitted_revision_sequence: number;
  template_id: string | null;
  head_run_id: string | null;
  is_selected: boolean;
}

export interface PaperWorkspaceExperimentProjection {
  implementation_project_id: string | null;
  active_validation_cycle_id: string | null;
  active_branch_id: string | null;
  active_branch_key: string | null;
  current_admitted_revision_id: string | null;
  branches: PaperWorkspaceExperimentBranchSummary[];
  identity_verification_state: 'not_checked_in_projection';
  template_id: string | null;
  template_supported: boolean;
  required_flavor: string | null;
  required_timeout_seconds: number | null;
  runnable_cell_count: number;
  has_non_real_provider_attempt: boolean;
  has_historical_authorization_provenance: boolean;
  latest_preparation: {
    preparation_id: string;
    branch_key: string;
    template_id: string;
    source_kind?: import('./paper-implementation-experiment-preparation-contracts.js').ExperimentPreparationIntent['source']['kind'];
    execution_intent: 'prepare_only' | 'run_when_ready';
    preview_hash: string;
    source_hash: string;
    confirmation_record_id: string;
    completed_branch_id: string | null;
    completed_revision_id: string | null;
    last_error_code: string | null;
    accepted_at: string;
  } | null;
  authorization_state: {
    flow_state: PaperWorkspaceAuthorizationFlowState;
    active_count: number;
    active_authorizations: PaperWorkspaceExperimentAuthorizationItem[];
  };
  latest_run: {
    run_id: string;
    run_manifest_hash: string;
    start_readiness: {
      available: boolean;
      reason_code: string | null;
    };
    cells: PaperWorkspaceExperimentCellProjection[];
    queue_obligation_receipts?: PaperWorkspaceN7QueueObligationReceiptSummary[];
    queue_obligation_receipts_error?: string;
  } | null;
  has_ambiguous_ef_attempt: boolean;
}

export interface PaperWorkspaceWritingDeliveryObservationRef {
  run_cell_id: string;
  result_id: string;
  observation_id: string;
  observation_key: string;
  observation_hash: string;
}

export interface PaperWorkspaceWritingDeliveryRowSummary {
  row_key: string;
  value: number;
  unit: string;
  display_value: string;
  display_unit: string;
  observation_count: number;
  observation_refs: PaperWorkspaceWritingDeliveryObservationRef[];
}

export interface PaperWorkspaceWritingDeliverySummary {
  implementation_project_id: string | null;
  writing_entry_packet_id: string | null;
  dossier_id: string | null;
  available: boolean;
  unavailable_reason: string | null;
  delivery_hash: string | null;
  n7_confirmation_qualification: string | null;
  queue_obligation_receipt_refs?: Array<{
    ref_type: string;
    ref_id: string;
    version_id?: string | null;
    title_card_id?: string | null;
  }>;
  comparison_verdict: string | null;
  threshold_ppm: number | null;
  rows: PaperWorkspaceWritingDeliveryRowSummary[];
  limitations: string[];
  json_endpoint: string | null;
  csv_endpoint: string | null;
}

export type PaperWorkspaceRuntimeSlotCoverageStatus =
  | 'not_run'
  | 'blocked_or_rejected'
  | 'passed'
  | 'human_or_low_risk_disposition';

export type PaperWorkspaceRuntimeSlotExecutionProvenance =
  | 'none'
  | 'fixture'
  | 'provider'
  | 'codex_assisted';

export type PaperWorkspaceRuntimeSlotDispositionKind =
  | 'none'
  | 'human_confirmed'
  | 'low_risk_deterministic';

export interface PaperWorkspaceRuntimeSlotCoverageItem {
  slot_id: string;
  runtime_route_segment: string;
  materialization_class: 'proposal_only' | 'domain_gate_materializable' | 'handoff_only';
  status: PaperWorkspaceRuntimeSlotCoverageStatus;
  execution_provenance: PaperWorkspaceRuntimeSlotExecutionProvenance;
  disposition_kind: PaperWorkspaceRuntimeSlotDispositionKind;
  disposition_detail: string | null;
  admitted_final_artifact_id: string | null;
  admitted_admission_record_id: string | null;
  target_ref: {
    ref_type: string;
    ref_id: string;
    version_id: string | null;
  } | null;
  source_hash_bundle_hash: string | null;
  final_artifact_hash: string | null;
  admitted_artifact_hash: string | null;
  execution_mode: 'mocked_llm' | 'codex_assisted' | 'provider_llm' | null;
  run_mode: 'mock' | 'dry_run' | 'product' | 'replay' | null;
  model_profile_id: string | null;
  model_option_id: string | null;
  provider_call_count: number;
  runtime_status: 'passed' | 'blocked' | 'failed_runtime' | null;
  issue_codes: string[];
  total_artifact_count: number;
  final_artifact_count: number;
  role_artifact_count: number;
  other_target_artifact_count: number;
}

export interface PaperWorkspaceRuntimeSlotCoverageSummary {
  manifest_slot_count: number;
  selected_validation_cycle_id: string | null;
  passed_count: number;
  passed_provider_count: number;
  passed_fixture_count: number;
  blocked_or_rejected_count: number;
  human_or_low_risk_disposition_count: number;
  not_run_count: number;
  slots: PaperWorkspaceRuntimeSlotCoverageItem[];
}

export type EfProviderIdentityResponse =
  | {
      provider: 'hf_jobs';
      verified: true;
      provider_namespace: string;
    }
  | {
      provider: 'hf_jobs';
      verified: false;
      reason_code: 'EXECUTION_AUTHORIZATION_IDENTITY_UNAVAILABLE';
    };

export type PaperWorkspaceAuditCheckpointState =
  | 'not_recorded'
  | 'blocked'
  | 'waiting_human'
  | 'signed_off';

export interface PaperWorkspaceAuditCheckpointKindSummary {
  checkpoint_kind: 'data_vocab' | 'theory_proof' | 'manuscript_cold_read';
  status: PaperWorkspaceAuditCheckpointState;
  latest_checkpoint_id: string | null;
  latest_record_content_hash: string | null;
  machine_verdict: 'passed' | 'passed_with_warnings' | 'blocked' | null;
  primary_subject_digest: string | null;
  confirmation_record_id: string | null;
  signed_off_at: string | null;
  passed_check_count: number;
  failed_blocking_check_count: number;
  failed_warning_check_count: number;
  promoted_writing_leaf_keys?: string[];
  bound_manuscript_digest?: string | null;
  bound_writing_entry_packet_id?: string | null;
  bound_writing_delivery_hash?: string | null;
}

export interface PaperWorkspaceAuditCheckpointsSummary {
  cp1_data_vocab: PaperWorkspaceAuditCheckpointKindSummary;
  cp2_theory_proof: PaperWorkspaceAuditCheckpointKindSummary;
  cp4_manuscript_cold_read: PaperWorkspaceAuditCheckpointKindSummary;
}

export interface PaperWorkspaceProjection {
  workspace_id: string;
  lineage_kind: PaperWorkspaceLineageKind;
  shelf_status: PaperWorkspaceShelfStatus;
  current_phase: 'topic_selection' | 'paper_implementation' | 'writing';
  current_stage_label: string;
  status_badge: string;
  next_stop_label: string;
  active_gate: PaperWorkspaceActiveGateSummary;
  alerts: Array<{
    code: string;
    severity: 'info' | 'warning' | 'error';
    message: string;
  }>;
  delete_eligibility: PaperWorkspaceDeleteEligibility;
  total_leaf_count: number;
  completed_leaf_count: number;
  phases: PaperWorkspacePhaseProjection[];
  experiment?: PaperWorkspaceExperimentProjection | null;
  writing_delivery?: PaperWorkspaceWritingDeliverySummary | null;
  runtime_slot_coverage?: PaperWorkspaceRuntimeSlotCoverageSummary | null;
  audit_checkpoints?: PaperWorkspaceAuditCheckpointsSummary | null;
}

export interface PaperWorkspaceListItem {
  workspace: PaperWorkspaceRecord;
  threads: PaperWorkspaceThreadRecord[];
  stage_badge: string;
  has_pending_human_gate: boolean;
  has_ambiguous_command: boolean;
  delete_eligibility: PaperWorkspaceDeleteEligibility;
}

export interface CreatePaperWorkspaceRequest {
  display_title: string;
  workspace_dir: string;
  research_question?: string;
  brief?: string;
  literature_topic_id?: string | null;
  default_provider?: PaperWorkspaceProvider;
  default_autonomy_mode?: PaperWorkspaceAutonomyMode;
  initial_thread_title?: string;
}

export interface AdoptPaperWorkspaceRequest {
  workspace_dir: string;
  display_title?: string;
  title_card_id?: string | null;
  accepted_bridge_id?: string | null;
  paper_project_id?: string | null;
  literature_topic_id?: string | null;
  adopted_waiting_workflow_run_id?: string | null;
  default_provider?: PaperWorkspaceProvider;
  default_autonomy_mode?: PaperWorkspaceAutonomyMode;
}

export interface UpdatePaperWorkspaceRequest {
  display_title?: string;
  shelf_status?: 'active' | 'parked';
  archived?: boolean;
  default_provider?: PaperWorkspaceProvider;
  default_autonomy_mode?: PaperWorkspaceAutonomyMode;
  last_active_thread_id?: string | null;
  adopted_waiting_workflow_run_id?: string | null;
  accepted_bridge_id?: string | null;
}

export interface DeletePaperWorkspaceRequest {
  confirm_delete: boolean;
}

export interface BranchPaperWorkspaceDirectionRequest {
  display_title: string;
  workspace_dir: string;
  brief?: string;
  research_question?: string;
}

export interface CreatePaperWorkspaceThreadRequest {
  title?: string;
  provider?: PaperWorkspaceProvider;
  autonomy_mode?: PaperWorkspaceAutonomyMode;
}

export interface UpdatePaperWorkspaceThreadRequest {
  title?: string;
  provider?: PaperWorkspaceProvider;
  autonomy_mode?: PaperWorkspaceAutonomyMode;
  archived?: boolean;
}

export interface CreatePaperWorkspaceTurnRequest {
  content_markdown: string;
  provider?: PaperWorkspaceProvider;
  autonomy_mode?: PaperWorkspaceAutonomyMode;
  client_submission_id?: string;
}

export interface InterruptPaperWorkspaceThreadRequest {
  expected_run_id?: string | null;
  expected_submission_id?: string | null;
}

export interface ReconcileWorkspaceCommandRequest {
  disposition: 'mark_completed' | 'mark_failed_recoverable' | 'supersede';
  rationale: string;
  receipt_ref?: Record<string, unknown> | null;
}

export const NATIVE_CODEX_CLAIM_DISPOSITIONS = [
  'allow_retry',
  'mark_completed',
  'mark_failed_terminal',
] as const;

export type NativeCodexClaimDisposition = (typeof NATIVE_CODEX_CLAIM_DISPOSITIONS)[number];

export interface ReconcileNativeCodexClaimRequest {
  disposition: NativeCodexClaimDisposition;
  rationale: string;
}

export interface ApproveProposalRequest {
  rationale?: string;
  confirmed_by_actor_id?: string;
  review_payload?: Record<string, unknown>;
}

export interface RejectProposalRequest {
  rationale: string;
}

export const PAPER_WORKSPACE_LEAF_CATALOG = [
  {
    key: 'topic_selection' as const,
    label: '选题',
    steps: [
      {
        key: 'ts_evidence_landscape',
        label: '证据版图',
        authority: 'backend_proven' as const,
        leaves: [
          { key: 'ts_seed', label: '选题种子', human_gate: false },
          { key: 'ts_sample_set', label: '文献采样集', human_gate: false },
          { key: 'ts_pool_snapshot', label: '文献池快照', human_gate: false },
          { key: 'ts_search_plan_run', label: '检索计划与执行记录', human_gate: false },
          { key: 'ts_evidence_map', label: '证据版图抽取', human_gate: false },
          { key: 'ts_evidence_landscape_gate', label: '证据景观确认', human_gate: true },
        ],
      },
      {
        key: 'ts_research_need',
        label: '研究需求',
        authority: 'backend_proven' as const,
        leaves: [
          { key: 'ts_evidence_convergence', label: '证据强度与收敛', human_gate: false },
          { key: 'ts_need_candidates', label: '需求候选发散', human_gate: false },
          { key: 'ts_need_validation', label: '需求裁决校验', human_gate: false },
          { key: 'ts_gap_selection_gate', label: '研究需求确认', human_gate: true },
          { key: 'ts_v1a_to_v1b_handoff', label: '移交问题形成包', human_gate: false },
        ],
      },
      {
        key: 'ts_constraints_slice',
        label: '约束与研究切片',
        authority: 'backend_proven' as const,
        leaves: [
          { key: 'ts_n1_intake', label: '需求承接快照', human_gate: false },
          { key: 'ts_n2_constraints', label: '研究约束画像', human_gate: true },
          { key: 'ts_n3_readiness', label: '准入就绪度检查', human_gate: false },
          { key: 'ts_n4_slice_options', label: '研究切片选项生成', human_gate: false },
          { key: 'ts_n5_slice_selection', label: '研究切片选择', human_gate: true },
        ],
      },
      {
        key: 'ts_question_contract',
        label: '研究问题与探索契约',
        authority: 'backend_proven' as const,
        leaves: [
          { key: 'ts_n6_question_debate', label: '问题候选发散辩论', human_gate: false },
          { key: 'ts_n7_contract_materialize', label: '探索契约物化', human_gate: false },
          { key: 'ts_n7_contract_gate', label: '问题契约与方向确认', human_gate: true },
        ],
      },
      {
        key: 'ts_value_feasibility',
        label: '价值与可行性',
        authority: 'backend_proven' as const,
        leaves: [
          { key: 'ts_n8_value_assessment', label: '价值推理评估与辩论', human_gate: false },
          { key: 'ts_n9_value_disposition', label: '价值处置决定', human_gate: false },
        ],
      },
      {
        key: 'ts_package_promotion',
        label: '选题包与立项晋升',
        authority: 'backend_proven' as const,
        leaves: [
          { key: 'ts_n10_n11_package', label: '选题包草案与移交', human_gate: false },
          { key: 'ts_v1c_input_snapshot', label: '晋升输入快照', human_gate: false },
          { key: 'ts_v1c_support_dossier', label: '风险微辩论与支持包', human_gate: false },
          { key: 'ts_v1c_gate_check', label: '晋升门控校验', human_gate: false },
          { key: 'ts_v1c_promotion_decision', label: '附条件立项决定', human_gate: true },
          { key: 'ts_v1c_bridge_handoff', label: '论文项目桥接与承接', human_gate: false },
        ],
      },
    ],
  },
  {
    key: 'paper_implementation' as const,
    label: '论文实施',
    steps: [
      {
        key: 'pi_intake_motive',
        label: '项目承接与核心动机',
        authority: 'backend_proven' as const,
        leaves: [
          { key: 'pi_bridge_intake', label: '桥接快照承接', human_gate: false },
          { key: 'pi_core_motive', label: '核心动机草稿与准入', human_gate: false },
          { key: 'pi_trace_manifest', label: '追溯清单绑定', human_gate: false },
        ],
      },
      {
        key: 'pi_evidence_board',
        label: '证据板与缺口诊断',
        authority: 'backend_proven' as const,
        leaves: [
          { key: 'pi_evidence_board_build', label: '证据板构建', human_gate: false },
          { key: 'pi_precedent_gap', label: '先例挑战与缺口识别', human_gate: false },
          { key: 'pi_evidence_hygiene', label: '证据卫生校验', human_gate: false },
        ],
      },
      {
        key: 'pi_validation_cycle',
        label: '验证周期规划',
        authority: 'backend_proven' as const,
        leaves: [
          { key: 'pi_cycle_draft', label: '周期草案与反证准则', human_gate: false },
          { key: 'pi_cycle_scope_admission', label: '探索 / 确认范围准入', human_gate: false },
        ],
      },
      {
        key: 'pi_experiment_execution',
        label: '实验准备与执行',
        authority: 'backend_proven' as const,
        leaves: [
          { key: 'pi_exp_preview', label: '实验准备预览与预检', human_gate: false },
          { key: 'pi_exp_workorder_auth', label: '工作单与预算授权', human_gate: true },
          { key: 'pi_exp_ef_run', label: '实验底座受控运行', human_gate: false },
        ],
      },
      {
        key: 'pi_cycle_closure',
        label: '周期收口与结果解释',
        authority: 'backend_proven' as const,
        leaves: [
          { key: 'pi_cycle_close_snapshot', label: '验证周期关闭快照', human_gate: false },
          { key: 'pi_interpretation_pack', label: '结果解释包生成', human_gate: false },
          { key: 'pi_negative_result_review', label: '结论与负结果审阅', human_gate: true },
        ],
      },
      {
        key: 'pi_claim_dossier',
        label: '主张定级与实施档案',
        authority: 'backend_proven' as const,
        leaves: [
          { key: 'pi_claim_trace_pack', label: '主张追溯包与引用候选', human_gate: false },
          { key: 'pi_claim_strength_rating', label: '主张强度定级', human_gate: false },
          { key: 'pi_dossier_ready_gate', label: '实施档案就绪门控', human_gate: false },
        ],
      },
    ],
  },
  {
    key: 'writing' as const,
    label: '写作',
    steps: [
      {
        key: 'w_fixed_delivery',
        label: '固定写作交付包',
        authority: 'backend_proven' as const,
        leaves: [
          { key: 'w_delivery_materialize', label: '不可变交付包物化', human_gate: false },
          { key: 'w_delivery_tables_lock', label: '图表数据与取数锁定', human_gate: false },
        ],
      },
      {
        key: 'w_outline_citations',
        label: '大纲与引用对齐',
        authority: 'local_unmanaged' as const,
        leaves: [
          { key: 'w_local_outline_claims', label: '章节大纲与主张映射', human_gate: false },
          { key: 'w_local_citations_bounds', label: '文献引用与禁止外推核对', human_gate: false },
        ],
      },
      {
        key: 'w_drafting_revision',
        label: '正文起草与修订',
        authority: 'local_unmanaged' as const,
        leaves: [
          { key: 'w_local_method_exp_draft', label: '方法与实验段落起草', human_gate: false },
          { key: 'w_local_limitations_rev', label: '限制与讨论修订', human_gate: false },
        ],
      },
      {
        key: 'w_boundary_audit',
        label: '边界复核',
        authority: 'local_unmanaged' as const,
        leaves: [
          { key: 'w_local_numbers_audit', label: '数字与实验来源回查', human_gate: false },
          { key: 'w_local_overclaim_check', label: '禁止过度声明自检', human_gate: false },
        ],
      },
    ],
  },
] as const;

export const PAPER_WORKSPACE_TOTAL_LEAF_COUNT = PAPER_WORKSPACE_LEAF_CATALOG.reduce(
  (phaseSum, phase) =>
    phaseSum + phase.steps.reduce((stepSum, step) => stepSum + step.leaves.length, 0),
  0,
);
