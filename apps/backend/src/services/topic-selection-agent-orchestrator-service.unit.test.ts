import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type {
  LlmCallTelemetry,
  LlmStructuredOutputRequest,
  LlmStructuredOutputResponse,
} from './llm-gateway.js';
import { AppError } from '../errors/app-error.js';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import {
  TopicSelectionAgentOrchestratorService,
  type TopicSelectionAgentOrchestratorLlmGateway,
} from './topic-selection-agent-orchestrator-service.js';
import { TopicSelectionPromptPacketCacheService } from './topic-selection-prompt-packet-cache-service.js';
import {
  TOPIC_SELECTION_V1A_N6_CONTEXT_RUNTIME_PROFILE_IDS,
  TOPIC_SELECTION_V1A_N6_INVOCATION_SLOT_IDS,
  TopicSelectionContextPolicyProfileRegistryService,
} from './topic-selection-context-policy-profile-registry-service.js';
import {
  TOPIC_SELECTION_GENERATE_NEED_CANDIDATE_SINGLE_AGENT_PROFILE_ID,
  TopicSelectionModelProfileRegistryService,
} from './topic-selection-model-profile-registry-service.js';
import { TopicSelectionCodexCliRunnerService } from './topic-selection-codex-cli-runner-service.js';
import { fakeCodexCliRunner } from './test-fixtures/topic-selection-codex-cli-fake-app-server.js';
import {
  TopicSelectionMcpScopeStore,
  type TopicSelectionMcpEvidenceUnit,
} from './topic-selection-mcp-tool-surface-service.js';

type CandidateDraftBatch = {
  batch_id: string;
  drafts: Array<{
    draft_id: string;
    candidate_need: string;
  }>;
};

class StubLlmGateway {
  readonly calls: LlmStructuredOutputRequest[] = [];

  constructor(private readonly output: CandidateDraftBatch) {}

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

function makeOrchestrator(options: {
  llmGateway?: TopicSelectionAgentOrchestratorLlmGateway;
  promptPacketCache?: TopicSelectionPromptPacketCacheService | null;
  modelProfileRegistry?: TopicSelectionModelProfileRegistryService;
  codexCliRunner?: TopicSelectionCodexCliRunnerService | null;
  codexCliModelId?: string | null;
  mcpScopeStore?: TopicSelectionMcpScopeStore | null;
  mcpEndpointUrl?: string | null;
} = {}) {
  const repository = new InMemoryTopicSelectionControlPlaneRepository();
  let sequence = 0;
  const controlPlane = new TopicSelectionControlPlaneService(repository, {
    idFactory: (prefix) => `${prefix}_${++sequence}`,
    now: () => '2026-05-19T00:00:00.000Z',
  });
  const orchestrator = new TopicSelectionAgentOrchestratorService({
    controlPlane,
    llmGateway: options.llmGateway,
    promptPacketCache: options.promptPacketCache,
    modelProfileRegistry: options.modelProfileRegistry,
    codexCliRunner: options.codexCliRunner,
    codexCliModelId: options.codexCliModelId,
    mcpScopeStore: options.mcpScopeStore,
    mcpEndpointUrl: options.mcpEndpointUrl,
    now: () => '2026-05-19T00:00:00.000Z',
  });
  return { orchestrator, repository };
}

function telemetry(): LlmCallTelemetry {
  return {
    provider_id: 'openai',
    model_id: 'gpt-test',
    profile_id: TOPIC_SELECTION_GENERATE_NEED_CANDIDATE_SINGLE_AGENT_PROFILE_ID,
    prompt_template_id: 'topic-selection-generate-need-candidate',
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

function output(): CandidateDraftBatch {
  return {
    batch_id: 'draft_batch_001',
    drafts: [
      {
        draft_id: 'draft_001',
        candidate_need: 'Need a risk-aware evaluation workflow for RAG fine-tuning.',
      },
    ],
  };
}

function schema() {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['batch_id', 'drafts'],
    properties: {
      batch_id: { type: 'string', minLength: 1 },
      drafts: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['draft_id', 'candidate_need'],
          properties: {
            draft_id: { type: 'string', minLength: 1 },
            candidate_need: { type: 'string', minLength: 1 },
          },
        },
      },
    },
  };
}

