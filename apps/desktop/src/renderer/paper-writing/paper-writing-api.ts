import type {
  DeterministicSubmissionGateReport,
  HumanEscalationPacket,
  MultiRoundConvergenceDecision,
  MultiRoundReviewRoundRecord,
  PaperWritingReviewerRole,
  PaperWritingVenueId,
  WritingProjectContext,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';
import type {
  CompiledWritingKnowledgeBundle,
  KnowledgeQueryRequest,
  KnowledgeQueryResult,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-knowledge-contracts';
import { requestGovernance } from '../literature/shared/api';

export interface PaperWritingEscalationState {
  packet: HumanEscalationPacket;
  resolved_at: string | null;
  resolution_action: string | null;
  resolution_note: string | null;
}

export interface PaperWritingProjectListItem {
  project: WritingProjectContext;
  knowledge_summary: {
    bundle_hash: string;
    claim_ceiling: string | null;
    literature_count: number;
    claims_count: number;
    sealed_numeric_rows_count: number;
    risks_conflicts_count: number;
  } | null;
  rounds_count: number;
  latest_round_decision: MultiRoundConvergenceDecision | null;
  latest_all_gates_passed: boolean | null;
  escalation_status: 'none' | 'open' | 'resolved';
}

export interface PaperWritingProjectDetailResponse {
  project: WritingProjectContext;
  knowledge_bundle: CompiledWritingKnowledgeBundle | null;
  rounds: MultiRoundReviewRoundRecord[];
  escalation_state: PaperWritingEscalationState | null;
}

export interface CompileUpstreamProjectRequest {
  project_id: string;
  paper_workspace_id: string;
  title?: string;
  venue_id?: PaperWritingVenueId;
  workspace_root: string;
  manuscript_entry_tex: string;
  proof_note_tex?: string | null;
  supplement_root?: string | null;
  forbidden_identity_terms?: string[];
  repro_command?: string | null;
  max_rounds?: number;
  write_bibtex_rel_path?: string | null;
}

export interface ImportLocalProjectRequest {
  project_id: string;
  paper_workspace_id?: string | null;
  title?: string;
  venue_id?: PaperWritingVenueId;
  workspace_root: string;
  manuscript_entry_tex: string;
  proof_note_tex?: string | null;
  supplement_root?: string | null;
  forbidden_identity_terms?: string[];
  repro_command?: string | null;
  max_rounds?: number;
}

export interface RunPaperWritingReviewRequest {
  mode?: 'live' | 'mocked';
  review_only?: boolean;
  max_rounds?: number;
  render_pages?: boolean;
  panel_roles?: PaperWritingReviewerRole[];
  timeout_ms?: number;
}

export interface RunPaperWritingReviewResponse {
  project_id: string;
  final_status: 'converged' | 'escalated_to_human';
  rounds_completed: number;
  rounds: MultiRoundReviewRoundRecord[];
  escalation_packet: HumanEscalationPacket | null;
}

export interface ExportSubmissionPackageResponse {
  export_id: string;
  export_dir: string;
  files: string[];
  manifest: Record<string, unknown>;
}

export const paperWritingApi = {
  listProjects(paperWorkspaceId?: string): Promise<{ items: PaperWritingProjectListItem[] }> {
    const qs = paperWorkspaceId
      ? `?paper_workspace_id=${encodeURIComponent(paperWorkspaceId)}`
      : '';
    return requestGovernance({
      method: 'GET',
      path: `/paper-writing/projects${qs}`,
    });
  },

  getProjectDetail(projectId: string): Promise<PaperWritingProjectDetailResponse> {
    return requestGovernance({
      method: 'GET',
      path: `/paper-writing/projects/${encodeURIComponent(projectId)}`,
    });
  },

  compileUpstream(input: CompileUpstreamProjectRequest): Promise<{
    project: WritingProjectContext;
    knowledge_bundle: CompiledWritingKnowledgeBundle;
    bibtex_written_path: string | null;
  }> {
    return requestGovernance({
      method: 'POST',
      path: '/paper-writing/projects/compile-upstream',
      body: input,
    });
  },

  importLocal(input: ImportLocalProjectRequest): Promise<{
    project: WritingProjectContext;
    knowledge_bundle: CompiledWritingKnowledgeBundle;
    discovered_bib_files: string[];
    discovered_supplement_artifacts: string[];
  }> {
    return requestGovernance({
      method: 'POST',
      path: '/paper-writing/projects/import-local',
      body: input,
    });
  },

  queryKnowledge(
    projectId: string,
    input: KnowledgeQueryRequest,
  ): Promise<KnowledgeQueryResult> {
    return requestGovernance({
      method: 'POST',
      path: `/paper-writing/projects/${encodeURIComponent(projectId)}/knowledge/query`,
      body: input,
    });
  },

  runGates(
    projectId: string,
    input?: { render_pages?: boolean },
  ): Promise<DeterministicSubmissionGateReport> {
    return requestGovernance({
      method: 'POST',
      path: `/paper-writing/projects/${encodeURIComponent(projectId)}/gates`,
      body: input ?? { render_pages: true },
    });
  },

  runReview(
    projectId: string,
    input?: RunPaperWritingReviewRequest,
  ): Promise<RunPaperWritingReviewResponse> {
    return requestGovernance({
      method: 'POST',
      path: `/paper-writing/projects/${encodeURIComponent(projectId)}/review`,
      body: input ?? {},
    });
  },

  resolveEscalation(
    projectId: string,
    input: { resolution_action: string; resolution_note: string },
  ): Promise<{ project_id: string; escalation_state: PaperWritingEscalationState }> {
    return requestGovernance({
      method: 'POST',
      path: `/paper-writing/projects/${encodeURIComponent(projectId)}/escalation/resolve`,
      body: input,
    });
  },

  exportSubmissionPackage(projectId: string): Promise<ExportSubmissionPackageResponse> {
    return requestGovernance({
      method: 'POST',
      path: `/paper-writing/projects/${encodeURIComponent(projectId)}/export-package`,
      body: {},
    });
  },
};
