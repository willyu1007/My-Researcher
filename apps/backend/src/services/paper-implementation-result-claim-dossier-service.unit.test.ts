import { n7ActionReviewSourceFixture } from './test-fixtures/n7-question-review-v2.fixture.js';
import assert from 'node:assert/strict';
import test from 'node:test';

import type {
  ImplementationFeedbackEvent,
  ImplementationIntakeSnapshot,
  ImplementationProject,
  RecordImplementationFeedbackEventRequest,
  RecordImplementationFeedbackEventResponse,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-contracts';
import type {
  ClaimTracePacket,
  TraceLineageBundle,
  TraceManifest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-trace-contracts';
import type {
  ClosedResultInterpretationPacketV2,
  CreateClaimCandidateRequest,
  CreateImplementationDossierRequest,
  CreateResultInterpretationPacketRequest,
  ResultInterpretationPacket,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import type {
  PaperImplementationRunEvidenceUnitV2,
  ValidationCycleClosureV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-evidence-v2-contracts';
import type {
  PaperImplementationScientificClosureProposalV1,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import type {
  ValidationCycle,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-validation-contracts';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';

import { AppError } from '../errors/app-error.js';
import { InMemoryPaperImplementationResultClaimDossierRepository } from '../repositories/in-memory-paper-implementation-result-claim-dossier-repository.js';
import { InMemoryPaperImplementationTraceRepository } from '../repositories/in-memory-paper-implementation-trace-repository.js';
import {
  InMemoryPaperImplementationHumanConfirmationRepository,
} from '../repositories/in-memory-paper-implementation-human-confirmation-repository.js';
import type {
  PaperImplementationBootstrapPersistence,
  PaperImplementationBootstrapResult,
  PaperImplementationRepository,
} from '../repositories/paper-implementation.repository.js';
import type { PaperImplementationValidationRepository } from '../repositories/paper-implementation-validation.repository.js';
import type {
  PaperImplementationClaimSupportRunEvidenceUnitV2Resolution,
  PaperImplementationEvidenceV2ClaimSupportReader,
} from '../repositories/paper-implementation-evidence-v2.repository.js';
import type { PaperImplementationStoredValidationCycleClosureV2 } from '../repositories/paper-implementation-validation-cycle-closure-v2.repository.js';
import { hashClaimExpansionReview, PaperImplementationResultClaimDossierService } from './paper-implementation-result-claim-dossier-service.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';
import type { N7ReceiptSource } from '@paper-engineering-assistant/shared/research-lifecycle/n7-action-receipt-contracts';
import type { N7DeferredCatalogue } from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';
import { createN7DeferredCatalogue } from './n7-deferred-obligation-service.js';

const NOW = '2026-05-21T00:00:00.000Z';
const N7_SOURCE = { contract: { ref_id: 'question', version_id: 'v2' }, confirmed_snapshot_hash: 'frozen-question' };
const PROJECT_ID = 'implementation_project_001';
const VALIDATION_CYCLE_ID = 'validation_cycle_001';
const RUN_EVIDENCE_ID = 'run_evidence_unit_001';
const RUN_EVIDENCE_CONTENT_HASH = 'sha256:run-evidence-unit-v2-content-001';
const CLOSURE_ID = 'validation_cycle_closure_001';
const CLOSURE_SNAPSHOT_HASH = 'sha256:closed-cycle-snapshot-001';

function ref(refType: string, refId: string, versionId: string | null = null): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: 'title_card_001',
    version_id: versionId,
  };
}

class StaticProjectRepository implements PaperImplementationRepository {
  readonly project: ImplementationProject = {
    implementation_project_id: PROJECT_ID,
    intake_snapshot_id: 'intake_snapshot_001',
    workspace_id: 'workspace_001',
    title_card_id: 'title_card_001',
    paper_project_bridge_id: 'paper_project_bridge_001',
    bridge_payload_hash: 'bridge_hash_001',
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

class StaticFeedbackRecorder {
  readonly calls: RecordImplementationFeedbackEventRequest[] = [];

  async recordFeedbackEvent(
    _implementationProjectId: string,
    request: RecordImplementationFeedbackEventRequest,
  ): Promise<RecordImplementationFeedbackEventResponse> {
    this.calls.push(structuredClone(request));
    return {
      feedback_event: {
        feedback_event_id: 'implementation_feedback_event_001',
        implementation_project_id: PROJECT_ID,
        intake_snapshot_id: 'intake_snapshot_001',
        paper_project_bridge_id: 'paper_project_bridge_001',
        feedback_type: request.feedback_type,
        severity: request.severity,
        summary: request.summary,
        source_object_refs: request.source_object_refs ?? [],
        evidence_refs: request.evidence_refs ?? [],
        run_refs: request.run_refs ?? [],
        recommended_upstream_action: request.recommended_upstream_action ?? 'recheck_topic_selection',
        feedback_status: 'recheck_requested',
        downstream_topic_feedback_ref: null,
        downstream_recheck_request: null,
        downstream_impact_summary: null,
        artifact_refs: request.artifact_refs ?? [],
        payload: request.feedback_payload ?? {},
        policy_version_id: request.policy_version_id ?? null,
        created_by: request.created_by ?? 'system',
        created_at: NOW,
      },
      downstream_topic_feedback: null,
    };
  }
}

function emptyLineage(): TraceLineageBundle {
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

function traceManifest(id: string, targetType: string, targetId: string): TraceManifest {
  return {
    trace_manifest_id: id,
    implementation_project_id: PROJECT_ID,
    target_ref: ref(targetType, targetId),
    lineage: emptyLineage(),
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
  };
}

function makeV2RunEvidenceUnit(): PaperImplementationRunEvidenceUnitV2 {
  return {
    run_evidence_unit_id: RUN_EVIDENCE_ID,
    schema_version: 'v1',
    implementation_project_id: PROJECT_ID,
    validation_cycle_id: VALIDATION_CYCLE_ID,
    branch_id: 'branch_001',
    work_order_revision_id: 'work_order_revision_001',
    work_order_revision_hash: 'sha256:work-order-revision-001',
    branch_revision_sequence: 1,
    run_id: 'run_001',
    run_manifest_hash: 'sha256:run-manifest-001',
    evidence_candidate_id: 'evidence_candidate_001',
    evidence_candidate_content_hash: 'sha256:evidence-candidate-001',
    validation_report_id: 'validation_report_001',
    validation_hash: 'sha256:validation-report-001',
    evaluation_protocol_revision_id: 'evaluation_protocol_revision_001',
    evaluation_protocol_content_hash: 'sha256:evaluation-protocol-001',
    content_hash: RUN_EVIDENCE_CONTENT_HASH,
  };
}

function makeValidationRepository(): PaperImplementationValidationRepository {
  return {
    findValidationCycleById: async () => ({
      validation_cycle_id: VALIDATION_CYCLE_ID,
      implementation_project_id: PROJECT_ID,
      input_snapshot_id: 'validation_input_snapshot_001',
      target: {
        target_type: 'core_motive_version',
        target_id: 'core_motive_version_001',
        target_version_id: '1',
      },
      trigger: {
        trigger_type: 'board_gap',
        trigger_refs: [],
      },
      cycle_type: 'probe_execution',
      validation_frame: {
        validation_question: 'Does evidence support the claim?',
        assumptions_under_test: ['Assumption.'],
        assertions_under_test: [ref('motive_assertion', 'motive_assertion_001')],
        decision_if_pass: 'Prepare claim.',
        decision_if_fail: 'Lower claim ceiling.',
        decision_if_inconclusive: 'Collect more evidence.',
        expected_information_gain: 'high',
        why_this_cycle_now: 'The board is ready.',
      },
      context: {
        input_snapshot_id: 'validation_input_snapshot_001',
        implementation_project_id: PROJECT_ID,
        context_policy_version_id: 'validation_context_v1',
        included_refs: {
          motive_version_refs: [],
          board_version_refs: [],
          evidence_refs: [],
          route_refs: [],
          work_order_refs: [],
          result_packet_refs: [],
          experiment_plan_light_refs: [],
        },
        excluded_context_notes: [],
        input_snapshot_hash: 'validation_input_hash_001',
        created_by: 'system',
        created_at: NOW,
      },
      criteria: {
        pass_conditions: ['Pass.'],
        fail_conditions: ['Fail.'],
        inconclusive_conditions: ['Inconclusive.'],
        stop_conditions: ['Stop.'],
        minimum_artifacts_required: ['Run evidence.'],
      },
      budget: {
        budget_id: 'validation_budget_001',
        max_runtime: 'PT1H',
        max_compute: 'local_cpu',
        max_human_review_count: 1,
        retry_budget: 0,
      },
      lifecycle_status: 'completed',
      execution_status: 'completed',
      outputs: {
        evidence_unit_refs: [],
        evidence_binding_refs: [],
        board_update_refs: [],
        route_update_refs: [],
        work_order_result_refs: [],
        result_interpretation_packet_refs: [],
        quality_signal_refs: [],
        recommended_evolution_decision_refs: [],
      },
      cycle_assessment: null,
      trace_manifest_ref: ref('trace_manifest', 'trace_manifest_validation_001'),
      trace_manifest_id: 'trace_manifest_validation_001',
      gate_result_id: 'validation_gate_result_001',
      decision_exit: null,
      confirmation_level: 'human_confirmed',
      confirmed_by: 'human',
      policy_version_id: 'policy_v1',
      created_by: 'system',
      created_at: NOW,
      updated_at: NOW,
      admitted_at: NOW,
      completed_at: NOW,
    } satisfies ValidationCycle),
    findExperimentPlanLightById: async () => null,
  } as unknown as PaperImplementationValidationRepository;
}

function makeEvidenceV2Reader(
  resolution: PaperImplementationClaimSupportRunEvidenceUnitV2Resolution,
): PaperImplementationEvidenceV2ClaimSupportReader {
  return {
    resolveClaimSupportRunEvidenceUnit: async (input) => {
      if (
        'run_evidence_unit' in resolution
        && (
          resolution.run_evidence_unit.run_evidence_unit_id !== input.run_evidence_unit_id
          || resolution.run_evidence_unit.implementation_project_id
            !== input.implementation_project_id
        )
      ) {
        return { status: 'not_found' };
      }
      if (
        'run_evidence_unit' in resolution
        && input.expected_content_hash !== null
        && resolution.run_evidence_unit.content_hash !== input.expected_content_hash
      ) {
        return {
          status: 'v2_content_hash_mismatch',
          run_evidence_unit: structuredClone(resolution.run_evidence_unit),
        };
      }
      return structuredClone(resolution);
    },
  };
}

function validResultRequest(): CreateResultInterpretationPacketRequest {
  return {
    result_interpretation_packet_id: 'result_interpretation_packet_001',
    validation_cycle_id: VALIDATION_CYCLE_ID,
    source: {
      run_evidence_refs: [ref('run_evidence_unit', RUN_EVIDENCE_ID, RUN_EVIDENCE_CONTENT_HASH)],
      validation_report_refs: [ref('result_validation_report', 'result_validation_report_001')],
      metric_refs: [ref('metric', 'metric_001')],
      failed_run_refs: [],
      inconclusive_run_refs: [],
      stale_or_invalidated_evidence_refs: [],
    },
    result_summary: {
      result_summary: 'The trusted run supports the bounded assertion.',
      supports_assertion_refs: [ref('motive_assertion', 'motive_assertion_001')],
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
      reliability_notes: [],
    },
    claim_implications: {
      allowed_claim_ceiling: 'moderate' as const,
      forbidden_overclaims: ['broad generalization'],
      recommended_claim_refs: [],
      required_followup_refs: [],
    },
    trace_manifest_id: 'trace_manifest_result_001',
  };
}

function historicalResultPacket(
  claimCeiling: 'tentative' | 'moderate' | 'strong' = 'moderate',
  interpretationGateStatus: 'passed' | 'passed_with_risk' = 'passed',
): ResultInterpretationPacket {
  const request = validResultRequest();
  request.claim_implications.allowed_claim_ceiling = claimCeiling;
  return {
    result_interpretation_packet_id: request.result_interpretation_packet_id,
    implementation_project_id: PROJECT_ID,
    validation_cycle_id: request.validation_cycle_id,
    schema_version: 'PaperImplementationResultInterpretationPacket@v2',
    closure_id: CLOSURE_ID,
    closure_snapshot_hash: CLOSURE_SNAPSHOT_HASH,
    packet_content_hash: 'sha256:test-packet-content-001',
    experiment_plan_light_id: null,
    source: request.source,
    result_summary: request.result_summary,
    reliability: request.reliability,
    claim_implications: request.claim_implications,
    interpretation_gate_status: interpretationGateStatus,
    trace_manifest_ref: ref('trace_manifest', request.trace_manifest_id),
    trace_manifest_id: request.trace_manifest_id,
    policy_version_id: 'policy_v1',
    created_by: 'system',
    created_at: NOW,
  };
}

function storedClosure(
  implementationProjectId: string = PROJECT_ID,
): PaperImplementationStoredValidationCycleClosureV2 {
  const closure: ValidationCycleClosureV2 = {
    closure_id: CLOSURE_ID,
    schema_version: 'v1',
    validation_cycle_id: VALIDATION_CYCLE_ID,
    cycle_version_at_closure: 1,
    closure_kind: 'scientific_evidence_assessed',
    scientific_disposition: 'positive',
    selected_exit_key: 'continue-to-claim',
    accepted_proposal_id: 'scientific-proposal-001',
    accepted_proposal_hash: 'scientific-proposal-hash-001',
    scientific_authority: {
      schema_version: 'PaperImplementationValidationCycleScientificAuthority@v1',
      evaluation_protocol_revision_id: 'protocol-001',
      evaluation_protocol_content_hash: 'sha256:protocol-001',
      primary_comparison_fact_id: 'comparison-fact-001',
      primary_comparison_fact_hash: 'sha256:comparison-fact-001',
      primary_comparison_key: 'primary',
      registered_relation: 'supports_registered_expectation',
    },
    closure_watermark: {
      schema_version: 'v1',
      validation_cycle_id: VALIDATION_CYCLE_ID,
      expected_cycle_version: 1,
      ordered_branches: [],
      active_real_attempt_count: 0,
      closure_input_hash: 'sha256:closure-input-001',
    },
    closure_snapshot_hash: CLOSURE_SNAPSHOT_HASH,
  };
  return {
    implementation_project_id: implementationProjectId,
    closure,
    idempotency_key: 'close-cycle-001',
    created_at: NOW,
  };
}

function acceptedProposal(
  claimCeiling: 'tentative' | 'moderate' | 'strong' = 'moderate',
): PaperImplementationScientificClosureProposalV1 {
  return {
    schema_version: 'PaperImplementationScientificClosureProposal@v1',
    validation_cycle_id: VALIDATION_CYCLE_ID,
    closure_watermark_hash: 'sha256:closure-input-001',
    primary_comparison_fact_ref: {
      comparison_fact_id: 'comparison-fact-001',
      comparison_fact_hash: 'sha256:comparison-fact-001',
    },
    ordered_evidence_refs: [{
      ordinal: 1,
      run_evidence_unit_id: RUN_EVIDENCE_ID,
      content_hash: RUN_EVIDENCE_CONTENT_HASH,
    }],
    interpretation_summary: validResultRequest().result_summary.result_summary,
    reliability_assessment: validResultRequest().reliability,
    limitations: {
      limitation_refs: validResultRequest().reliability.limitation_refs,
      reliability_notes: validResultRequest().reliability.reliability_notes,
    },
    claim_ceiling: claimCeiling,
  };
}

function validClaimRequest(): CreateClaimCandidateRequest {
  return {
    claim_candidate_id: 'claim_candidate_001',
    claim_type: 'empirical_finding' as const,
    claim_statement: 'The method improves the admitted benchmark metric.',
    claim_strength: 'moderate' as const,
    result_interpretation_packet_ids: ['result_interpretation_packet_001'],
    support_refs: [ref('run_evidence_unit', RUN_EVIDENCE_ID, RUN_EVIDENCE_CONTENT_HASH)],
    challenge_refs: [],
    scope: {
      population_scope: 'Admitted benchmark.',
      method_scope: 'Configured method.',
      dataset_scope: 'Dataset v1.',
      metric_scope: 'Primary metric.',
      negative_scope_notes: [],
      excluded_scope_notes: [],
    },
    boundary: {
      rationale: 'Bounded to the admitted benchmark.',
      forbidden_overclaims: ['broad generalization'],
      hidden_counter_evidence_refs: [],
      required_followup_refs: [],
    },
    trace_manifest_id: 'trace_manifest_claim_001',
    claim_trace_packet_id: 'claim_trace_packet_001',
  };
}

function validDossierRequest(): CreateImplementationDossierRequest {
  return {
    dossier_id: 'implementation_dossier_001',
    dossier_status: 'ready_for_writing' as const,
    result_interpretation_packet_ids: ['result_interpretation_packet_001'],
    claim_candidate_ids: ['claim_candidate_001'],
    claim_trace_packet_ids: ['claim_trace_packet_001'],
    closed_validation_cycle_snapshot_refs: [{
      validation_cycle_id: VALIDATION_CYCLE_ID,
      closure_id: CLOSURE_ID,
      closure_snapshot_hash: CLOSURE_SNAPSHOT_HASH,
    }],
    experiment_section: {
      failed_run_refs: [] as TopicSelectionFunctionalRef[],
      inconclusive_run_refs: [] as TopicSelectionFunctionalRef[],
      negative_result_refs: [] as TopicSelectionFunctionalRef[],
      excluded_stale_or_invalidated_evidence_refs: [] as TopicSelectionFunctionalRef[],
      experiment_limitations: [] as string[],
    },
    claim_section: {
      admitted_claim_refs: [ref('claim_candidate', 'claim_candidate_001')],
      rejected_claim_refs: [] as TopicSelectionFunctionalRef[],
      forbidden_overclaims: ['broad generalization'],
      claim_ceiling: 'moderate' as const,
    },
    readiness: {
      readiness_gate_result_id: 'dossier_readiness_gate_001',
      blocker_refs: [] as TopicSelectionFunctionalRef[],
      warning_refs: [] as TopicSelectionFunctionalRef[],
      readiness_notes: [] as string[],
    },
    trace_manifest_id: 'trace_manifest_dossier_001',
    projection_policy_version_id: 'writing_projection_policy_v1',
  };
}

async function setup(
  closure: PaperImplementationStoredValidationCycleClosureV2 | null = storedClosure(),
  claimResolution: PaperImplementationClaimSupportRunEvidenceUnitV2Resolution = {
    status: 'v2_closed',
    run_evidence_unit: makeV2RunEvidenceUnit(),
    closure_id: CLOSURE_ID,
  },
  packetClaimCeiling: 'tentative' | 'moderate' | 'strong' = 'moderate',
  readN7ReceiptSource: () => Promise<N7ReceiptSource> = async () => N7_SOURCE,
  readN7DeferredCatalogue?: () => Promise<N7DeferredCatalogue>,
  packetGateStatus: 'passed' | 'passed_with_risk' = 'passed',
) {
  const traceRepository = new InMemoryPaperImplementationTraceRepository();
  const resultClaimRepository = new InMemoryPaperImplementationResultClaimDossierRepository();
  const feedbackRecorder = new StaticFeedbackRecorder();
  await traceRepository.createTraceManifest(
    traceManifest('trace_manifest_result_001', 'result_interpretation_packet', 'result_interpretation_packet_001'),
    [],
  );
  await traceRepository.createTraceManifest(
    traceManifest('trace_manifest_claim_001', 'claim_candidate', 'claim_candidate_001'),
    [],
  );
  await traceRepository.createTraceManifest(
    traceManifest('trace_manifest_dossier_001', 'implementation_dossier', 'implementation_dossier_001'),
    [],
  );
  await traceRepository.createTraceGateResult({
    gate_result_id: 'dossier_readiness_gate_001',
    implementation_project_id: PROJECT_ID,
    trace_manifest_id: 'trace_manifest_dossier_001',
    gate_status: 'passed',
    trace_status: 'complete',
    blocker_codes: [],
    repair_queue_item_refs: [],
    created_at: NOW,
  });
  const claimTracePacket: ClaimTracePacket = {
    claim_trace_packet_id: 'claim_trace_packet_001',
    implementation_project_id: PROJECT_ID,
    claim_ref: ref('claim_candidate', 'claim_candidate_001'),
    claim_statement: 'The method improves the admitted benchmark metric.',
    trace_manifest_id: 'trace_manifest_claim_001',
    trace_manifest_ref: ref('trace_manifest', 'trace_manifest_claim_001'),
    lineage: emptyLineage(),
    challenge: {
      challenging_result_refs: [],
      counter_evidence_refs: [],
      unresolved_objections: [],
    },
    scope: {
      task_scope: 'Admitted benchmark.',
      method_scope: 'Configured method.',
      dataset_scope: 'Dataset v1.',
      evaluation_scope: 'Primary metric.',
      baseline_scope: null,
    },
    boundary: {
      forbidden_overclaims: ['broad generalization'],
      claim_strength: 'moderate',
      human_confirmation_required: false,
    },
    created_by: 'system',
    created_at: NOW,
  };
  await traceRepository.createClaimTracePacket(claimTracePacket);
  const confirmationRepository = new InMemoryPaperImplementationHumanConfirmationRepository();
  await resultClaimRepository.createResultInterpretationPacket(
    historicalResultPacket(packetClaimCeiling, packetGateStatus),
  );
  const idCounts = new Map<string, number>();
  const serviceOptions: ConstructorParameters<typeof PaperImplementationResultClaimDossierService>[0] = {
    projectRepository: new StaticProjectRepository(),
    resultClaimRepository,
    traceRepository,
    confirmationRepository,
    validationRepository: makeValidationRepository(),
    evidenceV2Reader: makeEvidenceV2Reader(claimResolution),
    feedbackRecorder,
    closedCycleSnapshotReader: {
      findStoredClosureByCycle: async (validationCycleId) => (
        closure?.closure.validation_cycle_id === validationCycleId
          ? structuredClone(closure)
          : null
      ),
    },
    closedPacketViewReader: {
      findClosedInterpretationPacketView: async (implementationProjectId, packetId) => {
        const packet = await resultClaimRepository.findResultInterpretationPacketById(
          implementationProjectId,
          packetId,
        );
        if (!packet) return null;
        const viewClosure = closure ?? storedClosure();
        return {
          packet: packet as ClosedResultInterpretationPacketV2,
          closure: structuredClone(viewClosure.closure),
          accepted_proposal: acceptedProposal(packetClaimCeiling),
        };
      },
    },
    now: () => NOW,
    readN7ReceiptSource,
    readN7DeferredCatalogue,
    idFactory: (prefix) => {
      const next = (idCounts.get(prefix) ?? 0) + 1;
      idCounts.set(prefix, next);
      return `${prefix}_${String(next).padStart(3, '0')}`;
    },
    questionContractPolicy: 'topic-selection-question-contract@v1',
  };
  const service = new PaperImplementationResultClaimDossierService(serviceOptions);
  return {
    service,
    serviceOptions,
    serviceForPolicy: (questionContractPolicy: 'topic-selection-question-contract@v1' | 'topic-selection-question-contract@v2') =>
      new PaperImplementationResultClaimDossierService({ ...serviceOptions, questionContractPolicy }),
    feedbackRecorder,
    confirmationRepository,
    traceRepository,
    resultClaimRepository,
  };
}

test('closure-bound packet, claim, closed-Cycle dossier, and writing packet preserve the downstream ready path', async () => {
  const { service } = await setup();
  const claim = await service.createClaimCandidate(PROJECT_ID, validClaimRequest());
  assert.equal(claim.claim_trace_packet_id, 'claim_trace_packet_001');
  assert.equal(claim.claim_status, 'supported');
  assert.equal(
    claim.result_interpretation_packet_refs[0]?.version_id,
    'sha256:test-packet-content-001',
  );

  const dossier = await service.createImplementationDossier(PROJECT_ID, {
    dossier_id: 'implementation_dossier_001',
    dossier_status: 'ready_for_writing',
    result_interpretation_packet_ids: ['result_interpretation_packet_001'],
    claim_candidate_ids: ['claim_candidate_001'],
    claim_trace_packet_ids: ['claim_trace_packet_001'],
    closed_validation_cycle_snapshot_refs: [{
      validation_cycle_id: VALIDATION_CYCLE_ID,
      closure_id: CLOSURE_ID,
      closure_snapshot_hash: CLOSURE_SNAPSHOT_HASH,
    }],
    experiment_section: {
      failed_run_refs: [ref('run_evidence_unit', RUN_EVIDENCE_ID)],
      inconclusive_run_refs: [],
      negative_result_refs: [],
      excluded_stale_or_invalidated_evidence_refs: [],
      experiment_limitations: ['One failed run is retained as boundary evidence.'],
    },
    claim_section: {
      admitted_claim_refs: [ref('claim_candidate', 'claim_candidate_001')],
      rejected_claim_refs: [],
      forbidden_overclaims: ['broad generalization'],
      claim_ceiling: 'moderate',
    },
    readiness: {
      readiness_gate_result_id: 'dossier_readiness_gate_001',
      blocker_refs: [],
      warning_refs: [],
      readiness_notes: [],
    },
    trace_manifest_id: 'trace_manifest_dossier_001',
    projection_policy_version_id: 'writing_projection_policy_v1',
  });
  assert.equal(dossier.dossier_status, 'ready_for_writing');
  assert.equal(dossier.failed_run_count, 1);
  assert.equal(
    dossier.source.result_interpretation_packet_refs[0]?.version_id,
    'sha256:test-packet-content-001',
  );
  assert.deepEqual(dossier.source.closed_validation_cycle_snapshot_refs, [{
    validation_cycle_id: VALIDATION_CYCLE_ID,
    closure_id: CLOSURE_ID,
    closure_snapshot_hash: CLOSURE_SNAPSHOT_HASH,
  }]);

  const packet = await service.createWritingEntryPacket(PROJECT_ID, dossier.dossier_id, {
    projection_policy_version_id: 'writing_projection_policy_v1',
  });
  assert.equal(packet.dossier_hash, dossier.dossier_hash);
  assert.equal(packet.packet_status, 'current');
  assert.equal(packet.packet_payload.n7_confirmation_qualification, 'not_established');
});

test('ready dossier preserves Packet lineage, claim ceilings, and forbidden overclaims', async () => {
  const { service, resultClaimRepository } = await setup();
  const claim = await service.createClaimCandidate(PROJECT_ID, validClaimRequest());

  const unboundClaim = {
    ...claim,
    claim_candidate_id: 'claim_candidate_unbound',
    result_interpretation_packet_refs: [ref(
      'result_interpretation_packet',
      'result_interpretation_packet_other',
    )],
  };
  await resultClaimRepository.createClaimCandidate(unboundClaim);
  const unboundDossier = validDossierRequest();
  unboundDossier.claim_candidate_ids = [unboundClaim.claim_candidate_id];
  unboundDossier.claim_section.admitted_claim_refs = [
    ref('claim_candidate', unboundClaim.claim_candidate_id),
  ];
  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, unboundDossier),
    (error) => error instanceof AppError
      && error.message.includes('lineage must be fully covered'),
  );

  const excessiveCeiling = validDossierRequest();
  excessiveCeiling.claim_section.claim_ceiling = 'strong';
  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, excessiveCeiling),
    (error) => error instanceof AppError
      && error.message.includes('exceeds an included closed Packet ceiling'),
  );

  const insufficientCeiling = validDossierRequest();
  insufficientCeiling.claim_section.claim_ceiling = 'tentative';
  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, insufficientCeiling),
    (error) => error instanceof AppError
      && error.message.includes('lower than an admitted ClaimCandidate strength'),
  );

  const missingBoundary = validDossierRequest();
  missingBoundary.claim_section.forbidden_overclaims = ['different boundary'];
  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, missingBoundary),
    (error) => error instanceof AppError
      && error.message.includes('preserve every Packet and ClaimCandidate forbidden overclaim'),
  );
});

