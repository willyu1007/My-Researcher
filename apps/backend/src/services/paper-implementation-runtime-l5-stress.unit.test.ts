import assert from 'node:assert/strict';
import test from 'node:test';
import { Ajv } from 'ajv';

import {
  PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID,
  PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
  PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_PROFILE_ID,
  PAPER_IMPLEMENTATION_MOTIVE_DECOMPOSITION_PROFILE_ID,
  PAPER_IMPLEMENTATION_MOTIVE_DECOMPOSITION_ROLE_SLOT_ID,
  PAPER_IMPLEMENTATION_MOTIVE_DECOMPOSITION_SLOT_ID,
  PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_OPTION_DESIGNER_ROLE_SLOT_ID,
  PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_PROFILE_ID,
  PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_RISK_CHALLENGER_ROLE_SLOT_ID,
  PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_SLOT_ID,
  PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_PROFILE_ID,
  PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_REVIEW_PROFILE_ID,
  PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_REVIEW_ROLE_SLOT_ID,
  PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_RISK_DIMENSIONS,
  PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_PROFILE_ID,
  type PaperImplementationMotiveDecompositionDraftAssertionCandidate,
  type PaperImplementationMotiveDecompositionRoleOutput,
  type PaperImplementationMotiveEvolutionChallengeCheck,
  type PaperImplementationMotiveEvolutionDecisionOption,
  type PaperImplementationMotiveEvolutionDesignedOption,
  type PaperImplementationMotiveEvolutionOptionDesignerRoleOutput,
  type PaperImplementationMotiveEvolutionRiskChallengerRoleOutput,
  type PaperImplementationMotiveEvolutionRoleOutput,
  type PaperImplementationP1RuntimeReviewRoleOutput,
  type PaperImplementationRoutePlanningRoleOutput,
  type PaperImplementationRuntimeArtifactEnvelope,
  type RunPaperImplementationFeasibilityPlanningRuntimeRequest,
  type RunPaperImplementationMotiveDecompositionRuntimeRequest,
  type RunPaperImplementationMotiveEvolutionRuntimeRequest,
  type RunPaperImplementationP1RuntimeReviewRequest,
  type RunPaperImplementationRoutePlanningRuntimeRequest,
  type RunPaperImplementationValidationCyclePlanningRuntimeRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';

import type {
  ImplementationProject,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-contracts';

import { AppError } from '../errors/app-error.js';
import { InMemoryPaperImplementationRepository } from '../repositories/in-memory-paper-implementation-repository.js';
import { InMemoryPaperImplementationRuntimeRepository } from '../repositories/in-memory-paper-implementation-runtime-repository.js';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import type {
  LlmCallTelemetry,
  LlmStructuredOutputRequest,
  LlmStructuredOutputResponse,
} from './llm-gateway.js';
import { LlmGatewayError, assertOpenAiStructuredOutputSchemaEncodable, normalizeOpenAiStructuredOutputSchema } from './llm-gateway.js';
import {
  sha256Text,
  stableStringify,
} from './literature-content-processing-utils.js';
import { PaperImplementationP1RuntimeReviewService } from './paper-implementation-p1-runtime-review-service.js';
import {
  buildClaimCandidateProposal,
  buildDossierReadinessProposal,
} from './paper-implementation-p1-proposal-test-fixtures.js';
import { PaperImplementationResultAnalysisRuntimeService } from './paper-implementation-result-analysis-runtime-service.js';
import { PaperImplementationExperimentPlanningRuntimeService } from './paper-implementation-experiment-planning-runtime-service.js';
import { PaperImplementationCrossBoardSynthesisRuntimeService } from './paper-implementation-cross-board-synthesis-runtime-service.js';
import { PaperImplementationEvidenceBoardCurationRuntimeService } from './paper-implementation-evidence-board-curation-runtime-service.js';
import { PaperImplementationFeasibilityPlanningRuntimeService } from './paper-implementation-feasibility-planning-runtime-service.js';
import { PaperImplementationMotiveDecompositionRuntimeService } from './paper-implementation-motive-decomposition-runtime-service.js';
import { PaperImplementationMotiveEvolutionRuntimeService } from './paper-implementation-motive-evolution-runtime-service.js';
import { PaperImplementationRoutePlanningRuntimeService } from './paper-implementation-route-planning-runtime-service.js';
import {
  PaperImplementationRunCoordinatorService,
} from './paper-implementation-run-coordinator-service.js';
import {
  InMemoryPaperImplementationCoordinatorRepository,
} from '../repositories/in-memory-paper-implementation-coordinator-repository.js';
import {
  InMemoryPaperImplementationAiWorkflowHarnessRepository,
} from '../repositories/in-memory-paper-implementation-ai-workflow-harness-repository.js';
import { InMemoryPaperImplementationMotiveRepository } from '../repositories/in-memory-paper-implementation-motive-repository.js';
import {
  InMemoryPaperImplementationHumanConfirmationRepository,
} from '../repositories/in-memory-paper-implementation-human-confirmation-repository.js';
import type {
  MotiveEvolutionDecision,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-motive-contracts';
import {
  seedAdmittedRoutePlanningLineage,
  seedAdmittedValidationPlanningLineage,
  type PaperImplementationSeededRouteLineage,
  type PaperImplementationSeededValidationLineage,
} from './paper-implementation-runtime-chain-lineage-fixtures.js';
import { PaperImplementationValidationCyclePlanningRuntimeService } from './paper-implementation-validation-cycle-planning-runtime-service.js';
import { PaperImplementationRuntimeAdmissionService } from './paper-implementation-runtime-admission-service.js';
import {
  PaperImplementationTraceIntegrityDebateRuntimeService,
} from './paper-implementation-trace-integrity-debate-runtime-service.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import {
  TopicSelectionAgentOrchestratorService,
  type TopicSelectionAgentOrchestratorLlmGateway,
} from './topic-selection-agent-orchestrator-service.js';

const PROJECT_ID = 'implementation_project_l5_stress_001';
const TITLE_CARD_ID = 'title_card_l5_stress_001';
const NOW = '2026-06-03T12:30:00.000Z';

class ScriptedLlmGateway implements TopicSelectionAgentOrchestratorLlmGateway {
  readonly calls: LlmStructuredOutputRequest[] = [];

  constructor(
    private readonly outputForRequest: (
      request: LlmStructuredOutputRequest,
    ) => unknown,
  ) {}

  async createStructuredOutput<T>(
    request: LlmStructuredOutputRequest,
  ): Promise<LlmStructuredOutputResponse<T>> {
    this.calls.push(request);
    return {
      parsed: this.outputForRequest(request) as T,
      raw: { redacted_stub: true },
      telemetry: telemetry(request),
    };
  }
}

// Real slot services and coordinator with controlled provider replies.

test('P1 actual provider projection preserves ordinary absence and source-bound N7 expansion', async () => {
  for (const expanded of [false, true]) {
    const input = p1Request('claim');
    if (!expanded) {
      const index = input.source_refs.findIndex(item => item.ref_type === 'human_confirmation_record');
      input.source_refs.splice(index, 1); input.source_hashes.splice(index, 1);
    }
    const evidence = input.source_refs.find(item => item.ref_type === 'run_evidence_unit')!;
    const mapping = { schema_version: 'n7_deferred_mapping@v1', catalogue_hash: hash('catalogue'), entries: [
      { item_id: 'scope', rationale: 'Declared evidence bounds the proposed extension.', disposition: 'deferred_spec', bindings: [
        { category: 'D7', action: 'claim_expansion', target_ref: input.source_refs.find(item => item.ref_type === 'claim_candidate')!, required_evidence_refs: [evidence] },
      ] },
    ] };
    const body = JSON.stringify({ n7_deferred_mapping: expanded ? mapping : null });
    input.source_hashes[0] = hash(body);
    input.source_context_packets = [{ source_ref: input.source_refs[0]!, source_hash: input.source_hashes[0]!,
      evidence_kind: 'controlled_source_body', content_summary: body, key_facts: ['Use the complete declared mapping.'] }];
    const wireRef = (value: TopicSelectionFunctionalRef) => ({ ...value, legacy_ref: null });
    let providerSchemaErrors: unknown;
    const gateway = new ScriptedLlmGateway(request => {
      const payload = userPayloadOf(request);
      const packet = (payload.source_context_packets as Array<{ content_summary: string }>)[0]!;
      const visible = JSON.parse(packet.content_summary) as { n7_deferred_mapping: unknown };
      const { scenario_outputs: scenarios, ...output } = p1RoleOutput(String(payload.role_slot_id));
      const proposal = output.claim_proposal;
      const wire = { ...output, cited_source_refs: output.cited_source_refs.map(wireRef),
        scenario_output_jsons: (scenarios ?? []).map(value => JSON.stringify(value)),
        claim_proposal: proposal ? { ...proposal, claim_strength: 'moderate', scope_change: expanded ? 'expanded' : null,
          evidence_use: null, scope_extension_evidence_refs: expanded ? [wireRef(evidence)] : null,
          n7_deferred_mapping_json: visible.n7_deferred_mapping === null ? null : JSON.stringify(visible.n7_deferred_mapping),
          support_refs: proposal.support_refs.map(wireRef), challenge_refs: proposal.challenge_refs.map(wireRef),
          hidden_counter_evidence_refs: proposal.hidden_counter_evidence_refs.map(wireRef), required_followup_refs: proposal.required_followup_refs.map(wireRef) } : null };
      assertOpenAiStructuredOutputSchemaEncodable(request.schema);
      const validate = new Ajv({ allErrors: true, strict: false }).compile(normalizeOpenAiStructuredOutputSchema(request.schema) as Record<string, unknown>);
      providerSchemaErrors = validate(wire) ? null : validate.errors;
      assert.equal(validate(wire), true, JSON.stringify(validate.errors));
      return wire;
    });
    const result = await realRuntimeFixture(gateway).p1Service.runClaimBoundaryDebate(PROJECT_ID, input);
    assert.equal(result.status, 'passed', JSON.stringify(providerSchemaErrors));
    assert.equal(gateway.calls.length, 3);
    const assembled = result.final_runtime_artifact?.artifact_payload.domain_gate_request as { boundary: Record<string, unknown> };
    assert.equal('scope_change' in assembled.boundary, expanded);
    assert.equal('evidence_use' in assembled.boundary, false);
    assert.deepEqual(assembled.boundary.n7_deferred_mapping, expanded ? mapping : undefined);
  }
});

function t133SkepticEchoOverrides(payload: Record<string, unknown>): Partial<PaperImplementationRoutePlanningRoleOutput> {
  return {
    reviewed_route_proposal_ref: payload.admitted_route_proposal_artifact_ref as TopicSelectionFunctionalRef,
    reviewed_route_proposal_hash: payload.admitted_route_proposal_artifact_hash as string,
    reviewed_candidate_keys: payload.reviewed_candidate_keys as string[],
  };
}

function t133ReviseSkepticOutput(payload: Record<string, unknown>): PaperImplementationRoutePlanningRoleOutput {
  return routeSkepticRoleOutput({
    ...t133SkepticEchoOverrides(payload),
    blocker_codes: ['SUBSAMPLING_PROTOCOL_UNSPECIFIED_T133', 'ANCHOR_VALIDITY_RULE_UNDER_SPECIFIED_T133'],
    risk_findings: [{
      finding_id: 'route_risk_finding_t133_blocking_001',
      risk_dimension: 'dataset_metric_alignment',
      severity: 'blocking',
      summary: 'The admitted route leaves the subsampling protocol unspecified; the input needs revision before progression.',
      evidence_refs: [ref('implementation_input_snapshot', 'input_snapshot_l5_001')],
      affected_candidate_keys: (payload.reviewed_candidate_keys as string[] | undefined) ?? [],
      required_revision_refs: [ref('implementation_input_snapshot', 'input_snapshot_l5_001')],
      blocks_route_progression: true,
    }],
    recommended_disposition: 'revise',
  });
}

function coordinatorFixture(gateway: ScriptedLlmGateway): {
  fixture: ReturnType<typeof realRuntimeFixture>;
  coordinator: PaperImplementationRunCoordinatorService;
  harnessRepository: InMemoryPaperImplementationAiWorkflowHarnessRepository;
  motiveRepository: InMemoryPaperImplementationMotiveRepository;
  humanConfirmationRepository: InMemoryPaperImplementationHumanConfirmationRepository;
} {
  const fixture = realRuntimeFixture(gateway);
  const coordinatorRepository = new InMemoryPaperImplementationCoordinatorRepository();
  const harnessRepository = new InMemoryPaperImplementationAiWorkflowHarnessRepository();
  const motiveRepository = new InMemoryPaperImplementationMotiveRepository();
  const humanConfirmationRepository = new InMemoryPaperImplementationHumanConfirmationRepository();
  const coordinator = new PaperImplementationRunCoordinatorService({
    coordinatorRepository,
    projectRepository: fixture.projectRepository,
    decisionQueueWriter: {
      enqueueDecisionWorkQueueItem: (item) => harnessRepository.enqueueDecisionWorkQueueItem(item),
    },
    runtimeArtifactReader: {
      findRuntimeArtifactById: (implementationProjectId, runtimeArtifactId) =>
        fixture.repository.findRuntimeArtifactById(implementationProjectId, runtimeArtifactId),
    },
    routePlanningRuntime: fixture.routePlanningService,
    validationCyclePlanningRuntime: fixture.validationCyclePlanningService,
    feasibilityPlanningRuntime: fixture.feasibilityPlanningService,
    motiveDecompositionRuntime: fixture.motiveDecompositionService,
    motiveEvolutionRuntime: fixture.motiveEvolutionService,
    evidenceBoardCurationRuntime: fixture.evidenceBoardCurationService,
    crossBoardSynthesisRuntime: fixture.crossBoardSynthesisService,
    // T-133 confirm-and-continue read-only validators (mirrors app.ts wiring).
    motiveDecisionReader: {
      findMotiveEvolutionDecisionById: (implementationProjectId, decisionId) =>
        motiveRepository.findMotiveEvolutionDecisionById(implementationProjectId, decisionId),
    },
    confirmationReader: {
      findHumanConfirmationRecordById: (implementationProjectId, confirmationRecordId) =>
        humanConfirmationRepository.findHumanConfirmationRecordById(implementationProjectId, confirmationRecordId),
    },
    idFactory: fixture.idFactory,
    now: () => NOW,
    leaseTtlMs: 60_000,
  });
  return { fixture, coordinator, harnessRepository, motiveRepository, humanConfirmationRepository };
}

test('L5 validation cycle planning refuses a non-proceed route skeptic final with a fail-closed 409 (T-133 downstream gate)', async () => {
  // T-133 downstream gate: a revise skeptic final is PASSED and admitted, but a
  // direct runtime-route caller must not be able to consume it — the parked
  // verdict belongs to the human review, so cycle consumption fails closed.
  const gateway = new ScriptedLlmGateway((request) => t133ReviseSkepticOutput(userPayloadOf(request)));
  const fixture = realRuntimeFixture(gateway);
  const lineage = await seedAdmittedRoutePlanningLineage(l5LineageSeedOptions(fixture));

  const reviseSkeptic = await fixture.routePlanningService.runRouteSkepticReview(PROJECT_ID, routePlanningRequest('skeptic', {
    run_id: 'route_skeptic_t133_downstream_gate_run_001',
    admitted_route_proposal: { ref: lineage.routeProposalRef, hash: lineage.routeProposalHash },
  }));
  assert.equal(reviseSkeptic.status, 'passed');
  const reviseFinal = reviseSkeptic.final_runtime_artifact;
  assert.ok(reviseFinal?.final_artifact_ref);
  assert.ok(reviseFinal?.final_artifact_hash);

  await assert.rejects(
    fixture.validationCyclePlanningService.runCycleCandidates(PROJECT_ID, validationCyclePlanningRequest({
      run_id: 'validation_cycle_t133_downstream_gate_run_001',
      lineage: {
        ...lineage,
        routeSkepticRef: reviseFinal.final_artifact_ref!,
        routeSkepticHash: reviseFinal.final_artifact_hash!,
      },
    })),
    (error: unknown) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.statusCode, 409);
      assert.equal(error.errorCode, 'GATE_CONSTRAINT_FAILED');
      assert.equal((error.details as { guard?: string } | undefined)?.guard, 'route_skeptic_disposition_proceed');
      return true;
    },
  );
});