function baseInvocation() {
  return {
    node_id: 'topic-selection.v1a.generate-need-candidate.v1',
    workflow_run_id: 'workflow_run_001',
    node_attempt_id: 'node_attempt_001',
    executor_kind: 'single_agent' as const,
    run_mode: 'acceptance' as const,
    profile_id: TOPIC_SELECTION_GENERATE_NEED_CANDIDATE_SINGLE_AGENT_PROFILE_ID,
    output_contract: 'RankedCandidateDraftBatch@v1',
    prompt: {
      promptTemplateId: 'topic-selection-generate-need-candidate',
      version: 'v1',
    },
    schema_name: 'topic_selection_ranked_candidate_draft_batch',
    schema: schema(),
    messages: [
      {
        role: 'system' as const,
        content: 'Return a grounded ranked candidate draft batch.',
      },
      {
        role: 'user' as const,
        content: '{"context_packet_ref":"artifact_ref_001"}',
      },
    ],
    context_packet_refs: [
      {
        ref_type: 'artifact_ref' as const,
        ref_id: 'context_packet_001',
        title_card_id: 'title_card_001',
      },
    ],
  };
}

function runtimeTokenBudgetInput(overrides: {
  estimated_input_tokens_override?: number | null;
  compression_already_applied?: boolean;
  runtime_invocation_context_hash?: string | null;
} = {}) {
  const registry = new TopicSelectionContextPolicyProfileRegistryService();
  const resolvedProfile = registry.resolveProfile({
    context_policy_profile_id:
      TOPIC_SELECTION_V1A_N6_CONTEXT_RUNTIME_PROFILE_IDS.need_candidate_generation,
    invocation_slot_id:
      TOPIC_SELECTION_V1A_N6_INVOCATION_SLOT_IDS.need_candidate_generation,
  });
  return {
    context_policy_profile: resolvedProfile.profile,
    context_policy_profile_hash: resolvedProfile.profile_hash,
    ...overrides,
  };
}

test('agent orchestrator rejects mocked product execution and forbidden raw output fields', async () => {
  const { orchestrator } = makeOrchestrator();
  await assert.rejects(
    () => orchestrator.invokeStructuredOutput<CandidateDraftBatch>({
      ...baseInvocation(),
      execution_mode: 'mocked_llm',
      run_mode: 'product',
      mocked_output: {
        fixture_id: 'fixture_generate_need_candidate_happy_path',
        output: output(),
      },
    }),
    (error: unknown) => error instanceof AppError && error.errorCode === 'INVALID_PAYLOAD',
  );
  await assert.rejects(
    () => orchestrator.invokeStructuredOutput<CandidateDraftBatch>({
      ...baseInvocation(),
      execution_mode: 'mocked_llm',
    }),
    (error: unknown) => error instanceof AppError && error.errorCode === 'INVALID_PAYLOAD',
  );
  await assert.rejects(
    () => orchestrator.invokeStructuredOutput<CandidateDraftBatch>({
      ...baseInvocation(),
      execution_mode: 'codex_assisted',
    }),
    (error: unknown) => error instanceof AppError && error.errorCode === 'INVALID_PAYLOAD',
  );

  const forbidden = await orchestrator.invokeStructuredOutput<Record<string, unknown>>({
    ...baseInvocation(),
    execution_mode: 'mocked_llm',
    mocked_output: {
      fixture_id: 'fixture_bad_raw_material',
      output: {
        ...output(),
        hidden_reasoning: 'do not persist this',
      },
    },
  });
  assert.equal(forbidden.status, 'blocked');
  assert.equal(forbidden.error_code, 'FORBIDDEN_AGENT_OUTPUT_FIELD');
  assert.equal(forbidden.structured_output, null);
});

