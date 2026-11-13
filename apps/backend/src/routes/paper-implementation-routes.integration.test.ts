import assert from 'node:assert/strict';
import test from 'node:test';

import type {
  BootstrapImplementationProjectResponse,
  CoreMotiveBootstrapProposal,
  PaperImplementationCoreMotiveHandoffResponse,
  PaperImplementationScientificContinuationResponse,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-contracts';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type {
  TopicSelectionPaperProjectBridgeHandoff,
  TopicSelectionPaperProjectBridgeIntakeInput,
  TopicSelectionPaperProjectBridgeIntakeResult,
  TopicSelectionPaperProjectBridgeRecord,
  TopicSelectionPaperProjectBridgeWorkingCopyPayload,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-paper-project-bridge-contracts';

import { buildApp } from '../app.js';
import { AppError } from '../errors/app-error.js';
import type {
  LlmCallTelemetry,
  LlmStructuredOutputRequest,
  LlmStructuredOutputResponse,
} from '../services/llm-gateway.js';
import { InMemoryPaperImplementationRepository } from '../repositories/in-memory-paper-implementation-repository.js';
import { InMemoryPaperImplementationMotiveRepository } from '../repositories/in-memory-paper-implementation-motive-repository.js';
import { InMemoryPaperImplementationRuntimeRepository } from '../repositories/in-memory-paper-implementation-runtime-repository.js';
import { InMemoryPaperImplementationCoordinatorRepository } from '../repositories/in-memory-paper-implementation-coordinator-repository.js';
import { InMemoryPaperImplementationTraceRepository } from '../repositories/in-memory-paper-implementation-trace-repository.js';
import { InMemoryTopicSelectionResearchCheckpointRepository } from '../repositories/in-memory-topic-selection-research-checkpoint-repository.js';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { TopicSelectionControlPlaneService } from '../services/topic-selection-control-plane-service.js';
import { TopicSelectionResearchCheckpointService } from '../services/topic-selection-research-checkpoint-service.js';
import { PaperImplementationTopicContextService } from '../services/paper-implementation-topic-context-service.js';

const NOW = '2026-05-20T00:00:00.000Z';

function ref(refType: string, refId: string, versionId: string | null = null): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: 'title_card_001',
    version_id: versionId,
  };
}

function assertStatus(
  response: { statusCode: number; body: string },
  expectedStatusCode: number,
): void {
  if (response.statusCode !== expectedStatusCode) {
    throw new Error(`Expected ${expectedStatusCode}, got ${response.statusCode}: ${response.body}`);
  }
}