test('L5 P1 current-role retry does not rerun admitted prior roles', async () => {
  let evidenceSkepticAttempts = 0;
  const gateway = new ScriptedLlmGateway((request) => {
    if (request.executionContext.operation === 'claim_boundary_review.evidence_skeptic') {
      evidenceSkepticAttempts += 1;
      if (evidenceSkepticAttempts === 1) {
        throw new LlmGatewayError('TimeoutError', 'fixture P1 current-role transient timeout', {
          telemetry: telemetry(request),
        });
      }
    }
    // T-124 S3 F5-1: provider mode validates against the wire schema.
    return p1WireRoleOutput(request.executionContext.operation);
  });
  const { p1Service } = realRuntimeFixture(gateway);

  const result = await p1Service.runClaimBoundaryDebate(PROJECT_ID, p1Request('claim', {
    run_id: 'p1_l5_current_role_retry_run_001',
  }));

  assert.equal(result.status, 'passed');
  assert.equal(result.provider_call_count, 4);
  assert.deepEqual(gateway.calls.map((call) => call.executionContext.operation), [
    'claim_boundary_review.boundary_critic',
    'claim_boundary_review.evidence_skeptic',
    'claim_boundary_review.evidence_skeptic',
    'claim_boundary_review.adjudicator_final',
  ]);
  assert.equal(gateway.calls.every((call) => call.model.profileId === PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID), true);
  assert.equal(gateway.calls[1]?.executionContext.metadata?.model_option_id, gateway.calls[2]?.executionContext.metadata?.model_option_id);
  assert.deepEqual(gateway.calls[1]?.prompt, gateway.calls[2]?.prompt);
  assert.deepEqual(gateway.calls[1]?.messages, gateway.calls[2]?.messages);
  assert.match(gateway.calls[2]?.executionContext.traceId ?? '', /\.retry-1$/u);
  const roleArtifacts = result.runtime_artifacts.filter((artifact) => artifact.artifact_scope === 'role');
  assert.equal(roleArtifacts.length, 3);
  assert.deepEqual(roleArtifacts.map((artifact) => artifact.retry_attempt_index), [0, 1, 0]);
  assert.deepEqual(roleArtifacts.map((artifact) => artifact.provider_call_count), [1, 2, 1]);
  assert.equal(roleArtifacts[1]?.warning_codes.includes('RUNTIME_TECHNICAL_RETRY_RECOVERED'), true);
  assert.equal(result.operational_telemetry.provider_call_count_consistent, true);
  assert.equal(result.operational_telemetry.role_provider_call_count, 4);
  assert.equal(result.operational_telemetry.final_provider_call_count, 4);
  assert.equal(result.operational_telemetry.retry_attempted_role_count, 1);
  assert.equal(result.operational_telemetry.retry_recovered_role_count, 1);
  assert.equal(result.operational_telemetry.retry_exhausted_role_count, 0);
  assert.equal(result.operational_telemetry.rejected_admission_count, 0);
  assert.equal(result.operational_telemetry.non_provider_artifact_count, 0);
  assert.equal(result.final_admission_record?.admission_status, 'admitted');
  assertNoNonProviderRuntimeArtifacts(result.runtime_artifacts);
});