test('ready dossier must preserve a negative Closure primary comparison fact and bind dossier_export Human confirmation', async () => {
  const negativeClosure = storedClosure();
  negativeClosure.closure.scientific_disposition = 'negative';
  negativeClosure.closure.selected_exit_key = 'revise-or-abandon';
  negativeClosure.closure.scientific_authority!.registered_relation =
    'contradicts_registered_expectation';
  const { service, confirmationRepository } = await setup(negativeClosure);
  await service.createClaimCandidate(PROJECT_ID, validClaimRequest());
  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, validDossierRequest()),
    (error) => error instanceof AppError
      && error.message.includes('preserve the negative primary comparison fact'),
  );
  const request = validDossierRequest();
  request.experiment_section.negative_result_refs = [ref(
    'scientific_comparison_fact',
    'comparison-fact-001',
    'sha256:comparison-fact-001',
  )];
  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, request),
    (error) => error instanceof AppError
      && error.details?.reason_code === 'RISKY_RESULT_HUMAN_CONFIRMATION_REQUIRED',
  );
  await confirmationRepository.createHumanConfirmationRecord({
    confirmation_record_id: 'pi_confirm_negative_dossier_001',
    implementation_project_id: PROJECT_ID,
    confirmation_scope: 'dossier_export',
    target_refs: [ref('implementation_dossier', request.dossier_id)],
    reviewed_sources: [
      {
        source_ref: ref('result_interpretation_packet', 'result_interpretation_packet_001'),
        source_hash: 'sha256:test-packet-content-001',
      },
      {
        source_ref: ref('validation_cycle_closure', CLOSURE_ID),
        source_hash: CLOSURE_SNAPSHOT_HASH,
      },
    ],
    gate_result_refs: [],
    rationale: 'Reviewed negative primary comparison and bounded claim wording.',
    confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'reviewer_001',
    status: 'active',
    created_at: NOW,
  });
  request.readiness.human_confirmation_ref = ref(
    'human_confirmation_record',
    'pi_confirm_negative_dossier_001',
  );
  const dossier = await service.createImplementationDossier(PROJECT_ID, request);
  assert.equal(dossier.dossier_status, 'ready_for_writing');
  assert.equal(
    dossier.readiness.human_confirmation_ref?.ref_id,
    'pi_confirm_negative_dossier_001',
  );
  const consumed = await confirmationRepository.findHumanConfirmationRecordById(
    PROJECT_ID,
    'pi_confirm_negative_dossier_001',
  );
  assert.ok(consumed?.consumed_at);
  assert.equal(consumed?.consumed_by_ref?.ref_id, dossier.dossier_id);
});

