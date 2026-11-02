import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type {
  TopicSelectionNeedDiscoveryArbiterContextPayload,
  TopicSelectionNeedDiscoveryExplorationContextPayload,
  TopicSelectionRankedCandidateDraftBatch,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-need-validation-contracts';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { InMemoryTopicSelectionNeedValidationRepository } from '../repositories/in-memory-topic-selection-need-validation-repository.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import type {
  LlmCallTelemetry,
  LlmStructuredOutputRequest,
  LlmStructuredOutputResponse,
} from './llm-gateway.js';
import { TopicSelectionAgentOrchestratorService } from './topic-selection-agent-orchestrator-service.js';
import { TopicSelectionGenerateNeedCandidateOrchestratorAdapterService } from './topic-selection-generate-need-candidate-orchestrator-adapter-service.js';
import { sha256Text } from './literature-content-processing-utils.js';
import { TopicSelectionCompressionRuntimeService } from './topic-selection-compression-runtime-service.js';
import { TOPIC_SELECTION_GENERATE_NEED_CANDIDATE_SINGLE_AGENT_PROFILE_ID } from './topic-selection-model-profile-registry-service.js';
import { TopicSelectionNeedDiscoveryArtifactBoundaryService } from './topic-selection-need-discovery-artifact-boundary-service.js';
import { TopicSelectionNeedDiscoveryContextCompilerService } from './topic-selection-need-discovery-context-compiler-service.js';
import { TopicSelectionNeedDiscoveryDebateLoopService } from './topic-selection-need-discovery-debate-loop-service.js';
import { TopicSelectionPersistNeedCandidateBatchService } from './topic-selection-persist-need-candidate-batch-service.js';
import { TopicSelectionRankedCandidateDraftBatchValidatorService } from './topic-selection-ranked-candidate-draft-batch-validator-service.js';

class StubLlmGateway {
  readonly calls: LlmStructuredOutputRequest[] = [];

  constructor(private readonly output: TopicSelectionRankedCandidateDraftBatch) {}

  async createStructuredOutput<T>(
    request: LlmStructuredOutputRequest,
  ): Promise<LlmStructuredOutputResponse<T>> {
    this.calls.push(request);
    return {
      parsed: this.output as T,
      raw: { output: this.output },
      telemetry: telemetry(),
    };
  }
}

async function makeHarness(
  executionMode: 'mocked_llm' | 'codex_assisted' | 'provider_llm' | 'codex_cli',
  overrides: {
    exploration_payload?: TopicSelectionNeedDiscoveryExplorationContextPayload;
    arbiter_payload?: TopicSelectionNeedDiscoveryArbiterContextPayload;
    compression_runtime?: TopicSelectionCompressionRuntimeService;
  } = {},
) {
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
  const needValidationRepository = new InMemoryTopicSelectionNeedValidationRepository();
  const needCandidateBatchPersistence = new TopicSelectionPersistNeedCandidateBatchService(
    needValidationRepository,
    { now: () => '2026-05-19T00:00:00.000Z' },
  );
  const llmGateway = new StubLlmGateway(rankedBatch());
  const agentOrchestrator = new TopicSelectionAgentOrchestratorService({
    controlPlane,
    llmGateway,
    now: () => '2026-05-19T00:00:00.000Z',
  });
  const draftBatchValidator = new TopicSelectionRankedCandidateDraftBatchValidatorService({
    now: () => '2026-05-19T00:00:00.000Z',
  });
  const debateLoop = new TopicSelectionNeedDiscoveryDebateLoopService({ agentOrchestrator, artifactBoundary });
  const adapter = new TopicSelectionGenerateNeedCandidateOrchestratorAdapterService({
    contextCompiler,
    agentOrchestrator,
    artifactBoundary,
    draftBatchValidator,
    needCandidateBatchPersistence,
    compressionRuntime: overrides.compression_runtime,
    debateLoop,
  });
  const compiledContext = await contextCompiler.compileContextPair({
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
    profile_id: TOPIC_SELECTION_GENERATE_NEED_CANDIDATE_SINGLE_AGENT_PROFILE_ID,
    execution_mode: executionMode,
    exploration_payload: overrides.exploration_payload ?? explorationPayload(),
    arbiter_payload: overrides.arbiter_payload ?? arbiterPayload(),
  });

  return {
    adapter,
    compiledContext,
    llmGateway,
    needValidationRepository,
    repository,
    debateLoop,
    artifactBoundary,
  };
}

function ref(refType: string, refId: string): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: 'title_card_001',
  };
}