function implementationProjectFixture(
  lifecycleStatus: ImplementationProject['lifecycle_status'] = 'active',
): ImplementationProject {
  return {
    implementation_project_id: PROJECT_ID,
    intake_snapshot_id: `${PROJECT_ID}_intake_snapshot`,
    workspace_id: 'workspace_001',
    title_card_id: TITLE_CARD_ID,
    paper_project_bridge_id: `${PROJECT_ID}_bridge`,
    bridge_payload_hash: 'bridge_payload_hash_001',
    target_paper_project_ref: null,
    lifecycle_status: lifecycleStatus,
    freshness_status: 'fresh',
    source_status: 'active',
    version_number: 1,
    policy_version_id: 'policy_v1',
    created_by: 'system',
    created_at: NOW,
    updated_at: NOW,
  };
}

function projectRepositoryFixture(
  project: ImplementationProject | null,
): InMemoryPaperImplementationRepository {
  const repository = new InMemoryPaperImplementationRepository();
  if (project) {
    void repository.createBootstrap({
      implementation_project: project,
      intake_snapshot: {
        intake_snapshot_id: project.intake_snapshot_id,
        implementation_project_id: project.implementation_project_id,
        workspace_id: project.workspace_id,
        title_card_id: project.title_card_id,
        paper_project_bridge_id: project.paper_project_bridge_id,
        paper_project_bridge_ref: {
          ref_type: 'paper_project_bridge',
          ref_id: project.paper_project_bridge_id,
          title_card_id: project.title_card_id,
          version_id: null,
        },
        bridge_payload_hash: project.bridge_payload_hash,
        promotion_decision_id: 'promotion_decision_001',
        promotion_decision_ref: {
          ref_type: 'promotion_decision',
          ref_id: 'promotion_decision_001',
          title_card_id: project.title_card_id,
          version_id: null,
        },
        promotion_commitment_profile_id: 'promotion_commitment_profile_001',
        promotion_commitment_profile_ref: {
          ref_type: 'promotion_commitment_profile',
          ref_id: 'promotion_commitment_profile_001',
          title_card_id: project.title_card_id,
          version_id: null,
        },
        promotion_input_snapshot_id: 'promotion_input_snapshot_001',
        promotion_input_snapshot_ref: {
          ref_type: 'promotion_input_snapshot',
          ref_id: 'promotion_input_snapshot_001',
          title_card_id: project.title_card_id,
          version_id: null,
        },
        promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
        topic_package_id: 'topic_package_001',
        package_version: 'v1',
        source_status: 'active',
        snapshot_hashes: {
          bundle_hash: 'bundle_hash_001',
          package_snapshot_hash: 'package_snapshot_hash_001',
          package_draft_input_snapshot_hash: 'package_draft_input_snapshot_hash_001',
          promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
        },
        source_refs: [],
        accepted_risk_refs: [],
        condition_refs: [],
        early_check_obligations: [],
        working_copy_payload: {
          editable_title: 'Working paper title',
          problem_statement: 'Problem statement.',
          contribution_summary: 'Contribution summary.',
          evaluation_plan: 'Evaluation plan.',
          initial_planning_notes: [],
          claim_ceiling: 'Bounded claim ceiling.',
          prohibited_claims: [],
          conditions: [],
          accepted_risk_refs: [],
          early_check_obligations: [],
          source_lineage_summary: {},
        },
        working_copy_payload_hash: 'working_copy_payload_hash_001',
        source_handoff: {} as never,
        target_paper_project_ref: null,
        intake_snapshot_hash: 'intake_snapshot_hash_001',
        policy_version_id: 'policy_v1',
        created_by: 'system',
        created_at: NOW,
      },
    });
  }
  return repository;
}

function realRuntimeFixture(gateway: TopicSelectionAgentOrchestratorLlmGateway) {
  const repository = new InMemoryPaperImplementationRuntimeRepository();
  let sequence = 0;
  const idFactory = (prefix: string) => `${prefix}_${++sequence}`;
  const runtimeAdmission = new PaperImplementationRuntimeAdmissionService({
    repository,
    idFactory,
    now: () => NOW,
  });
  const projectRepository = projectRepositoryFixture(implementationProjectFixture());
  const controlPlaneRepository = new InMemoryTopicSelectionControlPlaneRepository();
  const controlPlane = new TopicSelectionControlPlaneService(controlPlaneRepository, {
    idFactory,
    now: () => NOW,
  });
  const orchestrator = new TopicSelectionAgentOrchestratorService({
    controlPlane,
    llmGateway: gateway,
    now: () => NOW,
  });
  return {
    repository,
    runtimeAdmission,
    projectRepository,
    idFactory,
    traceService: new PaperImplementationTraceIntegrityDebateRuntimeService({
      projectRepository,
      runtimeAdmission,
      agentOrchestrator: orchestrator,
      idFactory,
      now: () => NOW,
    }),
    p1Service: new PaperImplementationP1RuntimeReviewService({
      projectRepository,
      runtimeAdmission,
      agentOrchestrator: orchestrator,
      idFactory,
      now: () => NOW,
    }),
    resultAnalysisService: new PaperImplementationResultAnalysisRuntimeService({
      projectRepository,
      runtimeAdmission,
      agentOrchestrator: orchestrator,
      idFactory,
      now: () => NOW,
    }),
    experimentPlanningService: new PaperImplementationExperimentPlanningRuntimeService({
      projectRepository,
      runtimeAdmission,
      agentOrchestrator: orchestrator,
      idFactory,
      now: () => NOW,
    }),
    routePlanningService: new PaperImplementationRoutePlanningRuntimeService({
      projectRepository,
      runtimeAdmission,
      agentOrchestrator: orchestrator,
      idFactory,
      now: () => NOW,
    }),
    validationCyclePlanningService: new PaperImplementationValidationCyclePlanningRuntimeService({
      projectRepository,
      runtimeAdmission,
      agentOrchestrator: orchestrator,
      idFactory,
      now: () => NOW,
    }),
    feasibilityPlanningService: new PaperImplementationFeasibilityPlanningRuntimeService({
      projectRepository,
      runtimeAdmission,
      agentOrchestrator: orchestrator,
      idFactory,
      now: () => NOW,
    }),
    crossBoardSynthesisService: new PaperImplementationCrossBoardSynthesisRuntimeService({
      projectRepository,
      runtimeAdmission,
      agentOrchestrator: orchestrator,
      idFactory,
      now: () => NOW,
    }),
    evidenceBoardCurationService: new PaperImplementationEvidenceBoardCurationRuntimeService({
      projectRepository,
      runtimeAdmission,
      agentOrchestrator: orchestrator,
      idFactory,
      now: () => NOW,
    }),
    motiveDecompositionService: new PaperImplementationMotiveDecompositionRuntimeService({
      projectRepository,
      runtimeAdmission,
      agentOrchestrator: orchestrator,
      idFactory,
      now: () => NOW,
    }),
    motiveEvolutionService: new PaperImplementationMotiveEvolutionRuntimeService({
      projectRepository,
      runtimeAdmission,
      agentOrchestrator: orchestrator,
      idFactory,
      now: () => NOW,
    }),
  };
}

function l5LineageSeedOptions(fixture: {
  runtimeAdmission: PaperImplementationRuntimeAdmissionService;
  projectRepository: InMemoryPaperImplementationRepository;
  idFactory: (prefix: string) => string;
}) {
  return {
    projectRepository: fixture.projectRepository,
    runtimeAdmission: fixture.runtimeAdmission,
    implementationProjectId: PROJECT_ID,
    titleCardId: TITLE_CARD_ID,
    idFactory: fixture.idFactory,
    now: () => NOW,
    runIdPrefix: 'l5_lineage_seed',
    reviewedRouteCandidateKey: 'exploratory_route_candidate_l5',
    reviewedCycleCandidateKey: 'exploratory_cycle_candidate_l5',
  };
}

function p1Request(
  kind: 'claim' | 'dossier',
  overrides: {
    run_id?: string;
    source_refs?: TopicSelectionFunctionalRef[];
    source_hashes?: string[];
  } = {},
): RunPaperImplementationP1RuntimeReviewRequest {
  const claim = kind === 'claim';
  // T-124 G4.6 structural context: every id the service assembles into the
  // Create*Request is a declared source ref.
  const sourceRefs = overrides.source_refs ?? (
    claim
      ? [
        ref('result_interpretation_packet', 'result_packet_l5_001'),
        ref('claim_trace_packet', 'claim_trace_packet_l5_001'),
        ref('claim_candidate', 'claim_candidate_l5_001'),
        ref('trace_manifest', 'trace_manifest_l5_claim_001'),
        // T-124 G5 FIX-A items 2/3: the strong claim's evidence support REU and
        // human confirmation must be declared source refs.
        ref('run_evidence_unit', 'run_evidence_unit_l5_001'),
        ref('human_confirmation_record', 'human_confirmation_l5_001'),
      ]
      : [
        ref('claim_candidate', 'claim_candidate_l5_001'),
        ref('claim_trace_packet', 'claim_trace_packet_l5_001'),
        ref('result_interpretation_packet', 'result_packet_l5_001'),
        ref('trace_manifest', 'trace_manifest_l5_dossier_001'),
        // T-124 G5 FIX-A item 2: a ready_for_writing dossier needs a readiness
        // gate_result declared source ref.
        ref('gate_result', 'gate_result_l5_001'),
      ]
  );
  const sourceHashes = overrides.source_hashes ?? sourceRefs.map((item) => hash(item.ref_id));
  return {
    run_id: overrides.run_id ?? (claim ? 'claim_boundary_l5_run_001' : 'dossier_readiness_l5_run_001'),
    run_mode: 'product',
    execution_mode: 'provider_llm',
    model_profile_id: claim
      ? PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID
      : PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
    model_option_id: claim
      ? `${PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID}.openai-balanced`
      : `${PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID}.openai-balanced`,
    target_ref: claim
      ? ref('result_interpretation_packet', 'result_packet_l5_001')
      : ref('implementation_dossier', 'dossier_l5_001'),
    target_version_id: 'v1',
    input_snapshot_ref: ref('implementation_input_snapshot', 'input_snapshot_l5_001'),
    input_snapshot_hash: hash('input-snapshot-l5'),
    source_refs: sourceRefs,
    source_hashes: sourceHashes,
    preflight_blocker_codes: [],
  };
}