test('ready dossier rejects a closed snapshot owned by another project', async () => {
  const { service } = await setup(storedClosure('foreign_project'));
  await service.createClaimCandidate(PROJECT_ID, validClaimRequest());
  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, validDossierRequest()),
    (error) => error instanceof AppError
      && error.errorCode === 'GATE_CONSTRAINT_FAILED'
      && error.message.includes('different project'),
  );
});

test('T-124 G5 FIX-A item 9: strong claim confirmation reviewed_claim_statement_hash binds to the claim statement', async () => {
  const { service, confirmationRepository } = await setup(undefined, undefined, 'strong');

  const baseConfirmation = {
    implementation_project_id: PROJECT_ID,
    confirmation_scope: 'strong_claim_acceptance' as const,
    target_refs: [ref('claim_candidate', 'claim_candidate_001')],
    reviewed_sources: [],
    transition_attempt_ref: null,
    gate_result_refs: [],
    rationale: 'Reviewed the exact claim wording.',
    confirmed_by_actor_type: 'human' as const,
    confirmed_by_actor_id: 'reviewer_001',
    policy_version_id: null,
    status: 'active' as const,
    status_reason: null,
    created_at: NOW,
    updated_at: null,
  };

  // (a) A confirmation whose hash does not match the claim statement is rejected.
  await confirmationRepository.createHumanConfirmationRecord({
    ...baseConfirmation,
    confirmation_record_id: 'pi_human_confirmation_hash_mismatch',
    reviewed_claim_statement_hash: sha256Text('A different claim statement than the one being written.'),
  });
  const mismatched = validClaimRequest();
  mismatched.claim_strength = 'strong';
  mismatched.boundary = {
    ...mismatched.boundary,
    human_confirmation_ref: ref('human_confirmation_record', 'pi_human_confirmation_hash_mismatch'),
  };
  await assert.rejects(
    service.createClaimCandidate(PROJECT_ID, mismatched),
    (error) => error instanceof AppError
      && error.errorCode === 'GATE_CONSTRAINT_FAILED'
      && error.message.includes('reviewed_claim_statement_hash does not match'),
  );

  // (b) A confirmation whose hash matches the exact claim statement passes.
  await confirmationRepository.createHumanConfirmationRecord({
    ...baseConfirmation,
    confirmation_record_id: 'pi_human_confirmation_hash_match',
    reviewed_claim_statement_hash: sha256Text('The method improves the admitted benchmark metric.'),
  });
  const matched = validClaimRequest();
  matched.claim_strength = 'strong';
  matched.boundary = {
    ...matched.boundary,
    human_confirmation_ref: ref('human_confirmation_record', 'pi_human_confirmation_hash_match'),
  };
  const created = await service.createClaimCandidate(PROJECT_ID, matched);
  assert.equal(created.claim_strength, 'strong');
});

