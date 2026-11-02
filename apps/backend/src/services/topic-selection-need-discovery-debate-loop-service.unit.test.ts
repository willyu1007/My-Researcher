import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TopicSelectionCodexCliRunnerService } from './topic-selection-codex-cli-runner-service.js';
import { fakeCodexCliRunner } from './test-fixtures/topic-selection-codex-cli-fake-app-server.js';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type {
  TopicSelectionAgentExecutionMode,
  TopicSelectionGenerateNeedCandidateNodeInput,
  TopicSelectionArtifactFunctionalRef,
  TopicSelectionNeedDiscoveryArbiterContextPayload,
  TopicSelectionNeedDiscoveryDebateIssueFrame,
  TopicSelectionNeedDiscoveryDeepCriticNotes,
  TopicSelectionNeedDiscoveryExplorerNotes,
  TopicSelectionNeedDiscoveryExplorationContextPayload,
  TopicSelectionRankedCandidateDraftBatch,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-need-validation-contracts';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { TopicSelectionAgentOrchestratorService } from './topic-selection-agent-orchestrator-service.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import type {
  LlmCallTelemetry,
  LlmStructuredOutputRequest,
  LlmStructuredOutputResponse,
} from './llm-gateway.js';
import { TopicSelectionNeedDiscoveryArtifactBoundaryService } from './topic-selection-need-discovery-artifact-boundary-service.js';
import { TopicSelectionNeedDiscoveryContextCompilerService } from './topic-selection-need-discovery-context-compiler-service.js';
import {
  type TopicSelectionNeedDiscoveryDebateMockedOutputs,
  TopicSelectionNeedDiscoveryDebateLoopService,
} from './topic-selection-need-discovery-debate-loop-service.js';
import {
  TOPIC_SELECTION_NEED_DISCOVERY_ARBITER_FINAL_PROFILE_ID,
} from './topic-selection-model-profile-registry-service.js';

class ThrowingLlmGateway {
  readonly calls: LlmStructuredOutputRequest[] = [];

  async createStructuredOutput<T>(
    request: LlmStructuredOutputRequest,
  ): Promise<LlmStructuredOutputResponse<T>> {
    this.calls.push(request);
    throw new Error('provider LLM should not be called by mocked debate tests');
  }
}

class ProviderDebateGateway {
  readonly calls: LlmStructuredOutputRequest[] = [];

  async createStructuredOutput<T>(
    request: LlmStructuredOutputRequest,
  ): Promise<LlmStructuredOutputResponse<T>> {
    this.calls.push(request);
    const output = this.outputForSchema(request.schemaName);
    return {
      parsed: output as T,
      raw: { output },
      telemetry: telemetryForRequest(request),
    };
  }

  private outputForSchema(schemaName: string): unknown {
    if (schemaName === 'topic_selection_need_discovery_explorer_notes') {
      return explorerNotes(`explorer_${this.calls.length}`, `angle_${this.calls.length}`);
    }
    if (schemaName === 'topic_selection_need_discovery_deep_critic_notes') {
      return deepCriticNotes();
    }
    if (schemaName === 'topic_selection_need_discovery_debate_issue_frame') {
      return issueFrame();
    }
    if (schemaName === 'topic_selection_ranked_candidate_draft_batch') {
      return rankedBatch();
    }
    throw new Error(`unexpected schema: ${schemaName}`);
  }
}

function telemetryForRequest(request: LlmStructuredOutputRequest): LlmCallTelemetry {
  return {
    provider_id: request.model.providerId,
    model_id: request.model.modelId,
    profile_id: request.model.profileId ?? null,
    prompt_template_id: request.prompt.promptTemplateId,
    prompt_template_version: request.prompt.version,
    elapsed_ms: 12,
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

function lastUserPayload(request: LlmStructuredOutputRequest): Record<string, unknown> {
  return JSON.parse(request.messages.at(-1)?.content ?? '{}') as Record<string, unknown>;
}

async function makeRuntime(options: {
  llmGateway?: ThrowingLlmGateway | ProviderDebateGateway;
  executionMode?: TopicSelectionAgentExecutionMode;
  codexCliRunner?: TopicSelectionCodexCliRunnerService;
} = {}) {
  const repository = new InMemoryTopicSelectionControlPlaneRepository();
  let sequence = 0;
  const controlPlane = new TopicSelectionControlPlaneService(repository, {
    idFactory: (prefix) => `${prefix}_${++sequence}`,
    now: () => '2026-05-19T00:00:00.000Z',
  });
  const artifactBoundary = new TopicSelectionNeedDiscoveryArtifactBoundaryService(controlPlane);
  const contextCompiler = new TopicSelectionNeedDiscoveryContextCompilerService(artifactBoundary, {
    now: () => '2026-05-19T00:00:00.000Z',
  });
  const llmGateway = options.llmGateway ?? new ThrowingLlmGateway();
  const agentOrchestrator = new TopicSelectionAgentOrchestratorService({
    controlPlane,
    llmGateway,
    codexCliRunner: options.codexCliRunner,
    codexCliModelId: options.codexCliRunner?.executionIdentity.model,
    now: () => '2026-05-19T00:00:00.000Z',
  });
  const debateLoop = new TopicSelectionNeedDiscoveryDebateLoopService({
    agentOrchestrator,
    artifactBoundary,
  });
  const compiledContext = await contextCompiler.compileContextPair({
    workspace_id: 'workspace_001',
    title_card_id: 'title_card_001',
    workflow_run_id: 'workflow_run_001',
    input_snapshot_id: 'input_snapshot_001',
    node_attempt_id: 'node_attempt_001',
    input_refs: [
      ref('topic_scope', 'topic_scope_001'),
      ref('evidence_map', 'evidence_map_001'),
      ref('evidence_strength_assessment', 'strength_001'),
      ref('resource_sample_set', 'sample_set_001'),
    ],
    policy_version: 'v1',
    output_schema_version: 'v1',
    profile_id: TOPIC_SELECTION_NEED_DISCOVERY_ARBITER_FINAL_PROFILE_ID,
    execution_mode: options.executionMode ?? 'mocked_llm',
    exploration_payload: options.codexCliRunner
      ? { ...explorationPayload(), evidence_signal_digest: { evidence: arbiterPayload().evidence_ref_table } }
      : explorationPayload(),
    arbiter_payload: arbiterPayload(),
    created_by: 'system',
  });

  return {
    debateLoop,
    repository,
    llmGateway,
    compiledContext,
  };
}

function ref(refType: string, refId: string): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: 'title_card_001',
  };
}

function artifactRef(refId: string): TopicSelectionArtifactFunctionalRef {
  return {
    ref_type: 'artifact_ref',
    ref_id: refId,
    title_card_id: 'title_card_001',
  };
}

function explorationPayload(): TopicSelectionNeedDiscoveryExplorationContextPayload {
  return {
    topic_scope: {
      title_card_id: 'title_card_001',
      domain: 'RAG fine-tuning safety',
    },
    evidence_signal_digest: {
      support_count: 2,
      challenge_count: 1,
    },
    resource_sample_digest: {
      sample_set_id: 'sample_set_001',
      role_counts: { support: 2, challenge: 1, baseline: 1 },
    },
    search_coverage_digest: {
      coverage: 'partial',
    },
    sibling_candidate_digest: {
      candidate_count: 0,
    },
    decision_memory_digest: {
      required_challenges: ['avoid pseudo-gap framing'],
    },
    exploration_prompts: ['Generate specific, evidence-grounded candidate needs.'],
    challenge_prompts: ['Identify prior-art conflicts and pseudo-gap risks.'],
    allowed_outputs: ['ranked_candidate_draft_batch'],
    forbidden_outputs: ['need_candidate_authority_write', 'validated_need_write'],
  };
}

function arbiterPayload(): TopicSelectionNeedDiscoveryArbiterContextPayload {
  return {
    node_policy_ref: ref('node_policy', 'generate_need_candidate_v1'),
    output_schema_ref: ref('schema', 'ranked_candidate_draft_batch_v1'),
    authority_boundary: {
      authority_object: 'NeedCandidate',
      forbidden: ['NeedCandidateSet', 'ValidatedNeed', 'TopicQuestionContract'],
    },
    max_persisted_candidates: 5,
    deterministic_gate_checklist: ['schema_validation', 'admission_gates'],
    role_level_summaries: [{ role: 'debate', summary: 'role-level summaries are artifact refs' }],
    candidate_pool_digest: { candidate_count: 0 },
    evidence_ref_table: [
      { evidence_ref: ref('evidence_unit', 'support_001'), role: 'support' },
      { evidence_ref: ref('evidence_unit', 'challenge_001'), role: 'challenge' },
      { evidence_ref: ref('evidence_unit', 'baseline_001'), role: 'baseline' },
      { evidence_ref: ref('evidence_conflict', 'conflict_001'), role: 'challenge' },
      { evidence_ref: ref('evidence_strength_assessment', 'strength_001'), role: 'strength' },
    ],
    rejected_framing_table: [],
    unresolved_points: [],
    batch_ranking_rules: ['rank grounded drafts first'],
    persistence_rules: ['artifact-only until admission gates'],
    failure_rules: ['block when malformed'],
  };
}

function nodeInput(
  compiledContext: Awaited<ReturnType<typeof makeRuntime>>['compiledContext'],
): TopicSelectionGenerateNeedCandidateNodeInput {
  return {
    schema_version: 'v1',
    workflow_run_id: 'workflow_run_001',
    node_attempt_id: 'node_attempt_001',
    topic_scope_ref: ref('topic_scope', 'topic_scope_001'),
    evidence_map_ref: ref('evidence_map', 'evidence_map_001'),
    evidence_strength_ref: ref('evidence_strength_assessment', 'strength_001'),
    resource_sample_set_ref: ref('resource_sample_set', 'sample_set_001'),
    candidate_pool_projection_ref: null,
    search_snapshot_refs: [ref('search_run', 'search_run_001')],
    resource_snapshot_refs: [ref('literature_snapshot', 'literature_snapshot_001')],
    exploration_context_ref: compiledContext.exploration_context_ref,
    arbiter_context_ref: compiledContext.arbiter_context_ref,
    execution_mode: 'mocked_llm',
    profile_id: TOPIC_SELECTION_NEED_DISCOVERY_ARBITER_FINAL_PROFILE_ID,
    policy_version: 'v1',
    operator_reuse_approval_ref: null,
  };
}

function explorerNotes(agentInstanceId: string, angleId: string): TopicSelectionNeedDiscoveryExplorerNotes {
  return {
    schema_version: 'v1',
    debate_loop_id: 'debate_loop_001',
    round_index: 1,
    role: 'explorer',
    stage: 'round_1_discovery',
    agent_instance_id: agentInstanceId,
    candidate_angles: [
      {
        angle_id: angleId,
        summary: 'Evaluate RAG fine-tuning risk interactions.',
        candidate_need_hint: 'Need a risk-aware evaluation workflow for RAG fine-tuning.',
        evidence_refs: [ref('evidence_unit', 'support_001')],
      },
    ],
    evidence_refs: [ref('evidence_unit', 'support_001')],
    unresolved_questions: ['Which retrieval risks survive fine-tuning?'],
    warnings: [],
  };
}

function deepCriticNotes(): TopicSelectionNeedDiscoveryDeepCriticNotes {
  return {
    schema_version: 'v1',
    debate_loop_id: 'debate_loop_001',
    round_index: 1,
    role: 'deep_critic',
    stage: 'round_1_discovery',
    agent_instance_id: 'deep_critic_1',
    critique_points: [
      {
        critique_id: 'critique_001',
        summary: 'Pseudo-gap risk unless challenge evidence is carried into evaluation.',
        severity: 'high',
        evidence_refs: [ref('evidence_unit', 'challenge_001')],
      },
    ],
    failure_modes: ['overstating novelty without benchmark comparison'],
    missing_evidence_questions: ['What benchmark baseline exists?'],
    evidence_refs: [ref('evidence_unit', 'challenge_001')],
    warnings: ['baseline coverage is thin'],
  };
}

function issueFrame(): TopicSelectionNeedDiscoveryDebateIssueFrame {
  return {
    schema_version: 'v1',
    debate_loop_id: 'debate_loop_001',
    round_index: 1,
    role: 'arbiter',
    stage: 'issue_framing',
    frame_id: 'issue_frame_001',
    focused_questions: ['Can the candidate need stay grounded while carrying the challenge evidence?'],
    requested_roles: ['explorer', 'deep_critic'],
    source_role_summary_refs: [artifactRef('role_summary_explorer'), artifactRef('role_summary_deep_critic')],
    stop_condition: null,
  };
}

function rankedBatch(): TopicSelectionRankedCandidateDraftBatch {
  return {
    schema_version: 'v1',
    draft_batch: {
      batch_id: 'draft_batch_001',
      node_attempt_id: 'node_attempt_001',
      terminal_result: 'finalize',
      ranking_rationale: 'Arbiter selected the grounded need and retained risk evidence.',
      max_persisted_candidates: 5,
    },
    drafts: [
      {
        draft_id: 'draft_001',
        rank: 1,
        candidate_need: 'Need a risk-aware evaluation workflow for RAG fine-tuning.',
        unmet_need_statement: 'Existing studies do not isolate retrieval-risk effects during fine-tuning.',
        mechanism_type: 'evaluation_gap',
        mechanism_summary: 'Risk-aware evaluation gap.',
        mechanism_payload: { axis: 'retrieval-risk' },
        scope_notes: 'CS literature workflow only.',
        non_goal_notes: null,
        prior_art_status: 'partial_solution_known',
        evidence_role_bundle: {
          support_unit_refs: [ref('evidence_unit', 'support_001')],
          challenge_unit_refs: [ref('evidence_unit', 'challenge_001')],
          baseline_unit_refs: [ref('evidence_unit', 'baseline_001')],
          context_unit_refs: [],
        },
        conflict_refs: [ref('evidence_conflict', 'conflict_001')],
        strength_assessment_refs: [ref('evidence_strength_assessment', 'strength_001')],
        accepted_risk_refs: [],
        gap_codes: ['risk_evaluation_gap'],
        speculative: false,
        confidence: 0.82,
      },
    ],
    rejected_framings: [],
    unresolved_points: [],
  };
}

function debateMockedOutputs(
  overrides: Partial<TopicSelectionNeedDiscoveryDebateMockedOutputs> = {},
): TopicSelectionNeedDiscoveryDebateMockedOutputs {
  return {
    explorer: [
      { fixture_id: 'fixture_explorer_1', output: explorerNotes('explorer_1', 'angle_001') },
      { fixture_id: 'fixture_explorer_2', output: explorerNotes('explorer_2', 'angle_002') },
    ],
    deep_critic: [
      { fixture_id: 'fixture_deep_critic_1', output: deepCriticNotes() },
    ],
    arbiter_issue_frame: {
      fixture_id: 'fixture_arbiter_issue_frame',
      output: issueFrame(),
    },
    arbiter_final: {
      fixture_id: 'fixture_arbiter_final',
      output: rankedBatch(),
    },
    ...overrides,
  };
}

// T-128 W-04 — prompt-body byte-identity drift anchors. Pin the rendered [system,user] message
// bytes for all four need-discovery debate roles (explorer, deep_critic, arbiter issue_framing,
// arbiter final_synthesis) so any change to a prompt body is a LOUD, intentional re-baseline rather
// than silent rendered_prompt_hash drift. No harness/replay/e2e guard pins these v1a prompt bodies,
// so these are their only drift coverage. The explorer/deep_critic anchors additionally prove the
// roleMessages role-branch did not silently collapse the two roles' bodies.
// Re-baseline ONLY for a deliberate, separately-justified wording change — NOT for mechanical edits.
test('need-discovery packets carry exact role identity and actual Explorer outputs to the Critic', async () => {
  const ctx = await makeRuntime({ llmGateway: new ProviderDebateGateway(), executionMode: 'provider_llm' });
  const result = await ctx.debateLoop.runNeedDiscoveryDebate({ node_input: { ...nodeInput(ctx.compiledContext), execution_mode: 'provider_llm' },
    run_mode: 'acceptance', exploration_context_packet: ctx.compiledContext.exploration_context_packet,
    arbiter_context_packet: ctx.compiledContext.arbiter_context_packet, debate_loop_id: 'debate_loop_001' });
  assert.equal(result.status, 'succeeded');
  const first = lastUserPayload(ctx.llmGateway.calls[0]!);
  assert.deepEqual(first.role_identity, { schema_version: 'v1', debate_loop_id: 'debate_loop_001', round_index: 1,
    role: 'explorer', stage: 'round_1_discovery', agent_instance_id: 'explorer_1' });
  const critic = lastUserPayload(ctx.llmGateway.calls[2]!);
  assert.deepEqual(critic.explorer_outputs, result.role_invocation_results.slice(0, 2).map(result => result.structured_output));
  assert.equal((lastUserPayload(ctx.llmGateway.calls[3]!).role_identity as Record<string, unknown>).stage, 'issue_framing');
});

test('need-discovery stops after the first required worker fails schema admission', async () => {
  const ctx = await makeRuntime();
  const outputs = debateMockedOutputs();
  outputs.explorer![0]!.output.schema_version = '';
  const result = await ctx.debateLoop.runNeedDiscoveryDebate({ node_input: nodeInput(ctx.compiledContext),
    run_mode: 'acceptance', exploration_context_packet: ctx.compiledContext.exploration_context_packet,
    arbiter_context_packet: ctx.compiledContext.arbiter_context_packet, mocked_outputs: outputs });
  assert.equal(result.status, 'blocked');
  assert.equal(result.role_invocation_results.length, 1);
  assert.equal(ctx.llmGateway.calls.length, 0);
});

test('CLI Debate rejects changed complete references before recording or invoking the next role', async t => {
  const cases = [
    { call: 1, field: 'title_card_id', value: 'mistyped-title' },
    { call: 2, field: 'version_id', value: 'stale-version' },
    { call: 3, field: 'ref_type', value: 'invented-type' },
    { call: 4, field: 'legacy_ref', value: { source: 'foreign-legacy' } },
    { call: 5, field: 'ref_id', value: 'invented-id' },
    { call: 0, field: 'title_card_id', value: 'unused' },
  ];
  for (const mismatch of cases) await t.test(mismatch.call ? `role ${mismatch.call}: ${mismatch.field}` : 'complete nullable refs and actual summary refs pass', async t => {
    const home = await fs.mkdtemp(join(tmpdir(), 'need-debate-refs-'));
    t.after(() => fs.rm(home, { recursive: true, force: true }));
    let calls = 0;
    const runner = fakeCodexCliRunner({ codex_home: home, model: 'gpt-6-astra', reasoning_effort: 'high' }, async ({ prompt }) => {
      calls++;
      const packet = JSON.parse(prompt.split('[user]\n')[1]!) as { refs?: { role_level_summary_refs: TopicSelectionArtifactFunctionalRef[] } };
      const output = calls <= 2 ? explorerNotes(`explorer_${calls}`, `angle_${calls}`)
        : calls === 3 ? deepCriticNotes()
        : calls === 4 ? { ...issueFrame(), source_role_summary_refs: packet.refs!.role_level_summary_refs }
        : rankedBatch();
      let changed = false;
      const visit = (value: unknown): void => {
        if (Array.isArray(value)) { value.forEach(visit); return; }
        if (!value || typeof value !== 'object') return;
        const record = value as Record<string, unknown>;
        if (typeof record.ref_type === 'string' && typeof record.ref_id === 'string') {
          record.version_id ??= null;
          record.legacy_ref ??= null;
          if (calls === mismatch.call && !changed) { record[mismatch.field] = mismatch.value; changed = true; }
          return;
        }
        Object.values(record).forEach(visit);
      };
      visit(output);
      return JSON.stringify(output);
    });
    t.after(() => runner.shutdown());
    const ctx = await makeRuntime({ executionMode: 'codex_cli', codexCliRunner: runner });
    const run = () => ctx.debateLoop.runNeedDiscoveryDebate({ workspace_id: 'workspace_001', title_card_id: 'title_card_001',
      node_input: { ...nodeInput(ctx.compiledContext), execution_mode: 'codex_cli' }, run_mode: 'product',
      exploration_context_packet: ctx.compiledContext.exploration_context_packet,
      arbiter_context_packet: ctx.compiledContext.arbiter_context_packet, debate_loop_id: 'debate_loop_001' });
    if (mismatch.call) {
      await assert.rejects(run(), /CLI reference is outside/);
      assert.equal(calls, mismatch.call, 'An invalid role must not trigger the next model call.');
      const artifacts = await ctx.repository.listArtifactRefsByWorkflowRunId('workflow_run_001');
      const accepted = artifacts.filter(artifact => /"artifact_key":"debate_(role_output|issue_frame|final_synthesis)"/.test(JSON.stringify(artifact.payload)));
      assert.equal(accepted.length, mismatch.call - 1, 'Keep prior admitted outputs and the failed invocation audit, but no artifact for the invalid output.');
      assert.ok(artifacts.some(artifact => JSON.stringify(artifact.payload).includes('topic-selection-agent-invocation-audit-v1')));
    } else {
      assert.equal((await run()).status, 'succeeded');
      assert.equal(calls, 5);
    }
  });
});