function routePlanningRequest(
  kind: 'architecture' | 'skeptic',
  overrides: {
    run_id?: string;
    source_refs?: TopicSelectionFunctionalRef[];
    source_hashes?: string[];
    admitted_route_proposal?: { ref: TopicSelectionFunctionalRef; hash: string };
  } = {},
): RunPaperImplementationRoutePlanningRuntimeRequest {
  const architecture = kind === 'architecture';
  const profileId = architecture
    ? PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_PROFILE_ID
    : PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_REVIEW_PROFILE_ID;
  const sourceRefs = overrides.source_refs ?? [
    ref('implementation_input_snapshot', 'input_snapshot_l5_001'),
    ref('trace_manifest', 'trace_manifest_l5_001'),
    ref('validation_cycle', 'validation_cycle_l5_001'),
  ];
  const sourceHashes = overrides.source_hashes ?? sourceRefs.map((item) => hash(item.ref_id));
  return {
    run_id: overrides.run_id ?? (architecture ? 'route_architecture_l5_run_001' : 'route_skeptic_l5_run_001'),
    run_mode: 'product',
    execution_mode: 'provider_llm',
    model_profile_id: profileId,
    model_option_id: `${profileId}.openai-balanced`,
    target_ref: ref('implementation_input_snapshot', 'input_snapshot_l5_001'),
    target_version_id: 'v1',
    input_snapshot_ref: ref('implementation_input_snapshot', 'input_snapshot_l5_001'),
    input_snapshot_hash: hash('input-snapshot-l5'),
    source_refs: sourceRefs,
    source_hashes: sourceHashes,
    admitted_route_proposal_artifact_ref: architecture
      ? null
      : overrides.admitted_route_proposal?.ref ?? ref('route_architecture_runtime_artifact', 'route_architecture_final_l5_001'),
    admitted_route_proposal_artifact_hash: architecture
      ? null
      : overrides.admitted_route_proposal?.hash ?? hash('route-architecture-final-l5'),
    reviewed_candidate_keys: architecture ? [] : ['exploratory_route_candidate_l5'],
    secondary_route_candidate_refs: architecture
      ? []
      : [ref('technical_route_candidate', 'technical_route_candidate_secondary_l5_001')],
    preflight_blocker_codes: [],
  };
}

function validationCyclePlanningRequest(
  overrides: {
    run_id?: string;
    source_refs?: TopicSelectionFunctionalRef[];
    source_hashes?: string[];
    lineage?: PaperImplementationSeededRouteLineage;
  } = {},
): RunPaperImplementationValidationCyclePlanningRuntimeRequest {
  const sourceRefs = overrides.source_refs ?? [
    ref('route_architecture_runtime_artifact', 'route_architecture_final_l5_001'),
    ref('route_skeptic_review_runtime_artifact', 'route_skeptic_final_l5_001'),
    ref('trace_manifest', 'trace_manifest_l5_001'),
  ];
  const sourceHashes = overrides.source_hashes ?? sourceRefs.map((item) => hash(item.ref_id));
  return {
    run_id: overrides.run_id ?? 'validation_cycle_planning_l5_run_001',
    run_mode: 'product',
    execution_mode: 'provider_llm',
    model_profile_id: PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_PROFILE_ID,
    model_option_id: `${PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_PROFILE_ID}.openai-balanced`,
    target_ref: ref('technical_route_candidate', 'technical_route_candidate_l5_001'),
    target_version_id: 'v1',
    input_snapshot_ref: ref('implementation_input_snapshot', 'input_snapshot_l5_001'),
    input_snapshot_hash: hash('input-snapshot-l5'),
    source_refs: sourceRefs,
    source_hashes: sourceHashes,
    admitted_route_proposal_artifact_ref: overrides.lineage?.routeProposalRef
      ?? ref('route_architecture_runtime_artifact', 'route_architecture_final_l5_001'),
    admitted_route_proposal_artifact_hash: overrides.lineage?.routeProposalHash ?? hash('route-architecture-final-l5'),
    admitted_route_skeptic_artifact_ref: overrides.lineage?.routeSkepticRef
      ?? ref('route_skeptic_review_runtime_artifact', 'route_skeptic_final_l5_001'),
    admitted_route_skeptic_artifact_hash: overrides.lineage?.routeSkepticHash ?? hash('route-skeptic-final-l5'),
    reviewed_candidate_keys: ['exploratory_route_candidate_l5'],
    secondary_route_candidate_refs: [ref('technical_route_candidate', 'technical_route_candidate_secondary_l5_001')],
    preflight_blocker_codes: [],
  };
}

function feasibilityPlanningRequest(
  overrides: {
    run_id?: string;
    source_refs?: TopicSelectionFunctionalRef[];
    source_hashes?: string[];
    lineage?: PaperImplementationSeededValidationLineage;
  } = {},
): RunPaperImplementationFeasibilityPlanningRuntimeRequest {
  const sourceRefs = overrides.source_refs ?? [
    ref('validation_cycle_planning_runtime_artifact', 'validation_cycle_planning_final_l5_001'),
    ref('route_architecture_runtime_artifact', 'route_architecture_final_l5_001'),
    ref('route_skeptic_review_runtime_artifact', 'route_skeptic_final_l5_001'),
    ref('trace_manifest', 'trace_manifest_feasibility_l5_001'),
  ];
  const sourceHashes = overrides.source_hashes ?? sourceRefs.map((item) => hash(item.ref_id));
  return {
    run_id: overrides.run_id ?? 'feasibility_planning_l5_run_001',
    run_mode: 'product',
    execution_mode: 'provider_llm',
    model_profile_id: PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_PROFILE_ID,
    model_option_id: `${PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_PROFILE_ID}.openai-balanced`,
    target_ref: ref('validation_cycle_candidate', 'validation_cycle_candidate_l5_001'),
    target_version_id: 'v1',
    input_snapshot_ref: ref('implementation_input_snapshot', 'input_snapshot_l5_001'),
    input_snapshot_hash: hash('input-snapshot-l5'),
    source_refs: sourceRefs,
    source_hashes: sourceHashes,
    admitted_validation_cycle_artifact_ref: overrides.lineage?.validationCycleRef
      ?? ref('validation_cycle_planning_runtime_artifact', 'validation_cycle_planning_final_l5_001'),
    admitted_validation_cycle_artifact_hash: overrides.lineage?.validationCycleHash
      ?? hash('validation-cycle-planning-final-l5'),
    admitted_route_proposal_artifact_ref: overrides.lineage?.routeProposalRef
      ?? ref('route_architecture_runtime_artifact', 'route_architecture_final_l5_001'),
    admitted_route_proposal_artifact_hash: overrides.lineage?.routeProposalHash ?? hash('route-architecture-final-l5'),
    admitted_route_skeptic_artifact_ref: overrides.lineage?.routeSkepticRef
      ?? ref('route_skeptic_review_runtime_artifact', 'route_skeptic_final_l5_001'),
    admitted_route_skeptic_artifact_hash: overrides.lineage?.routeSkepticHash ?? hash('route-skeptic-final-l5'),
    reviewed_cycle_candidate_keys: ['exploratory_cycle_candidate_l5'],
    reviewed_route_candidate_keys: ['exploratory_route_candidate_l5'],
    secondary_route_candidate_refs: [ref('technical_route_candidate', 'technical_route_candidate_secondary_l5_001')],
    secondary_validation_cycle_refs: [ref('validation_cycle', 'validation_cycle_secondary_l5_001')],
    secondary_feasibility_probe_refs: [],
    preflight_blocker_codes: [],
  };
}

function p1RoleOutput(nodeId: string): PaperImplementationP1RuntimeReviewRoleOutput {
  const final = nodeId.endsWith('final');
  const claim = nodeId.startsWith('claim_boundary_review');
  return {
    role_slot_id: nodeId as PaperImplementationP1RuntimeReviewRoleOutput['role_slot_id'],
    role_status: 'passed',
    summary: `P1 role ${nodeId} passed.`,
    cited_source_refs: claim
      ? [ref('result_interpretation_packet', 'result_packet_l5_001')]
      : [ref('claim_candidate', 'claim_candidate_l5_001')],
    blocker_codes: [],
    warning_codes: [],
    // T-124 G4.6: the final adjudicator emits its typed SEMANTIC proposal; the
    // runtime service assembles the Create*Request from the request context.
    claim_proposal: final && claim ? l5ClaimProposal() : null,
    dossier_proposal: final && !claim ? l5DossierProposal() : null,
    scenario_outputs: final && !claim
      ? [{ scenario_id: 'ready_for_writing', disposition: 'preferred' }]
      : [],
  };
}

