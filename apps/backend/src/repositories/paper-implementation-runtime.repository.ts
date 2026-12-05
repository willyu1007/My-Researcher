import type {
  PaperImplementationAgentExecutionMode,
  PaperImplementationAgentRunMode,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-agent-common-contracts';
import type {
  PaperImplementationRuntimeAdmissionRecord,
  PaperImplementationRuntimeAdmissionScope,
  PaperImplementationRuntimeArtifactEnvelope,
  PaperImplementationRuntimeArtifactScope,
  PaperImplementationRuntimeStatus,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';

export interface PaperImplementationRuntimeArtifactCoverageSummary {
  runtime_artifact_id: string;
  artifact_identity_hash: string;
  slot_id: string;
  artifact_scope: PaperImplementationRuntimeArtifactScope;
  target_ref: {
    ref_type: string;
    ref_id: string;
    version_id: string | null;
  };
  input_snapshot_ref: {
    ref_type: string;
    ref_id: string;
  };
  source_refs: Array<{
    ref_type: string;
    ref_id: string;
  }>;
  source_hash_bundle_hash: string;
  final_artifact_hash: string | null;
  /** Authoritative closure_watermark_hash from artifact_payload.scientific_closure_proposal when present. */
  scientific_closure_proposal_watermark_hash: string | null;
  execution_mode: PaperImplementationAgentExecutionMode;
  run_mode: PaperImplementationAgentRunMode;
  model_profile_id: string;
  model_option_id: string | null;
  provider_call_count: number;
  runtime_status: PaperImplementationRuntimeStatus;
  blocker_codes: string[];
  created_at: string;
}

export function extractScientificClosureProposalWatermarkHash(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return null;
  }
  const proposal = (payload as Record<string, unknown>).scientific_closure_proposal;
  if (!proposal || typeof proposal !== 'object' || Array.isArray(proposal)) {
    return null;
  }
  const watermark = (proposal as Record<string, unknown>).closure_watermark_hash;
  return typeof watermark === 'string' && watermark.trim().length > 0 ? watermark : null;
}

export interface PaperImplementationRuntimeAdmissionCoverageSummary {
  admission_record_id: string;
  slot_id: string;
  admission_scope: PaperImplementationRuntimeAdmissionScope;
  runtime_artifact_id: string;
  runtime_artifact_hash: string;
  target_ref: {
    ref_type: string;
    ref_id: string;
    version_id: string | null;
  };
  expected_source_hash_bundle_hash: string;
  observed_source_hash_bundle_hash: string;
  expected_final_artifact_hash: string | null;
  admitted_artifact_hash: string | null;
  admission_status: 'admitted' | 'rejected';
  issue_codes: string[];
  created_at: string;
}

export interface ListPaperImplementationRuntimeArtifactsFilter {
  slot_id?: string;
  artifact_scope?: PaperImplementationRuntimeArtifactScope;
  /**
   * Run-domain filter (D9 resume F1-5): restrict to artifacts whose
   * artifact_payload_ref.ref_id begins with this prefix (e.g. `${runId}.`).
   * Purely additive, read-only.
   */
  ref_id_prefix?: string;
}

export interface ListPaperImplementationRuntimeAdmissionRecordsFilter {
  runtime_artifact_id?: string;
  /**
   * Batch filter (D9 resume F1-5): match any of these runtime_artifact_ids in a
   * single query. Use instead of runtime_artifact_id (not alongside it).
   */
  runtime_artifact_ids?: string[];
  admission_scope?: PaperImplementationRuntimeAdmissionScope;
}

export interface PaperImplementationRuntimeRepository {
  createRuntimeArtifact(
    artifact: PaperImplementationRuntimeArtifactEnvelope,
  ): Promise<PaperImplementationRuntimeArtifactEnvelope>;

  findRuntimeArtifactById(
    implementationProjectId: string,
    runtimeArtifactId: string,
  ): Promise<PaperImplementationRuntimeArtifactEnvelope | null>;

  listRuntimeArtifacts(
    implementationProjectId: string,
    filter?: ListPaperImplementationRuntimeArtifactsFilter,
  ): Promise<PaperImplementationRuntimeArtifactEnvelope[]>;

  /**
   * Direct lookup of final-scope runtime artifacts by their final_artifact_ref
   * (exact ref_type + ref_id match). S2-C C4: replaces the consumption
   * validator's full final-scope table scan (feasibility performed it three
   * times per run).
   */
  listFinalRuntimeArtifactsByFinalArtifactRef(
    implementationProjectId: string,
    refType: string,
    refId: string,
  ): Promise<PaperImplementationRuntimeArtifactEnvelope[]>;

  createAdmissionRecord(
    record: PaperImplementationRuntimeAdmissionRecord,
  ): Promise<PaperImplementationRuntimeAdmissionRecord>;

  findAdmissionRecordById(
    implementationProjectId: string,
    admissionRecordId: string,
  ): Promise<PaperImplementationRuntimeAdmissionRecord | null>;

  findAdmissionRecordByIdentityHash(
    implementationProjectId: string,
    admissionIdentityHash: string,
  ): Promise<PaperImplementationRuntimeAdmissionRecord | null>;

  listAdmissionRecords(
    implementationProjectId: string,
    filter?: ListPaperImplementationRuntimeAdmissionRecordsFilter,
  ): Promise<PaperImplementationRuntimeAdmissionRecord[]>;

  /** Metadata-only summary query for workspace projection; avoids reading/cloning full JSON envelopes. */
  listRuntimeArtifactCoverageSummaries?(
    implementationProjectId: string,
  ): Promise<PaperImplementationRuntimeArtifactCoverageSummary[]>;

  /** Metadata-only summary query for workspace projection; avoids reading/cloning full admission payloads. */
  listAdmissionRecordCoverageSummaries?(
    implementationProjectId: string,
  ): Promise<PaperImplementationRuntimeAdmissionCoverageSummary[]>;

  /** Projects only the nested scientific closure proposal watermark hash for specific open-cycle final ResultAnalysis artifacts. */
  listResultAnalysisProposalWatermarks?(
    implementationProjectId: string,
    runtimeArtifactIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>>;
}
