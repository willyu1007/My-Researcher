import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { defaultLlmConfig } from './llm-config-loader.js';
import type { LiteratureContentProcessingSettingsService } from './literature-content-processing-settings-service.js';
import { BackendLlmGateway, LlmGatewayError, normalizeOpenAiStructuredOutputSchema } from './llm-gateway.js';
import type { LlmPricingTable } from './llm-pricing-table.js';
import { PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROFILE_ID } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import { coreMotiveBootstrapProposalSchema } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-contracts';
import { topicSelectionValueAssessmentDraftV2Schema } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-value-assessment-contracts';
import { TopicSelectionModelProfileRegistryService } from './topic-selection-model-profile-registry-service.js';

function createSettingsService(): LiteratureContentProcessingSettingsService {
  return {
    resolveOpenAIProviderApiKey: async () => 'sk-test',
    resolveDashScopeProviderApiKey: async () => 'sk-dashscope-test',
    resolveDeepSeekProviderApiKey: async () => 'sk-deepseek-test',
  } as unknown as LiteratureContentProcessingSettingsService;
}

test('ResultAnalysis default sends its configured native output cap through the single-request fence', async () => {
  const resolved = new TopicSelectionModelProfileRegistryService().resolveProfile({
    profile_id: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROFILE_ID,
    execution_mode: 'provider_llm', run_mode: 'product',
  });
  const option = resolved.selected_model_option;
  assert.ok(option);
  const expectedOverrides = { max_output_tokens: 24_576, service_tier: 'default' };
  assert.deepEqual(option.provider_overrides, expectedOverrides);
  let sends = 0; let fences = 0;
  const gateway = new BackendLlmGateway({ settingsService: createSettingsService(),
    fetchImpl: async (_input, init) => {
      sends += 1;
      assert.equal(fences, 1);
      const body = JSON.parse(String(init?.body));
      assert.equal(body.max_output_tokens, expectedOverrides.max_output_tokens);
      assert.equal(body.service_tier, expectedOverrides.service_tier);
      return new Response(JSON.stringify({ output_text: '{"ok":true}' }));
    },
  });
  await gateway.createStructuredOutput({
    executionContext: { feature: 'test', operation: 'bounded-result-analysis' },
    model: { providerId: option.provider_id, modelId: option.model_id },
    prompt: { promptTemplateId: 'test-prompt', version: 'v1' },
    messages: [{ role: 'user', content: 'return ok' }], schemaName: 'ok',
    schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false },
    normalizedParams: option.normalized_params, providerOverrides: option.provider_overrides,
    singleRequest: { async beforeDispatch(snapshot) {
      fences += 1;
      assert.equal(snapshot.body.max_output_tokens, expectedOverrides.max_output_tokens);
    } },
  });
  assert.equal(sends, 1);
});

test('single-request execution fences the effective wire request and disables retries and curl fallback', async () => {
  const originalFetch = globalThis.fetch;
  let sends = 0; let fenced = 0;
  globalThis.fetch = async () => { sends += 1; assert.equal(fenced, 1); throw new TypeError('fetch failed'); };
  try {
    const gateway = new BackendLlmGateway({ settingsService: createSettingsService(), defaultMaxRetries: 3,
      curlCommand: { command: '/does-not-exist/t156-curl-must-not-run' } });
    await assert.rejects(gateway.createStructuredOutput({
      executionContext: { feature: 'test', operation: 'single-request' }, model: { providerId: 'openai', modelId: 'gpt-test' },
      prompt: { promptTemplateId: 'test-prompt', version: 'v1' }, messages: [{ role: 'user', content: 'return ok' }],
      schemaName: 'ok', schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false },
      singleRequest: { async beforeDispatch(snapshot) { fenced += 1; assert.equal(snapshot.body.model, 'gpt-test');
        assert.equal(JSON.stringify(snapshot).includes('sk-test'), false); } },
    }), (error: unknown) => error instanceof LlmGatewayError && error.telemetry?.request_count === 1 && error.telemetry.retry_count === 0);
    assert.equal(sends, 1);
    assert.equal(fenced, 1);
  } finally { globalThis.fetch = originalFetch; }
});