test('agent orchestrator blocks compression attempts that drop required preserved facts', async () => {
  const providerGateway = new StubLlmGateway(output());
  const { orchestrator } = makeOrchestrator({ llmGateway: providerGateway });
  const runtime = runtimeTokenBudgetInput({
    estimated_input_tokens_override: 40_000,
  });
  const requiredFactKind = runtime.context_policy_profile.compression_policy.preserved_fact_kinds[0]!;

  const result = await orchestrator.invokeStructuredOutput<CandidateDraftBatch>({
    ...baseInvocation(),
    execution_mode: 'provider_llm',
    run_mode: 'product',
    runtime_token_budget: {
      ...runtime,
      compression_attempt: {
        source_refs: [
          {
            ref_type: 'artifact_ref',
            ref_id: 'context_packet_001',
          },
        ],
        input_context: { token_budget_fixture: 'long exploration and arbiter context' },
        compressed_context: { preserved_refs: ['context_packet_001'] },
        summary: { summary: 'Compressed context with a dropped required fact.' },
        compression_executor_kind: 'deterministic_structural',
        required_preserved_facts: { [requiredFactKind]: ['required_fact_001'] },
        compressed_preserved_facts: { [requiredFactKind]: [] },
        estimated_input_tokens_before_override: 40_000,
        estimated_input_tokens_after_override: 12_000,
      },
    },
  });

  assert.equal(result.status, 'blocked');
  assert.equal(result.error_code, 'COMPRESSION_QUALITY_GATE_BLOCKED');
  assert.equal(result.blocker_codes.includes('COMPRESSION_QUALITY_GATE_BLOCKED'), true);
  assert.equal(result.provenance.compression_report_ref?.ref_type, 'artifact_ref');
  assert.equal(providerGateway.calls.length, 0);
});

// --- D-T128-02: compress→re-gate→continue recovery branch -----------------------------------

test('agent orchestrator requires approval for codex exact response reuse', async () => {
  const { orchestrator, repository } = makeOrchestrator();

  await assert.rejects(
    () => orchestrator.invokeStructuredOutput<CandidateDraftBatch>({
      ...baseInvocation(),
      execution_mode: 'codex_assisted',
      codex_response: {
        operator_label: 'codex-local',
        output: output(),
        response_source: 'cached_exact_invocation',
      },
    }),
    (error: unknown) => error instanceof AppError && error.errorCode === 'INVALID_PAYLOAD',
  );

  const source = await orchestrator.invokeStructuredOutput<CandidateDraftBatch>({
    ...baseInvocation(),
    execution_mode: 'codex_assisted',
    codex_response: {
      operator_label: 'codex-local',
      output: output(),
      response_source: 'operator_supplied',
    },
  });
  assert.ok(source.provenance.response_hash);
  assert.ok(source.provenance.profile_hash);

  const result = await orchestrator.invokeStructuredOutput<CandidateDraftBatch>({
    ...baseInvocation(),
    execution_mode: 'codex_assisted',
    codex_response: {
      operator_label: 'codex-local',
      output: output(),
      response_source: 'cached_exact_invocation',
      local_approval_setting_ref: 'local-setting:t112-codex-exact-reuse-approved',
      reuse_provenance: {
        source_workflow_run_id: source.workflow_run_id,
        source_node_id: source.node_id,
        source_node_attempt_id: source.node_attempt_id,
        source_execution_mode: 'codex_assisted',
        reuse_source_kind: 'codex_assisted',
        response_hash: source.provenance.response_hash,
        prompt_packet_hash: source.provenance.prompt_packet_hash,
        context_packet_hashes: ['b'.repeat(64)],
        schema_version: 'topic_selection_ranked_candidate_draft_batch',
        profile_hash: source.provenance.profile_hash,
        policy_version: 'v1',
        approval_status: 'approved_by_local_setting',
        approval_ref: null,
        local_approval_setting_ref: 'local-setting:t112-codex-exact-reuse-approved',
        non_provider: true,
      },
    },
  });

  assert.equal(result.status, 'succeeded');
  assert.equal(result.provenance.non_provider, true);
  assert.equal(result.provenance.cache_status, 'hit');
  assert.match(result.provenance.response_reuse_ref ?? '', /^artifact_ref_/);
  assert.equal(result.provenance.local_approval_setting_ref, 'local-setting:t112-codex-exact-reuse-approved');

  const reuseArtifact = await repository.findArtifactRefById(result.provenance.response_reuse_ref!);
  assert.equal(reuseArtifact?.artifact_kind, 'diagnostic');
  assert.equal(
    (reuseArtifact?.payload as { payload_schema?: string } | null)?.payload_schema,
    'TopicSelectionExactResponseReuseProvenance@v1',
  );
});