function makeBridgeHandoff(): TopicSelectionPaperProjectBridgeHandoff {
  const sourceRefs = [
    ref('topic_package', 'topic_package_001', 'v1'),
    ref('evidence_unit', 'evidence_unit_001'),
  ];
  const workingCopy: TopicSelectionPaperProjectBridgeWorkingCopyPayload = {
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
    source_lineage_summary: {
      topic_package_id: 'topic_package_001',
    },
  };
  const bridge: TopicSelectionPaperProjectBridgeRecord = {
    paper_project_bridge_id: 'paper_project_bridge_001',
    bridge_status: 'active',
    workspace_id: 'workspace_001',
    title_card_id: 'title_card_001',
    source_promotion_decision_id: 'promotion_decision_001',
    source_promotion_decision_ref: ref('promotion_decision', 'promotion_decision_001'),
    human_promotion_decision_ref: ref('human_promotion_decision', 'human_promotion_decision_001'),
    human_confirmed_decision_ref: ref('human_confirmed_decision', 'human_confirmed_decision_001'),
    promotion_commitment_profile_id: 'promotion_commitment_profile_001',
    promotion_commitment_profile_ref: ref('promotion_commitment_profile', 'promotion_commitment_profile_001'),
    promotion_gate_check_ref: ref('promotion_gate_check', 'promotion_gate_check_001'),
    promotion_input_snapshot_id: 'promotion_input_snapshot_001',
    promotion_input_snapshot_ref: ref('promotion_input_snapshot', 'promotion_input_snapshot_001'),
    promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
    topic_package_id: 'topic_package_001',
    package_version: 'v1',
    decision: 'promote_to_paper_project',
    conditions: [],
    accepted_risk_refs: [],
    allowed_refinements: [],
    early_check_obligations: [],
    stop_conditions: [],
    reopen_conditions: [],
    source_refs: sourceRefs,
    snapshot_hashes: {
      bundle_hash: 'bundle_hash_001',
      package_snapshot_hash: 'package_snapshot_hash_001',
      package_draft_input_snapshot_hash: 'package_draft_input_snapshot_hash_001',
      promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
    },
    working_copy_payload: workingCopy,
    working_copy_payload_hash: 'working_copy_payload_hash_001',
    bridge_payload_hash: 'bridge_payload_hash_001',
    paper_project_intake_ref: ref(
      'paper_project_intake',
      'paper_project_intake_001',
      'bridge_payload_hash_001',
    ),
    target_paper_project_ref: ref(
      'paper_project',
      'paper_project_001',
      'bridge_payload_hash_001',
    ),
    source_promotion_handoff: {} as never,
    artifact_refs: [],
    policy_version_id: 'policy_v1',
    created_by: 'system',
    created_at: NOW,
  };
  return {
    paper_project_bridge_id: bridge.paper_project_bridge_id,
    paper_project_bridge_ref: ref('paper_project_bridge', bridge.paper_project_bridge_id, bridge.bridge_payload_hash),
    bridge_status: 'active',
    source_promotion_decision_id: bridge.source_promotion_decision_id,
    source_promotion_decision_ref: bridge.source_promotion_decision_ref,
    promotion_commitment_profile_ref: bridge.promotion_commitment_profile_ref,
    promotion_input_snapshot_id: bridge.promotion_input_snapshot_id,
    promotion_input_snapshot_ref: bridge.promotion_input_snapshot_ref,
    promotion_input_snapshot_hash: bridge.promotion_input_snapshot_hash,
    topic_package_id: bridge.topic_package_id,
    package_version: bridge.package_version,
    decision: bridge.decision,
    working_copy_payload: bridge.working_copy_payload,
    working_copy_payload_hash: bridge.working_copy_payload_hash,
    bridge_payload_hash: bridge.bridge_payload_hash,
    conditions: bridge.conditions,
    accepted_risk_refs: bridge.accepted_risk_refs,
    allowed_refinements: bridge.allowed_refinements,
    early_check_obligations: bridge.early_check_obligations,
    stop_conditions: bridge.stop_conditions,
    reopen_conditions: bridge.reopen_conditions,
    source_refs: bridge.source_refs,
    snapshot_hashes: bridge.snapshot_hashes,
    paper_project_intake_ref: bridge.paper_project_intake_ref,
    target_paper_project_ref: bridge.target_paper_project_ref,
    bridge,
    source_promotion_handoff: bridge.source_promotion_handoff,
  };
}

class StubBridgeService {
  constructor(private readonly handoff = makeBridgeHandoff()) {}

  async getPaperProjectBridgeHandoff(
    paperProjectBridgeId: string,
  ): Promise<TopicSelectionPaperProjectBridgeHandoff> {
    if (paperProjectBridgeId !== this.handoff.paper_project_bridge_id) {
      throw new AppError(404, 'NOT_FOUND', `PaperProjectBridge ${paperProjectBridgeId} not found.`);
    }
    return structuredClone(this.handoff);
  }

  async createPaperProjectIntakeFromBridge(
    input: TopicSelectionPaperProjectBridgeIntakeInput,
  ): Promise<TopicSelectionPaperProjectBridgeIntakeResult> {
    if (
      input.paper_project_bridge_id !== this.handoff.paper_project_bridge_id
      || input.bridge_payload_hash !== this.handoff.bridge_payload_hash
    ) {
      throw new AppError(409, 'VERSION_CONFLICT', 'PaperProjectBridge intake input is stale.');
    }
    const paperProjectIntakeRef = this.handoff.paper_project_intake_ref;
    const paperProjectRef = this.handoff.target_paper_project_ref;
    if (!paperProjectIntakeRef || !paperProjectRef) {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Route fixture is missing PaperProject intake refs.');
    }
    return {
      paper_project_bridge: structuredClone(this.handoff.bridge),
      handoff: structuredClone(this.handoff),
      paper_project_id: paperProjectRef.ref_id,
      paper_project_ref: structuredClone(paperProjectRef),
      paper_project_intake_ref: structuredClone(paperProjectIntakeRef),
      paper_project_created: false,
      carried_literature_evidence_ids: ['LIT-001'],
      carried_accepted_risk_refs: structuredClone(this.handoff.accepted_risk_refs),
      carried_condition_refs: [],
    };
  }
}

