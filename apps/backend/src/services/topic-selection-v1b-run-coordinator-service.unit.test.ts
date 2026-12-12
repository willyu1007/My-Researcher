import { buildN8CalibrationMockDraft } from './topic-selection-v1b-n8-calibration-materializer.js';
import assert from 'node:assert/strict';
import test from 'node:test';

import type {
  TopicSelectionArtifactRefRecord,
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import {
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_RUN_REQUEST_SCHEMA_VERSION,
  type TopicSelectionV1bWorkflowHarnessRunRequest,
  type TopicSelectionV1bWorkflowHarnessRunResult,
  type TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-workflow-harness-contracts';

import { sha256Text, stableStringify } from './literature-content-processing-utils.js';
import { canonicalHash, hashN7ContractAuthority } from './topic-selection-v1b-harness-authority-hash.js';
import { TopicSelectionV1bRunCoordinatorService } from './topic-selection-v1b-run-coordinator-service.js';
import type {
  GenerateTopicSelectionV1bN6DivergentDebateInput,
  TopicSelectionV1bN6DivergentDebateRunResult,
} from './topic-selection-v1b-n6-divergent-debate-runtime-service.js';
import type {
  GenerateTopicSelectionV1bN8DebateInput,
  TopicSelectionV1bN8DebateRunResult,
} from './topic-selection-v1b-n8-bounded-debate-runtime-service.js';
import type {
  GenerateTopicSelectionV1bN6RefinementDeltaDebateInput,
  TopicSelectionV1bN6RefinementDeltaDebateRunResult,
} from './topic-selection-v1b-n6-refinement-delta-debate-runtime-service.js';

const RUN = 'workflow_run_coord_test';
const CARD = 'title_card_coord_test';

const N1 = 'topic-selection.v1b.create-intake-snapshot.v1';
const N2 = 'topic-selection.v1b.record-research-constraint-profile.v1';
const N3 = 'topic-selection.v1b.assess-intake-readiness.v1';
const N4 = 'topic-selection.v1b.generate-research-slice-options.v1';
const N5 = 'topic-selection.v1b.select-research-slice.v1';
const N6 = 'topic-selection.v1b.generate-topic-question-candidates.v1';
const N7 = 'topic-selection.v1b.materialize-topic-question-contract.v1';
const N8 = 'topic-selection.v1b.assess-topic-value.v1';
const N9 = 'topic-selection.v1b.decide-value-disposition.v1';
const N10 = 'topic-selection.v1b.create-draft-topic-package.v1';
const N11 = 'topic-selection.v1b.publish-v1c-input-bundle.v1';

function ref(refType: string, refId: string): TopicSelectionFunctionalRef {
  return { ref_type: refType, ref_id: refId, title_card_id: CARD };
}

class StubControlPlane {
  readonly artifacts = new Map<string, TopicSelectionArtifactRefRecord>();
  private counter = 0;

  async listArtifactRefsByWorkflowRunId(workflowRunId: string): Promise<TopicSelectionArtifactRefRecord[]> {
    return [...this.artifacts.values()].filter((artifact) => artifact.workflow_run_id === workflowRunId);
  }

  async getArtifactRef(artifactRefId: string): Promise<TopicSelectionArtifactRefRecord | null> {
    return this.artifacts.get(artifactRefId) ?? null;
  }

  async recordArtifactRef(input: {
    artifact_kind: string;
    workflow_run_id?: string | null;
    payload?: Record<string, unknown> | null;
    title_card_id?: string | null;
  } & Record<string, unknown>): Promise<TopicSelectionArtifactRefRecord> {
    this.counter += 1;
    const record = {
      artifact_ref_id: `artifact_${this.counter}`,
      stable_key: (input.stable_key as string | null | undefined) ?? null,
      artifact_kind: input.artifact_kind,
      storage_kind: 'inline',
      workflow_run_id: input.workflow_run_id ?? null,
      title_card_id: input.title_card_id ?? CARD,
      payload: input.payload ?? null,
      checksum: (input.checksum as string | null | undefined) ?? (input.payload ? canonicalHash(input.payload) : null),
      created_at: `2026-06-12T00:00:${String(this.counter).padStart(2, '0')}.000Z`,
      created_by: 'system',
    } as unknown as TopicSelectionArtifactRefRecord;
    this.artifacts.set(record.artifact_ref_id, record);
    return record;
  }
}

class StubResearchCheckpointStatus {
  current: Record<string, unknown> | null = null;

  async getResearchStatus(titleCardId: string): Promise<Record<string, unknown>> {
    return this.current ?? {
      title_card_id: titleCardId,
      checkpoint_chain: [],
      current_checkpoint: null,
      current_packet: null,
    };
  }
}

type ScriptedResult = Partial<TopicSelectionV1bWorkflowHarnessRunResult> & {
  gate_status: string;
  route_decision: string;
  handoff_kind_for_test?: string;
  handoff_payload_for_test?: Record<string, unknown>;
  handoff_required_refs_for_test?: TopicSelectionFunctionalRef[];
};

class StubHarness {
  readonly invocations: TopicSelectionV1bWorkflowHarnessRunRequest[] = [];
  readonly script = new Map<string, ScriptedResult[]>();
  hangNodes = new Set<string>();
  /** Nodes whose NEXT invocation rejects without landing a trace (simulates a harness rejection
   *  after a caller-side debate already recorded its rows — the idempotency re-advance window). */
  readonly failNextNodes = new Set<string>();
  /** Request-aware routers: when set for a node, the function picks the ScriptedResult from the
   *  actual request (e.g. route n6_debate_escalation only when the request carries the
   *  n6_loopback_triage support slot — mirrors the real harness's loopback-plan resolution).
   *  Takes precedence over the on()/script queue when it returns non-null. */
  readonly routers = new Map<string, (request: TopicSelectionV1bWorkflowHarnessRunRequest) => ScriptedResult | null>();
  private readonly hangWaiters = new Map<string, Array<() => void>>();

  constructor(private readonly controlPlane: StubControlPlane) {}

  on(nodeId: string, result: ScriptedResult): void {
    const queue = this.script.get(nodeId) ?? [];
    queue.push(result);
    this.script.set(nodeId, queue);
  }

  /** Install a request-aware router for a node (see `routers`). */
  route(nodeId: string, fn: (request: TopicSelectionV1bWorkflowHarnessRunRequest) => ScriptedResult | null): void {
    this.routers.set(nodeId, fn);
  }

  /** Let a hanging invocation continue into its scripted result (orphan settles). */
  releaseHangs(nodeId: string): void {
    const waiters = this.hangWaiters.get(nodeId) ?? [];
    this.hangWaiters.set(nodeId, []);
    this.hangNodes.delete(nodeId);
    for (const release of waiters) {
      release();
    }
  }

  async generateN8AssistedDraft(request: TopicSelectionV1bWorkflowHarnessRunRequest, draft: { total_score: number }) {
    assert.equal(request.node_id, N8); assert.equal(draft.total_score, 80);
    return stubGateDraft('n8_value_assessment_draft'); // Consumer port only; native production has separate HTTP coverage.
  }

  async invokeNode(
    request: TopicSelectionV1bWorkflowHarnessRunRequest,
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    if (this.failNextNodes.has(request.node_id)) {
      this.failNextNodes.delete(request.node_id);
      throw new Error(`stub harness rejected ${request.node_id} (no trace landed)`);
    }
    if (this.hangNodes.has(request.node_id)) {
      await new Promise<void>((resolve) => {
        const waiters = this.hangWaiters.get(request.node_id) ?? [];
        waiters.push(resolve);
        this.hangWaiters.set(request.node_id, waiters);
      });
    }
    this.invocations.push(request);
    const routed = this.routers.get(request.node_id)?.(request) ?? null;
    const queue = this.script.get(request.node_id) ?? [];
    const scripted = routed ?? (queue.length > 1 ? queue.shift()! : queue[0]);
    if (!scripted) {
      throw new Error(`no scripted result for ${request.node_id}`);
    }
    const result = {
      schema_version: 'TopicSelectionV1bWorkflowHarnessRunResult@v1',
      node_id: request.node_id,
      workflow_run_id: request.workflow_run_id,
      node_attempt_id: request.node_attempt_id,
      failure_class: null,
      replay_identity: {
        workflow_run_id: request.workflow_run_id,
        node_attempt_id: request.node_attempt_id,
        attempt_family_key: request.node_attempt_id,
        node_replay_key: `replay_${request.node_attempt_id}`,
      },
      hashes: {
        frozen_input_hash: request.frozen_input.frozen_input_hash ?? 'fih',
        execution_spec_hash: 'esh',
        semantic_artifact_hash: null,
        runtime_admission_hash: null,
        gate_result_hash: 'grh',
        authority_hash: `auth_hash_${request.node_id}`,
        handoff_hash: `handoff_hash_${request.node_id}`,
        route_hash: 'rh',
      },
      blockers: [],
      warnings: [],
      authority_ref: ref('authority', `auth_${request.node_id}_${this.invocations.length}`),
      handoff_ref: null as TopicSelectionFunctionalRef | null,
      gate_result_ref: null,
      transition_attempt_ref: null,
      trace_snapshot_ref: null,
      harness_trace_artifact_ref: null,
      replay_provenance: null,
      error_code: null,
      error_message: null,
      ...scripted,
    } as TopicSelectionV1bWorkflowHarnessRunResult;

    // mimic the harness: persist a handoff artifact + the trace artifact
    const handoffKind = scripted.handoff_kind_for_test as string | undefined;
    if (handoffKind) {
        const handoffPayload = {
          envelope: { handoff_kind: handoffKind },
          payload: scripted.handoff_payload_for_test ?? { from_node: request.node_id },
          required_refs: scripted.handoff_required_refs_for_test ?? [ref('upstream_required', `req_${request.node_id}`)],
        };
        const handoffArtifact = await this.controlPlane.recordArtifactRef({
          artifact_kind: 'structured_output',
          workflow_run_id: request.workflow_run_id,
          payload: handoffPayload,
        });
        result.handoff_ref = ref('artifact_ref', handoffArtifact.artifact_ref_id);
        if (scripted.handoff_payload_for_test) {
          result.hashes.handoff_hash = canonicalHash(handoffPayload);
        }
    }
    await this.controlPlane.recordArtifactRef({
      artifact_kind: 'trace',
      workflow_run_id: request.workflow_run_id,
      payload: {
        payload_schema: 'TopicSelectionV1bWorkflowHarnessTracePayload@v1',
        node_id: request.node_id,
        workflow_run_id: request.workflow_run_id,
        node_attempt_id: request.node_attempt_id,
        node_replay_key: `replay_${request.node_attempt_id}`,
        request,
        result,
        created_at: `2026-06-12T01:00:${String(this.invocations.length).padStart(2, '0')}.000Z`,
      },
    });
    return result;
  }
}

for (const mode of ['external', 'cli', 'cli_timeout']) {
test(`question-contract loopback replaces the N8 frontier with an actionable delta-Debate recovery (${mode})`, async t => {
  const cli = mode !== 'external';
  const {
    harness,
    coordinator,
    researchCheckpointStatus,
    topicQuestionRepository,
    n6RefinementDeltaDebateRuntime,
  } = makeSubject();
  const contractRef = ref('topic_question_contract', 'contract_reviewed_after_refinement');
  const previousContractRef = ref('topic_question_contract', 'contract_before_reviewed_refinement');
  const baseContract = {
    accepted_risk_refs: [],
    answerability_plan_id: 'plan_reviewed_refinement',
    contract_hash: 'contract_semantic_hash',
    expected_claim: 'Recalibration improves calibration.',
    fallback_claim: 'The study identifies unsafe replacement shifts.',
    main_question: 'Does recalibration improve Brier Score?',
    max_claim_strength: 'bounded association',
    required_evidence_categories: ['paired replacement evaluation'],
    source_candidate_id: 'candidate_reviewed_refinement',
    source_research_slice_id: 'slice_reviewed_refinement',
    source_research_slice_version: 'v1',
    topic_question_contract_id: contractRef.ref_id,
    version: 'v2',
    status: 'active',
    contribution_hypothesis: 'method',
    risk_notes: ['Benchmark realism remains bounded.'],
  };
  const currentContractHash = hashN7ContractAuthority(baseContract as never);
  topicQuestionRepository.contracts.set(contractRef.ref_id, baseContract);
  topicQuestionRepository.contracts.set(previousContractRef.ref_id, {
    ...baseContract,
    answerability_plan_id: 'plan_before_reviewed_refinement',
    topic_question_contract_id: previousContractRef.ref_id,
    version: 'v1',
    status: 'superseded',
  });
  topicQuestionRepository.plans.set(previousContractRef.ref_id, {
    evaluation_setting: 'Two replacement environments.',
    metrics: ['Brier Score'],
    baselines: ['Frozen router'],
    ablations_or_comparisons: ['No abstention'],
    dependency_risks: ['Replacement benchmark availability'],
    open_dependencies: ['Frozen router outputs'],
    known_gaps: ['No direct transfer study'],
  });
  const candidateRef = ref('topic_question_candidate', 'candidate_reviewed_refinement');
  const sliceRef = ref('research_slice', 'slice_reviewed_refinement');
  harness.on(N7, {
    gate_status: 'admitted',
    route_decision: 'invoke_next',
    handoff_kind_for_test: 'N7ToN8Handoff',
    handoff_payload_for_test: {
      topic_question_contract_ref: contractRef,
      topic_question_contract_hash: currentContractHash,
      active_candidate_ref: candidateRef,
      active_candidate_hash: 'a'.repeat(64),
      selected_research_slice_ref: sliceRef,
      selected_research_slice_hash: 'b'.repeat(64),
    },
    authority_ref: contractRef,
    hashes: {
      frozen_input_hash: 'fih',
      execution_spec_hash: 'esh',
      semantic_artifact_hash: null,
      runtime_admission_hash: null,
      gate_result_hash: 'grh',
      authority_hash: currentContractHash,
      handoff_hash: null,
      route_hash: 'rh',
    },
  });
  await harness.invokeNode({
    ...bootstrapRequest(),
    node_id: N7,
    node_attempt_id: 'node_attempt_n7_reviewed_after_refinement',
    created_by: 'human',
    frozen_input: {
      input_contract: 'N9ToN7RefinementHandoff@v1',
      snapshot_kind: 'topic_question_candidate_set',
      source_refs: [ref('topic_question_candidate_set', 'candidate_set_reviewed_refinement')],
      payload: {
        input_mode: 'refinement_from_n9',
        previous_topic_question_contract_ref: previousContractRef,
        previous_topic_question_contract_hash: 'c'.repeat(64),
        question_refinement: {
          schema_version: 'TopicSelectionV1bN9QuestionRefinement@v1',
          refinement_id: 'refinement_reviewed_coord',
          actor: { actor_type: 'human', actor_id: 'researcher_coord' },
          rationale: 'Freeze fixed-coverage evaluation.',
          updates: { metrics: ['Brier Score', 'harmful-routing rate at fixed coverage'] },
        },
      },
    },
  });
  const decisionRef = ref('research_checkpoint_decision', 'question_loopback_decision');
  const checkpointRef = ref('research_checkpoint', 'question_loopback_checkpoint');
  researchCheckpointStatus.current = {
    title_card_id: CARD,
    checkpoint_chain: [],
    current_checkpoint: {
      research_checkpoint_id: checkpointRef.ref_id,
      title_card_id: CARD,
      checkpoint_kind: 'question_contract',
      target_ref: contractRef,
      target_snapshot_hash: '8'.repeat(64),
      decision_authority_ref: decisionRef,
      required_action_refs: [],
      status: 'decided',
    },
    current_packet: {
      research_checkpoint_id: checkpointRef.ref_id,
      checkpoint_kind: 'question_contract',
      target_ref: contractRef,
      target_snapshot_hash: '8'.repeat(64),
      decision: {
        research_checkpoint_decision_id: decisionRef.ref_id,
        decision: 'loopback',
        loopback_target: 'question_contract',
        loopback_refs: [contractRef],
      },
    },
  };

  const state = await coordinator.getRunState(RUN);
  assert.equal(state.next_node_id, N7);
  assert.deepEqual(state.recovery_frontier, {
    kind: 'n6_refinement_delta_debate',
    target_node_id: N7,
    source: 'question_checkpoint_loopback',
    source_decision_ref: decisionRef,
    checkpoint_ref: checkpointRef,
    target_contract_ref: contractRef,
  });

  const report = await coordinator.advanceUntilBlocked({ workflow_run_id: RUN });
  assert.equal(report.halt.reason, 'delta_debate_required');
  assert.equal(report.halt.node_id, N7);
  assert.equal(harness.invocations.filter((request) => request.node_id === N8).length, 0);

  harness.route(N7, (request) => {
    if ((request.frozen_input.payload as { input_mode?: string }).input_mode !== 'reviewed_refinement') {
      return null;
    }
    researchCheckpointStatus.current = {
      title_card_id: CARD,
      checkpoint_chain: [],
      current_checkpoint: {
        research_checkpoint_id: 'fresh_question_checkpoint',
        title_card_id: CARD,
        checkpoint_kind: 'question_contract',
        target_ref: contractRef,
        target_snapshot_hash: '9'.repeat(64),
        decision_authority_ref: null,
        required_action_refs: [],
        status: 'pending',
      },
      current_packet: null,
    };
    return {
      gate_status: 'admitted_with_warnings',
      route_decision: 'invoke_next',
      handoff_kind_for_test: 'N7ToN8Handoff',
      handoff_payload_for_test: {
        topic_question_contract_ref: contractRef,
        topic_question_contract_hash: currentContractHash,
        active_candidate_ref: candidateRef,
        active_candidate_hash: 'a'.repeat(64),
        selected_research_slice_ref: sliceRef,
        selected_research_slice_hash: 'b'.repeat(64),
      },
      authority_ref: contractRef,
      hashes: {
        frozen_input_hash: request.frozen_input.frozen_input_hash ?? 'fih',
        execution_spec_hash: 'esh',
        semantic_artifact_hash: 'delta_support_hash',
        runtime_admission_hash: 'delta_runtime_hash',
        gate_result_hash: 'grh',
        authority_hash: currentContractHash,
        handoff_hash: null,
        route_hash: 'rh',
      },
    };
  });
  let releaseDelta!: () => void;
  if (mode === 'cli_timeout') {
    const paused = new Promise<void>(resolve => { releaseDelta = resolve; });
    t.after(() => releaseDelta());
    const run = n6RefinementDeltaDebateRuntime.runDebate.bind(n6RefinementDeltaDebateRuntime);
    n6RefinementDeltaDebateRuntime.runDebate = async request => {
      const result = await run(request);
      await paused;
      return result;
    };
  }
  const recoveryInput: Parameters<typeof coordinator.advanceUntilBlocked>[0] = {
    workflow_run_id: RUN,
    max_steps: 1,
    node_timeout_ms: mode === 'cli_timeout' ? 20 : undefined,
    node_inputs: {
      [N7]: cli ? { execution_spec: { execution_mode: 'codex_cli', model_option_id: null } } : {
        debate: {
          kind: 'n6_refinement_delta',
          execution_mode: 'mocked_llm',
          run_mode: 'test',
          role_outputs: {},
        },
      },
    },
  };
  let recovered = await coordinator.advanceUntilBlocked(recoveryInput);
  if (mode === 'cli_timeout') {
    assert.equal(recovered.halt.reason, 'node_timeout');
    assert.equal((await coordinator.advanceUntilBlocked(recoveryInput)).halt.reason, 'node_in_flight');
    assert.equal(n6RefinementDeltaDebateRuntime.calls.length, 1);
    releaseDelta();
    await new Promise(resolve => setTimeout(resolve, 0));
    recovered = await coordinator.advanceUntilBlocked(recoveryInput);
  }
  assert.deepEqual(recovered.steps.map((step) => step.node_id), mode === 'cli_timeout' ? [] : [N7]);
  assert.equal(n6RefinementDeltaDebateRuntime.calls.length, 1);
  assert.equal(n6RefinementDeltaDebateRuntime.calls[0]!.execution_mode, cli ? 'codex_cli' : 'mocked_llm');
  if (cli) assert.equal(n6RefinementDeltaDebateRuntime.calls[0]!.role_outputs, undefined);
  assert.deepEqual(n6RefinementDeltaDebateRuntime.calls[0]!.context.changed_fields, ['metrics']);
  const reviewedRequest = harness.invocations.at(-1)!;
  assert.equal(reviewedRequest.frozen_input.input_contract, 'N7ReviewedRefinement@v1');
  assert.equal((reviewedRequest.frozen_input.payload as { input_mode?: string }).input_mode, 'reviewed_refinement');
  assert.equal(reviewedRequest.semantic_artifacts?.[0]?.slot_id, 'n7_n6_refinement_delta_admission');
  assert.equal(reviewedRequest.created_by, 'human');
  assert.equal(recovered.run_state.next_node_id, null);
  assert.equal(recovered.run_state.recovery_frontier, null);
  assert.equal(harness.invocations.filter((request) => request.node_id === N8).length, 0);

  // Canonical no-op recovery takes the same reviewed-refinement path but must not run Debate.
  topicQuestionRepository.plans.set(previousContractRef.ref_id, {
    ...topicQuestionRepository.plans.get(previousContractRef.ref_id),
    metrics: ['Brier Score', 'harmful-routing rate at fixed coverage'],
  });
  const noOpDecisionRef = ref('research_checkpoint_decision', 'question_loopback_no_op_decision');
  researchCheckpointStatus.current = {
    title_card_id: CARD,
    checkpoint_chain: [],
    current_checkpoint: {
      research_checkpoint_id: 'question_loopback_no_op_checkpoint',
      title_card_id: CARD,
      checkpoint_kind: 'question_contract',
      target_ref: contractRef,
      target_snapshot_hash: '4'.repeat(64),
      decision_authority_ref: noOpDecisionRef,
      required_action_refs: [],
      status: 'decided',
    },
    current_packet: {
      research_checkpoint_id: 'question_loopback_no_op_checkpoint',
      checkpoint_kind: 'question_contract',
      target_ref: contractRef,
      target_snapshot_hash: '4'.repeat(64),
      decision: {
        research_checkpoint_decision_id: noOpDecisionRef.ref_id,
        decision: 'loopback',
        loopback_target: 'question_contract',
        loopback_refs: [contractRef],
      },
    },
  };
  const noOpRecovered = await coordinator.advanceUntilBlocked({
    workflow_run_id: RUN,
    max_steps: 1,
  });
  assert.deepEqual(noOpRecovered.steps.map((step) => step.node_id), [N7]);
  assert.equal(n6RefinementDeltaDebateRuntime.calls.length, 1, 'canonical no-op does not run Debate');
  assert.equal(harness.invocations.at(-1)!.semantic_artifacts, undefined);
  assert.equal(harness.invocations.at(-1)!.run_mode, undefined);
  assert.equal(harness.invocations.filter((request) => request.node_id === N8).length, 0);
});
}

/** Minimal gate-draft semantic-artifact descriptor the debate stubs return — the coordinator only
 *  ATTACHES it to the node request (the stub harness does not validate its content). */
function stubGateDraft(slotId: string): TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef {
  return {
    slot_id: slotId,
    allowed_effect: 'model_draft_for_gate',
    runtime_provenance_class: 'runtime_verified',
    support_artifact_ref: ref('artifact_ref', `gate_draft_${slotId}`),
  } as unknown as TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
}

/** Stub N6 divergent-debate runtime: records calls + returns a scriptable result (default completed). */
class StubN6DebateRuntime {
  readonly calls: GenerateTopicSelectionV1bN6DivergentDebateInput[] = [];
  next: TopicSelectionV1bN6DivergentDebateRunResult | null = null;
  throwError: Error | null = null;

  async runDivergentDebate(
    input: GenerateTopicSelectionV1bN6DivergentDebateInput,
  ): Promise<TopicSelectionV1bN6DivergentDebateRunResult> {
    this.calls.push(input);
    if (this.throwError) {
      throw this.throwError;
    }
    return this.next ?? ({
      status: 'completed',
      admission: { admitted: true },
      gate_draft: { status: 'succeeded', semantic_artifact: stubGateDraft('n6_question_candidate_draft') },
      loop_transcript_hash: 'n6_divergent_loop_hash',
    } as unknown as TopicSelectionV1bN6DivergentDebateRunResult);
  }
}

/** Stub N8 bounded-debate runtime: records calls + returns a scriptable result (default completed). */
class StubN8DebateRuntime {
  readonly calls: GenerateTopicSelectionV1bN8DebateInput[] = [];
  next: TopicSelectionV1bN8DebateRunResult | null = null;
  throwError: Error | null = null;

  async runDebate(
    input: GenerateTopicSelectionV1bN8DebateInput,
  ): Promise<TopicSelectionV1bN8DebateRunResult> {
    this.calls.push(input);
    if (this.throwError) {
      throw this.throwError;
    }
    return this.next ?? ({
      status: 'completed',
      admission: { admitted: true },
      gate_draft: { status: 'succeeded', semantic_artifact: stubGateDraft('n8_value_assessment_draft') },
      loop_transcript_hash: 'n8_bounded_loop_hash',
    } as unknown as TopicSelectionV1bN8DebateRunResult);
  }
}

class StubN6RefinementDeltaDebateRuntime {
  readonly calls: GenerateTopicSelectionV1bN6RefinementDeltaDebateInput[] = [];
  next: TopicSelectionV1bN6RefinementDeltaDebateRunResult | null = null;

  async runDebate(
    input: GenerateTopicSelectionV1bN6RefinementDeltaDebateInput,
  ): Promise<TopicSelectionV1bN6RefinementDeltaDebateRunResult> {
    this.calls.push(input);
    return this.next ?? ({
      status: 'completed',
      admission: { verdict: 'admit_unchanged' },
      admission_hash: 'delta_admission_hash',
      semantic_artifact: {
        ...stubGateDraft('n7_n6_refinement_delta_admission'),
        allowed_effect: 'support_only',
      },
      replayed: false,
    } as unknown as TopicSelectionV1bN6RefinementDeltaDebateRunResult);
  }
}

class StubTopicQuestionRecoveryRepository {
  readonly contracts = new Map<string, Record<string, unknown>>();
  readonly plans = new Map<string, Record<string, unknown>>();

  async findTopicQuestionContractById(id: string): Promise<Record<string, unknown> | null> {
    return this.contracts.get(id) ?? null;
  }

  async findAnswerabilityPlanByContractId(id: string): Promise<Record<string, unknown> | null> {
    return this.plans.get(id) ?? null;
  }
}

function makeSubject() {
  const controlPlane = new StubControlPlane();
  const harness = new StubHarness(controlPlane);
  const researchCheckpointStatus = new StubResearchCheckpointStatus();
  const n6DivergentDebateRuntime = new StubN6DebateRuntime();
  const n8BoundedDebateRuntime = new StubN8DebateRuntime();
  const n6RefinementDeltaDebateRuntime = new StubN6RefinementDeltaDebateRuntime();
  const topicQuestionRepository = new StubTopicQuestionRecoveryRepository();
  const coordinator = new TopicSelectionV1bRunCoordinatorService({
    harness,
    controlPlane: controlPlane as never,
    researchCheckpointStatus: researchCheckpointStatus as never,
    topicQuestionRepository: topicQuestionRepository as never,
    n6DivergentDebateRuntime: n6DivergentDebateRuntime as never,
    n8BoundedDebateRuntime: n8BoundedDebateRuntime as never,
    n6RefinementDeltaDebateRuntime: n6RefinementDeltaDebateRuntime as never,
  });
  return {
    controlPlane,
    harness,
    coordinator,
    researchCheckpointStatus,
    n6DivergentDebateRuntime,
    n8BoundedDebateRuntime,
    n6RefinementDeltaDebateRuntime,
    topicQuestionRepository,
  };
}

function bootstrapRequest(): TopicSelectionV1bWorkflowHarnessRunRequest {
  const frozen = {
    input_contract: 'V1aToV1bInputBundleFrozenRef@v1',
    snapshot_kind: 'v1a_valid_need_bundle',
    source_refs: [ref('v1a_valid_need_bundle', 'bundle_1')],
    payload: { v1b_input_bundle_id: 'bundle_1' },
  };
  return {
    schema_version: TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_RUN_REQUEST_SCHEMA_VERSION,
    title_card_id: CARD,
    workflow_run_id: RUN,
    node_attempt_id: 'node_attempt_n1_1',
    node_id: N1,
    policy_version: 'topic-selection-v1b-node-policy-v1',
    frozen_input: { ...frozen, frozen_input_hash: sha256Text(stableStringify(frozen)) },
    created_by: 'system',
  };
}

// T-123 DP-3.6: an N8 debate-trigger loopback re-enters N7 in feedback_from_n8 mode. The
// coordinator must assemble that frozen input from the N8 loopback's N8ToN7Feedback artifact
// (input_mode override + n8_feedback_ref / record hash / payload hash + the ref in source_refs).

test('a timed-out invocation still in flight blocks re-advance until it settles (no duplicate attempt)', async () => {
  const { harness, coordinator } = makeSubject();
  harness.on(N1, { gate_status: 'admitted', route_decision: 'invoke_next', handoff_kind_for_test: 'N1ToN2Handoff' });
  harness.hangNodes.add(N1);

  const first = await coordinator.advanceUntilBlocked({
    workflow_run_id: RUN,
    bootstrap_request: bootstrapRequest(),
    node_timeout_ms: 30,
  });
  assert.equal(first.halt.reason, 'node_timeout');

  // the orphaned invocation has not landed its trace — re-advancing must NOT re-invoke
  const second = await coordinator.advanceUntilBlocked({
    workflow_run_id: RUN,
    bootstrap_request: bootstrapRequest(),
    node_timeout_ms: 30,
  });
  assert.equal(second.halt.reason, 'node_in_flight');
  assert.equal(second.halt.node_id, N1);
  assert.equal(harness.invocations.filter((request) => request.node_id === N1).length, 0);

  // let the orphan settle (trace lands), then advance converges from the projection
  harness.releaseHangs(N1);
  await new Promise((resolve) => setTimeout(resolve, 10));
  const third = await coordinator.advanceUntilBlocked({ workflow_run_id: RUN, bootstrap_request: bootstrapRequest() });
  assert.equal(third.halt.reason, 'human_node');
  assert.equal(harness.invocations.filter((request) => request.node_id === N1).length, 1);
});

// W-02: the terminal-node coverage the existing suite lacked. The N11 recipe entry
// (publish-v1c-input-bundle -> n10_handoff_hash) is present in HANDOFF_BUILDER_TABLE and
// passes the module-load coverage assertion, but nothing drove the chain THROUGH N11 to
// stop_v1b_complete. This drives the full clean (no-debate) N1->N11 happy path and asserts
// the deterministic tail (N9/N10/N11) auto-advances off the recipe and the run completes.
test('drives the full N1..N11 chain to stop_v1b_complete and reports run completion', async () => {
  const { harness, coordinator, controlPlane } = makeSubject();
  harness.on(N1, { gate_status: 'admitted', route_decision: 'invoke_next', handoff_kind_for_test: 'N1ToN2Handoff' });
  harness.on(N2, { gate_status: 'admitted', route_decision: 'invoke_next', handoff_kind_for_test: 'N2ToN3Handoff' });
  harness.on(N3, { gate_status: 'admitted', route_decision: 'invoke_next', handoff_kind_for_test: 'N3ToN4Handoff' });
  harness.on(N4, { gate_status: 'admitted', route_decision: 'invoke_next', handoff_kind_for_test: 'N4ToN5Handoff' });
  harness.on(N5, { gate_status: 'admitted', route_decision: 'invoke_next', handoff_kind_for_test: 'N5ToN6Handoff' });
  harness.on(N6, { gate_status: 'admitted', route_decision: 'invoke_next', handoff_kind_for_test: 'N6ToN7Handoff' });
  harness.on(N7, { gate_status: 'admitted', route_decision: 'invoke_next', handoff_kind_for_test: 'N7ToN8Handoff' });
  harness.on(N8, { gate_status: 'admitted', route_decision: 'invoke_next', handoff_kind_for_test: 'N8ToN9Handoff' });
  harness.on(N9, { gate_status: 'admitted', route_decision: 'invoke_next', handoff_kind_for_test: 'N9ToN10Handoff' });
  harness.on(N10, { gate_status: 'admitted', route_decision: 'invoke_next', handoff_kind_for_test: 'N10ToN11Handoff' });
  // N11 publishes the v1c input bundle and is terminal: it routes stop_v1b_complete.
  harness.on(N11, { gate_status: 'admitted', route_decision: 'stop_v1b_complete' });

  // N1 bootstrap -> human halt at N2
  const n1Report = await coordinator.advanceUntilBlocked({ workflow_run_id: RUN, bootstrap_request: bootstrapRequest() });
  assert.equal(n1Report.halt.node_id, N2);
  await harness.invokeNode({ ...bootstrapRequest(), node_id: N2, node_attempt_id: 'node_attempt_n2_human' });

  // N3 (auto) -> N4 (model draft) -> human halt at N5
  const n4Report = await coordinator.advanceUntilBlocked({
    workflow_run_id: RUN,
    node_inputs: { [N4]: { draft_payload: { slice: 'opt' } } },
  });
  assert.equal(n4Report.halt.node_id, N5);
  const n5 = await harness.invokeNode({ ...bootstrapRequest(), node_id: N5, node_attempt_id: 'node_attempt_n5_human' });

  // The N8 recipe requires N7's N7->N8 context projection artifact (required_projection_kind);
  // the real N7 runner records it — simulate that so the N8 request can be assembled.
  await controlPlane.recordArtifactRef({
    artifact_kind: 'diagnostic',
    workflow_run_id: RUN,
    payload: { projection_kind: 'v1b_n7_to_n8_topic_question_contract_context' },
  });

  // N6 (model draft) -> N7 (auto) -> N8 (model draft) -> N9/N10/N11 (deterministic auto) -> complete
  const report = await coordinator.advanceUntilBlocked({
    workflow_run_id: RUN,
    node_inputs: {
      [N6]: { debate: N6_INITIAL_DEBATE_INPUT },
      [N8]: { draft_payload: { ...buildN8CalibrationMockDraft(ref('topic_question_contract', 'q'), { total_score: 80, confidence: 0.8 }) } },
    },
  });

  assert.deepEqual(report.steps.map((step) => step.node_id), [N6, N7, N8, N9, N10, N11]);
  assert.equal(report.halt.reason, 'run_complete');
  assert.equal(report.halt.node_id, N11);
  assert.match(report.halt.message, /stop_v1b_complete/);
  assert.equal(report.run_state.run_complete, true);
  assert.equal(report.run_state.last_completed_node_id, N11);
  assert.equal(report.run_state.next_node_id, null);

  const n6Request = harness.invocations.find((request) => request.node_id === N6)!;
  assert.deepEqual(
    n6Request.frozen_input.source_refs.filter((sourceRef) => sourceRef.ref_id === n5.authority_ref?.ref_id),
    [n5.authority_ref],
    'N6 carries the predecessor authority unchanged without an invented snapshot alias',
  );

  // N11 was auto-driven exactly once and assembled its frozen input from the N10 handoff hash —
  // exercising the W-02 recipe entry (handoff_hash_key: 'n10_handoff_hash').
  const n11Requests = harness.invocations.filter((request) => request.node_id === N11);
  assert.equal(n11Requests.length, 1);
  const n11Payload = n11Requests[0]!.frozen_input.payload as Record<string, unknown>;
  assert.equal(n11Payload.n10_handoff_hash, `handoff_hash_${N10}`);
});

// W-04: the race the nonce guard actually defends — two CONCURRENT same-(run, nonce) submissions
// fired without an intervening await. The per-run mutex must serialize them so exactly one is
// accepted (this is the regression a future withRunLock refactor could silently break).
test('W-04: concurrent same-(run, nonce) submissions accept exactly one (race-safe)', async () => {
  const { coordinator } = makeSubject();
  let ran = 0;
  const submit = () => coordinator.runHumanSubmissionExclusive(RUN, 'nonce-race', async () => { ran += 1; return 'ok'; });
  // Both promises are created before either is awaited — they contend for the same run lock.
  const [a, b] = await Promise.allSettled([submit(), submit()]);
  assert.deepEqual([a.status, b.status].sort(), ['fulfilled', 'rejected']);
  const rejected = (a.status === 'rejected' ? a : b) as PromiseRejectedResult;
  assert.match(String((rejected.reason as Error)?.message ?? rejected.reason), /already accepted/);
  assert.equal(ran, 1, 'only one submission body ran');
});

// T-127 W-07 item (a): caller-side debate orchestration. The harness DETECTS + ROUTES the N6
// n6_debate_escalation loopback (warning N6_DEBATE_ESCALATION_RECOMMENDED) and the N8 n8_feedback_to_n7
// debate loopback; the coordinator now DRIVES the debate runtime caller-side and feeds its
// runtime_verified gate-draft back into the node so the existing gate admits it.

const N6_DEBATE_INPUT = {
  kind: 'n6_divergent' as const,
  execution_mode: 'mocked_llm' as const,
  generation_mode: 'regeneration_after_n6_gate_failure' as const,
  role_outputs: {},
};

const N6_INITIAL_DEBATE_INPUT = {
  ...N6_DEBATE_INPUT, generation_mode: 'initial_from_n5' as const, execution_mode: 'codex_assisted' as const,
};

// --- T-128 W-15: provisional sign-off gate (O-1 / D1c) + loopback budget raise (O-2) -----------

test('W-15 O-2: an audited budget raise lifts the exhausted halt (and the halt names the raise route)', async () => {
  const { harness, coordinator } = makeSubject();
  harness.on(N1, { gate_status: 'admitted', route_decision: 'invoke_next', handoff_kind_for_test: 'N1ToN2Handoff' });
  harness.on(N2, { gate_status: 'admitted', route_decision: 'invoke_next', handoff_kind_for_test: 'N2ToN3Handoff' });
  harness.on(N3, { gate_status: 'admitted', route_decision: 'invoke_next', handoff_kind_for_test: 'N3ToN4Handoff' });
  harness.on(N4, { gate_status: 'admitted', route_decision: 'invoke_next', handoff_kind_for_test: 'N4ToN5Handoff' });
  harness.on(N5, { gate_status: 'admitted', route_decision: 'invoke_next', handoff_kind_for_test: 'N5ToN6Handoff' });
  harness.route(N6, () => ({ gate_status: 'blocked', route_decision: 'loopback' }));

  await coordinator.advanceUntilBlocked({ workflow_run_id: RUN, bootstrap_request: bootstrapRequest() });
  await harness.invokeNode({ ...bootstrapRequest(), node_id: N2, node_attempt_id: 'node_attempt_n2_human' });
  await coordinator.advanceUntilBlocked({ workflow_run_id: RUN, node_inputs: { [N4]: { draft_payload: { slice: 'opt' } } } });
  await harness.invokeNode({ ...bootstrapRequest(), node_id: N5, node_attempt_id: 'node_attempt_n5_human' });
  // Two blocked loopback attempts consume the default budget of 2.
  const first = await coordinator.advanceUntilBlocked({ workflow_run_id: RUN, node_inputs: { [N6]: { debate: N6_INITIAL_DEBATE_INPUT } } });
  assert.equal(first.halt.reason, 'harness_loopback');
  const second = await coordinator.advanceUntilBlocked({ workflow_run_id: RUN, retry_node_id: N6, node_inputs: { [N6]: { draft_payload: { candidates: [] } } } });
  assert.equal(second.halt.reason, 'harness_loopback');

  const exhausted = await coordinator.advanceUntilBlocked({ workflow_run_id: RUN, retry_node_id: N6, node_inputs: { [N6]: { draft_payload: { candidates: [] } } } });
  assert.equal(exhausted.halt.reason, 'loopback_budget_exhausted');
  assert.equal(exhausted.halt.pending_retry_node_id, N6);
  assert.match(exhausted.halt.message, /loopback-budget-raises/);

  await coordinator.recordLoopbackBudgetRaise({
    workflow_run_id: RUN,
    payload: {
      schema_version: 'TopicSelectionLoopbackBudgetRaise@v1',
      raise_id: 'raise_n6_1',
      workflow_run_id: RUN,
      node_id: N6,
      raised_to: 3,
      rationale: 'One more regeneration round is warranted.',
      raised_by: { actor_type: 'human', actor_id: 'operator_alice' },
      raised_at: '2026-07-03T12:30:00.000Z',
    },
  });
  const afterRaise = await coordinator.advanceUntilBlocked({ workflow_run_id: RUN, retry_node_id: N6, node_inputs: { [N6]: { draft_payload: { candidates: [] } } } });
  assert.equal(afterRaise.halt.reason, 'harness_loopback', 'the raised budget admits a third loopback attempt');
});

test('predictNextAttemptId advances past terminally failed codex_cli attempts without skipping interrupted or succeeded claims', async () => {
  const { controlPlane, coordinator } = makeSubject();
  const baseId = `node_attempt_${RUN}_assess_topic_value_v1`;
  const recordClaim = async (stableKey: string, invocationAttemptId: string, identityHash: string) => {
    const payload = {
      schema_version: 'TopicSelectionCodexAttemptClaim@v1',
      identity_hash: identityHash,
      node_id: N8,
      invocation_attempt_id: invocationAttemptId,
      owner: 'owner-1',
    };
    await controlPlane.recordArtifactRef({
      artifact_kind: 'diagnostic',
      workflow_run_id: RUN,
      stable_key: stableKey,
      payload,
      checksum: canonicalHash(payload),
    });
  };
  const recordOutcome = async (stableKey: string, invocationAttemptId: string, identityHash: string, status: 'failed' | 'succeeded') => {
    const payload = {
      schema_version: 'TopicSelectionCodexAttemptOutcome@v1',
      identity_hash: identityHash,
      node_id: N8,
      invocation_attempt_id: invocationAttemptId,
      owner: 'owner-1',
      outcome: { status, trace_events: [] },
    };
    await controlPlane.recordArtifactRef({
      artifact_kind: 'diagnostic',
      workflow_run_id: RUN,
      stable_key: `${stableKey}:outcome`,
      payload,
      checksum: canonicalHash(payload),
    });
  };

  // 1. Fresh node starts at _1.
  let state = await coordinator.getRunState(RUN);
  assert.equal(coordinator.predictNextAttemptId(state, N8), `${baseId}_1`);

  // 2. Unfinished / interrupted claim on _1 must NOT skip _1 (preserves ambiguity fail-closed guard).
  await recordClaim('codex-attempt:hash1', `${baseId}_1.n8_value_assessment_draft.runtime_draft`, 'id-hash-1');
  state = await coordinator.getRunState(RUN);
  assert.equal(coordinator.predictNextAttemptId(state, N8), `${baseId}_1`);

  // 3. Once _1 terminates with outcome.status='failed', next attempt advances cleanly to _2.
  await recordOutcome('codex-attempt:hash1', `${baseId}_1.n8_value_assessment_draft.runtime_draft`, 'id-hash-1', 'failed');
  state = await coordinator.getRunState(RUN);
  assert.equal(coordinator.predictNextAttemptId(state, N8), `${baseId}_2`);

  // 4. A succeeded outcome on _2 without a harness trace stays on _2 so exact replay avoids double-spend.
  await recordClaim('codex-attempt:hash2', `${baseId}_2.n8_value_assessment_draft.runtime_draft`, 'id-hash-2');
  await recordOutcome('codex-attempt:hash2', `${baseId}_2.n8_value_assessment_draft.runtime_draft`, 'id-hash-2', 'succeeded');
  state = await coordinator.getRunState(RUN);
  assert.equal(coordinator.predictNextAttemptId(state, N8), `${baseId}_2`);

  // 5. Once _2 lands a blocked harness trace (attempt_count=1 while maxTraceOrdinal=2), next attempt advances to _3.
  await controlPlane.recordArtifactRef({
    artifact_kind: 'trace',
    workflow_run_id: RUN,
    payload: {
      payload_schema: 'TopicSelectionV1bWorkflowHarnessTracePayload@v1',
      node_id: N8,
      node_attempt_id: `${baseId}_2`,
      request: { node_id: N8, workflow_run_id: RUN, node_attempt_id: `${baseId}_2`, title_card_id: CARD },
      result: { node_id: N8, workflow_run_id: RUN, node_attempt_id: `${baseId}_2`, gate_status: 'blocked', route_decision: 'blocked', blockers: [], warnings: [], hashes: {} },
      created_at: '2026-06-12T00:01:00.000Z',
    },
  });
  state = await coordinator.getRunState(RUN);
  assert.equal(coordinator.predictNextAttemptId(state, N8), `${baseId}_3`);
});
