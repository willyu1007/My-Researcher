import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type {
  ImplementationFeedbackEvent,
  ImplementationIntakeSnapshot,
  ImplementationProject,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-contracts';
import type {
  TraceGateResult,
  TraceLineageBundle,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-trace-contracts';
import type {
  PaperImplementationBootstrapPersistence,
  PaperImplementationBootstrapResult,
  PaperImplementationRepository,
} from '../repositories/paper-implementation.repository.js';
import type {
  ClosedResultInterpretationPacketV2,
  CreateClaimCandidateRequest,
  CreateImplementationDossierRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import {
  PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID,
  PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID,
  PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_REVIEW_ROLE_SLOT_IDS,
  PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
  PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID,
  PAPER_IMPLEMENTATION_DOSSIER_READINESS_REVIEW_ROLE_SLOT_IDS,
  type PaperImplementationP1RuntimeReviewRoleOutput,
  type RunPaperImplementationP1RuntimeReviewRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import type { ValidationCycleClosureV2 } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-evidence-v2-contracts';
import type { TopicSelectionFunctionalRef } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';

import { AppError } from '../errors/app-error.js';
import { InMemoryPaperImplementationHumanConfirmationRepository } from '../repositories/in-memory-paper-implementation-human-confirmation-repository.js';
import { InMemoryPaperImplementationResultClaimDossierRepository } from '../repositories/in-memory-paper-implementation-result-claim-dossier-repository.js';
import { InMemoryPaperImplementationRuntimeRepository } from '../repositories/in-memory-paper-implementation-runtime-repository.js';
import { InMemoryPaperImplementationTraceRepository } from '../repositories/in-memory-paper-implementation-trace-repository.js';
import { InMemoryPaperImplementationValidationRepository } from '../repositories/in-memory-paper-implementation-validation-repository.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';
import {
  PaperImplementationP1RuntimeReviewService,
  type PaperImplementationP1AgentOrchestrator,
} from './paper-implementation-p1-runtime-review-service.js';
import {
  PaperImplementationResultClaimDossierService,
  hashClaimBoundaryP1OverridePayload,
  hashDossierReadinessP1OverridePayload,
  hashPersistedClaimCandidateForP1Binding,
} from './paper-implementation-result-claim-dossier-service.js';
import type { ClosedInterpretationPacketView } from './paper-implementation-result-packet-v2-materializer.js';
import { PaperImplementationRuntimeAdmissionService } from './paper-implementation-runtime-admission-service.js';
import { PaperImplementationRuntimeDomainGateService } from './paper-implementation-runtime-domain-gate-service.js';
import { PaperImplementationScientificHandoffReader } from './paper-implementation-scientific-handoff-reader.js';
import type { TopicSelectionAgentInvocationResult } from './topic-selection-agent-orchestrator-service.js';

const NOW = '2026-12-05T10:50:00.000Z';
const PROJECT_ID = 'impl_p1_gate_001';
const TITLE_CARD_ID = 'tc_p1_gate_001';
const CYCLE_ID = 'vc_p1_gate_001';
const PACKET_ID = 'rip_p1_gate_001';
const REU_ID = 'reu_p1_gate_001';
const REU_HASH = `sha256:${'1'.repeat(64)}`;
const PACKET_HASH = `sha256:${'2'.repeat(64)}`;
const CLOSURE_ID = 'closure_p1_gate_001';
const CLOSURE_HASH = `sha256:${'3'.repeat(64)}`;
const COMPARISON_FACT_ID = 'scf_p1_gate_001';
const COMPARISON_FACT_HASH = `sha256:${'4'.repeat(64)}`;

function ref(refType: string, refId: string, versionId: string | null = null): TopicSelectionFunctionalRef {
  return { ref_type: refType, ref_id: refId, title_card_id: TITLE_CARD_ID, version_id: versionId };
}

function makeProject(): ImplementationProject {
  return {
    implementation_project_id: PROJECT_ID,
    intake_snapshot_id: 'intake_p1_gate_001',
    workspace_id: 'ws_p1_gate_001',
    title_card_id: TITLE_CARD_ID,
    paper_project_bridge_id: 'bridge_p1_gate_001',
    bridge_payload_hash: 'bridge_hash_p1_gate_001',
    target_paper_project_ref: null,
    lifecycle_status: 'active',
    freshness_status: 'fresh',
    source_status: 'active',
    version_number: 1,
    policy_version_id: 'policy_v1',
    created_by: 'system',
    created_at: NOW,
    updated_at: NOW,
  };
}

class StaticProjectRepo implements PaperImplementationRepository {
  private readonly project = makeProject();

  async createBootstrap(
    persistence: PaperImplementationBootstrapPersistence,
  ): Promise<PaperImplementationBootstrapResult> {
    return { ...persistence, created: true };
  }

  async findProjectById(implementationProjectId: string): Promise<ImplementationProject | null> {
    return implementationProjectId === PROJECT_ID ? structuredClone(this.project) : null;
  }

  async findProjectByBridgeId(): Promise<ImplementationProject | null> {
    return structuredClone(this.project);
  }

  async findIntakeSnapshotById(): Promise<ImplementationIntakeSnapshot | null> {
    return null;
  }

  async findIntakeSnapshotByProjectId(): Promise<ImplementationIntakeSnapshot | null> {
    return null;
  }

  async createFeedbackEvent(event: ImplementationFeedbackEvent): Promise<ImplementationFeedbackEvent> {
    return structuredClone(event);
  }
}

function emptyTraceLineage(): TraceLineageBundle {
  return {
    literature: {
      literature_evidence_refs: [],
      source_locator_refs: [],
      citation_candidate_refs: [],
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
  };
}

function makeClosedPacketView(options: {
  cycleId?: string;
  packetId?: string;
  packetHash?: string;
  closureId?: string;
  closureHash?: string;
  disposition?: 'positive' | 'negative' | 'inconclusive';
  gateStatus?: 'passed' | 'passed_with_risk';
  claimCeiling?: 'tentative' | 'moderate' | 'strong';
  failedRunRefs?: TopicSelectionFunctionalRef[];
} = {}): ClosedInterpretationPacketView {
  const cycleId = options.cycleId ?? CYCLE_ID;
  const packetId = options.packetId ?? PACKET_ID;
  const packetHash = options.packetHash ?? PACKET_HASH;
  const closureId = options.closureId ?? CLOSURE_ID;
  const closureHash = options.closureHash ?? CLOSURE_HASH;
  const disposition = options.disposition ?? 'positive';
  const gateStatus = options.gateStatus ?? (disposition === 'positive' ? 'passed' : 'passed_with_risk');
  const claimCeiling = options.claimCeiling ?? 'strong';
  const failedRunRefs = options.failedRunRefs ?? [];

  const packet: ClosedResultInterpretationPacketV2 = {
    schema_version: 'PaperImplementationResultInterpretationPacket@v2',
    result_interpretation_packet_id: packetId,
    implementation_project_id: PROJECT_ID,
    validation_cycle_id: cycleId,
    closure_id: closureId,
    closure_snapshot_hash: closureHash,
    packet_content_hash: packetHash,
    experiment_plan_light_id: null,
    source: {
      run_evidence_refs: [ref('run_evidence_unit', REU_ID, REU_HASH)],
      validation_report_refs: [],
      metric_refs: [],
      failed_run_refs: failedRunRefs,
      inconclusive_run_refs: [],
      stale_or_invalidated_evidence_refs: [],
    },
    result_summary: {
      result_summary: 'Closed scientific validation summary.',
      supports_assertion_refs: [],
      challenges_assertion_refs: [],
      unexpected_findings: [],
      failed_runs_accounted_for: true,
      inconclusive_runs_accounted_for: true,
      exploratory_confirmatory_separated: true,
    },
    reliability: {
      failed_runs_retained: true,
      confound_refs: [],
      limitation_refs: [],
      reliability_notes: ['Bounded benchmark scope.'],
    },
    claim_implications: {
      allowed_claim_ceiling: claimCeiling,
      forbidden_overclaims: ['universal superiority across all domains'],
      recommended_claim_refs: [],
      required_followup_refs: [],
    },
    interpretation_gate_status: gateStatus,
    trace_manifest_ref: ref('trace_manifest', 'tm_packet_1'),
    trace_manifest_id: 'tm_packet_1',
    policy_version_id: 'policy_v1',
    created_by: 'system',
    created_at: NOW,
  };

  const closure: ValidationCycleClosureV2 = {
    closure_id: closureId,
    schema_version: 'v1',
    validation_cycle_id: cycleId,
    cycle_version_at_closure: 1,
    closure_kind: 'scientific_evidence_assessed',
    scientific_disposition: disposition,
    selected_exit_key: 'continue-to-claim',
    accepted_proposal_id: 'prop_p1_gate_1',
    accepted_proposal_hash: `sha256:${'5'.repeat(64)}`,
    scientific_authority: {
      schema_version: 'PaperImplementationValidationCycleScientificAuthority@v1',
      evaluation_protocol_revision_id: 'ep_1',
      evaluation_protocol_content_hash: `sha256:${'7'.repeat(64)}`,
      primary_comparison_fact_id: COMPARISON_FACT_ID,
      primary_comparison_fact_hash: COMPARISON_FACT_HASH,
      primary_comparison_key: 'primary',
      registered_relation: disposition === 'negative'
        ? 'contradicts_registered_expectation'
        : 'supports_registered_expectation',
      n7_confirmation_qualification: 'not_established',
    },
    closure_watermark: {
      schema_version: 'v1',
      validation_cycle_id: cycleId,
      expected_cycle_version: 1,
      ordered_branches: [],
      active_real_attempt_count: 0,
      closure_input_hash: `sha256:${'8'.repeat(64)}`,
    },
    closure_snapshot_hash: closureHash,
  };

  return {
    packet,
    closure,
    accepted_proposal: {
      schema_version: 'PaperImplementationScientificClosureProposal@v1',
      validation_cycle_id: cycleId,
      closure_watermark_hash: closure.closure_watermark.closure_input_hash,
      primary_comparison_fact_ref: {
        comparison_fact_id: COMPARISON_FACT_ID,
        comparison_fact_hash: COMPARISON_FACT_HASH,
      },
      ordered_evidence_refs: [
        {
          ordinal: 1,
          run_evidence_unit_id: REU_ID,
          content_hash: REU_HASH,
        },
      ],
      interpretation_summary: packet.result_summary.result_summary,
      reliability_assessment: packet.reliability,
      limitations: {
        limitation_refs: packet.reliability.limitation_refs,
        reliability_notes: packet.reliability.reliability_notes,
      },
      claim_ceiling: claimCeiling,
    },
  };
}

class ControlledP1Orchestrator implements PaperImplementationP1AgentOrchestrator {
  calls = 0;
  recordedMessages: Array<{ node_id: string; messages: Array<{ role: string; content: string }> }> = [];

  constructor(
    private readonly roleOutputFactory: (
      nodeId: string,
    ) => PaperImplementationP1RuntimeReviewRoleOutput,
  ) {}

  async invokeStructuredOutput<T>(input: {
    node_id: string;
    execution_mode: string;
    model_option_id?: string | null;
    messages?: Array<{ role: string; content: string }>;
    mocked_output?: { output: T } | null;
    codex_response?: { output: T } | null;
  }): Promise<TopicSelectionAgentInvocationResult<T>> {
    this.calls += 1;
    if (input.messages) {
      this.recordedMessages.push({
        node_id: input.node_id,
        messages: structuredClone(input.messages),
      });
    }
    const output = (
      input.mocked_output?.output
      ?? input.codex_response?.output
      ?? this.roleOutputFactory(input.node_id)
    ) as T;
    const outputHash = sha256Text(stableStringify(output));
    return {
      status: 'succeeded',
      structured_output: output,
      error_code: null,
      blocker_codes: [],
      warning_codes: [],
      token_budget_gate_result: null,
      provenance: {
        execution_mode: input.execution_mode as 'provider_llm' | 'mocked_llm' | 'codex_assisted',
        model_option_id: input.execution_mode === 'provider_llm'
          ? (input.model_option_id ?? 'paper-implementation.p1.model.v1')
          : null,
        prompt_packet_hash: sha256Text(`prompt:${input.node_id}`),
        structured_output_hash: outputHash,
        response_reuse_ref: null,
        prompt_packet_cache_status: 'miss',
        prompt_packet_cache_result_ref: null,
        prompt_packet_cache_result_hash: null,
        compression_report_ref: null,
        compression_report_hash: null,
        compressed_context_hash: null,
        telemetry: { request_count: input.execution_mode === 'provider_llm' ? 1 : 0 },
      },
      audit_snapshot: { node_id: input.node_id, output_hash: outputHash },
    } as unknown as TopicSelectionAgentInvocationResult<T>;
  }
}

async function setupHarness(views: ClosedInterpretationPacketView[]) {
  const projectRepo = new StaticProjectRepo();

  const resultClaimRepo = new InMemoryPaperImplementationResultClaimDossierRepository();
  const traceRepo = new InMemoryPaperImplementationTraceRepository();
  const validationRepo = new InMemoryPaperImplementationValidationRepository();
  const confirmationRepo = new InMemoryPaperImplementationHumanConfirmationRepository();
  const runtimeRepo = new InMemoryPaperImplementationRuntimeRepository();
  const runtimeAdmission = new PaperImplementationRuntimeAdmissionService({
    repository: runtimeRepo,
    now: () => NOW,
  });

  const viewByPacketId = new Map(views.map((view) => [view.packet.result_interpretation_packet_id, view]));
  const closureByCycleId = new Map(views.map((view) => [view.packet.validation_cycle_id, view.closure]));

  const closedPacketViewReader = {
    findClosedInterpretationPacketView: async (_projectId: string, packetId: string) =>
      viewByPacketId.get(packetId) ?? null,
  };
  const closedCycleSnapshotReader = {
    findStoredClosureByCycle: async (cycleId: string) => {
      const closure = closureByCycleId.get(cycleId);
      if (!closure) return null;
      return {
        implementation_project_id: PROJECT_ID,
        closure,
        idempotency_key: `close:${cycleId}`,
        created_at: NOW,
      };
    },
  };

  const service = new PaperImplementationResultClaimDossierService({
    projectRepository: projectRepo,
    resultClaimRepository: resultClaimRepo,
    traceRepository: traceRepo,
    validationRepository: validationRepo,
    evidenceV2Reader: {
      resolveClaimSupportRunEvidenceUnit: async (input) => ({
        status: 'v2_closed',
        closure_id: CLOSURE_ID,
        run_evidence_unit: {
          run_evidence_unit_id: input.run_evidence_unit_id,
          schema_version: 'v1',
          implementation_project_id: PROJECT_ID,
          validation_cycle_id: CYCLE_ID,
          branch_id: 'branch_001',
          work_order_revision_id: 'wor_001',
          work_order_revision_hash: `sha256:${'a'.repeat(64)}`,
          branch_revision_sequence: 1,
          run_id: 'run_001',
          run_manifest_hash: `sha256:${'b'.repeat(64)}`,
          evidence_candidate_id: 'ec_001',
          evidence_candidate_content_hash: `sha256:${'c'.repeat(64)}`,
          validation_report_id: 'vr_001',
          validation_hash: `sha256:${'d'.repeat(64)}`,
          evaluation_protocol_revision_id: 'ep_1',
          evaluation_protocol_content_hash: `sha256:${'7'.repeat(64)}`,
          content_hash: REU_HASH,
        },
      }),
    },
    confirmationRepository: confirmationRepo,
    feedbackRecorder: {
      recordFeedbackEvent: async () => {
        throw new Error('unused');
      },
    },
    closedCycleSnapshotReader,
    closedPacketViewReader,
    runtimeAdmission,
    now: () => NOW,
  });

  const createCompleteManifest = async (
    manifestId: string,
    targetType: string,
    targetId: string,
  ) => {
    await traceRepo.createTraceManifest(
      {
        trace_manifest_id: manifestId,
        implementation_project_id: PROJECT_ID,
        target_ref: ref(targetType, targetId),
        lineage: emptyTraceLineage(),
        integrity: {
          missing_refs: [],
          broken_refs: [],
          stale_refs: [],
          invalidated_refs: [],
          non_citable_refs: [],
          partial_refs: [],
        },
        trace_status: 'complete',
        broken_ref_count: 0,
        stale_ref_count: 0,
        missing_ref_count: 0,
        non_citable_ref_count: 0,
        trace_policy_version_id: 'trace_policy_v1',
        created_by: 'system',
        created_at: NOW,
      },
      [],
    );
  };

  const createClaimTracePacket = async (
    packetId: string,
    claimId: string,
    manifestId: string,
    statement: string,
    strength: 'tentative' | 'moderate' | 'strong',
  ) => {
    await traceRepo.createClaimTracePacket({
      claim_trace_packet_id: packetId,
      implementation_project_id: PROJECT_ID,
      claim_ref: ref('claim_candidate', claimId),
      claim_statement: statement,
      trace_manifest_ref: ref('trace_manifest', manifestId),
      trace_manifest_id: manifestId,
      lineage: emptyTraceLineage(),
      challenge: {
        challenging_result_refs: [],
        counter_evidence_refs: [],
        unresolved_objections: [],
      },
      scope: {
        dataset_scope: 'Pinned CLEF TAR benchmark subset.',
      },
      boundary: {
        forbidden_overclaims: ['universal superiority across all domains'],
        claim_strength: strength,
        human_confirmation_required: strength === 'strong',
      },
      created_by: 'system',
      created_at: NOW,
    });
  };

  const createPassedGateResult = async (gateResultId: string, manifestId: string) => {
    const gate: TraceGateResult = {
      gate_result_id: gateResultId,
      implementation_project_id: PROJECT_ID,
      trace_manifest_id: manifestId,
      gate_status: 'passed',
      trace_status: 'complete',
      blocker_codes: [],
      repair_queue_item_refs: [],
      created_at: NOW,
    };
    await traceRepo.createTraceGateResult(gate);
  };

  return {
    projectRepo,
    resultClaimRepo,
    traceRepo,
    confirmationRepo,
    runtimeAdmission,
    closedPacketViewReader,
    service,
    createCompleteManifest,
    createClaimTracePacket,
    createPassedGateResult,
  };
}

function buildStrongClaimRequest(
  claimId: string,
  manifestId: string,
  claimTracePacketId: string,
  confirmationId: string | null,
  overrides: Partial<CreateClaimCandidateRequest> = {},
): CreateClaimCandidateRequest {
  return {
    claim_candidate_id: claimId,
    claim_type: 'empirical_finding',
    claim_statement: 'Pinned protocol improves precision on the bounded evaluation subset.',
    claim_strength: 'strong',
    result_interpretation_packet_ids: [PACKET_ID],
    support_refs: [ref('run_evidence_unit', REU_ID, REU_HASH)],
    challenge_refs: [],
    scope: {
      population_scope: 'CLEF 2017 test topics',
      method_scope: 'Order-preserving calibration',
      dataset_scope: 'Pinned CLEF TAR benchmark subset.',
      metric_scope: 'Recall@95% and WSS@95%',
      negative_scope_notes: ['Not tested outside CLEF TAR.'],
      excluded_scope_notes: [],
    },
    boundary: {
      rationale: 'Supported by closed primary comparison within pinned benchmark.',
      forbidden_overclaims: ['universal superiority across all domains'],
      hidden_counter_evidence_refs: [],
      required_followup_refs: [],
      human_confirmation_ref: confirmationId ? ref('human_confirmation_record', confirmationId) : null,
    },
    trace_manifest_id: manifestId,
    claim_trace_packet_id: claimTracePacketId,
    ...overrides,
  };
}

describe('T-159 Phase 2C: PI-GAP-11 content-bound P1 runtime review gate & post-closure dossier audit assembly', () => {
  it('enforces content-bound non-fixture P1 review or bound Human override on strong claims while keeping bounded moderate claims on the fast path', async () => {
    const view = makeClosedPacketView({ disposition: 'positive', claimCeiling: 'strong' });
    const h = await setupHarness([view]);

    // 1. Low-risk bounded moderate claim succeeds via deterministic fast path with zero P1 artifacts.
    await h.createCompleteManifest('tm_mod_1', 'claim_candidate', 'claim_mod_1');
    await h.createClaimTracePacket('ctp_mod_1', 'claim_mod_1', 'tm_mod_1', 'Bounded moderate observation.', 'moderate');
    const moderateClaim = await h.service.createClaimCandidate(
      PROJECT_ID,
      buildStrongClaimRequest('claim_mod_1', 'tm_mod_1', 'ctp_mod_1', null, {
        claim_statement: 'Bounded moderate observation.',
        claim_strength: 'moderate',
      }),
    );
    assert.equal(moderateClaim.claim_strength, 'moderate');

    // 2. Strong claim without P1 review or bound p1_runtime_review_override fails closed (409 P1_RUNTIME_REVIEW_REQUIRED).
    const strongClaimId = 'claim_strong_1';
    await h.createCompleteManifest('tm_strong_1', 'claim_candidate', strongClaimId);
    await h.createClaimTracePacket(
      'ctp_strong_1',
      strongClaimId,
      'tm_strong_1',
      'Pinned protocol improves precision on the bounded evaluation subset.',
      'strong',
    );
    await h.confirmationRepo.createHumanConfirmationRecord({
      confirmation_record_id: 'hc_strong_no_override',
      implementation_project_id: PROJECT_ID,
      confirmation_scope: 'strong_claim_acceptance',
      target_refs: [ref('claim_candidate', strongClaimId)],
      reviewed_sources: [],
      gate_result_refs: [],
      rationale: 'Human signed strong claim without P1 debate or explicit override.',
      confirmed_by_actor_type: 'human',
      confirmed_by_actor_id: 'researcher_1',
      status: 'active',
      created_at: NOW,
    });
    const strongReq = buildStrongClaimRequest(
      strongClaimId,
      'tm_strong_1',
      'ctp_strong_1',
      'hc_strong_no_override',
    );
    await assert.rejects(
      () => h.service.createClaimCandidate(PROJECT_ID, strongReq),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.statusCode, 409);
        assert.equal(error.details?.reason_code, 'P1_RUNTIME_REVIEW_REQUIRED');
        assert.equal(error.details?.required_slot_id, PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID);
        return true;
      },
    );

    // 3. Hash-valid admitted mocked_llm fixture artifact MUST be rejected (P1_RUNTIME_REVIEW_FIXTURE_NOT_ALLOWED).
    const buildRoleOutputs = (statement: string): Record<string, PaperImplementationP1RuntimeReviewRoleOutput> => {
      const [r1, r2, r3] = PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_REVIEW_ROLE_SLOT_IDS;
      const baseProposal = {
        claim_type: strongReq.claim_type,
        claim_statement: statement,
        claim_strength: strongReq.claim_strength,
        support_refs: strongReq.support_refs,
        challenge_refs: strongReq.challenge_refs ?? [],
        scope: strongReq.scope,
        boundary_rationale: strongReq.boundary.rationale,
        forbidden_overclaims: strongReq.boundary.forbidden_overclaims,
        hidden_counter_evidence_refs: strongReq.boundary.hidden_counter_evidence_refs,
        required_followup_refs: strongReq.boundary.required_followup_refs,
      };
      return {
        [r1]: {
          role_slot_id: r1,
          role_status: 'passed',
          summary: 'Boundary critic passed.',
          cited_source_refs: [ref('result_interpretation_packet', PACKET_ID, PACKET_HASH)],
          blocker_codes: [],
          warning_codes: [],
          claim_proposal: null,
          dossier_proposal: null,
          scenario_outputs: [],
        },
        [r2]: {
          role_slot_id: r2,
          role_status: 'passed',
          summary: 'Evidence skeptic passed.',
          cited_source_refs: [ref('run_evidence_unit', REU_ID, REU_HASH)],
          blocker_codes: [],
          warning_codes: [],
          claim_proposal: null,
          dossier_proposal: null,
          scenario_outputs: [],
        },
        [r3]: {
          role_slot_id: r3,
          role_status: 'passed',
          summary: 'Adjudicator passed.',
          cited_source_refs: [ref('run_evidence_unit', REU_ID, REU_HASH)],
          blocker_codes: [],
          warning_codes: [],
          claim_proposal: baseProposal,
          dossier_proposal: null,
          scenario_outputs: [],
        },
      };
    };

    const claimDebateSourceRefs = [
      ref('claim_candidate', strongClaimId),
      ref('result_interpretation_packet', PACKET_ID, PACKET_HASH),
      ref('trace_manifest', 'tm_strong_1'),
      ref('claim_trace_packet', 'ctp_strong_1'),
      ref('run_evidence_unit', REU_ID, REU_HASH),
      ref('human_confirmation_record', 'hc_strong_no_override'),
    ];
    const claimDebateSourceHashes = [
      sha256Text(strongClaimId),
      PACKET_HASH.replace(/^sha256:/, ''),
      sha256Text('tm_strong_1'),
      sha256Text('ctp_strong_1'),
      REU_HASH.replace(/^sha256:/, ''),
      sha256Text('hc_strong_no_override'),
    ];

    const mockedOutputs = buildRoleOutputs(strongReq.claim_statement);
    const orchestrator = new ControlledP1Orchestrator((nodeId) => mockedOutputs[nodeId]!);
    const p1Service = new PaperImplementationP1RuntimeReviewService({
      projectRepository: h.projectRepo,
      runtimeAdmission: h.runtimeAdmission,
      agentOrchestrator: orchestrator,
      closedPacketViewReader: h.closedPacketViewReader,
      now: () => NOW,
    });

    const fixtureRun = await p1Service.runClaimBoundaryDebate(PROJECT_ID, {
      run_mode: 'mock',
      execution_mode: 'mocked_llm',
      model_profile_id: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID,
      // Deliberately target result_interpretation_packet (Astra P1-1): claim_candidate sits in source_refs!
      target_ref: ref('result_interpretation_packet', PACKET_ID, PACKET_HASH),
      input_snapshot_ref: ref('implementation_input_snapshot', 'snap_fixture_1'),
      input_snapshot_hash: sha256Text('snap_fixture_1'),
      source_refs: claimDebateSourceRefs,
      source_hashes: claimDebateSourceHashes,
      mocked_role_outputs: mockedOutputs,
    } as RunPaperImplementationP1RuntimeReviewRequest);
    assert.equal(fixtureRun.status, 'passed');
    assert.ok(fixtureRun.final_runtime_artifact);

    await assert.rejects(
      () => h.service.createClaimCandidate(PROJECT_ID, {
        ...strongReq,
        p1_review_artifact_ref: ref(
          'paper_implementation_runtime_artifact',
          fixtureRun.final_runtime_artifact!.runtime_artifact_id,
          fixtureRun.final_runtime_artifact!.final_artifact_hash,
        ),
        p1_review_artifact_hash: fixtureRun.final_runtime_artifact!.final_artifact_hash,
      }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.statusCode, 409);
        assert.equal(error.details?.reason_code, 'P1_RUNTIME_REVIEW_FIXTURE_NOT_ALLOWED');
        return true;
      },
    );

    // 4. Non-fixture provider_llm admitted artifact rejects tampered claim_statement (P1_RUNTIME_REVIEW_CONTENT_MISMATCH)
    // and rejects stale packet hash (P1_RUNTIME_REVIEW_STALE_OR_UNADMITTED), then succeeds on exact match!
    const blindP1Service = new PaperImplementationP1RuntimeReviewService({
      projectRepository: h.projectRepo,
      runtimeAdmission: h.runtimeAdmission,
      agentOrchestrator: new ControlledP1Orchestrator((nodeId) => mockedOutputs[nodeId]!),
      now: () => NOW,
    });
    const staleRun = await blindP1Service.runClaimBoundaryDebate(PROJECT_ID, {
      run_mode: 'product',
      execution_mode: 'provider_llm',
      model_profile_id: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID,
      target_ref: ref('result_interpretation_packet', PACKET_ID, `sha256:${'f'.repeat(64)}`),
      input_snapshot_ref: ref('implementation_input_snapshot', 'snap_stale_1'),
      input_snapshot_hash: sha256Text('snap_stale_1'),
      source_refs: claimDebateSourceRefs.map((item) =>
        item.ref_type === 'result_interpretation_packet'
          ? { ...item, version_id: `sha256:${'f'.repeat(64)}` }
          : item,
      ),
      source_hashes: claimDebateSourceHashes.map((hash, idx) =>
        idx === 1 ? 'f'.repeat(64) : hash,
      ),
    });
    assert.equal(staleRun.status, 'passed');
    await assert.rejects(
      () => h.service.createClaimCandidate(PROJECT_ID, {
        ...strongReq,
        p1_review_artifact_ref: ref(
          'paper_implementation_runtime_artifact',
          staleRun.final_runtime_artifact!.runtime_artifact_id,
          staleRun.final_runtime_artifact!.final_artifact_hash,
        ),
      }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.details?.reason_code, 'P1_RUNTIME_REVIEW_STALE_OR_UNADMITTED');
        return true;
      },
    );

    const realRun = await p1Service.runClaimBoundaryDebate(PROJECT_ID, {
      run_mode: 'product',
      execution_mode: 'provider_llm',
      model_profile_id: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID,
      target_ref: ref('result_interpretation_packet', PACKET_ID, PACKET_HASH),
      input_snapshot_ref: ref('implementation_input_snapshot', 'snap_real_1'),
      input_snapshot_hash: sha256Text('snap_real_1'),
      source_refs: claimDebateSourceRefs,
      source_hashes: claimDebateSourceHashes,
    });
    assert.equal(realRun.status, 'passed');

    // Tampered wording after debate -> rejected (P1_RUNTIME_REVIEW_CONTENT_MISMATCH)!
    await assert.rejects(
      () => h.service.createClaimCandidate(PROJECT_ID, {
        ...strongReq,
        claim_statement: 'Tampered wording claiming larger gains than debated.',
        p1_review_artifact_ref: ref(
          'paper_implementation_runtime_artifact',
          realRun.final_runtime_artifact!.runtime_artifact_id,
          realRun.final_runtime_artifact!.final_artifact_hash,
        ),
      }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.details?.reason_code, 'P1_RUNTIME_REVIEW_CONTENT_MISMATCH');
        return true;
      },
    );

    // Tampered challenge_refs ownership (title_card_id) after debate -> rejected (P1_RUNTIME_REVIEW_CONTENT_MISMATCH)
    // AND changes hashClaimBoundaryP1OverridePayload!
    const baseClaimOverrideHash = hashClaimBoundaryP1OverridePayload(strongReq, [view.packet]);
    const alteredTitleCardReq: CreateClaimCandidateRequest = {
      ...strongReq,
      challenge_refs: [{ ...ref('run_evidence_unit', 'reu_challenge_1'), title_card_id: 'tc_other_card' }],
    };
    assert.notEqual(
      hashClaimBoundaryP1OverridePayload(alteredTitleCardReq, [view.packet]),
      baseClaimOverrideHash,
    );
    await assert.rejects(
      () => h.service.createClaimCandidate(PROJECT_ID, {
        ...alteredTitleCardReq,
        p1_review_artifact_ref: ref(
          'paper_implementation_runtime_artifact',
          realRun.final_runtime_artifact!.runtime_artifact_id,
          realRun.final_runtime_artifact!.final_artifact_hash,
        ),
      }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.details?.reason_code, 'P1_RUNTIME_REVIEW_CONTENT_MISMATCH');
        return true;
      },
    );

    // Explicit p1_review_artifact_hash WITHOUT p1_review_artifact_ref must be honored during discovery:
    // a wrong hash pin must fail closed even though a valid admitted artifact exists!
    await assert.rejects(
      () => h.service.createClaimCandidate(PROJECT_ID, {
        ...strongReq,
        p1_review_artifact_hash: `sha256:${'0'.repeat(64)}`,
      }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.details?.reason_code, 'P1_RUNTIME_REVIEW_STALE_OR_UNADMITTED');
        return true;
      },
    );

    // Conflicting ref.version_id vs p1_review_artifact_hash must fail closed too!
    await assert.rejects(
      () => h.service.createClaimCandidate(PROJECT_ID, {
        ...strongReq,
        p1_review_artifact_ref: ref(
          'paper_implementation_runtime_artifact',
          realRun.final_runtime_artifact!.runtime_artifact_id,
          realRun.final_runtime_artifact!.final_artifact_hash,
        ),
        p1_review_artifact_hash: `sha256:${'e'.repeat(64)}`,
      }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.details?.reason_code, 'P1_RUNTIME_REVIEW_STALE_OR_UNADMITTED');
        return true;
      },
    );

    // Conflicting packet ref.version_id vs source_hashes[i] must be rejected at BOTH runtime preflight AND admission!
    await assert.rejects(
      () => p1Service.runClaimBoundaryDebate(PROJECT_ID, {
        run_mode: 'product',
        execution_mode: 'provider_llm',
        model_profile_id: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID,
        target_ref: ref('result_interpretation_packet', PACKET_ID, PACKET_HASH),
        input_snapshot_ref: ref('implementation_input_snapshot', 'snap_conflicting_pkt'),
        input_snapshot_hash: sha256Text('snap_conflicting_pkt'),
        source_refs: claimDebateSourceRefs,
        source_hashes: claimDebateSourceHashes.map((hashValue, idx) =>
          claimDebateSourceRefs[idx]!.ref_type === 'result_interpretation_packet'
            ? 'a'.repeat(64)
            : hashValue,
        ),
      }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.details?.reason_code, 'CLOSED_INTERPRETATION_PACKET_HASH_MISMATCH');
        return true;
      },
    );

    // Even if a P1 service without closedPacketViewReader admitted an artifact with conflicting packet source_hashes,
    // dossier/claim admission MUST reject it (never accept ref.version_id || source_hashes[i]).
    const conflictingPacketRun = await blindP1Service.runClaimBoundaryDebate(PROJECT_ID, {
      run_mode: 'product',
      execution_mode: 'provider_llm',
      model_profile_id: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID,
      target_ref: ref('result_interpretation_packet', PACKET_ID, PACKET_HASH),
      input_snapshot_ref: ref('implementation_input_snapshot', 'snap_blind_conflict'),
      input_snapshot_hash: sha256Text('snap_blind_conflict'),
      source_refs: claimDebateSourceRefs,
      source_hashes: claimDebateSourceHashes.map((hashValue, idx) =>
        claimDebateSourceRefs[idx]!.ref_type === 'result_interpretation_packet'
          ? 'b'.repeat(64)
          : hashValue,
      ),
    });
    assert.equal(conflictingPacketRun.status, 'passed');
    await assert.rejects(
      () => h.service.createClaimCandidate(PROJECT_ID, {
        ...strongReq,
        p1_review_artifact_ref: ref(
          'paper_implementation_runtime_artifact',
          conflictingPacketRun.final_runtime_artifact!.runtime_artifact_id,
          conflictingPacketRun.final_runtime_artifact!.final_artifact_hash,
        ),
      }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.details?.reason_code, 'P1_RUNTIME_REVIEW_STALE_OR_UNADMITTED');
        return true;
      },
    );

    // Exact match via explicit p1_review_artifact_hash (without ref) with fresh confirmation ref attached AFTER debate -> succeeds!
    const createdStrong = await h.service.createClaimCandidate(PROJECT_ID, {
      ...strongReq,
      p1_review_artifact_hash: realRun.final_runtime_artifact!.final_artifact_hash!,
    });
    assert.equal(createdStrong.claim_candidate_id, strongClaimId);

    // 5. Bound single-use Human override works without a P1 artifact, and non-human override is rejected.
    const overrideClaimId = 'claim_strong_override';
    await h.createCompleteManifest('tm_strong_override', 'claim_candidate', overrideClaimId);
    await h.createClaimTracePacket(
      'ctp_strong_override',
      overrideClaimId,
      'tm_strong_override',
      'Override-approved strong finding on pinned benchmark.',
      'strong',
    );
    const overrideReq = buildStrongClaimRequest(
      overrideClaimId,
      'tm_strong_override',
      'ctp_strong_override',
      'hc_non_human_override',
      { claim_statement: 'Override-approved strong finding on pinned benchmark.' },
    );
    const overrideHash = hashClaimBoundaryP1OverridePayload(overrideReq, [view.packet]);
    await h.confirmationRepo.createHumanConfirmationRecord({
      confirmation_record_id: 'hc_non_human_override',
      implementation_project_id: PROJECT_ID,
      confirmation_scope: 'strong_claim_acceptance',
      target_refs: [ref('claim_candidate', overrideClaimId)],
      reviewed_sources: [
        { source_ref: ref('p1_runtime_review_override', overrideClaimId), source_hash: overrideHash },
      ],
      gate_result_refs: [],
      rationale: 'Non-human actor attempting override.',
      confirmed_by_actor_type: 'llm',
      confirmed_by_actor_id: 'agent_1',
      status: 'active',
      created_at: NOW,
    });
    await assert.rejects(
      () => h.service.createClaimCandidate(PROJECT_ID, overrideReq),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.details?.reason_code, 'P1_RUNTIME_REVIEW_REQUIRED');
        return true;
      },
    );

    await h.confirmationRepo.createHumanConfirmationRecord({
      confirmation_record_id: 'hc_human_override',
      implementation_project_id: PROJECT_ID,
      confirmation_scope: 'strong_claim_acceptance',
      target_refs: [ref('claim_candidate', overrideClaimId)],
      reviewed_sources: [
        { source_ref: ref('p1_runtime_review_override', overrideClaimId), source_hash: overrideHash },
      ],
      gate_result_refs: [],
      rationale: 'Human reviewed strong finding and explicitly waived P1 debate.',
      confirmed_by_actor_type: 'human',
      confirmed_by_actor_id: 'researcher_1',
      status: 'active',
      created_at: NOW,
    });
    const createdByOverride = await h.service.createClaimCandidate(PROJECT_ID, {
      ...overrideReq,
      boundary: {
        ...overrideReq.boundary,
        human_confirmation_ref: ref('human_confirmation_record', 'hc_human_override'),
      },
    });
    assert.equal(createdByOverride.claim_candidate_id, overrideClaimId);
    const consumedOverride = await h.confirmationRepo.findHumanConfirmationRecordById(
      PROJECT_ID,
      'hc_human_override',
    );
    assert.ok(consumedOverride?.consumed_at);
  });

  it('assembles real closed_validation_cycle_snapshot_refs in post-closure P1 dossier audit and materializes a consequential negative-closure ready dossier end-to-end', async () => {
    const failedRunRef = ref('run_evidence_unit', 'reu_failed_1', `sha256:${'9'.repeat(64)}`);
    const negativeView = makeClosedPacketView({
      disposition: 'negative',
      gateStatus: 'passed_with_risk',
      claimCeiling: 'moderate',
      failedRunRefs: [failedRunRef],
    });
    const h = await setupHarness([negativeView]);

    const claimId = 'claim_neg_1';
    await h.createCompleteManifest('tm_claim_neg_1', 'claim_candidate', claimId);
    await h.createClaimTracePacket('ctp_claim_neg_1', claimId, 'tm_claim_neg_1', 'Negative result bounded to pinned benchmark.', 'moderate');
    const persistedClaim = await h.service.createClaimCandidate(
      PROJECT_ID,
      buildStrongClaimRequest(claimId, 'tm_claim_neg_1', 'ctp_claim_neg_1', null, {
        claim_statement: 'Negative result bounded to pinned benchmark.',
        claim_strength: 'moderate',
      }),
    );
    const persistedClaimHash = hashPersistedClaimCandidateForP1Binding(persistedClaim);

    const dossierId = 'dossier_neg_1';
    await h.createCompleteManifest('tm_dossier_neg_1', 'implementation_dossier', dossierId);
    await h.createPassedGateResult('gate_dossier_neg_1', 'tm_dossier_neg_1');

    // Risky dossier_export confirmation (without p1_runtime_review_override, because P1 audit will satisfy the gate!).
    await h.confirmationRepo.createHumanConfirmationRecord({
      confirmation_record_id: 'hc_dossier_neg_1',
      implementation_project_id: PROJECT_ID,
      confirmation_scope: 'dossier_export',
      target_refs: [ref('implementation_dossier', dossierId)],
      reviewed_sources: [
        { source_ref: ref('result_interpretation_packet', PACKET_ID), source_hash: PACKET_HASH },
        { source_ref: ref('validation_cycle_closure', CLOSURE_ID), source_hash: CLOSURE_HASH },
      ],
      gate_result_refs: [],
      rationale: 'Human approved risky negative result dossier export.',
      confirmed_by_actor_type: 'human',
      confirmed_by_actor_id: 'researcher_1',
      status: 'active',
      created_at: NOW,
    });

    const [d1, d2, d3] = PAPER_IMPLEMENTATION_DOSSIER_READINESS_REVIEW_ROLE_SLOT_IDS;
    const roleOutputs: Record<string, PaperImplementationP1RuntimeReviewRoleOutput> = {
      [d1]: {
        role_slot_id: d1,
        role_status: 'passed',
        summary: 'Readiness reviewer verified negative accounting.',
        cited_source_refs: [ref('result_interpretation_packet', PACKET_ID, PACKET_HASH)],
        blocker_codes: [],
        warning_codes: [],
        claim_proposal: null,
        dossier_proposal: null,
        scenario_outputs: [],
      },
      [d2]: {
        role_slot_id: d2,
        role_status: 'passed',
        summary: 'Blocker skeptic confirmed no unresolved blockers.',
        cited_source_refs: [ref('claim_candidate', claimId)],
        blocker_codes: [],
        warning_codes: [],
        claim_proposal: null,
        dossier_proposal: null,
        scenario_outputs: [],
      },
      [d3]: {
        role_slot_id: d3,
        role_status: 'passed',
        summary: 'Scenario adjudicator approved ready_for_writing.',
        cited_source_refs: [ref('result_interpretation_packet', PACKET_ID, PACKET_HASH)],
        blocker_codes: [],
        warning_codes: [],
        claim_proposal: null,
        dossier_proposal: {
          dossier_status: 'ready_for_writing',
          failed_run_refs: [],
          inconclusive_run_refs: [],
          negative_result_refs: [],
          excluded_stale_or_invalidated_evidence_refs: [],
          experiment_limitations: ['Negative comparison on bounded CLEF TAR subset.'],
          admitted_claim_refs: [ref('claim_candidate', claimId)],
          rejected_claim_refs: [],
          forbidden_overclaims: ['universal superiority across all domains'],
          claim_ceiling: 'moderate',
          readiness_blocker_refs: [],
          readiness_warning_refs: [],
          readiness_notes: ['Post-closure audit verified closed cycle snapshot and negative primary comparison fact.'],
          reopen_condition: null,
          abandon_reason: null,
        },
        scenario_outputs: [],
      },
    };

    const orchestrator = new ControlledP1Orchestrator((nodeId) => roleOutputs[nodeId]!);
    const p1Service = new PaperImplementationP1RuntimeReviewService({
      projectRepository: h.projectRepo,
      runtimeAdmission: h.runtimeAdmission,
      agentOrchestrator: orchestrator,
      closedPacketViewReader: h.closedPacketViewReader,
      claimCandidateReader: h.resultClaimRepo,
      now: () => NOW,
    });

    const sourceRefs = [
      ref('result_interpretation_packet', PACKET_ID, PACKET_HASH),
      ref('claim_candidate', claimId),
      ref('claim_trace_packet', 'ctp_claim_neg_1'),
      ref('trace_manifest', 'tm_dossier_neg_1'),
      ref('gate_result', 'gate_dossier_neg_1'),
      ref('human_confirmation_record', 'hc_dossier_neg_1'),
    ];
    const sourceHashes = [
      PACKET_HASH.replace(/^sha256:/, ''),
      persistedClaimHash,
      sha256Text('ctp_claim_neg_1'),
      sha256Text('tm_dossier_neg_1'),
      sha256Text('gate_dossier_neg_1'),
      sha256Text('hc_dossier_neg_1'),
    ];

    // Non-authoritative claim hash (e.g. sha256Text(claimId)) must fail closed at review preflight BEFORE invoking any model!
    await assert.rejects(
      () => p1Service.runDossierReadinessAudit(PROJECT_ID, {
        run_mode: 'product',
        execution_mode: 'provider_llm',
        model_profile_id: PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
        target_ref: ref('implementation_dossier', dossierId),
        input_snapshot_ref: ref('implementation_input_snapshot', 'snap_dossier_bad_claim_hash'),
        input_snapshot_hash: sha256Text('snap_dossier_bad_claim_hash'),
        source_refs: sourceRefs,
        source_hashes: sourceHashes.map((hashValue, idx) =>
          sourceRefs[idx]!.ref_type === 'claim_candidate' ? sha256Text(claimId) : hashValue,
        ),
      }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.details?.reason_code, 'CLAIM_CANDIDATE_CONTENT_HASH_MISMATCH');
        return true;
      },
    );
    assert.equal(orchestrator.calls, 0);

    // Even if an audit artifact was admitted without claimCandidateReader using a stale claim hash,
    // dossier admission MUST reject it (P1_RUNTIME_REVIEW_STALE_OR_UNADMITTED).
    const unverifiedClaimP1Service = new PaperImplementationP1RuntimeReviewService({
      projectRepository: h.projectRepo,
      runtimeAdmission: h.runtimeAdmission,
      agentOrchestrator: new ControlledP1Orchestrator((nodeId) => roleOutputs[nodeId]!),
      closedPacketViewReader: h.closedPacketViewReader,
      now: () => NOW,
    });
    const staleClaimAuditRun = await unverifiedClaimP1Service.runDossierReadinessAudit(PROJECT_ID, {
      run_mode: 'product',
      execution_mode: 'provider_llm',
      model_profile_id: PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
      target_ref: ref('implementation_dossier', dossierId),
      input_snapshot_ref: ref('implementation_input_snapshot', 'snap_dossier_unverified_claim'),
      input_snapshot_hash: sha256Text('snap_dossier_unverified_claim'),
      source_refs: sourceRefs,
      source_hashes: sourceHashes.map((hashValue, idx) =>
        sourceRefs[idx]!.ref_type === 'claim_candidate' ? sha256Text(claimId) : hashValue,
      ),
    });
    assert.equal(staleClaimAuditRun.status, 'passed');
    const staleClaimAssembled = staleClaimAuditRun.final_runtime_artifact!.artifact_payload
      .domain_gate_request as unknown as CreateImplementationDossierRequest;
    await assert.rejects(
      () => h.service.createImplementationDossier(PROJECT_ID, {
        ...staleClaimAssembled,
        p1_review_artifact_ref: ref(
          'paper_implementation_runtime_artifact',
          staleClaimAuditRun.final_runtime_artifact!.runtime_artifact_id,
          staleClaimAuditRun.final_runtime_artifact!.final_artifact_hash,
        ),
      }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.details?.reason_code, 'P1_RUNTIME_REVIEW_STALE_OR_UNADMITTED');
        return true;
      },
    );

    // Stale packet version hash in audit source_refs must fail closed before invoking any model!
    await assert.rejects(
      () => p1Service.runDossierReadinessAudit(PROJECT_ID, {
        run_mode: 'product',
        execution_mode: 'provider_llm',
        model_profile_id: PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
        target_ref: ref('implementation_dossier', dossierId),
        input_snapshot_ref: ref('implementation_input_snapshot', 'snap_dossier_stale'),
        input_snapshot_hash: sha256Text('snap_dossier_stale'),
        source_refs: sourceRefs.map((item) =>
          item.ref_type === 'result_interpretation_packet'
            ? { ...item, version_id: `sha256:${'f'.repeat(64)}` }
            : item,
        ),
        source_hashes: sourceHashes,
      }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.details?.reason_code, 'CLOSED_INTERPRETATION_PACKET_HASH_MISMATCH');
        return true;
      },
    );
    assert.equal(orchestrator.calls, 0);

    // Run real provider_llm post-closure audit -> domain_gate_request MUST carry server-resolved
    // closed_validation_cycle_snapshot_refs, negative primary comparison fact ref, failed_run_refs, and human_confirmation_ref!
    const auditRun = await p1Service.runDossierReadinessAudit(PROJECT_ID, {
      run_mode: 'product',
      execution_mode: 'provider_llm',
      model_profile_id: PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
      target_ref: ref('implementation_dossier', dossierId),
      input_snapshot_ref: ref('implementation_input_snapshot', 'snap_dossier_real'),
      input_snapshot_hash: sha256Text('snap_dossier_real'),
      source_refs: sourceRefs,
      source_hashes: sourceHashes,
    });
    assert.equal(
      auditRun.status,
      'passed',
      JSON.stringify({
        blockers: auditRun.blocker_codes,
        warnings: auditRun.warning_codes,
        failure: auditRun.final_runtime_artifact?.artifact_payload.runtime_failure_code,
      }),
    );
    const assembled = auditRun.final_runtime_artifact!.artifact_payload
      .domain_gate_request as unknown as CreateImplementationDossierRequest;
    assert.deepEqual(assembled.closed_validation_cycle_snapshot_refs, [
      {
        validation_cycle_id: CYCLE_ID,
        closure_id: CLOSURE_ID,
        closure_snapshot_hash: CLOSURE_HASH,
      },
    ]);
    assert.ok(
      assembled.experiment_section.negative_result_refs.some(
        (item) => item.ref_id === COMPARISON_FACT_ID && item.version_id === COMPARISON_FACT_HASH,
      ),
    );
    assert.ok(
      assembled.experiment_section.failed_run_refs.some((item) => item.ref_id === failedRunRef.ref_id),
    );
    assert.equal(assembled.readiness.human_confirmation_ref?.ref_id, 'hc_dossier_neg_1');

    // Tampered dossier submission against this P1 audit must fail closed (P1_RUNTIME_REVIEW_CONTENT_MISMATCH).
    await assert.rejects(
      () => h.service.createImplementationDossier(PROJECT_ID, {
        ...assembled,
        claim_section: {
          ...assembled.claim_section,
          forbidden_overclaims: ['universal superiority across all domains', 'silently added tampering note'],
        },
        p1_review_artifact_ref: ref(
          'paper_implementation_runtime_artifact',
          auditRun.final_runtime_artifact!.runtime_artifact_id,
          auditRun.final_runtime_artifact!.final_artifact_hash,
        ),
      }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.details?.reason_code, 'P1_RUNTIME_REVIEW_CONTENT_MISMATCH');
        return true;
      },
    );

    // End-to-end Domain Gate materialization of the admitted post-closure P1 audit artifact succeeds!
    const domainGate = new PaperImplementationRuntimeDomainGateService({
      runtimeAdmission: h.runtimeAdmission,
      resultClaimDossier: h.service,
    });
    const materialized = await domainGate.materializeFinalRuntimeArtifact(
      PROJECT_ID,
      auditRun.final_runtime_artifact!.runtime_artifact_id,
    );
    assert.equal(materialized.status, 'materialized');
    assert.equal(materialized.domain_artifact_ref.ref_type, 'implementation_dossier');
    assert.equal(materialized.domain_artifact_ref.ref_id, dossierId);
  });

  it('supports low-risk fast path for clean dossiers, dedicated Human override for non-risky consequential dossiers, and read-only recommended_p1_reviews on scientific handoff', async () => {
    const cleanView = makeClosedPacketView({
      disposition: 'positive',
      gateStatus: 'passed',
      claimCeiling: 'strong',
      failedRunRefs: [],
    });
    const h = await setupHarness([cleanView]);

    // 1. Clean single-cycle passed + bounded moderate claim + 0 failed/inconclusive runs -> low-risk deterministic fast path!
    await h.createCompleteManifest('tm_c_mod', 'claim_candidate', 'claim_clean_mod');
    await h.createClaimTracePacket('ctp_c_mod', 'claim_clean_mod', 'tm_c_mod', 'Bounded positive finding.', 'moderate');
    const modClaim = await h.service.createClaimCandidate(
      PROJECT_ID,
      buildStrongClaimRequest('claim_clean_mod', 'tm_c_mod', 'ctp_c_mod', null, {
        claim_statement: 'Bounded positive finding.',
        claim_strength: 'moderate',
      }),
    );

    await h.createCompleteManifest('tm_d_clean', 'implementation_dossier', 'dossier_clean');
    await h.createPassedGateResult('gate_d_clean', 'tm_d_clean');
    const cleanDossier = await h.service.createImplementationDossier(PROJECT_ID, {
      dossier_id: 'dossier_clean',
      dossier_status: 'ready_for_writing',
      result_interpretation_packet_ids: [PACKET_ID],
      claim_candidate_ids: [modClaim.claim_candidate_id],
      claim_trace_packet_ids: ['ctp_c_mod'],
      closed_validation_cycle_snapshot_refs: [
        { validation_cycle_id: CYCLE_ID, closure_id: CLOSURE_ID, closure_snapshot_hash: CLOSURE_HASH },
      ],
      experiment_section: {
        failed_run_refs: [],
        inconclusive_run_refs: [],
        negative_result_refs: [],
        excluded_stale_or_invalidated_evidence_refs: [],
        experiment_limitations: ['Bounded dataset.'],
      },
      claim_section: {
        admitted_claim_refs: [ref('claim_candidate', modClaim.claim_candidate_id)],
        rejected_claim_refs: [],
        forbidden_overclaims: ['universal superiority across all domains'],
        claim_ceiling: 'moderate',
      },
      readiness: {
        readiness_gate_result_id: 'gate_d_clean',
        blocker_refs: [],
        warning_refs: [],
        readiness_notes: ['Clean fast path.'],
      },
      trace_manifest_id: 'tm_d_clean',
    });
    assert.equal(cleanDossier.dossier_status, 'ready_for_writing');

    // 2. Clean passed cycle admitting a STRONG claim is consequential -> requires P1 audit or dedicated active Human override.
    await h.createCompleteManifest('tm_c_strong', 'claim_candidate', 'claim_clean_strong');
    await h.createClaimTracePacket('ctp_c_strong', 'claim_clean_strong', 'tm_c_strong', 'Strong bounded finding.', 'strong');
    const strongClaimReq = buildStrongClaimRequest('claim_clean_strong', 'tm_c_strong', 'ctp_c_strong', 'hc_c_strong', {
      claim_statement: 'Strong bounded finding.',
      claim_strength: 'strong',
    });
    const claimOverrideHash = hashClaimBoundaryP1OverridePayload(strongClaimReq, [cleanView.packet]);
    await h.confirmationRepo.createHumanConfirmationRecord({
      confirmation_record_id: 'hc_c_strong',
      implementation_project_id: PROJECT_ID,
      confirmation_scope: 'strong_claim_acceptance',
      target_refs: [ref('claim_candidate', 'claim_clean_strong')],
      reviewed_sources: [
        { source_ref: ref('p1_runtime_review_override', 'claim_clean_strong'), source_hash: claimOverrideHash },
      ],
      gate_result_refs: [],
      rationale: 'Human override for strong claim.',
      confirmed_by_actor_type: 'human',
      confirmed_by_actor_id: 'researcher_1',
      status: 'active',
      created_at: NOW,
    });
    const strongClaim = await h.service.createClaimCandidate(PROJECT_ID, strongClaimReq);

    await h.createCompleteManifest('tm_d_strong', 'implementation_dossier', 'dossier_with_strong_claim');
    await h.createPassedGateResult('gate_d_strong', 'tm_d_strong');
    const strongDossierReq: CreateImplementationDossierRequest = {
      dossier_id: 'dossier_with_strong_claim',
      dossier_status: 'ready_for_writing',
      result_interpretation_packet_ids: [PACKET_ID],
      claim_candidate_ids: [strongClaim.claim_candidate_id],
      claim_trace_packet_ids: ['ctp_c_strong'],
      closed_validation_cycle_snapshot_refs: [
        { validation_cycle_id: CYCLE_ID, closure_id: CLOSURE_ID, closure_snapshot_hash: CLOSURE_HASH },
      ],
      experiment_section: {
        failed_run_refs: [],
        inconclusive_run_refs: [],
        negative_result_refs: [],
        excluded_stale_or_invalidated_evidence_refs: [],
        experiment_limitations: ['Bounded dataset.'],
      },
      claim_section: {
        admitted_claim_refs: [ref('claim_candidate', strongClaim.claim_candidate_id)],
        rejected_claim_refs: [],
        forbidden_overclaims: ['universal superiority across all domains'],
        claim_ceiling: 'strong',
      },
      readiness: {
        readiness_gate_result_id: 'gate_d_strong',
        blocker_refs: [],
        warning_refs: [],
        readiness_notes: ['Admits strong claim.'],
      },
      trace_manifest_id: 'tm_d_strong',
    };
    await assert.rejects(
      () => h.service.createImplementationDossier(PROJECT_ID, strongDossierReq),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.details?.reason_code, 'P1_RUNTIME_REVIEW_REQUIRED');
        assert.equal(error.details?.required_slot_id, PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID);
        return true;
      },
    );

    const dossierOverrideHash = hashDossierReadinessP1OverridePayload(
      strongDossierReq,
      [cleanView],
      [strongClaim],
    );
    await h.confirmationRepo.createHumanConfirmationRecord({
      confirmation_record_id: 'hc_d_strong_override',
      implementation_project_id: PROJECT_ID,
      confirmation_scope: 'dossier_export',
      target_refs: [ref('implementation_dossier', 'dossier_with_strong_claim')],
      reviewed_sources: [
        { source_ref: ref('p1_runtime_review_override', 'dossier_with_strong_claim'), source_hash: dossierOverrideHash },
      ],
      gate_result_refs: [],
      rationale: 'Dedicated Human waiver for strong-claim ready dossier.',
      confirmed_by_actor_type: 'human',
      confirmed_by_actor_id: 'researcher_1',
      status: 'active',
      created_at: NOW,
    });
    const strongDossier = await h.service.createImplementationDossier(PROJECT_ID, {
      ...strongDossierReq,
      readiness: {
        ...strongDossierReq.readiness,
        human_confirmation_ref: ref('human_confirmation_record', 'hc_d_strong_override'),
      },
    });
    assert.equal(strongDossier.readiness.human_confirmation_ref?.ref_id, 'hc_d_strong_override');
    const consumedDedicated = await h.confirmationRepo.findHumanConfirmationRecordById(
      PROJECT_ID,
      'hc_d_strong_override',
    );
    assert.ok(consumedDedicated?.consumed_at);

    // 3. Read-only recommended_p1_reviews on PaperImplementationScientificHandoffReader (zero model calls!).
    const negativeView = makeClosedPacketView({
      disposition: 'negative',
      gateStatus: 'passed_with_risk',
      claimCeiling: 'strong',
      failedRunRefs: [ref('run_evidence_unit', 'reu_failed_handoff')],
    });
    const handoffReader = new PaperImplementationScientificHandoffReader({
      invocations: {
        listPreparationIds: async () => ['prep_1'],
        listByCycle: async () => [],
      } as unknown as ConstructorParameters<typeof PaperImplementationScientificHandoffReader>[0]['invocations'],
      readiness: {
        evaluate: async () => ({
          status: 'ready_with_evidence',
          ordered_blockers: [],
          watermark: negativeView.closure.closure_watermark,
        }) as unknown as Awaited<ReturnType<ConstructorParameters<typeof PaperImplementationScientificHandoffReader>[0]['readiness']['evaluate']>>,
      },
      context: {
        resolve: async () => {
          throw new Error('should not invoke closure context on already-closed cycle');
        },
      },
      lineage: { findValidationCycleExperimentLineage: async () => null },
      scientific: {
        loadValidationByRunId: async () => null,
        loadSourceBoundRunResults: async () => [],
        resolveEvaluationProtocol: async () => null,
      },
      closure: {
        findStoredClosureByCycle: async () => ({
          implementation_project_id: PROJECT_ID,
          closure: negativeView.closure,
          idempotency_key: `close:${CYCLE_ID}`,
          created_at: NOW,
        }),
      },
      packets: {
        listResultInterpretationPackets: async () => [negativeView.packet],
      },
      enabled: () => true,
    });
    const handoff = await handoffReader.read(PROJECT_ID, CYCLE_ID);
    assert.equal(handoff?.state, 'historical_complete');
    assert.equal(handoff?.recommended_p1_reviews?.length, 2);
    assert.equal(handoff?.recommended_p1_reviews?.[0]?.slot_id, PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID);
    assert.equal(
      handoff?.recommended_p1_reviews?.[0]?.endpoint,
      `/paper-implementation/projects/${encodeURIComponent(PROJECT_ID)}/runtime-slots/claim-boundary-debate/run`,
    );
    assert.equal(handoff?.recommended_p1_reviews?.[1]?.slot_id, PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID);
    assert.deepEqual(handoff?.recommended_p1_reviews?.[1]?.trigger_reasons, [
      'negative_scientific_disposition',
      'failed_runs_present',
    ]);
  });

  it('Pass-2 Astra hardening: delivers server-resolved persisted claims to dossier reviewers, replays pre-existing finals before new claim checks, aligns domain_artifact_hash with claim P1 binding, and avoids colon key collisions', async () => {
    const view = makeClosedPacketView({
      disposition: 'negative',
      gateStatus: 'passed_with_risk',
      claimCeiling: 'tentative',
    });
    const h = await setupHarness([view]);
    const claimId = 'claim_pass2_materialized';
    const claimStatement = 'Exact persisted tentative claim audited by dossier reviewers.';
    await h.createCompleteManifest('tm_pass2_claim', 'claim_candidate', claimId);
    await h.createClaimTracePacket('ctp_pass2_claim', claimId, 'tm_pass2_claim', claimStatement, 'tentative');

    // 1. Materialize a ClaimCandidate via PaperImplementationRuntimeDomainGateService and verify its returned
    // domain_artifact_hash equals hashPersistedClaimCandidateForP1Binding(claim) and works directly in dossier audit!
    const [c1, c2, c3] = PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_REVIEW_ROLE_SLOT_IDS;
    const claimRoleOutputs: Record<string, PaperImplementationP1RuntimeReviewRoleOutput> = {
      [c1]: {
        role_slot_id: c1,
        role_status: 'passed',
        summary: 'Boundary critic passed.',
        cited_source_refs: [ref('result_interpretation_packet', PACKET_ID, PACKET_HASH)],
        blocker_codes: [],
        warning_codes: [],
        claim_proposal: null,
        dossier_proposal: null,
        scenario_outputs: [],
      },
      [c2]: {
        role_slot_id: c2,
        role_status: 'passed',
        summary: 'Evidence skeptic passed.',
        cited_source_refs: [ref('run_evidence_unit', REU_ID, REU_HASH)],
        blocker_codes: [],
        warning_codes: [],
        claim_proposal: null,
        dossier_proposal: null,
        scenario_outputs: [],
      },
      [c3]: {
        role_slot_id: c3,
        role_status: 'passed',
        summary: 'Adjudicator passed.',
        cited_source_refs: [ref('result_interpretation_packet', PACKET_ID, PACKET_HASH)],
        blocker_codes: [],
        warning_codes: [],
        claim_proposal: {
          claim_type: 'empirical_finding',
          claim_statement: claimStatement,
          claim_strength: 'tentative',
          support_refs: [ref('run_evidence_unit', REU_ID, REU_HASH)],
          challenge_refs: [],
          scope: {
            population_scope: 'CLEF 2017 test topics',
            method_scope: 'Order-preserving calibration',
            dataset_scope: 'Pinned CLEF TAR benchmark subset.',
            metric_scope: 'Recall@95% and WSS@95%',
            negative_scope_notes: ['Not tested outside CLEF TAR.'],
            excluded_scope_notes: [],
          },
          boundary_rationale: 'Aligned claim boundary.',
          forbidden_overclaims: ['Do not extrapolate outside pinned slice.'],
          hidden_counter_evidence_refs: [],
          required_followup_refs: [],
        },
        dossier_proposal: null,
        scenario_outputs: [],
      },
    };
    const domainGate = new PaperImplementationRuntimeDomainGateService({
      runtimeAdmission: h.runtimeAdmission,
      resultClaimDossier: h.service,
    });
    const claimOrchestrator = new ControlledP1Orchestrator((nodeId) => claimRoleOutputs[nodeId]!);
    const claimP1Service = new PaperImplementationP1RuntimeReviewService({
      projectRepository: h.projectRepo,
      runtimeAdmission: h.runtimeAdmission,
      agentOrchestrator: claimOrchestrator,
      closedPacketViewReader: h.closedPacketViewReader,
      claimCandidateReader: h.resultClaimRepo,
      now: () => NOW,
    });
    const claimRun = await claimP1Service.runClaimBoundaryDebate(PROJECT_ID, {
      run_mode: 'product',
      execution_mode: 'provider_llm',
      model_profile_id: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID,
      target_ref: ref('result_interpretation_packet', PACKET_ID, PACKET_HASH),
      input_snapshot_ref: ref('implementation_input_snapshot', 'snap_pass2_claim'),
      input_snapshot_hash: sha256Text('snap_pass2_claim'),
      source_refs: [
        ref('claim_candidate', claimId),
        ref('result_interpretation_packet', PACKET_ID, PACKET_HASH),
        ref('trace_manifest', 'tm_pass2_claim'),
        ref('claim_trace_packet', 'ctp_pass2_claim'),
        ref('run_evidence_unit', REU_ID, REU_HASH),
      ],
      source_hashes: [
        sha256Text(claimId),
        PACKET_HASH.replace(/^sha256:/, ''),
        sha256Text('tm_pass2_claim'),
        sha256Text('ctp_pass2_claim'),
        REU_HASH.replace(/^sha256:/, ''),
      ],
    });
    assert.equal(claimRun.status, 'passed');
    const materializedClaim = await domainGate.materializeFinalRuntimeArtifact(
      PROJECT_ID,
      claimRun.final_runtime_artifact!.runtime_artifact_id,
    );
    const persistedClaim = await h.resultClaimRepo.findClaimCandidateById(PROJECT_ID, claimId);
    assert.ok(persistedClaim);
    assert.equal(
      materializedClaim.domain_artifact_hash,
      hashPersistedClaimCandidateForP1Binding(persistedClaim),
      'Materialized claim domain_artifact_hash must be directly reusable as P1 claim binding digest',
    );

    // 2. Unresolved claim_candidate ref on a fresh product dossier audit fails closed before any LLM call!
    const dossierId = 'dossier_pass2_audit';
    await h.createCompleteManifest('tm_pass2_dossier', 'implementation_dossier', dossierId);
    await h.createPassedGateResult('gate_pass2_dossier', 'tm_pass2_dossier');
    await h.confirmationRepo.createHumanConfirmationRecord({
      confirmation_record_id: 'hc_pass2_dossier',
      implementation_project_id: PROJECT_ID,
      confirmation_scope: 'dossier_export',
      target_refs: [ref('implementation_dossier', dossierId)],
      reviewed_sources: [{ source_ref: ref('result_interpretation_packet', PACKET_ID, PACKET_HASH), source_hash: PACKET_HASH }],
      gate_result_refs: [ref('trace_gate_result', 'gate_pass2_dossier')],
      rationale: 'Reviewed negative result dossier.',
      confirmed_by_actor_type: 'human',
      confirmed_by_actor_id: 'researcher_1',
      status: 'active',
      created_at: NOW,
    });
    const [d1, d2, d3] = PAPER_IMPLEMENTATION_DOSSIER_READINESS_REVIEW_ROLE_SLOT_IDS;
    const dossierRoleOutputs: Record<string, PaperImplementationP1RuntimeReviewRoleOutput> = {
      [d1]: {
        role_slot_id: d1,
        role_status: 'passed',
        summary: 'Readiness reviewer verified persisted claim.',
        cited_source_refs: [ref('result_interpretation_packet', PACKET_ID, PACKET_HASH)],
        blocker_codes: [],
        warning_codes: [],
        claim_proposal: null,
        dossier_proposal: null,
        scenario_outputs: [],
      },
      [d2]: {
        role_slot_id: d2,
        role_status: 'passed',
        summary: 'Blocker skeptic confirmed no unresolved blockers.',
        cited_source_refs: [ref('claim_candidate', claimId, materializedClaim.domain_artifact_hash)],
        blocker_codes: [],
        warning_codes: [],
        claim_proposal: null,
        dossier_proposal: null,
        scenario_outputs: [],
      },
      [d3]: {
        role_slot_id: d3,
        role_status: 'passed',
        summary: 'Scenario adjudicator approved ready_for_writing.',
        cited_source_refs: [ref('result_interpretation_packet', PACKET_ID, PACKET_HASH)],
        blocker_codes: [],
        warning_codes: [],
        claim_proposal: null,
        dossier_proposal: {
          dossier_status: 'ready_for_writing',
          failed_run_refs: [],
          inconclusive_run_refs: [],
          negative_result_refs: [],
          excluded_stale_or_invalidated_evidence_refs: [],
          experiment_limitations: ['Bounded benchmark.'],
          admitted_claim_refs: [ref('claim_candidate', claimId, materializedClaim.domain_artifact_hash)],
          rejected_claim_refs: [],
          forbidden_overclaims: ['broad generalization'],
          claim_ceiling: 'tentative',
          readiness_blocker_refs: [],
          readiness_warning_refs: [],
          readiness_notes: ['Audited persisted claim.'],
          reopen_condition: null,
          abandon_reason: null,
        },
        scenario_outputs: [],
      },
    };
    const dossierOrchestrator = new ControlledP1Orchestrator((nodeId) => dossierRoleOutputs[nodeId]!);
    const dossierP1Service = new PaperImplementationP1RuntimeReviewService({
      projectRepository: h.projectRepo,
      runtimeAdmission: h.runtimeAdmission,
      agentOrchestrator: dossierOrchestrator,
      closedPacketViewReader: h.closedPacketViewReader,
      claimCandidateReader: h.resultClaimRepo,
      now: () => NOW,
    });
    await assert.rejects(
      () => dossierP1Service.runDossierReadinessAudit(PROJECT_ID, {
        run_mode: 'product',
        execution_mode: 'provider_llm',
        model_profile_id: PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
        target_ref: ref('implementation_dossier', dossierId),
        input_snapshot_ref: ref('implementation_input_snapshot', 'snap_missing_claim'),
        input_snapshot_hash: sha256Text('snap_missing_claim'),
        source_refs: [
          ref('result_interpretation_packet', PACKET_ID, PACKET_HASH),
          ref('claim_candidate', 'claim_does_not_exist'),
          ref('trace_manifest', 'tm_pass2_dossier'),
          ref('gate_result', 'gate_pass2_dossier'),
        ],
        source_hashes: [
          PACKET_HASH.replace(/^sha256:/, ''),
          sha256Text('claim_does_not_exist'),
          sha256Text('tm_pass2_dossier'),
          sha256Text('gate_pass2_dossier'),
        ],
      }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.statusCode, 409);
        assert.equal(error.details?.reason_code, 'CLAIM_CANDIDATE_NOT_FOUND');
        return true;
      },
    );
    assert.equal(dossierOrchestrator.calls, 0);

    // 3. Fresh product dossier audit using materializedClaim.domain_artifact_hash succeeds AND replaces
    // caller-spoofed claim_candidate context packets with server-resolved persisted claim text!
    const dossierSourceRefs = [
      ref('result_interpretation_packet', PACKET_ID, PACKET_HASH),
      ref('claim_candidate', claimId, materializedClaim.domain_artifact_hash),
      ref('claim_trace_packet', 'ctp_pass2_claim'),
      ref('trace_manifest', 'tm_pass2_dossier'),
      ref('gate_result', 'gate_pass2_dossier'),
      ref('human_confirmation_record', 'hc_pass2_dossier'),
    ];
    const dossierSourceHashes = [
      PACKET_HASH.replace(/^sha256:/, ''),
      materializedClaim.domain_artifact_hash,
      sha256Text('ctp_pass2_claim'),
      sha256Text('tm_pass2_dossier'),
      sha256Text('gate_pass2_dossier'),
      sha256Text('hc_pass2_dossier'),
    ];
    const auditRun = await dossierP1Service.runDossierReadinessAudit(PROJECT_ID, {
      run_mode: 'product',
      execution_mode: 'provider_llm',
      model_profile_id: PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
      target_ref: ref('implementation_dossier', dossierId),
      input_snapshot_ref: ref('implementation_input_snapshot', 'snap_pass2_dossier'),
      input_snapshot_hash: sha256Text('snap_pass2_dossier'),
      source_refs: dossierSourceRefs,
      source_hashes: dossierSourceHashes,
      source_context_packets: [
        {
          source_ref: ref('claim_candidate', claimId, materializedClaim.domain_artifact_hash),
          source_hash: materializedClaim.domain_artifact_hash,
          evidence_kind: 'claim_candidate',
          content_summary: 'SPOOFED_HARMLESS_CLAIM_TEXT_THAT_MUST_BE_STRIPPED',
          key_facts: ['SPOOFED_HARMLESS_CLAIM_TEXT_THAT_MUST_BE_STRIPPED'],
        },
      ],
    });
    assert.equal(
      auditRun.status,
      'passed',
      JSON.stringify({
        blockers: auditRun.blocker_codes,
        warnings: auditRun.warning_codes,
        failure: auditRun.final_runtime_artifact?.artifact_payload.runtime_failure_code,
      }),
    );
    assert.ok(dossierOrchestrator.recordedMessages.length > 0);
    for (const recorded of dossierOrchestrator.recordedMessages) {
      const joined = recorded.messages.map((m) => m.content).join('\n');
      assert.ok(
        joined.includes(claimStatement),
        `Role ${recorded.node_id} must receive server-resolved persisted claim_statement`,
      );
      assert.ok(
        !joined.includes('SPOOFED_HARMLESS_CLAIM_TEXT_THAT_MUST_BE_STRIPPED'),
        `Role ${recorded.node_id} must NOT receive caller-spoofed claim_candidate context`,
      );
    }

    // 4. Exact resume_from_run_id replay of a pre-existing admitted final dossier audit succeeds BEFORE
    // running the new claim-hash preflight check (zero new LLM invocations).
    const legacyRoleOutputs: Record<string, PaperImplementationP1RuntimeReviewRoleOutput> = {
      ...dossierRoleOutputs,
      [d2]: {
        ...dossierRoleOutputs[d2]!,
        cited_source_refs: [ref('claim_candidate', claimId)],
      },
      [d3]: {
        ...dossierRoleOutputs[d3]!,
        dossier_proposal: {
          ...dossierRoleOutputs[d3]!.dossier_proposal!,
          admitted_claim_refs: [ref('claim_candidate', claimId)],
        },
      },
    };
    const legacyOrchestrator = new ControlledP1Orchestrator((nodeId) => legacyRoleOutputs[nodeId]!);
    const legacyServiceWithoutClaimReader = new PaperImplementationP1RuntimeReviewService({
      projectRepository: h.projectRepo,
      runtimeAdmission: h.runtimeAdmission,
      agentOrchestrator: legacyOrchestrator,
      closedPacketViewReader: h.closedPacketViewReader,
      now: () => NOW,
    });
    const legacySourceHashes = dossierSourceHashes.map((val, idx) =>
      dossierSourceRefs[idx]!.ref_type === 'claim_candidate' ? sha256Text('legacy_pre_commit_hash') : val,
    );
    const legacySourceRefs = dossierSourceRefs.map((item) =>
      item.ref_type === 'claim_candidate' ? ref('claim_candidate', claimId) : item,
    );
    const legacyRun = await legacyServiceWithoutClaimReader.runDossierReadinessAudit(PROJECT_ID, {
      run_mode: 'product',
      execution_mode: 'provider_llm',
      model_profile_id: PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
      target_ref: ref('implementation_dossier', dossierId),
      input_snapshot_ref: ref('implementation_input_snapshot', 'snap_legacy_replay'),
      input_snapshot_hash: sha256Text('snap_legacy_replay'),
      source_refs: legacySourceRefs,
      source_hashes: legacySourceHashes,
    });
    assert.equal(legacyRun.status, 'passed');
    const callsBeforeReplay = dossierOrchestrator.calls;
    const replayedLegacy = await dossierP1Service.runDossierReadinessAudit(PROJECT_ID, {
      run_mode: 'product',
      execution_mode: 'provider_llm',
      model_profile_id: PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
      target_ref: ref('implementation_dossier', dossierId),
      input_snapshot_ref: ref('implementation_input_snapshot', 'snap_legacy_replay'),
      input_snapshot_hash: sha256Text('snap_legacy_replay'),
      source_refs: legacySourceRefs,
      source_hashes: legacySourceHashes,
      resume_from_run_id: legacyRun.run_id,
    });
    assert.equal(replayedLegacy.status, 'passed');
    assert.equal(replayedLegacy.provider_call_count, legacyRun.provider_call_count);
    assert.equal(
      replayedLegacy.final_runtime_artifact?.runtime_artifact_id,
      legacyRun.final_runtime_artifact?.runtime_artifact_id,
    );
    assert.equal(dossierOrchestrator.calls, callsBeforeReplay, 'Replaying admitted final must invoke zero new LLM calls');

    // 5. Genuine colon-containing deduplication collision test: two distinct refs sharing the same
    // legacy `type:id:title:version` concatenation key MUST both survive deduplication (hash differs from 1-ref set).
    const refOne = { ref_type: 'run_evidence_unit', ref_id: 'a:b', title_card_id: 'c', version_id: 'd' };
    const refTwo = { ref_type: 'run_evidence_unit', ref_id: 'a', title_card_id: 'b:c', version_id: 'd' };
    const singleRefReq = buildStrongClaimRequest('claim_colon', 'tm_pass2_claim', 'ctp_pass2_claim', null, {
      challenge_refs: [refOne],
    });
    const collidingPairReq = buildStrongClaimRequest('claim_colon', 'tm_pass2_claim', 'ctp_pass2_claim', null, {
      challenge_refs: [refOne, refTwo],
    });
    assert.notEqual(
      hashClaimBoundaryP1OverridePayload(singleRefReq, [view.packet]),
      hashClaimBoundaryP1OverridePayload(collidingPairReq, [view.packet]),
    );
  });
});