test('writing packet cannot be projected from a non-ready dossier', async () => {
  const { service } = await setup();
  const dossier = await service.createImplementationDossier(PROJECT_ID, {
    dossier_id: 'implementation_dossier_001',
    dossier_status: 'draft',
    result_interpretation_packet_ids: ['result_interpretation_packet_001'],
    claim_candidate_ids: [],
    claim_trace_packet_ids: [],
    closed_validation_cycle_snapshot_refs: [{
      validation_cycle_id: VALIDATION_CYCLE_ID,
      closure_id: CLOSURE_ID,
      closure_snapshot_hash: CLOSURE_SNAPSHOT_HASH,
    }],
    experiment_section: {
      failed_run_refs: [],
      inconclusive_run_refs: [],
      negative_result_refs: [],
      excluded_stale_or_invalidated_evidence_refs: [],
      experiment_limitations: [],
    },
    claim_section: {
      admitted_claim_refs: [],
      rejected_claim_refs: [],
      forbidden_overclaims: [],
      claim_ceiling: 'tentative',
    },
    readiness: {
      blocker_refs: [],
      warning_refs: [],
      readiness_notes: [],
    },
    trace_manifest_id: 'trace_manifest_dossier_001',
  });
  await assert.rejects(
    service.createWritingEntryPacket(PROJECT_ID, dossier.dossier_id, {}),
    (error) => error instanceof AppError && error.message.includes('ready_for_writing'),
  );
});

test('strong claim confirmation is target-bound and consumed exactly once', async () => {
  const { service, confirmationRepository } = await setup(undefined, undefined, 'strong');

  // A record whose target_refs do not cover this claim candidate is rejected.
  await confirmationRepository.createHumanConfirmationRecord({
    confirmation_record_id: 'pi_human_confirmation_other_target',
    implementation_project_id: PROJECT_ID,
    confirmation_scope: 'strong_claim_acceptance',
    target_refs: [ref('claim_candidate', 'claim_candidate_unrelated')],
    reviewed_sources: [],
    transition_attempt_ref: null,
    gate_result_refs: [],
    rationale: 'Reviewed a different claim.',
    confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'reviewer_001',
    policy_version_id: null,
    status: 'active',
    status_reason: null,
    created_at: NOW,
    updated_at: null,
  });
  const strongClaim = validClaimRequest();
  strongClaim.claim_strength = 'strong';
  strongClaim.boundary = {
    ...strongClaim.boundary,
    human_confirmation_ref: ref('human_confirmation_record', 'pi_human_confirmation_other_target'),
  };
  await assert.rejects(
    service.createClaimCandidate(PROJECT_ID, strongClaim),
    (error) => error instanceof AppError
      && error.errorCode === 'GATE_CONSTRAINT_FAILED'
      && error.message.includes('target_refs must cover the authorized object'),
  );

  // A record covering the claim is consumed by the successful create.
  await confirmationRepository.createHumanConfirmationRecord({
    confirmation_record_id: 'pi_human_confirmation_consumable',
    implementation_project_id: PROJECT_ID,
    confirmation_scope: 'strong_claim_acceptance',
    target_refs: [ref('claim_candidate', 'claim_candidate_001')],
    reviewed_sources: [],
    transition_attempt_ref: null,
    gate_result_refs: [],
    rationale: 'Reviewed the strong claim.',
    confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'reviewer_001',
    policy_version_id: null,
    status: 'active',
    status_reason: null,
    created_at: NOW,
    updated_at: null,
  });
  strongClaim.boundary = {
    ...strongClaim.boundary,
    human_confirmation_ref: ref('human_confirmation_record', 'pi_human_confirmation_consumable'),
  };
  const created = await service.createClaimCandidate(PROJECT_ID, strongClaim);
  assert.equal(created.claim_strength, 'strong');
  const consumedRecord = await confirmationRepository.findHumanConfirmationRecordById(
    PROJECT_ID,
    'pi_human_confirmation_consumable',
  );
  assert.equal(consumedRecord?.consumed_at, NOW);
  assert.equal(consumedRecord?.consumed_by_ref?.ref_type, 'claim_candidate');
  assert.equal(consumedRecord?.consumed_by_ref?.ref_id, 'claim_candidate_001');

  // Reusing the consumed record for another decision is rejected.
  await assert.rejects(
    service.createClaimCandidate(PROJECT_ID, strongClaim),
    (error) => error instanceof AppError
      && error.errorCode === 'GATE_CONSTRAINT_FAILED'
      && error.message.includes('already been consumed'),
  );
});

test('a bounded Claim does not require native claim-expansion closure', async () => {
  const { service } = await setup(undefined, undefined, undefined, undefined, async () => {
    throw new Error('Unrelated expansion source must not be read.');
  });
  const claim = await service.createClaimCandidate(PROJECT_ID, validClaimRequest());
  assert.equal(claim.obligation_receipts, undefined);
  assert.equal(claim.human_confirmation_required, false);
});

for (const version of ['legacy', 'v2'] as const) {
test(`PI adoption refuses independent-confirmation use without a qualified bridge while preserving exploration (${version})`, async () => {
  const source = n7ActionReviewSourceFixture({ ...N7_SOURCE, promotion_snapshot_hash: 'promotion', answerability_plan_id: 'plan',
    deferred: { open_dependencies: [], known_gaps: [], dependency_risks: [], early_check_obligations: [] } }, {});
  const { service, resultClaimRepository } = await setup(undefined, undefined, undefined,
    version === 'v2' ? async () => source : undefined, version === 'v2' ? async () => createN7DeferredCatalogue(source) : undefined);
  const request = validClaimRequest();
  request.boundary.evidence_use = 'independent_confirmation';
  await assert.rejects(service.createClaimCandidate(PROJECT_ID, request), (error) =>
    error instanceof AppError && error.details?.reason_code === 'N7_CONFIRMATION_ADOPTION_UNVERIFIED'
      && error.details.next_action === 'use_exploratory_scope_or_managed_confirmation_adoption');
  assert.equal(await resultClaimRepository.findClaimCandidateById(PROJECT_ID, request.claim_candidate_id), null);
  request.boundary.evidence_use = 'exploratory';
  request.claim_statement = 'This result is not independent confirmatory evidence. 尚未形成独立确认结果。';
  const exploratory = await service.createClaimCandidate(PROJECT_ID, request);
  assert.equal(exploratory.claim_status, 'supported');
});
}

test('dossier preserves rejected confirmation claims without adopting their unsupported purpose', async () => {
  const { service, resultClaimRepository, traceRepository } = await setup();
  const claim = await service.createClaimCandidate(PROJECT_ID, validClaimRequest());
  const rejected = { ...claim, claim_candidate_id: 'historical-confirmation',
    boundary: { ...claim.boundary, evidence_use: 'independent_confirmation' as const },
    claim_trace_packet_id: 'historical-trace', claim_trace_packet_ref: ref('claim_trace_packet', 'historical-trace') };
  await resultClaimRepository.createClaimCandidate(rejected);
  const [trace] = await traceRepository.listClaimTracePackets(PROJECT_ID);
  assert.ok(trace);
  await traceRepository.createClaimTracePacket({ ...trace, claim_trace_packet_id: 'historical-trace',
    claim_ref: ref('claim_candidate', rejected.claim_candidate_id) });
  const request = validDossierRequest();
  request.claim_candidate_ids.push(rejected.claim_candidate_id);
  request.claim_trace_packet_ids.push('historical-trace');
  request.claim_section.rejected_claim_refs.push(ref('claim_candidate', rejected.claim_candidate_id));
  request.experiment_section.failed_run_refs = [ref('run_evidence_unit', RUN_EVIDENCE_ID)];
  const adopting = structuredClone(request);
  adopting.claim_section.rejected_claim_refs = [];
  adopting.claim_section.admitted_claim_refs.push(ref('claim_candidate', rejected.claim_candidate_id));
  await assert.rejects(service.createImplementationDossier(PROJECT_ID, adopting), (error) =>
    error instanceof AppError && error.details?.reason_code === 'N7_CONFIRMATION_ADOPTION_UNVERIFIED');
  const dossier = await service.createImplementationDossier(PROJECT_ID, request);
  assert.deepEqual(dossier.claim_section.rejected_claim_refs, request.claim_section.rejected_claim_refs);
  const packet = await service.createWritingEntryPacket(PROJECT_ID, dossier.dossier_id, {});
  assert.equal(packet.packet_payload.n7_confirmation_qualification, 'not_established');
  assert.deepEqual(packet.packet_payload.admitted_claim_refs, request.claim_section.admitted_claim_refs);
});