test('single-request execution never follows a provider redirect that would send a second POST', async () => {
  let posts = 0; let fences = 0;
  const server = createServer((request, response) => {
    if (request.method === 'POST') posts += 1;
    if (request.url === '/responses') { response.writeHead(307, { location: '/redirected' }); response.end(); }
    else { response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({ output_text: '{"ok":true}' })); }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address(); assert.ok(address && typeof address === 'object');
    const config = defaultLlmConfig();
    const gateway = new BackendLlmGateway({ llmConfig: {
      getProvider: config.getProvider.bind(config), getCall: config.getCall.bind(config), getPrompt: config.getPrompt.bind(config),
      resolveProviderApiKey: () => 'sk_TEST_ONLY', resolveProviderBaseUrl: () => `http://127.0.0.1:${address.port}`,
    } });
    await assert.rejects(gateway.createStructuredOutput({ executionContext: { feature: 'test', operation: 'redirect' },
      model: { providerId: 'openai', modelId: 'gpt-test' }, prompt: { promptTemplateId: 'test-prompt', version: 'v1' },
      messages: [{ role: 'user', content: 'return ok' }], schemaName: 'ok',
      schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false },
      singleRequest: { async beforeDispatch() { fences += 1; } },
    }));
    assert.equal(posts, 1); assert.equal(fences, 1);
  } finally { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); }
});

