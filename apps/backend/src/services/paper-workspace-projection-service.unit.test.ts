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
import type { PaperWorkspaceRepository } from '../repositories/paper-workspace-repository.js';
import type { PaperImplementationStoredValidationCycleClosureV2 } from '../repositories/paper-implementation-validation-cycle-closure-v2.repository.js';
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
}): PaperImplementationStoredValidationCycleClosureV2 {
  return {
    implementation_project_id: IMPL_ID,
    closure: {
      closure_id: input.closureId,
      validation_cycle_id: input.cycleId,
      closure_snapshot_hash: input.snapshotHash,
      scientific_disposition: input.disposition,
      selected_exit_key: input.disposition === 'positive' ? 'confirm-and-advance' : 'revise-or-abandon',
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
}): ClaimCandidate {
  return {
    claim_candidate_id: input.claimId,
    implementation_project_id: IMPL_ID,
    result_interpretation_packet_refs: [{ ref_type: 'result_interpretation_packet', ref_id: input.packetId }],
    claim_trace_packet_id: input.tracePacketId,
    boundary_gate_status: input.boundaryStatus ?? 'allow_moderate',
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
  gateResultId: string;
  traceManifestId: string;
  confirmationId?: string | null;
}): ImplementationDossier {
  return {
    dossier_id: input.dossierId,
    implementation_project_id: IMPL_ID,
    dossier_version: 1,
    dossier_status: 'ready_for_writing',
    dossier_trace_status: 'complete',
    source: {
      result_interpretation_packet_refs: [{ ref_type: 'result_interpretation_packet', ref_id: input.packetId }],
      claim_candidate_refs: [],
      claim_trace_packet_refs: [],
      run_evidence_refs: [],
      validation_cycle_refs: [{ ref_type: 'validation_cycle', ref_id: input.cycleId }],
      trace_manifest_refs: [{ ref_type: 'trace_manifest', ref_id: input.traceManifestId }],
      closed_validation_cycle_snapshot_refs: [{
        validation_cycle_id: input.cycleId,
        closure_id: input.closureId,
        closure_snapshot_hash: input.closureHash,
      }],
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
  cycles: Array<{ validation_cycle_id: string; created_at: string }>;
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
        return { implementation_project_id: IMPL_ID, cycles: input.cycles };
      },
    } as unknown as PaperWorkspaceProjectionDeps['piExperimentLineageV2Repo'],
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