for (const version of ['legacy', 'v2'] as const) {
test(`D7 native obligations require explicit mapping, verified evidence and exact Human review before write (${version})`, async () => {
  const legacySource = { ...N7_SOURCE, promotion_snapshot_hash: 'promotion', answerability_plan_id: 'plan',
    deferred: { open_dependencies: ['Check evidence in the extended domain before expanding the claim'],
      known_gaps: ['Whether the effect transfers further remains an open scientific question'], dependency_risks: [], early_check_obligations: [] } };
  const source = version === 'v2' ? n7ActionReviewSourceFixture(legacySource, {
    open_dependencies: { category: 'D7', action: 'claim_expansion' } }) : legacySource;
  const catalogue = createN7DeferredCatalogue(source);
  let currentCatalogue = catalogue;
  let reads = 0;
  let race = false;
  const laterCatalogue = createN7DeferredCatalogue({ ...N7_SOURCE, promotion_snapshot_hash: 'later', answerability_plan_id: 'plan',
    deferred: { open_dependencies: [], known_gaps: [], dependency_risks: [], early_check_obligations: [] } });
  const { service: historicalService, serviceForPolicy, confirmationRepository, resultClaimRepository } = await setup(undefined, undefined, undefined, undefined,
    async () => { reads++; return structuredClone(race && reads > 1 ? laterCatalogue : currentCatalogue); });
  const service = version === 'v2' ? serviceForPolicy('topic-selection-question-contract@v2') : historicalService;
  const request = validClaimRequest();
  request.boundary.scope_change = 'expanded';
  request.boundary.scope_extension_evidence_refs = [...request.support_refs];
  request.boundary.human_confirmation_ref = ref('human_confirmation_record', 'old-review');
  const packet = historicalResultPacket('moderate');
  await confirmationRepository.createHumanConfirmationRecord({ confirmation_record_id: 'old-review', implementation_project_id: PROJECT_ID,
    confirmation_scope: 'strong_claim_acceptance', target_refs: [ref('claim_candidate', request.claim_candidate_id)],
    reviewed_sources: [{ source_ref: ref('n7_claim_expansion', request.claim_candidate_id), source_hash: hashClaimExpansionReview(request, [packet]) }],
    gate_result_refs: [], rationale: 'Old review did not classify native obligations.', confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'reviewer', status: 'active', created_at: NOW });
  const rejected = (reason: string) => (error: unknown) => error instanceof AppError && error.details?.reason_code === reason;
  await assert.rejects(service.createClaimCandidate(PROJECT_ID, request), rejected('N7_DEFERRED_MAPPING_REQUIRED'));
  assert.equal(await resultClaimRepository.findClaimCandidateById(PROJECT_ID, request.claim_candidate_id), null);
  request.boundary.n7_deferred_mapping = { schema_version: 'n7_deferred_mapping@v1', catalogue_hash: catalogue.catalogue_hash,
    entries: [{ item_id: catalogue.items[0]!.item_id, disposition: 'deferred_spec', rationale: 'The reviewed extension evidence is due at this claim.',
      bindings: [{ category: 'D7', action: 'claim_expansion', target_ref: ref('claim_candidate', request.claim_candidate_id),
        required_evidence_refs: [...request.support_refs] }] }, { item_id: catalogue.items[1]!.item_id,
      disposition: 'research_unknown', rationale: 'This outcome is not required to validate the currently bounded extension.' }] };
  request.boundary.human_confirmation_ref = ref('human_confirmation_record', 'native-review');
  request.boundary.forbidden_overclaims.push('No extrapolation beyond the reviewed extension.');
  request.boundary.hidden_counter_evidence_refs.push(ref('citation', 'reviewed-counterexample'));
  request.boundary.required_followup_refs.push(ref('research_task', 'reviewed-followup'));
  const retiredMappedHash = sha256Text(stableStringify({
    n7_deferred_mapping: request.boundary.n7_deferred_mapping, claim_id: request.claim_candidate_id,
    statement: request.claim_statement.trim(), strength: request.claim_strength, scope: request.scope,
    extension_evidence: request.boundary.scope_extension_evidence_refs ?? [], support: request.support_refs,
    challenges: request.challenge_refs ?? [], packet_hashes: [packet.packet_content_hash],
    trace_manifest_id: request.trace_manifest_id, claim_trace_packet_id: request.claim_trace_packet_id ?? null,
  }));
  await confirmationRepository.createHumanConfirmationRecord({ confirmation_record_id: 'retired-mapped-review', implementation_project_id: PROJECT_ID,
    confirmation_scope: 'strong_claim_acceptance', target_refs: [ref('claim_candidate', request.claim_candidate_id)],
    reviewed_sources: [{ source_ref: ref('n7_claim_expansion', request.claim_candidate_id), source_hash: retiredMappedHash }],
    gate_result_refs: [], rationale: 'Historical partial mapped identity does not authorize a new full semantic review.',
    confirmed_by_actor_type: 'human', confirmed_by_actor_id: 'reviewer', status: 'active', created_at: NOW });
  await assert.rejects(service.createClaimCandidate(PROJECT_ID, { ...request,
    boundary: { ...request.boundary, human_confirmation_ref: ref('human_confirmation_record', 'retired-mapped-review') } }),
  rejected('N7_D7_EXPANSION_UNVERIFIED'));
  assert.equal((await confirmationRepository.findHumanConfirmationRecordById(PROJECT_ID, 'retired-mapped-review'))?.consumed_at ?? null, null);
  await confirmationRepository.createHumanConfirmationRecord({ confirmation_record_id: 'native-review', implementation_project_id: PROJECT_ID,
    confirmation_scope: 'strong_claim_acceptance', target_refs: [ref('claim_candidate', request.claim_candidate_id)],
    reviewed_sources: [{ source_ref: ref('n7_claim_expansion', request.claim_candidate_id), source_hash: hashClaimExpansionReview(request, [packet]) }],
    gate_result_refs: [], rationale: 'Reviewed native mapping and extension evidence together.', confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'reviewer', status: 'active', created_at: NOW });
  for (const field of ['forbidden_overclaims', 'hidden_counter_evidence_refs', 'required_followup_refs'] as const) {
    const changed = structuredClone(request);
    changed.boundary[field] = [];
    await assert.rejects(service.createClaimCandidate(PROJECT_ID, changed), rejected('N7_D7_EXPANSION_UNVERIFIED'),
      `The approved ${field} cannot be removed after Human review.`);
  }
  const foreignRefs: Array<[string, (value: CreateClaimCandidateRequest) => void]> = [
    ['extension', value => { value.boundary.scope_extension_evidence_refs![0] = { ...value.boundary.scope_extension_evidence_refs![0]!, title_card_id: 'foreign-title' }; }],
    ['support', value => { value.support_refs[0] = { ...value.support_refs[0]!, title_card_id: 'foreign-title' }; }],
    ['human-title', value => { value.boundary.human_confirmation_ref!.title_card_id = 'foreign-title'; }],
    ['human-kind', value => { value.boundary.human_confirmation_ref!.ref_type = 'artifact_ref'; }],
    ['record-target', () => {}],
    ['record-source', () => {}],
  ];
  for (const [name, mutate] of foreignRefs) {
    const changed = structuredClone(request);
    const id = `wrong-${name}`;
    changed.boundary.human_confirmation_ref = ref('human_confirmation_record', id);
    mutate(changed);
    await confirmationRepository.createHumanConfirmationRecord({ confirmation_record_id: id, implementation_project_id: PROJECT_ID,
      confirmation_scope: 'strong_claim_acceptance', target_refs: [{ ...ref('claim_candidate', request.claim_candidate_id),
        ...(name === 'record-target' ? { title_card_id: 'foreign-title' } : {}) }],
      reviewed_sources: [{ source_ref: { ...ref('n7_claim_expansion', request.claim_candidate_id),
        ...(name === 'record-source' ? { title_card_id: 'foreign-title' } : {}) }, source_hash: hashClaimExpansionReview(changed, [packet]) }],
      gate_result_refs: [], rationale: 'A digest cannot authorize a reference explicitly outside its project or authority kind.',
      confirmed_by_actor_type: 'human', confirmed_by_actor_id: 'reviewer', status: 'active', created_at: NOW });
    await assert.rejects(service.createClaimCandidate(PROJECT_ID, changed), rejected('N7_D7_EXPANSION_UNVERIFIED'), name);
    assert.equal((await confirmationRepository.findHumanConfirmationRecordById(PROJECT_ID, id))?.consumed_at ?? null, null);
    assert.equal(await resultClaimRepository.findClaimCandidateById(PROJECT_ID, request.claim_candidate_id), null);
  }
  const badScope = structuredClone(request);
  const binding = badScope.boundary.n7_deferred_mapping!.entries[0]!;
  if (binding.disposition !== 'deferred_spec') throw new Error('Expected binding.');
  binding.bindings[0]!.target_ref.ref_id = 'another-claim';
  await assert.rejects(service.createClaimCandidate(PROJECT_ID, badScope), rejected('N7_DEFERRED_MAPPING_SCOPE_DRIFT'));
  const staleEvidence = structuredClone(request);
  const entry = staleEvidence.boundary.n7_deferred_mapping!.entries[0]!;
  if (entry.disposition !== 'deferred_spec') throw new Error('Expected binding.');
  entry.bindings[0]!.required_evidence_refs = [ref('run_evidence_unit', RUN_EVIDENCE_ID, 'stale-version')];
  await assert.rejects(service.createClaimCandidate(PROJECT_ID, staleEvidence), rejected('N7_DEFERRED_EVIDENCE_UNVERIFIED'));
  const wrongEvidenceTitle = structuredClone(request);
  const wrongTitleEntry = wrongEvidenceTitle.boundary.n7_deferred_mapping!.entries[0]!;
  if (wrongTitleEntry.disposition !== 'deferred_spec') throw new Error('Expected binding.');
  wrongTitleEntry.bindings[0]!.required_evidence_refs = [{ ...request.support_refs[0]!, title_card_id: 'another-title' }];
  await assert.rejects(service.createClaimCandidate(PROJECT_ID, wrongEvidenceTitle), rejected('N7_DEFERRED_EVIDENCE_UNVERIFIED'));
  const changedRationale = structuredClone(request);
  changedRationale.boundary.n7_deferred_mapping!.entries[0]!.rationale = 'A different classification review.';
  await assert.rejects(service.createClaimCandidate(PROJECT_ID, changedRationale), rejected('N7_D7_EXPANSION_UNVERIFIED'));
  const staleCatalogue = structuredClone(request);
  staleCatalogue.boundary.n7_deferred_mapping!.catalogue_hash = 'old-catalogue';
  await assert.rejects(service.createClaimCandidate(PROJECT_ID, staleCatalogue), rejected('N7_DEFERRED_MAPPING_SOURCE_DRIFT'));
  race = true;
  reads = 0;
  await assert.rejects(service.createClaimCandidate(PROJECT_ID, request), rejected('N7_SOURCE_DRIFT'));
  assert.equal(await resultClaimRepository.findClaimCandidateById(PROJECT_ID, request.claim_candidate_id), null);
  assert.equal((await confirmationRepository.findHumanConfirmationRecordById(PROJECT_ID, 'native-review'))?.consumed_at ?? null, null);
  race = false;
  const claim = await service.createClaimCandidate(PROJECT_ID, request);
  assert.equal(claim.obligation_receipts?.[0]?.native_catalogue_hash, catalogue.catalogue_hash);
  assert.equal(claim.obligation_receipts?.[0]?.native_obligation_ids?.length, 1);
  assert.deepEqual(claim.boundary.n7_deferred_mapping, request.boundary.n7_deferred_mapping);
  const readCount = reads;
  currentCatalogue = laterCatalogue;
  assert.deepEqual((await service.getClaimCandidate(PROJECT_ID, request.claim_candidate_id)).obligation_receipts, claim.obligation_receipts);
  assert.equal(reads, readCount, 'History must not revalidate current native obligations.');
  if (version === 'legacy') {
    currentCatalogue = catalogue;
    const current = serviceForPolicy('topic-selection-question-contract@v2');
    assert.deepEqual((await current.getClaimCandidate(PROJECT_ID, request.claim_candidate_id)).obligation_receipts, claim.obligation_receipts);
    await assert.rejects(current.createClaimCandidate(PROJECT_ID, { ...request, claim_candidate_id: 'fresh-after-cutover' }),
      rejected('N7_CURRENT_REVIEW_REQUIRED'));
    assert.equal(await resultClaimRepository.findClaimCandidateById(PROJECT_ID, 'fresh-after-cutover'), null);
  }
});
}

test('current D7 with an authenticated empty catalogue still freezes all approved scientific restrictions', async () => {
  const source = n7ActionReviewSourceFixture({ ...N7_SOURCE, promotion_snapshot_hash: 'promotion', answerability_plan_id: 'plan',
    deferred: { open_dependencies: [], known_gaps: [], dependency_risks: [], early_check_obligations: [] } }, {});
  const catalogue = createN7DeferredCatalogue(source);
  assert.equal(catalogue.items.length, 0);
  const { serviceForPolicy, confirmationRepository } = await setup(undefined, undefined, undefined, undefined, async () => catalogue);
  const service = serviceForPolicy('topic-selection-question-contract@v2');
  const request = validClaimRequest();
  request.boundary.scope_change = 'expanded';
  request.boundary.scope_extension_evidence_refs = [...request.support_refs];
  request.boundary.forbidden_overclaims.push('Retain the reviewed boundary even without deferred items.');
  request.boundary.human_confirmation_ref = ref('human_confirmation_record', 'empty-catalogue-review');
  const packet = historicalResultPacket('moderate');
  await confirmationRepository.createHumanConfirmationRecord({ confirmation_record_id: 'empty-catalogue-review', implementation_project_id: PROJECT_ID,
    confirmation_scope: 'strong_claim_acceptance', target_refs: [ref('claim_candidate', request.claim_candidate_id)],
    reviewed_sources: [{ source_ref: ref('n7_claim_expansion', request.claim_candidate_id), source_hash: hashClaimExpansionReview(request, [packet]) }],
    gate_result_refs: [], rationale: 'The complete scientific request is reviewed even when no D item is due.',
    confirmed_by_actor_type: 'human', confirmed_by_actor_id: 'reviewer', status: 'active', created_at: NOW });
  await assert.rejects(service.createClaimCandidate(PROJECT_ID, { ...request, boundary: { ...request.boundary, forbidden_overclaims: [] } }),
    (error: unknown) => error instanceof AppError && error.details?.reason_code === 'N7_D7_EXPANSION_UNVERIFIED');
  assert.equal((await confirmationRepository.findHumanConfirmationRecordById(PROJECT_ID, 'empty-catalogue-review'))?.consumed_at ?? null, null);
  const claim = await service.createClaimCandidate(PROJECT_ID, request);
  assert.deepEqual(claim.boundary.forbidden_overclaims, request.boundary.forbidden_overclaims);
});