/** The L5 claim adjudicator's typed semantic proposal (assembly input). */
function l5ClaimProposal(): NonNullable<PaperImplementationP1RuntimeReviewRoleOutput['claim_proposal']> {
  return buildClaimCandidateProposal({
    claim_statement: 'Bounded L5 parity claim within the probed scale and committed task set.',
    support_refs: [ref('run_evidence_unit', 'run_evidence_unit_l5_001')],
    scope: {
      population_scope: 'L5 downstream adaptation of a Transformer language model.',
      method_scope: 'Parameter-efficient adaptation vs reproduced full fine-tuning.',
      dataset_scope: 'Committed L5 benchmark subset.',
      metric_scope: 'Per-task primary metric, trainable parameter count, inference latency.',
      negative_scope_notes: [],
      excluded_scope_notes: ['No claim beyond the probed setting.'],
    },
  });
}

/** The L5 dossier adjudicator's typed semantic proposal (assembly input). */
function l5DossierProposal(): NonNullable<PaperImplementationP1RuntimeReviewRoleOutput['dossier_proposal']> {
  return buildDossierReadinessProposal({
    experiment_limitations: ['Results at the probed scale on the committed tasks only.'],
    admitted_claim_refs: [ref('claim_candidate', 'claim_candidate_l5_001')],
  });
}

/**
 * T-124 S3 F5-1 (narrowed by G4.6): the provider wire shape of a P1 role
 * output — canonical output with `scenario_outputs` replaced by its JSON-string
 * carrier. The typed proposal blocks ride the wire directly. This is what
 * provider_llm calls actually emit (the service canonicalizes the carrier back).
 */
function p1WireRoleOutput(nodeId: string): Record<string, unknown> {
  const { scenario_outputs: scenarios, ...rest } = p1RoleOutput(nodeId);
  return {
    ...rest,
    scenario_output_jsons: (scenarios ?? []).map((scenario) => JSON.stringify(scenario)),
  };
}

function routeSkepticRoleOutput(
  overrides: Partial<PaperImplementationRoutePlanningRoleOutput> = {},
): PaperImplementationRoutePlanningRoleOutput {
  return {
    role_slot_id: PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_REVIEW_ROLE_SLOT_ID,
    role_status: 'passed',
    summary: 'Independent route skeptic covered route-planning risks.',
    cited_source_refs: [ref('route_architecture_runtime_artifact', 'route_architecture_final_l5_001')],
    blocker_codes: [],
    warning_codes: [],
    reviewed_route_proposal_ref: ref('route_architecture_runtime_artifact', 'route_architecture_final_l5_001'),
    reviewed_route_proposal_hash: hash('route-architecture-final-l5'),
    reviewed_candidate_keys: ['exploratory_route_candidate_l5'],
    checked_dimensions: [...PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_RISK_DIMENSIONS],
    risk_findings: [{
      finding_id: 'route_risk_finding_budget_l5_001',
      risk_dimension: 'compute_budget',
      severity: 'warning',
      summary: 'Budget must remain explicit before deterministic route admission proceeds.',
      evidence_refs: [ref('validation_budget', 'budget_l5_001')],
      affected_candidate_keys: ['exploratory_route_candidate_l5'],
      required_revision_refs: [],
      blocks_route_progression: false,
    }],
    recommended_disposition: 'revise',
    no_queue_side_effect: true,
    ...overrides,
  };
}

function motiveDecompositionRequest(
  overrides: Partial<RunPaperImplementationMotiveDecompositionRuntimeRequest> = {},
): RunPaperImplementationMotiveDecompositionRuntimeRequest {
  return {
    run_id: overrides.run_id ?? 'motive_decomposition_l5_run_001',
    run_mode: 'product',
    execution_mode: 'provider_llm',
    model_profile_id: PAPER_IMPLEMENTATION_MOTIVE_DECOMPOSITION_PROFILE_ID,
    model_option_id: `${PAPER_IMPLEMENTATION_MOTIVE_DECOMPOSITION_PROFILE_ID}.openai-balanced`,
    decomposition_mode: 'decompose_existing_assertions',
    target_ref: ref('core_motive_version', 'core_motive_version_motive_decomposition_l5_001'),
    target_version_id: 'v1',
    target_motive_ref: ref('core_motive', 'core_motive_motive_decomposition_l5_001'),
    target_core_motive_version_ref: ref('core_motive_version', 'core_motive_version_motive_decomposition_l5_001'),
    target_assertion_refs: [ref('motive_assertion', 'assertion_motive_decomposition_l5_001')],
    input_snapshot_ref: ref('implementation_input_snapshot', 'input_snapshot_motive_decomposition_l5_001'),
    input_snapshot_hash: hash('input-snapshot-motive-decomposition-l5-001'),
    source_refs: [
      ref('source_locator', 'source_locator_motive_decomposition_l5_001'),
      ref('citation_candidate', 'citation_candidate_motive_decomposition_l5_001'),
      ref('evidence_unit', 'evidence_unit_motive_decomposition_l5_001'),
    ],
    source_hashes: [
      hash('source-locator-motive-decomposition-l5-001'),
      hash('citation-candidate-motive-decomposition-l5-001'),
      hash('evidence-unit-motive-decomposition-l5-001'),
    ],
    assertion_context_packets: [{
      packet_ref: ref('assertion_context_packet', 'assertion_context_packet_motive_decomposition_l5_001'),
      packet_hash: hash('assertion-context-packet-motive-decomposition-l5-001'),
      assertion_ref: ref('motive_assertion', 'assertion_motive_decomposition_l5_001'),
      assertion_hash: hash('assertion-motive-decomposition-l5-001'),
      assertion_text: 'The method reduces retrieval error by grounding generated sections in source-backed evidence.',
      scope_boundary_summary: 'Only assertions directly supported by source locators and trace manifests are in scope.',
      covered_evidence_refs: [ref('evidence_unit', 'evidence_unit_motive_decomposition_l5_001')],
      covered_trace_manifest_refs: [ref('trace_manifest', 'trace_manifest_motive_decomposition_l5_001')],
      covered_source_refs: [ref('source_locator', 'source_locator_motive_decomposition_l5_001')],
    }],
    trace_manifest_refs: [ref('trace_manifest', 'trace_manifest_motive_decomposition_l5_001')],
    trace_manifest_hashes: [hash('trace-manifest-motive-decomposition-l5-001')],
    source_locator_refs: [ref('source_locator', 'source_locator_motive_decomposition_l5_001')],
    citation_candidate_refs: [ref('citation_candidate', 'citation_candidate_motive_decomposition_l5_001')],
    evidence_refs: [ref('evidence_unit', 'evidence_unit_motive_decomposition_l5_001')],
    accepted_risk_refs: [ref('accepted_risk', 'accepted_risk_motive_decomposition_l5_001')],
    admitted_upstream_artifact_refs: [
      ref('paper_implementation_runtime_artifact', 'admitted_upstream_motive_decomposition_l5_001'),
    ],
    admitted_upstream_artifact_hashes: [hash('admitted-upstream-motive-decomposition-l5-001')],
    preflight_blocker_codes: [],
    ...overrides,
  };
}

function motiveDecompositionDraftAssertionCandidate(
  candidateKey: string,
  overrides: Partial<PaperImplementationMotiveDecompositionDraftAssertionCandidate> = {},
): PaperImplementationMotiveDecompositionDraftAssertionCandidate {
  return {
    candidate_key: candidateKey,
    source_assertion_ref: ref('motive_assertion', 'assertion_motive_decomposition_l5_001'),
    candidate_kind: 'split_child',
    draft_assertion_text: 'The retrieval grounding component reduces unsupported generated claims.',
    scope_boundary_summary: 'Scope is limited to retrieval grounding and source-backed evidence.',
    support_obligation_summary: 'Requires source locator, citation candidate, evidence unit, and trace manifest coverage.',
    covered_evidence_refs: [ref('evidence_unit', 'evidence_unit_motive_decomposition_l5_001')],
    covered_source_refs: [ref('source_locator', 'source_locator_motive_decomposition_l5_001')],
    covered_source_locator_refs: [ref('source_locator', 'source_locator_motive_decomposition_l5_001')],
    covered_citation_candidate_refs: [ref('citation_candidate', 'citation_candidate_motive_decomposition_l5_001')],
    covered_trace_manifest_refs: [ref('trace_manifest', 'trace_manifest_motive_decomposition_l5_001')],
    decomposition_check: {
      compoundness_status: 'multiple_obligations',
      scope_change_status: 'split',
      evidence_coverage_status: 'full',
      trace_alignment_status: 'aligned',
      new_claim_risk: false,
      human_confirmation_required: false,
      blocking_reason_codes: [],
      recommended_next_gate: 'motive_assertion_review',
    },
    blocker_codes: [],
    warning_codes: [],
    recommended_next_gate: 'motive_assertion_review',
    ...overrides,
  };
}

function motiveDecompositionRoleOutput(
  overrides: Partial<PaperImplementationMotiveDecompositionRoleOutput> = {},
): PaperImplementationMotiveDecompositionRoleOutput {
  return {
    role_slot_id: PAPER_IMPLEMENTATION_MOTIVE_DECOMPOSITION_ROLE_SLOT_ID,
    role_status: 'passed',
    summary: 'Motive decomposition proposed draft assertion candidates for deterministic review.',
    cited_source_refs: [ref('source_locator', 'source_locator_motive_decomposition_l5_001')],
    decomposition_result_status: 'candidates_proposed',
    reviewed_assertion_refs: [ref('motive_assertion', 'assertion_motive_decomposition_l5_001')],
    draft_assertion_candidates: [motiveDecompositionDraftAssertionCandidate('split_child_motive_decomposition_l5_001')],
    blocker_codes: [],
    warning_codes: [],
    no_domain_gate_request: true,
    no_queue_side_effect: true,
    no_motive_write_side_effect: true,
    no_motive_evolution_side_effect: true,
    no_board_write_side_effect: true,
    no_evidence_binding_side_effect: true,
    no_trace_repair_queue_side_effect: true,
    ...overrides,
  };
}

