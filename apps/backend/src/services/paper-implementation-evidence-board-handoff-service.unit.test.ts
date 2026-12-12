import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import type {
  ImplementationIntakeSnapshot,
  ImplementationProject,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-contracts';
import type {
  PaperImplementationCoordinatorRun,
  PaperImplementationCoordinatorRunWithSteps,
  CreatePaperImplementationCoordinatorRunRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-coordinator-contracts';
import type {
  CoreMotiveDraftResponse,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-motive-contracts';
import {
  PAPER_IMPLEMENTATION_EVIDENCE_BOARD_CURATION_SLOT_ID,
  type PaperImplementationEvidenceBoardCurationArtifact,
  type PaperImplementationRuntimeArtifactEnvelope,
  type RunPaperImplementationEvidenceBoardCurationRuntimeRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import type {
  TraceLineageBundle,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-trace-contracts';
import type {
  TopicSelectionInitialEvidenceMapCreateRecords,
} from '../repositories/topic-selection-evidence-map.repository.js';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';

import { AppError } from '../errors/app-error.js';
import { InMemoryLiteratureRepository } from '../repositories/in-memory-literature-repository.js';
import { LiteratureFlowArtifactRuntime } from './literature-flow/literature-flow-artifact-runtime.js';
import { InMemoryPaperImplementationHumanConfirmationRepository } from '../repositories/in-memory-paper-implementation-human-confirmation-repository.js';
import { InMemoryPaperImplementationMotiveRepository } from '../repositories/in-memory-paper-implementation-motive-repository.js';
import { InMemoryPaperImplementationRepository } from '../repositories/in-memory-paper-implementation-repository.js';
import { InMemoryPaperImplementationRuntimeRepository } from '../repositories/in-memory-paper-implementation-runtime-repository.js';
import { InMemoryPaperImplementationTraceRepository } from '../repositories/in-memory-paper-implementation-trace-repository.js';
import { InMemoryTopicSelectionEvidenceMapRepository } from '../repositories/in-memory-topic-selection-evidence-map-repository.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';
import { LiteratureAbstractReadinessService } from './literature-abstract-readiness-service.js';
import { PaperImplementationEvidenceBoardHandoffService } from './paper-implementation-evidence-board-handoff-service.js';
import { PaperImplementationMotiveEvidenceBoardService } from './paper-implementation-motive-evidence-board-service.js';
import { PaperImplementationRuntimeAdmissionService } from './paper-implementation-runtime-admission-service.js';
import { resolvePaperImplementationScientificContinuationStage } from './paper-implementation-scientific-continuation-stage-resolver.js';
import { PaperImplementationTraceKernelService } from './paper-implementation-trace-kernel-service.js';

const NOW = '2026-08-23T00:00:00.000Z';
const PROJECT_ID = 'implementation_project_t141';
const TITLE_CARD_ID = 'title_card_t141';
const MOTIVE_ID = 'core_motive_t141';
const VERSION_ID = 'core_motive_version_t141';
const ASSERTION_ID = 'motive_assertion_t141';
const EVIDENCE_UNIT_ID = 'evidence_unit_t141';
const LOCATOR_ID = 'source_locator_t141';

function ref(refType: string, refId: string, versionId: string | null = null): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: TITLE_CARD_ID,
    ...(versionId ? { version_id: versionId } : {}),
  };
}

function literatureLineage(): TraceLineageBundle {
  return {
    literature: {
      literature_evidence_refs: [ref('evidence_unit', EVIDENCE_UNIT_ID, 'v1')],
      source_locator_refs: [ref('source_locator', LOCATOR_ID)],
      citation_candidate_refs: [],
    },
    experiment: {
      experiment_plan_refs: [], work_order_refs: [], run_refs: [], run_evidence_refs: [],
      result_packet_refs: [], metric_refs: [],
    },
    artifact: {
      dataset_refs: [], baseline_refs: [], code_version_refs: [], model_checkpoint_refs: [],
      config_refs: [], log_artifact_refs: [],
    },
    decision: {
      validation_cycle_refs: [], motive_evolution_decision_refs: [], gate_result_refs: [],
      human_decision_refs: [], accepted_risk_refs: [],
    },
    internal_interpretation: {
      result_interpretation_refs: [], llm_rationale_refs: [], board_summary_refs: [], non_citable_refs: [],
    },
  };
}

function project(): ImplementationProject {
  return {
    implementation_project_id: PROJECT_ID,
    intake_snapshot_id: 'implementation_intake_snapshot_t141',
    workspace_id: 'workspace_t141',
    title_card_id: TITLE_CARD_ID,
    paper_project_bridge_id: 'paper_project_bridge_t141',
    bridge_payload_hash: 'bridge_payload_hash_t141',
    target_paper_project_ref: ref('paper_project', 'paper_project_t141'),
    lifecycle_status: 'active',
    freshness_status: 'fresh',
    source_status: 'active',
    version_number: 1,
    policy_version_id: 'policy_t141_v1',
    created_by: 'system',
    created_at: NOW,
    updated_at: NOW,
  };
}

function snapshot(): ImplementationIntakeSnapshot {
  return {
    intake_snapshot_id: 'implementation_intake_snapshot_t141',
    implementation_project_id: PROJECT_ID,
    workspace_id: 'workspace_t141',
    title_card_id: TITLE_CARD_ID,
    paper_project_bridge_id: 'paper_project_bridge_t141',
    paper_project_bridge_ref: ref('paper_project_bridge', 'paper_project_bridge_t141'),
    bridge_payload_hash: 'bridge_payload_hash_t141',
    promotion_decision_id: 'promotion_decision_t141',
    promotion_decision_ref: ref('promotion_decision', 'promotion_decision_t141'),
    promotion_commitment_profile_id: 'promotion_profile_t141',
    promotion_commitment_profile_ref: ref('promotion_commitment_profile', 'promotion_profile_t141'),
    promotion_input_snapshot_id: 'promotion_input_snapshot_t141',
    promotion_input_snapshot_ref: ref('promotion_input_snapshot', 'promotion_input_snapshot_t141'),
    promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_t141',
    topic_package_id: 'topic_package_t141',
    package_version: 'v1',
    source_status: 'active',
    snapshot_hashes: {
      bundle_hash: 'bundle_hash_t141',
      package_snapshot_hash: 'package_snapshot_hash_t141',
      package_draft_input_snapshot_hash: 'package_draft_hash_t141',
      promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_t141',
    },
    source_refs: [
      ref('topic_package', 'topic_package_t141'),
      ref('evidence_unit', EVIDENCE_UNIT_ID, 'v1'),
    ],
    accepted_risk_refs: [],
    condition_refs: [],
    early_check_obligations: ['Keep the pre-experiment claim bounded.'],
    working_copy_payload: {
      editable_title: 'Traceable evidence-board continuation',
      problem_statement: 'The admitted motive needs a literature-backed board.',
      contribution_summary: 'Preserve the bounded pre-experiment rationale.',
      evaluation_plan: 'Validate the assertion after evidence-board readiness.',
      initial_planning_notes: [],
      claim_ceiling: 'Only claim the bounded admitted setting.',
      prohibited_claims: ['Do not claim experimental support before a run.'],
      conditions: [],
      accepted_risk_refs: [],
      early_check_obligations: ['Keep the pre-experiment claim bounded.'],
      source_lineage_summary: { literature_count: 1 },
    },
    working_copy_payload_hash: 'working_copy_payload_hash_t141',
    source_handoff: {} as never,
    target_paper_project_ref: ref('paper_project', 'paper_project_t141'),
    intake_snapshot_hash: 'intake_snapshot_hash_t141',
    policy_version_id: 'policy_t141_v1',
    created_by: 'system',
    created_at: NOW,
  };
}

function admittedMotive(traceManifestId: string): CoreMotiveDraftResponse {
  return {
    motive_identity: {
      motive_id: MOTIVE_ID,
      implementation_project_id: PROJECT_ID,
      current_version_id: VERSION_ID,
      origin: {
        source_topic_package_id: 'topic_package_t141',
        source_validated_need_ids: [],
        source_topic_question_contract_id: 'topic_question_t141',
        created_from_motive_ids: [],
      },
      portfolio_role: {
        role: 'primary',
        role_since: NOW,
        role_decision_ref: ref('motive_portfolio_decision', 'motive_portfolio_decision_t141'),
      },
      lifecycle_status: 'active',
      lineage: {
        merged_into_motive_id: null,
        split_into_motive_ids: [],
        superseded_by_motive_id: null,
        parent_motive_ids: [],
        child_motive_ids: [],
      },
      control: { owner: null, human_confirmation_required_for_major_change: true },
      policy_version_id: 'policy_t141_v1',
      created_by: 'system',
      created_at: NOW,
      updated_at: NOW,
    },
    motive_set: {
      motive_set_id: 'core_motive_set_t141',
      implementation_project_id: PROJECT_ID,
      active_motive_ids: [MOTIVE_ID],
      primary_motive_ids: [MOTIVE_ID],
      secondary_motive_ids: [],
      fallback_motive_ids: [],
      supporting_motive_ids: [],
      parked_motive_ids: [],
      abandoned_motive_ids: [],
      active_motive_count: 1,
      max_active_motives: 3,
      max_primary_motives: 1,
      max_parallel_routes: 2,
      latest_portfolio_decision_id: 'motive_portfolio_decision_t141',
      policy_version_id: 'policy_t141_v1',
      created_at: NOW,
      updated_at: NOW,
    },
    core_motive_version: {
      core_motive_version_id: VERSION_ID,
      motive_id: MOTIVE_ID,
      implementation_project_id: PROJECT_ID,
      version_number: 1,
      version_status: 'admitted',
      version_origin: {
        created_by_decision_id: null,
        previous_version_id: null,
        derived_from_motive_version_ids: [],
        derivation_type: 'initial',
      },
      motive_contract: {
        short_name: 'Traceable board seed',
        motivation_claim: 'A traceable literature board is needed before validation.',
        problem_pressure: 'Unbound evidence makes the motive hard to audit.',
        current_solution_insufficiency: 'The admitted source is not yet assertion-bound.',
        unmet_or_failure_mechanism: 'Evidence lineage is lost between topic and implementation.',
        target_setting: 'The admitted paper project.',
        expected_contribution_path: 'Bind reviewed literature evidence to the core assertion.',
        why_this_is_not_trivial: 'The binding must preserve locator and citation authority.',
        why_existing_baselines_do_not_already_solve_it: 'The owner has evidence but no board.',
        what_makes_this_researchable_now: 'The EvidenceMap authority is persisted.',
      },
      scope_contract: {
        included_scope: ['The admitted paper project'],
        excluded_scope: ['Experimental results'],
        non_goals: ['Universal claims'],
        task_scope: 'Evidence-board curation',
      },
      boundary_to_upstream: {
        topic_question_contract_id: 'topic_question_t141',
        research_slice_id: 'research_slice_t141',
        within_upstream_boundary: true,
        boundary_risk_notes: [],
        upstream_recheck_required: false,
      },
      falsification_contract: {
        invalidation_conditions: ['The evidence cannot be traced.'],
        weakening_conditions: ['The evidence only partially covers the assertion.'],
        minimum_evidence_to_continue: ['One reviewed and located source.'],
        decisive_negative_conditions: ['The source contradicts the admitted assertion.'],
      },
      claim_boundary: {
        maximum_allowed_claim: 'Only claim a traceable pre-experiment rationale.',
        minimum_defensible_contribution_claim: 'A reviewed source supports validation planning.',
        forbidden_overclaims: ['Do not claim experimental support.'],
        claim_types_allowed: ['motivation_claim'],
      },
      route_interface: {
        plausible_route_families: ['validation planning'],
        disallowed_route_families: ['uncontrolled execution'],
        required_route_properties: ['trace complete'],
        cheapest_validation_route_hint: 'Plan one bounded validation cycle.',
      },
      source_refs: [ref('evidence_unit', EVIDENCE_UNIT_ID, 'v1')],
      source_result_packet_refs: [],
      source_human_judgment_refs: [],
      trace_manifest_ref: ref('trace_manifest', traceManifestId),
      trace_manifest_id: traceManifestId,
      admission_gate_result_id: 'gate_result_t141',
      evolution_decision_id: null,
      hypothesis_only: false,
      policy_version_id: 'policy_t141_v1',
      created_by: 'system',
      created_at: NOW,
      admitted_at: NOW,
    },
    motive_version_state: {
      motive_version_state_id: 'motive_version_state_t141',
      implementation_project_id: PROJECT_ID,
      motive_id: MOTIVE_ID,
      core_motive_version_id: VERSION_ID,
      review_status: 'reviewed',
      freshness_status: 'fresh',
      maturity_level: 'L1_evidence_backed',
      board_readiness_status: 'not_ready',
      evidence_status: 'insufficient',
      feasibility_status: 'not_checked',
      result_status: 'no_results',
      current_board_version_id: null,
      latest_validation_cycle_id: null,
      latest_evolution_decision_id: null,
      blocker_refs: [],
      accepted_risk_refs: [],
      updated_at: NOW,
    },
    assertions: [{
      assertion_id: ASSERTION_ID,
      implementation_project_id: PROJECT_ID,
      motive_id: MOTIVE_ID,
      core_motive_version_id: VERSION_ID,
      assertion_type: 'current_solution_insufficiency',
      assertion_text: 'The admitted source supports a bounded pre-experiment rationale.',
      importance: { role: 'core', must_hold_for_motive_to_continue: true },
      validation_requirements: {
        minimum_support_level: 'moderate',
        required_evidence_types: ['literature'],
        required_counter_evidence_check: true,
      },
      falsification: {
        what_would_contradict_this: ['The source contradicts the rationale.'],
        what_would_weaken_this: ['The source only covers an adjacent setting.'],
      },
      status: 'partially_supported',
      created_by: 'system',
      created_at: NOW,
    }],
  };
}

function evidenceMap(): TopicSelectionInitialEvidenceMapCreateRecords {
  const searchRunRef = ref('search_run', 'search_run_t141');
  const searchPlanRef = ref('search_plan', 'search_plan_t141');
  const literatureSnapshotRef = ref('literature_snapshot', 'literature_snapshot_t141');
  const literatureRef = ref('literature_record', 'literature_record_t141');
  return {
    evidence_map: {
      evidence_map_id: 'evidence_map_t141',
      workspace_id: 'workspace_t141',
      title_card_id: TITLE_CARD_ID,
      evidence_map_version: 'v1',
      status: 'ready',
      review_status: 'machine_checked',
      freshness_status: 'current',
      search_run_ref: searchRunRef,
      search_plan_ref: searchPlanRef,
      literature_snapshot_ref: literatureSnapshotRef,
      unit_count: 1,
      support_unit_count: 1,
      challenge_unit_count: 0,
      baseline_unit_count: 0,
      context_unit_count: 0,
      digest_payload: {},
      stale_reason_codes: [],
      artifact_refs: [],
      created_by: 'system',
      created_at: NOW,
    },
    evidence_units: [{
      evidence_unit_id: EVIDENCE_UNIT_ID,
      workspace_id: 'workspace_t141',
      title_card_id: TITLE_CARD_ID,
      evidence_map_id: 'evidence_map_t141',
      evidence_map_version: 'v1',
      search_run_ref: searchRunRef,
      search_plan_ref: searchPlanRef,
      literature_snapshot_ref: literatureSnapshotRef,
      literature_ref: literatureRef,
      source_refs: [literatureRef],
      locator: {
        locator_type: 'section',
        locator_ref: ref('source_locator', LOCATOR_ID),
        literature_ref: literatureRef,
        source_ref: literatureRef,
        section_ref: ref('literature_section', 'literature_section_t141'),
        page_number: 4,
      },
      evidence_role: 'support',
      source_attribution_kind: 'source_claim',
      source_statement: 'The prior study reports the bounded failure in the admitted setting.',
      normalized_statement: 'Prior work reports the bounded failure in the admitted setting.',
      interpretation_payload: {},
      extraction_confidence: 0.94,
      abstract_only: false,
      review_status: 'machine_checked',
      freshness_status: 'current',
      issue_codes: [],
      created_by: 'system',
      created_at: NOW,
    }],
    typed_links: [],
    clusters: [],
    patterns: [],
    conflict_sets: [],
  };
}

class ArtifactReader {
  artifact: PaperImplementationRuntimeArtifactEnvelope | null = null;

  async findRuntimeArtifactById(
    implementationProjectId: string,
    runtimeArtifactId: string,
  ): Promise<PaperImplementationRuntimeArtifactEnvelope | null> {
    return this.artifact?.implementation_project_id === implementationProjectId
      && this.artifact.runtime_artifact_id === runtimeArtifactId
      ? structuredClone(this.artifact)
      : null;
  }
}

class CurationCoordinator {
  createCalls = 0;
  advanceCalls = 0;
  private run: PaperImplementationCoordinatorRun | null = null;
  private steps: PaperImplementationCoordinatorRunWithSteps['steps'] = [];

  constructor(
    private readonly artifactReader: ArtifactReader,
    private readonly outcome: 'passed' | 'gap' | 'weak',
  ) {}

  async createCoordinatorRun(
    implementationProjectId: string,
    request: CreatePaperImplementationCoordinatorRunRequest,
  ): Promise<PaperImplementationCoordinatorRun> {
    if (this.run) {
      throw new AppError(409, 'VERSION_CONFLICT', 'CoordinatorRun already exists.');
    }
    this.createCalls += 1;
    this.run = {
      schema_version: 'PaperImplementationCoordinatorRun@v1',
      coordinator_run_id: request.coordinator_run_id!,
      implementation_project_id: implementationProjectId,
      lane_id: request.lane_id,
      run_status: 'created',
      run_mode: request.run_mode,
      execution_mode: request.execution_mode,
      model_profile_id: request.model_profile_id ?? null,
      model_option_id: request.model_option_id ?? null,
      budget_envelope: request.budget_envelope,
      consumed: { steps: 0, provider_calls: 0 },
      lease: null,
      slot_request_payloads: structuredClone(request.slot_request_payloads),
      created_at: NOW,
      updated_at: NOW,
    };
    return structuredClone(this.run);
  }

  async getCoordinatorRun(): Promise<PaperImplementationCoordinatorRunWithSteps> {
    assert.ok(this.run);
    return { run: structuredClone(this.run), steps: structuredClone(this.steps) };
  }

  async advance(): Promise<PaperImplementationCoordinatorRunWithSteps> {
    assert.ok(this.run);
    this.advanceCalls += 1;
    const slotPayload = this.run.slot_request_payloads[
      PAPER_IMPLEMENTATION_EVIDENCE_BOARD_CURATION_SLOT_ID
    ];
    const slot = slotPayload as unknown as Omit<
      RunPaperImplementationEvidenceBoardCurationRuntimeRequest,
      'run_mode' | 'execution_mode'
    >;
    const artifactPayload: PaperImplementationEvidenceBoardCurationArtifact = {
      status: this.outcome === 'gap' ? 'blocked' : 'passed',
      slot_id: PAPER_IMPLEMENTATION_EVIDENCE_BOARD_CURATION_SLOT_ID,
      workflow_type: 'evidence_board_curation',
      curation_mode: 'seed_initial_board_candidates',
      target_ref: slot.target_ref,
      target_motive_ref: slot.target_motive_ref,
      target_core_motive_version_ref: slot.target_core_motive_version_ref,
      target_board_ref: null,
      target_board_hash: null,
      target_assertion_refs: slot.target_assertion_refs,
      preflight_blockers: [],
      role_summary: this.outcome === 'gap' ? null : 'One reviewed source covers the required assertion.',
      role_blocker_codes: [],
      role_warning_codes: [],
      blockers: this.outcome === 'gap' ? ['required_assertion_gap'] : [],
      warnings: [],
      runtime_failure_code: null,
      runtime_control: null,
      reviewed_assertion_refs: slot.target_assertion_refs,
      reviewed_source_locator_refs: slot.source_locator_refs,
      reviewed_citation_candidate_refs: slot.reviewed_citation_candidate_refs,
      reviewed_evidence_refs: slot.evidence_refs,
      reviewed_existing_evidence_binding_refs: [],
      binding_candidate_proposals: this.outcome !== 'gap' ? [{
        candidate_key: 'binding_candidate_t141',
        target_assertion_ref: slot.target_assertion_refs[0]!,
        evidence_ref: slot.evidence_refs[0]!,
        source_locator_refs: slot.source_locator_refs,
        citation_candidate_refs: slot.reviewed_citation_candidate_refs,
        proposed_role: 'supporting_evidence',
        proposed_scope: 'assertion_local',
        proposed_strength: this.outcome === 'weak' ? 'weak' : 'moderate',
        support_state: 'viable_binding',
        challenge_status: 'passed',
        freshness_status: 'fresh',
        interpretation: 'The reviewed source supports the bounded admitted assertion.',
        challenge_check: {
          memo_or_summary_rejected: true,
          locator_quality: 'verified',
          citation_status: 'reviewed',
          scope_match_status: 'matched',
          freshness_status: 'fresh',
          should_downgrade_to_gap: false,
          downgrade_reason_codes: [],
          blocking_reason_codes: [],
        },
        blocker_codes: [],
        warning_codes: [],
        recommended_next_gate: 'motive_evidence_board_review',
      }] : [],
      gap_candidate_proposals: this.outcome === 'gap' ? [{
        gap_key: 'gap_t141',
        target_assertion_ref: slot.target_assertion_refs[0]!,
        gap_kind: 'unsupported_assertion',
        missing_evidence_need: 'A reviewed source must cover the required assertion.',
        source_locator_blockers: [],
        citation_blockers: [],
        freshness_blockers: [],
        recommended_next_gate: 'motive_evidence_board_review',
        blocker_codes: ['required_assertion_gap'],
        warning_codes: [],
      }] : [],
      recommended_disposition: this.outcome === 'gap' ? 'blocked' : 'proceed',
      no_domain_gate_request: true,
      no_queue_side_effect: true,
      no_board_write_side_effect: true,
      no_evidence_binding_side_effect: true,
      no_evidence_transfer_binding_side_effect: true,
      no_citation_candidate_side_effect: true,
      no_trace_repair_queue_side_effect: true,
      role_artifact_refs: [],
      role_artifact_hashes: [],
      admitted_role_artifact_refs: [],
      admitted_role_artifact_hashes: [],
      role_prompt_packet_refs: [],
      role_prompt_packet_hashes: [],
      role_token_budget_gate_result_refs: [],
      role_compression_report_refs: [],
      runtime_identity: {},
      cache_identity: {},
      source_refs: slot.source_refs,
      source_hash_bundle_hash: sha256Text(stableStringify(slot.source_hashes)),
    };
    const artifactHash = sha256Text(stableStringify(artifactPayload));
    this.artifactReader.artifact = {
      implementation_project_id: PROJECT_ID,
      runtime_artifact_id: 'runtime_artifact_curation_t141',
      slot_id: PAPER_IMPLEMENTATION_EVIDENCE_BOARD_CURATION_SLOT_ID,
      artifact_payload: artifactPayload as unknown as Record<string, unknown>,
      artifact_payload_hash: artifactHash,
      final_artifact_hash: artifactHash,
    } as unknown as PaperImplementationRuntimeArtifactEnvelope;
    const step = { runtime_artifact_id: this.artifactReader.artifact.runtime_artifact_id } as
      PaperImplementationCoordinatorRunWithSteps['steps'][number];
    this.steps = [step];
    this.run = {
      ...this.run,
      run_status: 'completed',
      consumed: { steps: 1, provider_calls: 1 },
      updated_at: NOW,
    };
    return this.getCoordinatorRun();
  }
}

async function makeHarness(
  outcome: 'passed' | 'gap' | 'weak' = 'passed',
  options: {
    failFirstBoardWrite?: boolean;
    motiveFreshness?: 'fresh' | 'stale' | 'recheck_required' | 'invalidated';
    evidenceMapVersion?: string;
    mapTransform?: (record: TopicSelectionInitialEvidenceMapCreateRecords) => void;
    snapshotTransform?: (record: ImplementationIntakeSnapshot) => void;
  } = {},
) {
  const projectRepository = new InMemoryPaperImplementationRepository();
  const intakeSnapshot = snapshot();
  options.snapshotTransform?.(intakeSnapshot);
  await projectRepository.createBootstrap({
    implementation_project: project(),
    intake_snapshot: intakeSnapshot,
  });
  const motiveRepository = new InMemoryPaperImplementationMotiveRepository();
  const traceRepository = new InMemoryPaperImplementationTraceRepository();
  const traceKernel = new PaperImplementationTraceKernelService({
    projectRepository,
    traceRepository,
    now: () => NOW,
  });
  const motiveTrace = await traceKernel.ensureTraceManifest(PROJECT_ID, 'trace_manifest_core_t141', {
    target_ref: ref('core_motive_version', VERSION_ID, 'v1'),
    lineage: literatureLineage(),
    created_by: 'system',
  });
  assert.equal(motiveTrace.manifest.trace_status, 'complete');
  const motiveAuthority = admittedMotive(motiveTrace.manifest.trace_manifest_id);
  motiveAuthority.motive_version_state.freshness_status = options.motiveFreshness ?? 'fresh';
  await motiveRepository.createCoreMotiveDraft(motiveAuthority);

  const evidenceMapRepository = new InMemoryTopicSelectionEvidenceMapRepository();
  const evidenceAuthority = evidenceMap();
  if (options.evidenceMapVersion) {
    evidenceAuthority.evidence_map.evidence_map_version = options.evidenceMapVersion;
    for (const unit of evidenceAuthority.evidence_units) {
      unit.evidence_map_version = options.evidenceMapVersion;
    }
  }
  options.mapTransform?.(evidenceAuthority);
  await evidenceMapRepository.createEvidenceMapWithRecords(evidenceAuthority);
  const runtimeRepository = new InMemoryPaperImplementationRuntimeRepository();
  const boardAuthority = new PaperImplementationMotiveEvidenceBoardService({
    projectRepository,
    motiveRepository,
    traceRepository,
    confirmationRepository: new InMemoryPaperImplementationHumanConfirmationRepository(),
    runtimeAdmission: new PaperImplementationRuntimeAdmissionService({
      repository: runtimeRepository,
      now: () => NOW,
    }),
    now: () => NOW,
  });
  let boardWriteCalls = 0;
  let failNextBoardWrite = options.failFirstBoardWrite === true;
  const boardWriter = {
    createMotiveEvidenceBoardVersion: async (
      ...args: Parameters<PaperImplementationMotiveEvidenceBoardService['createMotiveEvidenceBoardVersion']>
    ) => {
      boardWriteCalls += 1;
      if (failNextBoardWrite) {
        failNextBoardWrite = false;
        throw new Error('simulated board-writer interruption');
      }
      return boardAuthority.createMotiveEvidenceBoardVersion(...args);
    },
  };
  const artifactReader = new ArtifactReader();
  const coordinator = new CurationCoordinator(artifactReader, outcome);
  const literatureRepository = new InMemoryLiteratureRepository();
  const service = new PaperImplementationEvidenceBoardHandoffService({
    projectRepository,
    motiveRepository,
    evidenceMapRepository,
    literatureRepository,
    runtimeRepository: artifactReader,
    traceKernel,
    boardWriter,
    coordinator,
  });
  return {
    service,
    projectRepository,
    motiveRepository,
    traceRepository,
    evidenceMapRepository,
    literatureRepository,
    traceKernel,
    boardAuthority,
    coordinator,
    boardWriteCalls: () => boardWriteCalls,
  };
}

test('Evidence Board handoff creates one trace-complete board and replays from owner authority without another LLM run', async () => {
  const harness = await makeHarness();
  const command = { implementation_project_id: PROJECT_ID };

  const first = await harness.service.continue(command);
  assert.equal(first.status, 'created');
  assert.equal(first.semantic_stage, 'evidence_board_ready');
  assert.deepEqual(first.effects.performed, [
    'citation_context',
    'curation_artifact',
    'trace_manifests',
    'evidence_board',
  ]);
  assert.equal(first.semantic_context.source_evidence_count, 1);
  assert.equal(first.semantic_context.board?.binding_count, 1);
  assert.equal(first.next_action.action, 'continue_validation_planning');
  assert.equal(harness.coordinator.createCalls, 1);
  assert.equal(harness.coordinator.advanceCalls, 1);

  const replay = await harness.service.continue(command);
  assert.equal(replay.status, 'resumed');
  assert.deepEqual(replay.effects.performed, []);
  assert.deepEqual(replay.effects.reused, [
    'citation_context',
    'curation_artifact',
    'trace_manifests',
    'evidence_board',
  ]);
  assert.deepEqual(replay.lineage, first.lineage);
  assert.deepEqual(replay.semantic_context, first.semantic_context);
  assert.equal(harness.coordinator.createCalls, 1);
  assert.equal(harness.coordinator.advanceCalls, 1);
  assert.equal((await harness.motiveRepository.listMotiveEvidenceBoards(PROJECT_ID)).length, 1);
  assert.equal((await harness.traceRepository.listCitationCandidates(PROJECT_ID)).length, 1);
  assert.equal((await harness.traceRepository.listTraceManifests(PROJECT_ID)).length, 4);

  const downstream = resolvePaperImplementationScientificContinuationStage({
    implementation_project_id: PROJECT_ID,
    project_lifecycle_status: 'active',
    has_admitted_motive: true,
    coordinator_runs: [{
      coordinator_run_id: first.lineage.coordinator_run_id!,
      lane_id: 'evidence-board-curation',
      run_status: 'completed',
    }],
    active_validation_cycle_count: 0,
    validation_cycle_id: null,
    validation_cycle_status: null,
    experiment: null,
    closure_id: null,
    result_packet_id: null,
    claim_id: null,
    claim_requires_human_confirmation: false,
    dossier_id: null,
    dossier_status: null,
    dossier_trace_status: null,
  });
  assert.equal(downstream.response.blocker?.code, 'VALIDATION_PLANNING_RUN_NOT_STARTED');
  assert.equal(downstream.automatic_action, null);
});

test('Evidence Board handoff resumes a persisted curation artifact after an interrupted board write', async () => {
  const harness = await makeHarness('passed', { failFirstBoardWrite: true });
  const command = { implementation_project_id: PROJECT_ID };

  await assert.rejects(
    harness.service.continue(command),
    /simulated board-writer interruption/,
  );
  assert.equal(harness.coordinator.createCalls, 1);
  assert.equal(harness.coordinator.advanceCalls, 1);
  assert.deepEqual(await harness.motiveRepository.listMotiveEvidenceBoards(PROJECT_ID), []);

  const resumed = await harness.service.continue(command);
  assert.equal(resumed.status, 'created');
  assert.deepEqual(resumed.effects.performed, ['evidence_board']);
  assert.deepEqual(resumed.effects.reused, [
    'citation_context',
    'curation_artifact',
    'trace_manifests',
  ]);
  assert.equal(harness.coordinator.createCalls, 1);
  assert.equal(harness.coordinator.advanceCalls, 1);
  assert.equal(harness.boardWriteCalls(), 2);
  assert.equal((await harness.motiveRepository.listMotiveEvidenceBoards(PROJECT_ID)).length, 1);
  assert.equal((await harness.traceRepository.listTraceManifests(PROJECT_ID)).length, 4);
});

test('R10-P1-2, R17-P1-1 & R18-P1-3: Evidence Board handoff reuses a replacement-retired EvidenceMap ONLY when frozen source provenance is verified against real persisted preprocessing output', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'pi-handoff-r18-'));
  try {
    const seedRealPreprocessedSource = async (
      litRepo: InMemoryLiteratureRepository,
      fileName: string,
      fileBody: string,
      options: { stripPayloadSourceChecksum?: boolean } = {},
    ) => {
      const localPath = path.join(tempRoot, fileName);
      await fs.writeFile(localPath, fileBody, 'utf8');
      const fileChecksum = sha256Text(fileBody);
      await litRepo.createLiterature({
        id: 'literature_record_t141',
        title: 'Bounded Failure Study',
        abstractText: 'Abstract text',
        keyContentDigest: null,
        authors: ['Alice'],
        year: 2025,
        doiNormalized: null,
        arxivId: '2501.00001',
        normalizedTitle: 'bounded failure study',
        titleAuthorsYearHash: 'hash_t141',
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: NOW,
        updatedAt: NOW,
      });
      await litRepo.upsertContentAsset({
        id: 'asset_raw_t141',
        literatureId: 'literature_record_t141',
        assetKind: 'raw_fulltext',
        sourceKind: 'local_path',
        localPath,
        mimeType: 'text/plain',
        checksum: fileChecksum,
        byteSize: Buffer.byteLength(fileBody, 'utf8'),
        rightsClass: 'OA',
        status: 'registered',
        registrationSeq: '1',
        metadata: {},
        createdAt: NOW,
        updatedAt: NOW,
      });
      const artifactRuntime = new LiteratureFlowArtifactRuntime(litRepo, {
        refreshPipelineState: async () => ({
          id: 'ps_t141',
          literatureId: 'literature_record_t141',
          citationComplete: true,
          abstractReady: true,
          keyContentReady: true,
          dedupStatus: 'unique',
          updatedAt: NOW,
        }),
        settingsService: {
          resolveStorageRoot: async (key: string) => {
            const dir = path.join(tempRoot, 'storage', String(key));
            await fs.mkdir(dir, { recursive: true });
            return dir;
          },
        } as never,
      });
      const lit = (await litRepo.findLiteratureById('literature_record_t141'))!;
      const preprocessed = await artifactRuntime.ensureFulltextPreprocessed(lit);
      assert.equal(preprocessed.ready, true);
      if (!preprocessed.ready) throw new Error('expected ready');
      if (options.stripPayloadSourceChecksum) {
        // Simulate an already-persisted pre-R18 PREPROCESSED_TEXT manifest lacking source_asset_checksum
        // so we prove verification succeeds strictly via the document's SOURCE_ASSET_GENERATION diagnostic!
        const art = await litRepo.findPipelineArtifact(
          'literature_record_t141',
          'FULLTEXT_PREPROCESSED',
          'PREPROCESSED_TEXT',
        );
        assert.ok(art);
        const restPayload = { ...art.payload };
        delete restPayload.source_asset_checksum;
        delete restPayload.source_registration_seq;
        await litRepo.upsertPipelineArtifact({ ...art, payload: restPayload });
      }
      await litRepo.upsertPipelineStageState({
        id: 'stage_fp_t141',
        literatureId: 'literature_record_t141',
        stageCode: 'FULLTEXT_PREPROCESSED',
        status: 'SUCCEEDED',
        lastRunId: null,
        detail: {},
        updatedAt: NOW,
      });
      const paragraphs = await litRepo.listFulltextParagraphsByDocumentId(preprocessed.documentId);
      const sections = await litRepo.listFulltextSectionsByDocumentId(preprocessed.documentId);
      assert.ok(paragraphs.length > 0);
      const art = await litRepo.findPipelineArtifact(
        'literature_record_t141',
        'FULLTEXT_PREPROCESSED',
        'PREPROCESSED_TEXT',
      );
      assert.ok(art);
      const chunkArt = await artifactRuntime.ensureChunked('literature_record_t141', art);
      const sectionChunks = (Array.isArray(chunkArt.payload.chunks) ? chunkArt.payload.chunks : []) as Array<{
        chunk_type?: string;
        text?: string;
        content_checksum?: string;
        metadata?: { section_id?: string };
      }>;
      const firstSectionChunk = sectionChunks.find((chunk) => chunk.chunk_type === 'fulltext_section') ?? null;
      return {
        fileChecksum,
        documentId: preprocessed.documentId,
        paragraphId: paragraphs[0]!.paragraphId,
        sectionId: sections[0]?.sectionId ?? null,
        sectionChunkHash: firstSectionChunk?.text ? sha256Text(firstSectionChunk.text) : null,
      };
    };

    // 1. Unpinned unit in a replacement-retired EvidenceMap MUST fail closed (R17-P1-1)
    const unpinnedHarness = await makeHarness('passed');
    const replacementUnpinned = evidenceMap();
    replacementUnpinned.evidence_map.evidence_map_id = 'evidence_map_t141_v2';
    replacementUnpinned.evidence_map.evidence_map_version = 'v2';
    replacementUnpinned.evidence_units[0]!.evidence_unit_id = 'evidence_unit_t141_v2';
    replacementUnpinned.evidence_units[0]!.evidence_map_id = 'evidence_map_t141_v2';
    replacementUnpinned.evidence_units[0]!.evidence_map_version = 'v2';
    await unpinnedHarness.evidenceMapRepository.createEvidenceMapWithRecords(replacementUnpinned);
    const unpinnedBlocked = await unpinnedHarness.service.continue({ implementation_project_id: PROJECT_ID });
    assert.equal(unpinnedBlocked.status, 'blocked');
    assert.equal(unpinnedBlocked.blocker?.code, 'EVIDENCE_BOARD_SOURCE_EVIDENCE_NOT_REVIEWED_OR_FRESH');

    // 2. Pinned unit verified against REAL LiteratureFlowArtifactRuntime preprocessing output
    //    (even when PREPROCESSED_TEXT manifest omits source_asset_checksum and relies on
    //    LiteratureFulltextDocument's SOURCE_ASSET_GENERATION diagnostic) MUST succeed (R18-P1-3)
    const paraText = 'The prior study reports the bounded failure in the admitted setting.';
    const pinnedHarness = await makeHarness('passed');
    const realSeed = await seedRealPreprocessedSource(
      pinnedHarness.literatureRepository,
      'bounded-v1.txt',
      `# Introduction\n\n${paraText}\n`,
      { stripPayloadSourceChecksum: true },
    );
    // Re-create pinned harness with real documentId, paragraphId, and file checksum pinned on the original unit
    const pinnedHarnessReal = await makeHarness('passed', {
      mapTransform: (orig) => {
        orig.evidence_units[0]!.locator.source_ref.version_id = realSeed.fileChecksum;
        orig.evidence_units[0]!.locator.document_ref = ref(
          'fulltext_document',
          realSeed.documentId,
          realSeed.fileChecksum,
        );
        orig.evidence_units[0]!.locator.paragraph_ref = ref(
          'fulltext_paragraph',
          realSeed.paragraphId,
        );
        orig.evidence_units[0]!.locator.quote_hash = sha256Text(paraText);
      },
    });
    // Share the already-seeded real literatureRepository state into pinnedHarnessReal
    const seededAgain = await seedRealPreprocessedSource(
      pinnedHarnessReal.literatureRepository,
      'bounded-v1-real.txt',
      `# Introduction\n\n${paraText}\n`,
      { stripPayloadSourceChecksum: true },
    );
    // Align document_ref with this repository's generated documentId (deterministic per repo run)
    const origUnits = await pinnedHarnessReal.evidenceMapRepository.listEvidenceUnitsByEvidenceMapId(
      'evidence_map_t141',
    );
    origUnits[0]!.locator.locator_type = 'paragraph';
    origUnits[0]!.locator.section_ref = null;
    origUnits[0]!.locator.document_ref = ref('fulltext_document', seededAgain.documentId, seededAgain.fileChecksum);
    origUnits[0]!.locator.paragraph_ref = ref('fulltext_paragraph', seededAgain.paragraphId);

    const replacement = evidenceMap();
    replacement.evidence_map.evidence_map_id = 'evidence_map_t141_v2';
    replacement.evidence_map.evidence_map_version = 'v2';
    replacement.evidence_units[0]!.evidence_unit_id = 'evidence_unit_t141_v2';
    replacement.evidence_units[0]!.evidence_map_id = 'evidence_map_t141_v2';
    replacement.evidence_units[0]!.evidence_map_version = 'v2';
    await pinnedHarnessReal.evidenceMapRepository.createEvidenceMapWithRecords(replacement);

    const retiredOriginal = await pinnedHarnessReal.evidenceMapRepository.findEvidenceMapById('evidence_map_t141');
    assert.equal(retiredOriginal?.status, 'stale');
    assert.equal(retiredOriginal?.freshness_status, 'stale');
    assert.equal(retiredOriginal?.retired_by_evidence_map_id, 'evidence_map_t141_v2');
    assert.deepEqual(retiredOriginal?.stale_reason_codes, ['REPLACED_BY_NEW_EVIDENCE_MAP']);

    const res = await pinnedHarnessReal.service.continue({ implementation_project_id: PROJECT_ID });
    assert.equal(res.status, 'created');
    assert.equal(res.semantic_stage, 'evidence_board_ready');

    // 2b. R19-P2-6: Multi-paragraph fulltext section chunk pinned by Evidence Convergence
    //     (locator_type: 'section', section_ref, quote_hash = sha256(assembled section chunk))
    //     MUST verify cleanly against the assembled section text!
    const multiPara1 = 'First paragraph establishing baseline evidence for bounded convergence.';
    const multiPara2 = 'Second paragraph confirming multi-paragraph section assembly holds under handoff.';
    const sectionSeedHarness = await makeHarness('passed');
    const sectionSeed = await seedRealPreprocessedSource(
      sectionSeedHarness.literatureRepository,
      'bounded-section-v1.txt',
      `# Results\n\n${multiPara1}\n\n${multiPara2}\n`,
      { stripPayloadSourceChecksum: true },
    );
    assert.ok(sectionSeed.sectionId, 'expected persisted fulltext section');
    assert.ok(sectionSeed.sectionChunkHash, 'expected real fulltext_section chunk hash');
    const secUnits = await sectionSeedHarness.evidenceMapRepository.listEvidenceUnitsByEvidenceMapId(
      'evidence_map_t141',
    );
    secUnits[0]!.source_statement = multiPara2;
    secUnits[0]!.locator = {
      ...secUnits[0]!.locator,
      locator_type: 'section',
      locator_ref: ref('fulltext_section', sectionSeed.sectionId!),
      content_ref: ref('fulltext_section', sectionSeed.sectionId!),
      document_ref: ref('fulltext_document', sectionSeed.documentId, sectionSeed.fileChecksum),
      section_ref: ref('fulltext_section', sectionSeed.sectionId!),
      paragraph_ref: null,
      anchor_ref: null,
      source_ref: ref('literature_source', 'literature_source_t141', sectionSeed.fileChecksum),
      quote_hash: sectionSeed.sectionChunkHash!,
    };
    const replacementSec = evidenceMap();
    replacementSec.evidence_map.evidence_map_id = 'evidence_map_t141_v2';
    replacementSec.evidence_map.evidence_map_version = 'v2';
    replacementSec.evidence_units[0]!.evidence_unit_id = 'evidence_unit_t141_v2';
    replacementSec.evidence_units[0]!.evidence_map_id = 'evidence_map_t141_v2';
    replacementSec.evidence_units[0]!.evidence_map_version = 'v2';
    await sectionSeedHarness.evidenceMapRepository.createEvidenceMapWithRecords(replacementSec);
    const secRes = await sectionSeedHarness.service.continue({ implementation_project_id: PROJECT_ID });
    assert.equal(secRes.status, 'created');
    assert.equal(secRes.semantic_stage, 'evidence_board_ready');

    // 2c. R20-P2-3: Re-registering an authoritative PDF (registrationSeq = '2') on a paper that
    //     still has historical unsequenced legacy raw_fulltext assets (registrationSeq = null)
    //     MUST verify cleanly against the re-registered authoritative asset!
    const reRegHarness = await makeHarness('passed');
    await reRegHarness.literatureRepository.upsertContentAsset({
      id: 'asset_legacy_unsequenced_t141',
      literatureId: 'literature_record_t141',
      assetKind: 'raw_fulltext',
      sourceKind: 'local_path',
      localPath: path.join(tempRoot, 'legacy-old.pdf'),
      mimeType: 'application/pdf',
      checksum: sha256Text('legacy unsequenced bytes'),
      byteSize: 24,
      rightsClass: 'OA',
      status: 'registered',
      registrationSeq: null,
      metadata: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    const reRegSeed = await seedRealPreprocessedSource(
      reRegHarness.literatureRepository,
      'bounded-reregistered-v2.txt',
      `# Introduction\n\n${paraText}\n`,
      { stripPayloadSourceChecksum: true },
    );
    const reRegUnits = await reRegHarness.evidenceMapRepository.listEvidenceUnitsByEvidenceMapId(
      'evidence_map_t141',
    );
    reRegUnits[0]!.locator.locator_type = 'paragraph';
    reRegUnits[0]!.locator.section_ref = null;
    reRegUnits[0]!.locator.source_ref.version_id = reRegSeed.fileChecksum;
    reRegUnits[0]!.locator.document_ref = ref('fulltext_document', reRegSeed.documentId, reRegSeed.fileChecksum);
    reRegUnits[0]!.locator.paragraph_ref = ref('fulltext_paragraph', reRegSeed.paragraphId);
    reRegUnits[0]!.locator.quote_hash = sha256Text(paraText);
    const replacementReReg = evidenceMap();
    replacementReReg.evidence_map.evidence_map_id = 'evidence_map_t141_v2';
    replacementReReg.evidence_map.evidence_map_version = 'v2';
    replacementReReg.evidence_units[0]!.evidence_unit_id = 'evidence_unit_t141_v2';
    replacementReReg.evidence_units[0]!.evidence_map_id = 'evidence_map_t141_v2';
    replacementReReg.evidence_units[0]!.evidence_map_version = 'v2';
    await reRegHarness.evidenceMapRepository.createEvidenceMapWithRecords(replacementReReg);
    const reRegRes = await reRegHarness.service.continue({ implementation_project_id: PROJECT_ID });
    assert.equal(reRegRes.status, 'created');
    assert.equal(reRegRes.semantic_stage, 'evidence_board_ready');

    // 3. Pinned unit whose underlying fulltext was later replaced MUST fail closed (R17-P1-1)
    const driftedHarness = await makeHarness('passed', {
      mapTransform: (orig) => {
        orig.evidence_units[0]!.locator.source_ref.version_id = realSeed.fileChecksum; // still pinned to v1!
        orig.evidence_units[0]!.locator.quote_hash = sha256Text(paraText);
      },
    });
    await seedRealPreprocessedSource(
      driftedHarness.literatureRepository,
      'bounded-v2-changed.txt',
      `# Introduction\n\n${paraText} Revised edition.\n`,
    );
    const replacementDrifted = evidenceMap();
    replacementDrifted.evidence_map.evidence_map_id = 'evidence_map_t141_v2';
    replacementDrifted.evidence_map.evidence_map_version = 'v2';
    replacementDrifted.evidence_units[0]!.evidence_unit_id = 'evidence_unit_t141_v2';
    replacementDrifted.evidence_units[0]!.evidence_map_id = 'evidence_map_t141_v2';
    replacementDrifted.evidence_units[0]!.evidence_map_version = 'v2';
    await driftedHarness.evidenceMapRepository.createEvidenceMapWithRecords(replacementDrifted);
    const driftedBlocked = await driftedHarness.service.continue({ implementation_project_id: PROJECT_ID });
    assert.equal(driftedBlocked.status, 'blocked');
    assert.equal(driftedBlocked.blocker?.code, 'EVIDENCE_BOARD_SOURCE_EVIDENCE_NOT_REVIEWED_OR_FRESH');

    // 3b. R22-P1-2: Retired abstract_only EvidenceUnit MUST verify live abstract inputFingerprint
    //     freshness — passes when active source matches resolved profile, fails closed if a
    //     reimported citation replaces the source abstract while leaving ABSTRACT_READY SUCCEEDED
    //     and the old profile intact.
    const abstractOrig = 'Original verified abstract proving bounded retrieval latency on benchmark B.';
    const abstractRevised = 'Revised reimported abstract with materially different experimental findings.';
    const buildRetiredAbstractHarness = async (mutateSourceAfterResolve: boolean) => {
      const h = await makeHarness('passed');
      const lit = await h.literatureRepository.createLiterature({
        id: 'literature_record_t141',
        title: 'Bounded Failure Study',
        abstractText: null,
        keyContentDigest: null,
        authors: ['Alice'],
        year: 2025,
        doiNormalized: null,
        arxivId: '2501.00001',
        normalizedTitle: 'bounded failure study',
        titleAuthorsYearHash: 'hash_t141',
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: NOW,
        updatedAt: NOW,
      });
      await h.literatureRepository.upsertLiteratureSource({
        id: 'literature_source_t141',
        literatureId: lit.id,
        provider: 'arxiv',
        sourceItemId: '2601.14100',
        sourceUrl: 'https://arxiv.org/abs/2601.14100',
        rawPayload: { abstract: abstractOrig },
        fetchedAt: NOW,
      });
      const readiness = new LiteratureAbstractReadinessService(h.literatureRepository);
      const profile = await readiness.resolveAndPersist(
        lit,
        await h.literatureRepository.listSourcesByLiteratureId(lit.id),
      );
      assert.ok(profile.checksum && profile.inputFingerprint);
      await h.literatureRepository.upsertPipelineStageState({
        id: 'stage_abs_t141',
        literatureId: lit.id,
        stageCode: 'ABSTRACT_READY',
        status: 'SUCCEEDED',
        lastRunId: null,
        detail: {},
        updatedAt: NOW,
      });
      await h.literatureRepository.upsertPipelineState({
        id: 'ps_abs_t141',
        literatureId: lit.id,
        citationComplete: true,
        abstractReady: true,
        keyContentReady: false,
        dedupStatus: 'unique',
        updatedAt: NOW,
      });
      const absUnits = await h.evidenceMapRepository.listEvidenceUnitsByEvidenceMapId('evidence_map_t141');
      absUnits[0]!.abstract_only = true;
      absUnits[0]!.source_statement = abstractOrig;
      absUnits[0]!.locator = {
        ...absUnits[0]!.locator,
        locator_type: 'abstract',
        section_ref: null,
        paragraph_ref: null,
        anchor_ref: null,
        document_ref: null,
        content_ref: ref('literature_abstract', profile.id, profile.checksum),
        source_ref: ref('literature_source', 'literature_source_t141', profile.checksum),
        quote_hash: sha256Text(abstractOrig),
      };
      if (mutateSourceAfterResolve) {
        // Reimport replaces source payload abstract WITHOUT rerunning ABSTRACT_READY or updating profile.
        await h.literatureRepository.upsertLiteratureSource({
          id: 'literature_source_t141',
          literatureId: lit.id,
          provider: 'arxiv',
          sourceItemId: '2601.14100',
          sourceUrl: 'https://arxiv.org/abs/2601.14100',
          rawPayload: { abstract: abstractRevised },
          fetchedAt: NOW,
        });
      }
      const repl = evidenceMap();
      repl.evidence_map.evidence_map_id = 'evidence_map_t141_v2';
      repl.evidence_map.evidence_map_version = 'v2';
      repl.evidence_units[0]!.evidence_unit_id = 'evidence_unit_t141_v2';
      repl.evidence_units[0]!.evidence_map_id = 'evidence_map_t141_v2';
      repl.evidence_units[0]!.evidence_map_version = 'v2';
      await h.evidenceMapRepository.createEvidenceMapWithRecords(repl);
      return h.service.continue({ implementation_project_id: PROJECT_ID });
    };
    const freshAbstractRes = await buildRetiredAbstractHarness(false);
    assert.equal(freshAbstractRes.status, 'created');
    assert.equal(freshAbstractRes.semantic_stage, 'evidence_board_ready');
    const staleAbstractRes = await buildRetiredAbstractHarness(true);
    assert.equal(staleAbstractRes.status, 'blocked');
    assert.equal(staleAbstractRes.blocker?.code, 'EVIDENCE_BOARD_SOURCE_EVIDENCE_NOT_REVIEWED_OR_FRESH');

    // 4. By contrast, a map stale due to source invalidation (NOT solely replacement) MUST remain blocked
    const invalidHarness = await makeHarness('passed');
    await seedRealPreprocessedSource(
      invalidHarness.literatureRepository,
      'bounded-v1-invalid.txt',
      `# Introduction\n\n${paraText}\n`,
    );
    await invalidHarness.evidenceMapRepository.updateEvidenceMapFreshness(
      'evidence_map_t141',
      'stale',
      ['SOURCE_ASSET_CHANGED'],
    );
    const replacement2 = evidenceMap();
    replacement2.evidence_map.evidence_map_id = 'evidence_map_t141_v3';
    replacement2.evidence_map.evidence_map_version = 'v3';
    replacement2.evidence_units[0]!.evidence_unit_id = 'evidence_unit_t141_v3';
    replacement2.evidence_units[0]!.evidence_map_id = 'evidence_map_t141_v3';
    replacement2.evidence_units[0]!.evidence_map_version = 'v3';
    await invalidHarness.evidenceMapRepository.createEvidenceMapWithRecords(replacement2);

    const blocked = await invalidHarness.service.continue({ implementation_project_id: PROJECT_ID });
    assert.equal(blocked.status, 'blocked');
    assert.equal(blocked.blocker?.code, 'EVIDENCE_BOARD_SOURCE_EVIDENCE_NOT_REVIEWED_OR_FRESH');

    // 5. R29-P2-1: A replacement promotion whose frozen selected_evidence_refs contains ONLY a
    //    current EvidenceUnit must succeed even when merged snapshot.source_refs also carries a
    //    retired/unpinned audit-only EvidenceUnit from a reopen condition!
    const currentSelectedRef = ref('evidence_unit', 'evidence_unit_t141_v2', 'v2');
    const retiredAuditOnlyRef = ref('evidence_unit', 'evidence_unit_t141', 'v1');
    const auditOnlyHarness = await makeHarness('passed', {
      snapshotTransform: (snap) => {
        snap.source_refs = [
          ref('topic_package', 'topic_package_t141'),
          currentSelectedRef,
          retiredAuditOnlyRef,
        ];
        (snap as unknown as { source_handoff: unknown }).source_handoff = {
          ...(snap.source_handoff ?? {}),
          source_promotion_handoff: {
            ...(snap.source_handoff?.source_promotion_handoff ?? {}),
            promotion_commitment_profile: {
              ...(snap.source_handoff?.source_promotion_handoff?.promotion_commitment_profile ?? {}),
              scope: {
                source_snapshot_excerpt: {
                  selected_evidence_refs: [currentSelectedRef],
                },
              },
            },
          },
        };
      },
    });
    const currentReplacementMap = evidenceMap();
    currentReplacementMap.evidence_map.evidence_map_id = 'evidence_map_t141_v2';
    currentReplacementMap.evidence_map.evidence_map_version = 'v2';
    currentReplacementMap.evidence_units[0]!.evidence_unit_id = 'evidence_unit_t141_v2';
    currentReplacementMap.evidence_units[0]!.evidence_map_id = 'evidence_map_t141_v2';
    currentReplacementMap.evidence_units[0]!.evidence_map_version = 'v2';
    await auditOnlyHarness.evidenceMapRepository.createEvidenceMapWithRecords(currentReplacementMap);
    const auditRes = await auditOnlyHarness.service.continue({ implementation_project_id: PROJECT_ID });
    assert.equal(auditRes.status, 'created');
    assert.equal(auditRes.semantic_stage, 'evidence_board_ready');
    assert.equal(auditRes.semantic_context.source_evidence_count, 1);

    // 6. R47-P2-1: Explicit `/stale` with empty `stale_reason_codes` on an already-replaced map
    //    records EXPLICIT_STALE_AFTER_REPLACEMENT while preserving retirement lineage and MUST block handoff.
    const explicitStaleHarness = await makeHarness('passed');
    const explicitSeeded = await seedRealPreprocessedSource(
      explicitStaleHarness.literatureRepository,
      'bounded-v1-explicit-stale.txt',
      `# Introduction\n\n${paraText}\n`,
    );
    const explicitOrigUnits =
      await explicitStaleHarness.evidenceMapRepository.listEvidenceUnitsByEvidenceMapId('evidence_map_t141');
    explicitOrigUnits[0]!.locator = {
      ...explicitOrigUnits[0]!.locator,
      locator_type: 'paragraph',
      section_ref: null,
      document_ref: ref('fulltext_document', explicitSeeded.documentId, explicitSeeded.fileChecksum),
      paragraph_ref: ref('fulltext_paragraph', explicitSeeded.paragraphId),
      quote_hash: sha256Text(paraText),
    };
    const replExplicit = evidenceMap();
    replExplicit.evidence_map.evidence_map_id = 'evidence_map_t141_v2';
    replExplicit.evidence_map.evidence_map_version = 'v2';
    replExplicit.evidence_units[0]!.evidence_unit_id = 'evidence_unit_t141_v2';
    replExplicit.evidence_units[0]!.evidence_map_id = 'evidence_map_t141_v2';
    replExplicit.evidence_units[0]!.evidence_map_version = 'v2';
    await explicitStaleHarness.evidenceMapRepository.createEvidenceMapWithRecords(replExplicit);
    const invalidatedRetired =
      await explicitStaleHarness.evidenceMapRepository.updateEvidenceMapFreshness(
        'evidence_map_t141',
        'stale',
        [],
      );
    assert.equal(invalidatedRetired.retired_by_evidence_map_id, 'evidence_map_t141_v2');
    assert.ok(invalidatedRetired.stale_reason_codes.includes('REPLACED_BY_NEW_EVIDENCE_MAP'));
    assert.ok(invalidatedRetired.stale_reason_codes.includes('EXPLICIT_STALE_AFTER_REPLACEMENT'));
    const explicitStaleBlocked = await explicitStaleHarness.service.continue({
      implementation_project_id: PROJECT_ID,
    });
    assert.equal(explicitStaleBlocked.status, 'blocked');
    assert.equal(
      explicitStaleBlocked.blocker?.code,
      'EVIDENCE_BOARD_SOURCE_EVIDENCE_NOT_REVIEWED_OR_FRESH',
    );

    // 7. R47-P2-2: Native convergence supersession (`freshness_status: 'superseded'`,
    //    `successor_evidence_map_ref`, `MATERIAL_EVIDENCE_SUCCESSOR_PUBLISHED`) preserves frozen
    //    verified evidence on an already-promoted paper, while explicit `/stale` still blocks it.
    const convHarness = await makeHarness('passed');
    const convSeeded = await seedRealPreprocessedSource(
      convHarness.literatureRepository,
      'bounded-v1-conv.txt',
      `# Introduction\n\n${paraText}\n`,
    );
    const convOrigUnits =
      await convHarness.evidenceMapRepository.listEvidenceUnitsByEvidenceMapId('evidence_map_t141');
    convOrigUnits[0]!.locator = {
      ...convOrigUnits[0]!.locator,
      locator_type: 'paragraph',
      section_ref: null,
      document_ref: ref('fulltext_document', convSeeded.documentId, convSeeded.fileChecksum),
      paragraph_ref: ref('fulltext_paragraph', convSeeded.paragraphId),
      quote_hash: sha256Text(paraText),
    };
    const convDeltaRef = ref('evidence_delta', 'delta_r47_1', 'v1');
    const convBase = evidenceMap();
    const convSuccessor = {
      ...convBase,
      evidence_map: {
        ...convBase.evidence_map,
        evidence_map_id: 'evidence_map_t141_conv2',
        evidence_map_version: 'v2',
        predecessor_evidence_map_ref: ref('evidence_map', 'evidence_map_t141', 'v1'),
        material_evidence_delta_ref: convDeltaRef,
      },
      evidence_units: convBase.evidence_units.map((u) => ({
        ...u,
        evidence_unit_id: 'evidence_unit_t141_conv2',
        evidence_map_id: 'evidence_map_t141_conv2',
        evidence_map_version: 'v2',
      })),
    };
    await convHarness.evidenceMapRepository.publishEvidenceMapSuccessorWithRecords({
      expected_predecessor_id: 'evidence_map_t141',
      expected_lineage_revision: 0,
      material_evidence_delta_ref: convDeltaRef,
      successor_records: convSuccessor,
    });
    const convPred = await convHarness.evidenceMapRepository.findEvidenceMapById('evidence_map_t141');
    assert.equal(convPred?.freshness_status, 'superseded');
    assert.equal(convPred?.successor_evidence_map_ref?.ref_id, 'evidence_map_t141_conv2');
    const convRes = await convHarness.service.continue({ implementation_project_id: PROJECT_ID });
    assert.equal(convRes.status, 'created');
    assert.equal(convRes.semantic_stage, 'evidence_board_ready');

    // 8. R47-P2-3: Unchanged pre-migration legacy abstract marked STALE
    //    (`LEGACY_ABSTRACT_FINGERPRINT_UNVERIFIED`, `inputFingerprint: null`, `abstractReady: false`)
    //    passes frozen handoff when live source/text & timestamps are unchanged, and fails closed
    //    when the source was re-fetched after map admission.
    const runLegacyAbstractCase = async (refetchAfterCutoff: boolean) => {
      const h = await makeHarness('passed');
      const lit = await h.literatureRepository.createLiterature({
        id: 'literature_record_t141',
        title: 'Legacy Abstract Study',
        abstractText: null,
        keyContentDigest: null,
        authors: ['Alice'],
        year: 2025,
        doiNormalized: null,
        arxivId: '2501.00001',
        normalizedTitle: 'legacy abstract study',
        titleAuthorsYearHash: 'hash_legacy_t141',
        rightsClass: 'OA',
        tags: [],
        activeEmbeddingVersionId: null,
        createdAt: NOW,
        updatedAt: NOW,
      });
      await h.literatureRepository.upsertLiteratureSource({
        id: 'literature_source_t141',
        literatureId: lit.id,
        provider: 'arxiv',
        sourceItemId: '2601.14199',
        sourceUrl: 'https://arxiv.org/abs/2601.14199',
        rawPayload: { abstract: abstractOrig },
        fetchedAt: refetchAfterCutoff ? '2026-10-05T00:00:00.000Z' : NOW,
      });
      const readiness = new LiteratureAbstractReadinessService(h.literatureRepository);
      const profile = await readiness.resolveAndPersist(
        lit,
        await h.literatureRepository.listSourcesByLiteratureId(lit.id),
      );
      // Simulate upgrade migration state: inputFingerprint = null, contentChangedAt = null,
      // ABSTRACT_READY = STALE (LEGACY_ABSTRACT_FINGERPRINT_UNVERIFIED), abstractReady = false.
      await h.literatureRepository.upsertAbstractProfile({
        ...profile,
        inputFingerprint: null,
        contentChangedAt: null,
      });
      await h.literatureRepository.upsertPipelineStageState({
        id: 'stage_abs_legacy_t141',
        literatureId: lit.id,
        stageCode: 'ABSTRACT_READY',
        status: 'STALE',
        lastRunId: null,
        detail: { reason_code: 'LEGACY_ABSTRACT_FINGERPRINT_UNVERIFIED' },
        updatedAt: NOW,
      });
      await h.literatureRepository.upsertPipelineState({
        id: 'ps_abs_legacy_t141',
        literatureId: lit.id,
        citationComplete: true,
        abstractReady: false,
        keyContentReady: false,
        dedupStatus: 'unique',
        updatedAt: NOW,
      });
      const absUnits = await h.evidenceMapRepository.listEvidenceUnitsByEvidenceMapId('evidence_map_t141');
      absUnits[0]!.abstract_only = true;
      absUnits[0]!.source_statement = abstractOrig;
      absUnits[0]!.locator = {
        ...absUnits[0]!.locator,
        locator_type: 'abstract',
        section_ref: null,
        paragraph_ref: null,
        anchor_ref: null,
        document_ref: null,
        content_ref: ref('literature_abstract', profile.id),
        source_ref: ref('literature_source', 'literature_source_t141'),
        quote_hash: null,
      };
      const repl = evidenceMap();
      repl.evidence_map.evidence_map_id = 'evidence_map_t141_v2';
      repl.evidence_map.evidence_map_version = 'v2';
      repl.evidence_units[0]!.evidence_unit_id = 'evidence_unit_t141_v2';
      repl.evidence_units[0]!.evidence_map_id = 'evidence_map_t141_v2';
      repl.evidence_units[0]!.evidence_map_version = 'v2';
      await h.evidenceMapRepository.createEvidenceMapWithRecords(repl);
      return h.service.continue({ implementation_project_id: PROJECT_ID });
    };
    const unchangedLegacyRes = await runLegacyAbstractCase(false);
    assert.equal(unchangedLegacyRes.status, 'created');
    assert.equal(unchangedLegacyRes.semantic_stage, 'evidence_board_ready');
    const refetchedLegacyRes = await runLegacyAbstractCase(true);
    assert.equal(refetchedLegacyRes.status, 'blocked');
    assert.equal(
      refetchedLegacyRes.blocker?.code,
      'EVIDENCE_BOARD_SOURCE_EVIDENCE_NOT_REVIEWED_OR_FRESH',
    );
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});

test('EvidenceBoard handoff resolves versionless evidence_unit refs from v1a-v1c while still rejecting explicit version mismatches', async () => {
  const versionless = await makeHarness('passed', {
    evidenceMapVersion: 'v3',
    snapshotTransform: (snap) => {
      snap.source_refs = snap.source_refs.map((item) =>
        item.ref_type === 'evidence_unit' ? { ...item, version_id: null } : item,
      );
    },
  });
  const ok = await versionless.service.continue({ implementation_project_id: PROJECT_ID });
  assert.equal(ok.status, 'created');
  assert.equal(ok.semantic_stage, 'evidence_board_ready');

  const mismatched = await makeHarness('passed', {
    evidenceMapVersion: 'v3',
    snapshotTransform: (snap) => {
      snap.source_refs = snap.source_refs.map((item) =>
        item.ref_type === 'evidence_unit' ? { ...item, version_id: 'v1' } : item,
      );
    },
  });
  const blocked = await mismatched.service.continue({ implementation_project_id: PROJECT_ID });
  assert.equal(blocked.status, 'blocked');
  assert.equal(blocked.blocker?.code, 'EVIDENCE_BOARD_SOURCE_EVIDENCE_UNRESOLVED');

  // Verify source_context_packets covered_citation_candidate_refs align with request citation_candidate_refs (no stray version_id drift).
  assert.ok(ok.lineage.coordinator_run_id);
  const createdRun = await versionless.coordinator.getCoordinatorRun();
  const createdReq = createdRun.run.slot_request_payloads?.[
    'evidence_board_curation.binding_gap_candidates'
  ] as {
    citation_candidate_refs?: Array<{ ref_type: string; ref_id: string; title_card_id?: string | null; version_id?: string | null }>;
    source_context_packets?: Array<{
      covered_citation_candidate_refs?: Array<{ ref_type: string; ref_id: string; title_card_id?: string | null; version_id?: string | null }>;
    }>;
  } | undefined;
  assert.ok(createdReq?.citation_candidate_refs?.length);
  const key = (r: { ref_type: string; ref_id: string; title_card_id?: string | null; version_id?: string | null }) =>
    [r.ref_type, r.ref_id, r.title_card_id ?? '', r.version_id ?? ''].join(':');
  const allowed = new Set(createdReq.citation_candidate_refs.map(key));
  for (const packet of createdReq.source_context_packets ?? []) {
    for (const refItem of packet.covered_citation_candidate_refs ?? []) {
      assert.equal(allowed.has(key(refItem)), true, 'covered_citation_candidate_refs must match citation_candidate_refs refKey');
    }
  }
});