test('D7 expansion requires exact Human approval of the expanded scope and versioned extension evidence', async () => {
  let drift = false;
  let reads = 0;
  const { service, confirmationRepository, resultClaimRepository } = await setup(undefined, undefined, undefined, async () => ({
    ...N7_SOURCE, confirmed_snapshot_hash: drift && reads++ > 0 ? 'new-freeze' : N7_SOURCE.confirmed_snapshot_hash,
  }));
  const request = validClaimRequest();
  request.boundary.scope_change = 'expanded';
  await assert.rejects(service.createClaimCandidate(PROJECT_ID, request), (error) =>
    error instanceof AppError && JSON.stringify(error.details?.obligation_receipts ?? []).includes('N7_D7_EXPANSION_UNVERIFIED'));
  request.boundary.human_confirmation_ref = ref('human_confirmation_record', 'd7-review');
  request.boundary.scope_extension_evidence_refs = [...request.support_refs];
  const packet = historicalResultPacket('moderate');
  const hash = hashClaimExpansionReview(request, [packet]);
  await confirmationRepository.createHumanConfirmationRecord({
    confirmation_record_id: 'd7-review',
    implementation_project_id: PROJECT_ID,
    confirmation_scope: 'strong_claim_acceptance',
    target_refs: [ref('claim_candidate', request.claim_candidate_id)],
    reviewed_sources: [{ source_ref: ref('n7_claim_expansion', request.claim_candidate_id), source_hash: hash }],
    gate_result_refs: [],
    rationale: 'Reviewed the extension scope and exact closed results.',
    confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'reviewer',
    status: 'active',
    created_at: NOW,
  });
  await assert.rejects(service.createClaimCandidate(PROJECT_ID, {
    ...request, boundary: { ...request.boundary, scope_extension_evidence_refs: [] },
  }), /D7 expanded claim lacks/);
  await assert.rejects(service.createClaimCandidate(PROJECT_ID, {
    ...request, scope: { ...request.scope, dataset_scope: 'All datasets' },
  }), (error) => error instanceof AppError
    && JSON.stringify(error.details?.obligation_receipts ?? []).includes('N7_D7_EXPANSION_UNVERIFIED'));
  drift = true;
  await assert.rejects(service.createClaimCandidate(PROJECT_ID, request), (error) =>
    error instanceof AppError && error.details?.reason_code === 'N7_SOURCE_DRIFT');
  assert.equal((await confirmationRepository.findHumanConfirmationRecordById(PROJECT_ID, 'd7-review'))?.consumed_at ?? null, null);
  assert.equal(await resultClaimRepository.findClaimCandidateById(PROJECT_ID, request.claim_candidate_id), null);
  drift = false;
  const claim = await service.createClaimCandidate(PROJECT_ID, request);
  assert.equal(claim.human_confirmation_required, true);
  assert.deepEqual(claim.obligation_receipts?.map(({ category, status, target_ref }) =>
    [category, status, target_ref.version_id]), [['D7', 'accepted', hash]]);
  assert.deepEqual(claim.obligation_receipts?.map((receipt) => receipt.source), [N7_SOURCE]);
  const history = await service.getClaimCandidate(PROJECT_ID, request.claim_candidate_id);
  assert.deepEqual(history.obligation_receipts, claim.obligation_receipts);
  assert.equal(history.obligation_receipt_ref?.ref_type, 'n7_claim_obligation_receipt');
  assert.equal(history.obligation_receipt_ref?.ref_id, request.claim_candidate_id);
  assert.match(history.obligation_receipt_ref?.version_id ?? '', /^[a-f0-9]{64}$/u);
  assert.deepEqual(history.obligation_receipt_ref, claim.obligation_receipt_ref);
  const beforeRead = reads;
  drift = true;
  assert.deepEqual((await service.getClaimCandidate(PROJECT_ID, request.claim_candidate_id)).obligation_receipts,
    claim.obligation_receipts, 'Historical readback keeps the original source and acceptance time.');
  assert.equal(reads, beforeRead, 'Readback does not revalidate or reissue an approval.');
});

test('T-159 PI-GAP-01: passed_with_risk packet and inconclusive closure require bound dossier_export Human confirmation', async () => {
  // (a) positive closure + passed_with_risk packet
  const riskRun = await setup(undefined, undefined, undefined, undefined, undefined, 'passed_with_risk');
  await riskRun.service.createClaimCandidate(PROJECT_ID, validClaimRequest());

  // Missing confirmation fails closed
  await assert.rejects(
    riskRun.service.createImplementationDossier(PROJECT_ID, validDossierRequest()),
    (error) => error instanceof AppError
      && error.details?.reason_code === 'RISKY_RESULT_HUMAN_CONFIRMATION_REQUIRED',
  );

  // Non-human confirmation fails closed
  await riskRun.confirmationRepository.createHumanConfirmationRecord({
    confirmation_record_id: 'pi_confirm_non_human',
    implementation_project_id: PROJECT_ID,
    confirmation_scope: 'dossier_export',
    target_refs: [ref('implementation_dossier', 'implementation_dossier_001')],
    reviewed_sources: [
      {
        source_ref: ref('result_interpretation_packet', 'result_interpretation_packet_001'),
        source_hash: 'sha256:test-packet-content-001',
      },
      {
        source_ref: ref('validation_cycle_closure', CLOSURE_ID),
        source_hash: CLOSURE_SNAPSHOT_HASH,
      },
    ],
    gate_result_refs: [],
    rationale: 'Automated check',
    confirmed_by_actor_type: 'llm',
    confirmed_by_actor_id: 'agent_1',
    status: 'active',
    created_at: NOW,
  });
  const nonHumanReq = validDossierRequest();
  nonHumanReq.readiness.human_confirmation_ref = ref('human_confirmation_record', 'pi_confirm_non_human');
  await assert.rejects(
    riskRun.service.createImplementationDossier(PROJECT_ID, nonHumanReq),
    (error) => error instanceof AppError
      && error.details?.reason_code === 'RISKY_RESULT_HUMAN_CONFIRMATION_INVALID',
  );

  // Confirmation missing closure hash fails closed without consuming confirmation
  await riskRun.confirmationRepository.createHumanConfirmationRecord({
    confirmation_record_id: 'pi_confirm_missing_closure',
    implementation_project_id: PROJECT_ID,
    confirmation_scope: 'dossier_export',
    target_refs: [ref('implementation_dossier', 'implementation_dossier_001')],
    reviewed_sources: [
      {
        source_ref: ref('result_interpretation_packet', 'result_interpretation_packet_001'),
        source_hash: 'sha256:test-packet-content-001',
      },
    ],
    gate_result_refs: [],
    rationale: 'Missing closure hash',
    confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'reviewer_001',
    status: 'active',
    created_at: NOW,
  });
  const missingClosureReq = validDossierRequest();
  missingClosureReq.readiness.human_confirmation_ref = ref(
    'human_confirmation_record',
    'pi_confirm_missing_closure',
  );
  await assert.rejects(
    riskRun.service.createImplementationDossier(PROJECT_ID, missingClosureReq),
    (error) => error instanceof AppError
      && error.details?.reason_code === 'RISKY_RESULT_HUMAN_CONFIRMATION_INVALID',
  );
  assert.equal(
    (await riskRun.confirmationRepository.findHumanConfirmationRecordById(
      PROJECT_ID,
      'pi_confirm_missing_closure',
    ))?.consumed_at ?? null,
    null,
  );

  // Draft dossier does NOT require risky-result confirmation
  const draftReq = validDossierRequest();
  draftReq.dossier_id = 'implementation_dossier_draft_001';
  draftReq.dossier_status = 'draft';
  const draft = await riskRun.service.createImplementationDossier(PROJECT_ID, draftReq);
  assert.equal(draft.dossier_status, 'draft');

  // Bound human dossier_export confirmation succeeds and allows multiple fresh writing exports without double consumption
  await riskRun.confirmationRepository.createHumanConfirmationRecord({
    confirmation_record_id: 'pi_confirm_risk_ok',
    implementation_project_id: PROJECT_ID,
    confirmation_scope: 'dossier_export',
    target_refs: [ref('implementation_dossier', 'implementation_dossier_001')],
    reviewed_sources: [
      {
        source_ref: ref('result_interpretation_packet', 'result_interpretation_packet_001'),
        source_hash: 'sha256:test-packet-content-001',
      },
      {
        source_ref: ref('validation_cycle_closure', CLOSURE_ID),
        source_hash: CLOSURE_SNAPSHOT_HASH,
      },
    ],
    gate_result_refs: [],
    rationale: 'Reviewed passed_with_risk packet and positive closure snapshot.',
    confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'reviewer_001',
    status: 'active',
    created_at: NOW,
  });
  const readyReq = validDossierRequest();
  readyReq.readiness.human_confirmation_ref = ref('human_confirmation_record', 'pi_confirm_risk_ok');
  const dossier = await riskRun.service.createImplementationDossier(PROJECT_ID, readyReq);
  const originalHash = dossier.dossier_hash;
  const exportOne = await riskRun.service.createWritingEntryPacket(PROJECT_ID, dossier.dossier_id, {
    projection_policy_version_id: 'writing_projection_policy_v1',
    packet_payload: { target: 'main' },
  });
  const exportTwo = await riskRun.service.createWritingEntryPacket(PROJECT_ID, dossier.dossier_id, {
    projection_policy_version_id: 'writing_projection_policy_v1',
    packet_payload: { target: 'appendix' },
  });
  assert.notEqual(exportOne.writing_entry_packet_id, exportTwo.writing_entry_packet_id);
  assert.equal(
    (await riskRun.service.getImplementationDossier(PROJECT_ID, dossier.dossier_id)).dossier_hash,
    originalHash,
  );
  const consumedConfirm = await riskRun.confirmationRepository.findHumanConfirmationRecordById(
    PROJECT_ID,
    'pi_confirm_risk_ok',
  );
  assert.equal(consumedConfirm?.consumed_by_ref?.ref_id, dossier.dossier_id);

  // A dossier whose bound confirmation is invalidated fails closed on fresh writing export
  await riskRun.confirmationRepository.createHumanConfirmationRecord({
    confirmation_record_id: 'pi_confirm_risk_invalidated',
    implementation_project_id: PROJECT_ID,
    confirmation_scope: 'dossier_export',
    target_refs: [ref('implementation_dossier', 'implementation_dossier_invalidated_001')],
    reviewed_sources: [
      {
        source_ref: ref('result_interpretation_packet', 'result_interpretation_packet_001'),
        source_hash: 'sha256:test-packet-content-001',
      },
      {
        source_ref: ref('validation_cycle_closure', CLOSURE_ID),
        source_hash: CLOSURE_SNAPSHOT_HASH,
      },
    ],
    gate_result_refs: [],
    rationale: 'Withdrawn after audit',
    confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'reviewer_001',
    status: 'invalidated',
    status_reason: 'Withdrawn after audit',
    consumed_at: NOW,
    consumed_by_ref: ref('implementation_dossier', 'implementation_dossier_invalidated_001'),
    created_at: NOW,
  });
  await riskRun.resultClaimRepository.createImplementationDossier({
    ...dossier,
    dossier_id: 'implementation_dossier_invalidated_001',
    readiness: {
      ...dossier.readiness,
      human_confirmation_ref: ref('human_confirmation_record', 'pi_confirm_risk_invalidated'),
    },
  });
  await assert.rejects(
    riskRun.service.createWritingEntryPacket(PROJECT_ID, 'implementation_dossier_invalidated_001', {
      projection_policy_version_id: 'writing_projection_policy_v1',
      packet_payload: { target: 'camera-ready' },
    }),
    (error) => error instanceof AppError
      && error.details?.reason_code === 'RISKY_RESULT_HUMAN_CONFIRMATION_INVALID',
  );

  // (b) inconclusive closure also requires bound dossier_export confirmation
  const inconclusiveClosure = storedClosure();
  inconclusiveClosure.closure.scientific_disposition = 'inconclusive';
  inconclusiveClosure.closure.selected_exit_key = 'gather-more-evidence';
  const incRun = await setup(inconclusiveClosure);
  await incRun.service.createClaimCandidate(PROJECT_ID, validClaimRequest());
  await assert.rejects(
    incRun.service.createImplementationDossier(PROJECT_ID, validDossierRequest()),
    (error) => error instanceof AppError
      && error.details?.reason_code === 'RISKY_RESULT_HUMAN_CONFIRMATION_REQUIRED',
  );
});