interface MotiveEvolutionPriorRoleMaterial {
  designer_role_artifact_ref: TopicSelectionFunctionalRef;
  designer_role_artifact_hash: string;
  option_set_hash: string;
}

function motiveEvolutionRequest(
  overrides: Partial<RunPaperImplementationMotiveEvolutionRuntimeRequest> = {},
): RunPaperImplementationMotiveEvolutionRuntimeRequest {
  return {
    run_id: overrides.run_id ?? 'motive_evolution_l5_run_001',
    run_mode: 'product',
    execution_mode: 'provider_llm',
    model_profile_id: PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_PROFILE_ID,
    model_option_id: `${PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_PROFILE_ID}.openai-balanced`,
    target_ref: ref('core_motive_version', 'core_motive_version_motive_evolution_l5_001'),
    target_version_id: 'core_motive_version_motive_evolution_l5_001@v1',
    target_motive_refs: [ref('core_motive', 'core_motive_motive_evolution_l5_001')],
    target_motive_hashes: [hash('core-motive-motive-evolution-l5-001')],
    target_core_motive_version_refs: [ref('core_motive_version', 'core_motive_version_motive_evolution_l5_001')],
    target_core_motive_version_hashes: [hash('core-motive-version-motive-evolution-l5-001')],
    input_snapshot_ref: ref('implementation_input_snapshot', 'input_snapshot_motive_evolution_l5_001'),
    input_snapshot_hash: hash('input-snapshot-motive-evolution-l5-001'),
    portfolio_snapshot_ref: ref('motive_portfolio_snapshot', 'portfolio_snapshot_motive_evolution_l5_001'),
    portfolio_snapshot_hash: hash('portfolio-snapshot-motive-evolution-l5-001'),
    evidence_board_refs: [ref('motive_evidence_board_version', 'board_version_motive_evolution_l5_001')],
    evidence_board_hashes: [hash('board-version-motive-evolution-l5-001')],
    evidence_binding_refs: [ref('evidence_binding', 'evidence_binding_motive_evolution_l5_001')],
    evidence_binding_hashes: [hash('evidence-binding-motive-evolution-l5-001')],
    challenge_refs: [ref('motive_challenge', 'challenge_motive_evolution_l5_001')],
    conflict_refs: [ref('motive_conflict', 'conflict_motive_evolution_l5_001')],
    trace_manifest_refs: [ref('trace_manifest', 'trace_manifest_motive_evolution_l5_001')],
    trace_manifest_hashes: [hash('trace-manifest-motive-evolution-l5-001')],
    human_confirmation_policy_ref: ref('human_confirmation_policy', 'human_confirmation_policy_motive_evolution_l5_001'),
    human_confirmation_policy_hash: hash('human-confirmation-policy-motive-evolution-l5-001'),
    source_refs: [
      ref('source', 'source_motive_evolution_l5_001'),
      ref('motive_evidence_board_version', 'board_version_motive_evolution_l5_001'),
      ref('evidence_binding', 'evidence_binding_motive_evolution_l5_001'),
      ref('trace_manifest', 'trace_manifest_motive_evolution_l5_001'),
    ],
    source_hashes: [
      hash('source-motive-evolution-l5-001'),
      hash('board-version-motive-evolution-l5-001'),
      hash('evidence-binding-motive-evolution-l5-001'),
      hash('trace-manifest-motive-evolution-l5-001'),
    ],
    motive_context_packets: [{
      packet_ref: ref('motive_context_packet', 'motive_context_packet_motive_evolution_l5_001'),
      packet_hash: hash('motive-context-packet-motive-evolution-l5-001'),
      packet_kind: 'motive_version_state',
      content_summary: 'The current motive version has a source-backed evidence-board repair option.',
      key_facts: [
        'Runtime may propose decision support but cannot write motive, portfolio, board, trace, queue, or Domain Gate payloads.',
      ],
      covered_target_refs: [
        ref('core_motive_version', 'core_motive_version_motive_evolution_l5_001'),
        ref('core_motive', 'core_motive_motive_evolution_l5_001'),
      ],
      covered_evidence_refs: [
        ref('motive_evidence_board_version', 'board_version_motive_evolution_l5_001'),
        ref('evidence_binding', 'evidence_binding_motive_evolution_l5_001'),
      ],
      covered_trace_manifest_refs: [ref('trace_manifest', 'trace_manifest_motive_evolution_l5_001')],
      covered_source_refs: [ref('source', 'source_motive_evolution_l5_001')],
    }],
    validation_cycle_refs: [ref('validation_cycle', 'validation_cycle_motive_evolution_l5_001')],
    validation_cycle_hashes: [hash('validation-cycle-motive-evolution-l5-001')],
    result_packet_refs: [ref('result_interpretation_packet', 'result_packet_motive_evolution_l5_001')],
    result_packet_hashes: [hash('result-packet-motive-evolution-l5-001')],
    cross_board_review_refs: [ref('cross_board_review', 'cross_board_review_motive_evolution_l5_001')],
    cross_board_review_hashes: [hash('cross-board-review-motive-evolution-l5-001')],
    prior_evolution_decision_refs: [ref('motive_evolution_decision', 'prior_evolution_motive_evolution_l5_001')],
    prior_evolution_decision_hashes: [hash('prior-evolution-motive-evolution-l5-001')],
    prior_portfolio_decision_refs: [ref('motive_portfolio_decision', 'portfolio_decision_motive_evolution_l5_001')],
    prior_portfolio_decision_hashes: [hash('portfolio-decision-motive-evolution-l5-001')],
    accepted_risk_refs: [ref('accepted_risk', 'accepted_risk_motive_evolution_l5_001')],
    accepted_risk_hashes: [hash('accepted-risk-motive-evolution-l5-001')],
    human_request_refs: [ref('human_request', 'human_request_motive_evolution_l5_001')],
    human_request_hashes: [hash('human-request-motive-evolution-l5-001')],
    preflight_blocker_codes: [],
    ...overrides,
  };
}

function motiveEvolutionPriorFromGatewayRequest(
  request: LlmStructuredOutputRequest,
): MotiveEvolutionPriorRoleMaterial {
  const fallback = motiveEvolutionFallbackPrior();
  const userMessage = request.messages.find((message) => message.role === 'user')?.content;
  if (!userMessage) {
    return fallback;
  }
  try {
    const parsed = JSON.parse(userMessage) as {
      prior_role_artifacts?: Array<{
        artifact_ref?: TopicSelectionFunctionalRef;
        artifact_hash?: string;
        option_set_hash?: string | null;
      }>;
    };
    const prior = parsed.prior_role_artifacts?.[0];
    return {
      designer_role_artifact_ref: prior?.artifact_ref ?? fallback.designer_role_artifact_ref,
      designer_role_artifact_hash: prior?.artifact_hash ?? fallback.designer_role_artifact_hash,
      option_set_hash: prior?.option_set_hash ?? fallback.option_set_hash,
    };
  } catch {
    return fallback;
  }
}

function motiveEvolutionFallbackPrior(): MotiveEvolutionPriorRoleMaterial {
  return {
    designer_role_artifact_ref: ref('motive_evolution_role_artifact', 'designer_role_motive_evolution_l5_001'),
    designer_role_artifact_hash: hash('designer-role-motive-evolution-l5-001'),
    option_set_hash: hash('motive-evolution-option-set-l5-001'),
  };
}

function motiveEvolutionChallengeCheck(
  overrides: Partial<PaperImplementationMotiveEvolutionChallengeCheck> = {},
): PaperImplementationMotiveEvolutionChallengeCheck {
  return {
    evidence_status: 'partial',
    trace_status: 'satisfied',
    portfolio_status: 'satisfied',
    human_confirmation_status: 'not_applicable',
    downstream_impact_status: 'partial',
    blocking_reason_codes: [],
    ...overrides,
  };
}

function motiveEvolutionDesignedOption(
  overrides: Partial<PaperImplementationMotiveEvolutionDesignedOption> = {},
): PaperImplementationMotiveEvolutionDesignedOption {
  return {
    option_kind: 'repair_evidence_board_first',
    supporting_refs: [
      ref('core_motive_version', 'core_motive_version_motive_evolution_l5_001'),
      ref('motive_evidence_board_version', 'board_version_motive_evolution_l5_001'),
      ref('evidence_binding', 'evidence_binding_motive_evolution_l5_001'),
    ],
    challenging_refs: [
      ref('motive_challenge', 'challenge_motive_evolution_l5_001'),
      ref('trace_manifest', 'trace_manifest_motive_evolution_l5_001'),
    ],
    portfolio_impact_class: 'evidence_board_only',
    human_confirmation_required: false,
    recommended_next_gate: 'evidence_board_curation',
    blocker_codes: [],
    warning_codes: [],
    ...overrides,
  };
}

function motiveEvolutionDecisionOption(
  overrides: Partial<PaperImplementationMotiveEvolutionDecisionOption> = {},
): PaperImplementationMotiveEvolutionDecisionOption {
  return {
    ...motiveEvolutionDesignedOption(),
    challenge_check: motiveEvolutionChallengeCheck(),
    ...overrides,
  };
}

function motiveEvolutionDesignedOptionsByKey(
  optionKey: string,
  overrides: Partial<PaperImplementationMotiveEvolutionDesignedOption> = {},
): Record<string, PaperImplementationMotiveEvolutionDesignedOption> {
  return {
    [optionKey]: motiveEvolutionDesignedOption(overrides),
  };
}

function motiveEvolutionDecisionOptionsByKey(
  optionKey: string,
  overrides: Partial<PaperImplementationMotiveEvolutionDecisionOption> = {},
): Record<string, PaperImplementationMotiveEvolutionDecisionOption> {
  return {
    [optionKey]: motiveEvolutionDecisionOption(overrides),
  };
}

