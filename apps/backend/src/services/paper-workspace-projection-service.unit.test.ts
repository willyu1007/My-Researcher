import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  PaperWorkspaceCommandLedgerRecord,
  PaperWorkspaceLeafProjection,
  PaperWorkspaceProjection,
  PaperWorkspaceRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type { HumanConfirmationRecord } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-human-confirmation-contracts';
import type {
  ClaimCandidate,
  ImplementationDossier,
  ResultInterpretationPacket,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import type {
  CitationCandidate,
  ClaimTracePacket,
  TraceGateResult,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-trace-contracts';
import type {
  PaperImplementationRuntimeAdmissionRecord,
  PaperImplementationRuntimeArtifactEnvelope,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import {
  PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID,
  PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID,
  PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_SLOT_ID,
  PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_SLOT_ID,
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
  PAPER_IMPLEMENTATION_TRACE_INTEGRITY_BOUNDARY_DEBATE_SLOT_ID,
  PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_SLOT_ID,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import { PAPER_IMPLEMENTATION_SLOT_MANIFEST_BINDINGS } from './paper-implementation-slot-parameter-manifest.js';
import type { PaperWorkspaceRepository } from '../repositories/paper-workspace-repository.js';
import type { PaperImplementationStoredValidationCycleClosureV2 } from '../repositories/paper-implementation-validation-cycle-closure-v2.repository.js';
import {
  buildExperimentAndWritingProjection,
} from './paper-workspace-experiment-projection.js';
import {
  PaperWorkspaceProjectionService,
  type PaperWorkspaceProjectionDeps,
} from './paper-workspace-projection-service.js';

const NOW_A = '2026-12-01T00:00:00.000Z';
const NOW_B = '2026-12-05T00:00:00.000Z';
const IMPL_ID = 'impl_proj_1';
const TITLE_CARD_ID = 'tc_1';
const WORKSPACE_ID = 'pw_1';

function findLeaf(projection: PaperWorkspaceProjection, key: string): PaperWorkspaceLeafProjection {
  for (const phase of projection.phases) {
    for (const step of phase.steps) {
      const leaf = step.leaves.find((item) => item.key === key);
      if (leaf) return leaf;
    }
  }
  throw new Error(`Leaf not found: ${key}`);
}

function makeWorkspace(): PaperWorkspaceRecord {
  return {
    id: WORKSPACE_ID,
    title: 'Test Paper Workspace',
    working_dir: '/tmp/test-paper-workspace',
    lineage_kind: 'promoted_bridge',
    title_card_id: TITLE_CARD_ID,
    accepted_bridge_id: 'bridge_1',
    paper_project_id: 'paper_1',
    implementation_project_id: IMPL_ID,
    adopted_workflow_run_id: null,
    shelf_status: 'active',
    created_at: NOW_A,
    updated_at: NOW_B,
  } as unknown as PaperWorkspaceRecord;
}

function makeClosure(input: {
  cycleId: string;
  closureId: string;
  snapshotHash: string;
  disposition: 'positive' | 'negative' | 'inconclusive';
  acceptedProposalId?: string | null;
  acceptedProposalHash?: string | null;
}): PaperImplementationStoredValidationCycleClosureV2 {
  return {
    implementation_project_id: IMPL_ID,
    closure: {
      closure_id: input.closureId,
      validation_cycle_id: input.cycleId,
      closure_snapshot_hash: input.snapshotHash,
      scientific_disposition: input.disposition,
      selected_exit_key: input.disposition === 'positive' ? 'confirm-and-advance' : 'revise-or-abandon',
      accepted_proposal_id: input.acceptedProposalId ?? null,
      accepted_proposal_hash: input.acceptedProposalHash ?? null,
    },
  } as unknown as PaperImplementationStoredValidationCycleClosureV2;
}

function makePacket(input: {
  packetId: string;
  cycleId: string;
  closureId: string;
  closureHash: string;
  packetHash: string;
  gateStatus: 'passed' | 'passed_with_risk';
}): ResultInterpretationPacket {
  return {
    result_interpretation_packet_id: input.packetId,
    implementation_project_id: IMPL_ID,
    validation_cycle_id: input.cycleId,
    closure_id: input.closureId,
    closure_snapshot_hash: input.closureHash,
    packet_content_hash: input.packetHash,
    interpretation_gate_status: input.gateStatus,
  } as unknown as ResultInterpretationPacket;
}

function makeClaim(input: {
  claimId: string;
  packetId: string;
  tracePacketId: string | null;
  boundaryStatus?: ClaimCandidate['boundary_gate_status'];
  claimStrength?: ClaimCandidate['claim_strength'];
}): ClaimCandidate {
  return {
    claim_candidate_id: input.claimId,
    implementation_project_id: IMPL_ID,
    claim_strength: input.claimStrength ?? 'moderate',
    result_interpretation_packet_refs: [{ ref_type: 'result_interpretation_packet', ref_id: input.packetId }],
    claim_trace_packet_id: input.tracePacketId,
    boundary_gate_status: input.boundaryStatus ?? 'allow_moderate',
    boundary: {
      rationale: 'Bounded claim',
      forbidden_overclaims: [],
      hidden_counter_evidence_refs: [],
      required_followup_refs: [],
    },
  } as unknown as ClaimCandidate;
}

function makeClaimTracePacket(input: {
  tracePacketId: string;
  claimId: string;
  citationIds?: string[];
}): ClaimTracePacket {
  return {
    claim_trace_packet_id: input.tracePacketId,
    implementation_project_id: IMPL_ID,
    claim_ref: { ref_type: 'claim_candidate', ref_id: input.claimId },
    lineage: {
      literature: {
        literature_evidence_refs: [],
        source_locator_refs: [],
        citation_candidate_refs: (input.citationIds ?? []).map((id) => ({
          ref_type: 'citation_candidate',
          ref_id: id,
        })),
      },
      experiment: {
        experiment_plan_refs: [],
        work_order_refs: [],
        run_refs: [],
        run_evidence_refs: [],
        result_packet_refs: [],
        metric_refs: [],
      },
      artifact: {
        dataset_refs: [],
        baseline_refs: [],
        code_version_refs: [],
        model_checkpoint_refs: [],
        config_refs: [],
        log_artifact_refs: [],
      },
      decision: {
        validation_cycle_refs: [],
        motive_evolution_decision_refs: [],
        gate_result_refs: [],
        human_decision_refs: [],
        accepted_risk_refs: [],
      },
      internal_interpretation: {
        result_interpretation_refs: [],
        llm_rationale_refs: [],
        board_summary_refs: [],
        non_citable_refs: [],
      },
    },
  } as unknown as ClaimTracePacket;
}

function makeDossier(input: {
  dossierId: string;
  cycleId: string;
  closureId: string;
  closureHash: string;
  packetId: string;
  packetHash?: string | null;
  gateResultId: string;
  traceManifestId: string;
  confirmationId?: string | null;
  extraPacketRefs?: Array<{ ref_type: string; ref_id: string; version_id?: string | null }>;
  extraClosureRefs?: Array<{ validation_cycle_id: string; closure_id: string; closure_snapshot_hash: string }>;
}): ImplementationDossier {
  return {
    dossier_id: input.dossierId,
    implementation_project_id: IMPL_ID,
    dossier_version: 1,
    dossier_status: 'ready_for_writing',
    dossier_trace_status: 'complete',
    source: {
      result_interpretation_packet_refs: [
        {
          ref_type: 'result_interpretation_packet',
          ref_id: input.packetId,
          version_id: input.packetHash === undefined ? `sha256:${input.packetId}` : input.packetHash,
        },
        ...(input.extraPacketRefs ?? []),
      ],
      claim_candidate_refs: [],
      claim_trace_packet_refs: [],
      run_evidence_refs: [],
      validation_cycle_refs: [
        { ref_type: 'validation_cycle', ref_id: input.cycleId },
        ...(input.extraClosureRefs ?? []).map((item) => ({
          ref_type: 'validation_cycle',
          ref_id: item.validation_cycle_id,
        })),
      ],
      trace_manifest_refs: [{ ref_type: 'trace_manifest', ref_id: input.traceManifestId }],
      closed_validation_cycle_snapshot_refs: [
        {
          validation_cycle_id: input.cycleId,
          closure_id: input.closureId,
          closure_snapshot_hash: input.closureHash,
        },
        ...(input.extraClosureRefs ?? []),
      ],
    },
    readiness: {
      readiness_gate_result_id: input.gateResultId,
      human_confirmation_ref: input.confirmationId
        ? { ref_type: 'human_confirmation_record', ref_id: input.confirmationId, title_card_id: TITLE_CARD_ID }
        : null,
      blocker_refs: [],
      warning_refs: [],
      readiness_notes: [],
    },
    readiness_gate_result_id: input.gateResultId,
    trace_manifest_id: input.traceManifestId,
  } as unknown as ImplementationDossier;
}

function makeService(input: {
  cycles: Array<{ validation_cycle_id: string; created_at: string; lifecycle_status?: string }>;
  v2OnlyCycles?: Array<{ validation_cycle_id: string; created_at: string; lifecycle_status: string }>;
  closures: Record<string, PaperImplementationStoredValidationCycleClosureV2>;
  packets: ResultInterpretationPacket[];
  claims: ClaimCandidate[];
  claimTracePackets: ClaimTracePacket[];
  citations?: CitationCandidate[];
  confirmations: HumanConfirmationRecord[];
  dossiers: ImplementationDossier[];
  gateResults?: Record<string, TraceGateResult>;
  ambiguousCommands?: PaperWorkspaceCommandLedgerRecord[];
  withBasePiLeavesDone?: boolean;
  runtimeArtifacts?: PaperImplementationRuntimeArtifactEnvelope[];
  runtimeAdmissions?: PaperImplementationRuntimeAdmissionRecord[];
  motiveDecisions?: Record<string, {
    motive_evolution_decision_id: string;
    confirmation_ref?: { ref_type: string; ref_id: string; title_card_id?: string | null } | null;
    source_motive_refs?: Array<{ ref_type: string; ref_id: string }>;
  }>;
  preparations?: Array<{
    preparation_id: string;
    validation_cycle_id: string;
    confirmation_record_id: string;
    source_kind?: 'human_authored' | 'admitted_experiment_design';
    status?: string;
    updated_at?: string;
    created_at?: string;
  }>;
  openCycleReadinessWatermark?: Record<string, string | Error>;
  scientificInvocationWatermarks?: Record<string, Array<{ artifactId: string; watermarkHash: string }>> | Error;
  onInvocationRepoCall?: (method: string) => void;
  useScalarInvocationWatermarks?: boolean;
  proposalWatermarksByArtifactId?: Record<string, string> | Error;
  runtimeRepoError?: Error;
  onRuntimeRepoCall?: (method: string) => void;
  useCoverageSummaryMethods?: boolean;
}): PaperWorkspaceProjectionService {
  const workspace = makeWorkspace();
  const withBase = input.withBasePiLeavesDone ?? true;
  const workspaceRepo = {
    async listCommandLedgersByWorkspace() {
      return input.ambiguousCommands ?? [];
    },
    async listAmbiguousCommands() {
      return input.ambiguousCommands ?? [];
    },
    async listByTitleCard() {
      return [workspace];
    },
    async findById() {
      return workspace;
    },
  } as unknown as PaperWorkspaceRepository;

  const deps: PaperWorkspaceProjectionDeps = {
    workspaceRepo,
    piMotiveRepo: {
      async listMotiveIdentities() {
        return withBase ? [{ motive_id: 'm_1' }] : [];
      },
      async listMotiveEvidenceBoards() {
        return withBase ? [{ board_id: 'b_1' }] : [];
      },
      ...(input.motiveDecisions
        ? {
            async findMotiveEvolutionDecisionById(_implId: string, decisionId: string) {
              return input.motiveDecisions?.[decisionId] ?? null;
            },
          }
        : {}),
    } as unknown as PaperWorkspaceProjectionDeps['piMotiveRepo'],
    piValidationRepo: {
      async listValidationCycles() {
        return input.cycles;
      },
    } as unknown as PaperWorkspaceProjectionDeps['piValidationRepo'],
    piWorkorderRepo: {
      async listWorkOrders() {
        return withBase ? [{ work_order_id: 'wo_1' }] : [];
      },
      async listHarnessRuns() {
        return withBase ? [{ harness_run_id: 'hr_1' }] : [];
      },
    } as unknown as PaperWorkspaceProjectionDeps['piWorkorderRepo'],
    efAuthRepo: {
      async listByImplementationProject() {
        return withBase ? [{ authorization: { authorization_id: 'a_1', provider: 'local_process', revoked_at: '2026-01-01T00:00:00.000Z' }, usage: { committed_micro_usd: 0, remaining_micro_usd: 0, active_reservation_count: 0 } }] : [];
      },
      async findByExecutionAttempt() {
        return null;
      },
    } as unknown as PaperWorkspaceProjectionDeps['efAuthRepo'],
    piExperimentLineageV2Repo: {
      async listProjectValidationCycles() {
        return { implementation_project_id: IMPL_ID, cycles: input.v2OnlyCycles ?? input.cycles };
      },
      ...(input.preparations
        ? {
            async findValidationCycleExperimentLineage(_implId: string, cycleId: string) {
              const matched = (input.preparations ?? []).filter((p) => p.validation_cycle_id === cycleId);
              return {
                validation_cycle_id: cycleId,
                branches: matched.map((p, idx) => ({
                  branch_id: `br_${idx}_${p.preparation_id}`,
                  branch_key: 'main',
                  current_admitted_revision_id: `rev_${p.preparation_id}`,
                  current_admitted_revision_sequence: 1,
                  status: 'active',
                })),
              };
            },
          }
        : {}),
    } as unknown as PaperWorkspaceProjectionDeps['piExperimentLineageV2Repo'],
    ...(input.preparations
      ? {
          piExperimentSpineV2Repo: {
            async findRevisionBundle(_branchId: string, revisionId: string) {
              const prepId = revisionId.replace(/^rev_/, '');
              return {
                revision: {
                  work_order_revision: {
                    work_order_schema_version: 'v2',
                    preparation_binding: { preparation_id: prepId },
                  },
                },
              };
            },
          } as unknown as PaperWorkspaceProjectionDeps['piExperimentSpineV2Repo'],
        }
      : {}),
    piDossierRepo: {
      async listResultInterpretationPackets() {
        return input.packets;
      },
      async listClaimCandidates() {
        return input.claims;
      },
      async listImplementationDossiers() {
        return input.dossiers;
      },
      async listWritingEntryPackets() {
        return [];
      },
    } as unknown as PaperWorkspaceProjectionDeps['piDossierRepo'],
    piTraceRepo: {
      async listClaimTracePackets() {
        return input.claimTracePackets;
      },
      async listCitationCandidates() {
        return input.citations ?? [];
      },
      async findTraceGateResultById(_implId, gateResultId) {
        return input.gateResults?.[gateResultId] ?? null;
      },
    },
    piHumanConfirmRepo: {
      async listHumanConfirmationRecords() {
        return input.confirmations;
      },
    },
    piClosureV2Repo: {
      async isCycleClosed(cycleId: string) {
        return Boolean(input.closures[cycleId]);
      },
      async withTransaction<T>(
        op: (tx: { findStoredClosureByCycle(id: string): Promise<PaperImplementationStoredValidationCycleClosureV2 | null> }) => Promise<T>,
      ) {
        return op({
          async findStoredClosureByCycle(cycleId) {
            return input.closures[cycleId] ?? null;
          },
        });
      },
    } as unknown as PaperWorkspaceProjectionDeps['piClosureV2Repo'],
    piRuntimeRepo: {
      ...(input.useCoverageSummaryMethods
        ? {
            async listRuntimeArtifactCoverageSummaries() {
              input.onRuntimeRepoCall?.('listRuntimeArtifactCoverageSummaries');
              if (input.runtimeRepoError) throw input.runtimeRepoError;
              return (input.runtimeArtifacts ?? []).map((artifact) => ({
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
                  ref_type: artifact.input_snapshot_ref?.ref_type ?? 'input_snapshot',
                  ref_id: artifact.input_snapshot_ref?.ref_id ?? '',
                  version_id: artifact.input_snapshot_ref?.version_id ?? null,
                },
                source_refs: (artifact.source_refs ?? []).map((item) => ({
                  ref_type: item.ref_type,
                  ref_id: item.ref_id,
                  version_id: item.version_id ?? null,
                })),
                source_hash_bundle_hash: artifact.source_hash_bundle_hash,
                final_artifact_hash: artifact.final_artifact_hash,
                scientific_closure_proposal_watermark_hash:
                  (artifact.artifact_payload?.scientific_closure_proposal as { closure_watermark_hash?: string } | undefined)
                    ?.closure_watermark_hash ?? null,
                execution_mode: artifact.execution_mode,
                run_mode: artifact.run_mode,
                model_profile_id: artifact.model_profile_id,
                model_option_id: artifact.model_option_id,
                provider_call_count: artifact.provider_call_count,
                runtime_status: artifact.runtime_status,
                blocker_codes: artifact.blocker_codes,
                created_at: artifact.created_at,
              }));
            },
            async listAdmissionRecordCoverageSummaries() {
              input.onRuntimeRepoCall?.('listAdmissionRecordCoverageSummaries');
              if (input.runtimeRepoError) throw input.runtimeRepoError;
              return (input.runtimeAdmissions ?? []).map((record) => ({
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
                issue_codes: record.issue_codes,
                created_at: record.created_at,
              }));
            },
          }
        : {}),
      ...(input.proposalWatermarksByArtifactId !== undefined
        ? {
            async listResultAnalysisProposalWatermarks(_implId: string, artifactIds: readonly string[]) {
              input.onRuntimeRepoCall?.('listResultAnalysisProposalWatermarks');
              if (input.proposalWatermarksByArtifactId instanceof Error) {
                throw input.proposalWatermarksByArtifactId;
              }
              const out = new Map<string, string>();
              for (const id of artifactIds) {
                const hash = input.proposalWatermarksByArtifactId?.[id];
                if (hash) out.set(id, hash);
              }
              return out;
            },
          }
        : {}),
      async listRuntimeArtifacts() {
        input.onRuntimeRepoCall?.('listRuntimeArtifacts');
        if (input.runtimeRepoError) throw input.runtimeRepoError;
        return input.runtimeArtifacts ?? [];
      },
      async listAdmissionRecords() {
        input.onRuntimeRepoCall?.('listAdmissionRecords');
        if (input.runtimeRepoError) throw input.runtimeRepoError;
        return input.runtimeAdmissions ?? [];
      },
    },
    ...(input.preparations
      ? {
          experimentPreparationRepo: {
            async find(preparationId: string) {
              const p = (input.preparations ?? []).find((item) => item.preparation_id === preparationId);
              if (!p) return null;
              return {
                preparation_id: p.preparation_id,
                implementation_project_id: IMPL_ID,
                validation_cycle_id: p.validation_cycle_id,
                branch_key: 'main',
                confirmation_record_id: p.confirmation_record_id,
                accepted_at: p.created_at ?? NOW_B,
                preview: {
                  intent: {
                    template_id: 'paper1-clef-tar-order-preservation@v2',
                    source: { kind: p.source_kind ?? 'human_authored' },
                    execution_intent: 'scientific_validation',
                    resources: { execution_flavor: 'local-cpu', timeout_seconds: 600 },
                  },
                  preview_hash: 'sha256:preview_hash',
                  source_hash: 'sha256:source_hash',
                },
              };
            },
          } as unknown as PaperWorkspaceProjectionDeps['experimentPreparationRepo'],
        }
      : {}),
    ...(input.openCycleReadinessWatermark
      ? {
          piCycleReadinessService: {
            async evaluate(cycleId: string) {
              const entry = input.openCycleReadinessWatermark?.[cycleId];
              if (entry instanceof Error) throw entry;
              if (!entry) return null;
              return { watermark: { closure_input_hash: entry } };
            },
          } as unknown as PaperWorkspaceProjectionDeps['piCycleReadinessService'],
        }
      : {}),
    ...(input.scientificInvocationWatermarks || input.onInvocationRepoCall
      ? {
          piScientificInvocationRepo: {
            ...(input.useScalarInvocationWatermarks
              ? {
                  async listCycleArtifactWatermarks(_implId: string, cycleId: string) {
                    input.onInvocationRepoCall?.('listCycleArtifactWatermarks');
                    if (input.scientificInvocationWatermarks instanceof Error) {
                      throw input.scientificInvocationWatermarks;
                    }
                    return (input.scientificInvocationWatermarks?.[cycleId] ?? []).map((entry) => ({
                      final_artifact_id: entry.artifactId,
                      watermark_hash: entry.watermarkHash,
                    }));
                  },
                }
              : {}),
            async listByCycle(_implId: string, cycleId: string) {
              input.onInvocationRepoCall?.('listByCycle');
              if (input.scientificInvocationWatermarks instanceof Error) {
                throw input.scientificInvocationWatermarks;
              }
              return (input.scientificInvocationWatermarks?.[cycleId] ?? []).map((entry, idx) => ({
                receipt_id: `inv_${idx}`,
                watermark_hash: entry.watermarkHash,
                result: {
                  final_runtime_artifact: { runtime_artifact_id: entry.artifactId },
                },
              }));
            },
          } as unknown as PaperWorkspaceProjectionDeps['piScientificInvocationRepo'],
        }
      : {}),
  };

  return new PaperWorkspaceProjectionService(deps);
}

test('T-159 PI-GAP-01: reviewed Cycle A does not mask risky unreviewed Cycle B, surfaces typed PI active_gate, and preserves ambiguous-command precedence', async () => {
  const closureA = makeClosure({
    cycleId: 'vc_a',
    closureId: 'cl_a',
    snapshotHash: 'sha256:cl_a',
    disposition: 'negative',
  });
  const closureB = makeClosure({
    cycleId: 'vc_b',
    closureId: 'cl_b',
    snapshotHash: 'sha256:cl_b',
    disposition: 'negative',
  });
  const confirmA: HumanConfirmationRecord = {
    confirmation_record_id: 'conf_a',
    implementation_project_id: IMPL_ID,
    confirmation_scope: 'dossier_export',
    target_refs: [{ ref_type: 'implementation_dossier', ref_id: 'dossier_a', title_card_id: TITLE_CARD_ID }],
    reviewed_sources: [
      { source_ref: { ref_type: 'result_interpretation_packet', ref_id: 'pkt_a' }, source_hash: 'sha256:pkt_a' },
      { source_ref: { ref_type: 'validation_cycle_closure', ref_id: 'cl_a' }, source_hash: 'sha256:cl_a' },
    ],
    gate_result_refs: [],
    rationale: 'Reviewed Cycle A',
    confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'human_1',
    status: 'active',
    consumed_at: NOW_A,
    consumed_by_ref: { ref_type: 'implementation_dossier', ref_id: 'dossier_a', title_card_id: TITLE_CARD_ID },
    created_at: NOW_A,
  };

  const baseFixture = {
    cycles: [
      { validation_cycle_id: 'vc_a', created_at: NOW_A },
      { validation_cycle_id: 'vc_b', created_at: NOW_B },
    ],
    closures: { vc_a: closureA, vc_b: closureB },
    packets: [
      makePacket({ packetId: 'pkt_a', cycleId: 'vc_a', closureId: 'cl_a', closureHash: 'sha256:cl_a', packetHash: 'sha256:pkt_a', gateStatus: 'passed_with_risk' }),
      makePacket({ packetId: 'pkt_b', cycleId: 'vc_b', closureId: 'cl_b', closureHash: 'sha256:cl_b', packetHash: 'sha256:pkt_b', gateStatus: 'passed' }),
    ],
    claims: [
      makeClaim({ claimId: 'claim_a', packetId: 'pkt_a', tracePacketId: 'ctp_a' }),
    ],
    claimTracePackets: [
      makeClaimTracePacket({ tracePacketId: 'ctp_a', claimId: 'claim_a' }),
    ],
    confirmations: [confirmA],
    dossiers: [
      makeDossier({
        dossierId: 'dossier_a',
        cycleId: 'vc_a',
        closureId: 'cl_a',
        closureHash: 'sha256:cl_a',
        packetId: 'pkt_a',
        gateResultId: 'gate_a',
        traceManifestId: 'tm_a',
        confirmationId: 'conf_a',
      }),
    ],
    gateResults: {
      gate_a: {
        gate_result_id: 'gate_a',
        implementation_project_id: IMPL_ID,
        trace_manifest_id: 'tm_a',
        gate_status: 'passed' as const,
        trace_status: 'complete' as const,
        blocker_codes: [],
        repair_queue_item_refs: [],
        created_at: NOW_A,
      },
    },
  };

  const service = makeService(baseFixture);
  const projection = await service.projectWorkspace(makeWorkspace());

  assert.equal(findLeaf(projection, 'pi_negative_result_review').status, 'waiting_human');
  assert.equal(findLeaf(projection, 'pi_dossier_ready_gate').status, 'todo');
  assert.equal(projection.active_gate.gate_kind, 'pi_negative_result_review');
  assert.equal(projection.active_gate.validation_cycle_id, 'vc_b');
  assert.equal(projection.active_gate.closure_id, 'cl_b');
  assert.equal(projection.active_gate.scientific_disposition, 'negative');
  assert.deepEqual(projection.active_gate.risky_result_packet_ids, ['pkt_b']);
  const piPhase = projection.phases.find((phase) => phase.key === 'paper_implementation');
  assert.equal(piPhase?.status, 'waiting_human');

  // Ambiguous command retains top precedence over PI review active_gate
  const ambiguousService = makeService({
    ...baseFixture,
    ambiguousCommands: [{ id: 'cmd_ambig_1' } as unknown as PaperWorkspaceCommandLedgerRecord],
  });
  const ambiguousProj = await ambiguousService.projectWorkspace(makeWorkspace());
  assert.equal(ambiguousProj.active_gate.gate_kind, 'ambiguous_command_reconcile');
  assert.equal(findLeaf(ambiguousProj, 'pi_negative_result_review').status, 'waiting_human');
});

test('T-159 PI-GAP-01/02: clean Cycle B clears negative review without dummy confirmation, derives pi_claim_trace_pack from exact ClaimTracePackets, and does not let ready dossier override incomplete leaves', async () => {
  const closureA = makeClosure({
    cycleId: 'vc_a',
    closureId: 'cl_a',
    snapshotHash: 'sha256:cl_a',
    disposition: 'negative',
  });
  const closureB = makeClosure({
    cycleId: 'vc_b',
    closureId: 'cl_b',
    snapshotHash: 'sha256:cl_b',
    disposition: 'positive',
  });

  // (1) Clean Cycle B with empirical-only claim + exact ClaimTracePacket and ZERO CitationCandidates
  const empiricalOnlyService = makeService({
    cycles: [
      { validation_cycle_id: 'vc_a', created_at: NOW_A },
      { validation_cycle_id: 'vc_b', created_at: NOW_B },
    ],
    closures: { vc_a: closureA, vc_b: closureB },
    packets: [
      makePacket({ packetId: 'pkt_a', cycleId: 'vc_a', closureId: 'cl_a', closureHash: 'sha256:cl_a', packetHash: 'sha256:pkt_a', gateStatus: 'passed_with_risk' }),
      makePacket({ packetId: 'pkt_b', cycleId: 'vc_b', closureId: 'cl_b', closureHash: 'sha256:cl_b', packetHash: 'sha256:pkt_b', gateStatus: 'passed' }),
    ],
    claims: [
      makeClaim({ claimId: 'claim_b', packetId: 'pkt_b', tracePacketId: 'ctp_b' }),
    ],
    claimTracePackets: [
      makeClaimTracePacket({ tracePacketId: 'ctp_b', claimId: 'claim_b', citationIds: [] }),
    ],
    citations: [],
    confirmations: [],
    dossiers: [
      makeDossier({
        dossierId: 'dossier_a',
        cycleId: 'vc_a',
        closureId: 'cl_a',
        closureHash: 'sha256:cl_a',
        packetId: 'pkt_a',
        gateResultId: 'gate_a',
        traceManifestId: 'tm_a',
      }),
    ],
    gateResults: {
      gate_a: {
        gate_result_id: 'gate_a',
        implementation_project_id: IMPL_ID,
        trace_manifest_id: 'tm_a',
        gate_status: 'passed' as const,
        trace_status: 'complete' as const,
        blocker_codes: [],
        repair_queue_item_refs: [],
        created_at: NOW_A,
      },
    },
  });

  const projEmpirical = await empiricalOnlyService.projectWorkspace(makeWorkspace());
  assert.equal(findLeaf(projEmpirical, 'pi_negative_result_review').status, 'done');
  assert.equal(projEmpirical.active_gate.gate_kind, 'none');
  assert.equal(findLeaf(projEmpirical, 'pi_claim_trace_pack').status, 'done');
  assert.match(findLeaf(projEmpirical, 'pi_claim_trace_pack').detail ?? '', /纯实证主张/);
  assert.equal(findLeaf(projEmpirical, 'pi_dossier_ready_gate').status, 'todo');
  assert.equal(
    projEmpirical.phases.find((phase) => phase.key === 'paper_implementation')?.status,
    'active',
  );

  // (2) Ready dossier on Cycle B with an incomplete PI leaf (no motive/board) MUST NOT mark paper_implementation done
  const incompleteLeavesService = makeService({
    withBasePiLeavesDone: false,
    cycles: [{ validation_cycle_id: 'vc_b', created_at: NOW_B }],
    closures: { vc_b: closureB },
    packets: [
      makePacket({ packetId: 'pkt_b', cycleId: 'vc_b', closureId: 'cl_b', closureHash: 'sha256:cl_b', packetHash: 'sha256:pkt_b', gateStatus: 'passed' }),
    ],
    claims: [
      makeClaim({ claimId: 'claim_b', packetId: 'pkt_b', tracePacketId: 'ctp_b' }),
    ],
    claimTracePackets: [
      makeClaimTracePacket({ tracePacketId: 'ctp_b', claimId: 'claim_b', citationIds: ['cit_1'] }),
    ],
    citations: [
      { citation_candidate_id: 'cit_1' } as unknown as CitationCandidate,
    ],
    confirmations: [],
    dossiers: [
      makeDossier({
        dossierId: 'dossier_b',
        cycleId: 'vc_b',
        closureId: 'cl_b',
        closureHash: 'sha256:cl_b',
        packetId: 'pkt_b',
        gateResultId: 'gate_b',
        traceManifestId: 'tm_b',
      }),
    ],
    gateResults: {
      gate_b: {
        gate_result_id: 'gate_b',
        implementation_project_id: IMPL_ID,
        trace_manifest_id: 'tm_b',
        gate_status: 'passed',
        trace_status: 'complete',
        blocker_codes: [],
        repair_queue_item_refs: [],
        created_at: NOW_B,
      },
    },
  });

  const projIncomplete = await incompleteLeavesService.projectWorkspace(makeWorkspace());
  assert.equal(findLeaf(projIncomplete, 'pi_dossier_ready_gate').status, 'done');
  assert.equal(findLeaf(projIncomplete, 'pi_claim_trace_pack').status, 'done');
  assert.match(findLeaf(projIncomplete, 'pi_claim_trace_pack').detail ?? '', /关联 1 条引用候选/);
  const piPhaseIncomplete = projIncomplete.phases.find((phase) => phase.key === 'paper_implementation');
  assert.equal(piPhaseIncomplete?.status, 'active');
  assert.notEqual(piPhaseIncomplete?.status_tag, '已收口');
});

function makeRuntimeArtifact(input: {
  id: string;
  slotId: string;
  scope: 'role' | 'final';
  status: 'passed' | 'blocked' | 'failed_runtime';
  targetRefType: string;
  targetRefId: string;
  sourceHash: string;
  finalHash: string | null;
  executionMode?: 'mocked_llm' | 'codex_assisted' | 'provider_llm';
  runMode?: 'mock' | 'dry_run' | 'product' | 'replay';
  createdAt?: string;
  sourceRefs?: Array<{ ref_type: string; ref_id: string }>;
  inputSnapshotRefId?: string;
  scientificProposalWatermarkHash?: string | null;
}): PaperImplementationRuntimeArtifactEnvelope {
  return {
    runtime_artifact_id: input.id,
    artifact_identity_hash: `identity_${input.id}`,
    implementation_project_id: IMPL_ID,
    slot_id: input.slotId,
    artifact_scope: input.scope,
    target_ref: { ref_type: input.targetRefType, ref_id: input.targetRefId },
    input_snapshot_ref: { ref_type: 'input_snapshot', ref_id: input.inputSnapshotRefId ?? `snap_${input.id}` },
    source_refs: input.sourceRefs ?? [],
    source_hash_bundle_hash: input.sourceHash,
    final_artifact_hash: input.finalHash,
    artifact_payload: input.scientificProposalWatermarkHash
      ? {
          scientific_closure_proposal: {
            closure_watermark_hash: input.scientificProposalWatermarkHash,
          },
        }
      : {},
    execution_mode: input.executionMode ?? 'provider_llm',
    run_mode: input.runMode ?? 'product',
    model_profile_id: 'profile_1',
    model_option_id: 'option_1',
    provider_call_count: (input.executionMode ?? 'provider_llm') === 'provider_llm' ? 1 : 0,
    runtime_status: input.status,
    blocker_codes: input.status === 'blocked' ? ['REVIEW_BLOCKER'] : [],
    created_at: input.createdAt ?? NOW_B,
  } as unknown as PaperImplementationRuntimeArtifactEnvelope;
}

function makeRuntimeAdmission(input: {
  id: string;
  artifact: PaperImplementationRuntimeArtifactEnvelope;
  scope?: 'role' | 'final';
  status?: 'admitted' | 'rejected';
  observedSourceHash?: string;
  admittedHash?: string | null;
  issueCodes?: string[];
}): PaperImplementationRuntimeAdmissionRecord {
  const scope = input.scope ?? input.artifact.artifact_scope;
  const status = input.status ?? 'admitted';
  return {
    admission_record_id: input.id,
    implementation_project_id: IMPL_ID,
    slot_id: input.artifact.slot_id,
    admission_scope: scope,
    runtime_artifact_id: input.artifact.runtime_artifact_id,
    runtime_artifact_hash: input.artifact.artifact_identity_hash,
    target_ref: input.artifact.target_ref,
    expected_source_hash_bundle_hash: input.artifact.source_hash_bundle_hash,
    observed_source_hash_bundle_hash: input.observedSourceHash ?? input.artifact.source_hash_bundle_hash,
    expected_final_artifact_hash: input.artifact.final_artifact_hash,
    admitted_artifact_hash:
      input.admittedHash !== undefined ? input.admittedHash : input.artifact.final_artifact_hash,
    admission_status: status,
    issue_codes: input.issueCodes ?? [],
    created_at: NOW_B,
  } as unknown as PaperImplementationRuntimeAdmissionRecord;
}

test('T-159 PI-GAP-11 (V-pirf-slot-visibility): exposes read-only manifest slot coverage alongside 17 PI leaves, distinguishing passed/blocked/not_run, role vs final, hash mismatch, fixture vs provider, and Human/low-risk dispositions', async () => {
  const closureP513 = makeClosure({
    cycleId: 'vc_p513',
    closureId: 'cl_p513',
    snapshotHash: 'sha256:cl_p513',
    disposition: 'positive',
    acceptedProposalId: 'art_ra_final_pass',
    acceptedProposalHash: 'sha256:ra_final_pass',
  });

  // P513-shaped result_analysis: 1 role admission + 1 admitted blocked final + 1 admitted passed final
  const raRole = makeRuntimeArtifact({
    id: 'art_ra_role',
    slotId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
    scope: 'role',
    status: 'passed',
    targetRefType: 'validation_cycle',
    targetRefId: 'vc_p513',
    sourceHash: 'sha256:src_ra',
    finalHash: null,
    createdAt: '2026-12-05T00:01:00.000Z',
  });
  const raBlockedFinal = makeRuntimeArtifact({
    id: 'art_ra_blocked',
    slotId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
    scope: 'final',
    status: 'blocked',
    targetRefType: 'validation_cycle',
    targetRefId: 'vc_p513',
    sourceHash: 'sha256:src_ra',
    finalHash: 'sha256:ra_blocked',
    createdAt: '2026-12-05T00:02:00.000Z',
  });
  const raPassedFinal = makeRuntimeArtifact({
    id: 'art_ra_final_pass',
    slotId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
    scope: 'final',
    status: 'passed',
    targetRefType: 'validation_cycle',
    targetRefId: 'vc_p513',
    sourceHash: 'sha256:src_ra',
    finalHash: 'sha256:ra_final_pass',
    executionMode: 'provider_llm',
    runMode: 'product',
    createdAt: '2026-12-05T00:03:00.000Z',
  });

  // Claim boundary debate: ONLY an admitted blocked final artifact -> must be blocked_or_rejected (NOT passed!)
  const claimBlockedFinal = makeRuntimeArtifact({
    id: 'art_cb_blocked',
    slotId: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID,
    scope: 'final',
    status: 'blocked',
    targetRefType: 'claim_candidate',
    targetRefId: 'claim_1',
    sourceHash: 'sha256:src_cb',
    finalHash: 'sha256:cb_blocked',
    executionMode: 'provider_llm',
    runMode: 'product',
  });

  // Dossier readiness audit: admitted final passed via fixture (mocked_llm) -> passed with provenance='fixture'
  const dossierFixtureFinal = makeRuntimeArtifact({
    id: 'art_dr_fixture',
    slotId: PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID,
    scope: 'final',
    status: 'passed',
    targetRefType: 'implementation_dossier',
    targetRefId: 'dossier_1',
    sourceHash: 'sha256:src_dr',
    finalHash: 'sha256:dr_final',
    executionMode: 'mocked_llm',
    runMode: 'mock',
  });

  // Trace integrity debate: source hash mismatch in admission -> blocked_or_rejected!
  const traceHashMismatchFinal = makeRuntimeArtifact({
    id: 'art_ti_mismatch',
    slotId: PAPER_IMPLEMENTATION_TRACE_INTEGRITY_BOUNDARY_DEBATE_SLOT_ID,
    scope: 'final',
    status: 'passed',
    targetRefType: 'implementation_project',
    targetRefId: IMPL_ID,
    sourceHash: 'sha256:src_ti_actual',
    finalHash: 'sha256:ti_final',
  });

  const service = makeService({
    cycles: [{ validation_cycle_id: 'vc_p513', created_at: NOW_B }],
    closures: { vc_p513: closureP513 },
    packets: [
      makePacket({
        packetId: 'pkt_p513',
        cycleId: 'vc_p513',
        closureId: 'cl_p513',
        closureHash: 'sha256:cl_p513',
        packetHash: 'sha256:pkt_p513',
        gateStatus: 'passed_with_risk',
      }),
    ],
    claims: [makeClaim({ claimId: 'claim_1', packetId: 'pkt_p513', tracePacketId: 'ctp_1' })],
    claimTracePackets: [makeClaimTracePacket({ tracePacketId: 'ctp_1', claimId: 'claim_1' })],
    confirmations: [],
    dossiers: [
      makeDossier({
        dossierId: 'dossier_1',
        cycleId: 'vc_p513',
        closureId: 'cl_p513',
        closureHash: 'sha256:cl_p513',
        packetId: 'pkt_p513',
        gateResultId: 'gate_1',
        traceManifestId: 'tm_1',
      }),
    ],
    gateResults: {
      gate_1: {
        gate_result_id: 'gate_1',
        implementation_project_id: IMPL_ID,
        trace_manifest_id: 'tm_1',
        gate_status: 'passed',
        trace_status: 'complete',
        blocker_codes: [],
        repair_queue_item_refs: [],
        created_at: NOW_B,
      },
    },
    runtimeArtifacts: [
      raRole,
      raBlockedFinal,
      raPassedFinal,
      claimBlockedFinal,
      dossierFixtureFinal,
      traceHashMismatchFinal,
    ],
    runtimeAdmissions: [
      makeRuntimeAdmission({ id: 'adm_ra_role', artifact: raRole, scope: 'role', status: 'admitted' }),
      makeRuntimeAdmission({ id: 'adm_ra_blocked', artifact: raBlockedFinal, scope: 'final', status: 'admitted' }),
      makeRuntimeAdmission({ id: 'adm_ra_pass', artifact: raPassedFinal, scope: 'final', status: 'admitted' }),
      makeRuntimeAdmission({ id: 'adm_cb_blocked', artifact: claimBlockedFinal, scope: 'final', status: 'admitted' }),
      makeRuntimeAdmission({ id: 'adm_dr_fixture', artifact: dossierFixtureFinal, scope: 'final', status: 'admitted' }),
      makeRuntimeAdmission({
        id: 'adm_ti_mismatch',
        artifact: traceHashMismatchFinal,
        scope: 'final',
        status: 'admitted',
        observedSourceHash: 'sha256:src_ti_stale',
      }),
    ],
  });

  const proj = await service.projectWorkspace(makeWorkspace());
  // Domain leaves remain unchanged (17 PI leaves, 52 total)
  assert.equal(proj.total_leaf_count, 52);
  assert.equal(
    proj.phases.find((phase) => phase.key === 'paper_implementation')?.total_count,
    17,
  );

  const coverage = proj.runtime_slot_coverage;
  assert.ok(coverage);
  assert.equal(coverage.manifest_slot_count, PAPER_IMPLEMENTATION_SLOT_MANIFEST_BINDINGS.length);
  assert.equal(coverage.slots.length, PAPER_IMPLEMENTATION_SLOT_MANIFEST_BINDINGS.length);
  assert.equal(coverage.passed_count, 2);
  assert.equal(coverage.passed_provider_count, 1);
  assert.equal(coverage.passed_fixture_count, 1);
  assert.equal(coverage.blocked_or_rejected_count, 2);

  const bySlot = new Map(coverage.slots.map((item) => [item.slot_id, item]));
  const raSlot = bySlot.get(PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID)!;
  assert.equal(raSlot.status, 'passed');
  assert.equal(raSlot.execution_provenance, 'provider');
  assert.equal(raSlot.admitted_final_artifact_id, 'art_ra_final_pass');
  assert.equal(raSlot.final_artifact_hash, 'sha256:ra_final_pass');

  const cbSlot = bySlot.get(PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID)!;
  assert.equal(cbSlot.status, 'blocked_or_rejected');
  assert.equal(cbSlot.admitted_final_artifact_id, null);

  const drSlot = bySlot.get(PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID)!;
  assert.equal(drSlot.status, 'passed');
  assert.equal(drSlot.execution_provenance, 'fixture');

  const tiSlot = bySlot.get(PAPER_IMPLEMENTATION_TRACE_INTEGRITY_BOUNDARY_DEBATE_SLOT_ID)!;
  assert.equal(tiSlot.status, 'blocked_or_rejected');
  assert.ok(tiSlot.issue_codes.includes('RUNTIME_ADMISSION_HASH_MISMATCH'));

  // Clean positive Cycle B distinguishes low_risk_deterministic dispositions and excludes Cycle A artifacts
  const cleanCycleB = makeClosure({
    cycleId: 'vc_b',
    closureId: 'cl_b',
    snapshotHash: 'sha256:cl_b',
    disposition: 'positive',
  });
  const oldCycleARa = makeRuntimeArtifact({
    id: 'art_ra_old_a',
    slotId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
    scope: 'final',
    status: 'passed',
    targetRefType: 'validation_cycle',
    targetRefId: 'vc_a',
    sourceHash: 'sha256:src_old_a',
    finalHash: 'sha256:ra_old_a',
  });
  const cleanService = makeService({
    cycles: [
      { validation_cycle_id: 'vc_a', created_at: NOW_A },
      { validation_cycle_id: 'vc_b', created_at: NOW_B },
    ],
    closures: { vc_b: cleanCycleB },
    packets: [
      makePacket({
        packetId: 'pkt_b',
        cycleId: 'vc_b',
        closureId: 'cl_b',
        closureHash: 'sha256:cl_b',
        packetHash: 'sha256:pkt_b',
        gateStatus: 'passed',
      }),
    ],
    claims: [makeClaim({ claimId: 'claim_b', packetId: 'pkt_b', tracePacketId: 'ctp_b' })],
    claimTracePackets: [makeClaimTracePacket({ tracePacketId: 'ctp_b', claimId: 'claim_b' })],
    confirmations: [],
    dossiers: [
      makeDossier({
        dossierId: 'dossier_b',
        cycleId: 'vc_b',
        closureId: 'cl_b',
        closureHash: 'sha256:cl_b',
        packetId: 'pkt_b',
        gateResultId: 'gate_b',
        traceManifestId: 'tm_b',
      }),
    ],
    gateResults: {
      gate_b: {
        gate_result_id: 'gate_b',
        implementation_project_id: IMPL_ID,
        trace_manifest_id: 'tm_b',
        gate_status: 'passed',
        trace_status: 'complete',
        blocker_codes: [],
        repair_queue_item_refs: [],
        created_at: NOW_B,
      },
    },
    runtimeArtifacts: [oldCycleARa],
    runtimeAdmissions: [
      makeRuntimeAdmission({ id: 'adm_ra_old_a', artifact: oldCycleARa, scope: 'final', status: 'admitted' }),
    ],
  });
  const cleanProj = await cleanService.projectWorkspace(makeWorkspace());
  const cleanBySlot = new Map(cleanProj.runtime_slot_coverage!.slots.map((item) => [item.slot_id, item]));
  assert.equal(cleanBySlot.get(PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID)?.status, 'not_run');
  assert.equal(cleanBySlot.get(PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID)?.other_target_artifact_count, 1);
  assert.equal(cleanBySlot.get(PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID)?.status, 'human_or_low_risk_disposition');
  assert.equal(cleanBySlot.get(PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID)?.disposition_kind, 'low_risk_deterministic');
  assert.equal(cleanBySlot.get(PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID)?.status, 'human_or_low_risk_disposition');
  assert.equal(cleanBySlot.get(PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID)?.disposition_kind, 'low_risk_deterministic');
});

test('T-159 review P2 #3/#4/#5/#6: multi-cycle risky dossier blocks ready gate, aborted/superseded cycle does not hide active cycle, legacy packets are excluded on v2-closed cycle, and foreign-title confirmation does not clear active_gate', async () => {
  const closureA = makeClosure({
    cycleId: 'vc_a',
    closureId: 'cl_a',
    snapshotHash: 'sha256:cl_a',
    disposition: 'negative',
  });
  const closureB = makeClosure({
    cycleId: 'vc_b',
    closureId: 'cl_b',
    snapshotHash: 'sha256:cl_b',
    disposition: 'positive',
  });

  // (#3 + #4 + #5) Cycle A0 is an older orphaned `admitted` cycle (P513-shaped),
  // Cycle B is positive/closed, Cycle C is newer but aborted,
  // legacy passed_with_risk packet on vc_b lacks v2 closure binding, and dossier_ab combines clean B + unreviewed negative A.
  const multiCycleService = makeService({
    cycles: [
      { validation_cycle_id: 'vc_a0_orphaned', created_at: '2026-11-30T00:00:00.000Z', lifecycle_status: 'admitted' },
      { validation_cycle_id: 'vc_a', created_at: NOW_A, lifecycle_status: 'completed' },
      { validation_cycle_id: 'vc_b', created_at: NOW_B, lifecycle_status: 'completed' },
      { validation_cycle_id: 'vc_c_aborted', created_at: '2026-12-06T00:00:00.000Z', lifecycle_status: 'aborted' },
    ],
    closures: { vc_a: closureA, vc_b: closureB },
    packets: [
      makePacket({ packetId: 'pkt_a', cycleId: 'vc_a', closureId: 'cl_a', closureHash: 'sha256:cl_a', packetHash: 'sha256:pkt_a', gateStatus: 'passed' }),
      makePacket({ packetId: 'pkt_b', cycleId: 'vc_b', closureId: 'cl_b', closureHash: 'sha256:cl_b', packetHash: 'sha256:pkt_b', gateStatus: 'passed' }),
      {
        result_interpretation_packet_id: 'pkt_b_legacy',
        implementation_project_id: IMPL_ID,
        validation_cycle_id: 'vc_b',
        closure_id: null,
        closure_snapshot_hash: null,
        packet_content_hash: null,
        interpretation_gate_status: 'passed_with_risk',
      } as unknown as ResultInterpretationPacket,
    ],
    claims: [makeClaim({ claimId: 'claim_b', packetId: 'pkt_b', tracePacketId: 'ctp_b' })],
    claimTracePackets: [makeClaimTracePacket({ tracePacketId: 'ctp_b', claimId: 'claim_b' })],
    confirmations: [],
    dossiers: [
      makeDossier({
        dossierId: 'dossier_ab',
        cycleId: 'vc_b',
        closureId: 'cl_b',
        closureHash: 'sha256:cl_b',
        packetId: 'pkt_b',
        packetHash: 'sha256:pkt_b',
        gateResultId: 'gate_ab',
        traceManifestId: 'tm_ab',
        extraPacketRefs: [{ ref_type: 'result_interpretation_packet', ref_id: 'pkt_a', version_id: 'sha256:pkt_a' }],
        extraClosureRefs: [{ validation_cycle_id: 'vc_a', closure_id: 'cl_a', closure_snapshot_hash: 'sha256:cl_a' }],
      }),
    ],
    gateResults: {
      gate_ab: {
        gate_result_id: 'gate_ab',
        implementation_project_id: IMPL_ID,
        trace_manifest_id: 'tm_ab',
        gate_status: 'passed',
        trace_status: 'complete',
        blocker_codes: [],
        repair_queue_item_refs: [],
        created_at: NOW_B,
      },
    },
  });

  const proj = await multiCycleService.projectWorkspace(makeWorkspace());
  // #4: aborted vc_c_aborted did NOT hide vc_b
  assert.equal(proj.runtime_slot_coverage?.selected_validation_cycle_id, 'vc_b');
  // #5: legacy passed_with_risk packet on vc_b was excluded because vc_b has v2 closure
  assert.equal(findLeaf(proj, 'pi_negative_result_review').status, 'done');
  assert.equal(proj.active_gate.gate_kind, 'none');
  // #3: dossier_ab freezes unreviewed negative Cycle A -> pi_dossier_ready_gate must be waiting_human (NOT done)
  //     and dossier_readiness_prep slot must NOT claim low_risk_deterministic
  assert.equal(findLeaf(proj, 'pi_dossier_ready_gate').status, 'waiting_human');
  const dossierSlot = proj.runtime_slot_coverage!.slots.find(
    (item) => item.slot_id === PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID,
  )!;
  assert.equal(dossierSlot.status, 'not_run');
  assert.equal(dossierSlot.disposition_kind, 'none');

  // (#6) Unconsumed dossier_export confirmation targeting a foreign title_card_id or empty ref_id must NOT clear active_gate
  const foreignConfirm: HumanConfirmationRecord = {
    confirmation_record_id: 'conf_foreign',
    implementation_project_id: IMPL_ID,
    confirmation_scope: 'dossier_export',
    target_refs: [{ ref_type: 'implementation_dossier', ref_id: 'dossier_a', title_card_id: 'tc_foreign' }],
    reviewed_sources: [
      { source_ref: { ref_type: 'result_interpretation_packet', ref_id: 'pkt_a' }, source_hash: 'sha256:pkt_a' },
      { source_ref: { ref_type: 'validation_cycle_closure', ref_id: 'cl_a' }, source_hash: 'sha256:cl_a' },
    ],
    gate_result_refs: [],
    rationale: 'Foreign title card',
    confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'human_1',
    status: 'active',
    created_at: NOW_A,
  };
  const foreignConfirmService = makeService({
    cycles: [{ validation_cycle_id: 'vc_a', created_at: NOW_A, lifecycle_status: 'completed' }],
    closures: { vc_a: closureA },
    packets: [
      makePacket({ packetId: 'pkt_a', cycleId: 'vc_a', closureId: 'cl_a', closureHash: 'sha256:cl_a', packetHash: 'sha256:pkt_a', gateStatus: 'passed_with_risk' }),
    ],
    claims: [],
    claimTracePackets: [],
    confirmations: [foreignConfirm],
    dossiers: [],
  });
  const foreignProj = await foreignConfirmService.projectWorkspace(makeWorkspace());
  assert.equal(findLeaf(foreignProj, 'pi_negative_result_review').status, 'waiting_human');
  assert.equal(foreignProj.active_gate.gate_kind, 'pi_negative_result_review');
});

test('T-159 review P2 #7/#8/#9/#10: strict claim/dossier scope (no empty wildcard), open-cycle stale watermark, strict Human dispositions, and dry_run provenance', async () => {
  const staleHash = `sha256:${'1'.repeat(64)}`;
  const freshHash = `sha256:${'2'.repeat(64)}`;

  // Cycle B is open (no closure yet, 0 claims, 0 dossiers). Cycle A has old claim/dossier and old passed artifacts.
  const oldClaimArt = makeRuntimeArtifact({
    id: 'art_cb_old_a',
    slotId: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID,
    scope: 'final',
    status: 'passed',
    targetRefType: 'claim_candidate',
    targetRefId: 'claim_a',
    sourceHash: 'sha256:src_cb_a',
    finalHash: 'sha256:cb_a',
  });
  const preMatDossierArt = makeRuntimeArtifact({
    id: 'art_dr_pre_b',
    slotId: PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID,
    scope: 'final',
    status: 'passed',
    targetRefType: 'implementation_dossier',
    targetRefId: 'dossier_b_draft',
    sourceHash: 'sha256:src_dr_b',
    finalHash: 'sha256:dr_b',
    executionMode: 'provider_llm',
    runMode: 'dry_run',
    sourceRefs: [{ ref_type: 'validation_cycle', ref_id: 'vc_b' }],
  });
  const staleOpenRaArt = makeRuntimeArtifact({
    id: 'art_ra_stale_b',
    slotId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
    scope: 'final',
    status: 'passed',
    targetRefType: 'validation_cycle',
    targetRefId: 'vc_b',
    sourceHash: 'sha256:src_ra_b',
    finalHash: 'sha256:ra_b',
    inputSnapshotRefId: `vc_b.scientific.${staleHash}`,
  });
  const codexDryRunTraceArt = makeRuntimeArtifact({
    id: 'art_ti_codex_dry',
    slotId: PAPER_IMPLEMENTATION_TRACE_INTEGRITY_BOUNDARY_DEBATE_SLOT_ID,
    scope: 'final',
    status: 'passed',
    targetRefType: 'implementation_project',
    targetRefId: IMPL_ID,
    sourceHash: 'sha256:src_ti',
    finalHash: 'sha256:ti_codex',
    executionMode: 'codex_assisted',
    runMode: 'dry_run',
  });

  // Unconsumed/mismatched motive & experiment confirmations must NOT qualify as human_confirmed
  const unconsumedMotiveConfirm: HumanConfirmationRecord = {
    confirmation_record_id: 'conf_motive_unconsumed',
    implementation_project_id: IMPL_ID,
    confirmation_scope: 'motive_evolution_decision',
    target_refs: [{ ref_type: 'core_motive', ref_id: 'm_1' }],
    reviewed_sources: [],
    gate_result_refs: [],
    rationale: 'Not consumed yet',
    confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'human_1',
    status: 'active',
    created_at: NOW_B,
  };
  const wrongPrepConfirm: HumanConfirmationRecord = {
    confirmation_record_id: 'conf_prep_b',
    implementation_project_id: IMPL_ID,
    confirmation_scope: 'work_order_admission',
    target_refs: [{ ref_type: 'validation_cycle', ref_id: 'vc_a' }], // wrong cycle!
    reviewed_sources: [],
    gate_result_refs: [],
    rationale: 'Wrong cycle target',
    confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'human_1',
    status: 'active',
    consumed_at: NOW_B,
    consumed_by_ref: { ref_type: 'experiment_preparation', ref_id: 'prep_b' },
    created_at: NOW_B,
  };

  const openCycleService = makeService({
    cycles: [
      { validation_cycle_id: 'vc_a', created_at: NOW_A, lifecycle_status: 'completed' },
      { validation_cycle_id: 'vc_b', created_at: NOW_B, lifecycle_status: 'running' },
    ],
    closures: {},
    packets: [
      makePacket({ packetId: 'pkt_a', cycleId: 'vc_a', closureId: 'cl_a', closureHash: 'sha256:cl_a', packetHash: 'sha256:pkt_a', gateStatus: 'passed' }),
    ],
    claims: [makeClaim({ claimId: 'claim_a', packetId: 'pkt_a', tracePacketId: 'ctp_a' })],
    claimTracePackets: [makeClaimTracePacket({ tracePacketId: 'ctp_a', claimId: 'claim_a' })],
    confirmations: [unconsumedMotiveConfirm, wrongPrepConfirm],
    dossiers: [
      makeDossier({
        dossierId: 'dossier_a',
        cycleId: 'vc_a',
        closureId: 'cl_a',
        closureHash: 'sha256:cl_a',
        packetId: 'pkt_a',
        gateResultId: 'gate_a',
        traceManifestId: 'tm_a',
      }),
    ],
    preparations: [
      { preparation_id: 'prep_b', validation_cycle_id: 'vc_b', confirmation_record_id: 'conf_prep_b', source_kind: 'human_authored' },
    ],
    openCycleReadinessWatermark: { vc_b: freshHash },
    runtimeArtifacts: [oldClaimArt, preMatDossierArt, staleOpenRaArt, codexDryRunTraceArt],
    runtimeAdmissions: [
      makeRuntimeAdmission({ id: 'adm_cb_a', artifact: oldClaimArt }),
      makeRuntimeAdmission({ id: 'adm_dr_b', artifact: preMatDossierArt }),
      makeRuntimeAdmission({ id: 'adm_ra_b', artifact: staleOpenRaArt }),
      makeRuntimeAdmission({ id: 'adm_ti_codex', artifact: codexDryRunTraceArt }),
    ],
  });

  const openProj = await openCycleService.projectWorkspace(makeWorkspace());
  const bySlot = new Map(openProj.runtime_slot_coverage!.slots.map((item) => [item.slot_id, item]));

  // #7: old Cycle A claim artifact is NOT treated as active when Cycle B has 0 claims
  const cbSlot = bySlot.get(PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID)!;
  assert.equal(cbSlot.status, 'not_run');
  assert.equal(cbSlot.other_target_artifact_count, 1);

  // #7 + #10: pre-materialization dossier review with explicit vc_b source_refs matches Cycle B,
  //           and provider_llm + dry_run classifies as 'provider' (NOT 'fixture')
  const drSlot = bySlot.get(PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID)!;
  assert.equal(drSlot.status, 'passed');
  assert.equal(drSlot.execution_provenance, 'provider');
  assert.equal(openProj.runtime_slot_coverage!.passed_provider_count, 1);
  assert.equal(openProj.runtime_slot_coverage!.passed_fixture_count, 0);

  // #10: codex_assisted + dry_run classifies as 'codex_assisted' (NOT 'fixture')
  const tiSlot = bySlot.get(PAPER_IMPLEMENTATION_TRACE_INTEGRITY_BOUNDARY_DEBATE_SLOT_ID)!;
  assert.equal(tiSlot.status, 'passed');
  assert.equal(tiSlot.execution_provenance, 'codex_assisted');

  // #8: open-cycle result_analysis proposal with stale watermark reports blocked_or_rejected + RESULT_PROPOSAL_WATERMARK_STALE
  const raSlot = bySlot.get(PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID)!;
  assert.equal(raSlot.status, 'blocked_or_rejected');
  assert.ok(raSlot.issue_codes.includes('RESULT_PROPOSAL_WATERMARK_STALE'));

  // #9: unconsumed motive confirm and wrong-cycle prep confirm do NOT mark human_confirmed
  assert.equal(bySlot.get(PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_SLOT_ID)!.status, 'not_run');
  assert.equal(bySlot.get(PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_SLOT_ID)!.status, 'not_run');

  // Now verify properly bound & consumed motive + experiment confirmations DO report human_confirmed
  const validMotiveConfirm: HumanConfirmationRecord = {
    ...unconsumedMotiveConfirm,
    confirmation_record_id: 'conf_motive_valid',
    consumed_at: NOW_B,
    consumed_by_ref: { ref_type: 'motive_evolution_decision', ref_id: 'med_1' },
  };
  const validPrepConfirm: HumanConfirmationRecord = {
    ...wrongPrepConfirm,
    confirmation_record_id: 'conf_prep_b',
    target_refs: [{ ref_type: 'validation_cycle', ref_id: 'vc_b' }],
  };
  const validClaimConfirm: HumanConfirmationRecord = {
    confirmation_record_id: 'conf_claim_b',
    implementation_project_id: IMPL_ID,
    confirmation_scope: 'strong_claim_acceptance',
    target_refs: [{ ref_type: 'claim_candidate', ref_id: 'claim_b', title_card_id: TITLE_CARD_ID }],
    reviewed_sources: [],
    gate_result_refs: [],
    rationale: 'Reviewed strong claim wording',
    confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'human_1',
    status: 'active',
    consumed_at: NOW_B,
    consumed_by_ref: { ref_type: 'claim_candidate', ref_id: 'claim_b', title_card_id: TITLE_CARD_ID },
    created_at: NOW_B,
  };
  const strongClaimB = makeClaim({
    claimId: 'claim_b',
    packetId: 'pkt_b',
    tracePacketId: 'ctp_b',
    claimStrength: 'strong',
    boundaryStatus: 'allow_strong_with_confirmation',
  });
  strongClaimB.boundary.human_confirmation_ref = {
    ref_type: 'human_confirmation_record',
    ref_id: 'conf_claim_b',
    title_card_id: TITLE_CARD_ID,
  };
  const closureB = makeClosure({
    cycleId: 'vc_b',
    closureId: 'cl_b',
    snapshotHash: 'sha256:cl_b',
    disposition: 'positive',
  });
  const unconsumedClaimConfirm: HumanConfirmationRecord = {
    ...validClaimConfirm,
    consumed_at: undefined,
    consumed_by_ref: undefined,
  };
  const unconsumedClaimService = makeService({
    cycles: [{ validation_cycle_id: 'vc_b', created_at: NOW_B, lifecycle_status: 'completed' }],
    closures: { vc_b: closureB },
    packets: [
      makePacket({ packetId: 'pkt_b', cycleId: 'vc_b', closureId: 'cl_b', closureHash: 'sha256:cl_b', packetHash: 'sha256:pkt_b', gateStatus: 'passed' }),
    ],
    claims: [strongClaimB],
    claimTracePackets: [makeClaimTracePacket({ tracePacketId: 'ctp_b', claimId: 'claim_b' })],
    confirmations: [unconsumedClaimConfirm],
    dossiers: [],
  });
  const unconsumedClaimProj = await unconsumedClaimService.projectWorkspace(makeWorkspace());
  const unconsumedClaimSlot = unconsumedClaimProj.runtime_slot_coverage!.slots.find(
    (item) => item.slot_id === PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID,
  )!;
  assert.equal(unconsumedClaimSlot.status, 'not_run');
  assert.equal(unconsumedClaimSlot.disposition_kind, 'none');

  const validConfirmService = makeService({
    cycles: [{ validation_cycle_id: 'vc_b', created_at: NOW_B, lifecycle_status: 'completed' }],
    closures: { vc_b: closureB },
    packets: [
      makePacket({ packetId: 'pkt_b', cycleId: 'vc_b', closureId: 'cl_b', closureHash: 'sha256:cl_b', packetHash: 'sha256:pkt_b', gateStatus: 'passed' }),
    ],
    claims: [strongClaimB],
    claimTracePackets: [makeClaimTracePacket({ tracePacketId: 'ctp_b', claimId: 'claim_b' })],
    confirmations: [validMotiveConfirm, validPrepConfirm, validClaimConfirm],
    dossiers: [],
    motiveDecisions: {
      med_1: {
        motive_evolution_decision_id: 'med_1',
        confirmation_ref: { ref_type: 'human_confirmation_record', ref_id: 'conf_motive_valid' },
        source_motive_refs: [{ ref_type: 'core_motive', ref_id: 'm_1' }],
      },
    },
    preparations: [
      { preparation_id: 'prep_b', validation_cycle_id: 'vc_b', confirmation_record_id: 'conf_prep_b', source_kind: 'human_authored' },
    ],
  });
  const validConfirmProj = await validConfirmService.projectWorkspace(makeWorkspace());
  const validBySlot = new Map(validConfirmProj.runtime_slot_coverage!.slots.map((item) => [item.slot_id, item]));
  assert.equal(validBySlot.get(PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID)!.status, 'human_or_low_risk_disposition');
  assert.equal(validBySlot.get(PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID)!.disposition_kind, 'human_confirmed');
  assert.equal(validBySlot.get(PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_SLOT_ID)!.status, 'human_or_low_risk_disposition');
  assert.equal(validBySlot.get(PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_SLOT_ID)!.disposition_kind, 'human_confirmed');
  assert.equal(validBySlot.get(PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_SLOT_ID)!.status, 'human_or_low_risk_disposition');
  assert.equal(validBySlot.get(PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_SLOT_ID)!.disposition_kind, 'human_confirmed');
});

test('T-159 review P2 #12/#13: runtime repo failure degrades explicitly to null + alert, includeRuntimeSlotCoverage=false skips runtime reads, and detailed reads prefer lightweight summary queries', async () => {
  const failingService = makeService({
    cycles: [{ validation_cycle_id: 'vc_a', created_at: NOW_A }],
    closures: {},
    packets: [],
    claims: [],
    claimTracePackets: [],
    confirmations: [],
    dossiers: [],
    runtimeRepoError: new Error('db connection lost'),
  });
  const failedProj = await failingService.projectWorkspace(makeWorkspace());
  assert.equal(failedProj.runtime_slot_coverage, null);
  assert.ok(
    failedProj.alerts.some((alert) => alert.code === 'RUNTIME_SLOT_COVERAGE_UNAVAILABLE'),
    'Expected RUNTIME_SLOT_COVERAGE_UNAVAILABLE warning alert',
  );

  // #13: list/broker path with includeRuntimeSlotCoverage: false makes zero runtime repo calls,
  //      and detail path prefers list*CoverageSummaries over full envelope queries.
  const calls: string[] = [];
  const summaryService = makeService({
    cycles: [{ validation_cycle_id: 'vc_a', created_at: NOW_A }],
    closures: {},
    packets: [],
    claims: [],
    claimTracePackets: [],
    confirmations: [],
    dossiers: [],
    useCoverageSummaryMethods: true,
    onRuntimeRepoCall: (method) => calls.push(method),
  });

  const lightProj = await summaryService.projectWorkspace(makeWorkspace(), {
    includeRuntimeSlotCoverage: false,
  });
  assert.equal(lightProj.runtime_slot_coverage, null);
  assert.deepEqual(calls, []);

  const fullProj = await summaryService.projectWorkspace(makeWorkspace());
  assert.ok(fullProj.runtime_slot_coverage);
  assert.deepEqual(calls.sort(), [
    'listAdmissionRecordCoverageSummaries',
    'listRuntimeArtifactCoverageSummaries',
  ]);
});

test('T-159 Astra re-check: unpinned/mismatched/unclosed dossier marks blocked (not waiting_human/done), all-excluded cycles stay empty, v2 lifecycle_status works standalone, payload proposal watermark + failed readiness withhold passed, motive decision requires confirmation back-pointer, and invocation watermark lookup is lazy+scalar', async () => {
  const closureA = makeClosure({
    cycleId: 'vc_a',
    closureId: 'cl_a',
    snapshotHash: 'sha256:cl_a',
    disposition: 'positive',
  });
  const gatePass = {
    gate_result_id: 'gate_a',
    implementation_project_id: IMPL_ID,
    trace_manifest_id: 'tm_a',
    gate_status: 'passed' as const,
    trace_status: 'complete' as const,
    blocker_codes: [],
    repair_queue_item_refs: [],
    created_at: NOW_A,
  };

  // (1) Unpinned packet version_id on a clean dossier -> blocked (NOT done, NOT waiting_human)
  const unpinnedProj = await makeService({
    cycles: [{ validation_cycle_id: 'vc_a', created_at: NOW_A, lifecycle_status: 'completed' }],
    closures: { vc_a: closureA },
    packets: [makePacket({ packetId: 'pkt_a', cycleId: 'vc_a', closureId: 'cl_a', closureHash: 'sha256:cl_a', packetHash: 'sha256:pkt_a', gateStatus: 'passed' })],
    claims: [],
    claimTracePackets: [],
    confirmations: [],
    dossiers: [makeDossier({ dossierId: 'dossier_unpinned', cycleId: 'vc_a', closureId: 'cl_a', closureHash: 'sha256:cl_a', packetId: 'pkt_a', packetHash: null, gateResultId: 'gate_a', traceManifestId: 'tm_a' })],
    gateResults: { gate_a: gatePass },
  }).projectWorkspace(makeWorkspace());
  assert.equal(findLeaf(unpinnedProj, 'pi_dossier_ready_gate').status, 'blocked');

  // (2) Unavailable closure authority on a clean dossier -> blocked (NOT done)
  const noClosureProj = await makeService({
    cycles: [{ validation_cycle_id: 'vc_a', created_at: NOW_A, lifecycle_status: 'completed' }],
    closures: {},
    packets: [makePacket({ packetId: 'pkt_a', cycleId: 'vc_a', closureId: 'cl_a', closureHash: 'sha256:cl_a', packetHash: 'sha256:pkt_a', gateStatus: 'passed' })],
    claims: [],
    claimTracePackets: [],
    confirmations: [],
    dossiers: [makeDossier({ dossierId: 'dossier_no_closure', cycleId: 'vc_a', closureId: 'cl_a', closureHash: 'sha256:cl_a', packetId: 'pkt_a', packetHash: 'sha256:pkt_a', gateResultId: 'gate_a', traceManifestId: 'tm_a' })],
    gateResults: { gate_a: gatePass },
  }).projectWorkspace(makeWorkspace());
  assert.equal(findLeaf(noClosureProj, 'pi_dossier_ready_gate').status, 'blocked');

  // (3) All known cycles aborted/superseded (via v2 lifecycle_status only) -> no live gate and no passed cycle slot
  const negClosure = makeClosure({ cycleId: 'vc_aborted', closureId: 'cl_ab', snapshotHash: 'sha256:cl_ab', disposition: 'negative' });
  const abortedRaArt = makeRuntimeArtifact({
    id: 'art_ra_aborted',
    slotId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
    scope: 'final',
    status: 'passed',
    targetRefType: 'validation_cycle',
    targetRefId: 'vc_aborted',
    sourceHash: 'sha256:src_ab',
    finalHash: 'sha256:ra_ab',
  });
  const allExcludedProj = await makeService({
    cycles: [],
    v2OnlyCycles: [{ validation_cycle_id: 'vc_aborted', created_at: NOW_A, lifecycle_status: 'aborted' }],
    closures: { vc_aborted: negClosure },
    packets: [makePacket({ packetId: 'pkt_ab', cycleId: 'vc_aborted', closureId: 'cl_ab', closureHash: 'sha256:cl_ab', packetHash: 'sha256:pkt_ab', gateStatus: 'passed_with_risk' })],
    claims: [],
    claimTracePackets: [],
    confirmations: [],
    dossiers: [],
    runtimeArtifacts: [abortedRaArt],
    runtimeAdmissions: [makeRuntimeAdmission({ id: 'adm_ab', artifact: abortedRaArt })],
  }).projectWorkspace(makeWorkspace());
  assert.equal(allExcludedProj.active_gate.gate_kind, 'none');
  assert.equal(findLeaf(allExcludedProj, 'pi_negative_result_review').status, 'todo');
  assert.equal(
    allExcludedProj.runtime_slot_coverage!.slots.find((s) => s.slot_id === PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID)!.status,
    'not_run',
  );

  // (4) Standalone buildExperimentAndWritingProjection reads v2 lifecycle_status and skips newer aborted cycle
  const standaloneExp = await buildExperimentAndWritingProjection(
    {
      piExperimentLineageV2Repo: {
        async listProjectValidationCycles() {
          return {
            implementation_project_id: IMPL_ID,
            cycles: [
              { validation_cycle_id: 'vc_running', created_at: NOW_A, lifecycle_status: 'running' },
              { validation_cycle_id: 'vc_aborted_newer', created_at: NOW_B, lifecycle_status: 'aborted' },
            ],
          } as unknown as Awaited<ReturnType<NonNullable<PaperWorkspaceProjectionDeps['piExperimentLineageV2Repo']>['listProjectValidationCycles']>>;
        },
      },
    },
    IMPL_ID,
    [],
  );
  assert.equal(standaloneExp.experiment?.active_validation_cycle_id, 'vc_running');

  // (5) Open-cycle P3 scientific proposal using ordinary snapshot name + payload watermark:
  //     - fails when watermark is stale (without needing invocation receipts)
  //     - fails with RESULT_PROPOSAL_WATERMARK_UNVERIFIED when readiness throws
  //     - skips invocation repo completely when no RA candidate exists; prefers scalar listCycleArtifactWatermarks when needed
  const staleW = `sha256:${'3'.repeat(64)}`;
  const liveW = `sha256:${'4'.repeat(64)}`;
  const p3PayloadProposal = makeRuntimeArtifact({
    id: 'art_ra_p3_payload',
    slotId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
    scope: 'final',
    status: 'passed',
    targetRefType: 'validation_cycle',
    targetRefId: 'vc_open',
    sourceHash: 'sha256:src_open',
    finalHash: 'sha256:ra_open',
    inputSnapshotRefId: 'ordinary_snapshot_name',
    scientificProposalWatermarkHash: staleW,
  });
  const invCallsWithPayload: string[] = [];
  const staleP3Proj = await makeService({
    cycles: [{ validation_cycle_id: 'vc_open', created_at: NOW_B, lifecycle_status: 'running' }],
    closures: {},
    packets: [],
    claims: [],
    claimTracePackets: [],
    confirmations: [],
    dossiers: [],
    openCycleReadinessWatermark: { vc_open: liveW },
    onInvocationRepoCall: (m) => invCallsWithPayload.push(m),
    useScalarInvocationWatermarks: true,
    runtimeArtifacts: [p3PayloadProposal],
    runtimeAdmissions: [makeRuntimeAdmission({ id: 'adm_p3', artifact: p3PayloadProposal })],
  }).projectWorkspace(makeWorkspace());
  const staleRaSlot = staleP3Proj.runtime_slot_coverage!.slots.find((s) => s.slot_id === PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID)!;
  assert.equal(staleRaSlot.status, 'blocked_or_rejected');
  assert.ok(staleRaSlot.issue_codes.includes('RESULT_PROPOSAL_WATERMARK_STALE'));
  assert.deepEqual(invCallsWithPayload, []); // payload already carried watermark -> zero invocation repo calls

  const failedReadinessProj = await makeService({
    cycles: [{ validation_cycle_id: 'vc_open', created_at: NOW_B, lifecycle_status: 'running' }],
    closures: {},
    packets: [],
    claims: [],
    claimTracePackets: [],
    confirmations: [],
    dossiers: [],
    openCycleReadinessWatermark: { vc_open: new Error('readiness failed') },
    runtimeArtifacts: [p3PayloadProposal],
    runtimeAdmissions: [makeRuntimeAdmission({ id: 'adm_p3_err', artifact: p3PayloadProposal })],
  }).projectWorkspace(makeWorkspace());
  const unverifiedRaSlot = failedReadinessProj.runtime_slot_coverage!.slots.find((s) => s.slot_id === PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID)!;
  assert.equal(unverifiedRaSlot.status, 'blocked_or_rejected');
  assert.ok(unverifiedRaSlot.issue_codes.includes('RESULT_PROPOSAL_WATERMARK_UNVERIFIED'));

  // Zero RA artifacts on open cycle -> zero invocation repo calls
  const invCallsEmpty: string[] = [];
  await makeService({
    cycles: [{ validation_cycle_id: 'vc_open', created_at: NOW_B, lifecycle_status: 'running' }],
    closures: {},
    packets: [],
    claims: [],
    claimTracePackets: [],
    confirmations: [],
    dossiers: [],
    onInvocationRepoCall: (m) => invCallsEmpty.push(m),
    useScalarInvocationWatermarks: true,
  }).projectWorkspace(makeWorkspace());
  assert.deepEqual(invCallsEmpty, []);

  // Open-cycle RA artifact lacking payload watermark -> calls lightweight listCycleArtifactWatermarks (NOT listByCycle)
  const legacyNoPayloadRa = makeRuntimeArtifact({
    id: 'art_ra_receipt_only',
    slotId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
    scope: 'final',
    status: 'passed',
    targetRefType: 'validation_cycle',
    targetRefId: 'vc_open',
    sourceHash: 'sha256:src_open',
    finalHash: 'sha256:ra_open',
    inputSnapshotRefId: 'ordinary_snapshot_name',
  });
  const invCallsScalar: string[] = [];
  const scalarProj = await makeService({
    cycles: [{ validation_cycle_id: 'vc_open', created_at: NOW_B, lifecycle_status: 'running' }],
    closures: {},
    packets: [],
    claims: [],
    claimTracePackets: [],
    confirmations: [],
    dossiers: [],
    openCycleReadinessWatermark: { vc_open: liveW },
    scientificInvocationWatermarks: { vc_open: [{ artifactId: 'art_ra_receipt_only', watermarkHash: staleW }] },
    onInvocationRepoCall: (m) => invCallsScalar.push(m),
    useScalarInvocationWatermarks: true,
    runtimeArtifacts: [legacyNoPayloadRa],
    runtimeAdmissions: [makeRuntimeAdmission({ id: 'adm_scalar', artifact: legacyNoPayloadRa })],
  }).projectWorkspace(makeWorkspace());
  assert.deepEqual(invCallsScalar, ['listCycleArtifactWatermarks']);
  assert.equal(
    scalarProj.runtime_slot_coverage!.slots.find((s) => s.slot_id === PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID)!.status,
    'blocked_or_rejected',
  );

  // (6) Burned motive confirmation pointing to an existing decision owned by a DIFFERENT confirmation does NOT mark human_confirmed
  const burnedMotiveConfirm: HumanConfirmationRecord = {
    confirmation_record_id: 'conf_motive_burned',
    implementation_project_id: IMPL_ID,
    confirmation_scope: 'motive_evolution_decision',
    target_refs: [{ ref_type: 'core_motive', ref_id: 'm_1' }],
    reviewed_sources: [],
    gate_result_refs: [],
    rationale: 'Burned on duplicate id attempt',
    confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'human_1',
    status: 'active',
    consumed_at: NOW_B,
    consumed_by_ref: { ref_type: 'motive_evolution_decision', ref_id: 'med_existing' },
    created_at: NOW_B,
  };
  const burnedMotiveProj = await makeService({
    cycles: [{ validation_cycle_id: 'vc_a', created_at: NOW_A, lifecycle_status: 'completed' }],
    closures: { vc_a: closureA },
    packets: [],
    claims: [],
    claimTracePackets: [],
    confirmations: [burnedMotiveConfirm],
    dossiers: [],
    motiveDecisions: {
      med_existing: {
        motive_evolution_decision_id: 'med_existing',
        confirmation_ref: { ref_type: 'human_confirmation_record', ref_id: 'conf_motive_other_original' },
        source_motive_refs: [{ ref_type: 'core_motive', ref_id: 'm_1' }],
      },
    },
  }).projectWorkspace(makeWorkspace());
  assert.equal(
    burnedMotiveProj.runtime_slot_coverage!.slots.find((s) => s.slot_id === PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_SLOT_ID)!.status,
    'not_run',
  );
});

test('T-159 Astra pass-3 residuals: failed watermark lookup withholds passed, legacy non-scientific RA passes despite readiness error, route planning stays visible after aborted cycle, mismatched/uncovered frozen dossiers report blocked, and proposal watermark projection runs lazily only on open cycles', async () => {
  const liveW = `sha256:${'5'.repeat(64)}`;
  const staleW = `sha256:${'6'.repeat(64)}`;

  // (R1) Failed receipt watermark lookup -> RESULT_PROPOSAL_WATERMARK_UNVERIFIED (NOT passed)
  const receiptOnlyRa = makeRuntimeArtifact({
    id: 'art_ra_receipt_err',
    slotId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
    scope: 'final',
    status: 'passed',
    targetRefType: 'validation_cycle',
    targetRefId: 'vc_open',
    sourceHash: 'sha256:src_open',
    finalHash: 'sha256:ra_open',
    inputSnapshotRefId: 'ordinary_snapshot',
  });
  const errWatermarkProj = await makeService({
    cycles: [{ validation_cycle_id: 'vc_open', created_at: NOW_B, lifecycle_status: 'running' }],
    closures: {},
    packets: [],
    claims: [],
    claimTracePackets: [],
    confirmations: [],
    dossiers: [],
    openCycleReadinessWatermark: { vc_open: liveW },
    scientificInvocationWatermarks: new Error('db timeout'),
    useScalarInvocationWatermarks: true,
    runtimeArtifacts: [receiptOnlyRa],
    runtimeAdmissions: [makeRuntimeAdmission({ id: 'adm_err', artifact: receiptOnlyRa })],
  }).projectWorkspace(makeWorkspace());
  const errRaSlot = errWatermarkProj.runtime_slot_coverage!.slots.find(
    (s) => s.slot_id === PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
  )!;
  assert.equal(errRaSlot.status, 'blocked_or_rejected');
  assert.ok(errRaSlot.issue_codes.includes('RESULT_PROPOSAL_WATERMARK_UNVERIFIED'));

  // (R2) Ordinary non-scientific ResultAnalysis on a legacy open cycle with no admitted v2 branches
  //      stays passed even if evaluate() would throw VALIDATION_CYCLE_HAS_NO_ADMITTED_BRANCHES
  const legacyOrdinaryRa = makeRuntimeArtifact({
    id: 'art_ra_legacy_ordinary',
    slotId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
    scope: 'final',
    status: 'passed',
    targetRefType: 'validation_cycle',
    targetRefId: 'vc_legacy_open',
    sourceHash: 'sha256:src_leg',
    finalHash: 'sha256:ra_leg',
    inputSnapshotRefId: 'ordinary_snapshot',
  });
  const legacyOrdinaryProj = await makeService({
    cycles: [{ validation_cycle_id: 'vc_legacy_open', created_at: NOW_B, lifecycle_status: 'admitted' }],
    closures: {},
    packets: [],
    claims: [],
    claimTracePackets: [],
    confirmations: [],
    dossiers: [],
    openCycleReadinessWatermark: { vc_legacy_open: new Error('VALIDATION_CYCLE_HAS_NO_ADMITTED_BRANCHES') },
    scientificInvocationWatermarks: {},
    useScalarInvocationWatermarks: true,
    runtimeArtifacts: [legacyOrdinaryRa],
    runtimeAdmissions: [makeRuntimeAdmission({ id: 'adm_leg', artifact: legacyOrdinaryRa })],
  }).projectWorkspace(makeWorkspace());
  assert.equal(
    legacyOrdinaryProj.runtime_slot_coverage!.slots.find(
      (s) => s.slot_id === PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
    )!.status,
    'passed',
  );

  // (R3) Route-targeted validation_cycle_planning remains visible after an older cycle is aborted
  const routePlanArt = makeRuntimeArtifact({
    id: 'art_vcp_route',
    slotId: PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_SLOT_ID,
    scope: 'final',
    status: 'passed',
    targetRefType: 'technical_route_candidate',
    targetRefId: 'route_2',
    sourceHash: 'sha256:src_route',
    finalHash: 'sha256:vcp_route',
  });
  const routePlanProj = await makeService({
    cycles: [{ validation_cycle_id: 'vc_old_aborted', created_at: NOW_A, lifecycle_status: 'aborted' }],
    closures: {},
    packets: [],
    claims: [],
    claimTracePackets: [],
    confirmations: [],
    dossiers: [],
    runtimeArtifacts: [routePlanArt],
    runtimeAdmissions: [makeRuntimeAdmission({ id: 'adm_vcp_route', artifact: routePlanArt })],
  }).projectWorkspace(makeWorkspace());
  assert.equal(
    routePlanProj.runtime_slot_coverage!.slots.find(
      (s) => s.slot_id === PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_SLOT_ID,
    )!.status,
    'passed',
  );

  // (R4) Ready dossier referencing selected cycle/packet with tampered closure_snapshot_hash -> blocked (NOT todo)
  const closureA = makeClosure({ cycleId: 'vc_a', closureId: 'cl_a', snapshotHash: 'sha256:cl_a', disposition: 'positive' });
  const closureNegB = makeClosure({ cycleId: 'vc_b', closureId: 'cl_b', snapshotHash: 'sha256:cl_b', disposition: 'negative' });
  const gatePass = {
    gate_result_id: 'gate_a',
    implementation_project_id: IMPL_ID,
    trace_manifest_id: 'tm_a',
    gate_status: 'passed' as const,
    trace_status: 'complete' as const,
    blocker_codes: [],
    repair_queue_item_refs: [],
    created_at: NOW_A,
  };
  const mismatchedHashProj = await makeService({
    cycles: [{ validation_cycle_id: 'vc_a', created_at: NOW_A, lifecycle_status: 'completed' }],
    closures: { vc_a: closureA },
    packets: [makePacket({ packetId: 'pkt_a', cycleId: 'vc_a', closureId: 'cl_a', closureHash: 'sha256:cl_a', packetHash: 'sha256:pkt_a', gateStatus: 'passed' })],
    claims: [],
    claimTracePackets: [],
    confirmations: [],
    dossiers: [
      makeDossier({
        dossierId: 'dossier_tampered_closure',
        cycleId: 'vc_a',
        closureId: 'cl_a',
        closureHash: 'sha256:wrong_closure_hash',
        packetId: 'pkt_a',
        packetHash: 'sha256:pkt_a',
        gateResultId: 'gate_a',
        traceManifestId: 'tm_a',
      }),
    ],
    gateResults: { gate_a: gatePass },
  }).projectWorkspace(makeWorkspace());
  assert.equal(findLeaf(mismatchedHashProj, 'pi_dossier_ready_gate').status, 'blocked');

  // (R5) Multi-cycle dossier with positive Cycle A packet + uncovered negative Cycle B closure ref -> blocked (NOT waiting_human)
  const uncoveredNegProj = await makeService({
    cycles: [
      { validation_cycle_id: 'vc_b', created_at: NOW_A, lifecycle_status: 'completed' },
      { validation_cycle_id: 'vc_a', created_at: NOW_B, lifecycle_status: 'completed' },
    ],
    closures: { vc_a: closureA, vc_b: closureNegB },
    packets: [makePacket({ packetId: 'pkt_a', cycleId: 'vc_a', closureId: 'cl_a', closureHash: 'sha256:cl_a', packetHash: 'sha256:pkt_a', gateStatus: 'passed' })],
    claims: [],
    claimTracePackets: [],
    confirmations: [],
    dossiers: [
      makeDossier({
        dossierId: 'dossier_uncovered_neg',
        cycleId: 'vc_a',
        closureId: 'cl_a',
        closureHash: 'sha256:cl_a',
        packetId: 'pkt_a',
        packetHash: 'sha256:pkt_a',
        gateResultId: 'gate_a',
        traceManifestId: 'tm_a',
        extraClosureRefs: [{ validation_cycle_id: 'vc_b', closure_id: 'cl_b', closure_snapshot_hash: 'sha256:cl_b' }],
      }),
    ],
    gateResults: { gate_a: gatePass },
  }).projectWorkspace(makeWorkspace());
  assert.equal(findLeaf(uncoveredNegProj, 'pi_dossier_ready_gate').status, 'blocked');

  // (R6) listResultAnalysisProposalWatermarks is NOT called on closed cycles (even with a matching artifact),
  //      and IS called lazily on open-cycle RA candidates without receipt fallback overwriting payload hashes
  const closedCycleRa = makeRuntimeArtifact({
    id: 'art_ra_closed_a',
    slotId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
    scope: 'final',
    status: 'passed',
    targetRefType: 'validation_cycle',
    targetRefId: 'vc_a',
    sourceHash: 'sha256:src_a',
    finalHash: 'sha256:ra_a',
  });
  const closedCalls: string[] = [];
  await makeService({
    cycles: [{ validation_cycle_id: 'vc_a', created_at: NOW_A, lifecycle_status: 'completed' }],
    closures: { vc_a: closureA },
    packets: [],
    claims: [],
    claimTracePackets: [],
    confirmations: [],
    dossiers: [],
    runtimeArtifacts: [closedCycleRa],
    runtimeAdmissions: [makeRuntimeAdmission({ id: 'adm_closed', artifact: closedCycleRa })],
    proposalWatermarksByArtifactId: { art_ra_closed_a: staleW },
    onRuntimeRepoCall: (m) => closedCalls.push(m),
  }).projectWorkspace(makeWorkspace());
  assert.ok(!closedCalls.includes('listResultAnalysisProposalWatermarks'));

  const openCalls: string[] = [];
  const projectedOpenProj = await makeService({
    cycles: [{ validation_cycle_id: 'vc_open', created_at: NOW_B, lifecycle_status: 'running' }],
    closures: {},
    packets: [],
    claims: [],
    claimTracePackets: [],
    confirmations: [],
    dossiers: [],
    openCycleReadinessWatermark: { vc_open: liveW },
    runtimeArtifacts: [receiptOnlyRa],
    runtimeAdmissions: [makeRuntimeAdmission({ id: 'adm_open_proj', artifact: receiptOnlyRa })],
    proposalWatermarksByArtifactId: { art_ra_receipt_err: staleW },
    onRuntimeRepoCall: (m) => openCalls.push(m),
  }).projectWorkspace(makeWorkspace());
  assert.ok(openCalls.includes('listResultAnalysisProposalWatermarks'));
  const projectedRaSlot = projectedOpenProj.runtime_slot_coverage!.slots.find(
    (s) => s.slot_id === PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
  )!;
  assert.equal(projectedRaSlot.status, 'blocked_or_rejected');
  assert.ok(projectedRaSlot.issue_codes.includes('RESULT_PROPOSAL_WATERMARK_STALE'));

  // Payload lookup failure fails closed even if input_snapshot_ref ends with .scientific.<liveW>
  const snapMatchingRa = makeRuntimeArtifact({
    id: 'art_ra_snap_live',
    slotId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
    scope: 'final',
    status: 'passed',
    targetRefType: 'validation_cycle',
    targetRefId: 'vc_open',
    sourceHash: 'sha256:src_open',
    finalHash: 'sha256:ra_open',
    inputSnapshotRefId: `vc_open.scientific.${liveW}`,
  });
  const payloadErrProj = await makeService({
    cycles: [{ validation_cycle_id: 'vc_open', created_at: NOW_B, lifecycle_status: 'running' }],
    closures: {},
    packets: [],
    claims: [],
    claimTracePackets: [],
    confirmations: [],
    dossiers: [],
    openCycleReadinessWatermark: { vc_open: liveW },
    proposalWatermarksByArtifactId: new Error('proposal query timeout'),
    runtimeArtifacts: [snapMatchingRa],
    runtimeAdmissions: [makeRuntimeAdmission({ id: 'adm_snap_err', artifact: snapMatchingRa })],
  }).projectWorkspace(makeWorkspace());
  assert.equal(
    payloadErrProj.runtime_slot_coverage!.slots.find((s) => s.slot_id === PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID)!.status,
    'blocked_or_rejected',
  );

  // Receipt fallback for a second candidate must NOT overwrite a stale payload watermark on the first candidate
  const secondRa = makeRuntimeArtifact({
    id: 'art_ra_second',
    slotId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
    scope: 'final',
    status: 'passed',
    targetRefType: 'validation_cycle',
    targetRefId: 'vc_open',
    sourceHash: 'sha256:src_open2',
    finalHash: 'sha256:ra_open2',
    createdAt: '2026-12-05T00:00:01.000Z',
  });
  const noOverwriteProj = await makeService({
    cycles: [{ validation_cycle_id: 'vc_open', created_at: NOW_B, lifecycle_status: 'running' }],
    closures: {},
    packets: [],
    claims: [],
    claimTracePackets: [],
    confirmations: [],
    dossiers: [],
    openCycleReadinessWatermark: { vc_open: liveW },
    proposalWatermarksByArtifactId: { art_ra_receipt_err: staleW },
    scientificInvocationWatermarks: { vc_open: [{ artifactId: 'art_ra_receipt_err', watermarkHash: liveW }] },
    useScalarInvocationWatermarks: true,
    runtimeArtifacts: [receiptOnlyRa, secondRa],
    runtimeAdmissions: [
      makeRuntimeAdmission({ id: 'adm_first', artifact: receiptOnlyRa }),
      makeRuntimeAdmission({ id: 'adm_second', artifact: secondRa, status: 'rejected' }),
    ],
  }).projectWorkspace(makeWorkspace());
  assert.equal(
    noOverwriteProj.runtime_slot_coverage!.slots.find((s) => s.slot_id === PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID)!.status,
    'blocked_or_rejected',
  );

  // A dossier whose only link to vc_a is a loose validation_cycle_refs entry (while frozen packet/closure belong to vc_b)
  // must NOT grant positive readiness on vc_a
  const closurePosB = makeClosure({ cycleId: 'vc_b', closureId: 'cl_b', snapshotHash: 'sha256:cl_b', disposition: 'positive' });
  const looseCycleDossier = makeDossier({
    dossierId: 'dossier_loose_b',
    cycleId: 'vc_b',
    closureId: 'cl_b',
    closureHash: 'sha256:cl_b',
    packetId: 'pkt_b',
    packetHash: 'sha256:pkt_b',
    gateResultId: 'gate_a',
    traceManifestId: 'tm_a',
  });
  looseCycleDossier.source.validation_cycle_refs.push({ ref_type: 'validation_cycle', ref_id: 'vc_a' });
  const looseCycleProj = await makeService({
    cycles: [
      { validation_cycle_id: 'vc_b', created_at: NOW_A, lifecycle_status: 'completed' },
      { validation_cycle_id: 'vc_a', created_at: NOW_B, lifecycle_status: 'completed' },
    ],
    closures: { vc_a: closureA, vc_b: closurePosB },
    packets: [makePacket({ packetId: 'pkt_b', cycleId: 'vc_b', closureId: 'cl_b', closureHash: 'sha256:cl_b', packetHash: 'sha256:pkt_b', gateStatus: 'passed' })],
    claims: [],
    claimTracePackets: [],
    confirmations: [],
    dossiers: [looseCycleDossier],
    gateResults: { gate_a: gatePass },
  }).projectWorkspace(makeWorkspace());
  assert.notEqual(findLeaf(looseCycleProj, 'pi_dossier_ready_gate').status, 'done');
});