test('T-159 PI-GAP-01: historical unreviewed risky dossier preserves GET and exact scientific replay while blocking fresh export on a distinct command identity', async () => {
  const { service, resultClaimRepository, confirmationRepository } = await setup(
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    'passed_with_risk',
  );
  await service.createClaimCandidate(PROJECT_ID, validClaimRequest());

  // Seed a historical pre-Phase-1 ready_for_writing dossier (no readiness.human_confirmation_ref)
  const h = (digit: string) => `sha256:${digit.repeat(64)}`;
  const historicalDossierHash = h('1');
  const historicalDossier = await resultClaimRepository.createImplementationDossier({
    dossier_id: 'historical_risky_dossier_001',
    implementation_project_id: PROJECT_ID,
    dossier_version: 1,
    dossier_status: 'ready_for_writing',
    dossier_trace_status: 'complete',
    source: {
      result_interpretation_packet_refs: [
        ref('result_interpretation_packet', 'result_interpretation_packet_001', 'sha256:test-packet-content-001'),
      ],
      claim_candidate_refs: [ref('claim_candidate', 'claim_candidate_001')],
      claim_trace_packet_refs: [ref('claim_trace_packet', 'claim_trace_packet_001')],
      run_evidence_refs: [ref('run_evidence_unit', RUN_EVIDENCE_ID, RUN_EVIDENCE_CONTENT_HASH)],
      validation_cycle_refs: [ref('validation_cycle', VALIDATION_CYCLE_ID)],
      trace_manifest_refs: [ref('trace_manifest', 'trace_manifest_dossier_001')],
      closed_validation_cycle_snapshot_refs: [{
        validation_cycle_id: VALIDATION_CYCLE_ID,
        closure_id: CLOSURE_ID,
        closure_snapshot_hash: CLOSURE_SNAPSHOT_HASH,
      }],
    },
    experiment_section: validDossierRequest().experiment_section,
    claim_section: validDossierRequest().claim_section,
    readiness: validDossierRequest().readiness,
    trace_manifest_ref: ref('trace_manifest', 'trace_manifest_dossier_001'),
    trace_manifest_id: 'trace_manifest_dossier_001',
    failed_run_count: 0,
    forbidden_overclaim_count: 1,
    readiness_gate_result_id: 'dossier_readiness_gate_001',
    projection_policy_version_id: 'writing_projection_policy_v1',
    dossier_hash: historicalDossierHash,
    reopen_condition: null,
    abandon_reason: null,
    policy_version_id: 'policy_v1',
    created_by: 'system',
    created_at: NOW,
  });

  // Compute exact scientific command identity for command #1 and seed its schema-valid WritingEntryPacket
  const replayRequest = {
    scientific_delivery: { validation_cycle_id: VALIDATION_CYCLE_ID },
    projection_policy_version_id: 'writing_projection_policy_v1',
    packet_payload: { command: 'historical-export-1' },
  };
  const { serverHashExperimentV2SemanticContent } = await import(
    '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash'
  );
  const { SCIENTIFIC_WRITING_DELIVERY_VERSION, scientificWritingDeliverySchema } = await import(
    '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-writing-delivery-contracts'
  );
  const { Ajv } = await import('ajv');
  const { EXPERIMENT_FOUNDATION_SCIENTIFIC_SOURCE_MANIFEST_SCHEMA_V1 } = await import(
    '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-scientific-source-v1-contracts'
  );
  const { preparationIntent } = await import('../test-support/experiment-preparation-fixture.js');
  const commandHash1 = serverHashExperimentV2SemanticContent({
    record_kind: 'PaperImplementationScientificWritingCommand',
    schema_version: 'v1',
    hash_profile: 'pi-scientific-writing-json@v1',
    content: {
      implementation_project_id: PROJECT_ID,
      dossier_id: historicalDossier.dossier_id,
      dossier_version: historicalDossier.dossier_version,
      dossier_hash: historicalDossier.dossier_hash,
      scientific_delivery: replayRequest.scientific_delivery,
      projection_policy_version_id: replayRequest.projection_policy_version_id,
      writing_target_ref: null,
      projection_payload: replayRequest.packet_payload,
      created_by: 'system',
    },
  });
  const historicalPacketId = `writing_entry_packet_${commandHash1.slice(7)}`;
  const intent = preparationIntent();
  const design = intent.source.kind === 'human_authored'
    ? intent.source.design
    : { title: 't', objective: 'o', scientific_intent: 's' };
  const makeObs = (id: string, value: number) => ({
    observation_id: id,
    ordinal: 1,
    observation_key: 'accuracy@test',
    metric_key: 'accuracy',
    split_key: 'test',
    value,
    value_type: 'number',
    unit: 'ppm',
    statistic: { kind: 'quantile', sample_size: 1, probability: 0.5 },
    uncertainty: { kind: 'none', reason: 'not_required_by_protocol' },
  });
  const makeSource = (cellKey: string, ordinal: number, value: number, digit: string) => ({
    result: {
      result_id: `res_${cellKey}`,
      schema_version: 'v2',
      run_id: 'run_1',
      run_manifest_hash: h('a'),
      run_cell_id: `rc_${cellKey}`,
      cell_key: cellKey,
      training_task_spec_id: `tts_${cellKey}`,
      training_task_spec_hash: h(digit),
      execution_attempt_id: `att_${cellKey}`,
      collection_attempt_id: `col_${cellKey}`,
      source_output_id: `out_${cellKey}`,
      source_output_hash: h(digit),
      source_output_kind: 'scientific_result_manifest',
      source_output_class: 'scientific_source',
      parser_profile_version: 'v1',
      parser_profile_hash: h('b'),
      evaluation_protocol: {
        asset_type: 'EvaluationProtocol',
        logical_id: 'proto_1',
        revision_id: 'proto_rev_1',
        revision_sequence: 1,
        content_hash: h('c'),
      },
      provenance: 'real_provider',
      metric_observations: [makeObs(`obs_${cellKey}`, value)],
      artifact_observations: [],
      derivation_hash: h(digit),
      content_hash: h(digit),
    },
    manifest: {
      manifest_schema_version: EXPERIMENT_FOUNDATION_SCIENTIFIC_SOURCE_MANIFEST_SCHEMA_V1,
      output_kind: 'scientific_result_manifest',
      output_class: 'scientific_source',
      authority: {
        collection_attempt_id: `col_${cellKey}`,
        execution_attempt_id: `att_${cellKey}`,
        provenance: 'real_provider',
      },
      execution_lineage: {
        execution_bundle_revision_id: 'ebr_1',
        execution_bundle_revision_hash: h('d'),
        run_id: 'run_1',
        run_manifest_hash: h('a'),
        run_cell_id: `rc_${cellKey}`,
        cell_key: cellKey,
        cell_ordinal: ordinal,
        training_task_spec_id: `tts_${cellKey}`,
        training_task_spec_hash: h(digit),
      },
      evaluation_protocol: {
        evaluation_protocol_id: 'proto_1',
        revision_id: 'proto_rev_1',
        revision_sequence: 1,
        content_hash: h('c'),
      },
      interpretation_binding: {
        provider_result_envelope_schema: 'env@v1',
        parser_profile_version: 'v1',
        parser_profile_hash: h('b'),
        scientific_result_schema_version: 'v1',
        scientific_result_schema_hash: h('e'),
      },
      upstream: { provider_result_manifest_hash: h(digit) },
      ordered_observations: [makeObs(`obs_${cellKey}`, value)],
      ordered_artifacts: [],
    },
    provider_result_locator: `result-manifest://${h(digit)}`,
  });
  const obsRefLeft = {
    run_cell_id: 'rc_base',
    result_id: 'res_base',
    result_content_hash: h('2'),
    observation_id: 'obs_base',
    observation_ordinal: 1,
    observation_key: 'accuracy@test',
    observation_hash: h('2'),
  };
  const obsRefRight = {
    run_cell_id: 'rc_cand',
    result_id: 'res_cand',
    result_content_hash: h('3'),
    observation_id: 'obs_cand',
    observation_ordinal: 1,
    observation_key: 'accuracy@test',
    observation_hash: h('3'),
  };
  const deliveryClosure = {
    ...storedClosure().closure,
    accepted_proposal_hash: '8'.repeat(64),
    closure_snapshot_hash: h('f'),
    closure_watermark: {
      ...storedClosure().closure.closure_watermark,
      ordered_branches: [{
        ordinal: 1,
        branch_id: 'br_1',
        branch_key: 'main',
        current_admitted_revision_id: 'rev_1',
        current_admitted_revision_hash: h('d'),
        branch_revision_sequence: 1,
        effective_head_run_id: 'run_1',
        effective_head_run_manifest_hash: h('a'),
        head_blocker: null,
        ordered_cells: [],
        eligible_run_evidence_unit_refs: [],
      }],
      closure_input_hash: h('9'),
    },
    scientific_authority: {
      ...storedClosure().closure.scientific_authority!,
      evaluation_protocol_content_hash: h('c'),
      primary_comparison_fact_hash: h('6'),
    },
  };
  const deliveryContent = {
    schema_version: SCIENTIFIC_WRITING_DELIVERY_VERSION,
    writing_entry_packet_id: historicalPacketId,
    dossier: historicalDossier,
    preparation_binding: {
      schema_version: 'preparation_binding@v1',
      preparation_id: 'prep_hist',
      confirmation_record_id: 'conf_prep_hist',
      preview_hash: h('4'),
      source_hash: h('5'),
      resolved_materials_hash: h('7'),
    },
    accepted_preview: {
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: VALIDATION_CYCLE_ID,
      intent,
      design,
      source_hash: h('5'),
      template_hash: h('8'),
      preview_hash: h('4'),
      limitations: [],
      semantic_plan: { hash: h('8'), graph: {} },
    },
    closure: deliveryClosure,
    result_packet_ref: ref('result_interpretation_packet', 'result_interpretation_packet_001', h('2')),
    validation_report_ref: ref('scientific_validation_report', 'report_1', h('7')),
    invocation: {
      receipt_id: 'inv_1',
      input_hash: h('8'),
      watermark_hash: h('9'),
      model_option_id: 'model_1',
      proposal_id: 'prop_1',
      proposal_hash: h('8'),
    },
    sources: [
      makeSource('base', 1, 700000, '2'),
      makeSource('cand', 2, 720000, '3'),
    ],
    comparison: {
      schema_version: 'ExperimentFoundationScientificComparisonFact@v1',
      comparison_fact_id: 'comparison-fact-001',
      ordinal: 1,
      comparison_key: 'primary',
      evaluation_protocol_revision_hash: h('c'),
      rule_hash: h('6'),
      rule_projection: {
        effect_kind: 'absolute_difference',
        direction: 'higher_is_support',
        support_min: 1,
        contradiction_max: -1,
        uncertainty_policy: { kind: 'not_required_by_protocol' },
      },
      left_observation_ref: obsRefLeft,
      right_observation_ref: obsRefRight,
      raw_effect: { kind: 'absolute_difference', value: 20000, unit: 'ppm' },
      raw_effect_interval: null,
      registered_relation: 'supports_registered_expectation',
      relation_reason: 'support_band_met',
      comparison_fact_hash: h('6'),
    },
    rows: [
      { row_key: 'base', value: 700000, unit: 'ppm', display_value: '70.0000', display_unit: 'percent', observation_refs: [obsRefLeft] },
      { row_key: 'cand', value: 720000, unit: 'ppm', display_value: '72.0000', display_unit: 'percent', observation_refs: [obsRefRight] },
      { row_key: 'difference', value: 20000, unit: 'ppm', display_value: '2.0000', display_unit: 'percentage_points', observation_refs: [obsRefLeft, obsRefRight] },
    ],
    generator: {
      version: 'protocol-scientific-writing@v1',
      profile_hash: h('a'),
      selection_rule: 'exact',
      conversion_rule: 'ppm',
      decimal_places: 4,
    },
  };
  const deliveryHash = serverHashExperimentV2SemanticContent({
    record_kind: 'PaperImplementationScientificWritingDelivery',
    schema_version: SCIENTIFIC_WRITING_DELIVERY_VERSION,
    hash_profile: 'pi-scientific-writing-json@v1',
    content: deliveryContent,
  });
  const deliveryPayload = { ...deliveryContent, content_hash: deliveryHash };
  const validateDelivery = new Ajv({ strict: false }).compile(scientificWritingDeliverySchema);
  assert.ok(validateDelivery(deliveryPayload), JSON.stringify(validateDelivery.errors));
  const seededPacket = await resultClaimRepository.createWritingEntryPacket({
    writing_entry_packet_id: historicalPacketId,
    implementation_project_id: PROJECT_ID,
    dossier_id: historicalDossier.dossier_id,
    dossier_version: historicalDossier.dossier_version,
    dossier_hash: historicalDossier.dossier_hash,
    dossier_status: 'ready_for_writing',
    readiness_gate_result_id: 'dossier_readiness_gate_001',
    trace_manifest_ref: historicalDossier.trace_manifest_ref,
    trace_manifest_id: historicalDossier.trace_manifest_id,
    projection_policy_version_id: 'writing_projection_policy_v1',
    packet_status: 'current',
    writing_target_ref: null,
    packet_payload: {
      scientific_delivery: deliveryPayload,
    },
    created_by: 'system',
    created_at: NOW,
  });

  // 1. GET remains unchanged
  const fetched = await service.getWritingEntryPacket(PROJECT_ID, historicalPacketId);
  assert.deepEqual(fetched, seededPacket);

  // 2. Exact scientific command replay (command #1) remains unchanged
  const replayed = await service.createWritingEntryPacket(
    PROJECT_ID,
    historicalDossier.dossier_id,
    replayRequest,
  );
  assert.deepEqual(replayed, seededPacket);

  // 3. Fresh export on a distinct command identity (command #2) fails closed
  await assert.rejects(
    service.createWritingEntryPacket(PROJECT_ID, historicalDossier.dossier_id, {
      scientific_delivery: { validation_cycle_id: VALIDATION_CYCLE_ID },
      projection_policy_version_id: 'writing_projection_policy_v1',
      packet_payload: { command: 'fresh-export-2' },
    }),
    (error) => error instanceof AppError
      && error.details?.reason_code === 'RISKY_RESULT_HUMAN_CONFIRMATION_REQUIRED',
  );

  // Historical dossier hash is untouched and no confirmations were mutated
  assert.equal(
    (await service.getImplementationDossier(PROJECT_ID, historicalDossier.dossier_id)).dossier_hash,
    historicalDossierHash,
  );
  assert.equal((await confirmationRepository.listHumanConfirmationRecords(PROJECT_ID)).length, 0);
});