function motiveEvolutionDesignerRoleOutput(
  overrides: Partial<PaperImplementationMotiveEvolutionOptionDesignerRoleOutput> = {},
): PaperImplementationMotiveEvolutionOptionDesignerRoleOutput {
  return {
    role_slot_id: PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_OPTION_DESIGNER_ROLE_SLOT_ID,
    role_status: 'passed',
    summary: 'Motive evolution runtime designed support options for deterministic review.',
    cited_source_refs: [ref('source', 'source_motive_evolution_l5_001')],
    support_result_status: 'options_proposed',
    blocker_codes: [],
    warning_codes: [],
    no_domain_gate_request: true,
    no_queue_side_effect: true,
    no_motive_write_side_effect: true,
    no_motive_evolution_side_effect: true,
    no_portfolio_mutation_side_effect: true,
    no_board_write_side_effect: true,
    no_evidence_binding_side_effect: true,
    no_trace_repair_queue_side_effect: true,
    reviewed_target_motive_refs: [ref('core_motive', 'core_motive_motive_evolution_l5_001')],
    reviewed_core_motive_version_refs: [ref('core_motive_version', 'core_motive_version_motive_evolution_l5_001')],
    designed_options: motiveEvolutionDesignedOptionsByKey('evolution_option_l5_001'),
    option_set_hash: hash('motive-evolution-option-set-l5-001'),
    ...overrides,
  };
}

function motiveEvolutionRiskChallengerRoleOutput(
  prior: MotiveEvolutionPriorRoleMaterial,
  overrides: Partial<PaperImplementationMotiveEvolutionRiskChallengerRoleOutput> = {},
): PaperImplementationMotiveEvolutionRiskChallengerRoleOutput {
  return {
    role_slot_id: PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_RISK_CHALLENGER_ROLE_SLOT_ID,
    role_status: 'passed',
    summary: 'Motive evolution runtime challenged every support option for deterministic review.',
    cited_source_refs: [ref('source', 'source_motive_evolution_l5_001')],
    support_result_status: 'options_proposed',
    blocker_codes: [],
    warning_codes: [],
    no_domain_gate_request: true,
    no_queue_side_effect: true,
    no_motive_write_side_effect: true,
    no_motive_evolution_side_effect: true,
    no_portfolio_mutation_side_effect: true,
    no_board_write_side_effect: true,
    no_evidence_binding_side_effect: true,
    no_trace_repair_queue_side_effect: true,
    designer_role_artifact_ref: prior.designer_role_artifact_ref,
    designer_role_artifact_hash: prior.designer_role_artifact_hash,
    option_set_hash: prior.option_set_hash,
    challenged_option_keys: ['evolution_option_l5_001'],
    decision_options: motiveEvolutionDecisionOptionsByKey('evolution_option_l5_001'),
    ...overrides,
  };
}

/**
 * T-124 S3-β1: encode a canonical motive-evolution role output as the
 * provider wire shape (designed/decision option maps → entry arrays with an
 * explicit option_key). The L5 provider path goes through the real
 * orchestrator ajv gate, which now validates provider outputs against the
 * wire schemas.
 */
function motiveEvolutionWire(
  output: PaperImplementationMotiveEvolutionRoleOutput | Record<string, unknown>,
): Record<string, unknown> {
  const record = output as Record<string, unknown>;
  if (record.designed_options && typeof record.designed_options === 'object') {
    const { designed_options: designedOptions, ...rest } = record;
    return {
      ...rest,
      designed_option_entries: Object.entries(designedOptions as Record<string, object>).map(
        ([optionKey, option]) => ({ option_key: optionKey, ...option }),
      ),
    };
  }
  if (record.decision_options && typeof record.decision_options === 'object') {
    const { decision_options: decisionOptions, ...rest } = record;
    return {
      ...rest,
      decision_option_entries: Object.entries(decisionOptions as Record<string, object>).map(
        ([optionKey, option]) => ({ option_key: optionKey, ...option }),
      ),
    };
  }
  return record;
}

function assertNoNonProviderRuntimeArtifacts(artifacts: PaperImplementationRuntimeArtifactEnvelope[]): void {
  assert.equal(
    artifacts.some((artifact) =>
      artifact.execution_mode === 'mocked_llm' || artifact.execution_mode === 'codex_assisted'),
    false,
  );
}

function telemetry(request: LlmStructuredOutputRequest): LlmCallTelemetry {
  return {
    provider_id: request.model.providerId,
    model_id: request.model.modelId,
    profile_id: request.model.profileId ?? null,
    prompt_template_id: request.prompt.promptTemplateId,
    prompt_template_version: request.prompt.version,
    elapsed_ms: 10,
    request_count: 1,
    retry_count: 0,
    timeout_count: 0,
    rate_limit_count: 0,
    input_tokens: null,
    output_tokens: null,
    embedding_input_tokens: null,
    total_tokens: null,
    cost_usd: null,
    provider_side_cache_hit: null,
    provider_side_cache_read_tokens: null,
    provider_side_cache_write_tokens: null,
  };
}

function ref(refType: string, refId: string): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: TITLE_CARD_ID,
    version_id: `${refId}@v1`,
  };
}

function hash(value: unknown): string {
  return sha256Text(typeof value === 'string' ? value : stableStringify(value));
}

// Resume and Human acceptance retain the original admitted role chain.

// T-133 P2 (D-133-2/3): the motive lane driven end-to-end through the
// coordinator in provider mode — confirmable lineage option park,
// confirm-and-continue, mixed-defect red line, and the verb locks.

const T133_PARK_OPTION_KEY = 'evolution_option_l5_park_001';
const T133_REPAIR_OPTION_KEY = 'evolution_option_l5_001';

function t133MotiveLaneSlotPayloads(): Record<string, Record<string, unknown>> {
  // Lane B couples the two slots through the same frozen source refs/hashes
  // bundle — use the union of both fixtures' bundles so every slot-side
  // refs-subset check keeps holding.
  const decompositionBase = motiveDecompositionRequest();
  const evolutionBase = motiveEvolutionRequest();
  const bundle = {
    source_refs: [...decompositionBase.source_refs, ...evolutionBase.source_refs],
    source_hashes: [...decompositionBase.source_hashes, ...evolutionBase.source_hashes],
  };
  const strip = (request: Record<string, unknown>): Record<string, unknown> => {
    const payload = { ...request };
    for (const field of ['run_id', 'run_mode', 'execution_mode']) {
      delete payload[field];
    }
    return payload;
  };
  return {
    [PAPER_IMPLEMENTATION_MOTIVE_DECOMPOSITION_SLOT_ID]:
      strip(motiveDecompositionRequest(bundle) as unknown as Record<string, unknown>),
    [PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_SLOT_ID]:
      strip(motiveEvolutionRequest(bundle) as unknown as Record<string, unknown>),
  };
}

function t133ParkDesignedOptionOverrides(): Partial<PaperImplementationMotiveEvolutionDesignedOption> {
  return {
    option_kind: 'park',
    portfolio_impact_class: 'lineage_change',
    human_confirmation_required: true,
    recommended_next_gate: 'human_confirmation',
  };
}

function t133DesignerOutputWithPark(): PaperImplementationMotiveEvolutionOptionDesignerRoleOutput {
  return motiveEvolutionDesignerRoleOutput({
    designed_options: {
      [T133_REPAIR_OPTION_KEY]: motiveEvolutionDesignedOption(),
      [T133_PARK_OPTION_KEY]: motiveEvolutionDesignedOption(t133ParkDesignedOptionOverrides()),
    },
    option_set_hash: hash('motive-evolution-option-set-t133-park'),
  });
}

function t133ChallengerOutputWithPark(
  prior: MotiveEvolutionPriorRoleMaterial,
): PaperImplementationMotiveEvolutionRiskChallengerRoleOutput {
  return motiveEvolutionRiskChallengerRoleOutput(prior, {
    challenged_option_keys: [T133_REPAIR_OPTION_KEY, T133_PARK_OPTION_KEY],
    decision_options: {
      [T133_REPAIR_OPTION_KEY]: motiveEvolutionDecisionOption(),
      [T133_PARK_OPTION_KEY]: motiveEvolutionDecisionOption({
        ...t133ParkDesignedOptionOverrides(),
        blocker_codes: ['human_confirmation_required_for_lineage_change_t133'],
        challenge_check: motiveEvolutionChallengeCheck({
          evidence_status: 'satisfied',
          trace_status: 'satisfied',
          portfolio_status: 'satisfied',
          downstream_impact_status: 'satisfied',
          human_confirmation_status: 'blocked',
          blocking_reason_codes: ['human_confirmation_missing_t133'],
        }),
      }),
    },
  });
}

function t133MotiveLaneGateway(): ScriptedLlmGateway {
  return new ScriptedLlmGateway((request) => {
    const operation = request.executionContext.operation;
    if (operation === PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_RISK_CHALLENGER_ROLE_SLOT_ID) {
      return motiveEvolutionWire(
        t133ChallengerOutputWithPark(motiveEvolutionPriorFromGatewayRequest(request)),
      );
    }
    if (operation === PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_OPTION_DESIGNER_ROLE_SLOT_ID) {
      return motiveEvolutionWire(t133DesignerOutputWithPark());
    }
    return motiveDecompositionRoleOutput();
  });
}