function telemetry(): LlmCallTelemetry {
  return {
    provider_id: 'openai',
    model_id: 'gpt-test',
    profile_id: TOPIC_SELECTION_GENERATE_NEED_CANDIDATE_SINGLE_AGENT_PROFILE_ID,
    prompt_template_id: 'topic-selection-generate-need-candidate',
    prompt_template_version: 'v1',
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
      method_family_counts: {
        retrieval_augmented_generation: 1,
        fine_tuning: 1,
        risk_analysis: 1,
      },
      covered_method_families: ['fine_tuning', 'retrieval_augmented_generation', 'risk_analysis'],
      topic_method_family_targets: ['retrieval_augmented_generation', 'fine_tuning', 'hybrid_adaptation'],
    },
    search_coverage_digest: {
      coverage: 'partial',
      method_family_targets: ['retrieval_augmented_generation', 'fine_tuning', 'hybrid_adaptation'],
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
    role_level_summaries: [{ role: 'single_agent', summary: 'context-ready' }],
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

function rankedBatch(): TopicSelectionRankedCandidateDraftBatch {
  return {
    schema_version: 'v1',
    draft_batch: {
      batch_id: 'draft_batch_001',
      node_attempt_id: 'node_attempt_001',
      terminal_result: 'finalize',
      ranking_rationale: 'Grounded in support and challenge evidence.',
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

function noneViableBatch(): TopicSelectionRankedCandidateDraftBatch {
  const batch = rankedBatch();
  batch.drafts = [];
  batch.rejected_framings = [
    {
      framing_id: 'framing_001',
      reason_code: 'near_isomorphic_prior_art',
      summary: 'The inspected framing does not establish a contribution difference.',
      refs: [ref('evidence_unit', 'challenge_001')],
    },
  ];
  batch.portfolio_disposition = {
    outcome: 'none_viable',
    rationale: 'Every inspected framing collides with direct prior art.',
    confidence: 0.88,
    evidence_refs: [ref('evidence_unit', 'challenge_001')],
    rejection_reasons: [
      {
        reason_code: 'near_isomorphic_prior_art',
        summary: 'No mechanism-level difference remains.',
        evidence_refs: [ref('evidence_unit', 'challenge_001')],
      },
    ],
    reopening_conditions: ['New claim-bearing evidence establishes a mechanism-level difference.'],
    candidate_dispositions: [],
  };
  return batch;
}

function nodeInput(compiledContext: Awaited<ReturnType<typeof makeHarness>>['compiledContext']) {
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
    execution_mode: compiledContext.exploration_context_packet.execution_mode,
    profile_id: TOPIC_SELECTION_GENERATE_NEED_CANDIDATE_SINGLE_AGENT_PROFILE_ID,
    policy_version: 'v1',
    operator_reuse_approval_ref: null,
  };
}

test('CLI final admission accepts consumed Debate artifacts and rejects changed or unrelated refs', async t => {
  const baseline = await makeHarness('mocked_llm');
  const completed = await baseline.adapter.generateRankedCandidateDraftBatch({
    title_card_id: 'title_card_001', node_input: nodeInput(baseline.compiledContext), run_mode: 'acceptance',
    mocked_output: { fixture_id: 'completed-final', output: noneViableBatch() },
  });
  const ctx = await makeHarness('codex_cli');
  const artifacts = [];
  for (const key of ['debate_role_level_summary', 'debate_issue_frame', 'debate_final_synthesis'] as const) {
    const artifact = await ctx.artifactBoundary.recordArtifact({
      title_card_id: 'title_card_001', workflow_run_id: 'workflow_run_001', node_attempt_id: 'node_attempt_001',
      artifact_key: key, payload_schema: 'TestProcessArtifact@v1', payload: { summary: key },
    });
    artifacts.push(artifact.artifact_entry);
  }
  const [summary, frame, final] = artifacts;
  assert.ok(summary && frame && final);
  const batch = noneViableBatch();
  const rejectedFraming = batch.rejected_framings?.[0];
  assert.ok(rejectedFraming);
  rejectedFraming.refs.push(summary.artifact_ref, frame.artifact_ref);
  t.mock.method(ctx.debateLoop, 'runNeedDiscoveryDebate', async () => ({
    schema_version: 'v1', debate_loop_id: 'loop', debate_policy_id: 'policy', round_index: 1, status: 'succeeded',
    ranked_candidate_draft_batch: batch, final_invocation_result: completed.invocation_result,
    role_invocation_results: [], role_output_artifacts: [], role_level_summary_artifacts: [summary],
    issue_frame_artifact: frame, final_synthesis_artifact: final, blocker_codes: [],
  }));
  const run = () => ctx.adapter.generateRankedCandidateDraftBatch({
    title_card_id: 'title_card_001', node_input: nodeInput(ctx.compiledContext), run_mode: 'product', executor_kind: 'multi_agent_debate',
  });
  assert.equal((await run()).minimum_schema_validation_report?.valid, true);
  for (const invalid of [{ ...summary.artifact_ref, version_id: 'forged' }, final.artifact_ref, ref('artifact_ref', 'unknown')]) {
    rejectedFraming.refs = [invalid];
    const result = await run();
    assert.equal(result.minimum_schema_validation_report?.valid, false);
    assert.ok(result.minimum_schema_validation_report?.blocking_reason_codes.includes('UNRESOLVED_OUTPUT_REF'));
  }
});

// T-128 W-04 — generate-need-candidate prompt-body byte-identity drift anchors. Pin the rendered
// system and user message bytes for the single-agent path so any body change is a LOUD, intentional
// re-baseline (no harness/replay/e2e guard pins this v1a prompt body; these are its only coverage).
// Re-baseline ONLY for a deliberate, separately-justified wording change — NOT for mechanical edits.

test('single-agent compression preserves the complete source catalog and quote bindings', async () => {
  const excerpt = 'Original source with a bounded limitation. '.repeat(30);
  const digest = {
    excerpts_by_hash: { [sha256Text(excerpt)]: excerpt },
    evidence_packets: [{ source_packet_hash: 'original-packet', items: Array.from({ length: 12 }, (_, index) => ({
      evidence_unit_ref: ref('evidence_unit', `unit_${index}`), evidence_role: index === 11 ? 'challenge' : 'support',
      quote: `Source claim ${index}`, excerpt_hash: sha256Text(excerpt),
      locator: { locator_type: 'paragraph', paragraph_ref: ref('fulltext_paragraph', 'paragraph_1') },
    })) }],
  };
  const evidenceTable = [...arbiterPayload().evidence_ref_table, { evidence_ref: ref('evidence_unit', 'unit_11'), role: 'challenge', source: digest.evidence_packets[0]!.items[11]! }];
  const { adapter, compiledContext, llmGateway } = await makeHarness('provider_llm', {
    exploration_payload: { ...explorationPayload(), evidence_signal_digest: digest },
    arbiter_payload: { ...arbiterPayload(), evidence_ref_table: evidenceTable },
  });
  const result = await adapter.generateRankedCandidateDraftBatch({
    title_card_id: 'title_card_001', node_input: nodeInput(compiledContext), run_mode: 'product',
    runtime_token_budget_overrides: { estimated_input_tokens_override: 80_000, estimated_input_tokens_after_compression_override: 12_000 },
  });
  assert.equal(result.status, 'succeeded', JSON.stringify({ error: result.error_code, blockers: result.blocker_codes }));
  assert.equal(llmGateway.calls.length, 1);
  const message = JSON.parse(llmGateway.calls[0]!.messages[1]!.content);
  const compressed = message.context_packets.compressed_context;
  assert.deepEqual(compressed.exploration_context.evidence_signal_digest, digest);
  assert.deepEqual(compressed.arbiter_context.evidence_ref_table, evidenceTable);
});