test('T-159 review P1 #1: fresh WritingEntryPacket export fails closed when any frozen packet ref is missing, unresolved, or hash-mismatched', async () => {
  const { service, serviceOptions, resultClaimRepository } = await setup();
  await service.createClaimCandidate(PROJECT_ID, validClaimRequest());
  const readyDossier = await service.createImplementationDossier(PROJECT_ID, validDossierRequest());

  // (a) Unresolved frozen packet view fails closed with RISKY_RESULT_SOURCE_UNRESOLVED
  const missingViewService = new PaperImplementationResultClaimDossierService({
    ...serviceOptions,
    closedPacketViewReader: {
      findClosedInterpretationPacketView: async () => null,
    },
  });
  await assert.rejects(
    missingViewService.createWritingEntryPacket(PROJECT_ID, readyDossier.dossier_id, {}),
    (error) => error instanceof AppError
      && error.details?.reason_code === 'RISKY_RESULT_SOURCE_UNRESOLVED',
  );

  // (b) Drifted packet_content_hash vs frozen dossier packet ref version_id fails closed
  const driftedPacketDossier = structuredClone(readyDossier);
  driftedPacketDossier.dossier_id = 'implementation_dossier_drifted_hash';
  driftedPacketDossier.source.result_interpretation_packet_refs[0] = ref(
    'result_interpretation_packet',
    'result_interpretation_packet_001',
    'sha256:stale-different-packet-hash',
  );
  await resultClaimRepository.createImplementationDossier(driftedPacketDossier);
  await assert.rejects(
    service.createWritingEntryPacket(PROJECT_ID, driftedPacketDossier.dossier_id, {}),
    (error) => error instanceof AppError
      && error.details?.reason_code === 'RISKY_RESULT_SOURCE_UNRESOLVED',
  );

  // (c) Empty frozen result_interpretation_packet_refs fails closed
  const emptyPacketsDossier = structuredClone(readyDossier);
  emptyPacketsDossier.dossier_id = 'implementation_dossier_empty_packets';
  emptyPacketsDossier.source.result_interpretation_packet_refs = [];
  await resultClaimRepository.createImplementationDossier(emptyPacketsDossier);
  await assert.rejects(
    service.createWritingEntryPacket(PROJECT_ID, emptyPacketsDossier.dossier_id, {}),
    (error) => error instanceof AppError
      && error.details?.reason_code === 'RISKY_RESULT_SOURCE_UNRESOLVED',
  );

  // (d) Unpinned (null / blank) packet version_id fails closed
  const unpinnedPacketDossier = structuredClone(readyDossier);
  unpinnedPacketDossier.dossier_id = 'implementation_dossier_unpinned_packet';
  unpinnedPacketDossier.source.result_interpretation_packet_refs[0] = ref(
    'result_interpretation_packet',
    'result_interpretation_packet_001',
    null,
  );
  await resultClaimRepository.createImplementationDossier(unpinnedPacketDossier);
  await assert.rejects(
    service.createWritingEntryPacket(PROJECT_ID, unpinnedPacketDossier.dossier_id, {}),
    (error) => error instanceof AppError
      && error.details?.reason_code === 'RISKY_RESULT_SOURCE_UNRESOLVED',
  );

  // (e) Covered cycle with mismatched frozen closure_snapshot_hash fails closed
  const mismatchedClosureDossier = structuredClone(readyDossier);
  mismatchedClosureDossier.dossier_id = 'implementation_dossier_mismatched_closure';
  mismatchedClosureDossier.source.closed_validation_cycle_snapshot_refs = [{
    validation_cycle_id: VALIDATION_CYCLE_ID,
    closure_id: CLOSURE_ID,
    closure_snapshot_hash: 'sha256:tampered-closure-snapshot-hash',
  }];
  await resultClaimRepository.createImplementationDossier(mismatchedClosureDossier);
  await assert.rejects(
    service.createWritingEntryPacket(PROJECT_ID, mismatchedClosureDossier.dossier_id, {}),
    (error) => error instanceof AppError
      && error.details?.reason_code === 'RISKY_RESULT_SOURCE_UNRESOLVED',
  );
});

test('T-159 review P1 #2: ready dossier admission fails closed on an uncovered negative or inconclusive closed_validation_cycle_snapshot_refs entry', async () => {
  const positiveClosure = storedClosure();
  const extraNegativeClosure = storedClosure();
  extraNegativeClosure.closure.validation_cycle_id = 'validation_cycle_002';
  extraNegativeClosure.closure.closure_id = 'validation_cycle_closure_002';
  extraNegativeClosure.closure.closure_snapshot_hash = 'sha256:closed-cycle-snapshot-002';
  extraNegativeClosure.closure.scientific_disposition = 'negative';
  extraNegativeClosure.closure.selected_exit_key = 'revise-or-abandon';
  extraNegativeClosure.closure.scientific_authority!.registered_relation =
    'contradicts_registered_expectation';

  const closuresByCycle = new Map([
    [positiveClosure.closure.validation_cycle_id, positiveClosure],
    [extraNegativeClosure.closure.validation_cycle_id, extraNegativeClosure],
  ]);

  const { serviceOptions } = await setup(positiveClosure);
  const multiCycleService = new PaperImplementationResultClaimDossierService({
    ...serviceOptions,
    closedCycleSnapshotReader: {
      findStoredClosureByCycle: async (cycleId) => structuredClone(closuresByCycle.get(cycleId) ?? null),
    },
  });

  await multiCycleService.createClaimCandidate(PROJECT_ID, validClaimRequest());
  const request = validDossierRequest();
  request.closed_validation_cycle_snapshot_refs.push({
    validation_cycle_id: 'validation_cycle_002',
    closure_id: 'validation_cycle_closure_002',
    closure_snapshot_hash: 'sha256:closed-cycle-snapshot-002',
  });

  await assert.rejects(
    multiCycleService.createImplementationDossier(PROJECT_ID, request),
    (error) => error instanceof AppError
      && error.details?.reason_code === 'RISKY_RESULT_HUMAN_CONFIRMATION_REQUIRED'
      && error.details?.validation_cycle_id === 'validation_cycle_002',
  );
});