async function t133ParkedMotiveLaneRun(): Promise<{
  gateway: ScriptedLlmGateway;
  lane: ReturnType<typeof coordinatorFixture>;
  runId: string;
  advanced: Awaited<ReturnType<PaperImplementationRunCoordinatorService['advance']>>;
}> {
  const gateway = t133MotiveLaneGateway();
  const lane = coordinatorFixture(gateway);
  const run = await lane.coordinator.createCoordinatorRun(PROJECT_ID, {
    lane_id: 'motive',
    run_mode: 'product',
    execution_mode: 'provider_llm',
    budget_envelope: { max_steps: 5, max_provider_calls: 8 },
    slot_request_payloads: t133MotiveLaneSlotPayloads(),
  });
  const advanced = await lane.coordinator.advance(PROJECT_ID, run.coordinator_run_id, {
    holder_id: 'holder_t133_motive_lane',
  });
  return { gateway, lane, runId: run.coordinator_run_id, advanced };
}

async function t133SeedApprovedEvolutionDecision(
  lane: ReturnType<typeof coordinatorFixture>,
  options: {
    applicationStatus?: MotiveEvolutionDecision['application_status'];
    idSuffix?: string;
    decisionCreatedAt?: string;
    sourceMotiveRefId?: string;
    confirmation?: 'consumed' | 'wrong_scope' | 'wrong_consumer' | 'none';
  } = {},
): Promise<{ decisionId: string; confirmationId: string }> {
  const suffix = options.idSuffix ?? '001';
  const decisionId = `motive_evolution_decision_t133_park_${suffix}`;
  const confirmationId = `human_confirmation_t133_park_${suffix}`;
  const confirmationMode = options.confirmation ?? 'consumed';
  if (confirmationMode !== 'none') {
    await lane.humanConfirmationRepository.createHumanConfirmationRecord({
      confirmation_record_id: confirmationId,
      implementation_project_id: PROJECT_ID,
      confirmation_scope: confirmationMode === 'wrong_scope'
        ? 'motive_portfolio_decision'
        : 'motive_evolution_decision',
      target_refs: [ref('core_motive', 'core_motive_motive_evolution_l5_001')],
      reviewed_sources: [],
      transition_attempt_ref: null,
      gate_result_refs: [],
      rationale: 'Reviewed the park option and its lineage impact before confirming.',
      confirmed_by_actor_type: 'human',
      confirmed_by_actor_id: 'reviewer_t133_001',
      policy_version_id: null,
      status: 'active',
      status_reason: null,
      created_at: NOW,
      updated_at: null,
      consumed_at: NOW,
      consumed_by_ref: {
        ref_type: 'motive_evolution_decision',
        ref_id: confirmationMode === 'wrong_consumer' ? 'motive_evolution_decision_someone_else' : decisionId,
        title_card_id: null,
        version_id: null,
      },
    });
  }
  await lane.motiveRepository.createMotiveEvolutionDecision({
    motive_evolution_decision_id: decisionId,
    implementation_project_id: PROJECT_ID,
    source_motive_refs: [ref('core_motive', options.sourceMotiveRefId ?? 'core_motive_motive_evolution_l5_001')],
    triggering_validation_cycle_refs: [],
    triggering_result_packet_refs: [],
    triggering_cross_board_review_refs: [],
    triggering_human_request_refs: [],
    evolution_type: 'park',
    effect_class: 'structural_evolution',
    decision_summary: 'Park the motive pending the lineage decision.',
    decision_rationale: 'The park option was human-confirmed through the authority chain.',
    change_set: {},
    proposed_outputs: {},
    evidence_basis: {},
    impact_analysis: {},
    gate: {},
    proposed_by: 'human',
    confirmed_by: confirmationMode === 'none' ? null : 'human',
    human_confirmation_required: confirmationMode !== 'none',
    confirmation_ref: confirmationMode === 'none'
      ? null
      : {
        ref_type: 'human_confirmation_record',
        ref_id: confirmationId,
        title_card_id: null,
        version_id: null,
      },
    application_status: options.applicationStatus ?? 'approved',
    trace_manifest_ref: null,
    trace_manifest_id: 'trace_manifest_t133_park_001',
    policy_version_id: null,
    created_at: options.decisionCreatedAt ?? NOW,
  });
  return { decisionId, confirmationId };
}

test('L5 motive evolution confirm-and-continue completes the motive lane without re-running the slot (T-133 P2)', async () => {
  const { gateway, lane, runId, advanced } = await t133ParkedMotiveLaneRun();
  assert.equal(advanced.run.run_status, 'waiting_review');
  const { decisionId, confirmationId } = await t133SeedApprovedEvolutionDecision(lane);

  const resumed = await lane.coordinator.advance(PROJECT_ID, runId, {
    holder_id: 'holder_t133_confirm_reviewer',
    review_acceptance: {
      slot_id: PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_SLOT_ID,
      decision_ref: decisionId,
      acceptance_actor_id: 'reviewer_t133_001',
    },
  });

  // Zero re-runs: the gateway saw no additional calls.
  assert.equal(gateway.calls.length, 3);
  assert.equal(resumed.run.run_status, 'completed');
  const evolutionSteps = resumed.steps.filter(
    (step) => step.slot_id === PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_SLOT_ID,
  );
  assert.deepEqual(evolutionSteps.map((step) => step.outcome), ['waiting_review', 'passed']);
  const accepted = evolutionSteps[1]!;
  assert.equal(accepted.provider_call_count, 0);
  assert.equal(accepted.runtime_artifact_id, evolutionSteps[0]?.runtime_artifact_id);
  assert.equal(accepted.runtime_artifact_hash, evolutionSteps[0]?.runtime_artifact_hash);
  assert.deepEqual(accepted.review_acceptance, {
    decision_ref: decisionId,
    human_confirmation_ref: confirmationId,
    acceptance_actor_id: 'reviewer_t133_001',
  });
  assert.equal(accepted.advance_holder_id, 'holder_t133_confirm_reviewer');
});

test('L5 motive evolution rejected acceptance leaves the run parked and a later valid confirm succeeds (T-133 P3 C1)', async () => {
  // Adversarial C1 regression pin: wrong-verb and invalid-ref advances are
  // client-recoverable — the park must survive every rejection and the ONE
  // legitimate exit must still work afterwards.
  const { gateway, lane, runId, advanced } = await t133ParkedMotiveLaneRun();
  assert.equal(advanced.run.run_status, 'waiting_review');

  // ① plain re-advance (wrong verb) → 409, park survives.
  await assert.rejects(
    lane.coordinator.advance(PROJECT_ID, runId, { holder_id: 'holder_t133_c1_plain' }),
    (error: unknown) => error instanceof AppError && error.statusCode === 409,
  );
  assert.equal((await lane.coordinator.getCoordinatorRun(PROJECT_ID, runId)).run.run_status, 'waiting_review');

  // ② nonexistent decision_ref (typo) → 409, park survives.
  await assert.rejects(
    lane.coordinator.advance(PROJECT_ID, runId, {
      holder_id: 'holder_t133_c1_typo',
      review_acceptance: {
        slot_id: PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_SLOT_ID,
        decision_ref: 'motive_evolution_decision_typo_does_not_exist',
        acceptance_actor_id: 'reviewer_t133_001',
      },
    }),
    (error: unknown) => error instanceof AppError && error.statusCode === 409,
  );
  assert.equal((await lane.coordinator.getCoordinatorRun(PROJECT_ID, runId)).run.run_status, 'waiting_review');

  // ③ the legitimate confirm still succeeds — nothing was terminalized.
  const { decisionId } = await t133SeedApprovedEvolutionDecision(lane, { idSuffix: 'c1' });
  const resumed = await lane.coordinator.advance(PROJECT_ID, runId, {
    holder_id: 'holder_t133_c1_confirm',
    review_acceptance: {
      slot_id: PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_SLOT_ID,
      decision_ref: decisionId,
      acceptance_actor_id: 'reviewer_t133_001',
    },
  });
  assert.equal(resumed.run.run_status, 'completed');
  assert.equal(gateway.calls.length, 3);
});

test('L5 feasibility planning refuses a non-proceed route skeptic final with a fail-closed 409 (T-133 downstream gate, feasibility side)', async () => {
  const gateway = new ScriptedLlmGateway((request) => t133ReviseSkepticOutput(userPayloadOf(request)));
  const fixture = realRuntimeFixture(gateway);
  const lineage = await seedAdmittedValidationPlanningLineage(l5LineageSeedOptions(fixture));

  const reviseSkeptic = await fixture.routePlanningService.runRouteSkepticReview(PROJECT_ID, routePlanningRequest('skeptic', {
    run_id: 'route_skeptic_t133_feasibility_gate_run_001',
    admitted_route_proposal: { ref: lineage.routeProposalRef, hash: lineage.routeProposalHash },
  }));
  assert.equal(reviseSkeptic.status, 'passed');
  const reviseFinal = reviseSkeptic.final_runtime_artifact;
  assert.ok(reviseFinal?.final_artifact_ref);
  assert.ok(reviseFinal?.final_artifact_hash);

  await assert.rejects(
    fixture.feasibilityPlanningService.runProbePlanCandidates(PROJECT_ID, feasibilityPlanningRequest({
      run_id: 'feasibility_t133_downstream_gate_run_001',
      lineage: {
        ...lineage,
        routeSkepticRef: reviseFinal.final_artifact_ref!,
        routeSkepticHash: reviseFinal.final_artifact_hash!,
      },
    })),
    (error: unknown) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.statusCode, 409);
      assert.equal((error.details as { guard?: string } | undefined)?.guard, 'route_skeptic_disposition_proceed');
      return true;
    },
  );
});

function userPayloadOf(request: LlmStructuredOutputRequest): Record<string, unknown> {
  const user = request.messages.find((message) => message.role === 'user')?.content ?? '{}';
  // Absent optional fields in the prompt serialize as literal undefined.
  return JSON.parse(user.replace(/:undefined/g, ':null')) as Record<string, unknown>;
}
