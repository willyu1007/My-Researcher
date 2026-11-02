import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  LlmCallTelemetry,
  LlmStructuredOutputRequest,
  LlmStructuredOutputResponse,
} from './llm-gateway.js';
import type { TopicSelectionAgentRunMode } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-agent-profile-contracts';
import { BackendLlmGateway } from './llm-gateway.js';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import {
  TOPIC_SELECTION_GENERATE_NEED_CANDIDATE_SINGLE_AGENT_PROFILE_ID,
} from './topic-selection-model-profile-registry-service.js';
import {
  TopicSelectionProviderCanaryService,
  type TopicSelectionProviderCanaryCandidateDraftBatch,
  type TopicSelectionProviderCanaryLiveRequiredEvidence,
  type TopicSelectionProviderCanaryProviderId,
} from './topic-selection-provider-canary-service.js';

class StubProviderCanaryGateway {
  readonly calls: LlmStructuredOutputRequest[] = [];

  async createStructuredOutput<T>(
    request: LlmStructuredOutputRequest,
  ): Promise<LlmStructuredOutputResponse<T>> {
    this.calls.push(request);
    const output = v1aCanaryOutput(request);
    return {
      parsed: output as T,
      raw: { output },
      telemetry: telemetry(request),
    };
  }
}

function v1aCanaryOutput(request: LlmStructuredOutputRequest): TopicSelectionProviderCanaryCandidateDraftBatch {
  return {
    batch_id: `canary_batch_${request.model.providerId}`,
    drafts: [
      {
        draft_id: 'draft_canary_001',
        candidate_need: 'provider live invocation canary',
      },
    ],
  };
}

function telemetry(request: LlmStructuredOutputRequest): LlmCallTelemetry {
  return {
    provider_id: request.model.providerId,
    model_id: request.model.modelId,
    profile_id: request.model.profileId ?? null,
    prompt_template_id: request.prompt.promptTemplateId,
    prompt_template_version: request.prompt.version,
    elapsed_ms: 10,
    request_count: 1,
    retry_count: 0,
    timeout_count: 0,
    rate_limit_count: 0,
    input_tokens: 64,
    output_tokens: 24,
    embedding_input_tokens: null,
    total_tokens: 88,
    cost_usd: null,
    provider_side_cache_hit: true,
    provider_side_cache_read_tokens: 32,
    provider_side_cache_write_tokens: 8,
  };
}

function makeCanaryService(options: {
  llmGateway?: StubProviderCanaryGateway | BackendLlmGateway;
  runMode?: TopicSelectionAgentRunMode;
} = {}) {
  const repository = new InMemoryTopicSelectionControlPlaneRepository();
  let sequence = 0;
  const controlPlane = new TopicSelectionControlPlaneService(repository, {
    idFactory: (prefix) => `${prefix}_${++sequence}`,
    now: () => '2026-05-30T00:00:00.000Z',
  });
  return new TopicSelectionProviderCanaryService({
    controlPlane,
    llmGateway: options.llmGateway,
    runMode: options.runMode,
    now: () => '2026-05-30T00:00:00.000Z',
  });
}

function liveRequiredDiagnostic(result: TopicSelectionProviderCanaryLiveRequiredEvidence): string {
  return JSON.stringify({
    provider_id: result.provider_id,
    model_option_id: result.model_option_id,
    provider_call_count: result.provider_call_count,
    first_status: result.first_status,
    second_status: result.second_status,
    first_error_code: result.first_error_code,
    second_error_code: result.second_error_code,
    first_blocker_codes: result.first_blocker_codes,
    second_blocker_codes: result.second_blocker_codes,
    first_warning_codes: result.first_warning_codes,
    second_warning_codes: result.second_warning_codes,
    first_token_budget_gate_decision: result.first_token_budget_gate_decision,
    second_token_budget_gate_decision: result.second_token_budget_gate_decision,
  });
}

function assertLiveRequiredSucceeded(result: TopicSelectionProviderCanaryLiveRequiredEvidence): void {
  assert.equal(result.first_status, 'succeeded', liveRequiredDiagnostic(result));
  assert.equal(result.second_status, 'succeeded', liveRequiredDiagnostic(result));
}

