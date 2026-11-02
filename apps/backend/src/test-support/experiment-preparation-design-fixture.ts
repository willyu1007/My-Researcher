import { hashExperimentPreparation, type ExperimentPreparationIntent } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_PROFILE_ID, PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_ROLE_SLOT_ID,
  type PaperImplementationExperimentWorkOrderDraftCandidate } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import { PrismaPaperImplementationRuntimeRepository } from '../repositories/prisma/prisma-paper-implementation-runtime-repository.js';
import { PrismaPaperImplementationRepository } from '../repositories/prisma/prisma-paper-implementation-repository.js';
import { PaperImplementationRuntimeAdmissionService } from '../services/paper-implementation-runtime-admission-service.js';
import { PaperImplementationExperimentPlanningRuntimeService } from '../services/paper-implementation-experiment-planning-runtime-service.js';
import { TopicSelectionAgentOrchestratorService } from '../services/topic-selection-agent-orchestrator-service.js';

/** Controlled design output exercises native runtime admission; it is never scientific evidence. */
export async function seedPreparationDesign(prisma: PrismaClient, project: string, cycle: string, intent: ExperimentPreparationIntent) {
  const candidates = [experimentDraftCandidate('exploratory', false), experimentDraftCandidate('confirmatory', true)];
  for (const candidate of candidates) {
    candidate.work_order_draft_request.validation_cycle_id = cycle;
    candidate.work_order_draft_request.assertion_refs = intent.assertion_refs;
  }
  const runtime = new PaperImplementationExperimentPlanningRuntimeService({
    projectRepository: new PrismaPaperImplementationRepository(prisma),
    runtimeAdmission: new PaperImplementationRuntimeAdmissionService({ repository: new PrismaPaperImplementationRuntimeRepository(prisma) }),
    agentOrchestrator: new TopicSelectionAgentOrchestratorService({ llmGateway: {
      async createStructuredOutput() { throw new Error('This source test must never call a provider.'); },
    } }),
  });
  const result = await runtime.runExperimentDesign(project, { run_id: `preparation-design-${randomUUID()}`, run_mode: 'mock',
    execution_mode: 'mocked_llm', model_profile_id: PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_PROFILE_ID, model_option_id: null,
    target_ref: ref('validation_cycle', cycle), target_version_id: 'v1', input_snapshot_ref: ref('implementation_input_snapshot', cycle),
    input_snapshot_hash: hash('input'), source_refs: intent.assertion_refs, source_hashes: [hash('source')],
    mocked_role_outputs: { [PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_ROLE_SLOT_ID]: {
      role_slot_id: PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_ROLE_SLOT_ID, role_status: 'passed', summary: 'Controlled bounded plan',
      cited_source_refs: intent.assertion_refs, blocker_codes: [], warning_codes: [], work_order_draft_candidates: candidates,
    } },
  });
  if (result.final_admission_record?.admission_status !== 'admitted' || !result.final_runtime_artifact?.final_artifact_hash) throw new Error('Native design fixture was not admitted.');
  return { kind: 'admitted_experiment_design' as const, runtime_artifact_id: result.final_runtime_artifact.runtime_artifact_id,
    artifact_hash: result.final_runtime_artifact.final_artifact_hash, candidate_id: 'exploratory' };
}
function ref(ref_type: string, ref_id: string) { return { ref_type, ref_id }; }
function hash(value: unknown) { return hashExperimentPreparation(value).slice(7); }

function experimentDraftCandidate(
  candidateId: string,
  confirmatoryMarker: boolean,
): PaperImplementationExperimentWorkOrderDraftCandidate {
  return {
    candidate_id: candidateId,
    run_type: confirmatoryMarker ? 'confirmatory' : 'exploratory',
    plan_summary: `${candidateId} proposes a bounded experiment plan.`,
    route_refs: [ref('technical_route_candidate', 'route_candidate_001')],
    feasibility_probe_refs: [ref('feasibility_probe', 'feasibility_probe_001')],
    primary_metric_refs: [ref('metric', 'metric_001')],
    secondary_metric_refs: [ref('metric', 'metric_secondary_001')],
    dataset_version_refs: [ref('dataset_version', 'dataset_version_001')],
    baseline_version_refs: [ref('baseline_version', 'baseline_version_001')],
    code_version_refs: [ref('code_version', 'code_version_001')],
    config_refs: [ref('config_snapshot', 'config_snapshot_001')],
    run_policy_ref: ref('run_policy', 'run_policy_001'),
    budget_ref: ref('validation_budget', 'budget_001'),
    stop_condition_refs: [ref('stop_condition', 'stop_condition_001')],
    estimated_cost_class: confirmatoryMarker ? 'high' : 'medium',
    confirmatory_marker: confirmatoryMarker,
    work_order_draft_request: workOrderDraftRequest(candidateId, confirmatoryMarker),
  };
}

function workOrderDraftRequest(
  candidateId: string,
  confirmatoryMarker: boolean,
): PaperImplementationExperimentWorkOrderDraftCandidate['work_order_draft_request'] {
  return {
    work_order_id: `${candidateId}_work_order_draft`,
    validation_cycle_id: 'validation_cycle_001',
    experiment_plan_light_id: `experiment_plan_${candidateId}`,
    run_type: confirmatoryMarker ? 'confirmatory' : 'exploratory',
    run_policy: {
      run_policy_id: `run_policy_${candidateId}`,
      retry_budget: 1,
      compute_limit_ref: ref('compute_limit', `compute_limit_${candidateId}`),
      stop_condition_refs: [ref('stop_condition', 'stop_condition_001')],
      allowed_mutation_refs: [],
      autotune_policy: 'disabled',
    },
    experiment_bridge: {
      run_recipe_ref: ref('run_recipe', `run_recipe_${candidateId}`),
      run_recipe_hash: hash(`run_recipe_${candidateId}`),
      version_lock_hash: hash(`version_lock_${candidateId}`),
      config_snapshot_hash: hash(`config_snapshot_${candidateId}`),
      materialization_result_ref: null,
      materialization_result_hash: null,
      training_task_spec_ref: null,
      training_task_spec_hash: null,
      external_job_ref: null,
      external_job_hash: null,
      result_validation_policy_ref: null,
    },
    motive_refs: [],
    assertion_refs: [],
    dataset_version_refs: [ref('dataset_version', 'dataset_version_001')],
    baseline_version_refs: [ref('baseline_version', 'baseline_version_001')],
    code_version_refs: [ref('code_version', 'code_version_001')],
    config_refs: [ref('config_snapshot', 'config_snapshot_001')],
    trace_manifest_id: `trace_manifest_${candidateId}`,
    policy_version_id: 'policy_v1',
    created_by: 'system',
  };
}