function coreMotiveBootstrapProposal(): CoreMotiveBootstrapProposal {
  return {
    schema_version: 'CoreMotiveBootstrapProposal@v1',
    motive_contract: {
      short_name: 'Scoped evidence comparison',
      current_solution_insufficiency: 'Existing comparisons do not isolate the admitted factor.',
      unmet_or_failure_mechanism: 'The factor is confounded with non-treatment changes.',
      target_setting: 'The admitted PaperProject evaluation setting.',
      why_this_is_not_trivial: 'All non-treatment inputs must remain fixed.',
      why_existing_baselines_do_not_already_solve_it: 'Existing baselines change multiple inputs.',
      what_makes_this_researchable_now: 'The accepted evaluation plan bounds the comparison.',
    },
    scope_contract: {
      included_scope: ['The admitted evaluation setting'],
      excluded_scope: ['Other datasets'],
      non_goals: ['Universal generalization'],
    },
    falsification_contract: {
      invalidation_conditions: ['The factor cannot be isolated.'],
      weakening_conditions: ['The observed effect is below the planned threshold.'],
      minimum_evidence_to_continue: ['One controlled comparison.'],
      decisive_negative_conditions: ['The controlled effect reverses.'],
    },
    claim_boundary: {
      minimum_defensible_contribution_claim: 'Report the scoped comparison.',
      claim_types_allowed: ['empirical_comparison'],
    },
    route_interface: {
      plausible_route_families: ['controlled comparison'],
      disallowed_route_families: ['uncontrolled sweep'],
      required_route_properties: ['fixed non-treatment inputs'],
      cheapest_validation_route_hint: 'Run the admitted comparison.',
    },
    assertions: [{
      assertion_type: 'experimental_answerability',
      assertion_text: 'The admitted question is answerable with a controlled comparison.',
      importance: { role: 'core', must_hold_for_motive_to_continue: true },
      validation_requirements: {
        minimum_support_level: 'moderate',
        required_evidence_types: ['literature', 'experiment_result'],
        required_counter_evidence_check: true,
      },
      falsification: {
        what_would_contradict_this: ['The factor cannot be isolated.'],
        what_would_weaken_this: ['The metric is too noisy.'],
      },
    }],
  };
}

class StubCoreMotiveBootstrapGateway {
  readonly calls: LlmStructuredOutputRequest[] = [];