function expectedModelOptionId(providerId: TopicSelectionProviderCanaryProviderId): string {
  const suffix = providerId === 'openai'
    ? 'openai-balanced'
    : 'dashscope-thinking-budget';
  return `${TOPIC_SELECTION_GENERATE_NEED_CANDIDATE_SINGLE_AGENT_PROFILE_ID}.${suffix}`;
}

async function assertPromptCacheLiveRequiredCanary(providerId: TopicSelectionProviderCanaryProviderId) {
  const gateway = new StubProviderCanaryGateway();
  const service = makeCanaryService({ llmGateway: gateway });

  const result = await service.runPromptCacheLiveRequiredCanary({
    provider_id: providerId,
  });

  assert.equal(result.provider_id, providerId);
  assert.equal(result.model_option_id, expectedModelOptionId(providerId));
  assert.equal(result.provider_required_live, true);
  assertLiveRequiredSucceeded(result);
  assert.equal(result.provider_call_count, 2);
  assert.equal(gateway.calls.length, 2);
  assert.equal(gateway.calls[0]!.model.providerId, providerId);
  assert.equal(gateway.calls[1]!.model.providerId, providerId);
  assert.equal(result.first_prompt_packet_hash, result.second_prompt_packet_hash);
  assert.equal(result.prompt_artifact_ref_reused, true);
  assert.equal(result.prompt_quality_report_ref_reused, true);
  assert.deepEqual(result.provider_response_cache_statuses, ['not_applicable', 'not_applicable']);
  assert.deepEqual(result.response_reuse_refs, [null, null]);
  assert.equal(result.telemetry.length, 2);
  assert.equal(result.telemetry[1]!.provider_side_cache_hit, true);
  assert.equal(result.telemetry[1]!.provider_side_cache_read_tokens, 32);
}

test('provider canary proves OpenAI prompt cache hits still require live provider calls', async () => {
  await assertPromptCacheLiveRequiredCanary('openai');
});

test('provider canary proves DashScope prompt cache hits still require live provider calls', async () => {
  await assertPromptCacheLiveRequiredCanary('dashscope');
});

function shouldRunLiveCanary(providerId: TopicSelectionProviderCanaryProviderId): boolean {
  if (
    process.env.T112_PROVIDER_CANARY_LIVE !== '1'
    || process.env.BACKEND_TEST_PRESERVE_REAL_ENV !== '1'
  ) {
    return false;
  }
  return providerId === 'openai'
    ? Boolean(process.env.OPENAI_API_KEY?.trim())
    : Boolean(process.env.DASHSCOPE_API_KEY?.trim());
}

test(
  'provider canary live OpenAI invocation uses the configured provider gateway',
  {
    skip: shouldRunLiveCanary('openai')
      ? false
      : 'set T112_PROVIDER_CANARY_LIVE=1, BACKEND_TEST_PRESERVE_REAL_ENV=1, and OPENAI_API_KEY to run',
    timeout: 300_000,
  },
  async () => {
    const service = makeCanaryService({
      llmGateway: new BackendLlmGateway({
        defaultTimeoutMs: 300_000,
        defaultMaxRetries: 0,
      }),
    });

    const result = await service.runPromptCacheLiveRequiredCanary({
      provider_id: 'openai',
    });

    assertLiveRequiredSucceeded(result);
    assert.equal(result.provider_call_count, 2);
    assert.equal(result.telemetry[0]?.provider_id, 'openai');
  },
);

test(
  'provider canary live DashScope invocation uses the configured provider gateway',
  {
    skip: shouldRunLiveCanary('dashscope')
      ? false
      : 'set T112_PROVIDER_CANARY_LIVE=1, BACKEND_TEST_PRESERVE_REAL_ENV=1, and DASHSCOPE_API_KEY to run',
    timeout: 300_000,
  },
  async () => {
    const service = makeCanaryService({
      llmGateway: new BackendLlmGateway({
        defaultTimeoutMs: 300_000,
        defaultMaxRetries: 0,
      }),
    });

    const result = await service.runPromptCacheLiveRequiredCanary({
      provider_id: 'dashscope',
    });

    assertLiveRequiredSucceeded(result);
    assert.equal(result.provider_call_count, 2);
    assert.equal(result.telemetry[0]?.provider_id, 'dashscope');
  },
);