test('agent orchestrator audit artifact stores hashes and provenance but not full structured output', async () => {
  const { orchestrator, repository } = makeOrchestrator();
  const result = await orchestrator.invokeStructuredOutput<CandidateDraftBatch>({
    ...baseInvocation(),
    title_card_id: 'title_card_001',
    execution_mode: 'mocked_llm',
    mocked_output: {
      fixture_id: 'fixture_generate_need_candidate_happy_path',
      output: output(),
    },
  });

  const artifact = await repository.findArtifactRefById(result.audit_artifact_ref!.ref_id);
  assert.equal(artifact?.artifact_kind, 'diagnostic');
  assert.equal(artifact?.workflow_run_id, 'workflow_run_001');
  const serialized = JSON.stringify(artifact?.payload);
  assert.equal(serialized.includes('Need a risk-aware evaluation workflow'), false);
  assert.equal(serialized.includes('invocation_attempt_id'), true);
  assert.equal(serialized.includes('response_hash'), true);
  assert.equal(serialized.includes('fixture_generate_need_candidate_happy_path'), true);
});

const CODEX_FINAL_MESSAGE = JSON.stringify(output());

void test('a restarted CLI consumer reuses the persisted attempt and refuses changed input', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'codex-replay-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const controlPlane = new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository());
  let calls = 0;
  const makeConsumer = () => new TopicSelectionAgentOrchestratorService({
    controlPlane, modelProfileRegistry: new TopicSelectionModelProfileRegistryService(), codexCliModelId: 'gpt-6-astra',
    codexCliRunner: fakeCodexCliRunner({ codex_home: home, model: 'gpt-6-astra', reasoning_effort: 'high' }, async () => {
      calls += 1;
      return CODEX_FINAL_MESSAGE;
    }),
  });
  const request = { ...baseInvocation(), run_mode: 'product' as const, execution_mode: 'codex_cli' as const };
  const first = await makeConsumer().invokeStructuredOutput<CandidateDraftBatch>(request);
  const replay = await makeConsumer().invokeStructuredOutput<CandidateDraftBatch>(request);
  assert.equal(first.status, 'succeeded');
  assert.equal(replay.status, 'succeeded');
  assert.equal(calls, 1, 'A persisted attempt must survive consumer reconstruction.');
  assert.deepEqual(replay.structured_output, first.structured_output);
  await assert.rejects(makeConsumer().invokeStructuredOutput({
    ...request, messages: [{ role: 'user', content: 'A different research request.' }],
  }), /attempt.*(identity|input)/i);
  assert.equal(calls, 1);
});

const MCP_EVIDENCE: TopicSelectionMcpEvidenceUnit[] = [
  { id: 'EVIDENCE-001', index_fields: { followup_months: 24 }, body: 'body one' },
];

/** Captures what the runner was actually told, which is where the handle has to show up. */
function capturingCodexRunner(): {
  runner: TopicSelectionCodexCliRunnerService;
  seen: { prompt: string; mcp_servers: Record<string, unknown> }[];
} {
  const home = mkdtempSync(join(tmpdir(), 'orchestrator-mcp-'));
  const seen: { prompt: string; mcp_servers: Record<string, unknown> }[] = [];
  const runner = fakeCodexCliRunner({ codex_home: home, model: 'gpt-6-astra', reasoning_effort: 'high' }, async ({ prompt, mcp_servers }) => {
    seen.push({ prompt, mcp_servers });
    return CODEX_FINAL_MESSAGE;
  });
  return { runner, seen };
}

void test('a codex_cli attempt gets a handle that is offered to the model and dies with the attempt', async () => {
  const scopes = new TopicSelectionMcpScopeStore(() => 'handle_under_test');
  const { runner, seen } = capturingCodexRunner();
  const { orchestrator } = makeOrchestrator({
    modelProfileRegistry: new TopicSelectionModelProfileRegistryService(),
    codexCliRunner: runner,
    codexCliModelId: 'gpt-6-astra',
    mcpScopeStore: scopes,
    mcpEndpointUrl: 'http://127.0.0.1:3000/topic-selection/mcp',
  });

  const result = await orchestrator.invokeStructuredOutput<CandidateDraftBatch>({
    ...baseInvocation(),
    run_mode: 'product', execution_mode: 'codex_cli',
    mcp_evidence: MCP_EVIDENCE,
    mcp_read_budget: 4,
  });

  assert.equal(result.status, 'succeeded');
  assert.equal(seen.length, 1);
  // The product authors the handle into its own prompt; without it the model reaches no tool.
  assert.match(seen[0]!.prompt, /handle_under_test/);
  assert.deepEqual(seen[0]!.mcp_servers, {
    research: { url: 'http://127.0.0.1:3000/topic-selection/mcp', default_tools_approval_mode: 'approve' },
  });
  // Released with the attempt: a handle that outlived it would be an unaudited way back in.
  assert.equal(scopes.resolve('handle_under_test'), null);
});
