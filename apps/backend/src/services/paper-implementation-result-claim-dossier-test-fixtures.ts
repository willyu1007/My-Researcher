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
import { PaperImplementationResultClaimDossierService } from './paper-implementation-result-claim-dossier-service.js';

export const NOW = '2026-05-21T00:00:00.000Z';
export const PROJECT_ID = 'implementation_project_001';
export const VALIDATION_CYCLE_ID = 'validation_cycle_001';
export const RUN_EVIDENCE_ID = 'run_evidence_unit_001';
export const RUN_EVIDENCE_CONTENT_HASH = 'sha256:run-evidence-unit-v2-content-001';
export const CLOSURE_ID = 'validation_cycle_closure_001';
export const CLOSURE_SNAPSHOT_HASH = 'sha256:closed-cycle-snapshot-001';

export function ref(refType: string, refId: string, versionId: string | null = null): TopicSelectionFunctionalRef {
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

export function makeV2RunEvidenceUnit(): PaperImplementationRunEvidenceUnitV2 {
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

export function validResultRequest(): CreateResultInterpretationPacketRequest {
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
    interpretation_gate_status: 'passed',
    trace_manifest_ref: ref('trace_manifest', request.trace_manifest_id),
    trace_manifest_id: request.trace_manifest_id,
    policy_version_id: 'policy_v1',
    created_by: 'system',
    created_at: NOW,
  };
}

export function storedClosure(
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

export function validClaimRequest(): CreateClaimCandidateRequest {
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

export function validDossierRequest(): CreateImplementationDossierRequest {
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

export async function setup(
  closure: PaperImplementationStoredValidationCycleClosureV2 | null = storedClosure(),
  claimResolution: PaperImplementationClaimSupportRunEvidenceUnitV2Resolution = {
    status: 'v2_closed',
    run_evidence_unit: makeV2RunEvidenceUnit(),
    closure_id: CLOSURE_ID,
  },
  packetClaimCeiling: 'tentative' | 'moderate' | 'strong' = 'moderate',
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
    historicalResultPacket(packetClaimCeiling),
  );
  const service = new PaperImplementationResultClaimDossierService({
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
    idFactory: (prefix) => `${prefix}_001`,
  });
  return {
    service,
    feedbackRecorder,
    confirmationRepository,
    traceRepository,
    resultClaimRepository,
  };
}
