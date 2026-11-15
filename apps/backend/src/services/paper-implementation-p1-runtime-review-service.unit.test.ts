import assert from 'node:assert/strict';
import test from 'node:test';
import { Ajv } from 'ajv';
import type { N7DeferredMapping } from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';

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
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';

import type {
  ImplementationProject,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-contracts';

import { InMemoryPaperImplementationRepository } from '../repositories/in-memory-paper-implementation-repository.js';
import { InMemoryPaperImplementationRuntimeRepository } from '../repositories/in-memory-paper-implementation-runtime-repository.js';
import { PaperImplementationRuntimeAdmissionService } from './paper-implementation-runtime-admission-service.js';
import { PaperImplementationP1RuntimeReviewService } from './paper-implementation-p1-runtime-review-service.js';
import { assertOpenAiStructuredOutputSchemaEncodable } from './llm-gateway.js';
import {
  buildClaimCandidateProposal,
  buildDossierReadinessProposal,
} from './paper-implementation-p1-proposal-test-fixtures.js';
import type {
  TopicSelectionAgentInvocationResult,
} from './topic-selection-agent-orchestrator-service.js';
import {
  sha256Text,
  stableStringify,
} from './literature-content-processing-utils.js';

const PROJECT_ID = 'implementation_project_p1_runtime_001';
const TITLE_CARD_ID = 'title_card_p1_runtime_001';
const NOW = '2026-06-03T11:30:00.000Z';

class StubP1AgentOrchestrator {
  readonly calls: Array<{
    node_id: string;
    execution_mode: string;
    run_mode: string;
    feature_id?: string | null;
    messages: Array<{ role: 'system' | 'user'; content: string }>;
    runtime_token_budget?: unknown;
    debate_extension?: unknown;
  }> = [];

  async invokeStructuredOutput<T>(
    input: {
      node_id: string;
      execution_mode: string;
      run_mode: string;
      feature_id?: string | null;
      messages: Array<{ role: 'system' | 'user'; content: string }>;
      runtime_token_budget?: unknown;
      debate_extension?: unknown;
    },
  ): Promise<TopicSelectionAgentInvocationResult<T>> {
    this.calls.push(input);
    const output = roleOutput(input.node_id);
    return invocationResult(output as T, input.node_id, input.execution_mode);
  }
}

test('P1 runtime review records claim-boundary role artifacts and admits final artifact', async () => {
  const { service, repository, orchestrator } = serviceFixture();
  const result = await service.runClaimBoundaryDebate(PROJECT_ID, providerRequest('claim'));

  assert.equal(result.status, 'passed');
  assert.equal(result.slot_id, PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID);
  assert.equal(result.workflow_type, 'claim_boundary_review');
  assert.equal(result.provider_call_count, 3);
  assert.equal(orchestrator.calls.length, 3);
  assert.deepEqual(orchestrator.calls.map((call) => call.node_id), [
    ...PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_REVIEW_ROLE_SLOT_IDS,
  ]);
  assert.equal(orchestrator.calls.every((call) => call.feature_id === 'paper_implementation'), true);
  assert.equal(orchestrator.calls.every((call) => call.runtime_token_budget), true);
  assert.equal(orchestrator.calls.every((call) => call.debate_extension), true);
  assert.match(orchestrator.calls[0]?.messages[1]?.content ?? '', /"source_hash_bundle_hash"/);
  assert.equal(result.runtime_artifacts.length, 4);
  assert.equal(result.admission_records.length, 4);
  assert.equal(result.final_runtime_artifact?.artifact_scope, 'final');
  assert.equal(result.final_admission_record?.admission_status, 'admitted');
  assert.equal(result.final_runtime_artifact?.artifact_payload.domain_gate_request !== undefined, true);
  assert.equal(result.operational_telemetry.provider_call_count, 3);
  assert.equal(result.operational_telemetry.role_provider_call_count, 3);
  assert.equal(result.operational_telemetry.final_provider_call_count, 3);
  assert.equal(result.operational_telemetry.provider_call_count_consistent, true);
  assert.equal(result.operational_telemetry.runtime_artifact_count, 4);
  assert.equal(result.operational_telemetry.role_artifact_count, 3);
  assert.equal(result.operational_telemetry.final_artifact_count, 1);
  assert.equal(result.operational_telemetry.rejected_admission_count, 0);
  assert.equal(result.operational_telemetry.response_reuse_status_counts.miss, 4);

  const storedArtifacts = await repository.listRuntimeArtifacts(PROJECT_ID, {
    slot_id: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID,
  });
  assert.equal(storedArtifacts.length, 4);
  assert.deepEqual(
    storedArtifacts.filter((artifact) => artifact.artifact_scope === 'role').map((artifact) => artifact.role_slot_id),
    [...PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_REVIEW_ROLE_SLOT_IDS],
  );
  assert.equal(storedArtifacts.every((artifact) => artifact.retrieval_packet_ref === null), true);
  assert.equal(storedArtifacts.every((artifact) => artifact.retrieval_packet_hash === null), true);
  assert.equal(stableStringify(result).includes('raw_provider_response'), false);
  assert.equal(stableStringify(result).includes('rendered_prompt_text'), false);
});

test('P1 runtime review records dossier-readiness role artifacts and final scenario payload', async () => {
  const { service, orchestrator } = serviceFixture();
  const result = await service.runDossierReadinessAudit(PROJECT_ID, providerRequest('dossier'));

  assert.equal(result.status, 'passed');
  assert.equal(result.slot_id, PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID);
  assert.equal(result.workflow_type, 'dossier_readiness_prep');
  assert.equal(result.provider_call_count, 3);
  assert.deepEqual(orchestrator.calls.map((call) => call.node_id), [
    ...PAPER_IMPLEMENTATION_DOSSIER_READINESS_REVIEW_ROLE_SLOT_IDS,
  ]);
  assert.equal(result.final_runtime_artifact?.artifact_payload.scenario_outputs instanceof Array, true);
  assert.equal(
    (result.final_runtime_artifact?.artifact_payload.scenario_outputs as unknown[] | undefined)?.length,
    1,
  );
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

function serviceFixture(project: ImplementationProject | null = implementationProjectFixture()) {
  const repository = new InMemoryPaperImplementationRuntimeRepository();
  let sequence = 0;
  const idFactory = (prefix: string) => `${prefix}_${++sequence}`;
  const runtimeAdmission = new PaperImplementationRuntimeAdmissionService({
    repository,
    idFactory,
    now: () => NOW,
  });
  const orchestrator = new StubP1AgentOrchestrator();
  const service = new PaperImplementationP1RuntimeReviewService({
    projectRepository: projectRepositoryFixture(project),
    runtimeAdmission,
    agentOrchestrator: orchestrator,
    idFactory,
    now: () => NOW,
  });
  return { service, repository, orchestrator };
}

function providerRequest(kind: 'claim' | 'dossier'): RunPaperImplementationP1RuntimeReviewRequest {
  const claim = kind === 'claim';
  return {
    run_id: claim ? 'claim_boundary_run_001' : 'dossier_readiness_run_001',
    run_mode: 'product',
    execution_mode: 'provider_llm',
    model_profile_id: claim
      ? PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID
      : PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
    model_option_id: claim
      ? `${PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID}.openai-balanced`
      : `${PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID}.openai-balanced`,
    target_ref: claim
      ? ref('result_interpretation_packet', 'result_packet_001')
      : ref('implementation_dossier', 'dossier_001'),
    target_version_id: 'v1',
    input_snapshot_ref: ref('implementation_input_snapshot', 'input_snapshot_001'),
    input_snapshot_hash: hash('input-snapshot'),
    // T-124 G4.6 structural context: every id the service assembles into the
    // Create*Request is a declared source ref (never LLM-transcribed).
    source_refs: claim
      ? [
        ref('result_interpretation_packet', 'result_packet_001'),
        ref('claim_trace_packet', 'claim_trace_packet_001'),
        ref('claim_candidate', 'claim_candidate_001'),
        ref('trace_manifest', 'trace_manifest_claim_001'),
        ref('human_confirmation_record', 'human_confirmation_001'),
        ref('run_evidence_unit', 'run_evidence_unit_001'),
      ]
      : [
        ref('claim_candidate', 'claim_candidate_001'),
        ref('claim_trace_packet', 'claim_trace_packet_001'),
        ref('result_interpretation_packet', 'result_packet_001'),
        ref('trace_manifest', 'trace_manifest_dossier_001'),
        ref('gate_result', 'gate_result_dossier_001'),
      ],
    source_hashes: claim
      ? [
        hash('result-packet'),
        hash('claim-trace-packet'),
        hash('claim-candidate'),
        hash('trace-manifest-claim'),
        hash('human-confirmation'),
        hash('run-evidence'),
      ]
      : [
        hash('claim-candidate'),
        hash('claim-trace-packet'),
        hash('result-packet'),
        hash('trace-manifest-dossier'),
        hash('gate-result'),
      ],
    preflight_blocker_codes: [],
  };
}

function roleOutput(nodeId: string): PaperImplementationP1RuntimeReviewRoleOutput {
  const final = nodeId.endsWith('final');
  const claim = nodeId.startsWith('claim_boundary_review');
  return {
    role_slot_id: nodeId as PaperImplementationP1RuntimeReviewRoleOutput['role_slot_id'],
    role_status: 'passed',
    summary: `P1 role ${nodeId} passed.`,
    cited_source_refs: claim
      ? [ref('result_interpretation_packet', 'result_packet_001')]
      : [ref('claim_candidate', 'claim_candidate_001')],
    blocker_codes: [],
    warning_codes: [],
    // T-124 G4.6: the final adjudicator proposes typed SEMANTIC content only;
    // the service assembles the Create*Request from the request context.
    claim_proposal: final && claim ? claimProposal() : null,
    dossier_proposal: final && !claim ? dossierProposal() : null,
    scenario_outputs: final && !claim
      ? [{ scenario_id: 'ready_for_writing', disposition: 'preferred' }]
      : [],
  };
}

/** The claim adjudicator's typed semantic proposal (assembly input). */
function claimProposal(): NonNullable<PaperImplementationP1RuntimeReviewRoleOutput['claim_proposal']> {
  return buildClaimCandidateProposal({
    claim_statement: 'Bounded parity claim within the probed scale and committed task set.',
    support_refs: [ref('run_evidence_unit', 'run_evidence_unit_001')],
    scope: {
      population_scope: 'RoBERTa-base class Transformer language model.',
      method_scope: 'Low-rank adaptation r=8 vs reproduced full fine-tuning.',
      dataset_scope: 'Committed GLUE subset.',
      metric_scope: 'Per-task primary metric, trainable parameter count, inference latency.',
      negative_scope_notes: [],
      excluded_scope_notes: ['No claim of superiority over other adaptation methods.'],
    },
    forbidden_overclaims: ['universal superiority over all adaptation methods on all tasks'],
  });
}

/** The dossier adjudicator's typed semantic proposal (assembly input). */
function dossierProposal(): NonNullable<PaperImplementationP1RuntimeReviewRoleOutput['dossier_proposal']> {
  return buildDossierReadinessProposal({
    experiment_limitations: ['Results are at the probed scale on the committed tasks only.'],
    admitted_claim_refs: [ref('claim_candidate', 'claim_candidate_001')],
    forbidden_overclaims: ['universal superiority over all adaptation methods on all tasks'],
    readiness_notes: ['Single confirmatory run set; nothing outstanding for N7 reconciliation.'],
  });
}

function invocationResult<T>(
  output: T,
  nodeId: string,
  executionMode: string,
): TopicSelectionAgentInvocationResult<T> {
  const provider = executionMode === 'provider_llm';
  const promptPacketHash = hash(`prompt:${nodeId}`);
  const outputHash = hash(output);
  const provenance = {
    workflow_run_id: 'p1_runtime_run_001',
    node_id: nodeId,
    node_attempt_id: `${nodeId}.attempt-0`,
    invocation_attempt_id: `${nodeId}.call-1`,
    execution_mode: executionMode,
    executor_kind: 'multi_agent_debate',
    source_kind: provider ? 'provider_response' : 'mock_fixture',
    non_provider: !provider,
    run_mode: provider ? 'product' : 'acceptance',
    profile_id: nodeId.startsWith('claim_boundary_review')
      ? PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID
      : PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
    profile_version: 'v1',
    profile_hash: hash('profile'),
    model_option_id: provider ? 'openai-balanced' : null,
    normalized_params_hash: provider ? hash('normalized-params') : null,
    capability_degraded: false,
    capability_degrade_reason: null,
    output_contract: 'PaperImplementationP1RuntimeReviewRoleArtifact@v1',
    prompt_template_id: nodeId.startsWith('claim_boundary_review')
      ? 'paper-implementation-claim-boundary-debate'
      : 'paper-implementation-dossier-readiness-audit',
    prompt_template_version: 'v1',
    schema_name: 'paper_implementation_p1_runtime_review_role_output',
    prompt_packet_hash: promptPacketHash,
    prompt_packet_cache_status: 'miss',
    prompt_packet_cache_result_ref: ref('runtime_prompt_packet_cache_result', `prompt-cache:${nodeId}`),
    prompt_packet_cache_result_hash: hash('prompt-cache-result'),
    response_hash: outputHash,
    structured_output_hash: outputHash,
    cache_status: 'not_applicable',
    response_reuse_ref: null,
    telemetry: provider ? telemetry() : null,
  };
  return {
    schema_version: 'v1',
    node_id: nodeId,
    workflow_run_id: 'p1_runtime_run_001',
    node_attempt_id: `${nodeId}.attempt-0`,
    status: 'succeeded',
    structured_output: output,
    provenance,
    validation: { valid: true, error_count: 0, errors: [] },
    token_budget_gate_result: tokenBudgetGateResult(),
    warning_codes: [],
    blocker_codes: [],
    error_code: null,
    audit_snapshot: {
      schema_version: 'topic-selection-agent-invocation-audit-v1',
      node_id: nodeId,
      workflow_run_id: 'p1_runtime_run_001',
      node_attempt_id: `${nodeId}.attempt-0`,
      status: 'succeeded',
      provenance,
      token_budget_gate_result: tokenBudgetGateResult(),
      validation: { valid: true, error_count: 0, errors: [] },
      warning_codes: [],
      blocker_codes: [],
      error_code: null,
      created_at: NOW,
    },
    created_at: NOW,
    audit_artifact_ref: null,
  } as TopicSelectionAgentInvocationResult<T>;
}

function tokenBudgetGateResult() {
  return {
    provider_id: 'openai',
    model_id: 'gpt-test',
    profile_id: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID,
    model_option_id: `${PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID}.openai-balanced`,
    estimated_input_tokens: 1200,
    estimated_output_tokens: 1800,
    context_window_tokens: 128000,
    schema_overhead_tokens: 800,
    decision: 'within_budget',
    compression_strategy_ref: ref('compression_strategy', 'paper-implementation-p1-context-compression'),
    blocker_codes: [],
    warning_codes: [],
  };
}

function telemetry() {
  return {
    provider_id: 'openai',
    model_id: 'gpt-test',
    profile_id: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID,
    prompt_template_id: 'paper-implementation-claim-boundary-debate',
    prompt_template_version: 'v1',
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
    version_id: 'v1',
  };
}

function hash(value: unknown): string {
  return sha256Text(stableStringify(value));
}

type P1InvocationCall = {
  node_id: string;
  execution_mode: string;
  invocation_attempt_id?: string | null;
  schema_name?: string;
  schema?: Record<string, unknown>;
  messages?: Array<{ role: 'system' | 'user'; content: string }>;
};

class ScriptedP1AgentOrchestrator {
  readonly calls: P1InvocationCall[] = [];

  constructor(
    private readonly script: (
      call: P1InvocationCall,
      index: number,
    ) => TopicSelectionAgentInvocationResult<unknown>,
  ) {}

  async invokeStructuredOutput<T>(input: P1InvocationCall): Promise<TopicSelectionAgentInvocationResult<T>> {
    this.calls.push(input);
    return this.script(input, this.calls.length - 1) as unknown as TopicSelectionAgentInvocationResult<T>;
  }
}

function scriptedServiceFixture(
  script: (
    call: P1InvocationCall,
    index: number,
  ) => TopicSelectionAgentInvocationResult<unknown>,
  options: {
    repository?: InMemoryPaperImplementationRuntimeRepository;
    idPrefix?: string;
  } = {},
) {
  const repository = options.repository ?? new InMemoryPaperImplementationRuntimeRepository();
  let sequence = 0;
  const idFactory = (prefix: string) => `${options.idPrefix ?? ''}${prefix}_${++sequence}`;
  const runtimeAdmission = new PaperImplementationRuntimeAdmissionService({
    repository,
    idFactory,
    now: () => NOW,
  });
  const orchestrator = new ScriptedP1AgentOrchestrator(script);
  const service = new PaperImplementationP1RuntimeReviewService({
    projectRepository: projectRepositoryFixture(implementationProjectFixture()),
    runtimeAdmission,
    agentOrchestrator: orchestrator,
    idFactory,
    now: () => NOW,
  });
  return { service, repository, orchestrator };
}

test('T-124 G5 FIX-A item 4: an adjudicator support selection of interpretation refs only fails closed (no REU floor)', async () => {
  const { service, orchestrator } = scriptedServiceFixture((call) => {
    if (call.node_id === 'claim_boundary_review.adjudicator_final') {
      // Run 012 live signature: the adjudicator cited only the interpretation
      // packet in support_refs. The retired REU floor no longer rescues it — the
      // service never endorses evidence, so the slot fails closed (retryable).
      return invocationResult(
        {
          ...roleOutput(call.node_id),
          claim_proposal: {
            ...claimProposal(),
            support_refs: [ref('result_interpretation_packet', 'result_packet_001')],
          },
        },
        call.node_id,
        call.execution_mode,
      );
    }
    return p1SuccessScript(call);
  });
  const result = await service.runClaimBoundaryDebate(PROJECT_ID, providerRequest('claim'));

  assert.equal(result.status, 'failed_runtime');
  // The adjudicator retries once then lands failed_runtime (2 prefix + 2 adjudicator).
  assert.equal(orchestrator.calls.length, 4);
  assert.equal(result.final_runtime_artifact, null);
  const failedArtifact = result.runtime_artifacts.find((artifact) => artifact.runtime_status === 'failed_runtime');
  assert.equal(failedArtifact?.runtime_failure_code, 'P1_DOMAIN_GATE_REQUEST_MISSING');
  assert.equal(failedArtifact?.retry_attempt_index, 1);
});

test('T-124 G5 FIX-A item 2: a ready dossier with no readiness gate ref in the context fails closed (retryable)', async () => {
  const { service } = scriptedServiceFixture(p1SuccessScript);
  const request = providerRequest('dossier');
  const gateIndex = request.source_refs.findIndex((item) => item.ref_type === 'gate_result');
  const result = await service.runDossierReadinessAudit(PROJECT_ID, {
    ...request,
    run_id: 'dossier_readiness_no_gate_run_001',
    source_refs: request.source_refs.filter((_, index) => index !== gateIndex),
    source_hashes: request.source_hashes.filter((_, index) => index !== gateIndex),
  });

  assert.equal(result.status, 'failed_runtime');
  const failedArtifact = result.runtime_artifacts.find((artifact) => artifact.runtime_status === 'failed_runtime');
  assert.equal(failedArtifact?.runtime_failure_code, 'P1_DOSSIER_READINESS_GATE_MISSING');
});

// T-124 S3-α1: D9 resume contract (P1 review, 3-role chain)

function p1SuccessScript(call: P1InvocationCall) {
  return invocationResult(roleOutput(call.node_id), call.node_id, call.execution_mode);
}

const n7WireMapping: N7DeferredMapping = {
  schema_version: 'n7_deferred_mapping@v1', catalogue_hash: hash('native-catalogue'),
  entries: [
    { item_id: 'scope', rationale: 'The declared evidence supports this bounded scope.', disposition: 'deferred_spec', bindings: [
      { category: 'D7', action: 'claim_expansion', target_ref: ref('claim_candidate', 'claim_candidate_001'),
        required_evidence_refs: [ref('run_evidence_unit', 'run_evidence_unit_001')] },
      { category: 'D7', action: 'claim_expansion', target_ref: ref('claim_candidate', 'claim_candidate_001'),
        required_evidence: [{ path: '/controlled/scope-evidence.json', sha256: hash('scope-evidence') }] },
    ] },
    { item_id: 'effect', rationale: 'The effect remains an exploration question.', disposition: 'research_unknown' },
    { item_id: 'transfer', rationale: 'Transfer evidence has not been acquired.', disposition: 'unresolved' },
  ],
};

function p1N7WireScript(mappingJson: string | null, proposalOverrides: Partial<NonNullable<PaperImplementationP1RuntimeReviewRoleOutput['claim_proposal']>> = {}) {
  const ajv = new Ajv({ allErrors: true, strict: false, removeAdditional: false });
  return (call: P1InvocationCall) => {
    assert.ok(call.schema);
    assertOpenAiStructuredOutputSchemaEncodable(call.schema);
    const { scenario_outputs: scenarios, ...output } = roleOutput(call.node_id);
    const wire = { ...output, scenario_output_jsons: (scenarios ?? []).map(item => JSON.stringify(item)),
      claim_proposal: output.claim_proposal ? { ...output.claim_proposal, ...proposalOverrides, n7_deferred_mapping_json: mappingJson } : null };
    const validate = ajv.compile(call.schema);
    assert.equal(validate(wire), true, JSON.stringify(validate.errors));
    return invocationResult(wire, call.node_id, call.execution_mode);
  };
}

test('P1 provider wire restores complete N7 conditions before canonical admission and request assembly', async () => {
  const { service } = scriptedServiceFixture(p1N7WireScript(JSON.stringify(n7WireMapping)));
  const result = await service.runClaimBoundaryDebate(PROJECT_ID, providerRequest('claim'));
  assert.equal(result.status, 'passed');
  const request = result.final_runtime_artifact?.artifact_payload.domain_gate_request as Record<string, unknown>;
  assert.deepEqual((request.boundary as Record<string, unknown>).n7_deferred_mapping, n7WireMapping);
  const finalRole = result.runtime_artifacts.find(artifact => artifact.role_slot_id === 'claim_boundary_review.adjudicator_final');
  const role = finalRole?.artifact_payload.role_output as PaperImplementationP1RuntimeReviewRoleOutput;
  assert.deepEqual(role.claim_proposal?.n7_deferred_mapping, n7WireMapping);
  assert.equal(JSON.stringify(result.runtime_artifacts).includes('n7_deferred_mapping_json'), false);
});

test('P1 provider null N7 carrier preserves absence without adding a Human requirement', async () => {
  const { service } = scriptedServiceFixture(p1N7WireScript(null, { claim_strength: 'moderate' }));
  const request = providerRequest('claim');
  const humanIndex = request.source_refs.findIndex(item => item.ref_type === 'human_confirmation_record');
  const result = await service.runClaimBoundaryDebate(PROJECT_ID, { ...request,
    source_refs: request.source_refs.filter((_, i) => i !== humanIndex),
    source_hashes: request.source_hashes.filter((_, i) => i !== humanIndex) });
  assert.equal(result.status, 'passed');
  const assembled = result.final_runtime_artifact?.artifact_payload.domain_gate_request as Record<string, unknown>;
  assert.equal('n7_deferred_mapping' in (assembled.boundary as Record<string, unknown>), false);
});

test('P1 non-strict provider may omit both carriers while nulls still decode to canonical absence', async () => {
  const script = p1N7WireScript(null, { claim_strength: 'moderate' });
  const { service } = scriptedServiceFixture(call => {
    const reply = script(call).structured_output!;
    const { scenario_output_jsons: _scenarios, ...rest } = reply;
    const { n7_deferred_mapping_json: _mapping, ...proposal } = rest.claim_proposal ?? {};
    const wire = { ...rest, claim_proposal: rest.claim_proposal ? { ...proposal,
      scope_change: null, evidence_use: null, scope_extension_evidence_refs: null } : null };
    assert.equal(new Ajv({ strict: false }).compile(call.schema!)(wire), true);
    return invocationResult(wire, call.node_id, call.execution_mode);
  });
  const request = providerRequest('claim');
  const index = request.source_refs.findIndex(item => item.ref_type === 'human_confirmation_record');
  const result = await service.runClaimBoundaryDebate(PROJECT_ID, { ...request,
    source_refs: request.source_refs.filter((_, i) => i !== index), source_hashes: request.source_hashes.filter((_, i) => i !== index) });
  assert.equal(result.status, 'passed');
  const assembled = result.final_runtime_artifact?.artifact_payload.domain_gate_request as { boundary: Record<string, unknown> };
  const role = result.runtime_artifacts.find(artifact => artifact.role_slot_id === 'claim_boundary_review.adjudicator_final')?.artifact_payload.role_output as PaperImplementationP1RuntimeReviewRoleOutput;
  for (const field of ['scope_change', 'evidence_use', 'scope_extension_evidence_refs', 'n7_deferred_mapping']) {
    assert.equal(field in assembled.boundary, false);
    assert.equal(field in role.claim_proposal!, false, `${field} must not persist as a wire null`);
  }
});

test('P1 provider rejects malformed JSON and invalid canonical N7 conditions with bounded technical retry', async () => {
  const invalidBindings = structuredClone(n7WireMapping);
  const deferred = invalidBindings.entries[0]!;
  assert.equal(deferred.disposition, 'deferred_spec');
  if (deferred.disposition !== 'deferred_spec') throw new Error('Expected deferred fixture.');
  const binding = deferred.bindings[0]!;
  deferred.bindings[0] = { category: binding.category, action: binding.action, target_ref: binding.target_ref, required_evidence_refs: [] };
  for (const value of ['{', '[]', '{}', JSON.stringify(invalidBindings), JSON.stringify({ ...n7WireMapping,
    entries: [{ item_id: 'effect', rationale: 'Unknown is not a deferred execution duty.', disposition: 'research_unknown', bindings: deferred.bindings }] })]) {
    const { service, orchestrator } = scriptedServiceFixture(p1N7WireScript(value));
    const result = await service.runClaimBoundaryDebate(PROJECT_ID, providerRequest('claim'));
    assert.equal(result.status, 'failed_runtime', value);
    assert.equal(result.final_runtime_artifact, null);
    assert.equal(orchestrator.calls.length, 4);
    const failed = result.runtime_artifacts.find(artifact => artifact.runtime_status === 'failed_runtime');
    assert.equal(failed?.runtime_failure_code, 'RUNTIME_WIRE_JSON_DECODE_FAILED');
    assert.equal(failed?.retry_attempt_index, 1);
  }
});

test('P1 decoded N7 mapping retains source fencing, exact Human prerequisites and PI confirmation refusal', async () => {
  const undeclared = structuredClone(n7WireMapping);
  const entry = undeclared.entries[0]!;
  if (entry.disposition !== 'deferred_spec') throw new Error('Expected deferred fixture.');
  entry.bindings[0] = { category: 'D7', action: 'claim_expansion', target_ref: ref('claim_candidate', 'claim_candidate_001'),
    required_evidence_refs: [ref('run_evidence_unit', 'undeclared-evidence')] };
  const cases = [
    { mapping: undeclared, overrides: {}, noHuman: false, code: 'P1_CLAIM_PROPOSAL_REFS_UNFENCED' },
    { mapping: n7WireMapping, overrides: {}, noHuman: true, code: 'P1_CLAIM_STRENGTH_CONFIRMATION_MISSING' },
    { mapping: n7WireMapping, overrides: { evidence_use: 'independent_confirmation' as const }, noHuman: false, code: 'N7_CONFIRMATION_ADOPTION_UNVERIFIED' },
  ];
  for (const item of cases) {
    const { service, orchestrator } = scriptedServiceFixture(p1N7WireScript(JSON.stringify(item.mapping), item.overrides));
    const request = providerRequest('claim');
    const humanIndex = item.noHuman ? request.source_refs.findIndex(ref => ref.ref_type === 'human_confirmation_record') : -1;
    const result = await service.runClaimBoundaryDebate(PROJECT_ID, { ...request,
      source_refs: request.source_refs.filter((_, i) => i !== humanIndex), source_hashes: request.source_hashes.filter((_, i) => i !== humanIndex) });
    assert.equal(result.status, 'failed_runtime', item.code);
    assert.equal(result.final_runtime_artifact, null);
    assert.equal(orchestrator.calls.length, item.code === 'N7_CONFIRMATION_ADOPTION_UNVERIFIED' ? 3 : 4);
    assert.equal(result.runtime_artifacts.find(artifact => artifact.runtime_status === 'failed_runtime')?.runtime_failure_code, item.code);
  }
});

function p1FailedInvocationResult(
  nodeId: string,
  errorCode: string,
): TopicSelectionAgentInvocationResult<PaperImplementationP1RuntimeReviewRoleOutput> {
  const base = invocationResult<PaperImplementationP1RuntimeReviewRoleOutput | null>(null, nodeId, 'provider_llm');
  return {
    ...base,
    status: 'failed',
    structured_output: null,
    error_code: errorCode,
  } as unknown as TopicSelectionAgentInvocationResult<PaperImplementationP1RuntimeReviewRoleOutput>;
}

async function p1InterruptedRunFixture() {
  // Roles 1-2 admitted; the adjudicator fails both attempts transiently.
  const first = scriptedServiceFixture((call) => {
    if (call.node_id === 'claim_boundary_review.adjudicator_final') {
      return p1FailedInvocationResult(call.node_id, 'TimeoutError');
    }
    return p1SuccessScript(call);
  });
  const run = await first.service.runClaimBoundaryDebate(PROJECT_ID, providerRequest('claim'));
  assert.equal(run.status, 'failed_runtime');
  assert.equal(first.orchestrator.calls.length, 4);
  return { first, run };
}

test('P1 runtime review resume reuses the admitted prefix without provider re-issue (S3-α1 D9)', async () => {
  const { first, run } = await p1InterruptedRunFixture();
  const admittedPrefixIds = run.runtime_artifacts.slice(0, 2).map((artifact) => artifact.runtime_artifact_id);

  const resumeFixture = scriptedServiceFixture(p1SuccessScript, {
    repository: first.repository,
    idPrefix: 'resume_',
  });
  const resumed = await resumeFixture.service.runClaimBoundaryDebate(PROJECT_ID, {
    ...providerRequest('claim'),
    run_id: null,
    resume_from_run_id: 'claim_boundary_run_001',
  });

  assert.equal(resumed.status, 'passed');
  assert.equal(resumed.run_id, 'claim_boundary_run_001');
  assert.deepEqual(resumeFixture.orchestrator.calls.map((call) => call.node_id), [
    'claim_boundary_review.adjudicator_final',
  ]);
  assert.deepEqual(
    resumed.runtime_artifacts.slice(0, 2).map((artifact) => artifact.runtime_artifact_id),
    admittedPrefixIds,
  );
  const roleArtifacts = resumed.runtime_artifacts.filter((artifact) => artifact.artifact_scope === 'role');
  // Failed adjudicator held call index 3 — the resumed one takes 4.
  assert.deepEqual(roleArtifacts.map((artifact) => artifact.call_index), [1, 2, 4]);
  assert.equal(resumed.final_admission_record?.admission_status, 'admitted');
  assert.deepEqual(
    resumed.final_runtime_artifact?.prior_role_artifact_hashes,
    roleArtifacts.map((artifact) => artifact.artifact_payload_hash),
  );
});