test('LLM gateway normalizes OpenAI structured output schemas to strict objects', async () => {
  const calls: Array<Record<string, unknown>> = [];
  const gateway = new BackendLlmGateway({
    settingsService: createSettingsService(),
    fetchImpl: (async (_input, init) => {
      calls.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(JSON.stringify({
        output_text: JSON.stringify({ items: [{ ref: { id: 'ref-1', legacy: {} } }] }),
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch,
  });

  await gateway.createStructuredOutput<{ items: Array<{ ref: { id: string; legacy: Record<string, unknown> } }> }>({
    executionContext: { feature: 'test', operation: 'strict-schema' },
    model: { providerId: 'openai', modelId: 'gpt-test', profileId: 'test-profile' },
    prompt: { promptTemplateId: 'test-prompt', version: 'v1' },
    messages: [{ role: 'user', content: 'return ok' }],
    schemaName: 'strict_schema',
    schema: {
      type: 'object',
      required: ['items'],
      properties: {
        items: {
          type: 'array',
          uniqueItems: true,
          items: {
            type: 'object',
            required: ['ref'],
            properties: {
              ref: {
                type: 'object',
                required: ['id'],
                properties: {
                  id: { type: 'string' },
                  legacy: { anyOf: [{ type: 'object', additionalProperties: true }, { type: 'null' }] },
                },
              },
            },
          },
        },
        empty_items: {
          type: 'array',
          maxItems: 0,
          items: {},
        },
      },
    },
  });

  const body = calls[0] as {
    text?: { format?: { schema?: Record<string, unknown> } };
  };
  const schema = body.text?.format?.schema as {
    additionalProperties?: boolean;
    required?: string[];
    properties?: {
      items?: {
        uniqueItems?: boolean;
        items?: {
          additionalProperties?: boolean;
          required?: string[];
          properties?: {
            ref?: {
              additionalProperties?: boolean;
              required?: string[];
              properties?: {
                legacy?: {
                  anyOf?: Array<{
                    additionalProperties?: boolean;
                    properties?: Record<string, unknown>;
                    required?: string[];
                  }>;
                };
              };
            };
          };
        };
      };
      empty_items?: {
        items?: {
          type?: string;
        };
      };
    };
  };

  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(schema.required, ['items', 'empty_items']);
  assert.equal(schema.properties?.items?.uniqueItems, undefined);
  assert.equal(schema.properties?.items?.items?.additionalProperties, false);
  assert.deepEqual(schema.properties?.items?.items?.required, ['ref']);
  assert.equal(schema.properties?.items?.items?.properties?.ref?.additionalProperties, false);
  assert.deepEqual(schema.properties?.items?.items?.properties?.ref?.required, ['id', 'legacy']);
  assert.equal(
    schema.properties?.items?.items?.properties?.ref?.properties?.legacy?.anyOf?.[0]?.additionalProperties,
    false,
  );
  assert.deepEqual(
    schema.properties?.items?.items?.properties?.ref?.properties?.legacy?.anyOf?.[0]?.required,
    [],
  );
  assert.deepEqual(
    schema.properties?.items?.items?.properties?.ref?.properties?.legacy?.anyOf?.[0]?.properties,
    {},
  );
  assert.equal(schema.properties?.empty_items?.items?.type, 'string');
});

test('T-124 S3 F5-2: LLM gateway fails closed on strict-mode-degenerate OpenAI schemas before any provider call', async () => {
  const buildGateway = () => {
    const calls: Array<Record<string, unknown>> = [];
    const gateway = new BackendLlmGateway({
      settingsService: createSettingsService(),
      fetchImpl: (async (_input, init) => {
        calls.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return new Response(JSON.stringify({ output_text: JSON.stringify({ ok: true }) }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch,
    });
    return { gateway, calls };
  };

  const runWithSchema = async (schema: Record<string, unknown>) => {
    const { gateway, calls } = buildGateway();
    let thrown: unknown;
    try {
      await gateway.createStructuredOutput({
        executionContext: { feature: 'test', operation: 'degenerate-schema' },
        model: { providerId: 'openai', modelId: 'gpt-test', profileId: 'test-profile' },
        prompt: { promptTemplateId: 'test-prompt', version: 'v1' },
        messages: [{ role: 'user', content: 'return ok' }],
        schemaName: 'degenerate_schema',
        schema,
      });
    } catch (error) {
      thrown = error;
    }
    return { thrown, calls };
  };

  // A dynamic-key map (propertyNames) that the normalizer would collapse to {}.
  const dynamicKeyMap = await runWithSchema({
    type: 'object',
    required: ['payload'],
    properties: {
      payload: { type: 'object', propertyNames: { type: 'string' }, additionalProperties: true },
    },
  });
  assert.ok(dynamicKeyMap.thrown instanceof LlmGatewayError);
  assert.equal((dynamicKeyMap.thrown as LlmGatewayError).code, 'InvalidRequestError');
  assert.equal((dynamicKeyMap.thrown as LlmGatewayError).retryable, false);
  assert.equal(dynamicKeyMap.calls.length, 0, 'no provider call may be issued for a degenerate schema');

  // A completely bare {type:'object'} node (e.g. objectArray items).
  const bareObject = await runWithSchema({
    type: 'object',
    required: ['rows'],
    properties: {
      rows: { type: 'array', items: { type: 'object' } },
    },
  });
  assert.ok(bareObject.thrown instanceof LlmGatewayError);
  assert.equal((bareObject.thrown as LlmGatewayError).code, 'InvalidRequestError');
  assert.equal(bareObject.calls.length, 0);
});

test('LLM gateway cancels an in-flight embedding request from the caller signal without retry', async () => {
  let requestCount = 0;
  const gateway = new BackendLlmGateway({
    settingsService: createSettingsService(),
    defaultMaxRetries: 3,
    fetchImpl: (async (_input, init) => {
      requestCount += 1;
      return new Promise<Response>((_resolve, reject) => {
        const abort = () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        };
        if (init?.signal?.aborted) {
          abort();
          return;
        }
        init?.signal?.addEventListener('abort', abort, { once: true });
      });
    }) as typeof fetch,
  });
  const controller = new AbortController();
  const pending = gateway.createEmbeddings({
    executionContext: { feature: 'test', operation: 'embedding-cancel' },
    model: { providerId: 'openai', modelId: 'text-embedding-3-large' },
    input: 'query',
    signal: controller.signal,
  });
  setTimeout(() => controller.abort(), 1);

  await assert.rejects(
    pending,
    (error: unknown) => error instanceof LlmGatewayError
      && error.code === 'TimeoutError'
      && error.retryable === false
      && error.telemetry?.request_count === 1
      && error.telemetry.retry_count === 0,
  );
  assert.equal(requestCount, 1);
});

test('LLM gateway maps DashScope chat completion JSON output and telemetry', async () => {
  const calls: Array<{ input: string; body: Record<string, unknown> }> = [];
  const gateway = new BackendLlmGateway({
    settingsService: createSettingsService(),
    fetchImpl: (async (input, init) => {
      calls.push({
        input: String(input),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      return new Response(JSON.stringify({
        choices: [
          { message: { content: JSON.stringify({ ok: true }) } },
        ],
        usage: { prompt_tokens: 13, completion_tokens: 5, total_tokens: 18 },
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch,
  });

  const response = await gateway.createStructuredOutput<{ ok: boolean }>({
    executionContext: { feature: 'test', operation: 'dashscope-structured' },
    model: { providerId: 'dashscope', modelId: 'qwen3.7-plus', profileId: 'default' },
    prompt: { promptTemplateId: 'test-prompt', version: 'v1' },
    messages: [{ role: 'user', content: 'return ok' }],
    schemaName: 'ok_schema',
    schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
    normalizedParams: {
      creativity: 'medium',
      reasoning_depth: 'none',
      output_budget: 'medium',
      structured_output_required: true,
      output_format: 'json_schema',
    },
    providerOverrides: { enable_thinking: false },
  });

  assert.equal(response.parsed.ok, true);
  assert.equal(response.telemetry.provider_id, 'dashscope');
  assert.equal(response.telemetry.model_id, 'qwen3.7-plus');
  assert.equal(response.telemetry.input_tokens, 13);
  assert.equal(response.telemetry.output_tokens, 5);
  assert.equal(calls[0]?.input, 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions');
  assert.equal(calls[0]?.body.model, 'qwen3.7-plus');
  assert.deepEqual(calls[0]?.body.response_format, { type: 'json_object' });
  assert.deepEqual(calls[0]?.body.extra_body, { enable_thinking: false });
  const messages = calls[0]?.body.messages as Array<{ role: string; content: string }>;
  assert.equal(messages[0]?.role, 'system');
  assert.match(messages[0]?.content ?? '', /\bJSON\b/);
  assert.match(messages[0]?.content ?? '', /schema_name: ok_schema/);
  assert.match(messages[0]?.content ?? '', /"ok"/);
  assert.equal(messages[1]?.content, 'return ok');
});

test('LLM gateway maps DeepSeek V4 thinking chat completion JSON output and telemetry', async () => {
  const calls: Array<{ input: string; body: Record<string, unknown> }> = [];
  const gateway = new BackendLlmGateway({
    settingsService: createSettingsService(),
    fetchImpl: (async (input, init) => {
      calls.push({
        input: String(input),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      return new Response(JSON.stringify({
        choices: [
          {
            message: {
              reasoning_content: 'internal reasoning must not be parsed as structured output',
              content: JSON.stringify({ ok: true }),
            },
          },
        ],
        usage: { prompt_tokens: 17, completion_tokens: 9, total_tokens: 26 },
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch,
  });

  const response = await gateway.createStructuredOutput<{ ok: boolean }>({
    executionContext: { feature: 'test', operation: 'deepseek-structured' },
    model: { providerId: 'deepseek', modelId: 'deepseek-v4-pro', profileId: 'debate-worker' },
    prompt: { promptTemplateId: 'test-prompt', version: 'v1' },
    messages: [{ role: 'user', content: 'return ok' }],
    schemaName: 'ok_schema',
    schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
    normalizedParams: {
      creativity: 'medium',
      reasoning_depth: 'high',
      output_budget: 'large',
      structured_output_required: true,
      output_format: 'json_schema',
    },
  });

  assert.equal(response.parsed.ok, true);
  assert.equal(response.telemetry.provider_id, 'deepseek');
  assert.equal(response.telemetry.model_id, 'deepseek-v4-pro');
  assert.equal(response.telemetry.input_tokens, 17);
  assert.equal(response.telemetry.output_tokens, 9);
  assert.equal(calls[0]?.input, 'https://api.deepseek.com/chat/completions');
  assert.equal(calls[0]?.body.model, 'deepseek-v4-pro');
  assert.deepEqual(calls[0]?.body.response_format, { type: 'json_object' });
  assert.deepEqual(calls[0]?.body.thinking, { type: 'enabled' });
  assert.equal(calls[0]?.body.reasoning_effort, 'high');
  assert.equal(calls[0]?.body.extra_body, undefined);
  const messages = calls[0]?.body.messages as Array<{ role: string; content: string }>;
  assert.equal(messages[0]?.role, 'system');
  assert.match(messages[0]?.content ?? '', /schema_name: ok_schema/);
  assert.equal(messages[1]?.content, 'return ok');
});

test('LLM gateway retries rate limits and records canonical telemetry', async () => {
  let callCount = 0;
  const gateway = new BackendLlmGateway({
    settingsService: createSettingsService(),
    fetchImpl: (async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(JSON.stringify({ error: { message: 'slow down' } }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': '0.001' },
        });
      }
      return new Response(JSON.stringify({ output_text: JSON.stringify({ ok: true }) }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch,
  });

  const response = await gateway.createStructuredOutput<{ ok: boolean }>({
    executionContext: { feature: 'test', operation: 'retry' },
    model: { providerId: 'openai', modelId: 'gpt-test' },
    prompt: { promptTemplateId: 'retry-prompt', version: 'v1' },
    messages: [{ role: 'user', content: 'return ok' }],
    schemaName: 'ok_schema',
    schema: { type: 'object', properties: { ok: { type: 'boolean' } } },
    policy: { maxRetries: 1, timeoutMs: 1_000 },
  });

  assert.equal(response.parsed.ok, true);
  assert.equal(response.telemetry.request_count, 2);
  assert.equal(response.telemetry.retry_count, 1);
  assert.equal(response.telemetry.rate_limit_count, 1);
});

test('computes telemetry cost_usd from the pricing table and degrades to null when unpriced', async () => {
  const makeGateway = (pricingTable: LlmPricingTable) =>
    new BackendLlmGateway({
      settingsService: createSettingsService(),
      pricingTable,
      fetchImpl: (async () => new Response(JSON.stringify({
        output_text: JSON.stringify({ ok: true }),
        usage: { input_tokens: 1_000_000, output_tokens: 500_000, total_tokens: 1_500_000 },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as typeof fetch,
    });

  const priced = await makeGateway({
    openai: { 'gpt-test': { input_usd_per_mtok: 2, output_usd_per_mtok: 10 } },
  }).createStructuredOutput<{ ok: boolean }>({
    executionContext: { feature: 'test', operation: 'structured' },
    model: { providerId: 'openai', modelId: 'gpt-test', profileId: 'test-profile' },
    prompt: { promptTemplateId: 'test-prompt', version: 'v1' },
    messages: [{ role: 'user', content: 'x' }],
    schemaName: 'ok_schema',
    schema: { type: 'object', additionalProperties: false, required: ['ok'], properties: { ok: { type: 'boolean' } } },
  });
  assert.equal(priced.telemetry.cost_usd, 7);

  const unpriced = await makeGateway({}).createStructuredOutput<{ ok: boolean }>({
    executionContext: { feature: 'test', operation: 'structured' },
    model: { providerId: 'openai', modelId: 'gpt-test', profileId: 'test-profile' },
    prompt: { promptTemplateId: 'test-prompt', version: 'v1' },
    messages: [{ role: 'user', content: 'x' }],
    schemaName: 'ok_schema',
    schema: { type: 'object', additionalProperties: false, required: ['ok'], properties: { ok: { type: 'boolean' } } },
  });
  assert.equal(unpriced.telemetry.cost_usd, null);
});

test('LLM gateway computes input-only cost for embedding models (T-130 W-04)', async () => {
  const gateway = new BackendLlmGateway({
    settingsService: createSettingsService(),
    fetchImpl: (async () => new Response(JSON.stringify({
      data: [{ embedding: [0.1, 0.2, 0.3] }],
      usage: { prompt_tokens: 1000000, total_tokens: 1000000 },
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch,
  });

  const response = await gateway.createEmbeddings({
    executionContext: { feature: 'test', operation: 'embedding-cost' },
    model: { providerId: 'openai', modelId: 'text-embedding-3-large', profileId: 'embedding-test' },
    input: ['a'],
  });

  assert.equal(response.telemetry.embedding_input_tokens, 1000000);
  // input-only billing: 1M tokens * $0.13/M, no completion tokens required.
  assert.equal(response.telemetry.cost_usd, 0.13);
});

test('normalizeOpenAiStructuredOutputSchema rewrites oneOf to anyOf for OpenAI strict mode (N8 risk_source_reviews)', () => {
  const normalized = normalizeOpenAiStructuredOutputSchema(
    topicSelectionValueAssessmentDraftV2Schema,
  ) as {
    properties?: {
      risk_source_reviews?: {
        items?: {
          oneOf?: unknown;
          anyOf?: Array<{
            additionalProperties?: boolean;
            required?: string[];
            properties?: {
              classification?: { type?: string; enum?: string[]; const?: unknown };
              deferred_item?: { additionalProperties?: boolean; required?: string[] };
            };
          }>;
        };
      };
    };
  };

  const hasOneOf = (node: unknown): boolean => {
    if (Array.isArray(node)) {
      return node.some(hasOneOf);
    }
    if (!node || typeof node !== 'object') {
      return false;
    }
    return Object.entries(node).some(([key, value]) => key === 'oneOf' || hasOneOf(value));
  };

  assert.equal(hasOneOf(normalized), false, 'normalized strict schema must not contain oneOf');
  const reviewItem = normalized.properties?.risk_source_reviews?.items;
  assert.equal(reviewItem?.oneOf, undefined);
  assert.equal(reviewItem?.anyOf?.length, 2);
  assert.equal(reviewItem?.anyOf?.[0]?.additionalProperties, false);
  assert.equal(reviewItem?.anyOf?.[1]?.additionalProperties, false);
  assert.equal(reviewItem?.anyOf?.[1]?.properties?.classification?.const, undefined);
  assert.deepEqual(reviewItem?.anyOf?.[1]?.properties?.classification?.enum, ['deferred_spec']);
  assert.equal(reviewItem?.anyOf?.[1]?.properties?.classification?.type, 'string');
  assert.equal(reviewItem?.anyOf?.[1]?.properties?.deferred_item?.additionalProperties, false);
});

test('normalizeOpenAiStructuredOutputSchema strips contains/minProperties/maxProperties for OpenAI strict mode (CoreMotive bootstrap)', () => {
  const normalized = normalizeOpenAiStructuredOutputSchema(
    coreMotiveBootstrapProposalSchema,
  ) as {
    properties?: {
      assertions?: {
        type?: string;
        contains?: unknown;
        items?: { additionalProperties?: boolean };
      };
    };
  };

  const hasDisallowed = (node: unknown): boolean => {
    if (Array.isArray(node)) {
      return node.some(hasDisallowed);
    }
    if (!node || typeof node !== 'object') {
      return false;
    }
    return Object.entries(node).some(
      ([key, value]) =>
        ['contains', 'minContains', 'maxContains', 'minProperties', 'maxProperties', 'oneOf', 'uniqueItems'].includes(key)
        || hasDisallowed(value),
    );
  };

  assert.equal(hasDisallowed(normalized), false);
  assert.equal(normalized.properties?.assertions?.type, 'array');
  assert.equal(normalized.properties?.assertions?.contains, undefined);
  assert.equal(normalized.properties?.assertions?.items?.additionalProperties, false);
});