  async createStructuredOutput<T>(
    request: LlmStructuredOutputRequest,
  ): Promise<LlmStructuredOutputResponse<T>> {
    this.calls.push(request);
    const telemetry: LlmCallTelemetry = {
      provider_id: request.model.providerId,
      model_id: request.model.modelId,
      profile_id: request.model.profileId ?? null,
      prompt_template_id: request.prompt.promptTemplateId,
      prompt_template_version: request.prompt.version,
      elapsed_ms: 5,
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
    return {
      parsed: coreMotiveBootstrapProposal() as T,
      raw: { redacted_stub: true },
      telemetry,
    };
  }
}

test('scientific continuation route reports and replays the bare-project semantic blocker', async () => {
  const projectRepository = new InMemoryPaperImplementationRepository();
  const coordinatorRepository = new InMemoryPaperImplementationCoordinatorRepository();
  const app = buildApp({
    paperImplementationRepository: projectRepository,
    paperImplementationCoordinatorRepository: coordinatorRepository,
    paperImplementationBridgeService: new StubBridgeService(),
  });
  try {
    const bootstrap = await app.inject({
      method: 'POST',
      url: '/paper-implementation/projects/bootstrap',
      payload: {
        paper_project_bridge_id: 'paper_project_bridge_001',
        bridge_payload_hash: 'bridge_payload_hash_001',
      },
    });
    assertStatus(bootstrap, 201);
    const projectId = (bootstrap.json() as BootstrapImplementationProjectResponse)
      .implementation_project.implementation_project_id;

    const inspection = await app.inject({ method: 'GET',
      url: `/paper-implementation/projects/${projectId}/scientific-state` });
    assertStatus(inspection, 200);
    assert.deepEqual(inspection.json().effects.performed, []);
    assertStatus(await app.inject({ method: 'GET',
      url: `/paper-implementation/projects/${projectId}/scientific-state?experiment_branch_id=unscoped` }), 400);

    const command = {
      method: 'POST' as const,
      url: '/paper-implementation/scientific-continuations',
      payload: { implementation_project_id: projectId },
    };
    const first = await app.inject(command);
    assertStatus(first, 200);
    const firstBody = first.json() as PaperImplementationScientificContinuationResponse;
    assert.equal(firstBody.status, 'blocked');
    assert.equal(firstBody.semantic_stage, 'implementation_planning');
    assert.equal(firstBody.blocker?.code, 'CORE_MOTIVE_BOOTSTRAP_NOT_COMPOSED');
    assert.deepEqual(firstBody.effects.performed, []);
    assert.equal(firstBody.effects.llm_lane_id, null);
    assert.deepEqual(inspection.json(), firstBody, 'inspection reports owners without running a continuation');

    const replay = await app.inject(command);
    assertStatus(replay, 200);
    assert.deepEqual(replay.json(), firstBody);
    assert.deepEqual(await coordinatorRepository.listCoordinatorRunsByProject(projectId), []);

    const invalid = await app.inject({
      method: 'POST',
      url: '/paper-implementation/scientific-continuations',
      payload: {},
    });
    assertStatus(invalid, 400);
  } finally {
    await app.close();
  }
});

test('CoreMotive handoff route creates, replays, and exposes the T-139 validation-planning boundary', async () => {
  const projectRepository = new InMemoryPaperImplementationRepository();
  const motiveRepository = new InMemoryPaperImplementationMotiveRepository();
  const traceRepository = new InMemoryPaperImplementationTraceRepository();
  const runtimeRepository = new InMemoryPaperImplementationRuntimeRepository();
  const coordinatorRepository = new InMemoryPaperImplementationCoordinatorRepository();
  const gateway = new StubCoreMotiveBootstrapGateway();
  const handoff = makeBridgeHandoff();
  const contractRef = ref('topic_question_contract', 'contract_001', 'v1');
  handoff.source_refs.push(contractRef);
  const prohibitedClaims = ['No full thesis implementation.', 'No universal retrieval advantage.', 'A standard join is not new.'];
  const promotionInput = { getPromotionInputSnapshot: async () => ({
    promotion_input_snapshot_id: handoff.promotion_input_snapshot_id,
    promotion_input_snapshot_hash: handoff.promotion_input_snapshot_hash,
    title_card_id: handoff.bridge.title_card_id,
    topic_package_id: handoff.topic_package_id,
    package_version: handoff.package_version,
    topic_question_contract_ref: contractRef,
    package_draft_input_snapshot: {
      question_contract: { topic_question_contract_id: contractRef.ref_id, prohibited_claims: prohibitedClaims },
    },
  }) };
  const app = buildApp({
    paperImplementationRepository: projectRepository,
    paperImplementationMotiveRepository: motiveRepository,
    paperImplementationTraceRepository: traceRepository,
    paperImplementationRuntimeRepository: runtimeRepository,
    paperImplementationCoordinatorRepository: coordinatorRepository,
    paperImplementationBridgeService: new StubBridgeService(handoff),
    paperImplementationPromotionInputReader: promotionInput,
    paperImplementationCoreMotiveBootstrapLlmGateway: gateway,
  });
  try {
    const bootstrap = await app.inject({
      method: 'POST',
      url: '/paper-implementation/projects/bootstrap',
      payload: {
        paper_project_bridge_id: 'paper_project_bridge_001',
        bridge_payload_hash: 'bridge_payload_hash_001',
      },
    });
    assertStatus(bootstrap, 201);
    const projectId = (bootstrap.json() as BootstrapImplementationProjectResponse)
      .implementation_project.implementation_project_id;
    const context = await app.inject({ method: 'GET', url: `/paper-implementation/projects/${projectId}/topic-context` });
    assertStatus(context, 200);
    assert.deepEqual(context.json().working_copy_payload.prohibited_claims, prohibitedClaims);
    assert.equal(context.json().n7_receipt_source, null);
    assert.equal(context.json().n7_deferred_catalogue, null);
    assert.equal(gateway.calls.length, 0);
    const checkpoints = new InMemoryTopicSelectionResearchCheckpointRepository();
    const checkpointControl = new TopicSelectionResearchCheckpointService(checkpoints,
      new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository()));
    await checkpoints.replaceCurrentCheckpoint({
      research_checkpoint_id: 'missing-packet', checkpoint_key: 'missing-packet',
      current_checkpoint_key: 'title_card_001:question_contract', title_card_id: 'title_card_001',
      checkpoint_kind: 'question_contract', contract_version: 'v1',
      provenance_class: 'native', target_ref: contractRef, target_snapshot_hash: 'frozen-hash',
      packet_hash: 'packet-hash', input_snapshot_id: 'missing-snapshot', source_refs: [contractRef],
      allowed_actions: ['advance'], required_action_refs: [], status: 'decided', created_at: NOW, updated_at: NOW,
    });
    const resolver = new PaperImplementationTopicContextService({ projectRepository, promotionInput, checkpoints, checkpointControl });
    const unavailableSource = await resolver.get(projectId);
    assert.equal(unavailableSource.n7_receipt_source, null);
    assert.equal(unavailableSource.n7_receipt_source_reason_code, 'N7_SOURCE_DRIFT');
    assert.equal(unavailableSource.n7_deferred_catalogue, null);
    assert.equal(unavailableSource.n7_deferred_catalogue_reason_code, 'N7_SOURCE_DRIFT');
    assert.deepEqual(unavailableSource.working_copy_payload, context.json().working_copy_payload);
    await assert.rejects(resolver.getConfirmedN7ReceiptSource(projectId),
      (error) => error instanceof AppError && error.details?.reason_code === 'N7_SOURCE_DRIFT');
    await assert.rejects(resolver.getConfirmedN7DeferredCatalogue(projectId),
      (error) => error instanceof AppError && error.details?.reason_code === 'N7_SOURCE_DRIFT');
    const command = {
      method: 'POST' as const,
      url: '/paper-implementation/core-motive-handoffs',
      payload: { implementation_project_id: projectId },
    };

    const first = await app.inject(command);
    assertStatus(first, 201);
    const firstBody = first.json() as PaperImplementationCoreMotiveHandoffResponse;
    assert.equal(firstBody.status, 'created');
    assert.equal(firstBody.semantic_stage, 'core_motive_admitted');
    assert.deepEqual(firstBody.effects.performed, [
      'proposal_artifact',
      'core_motive_draft',
      'trace_manifest',
      'core_motive_admission',
    ]);
    assert.equal(firstBody.next_action.action, 'continue_validation_planning');
    assert.equal(firstBody.semantic_context.admitted_core_motive?.maximum_allowed_claim,
      'Bounded claim ceiling.');
    assert.equal(gateway.calls.length, 1);
    assert.equal(gateway.calls[0]?.prompt.promptTemplateId,
      'paper-implementation-core-motive-bootstrap-proposal');

    const replay = await app.inject(command);
    assertStatus(replay, 200);
    const replayBody = replay.json() as PaperImplementationCoreMotiveHandoffResponse;
    assert.equal(replayBody.status, 'resumed');
    assert.deepEqual(replayBody.effects.performed, []);
    assert.deepEqual(replayBody.lineage, firstBody.lineage);
    assert.equal(gateway.calls.length, 1);
    const runtimeArtifacts = await runtimeRepository.listRuntimeArtifacts(projectId);
    assert.equal(runtimeArtifacts.length, 2);
    assert.deepEqual(
      runtimeArtifacts.map((artifact) => artifact.artifact_scope).sort(),
      ['final', 'role'],
    );
    assert.equal((await runtimeRepository.listAdmissionRecords(projectId)).length, 2);

    const downstream = await app.inject({
      method: 'POST',
      url: '/paper-implementation/scientific-continuations',
      payload: { implementation_project_id: projectId },
    });
    assertStatus(downstream, 200);
    const downstreamBody = downstream.json() as PaperImplementationScientificContinuationResponse;
    assert.equal(downstreamBody.status, 'blocked');
    assert.equal(downstreamBody.blocker?.code, 'VALIDATION_PLANNING_RUN_NOT_STARTED');
    assert.deepEqual(await coordinatorRepository.listCoordinatorRunsByProject(projectId), []);

    const invalid = await app.inject({
      method: 'POST',
      url: '/paper-implementation/core-motive-handoffs',
      payload: {},
    });
    assertStatus(invalid, 400);
  } finally {
    await app.close();
  }
});
