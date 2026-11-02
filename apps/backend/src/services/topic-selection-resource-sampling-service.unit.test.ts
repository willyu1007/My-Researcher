import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';

import type { TopicSelectionFunctionalRef } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type {
  TopicSelectionResourceCandidateClassificationDraft,
  TopicSelectionResourceSamplingLlmOutput,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-resource-sampling-contracts';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { InMemoryTopicSelectionResourceSamplingRepository } from '../repositories/in-memory-topic-selection-resource-sampling-repository.js';
import type {
  LiteraturePipelineStateRecord,
  LiteratureRecord,
  LiteratureRepository,
  LiteratureSourceRecord,
  TopicLiteratureScopeRecord,
} from '../repositories/literature-repository.js';
import {
  type LlmCallTelemetry,
  type LlmStructuredOutputRequest,
} from './llm-gateway.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import {
  TopicSelectionAgentOrchestratorService,
  type TopicSelectionAgentOrchestratorLlmGateway,
} from './topic-selection-agent-orchestrator-service.js';
import {
  TOPIC_SELECTION_RESOURCE_SAMPLING_NODE_ID,
  TOPIC_SELECTION_RESOURCE_SAMPLING_PROMPT_TEMPLATE_ID,
  TOPIC_SELECTION_RESOURCE_SAMPLING_PROMPT_TEMPLATE_VERSION,
  TOPIC_SELECTION_RESOURCE_SAMPLING_WORKFLOW_PROFILE_KEY,
  TopicSelectionResourceSamplingService,
} from './topic-selection-resource-sampling-service.js';
import { fakeCodexCliRunner } from './test-fixtures/topic-selection-codex-cli-fake-app-server.js';
import { createDefaultTopicSelectionModelProfileRegistry, TopicSelectionModelProfileRegistryService } from './topic-selection-model-profile-registry-service.js';

const NOW = '2026-05-17T08:00:00.000Z';
const TOPIC_ID = 'ai-rag-finetuning-2022-2026';
const TITLE_CARD_ID = 'title_card_sampling_1';

test('Codex sampling qualification with pinned abstracts and durable commit recovery', {
  skip: process.env.TOPIC_SELECTION_CODEX_QUALIFICATION !== 'live',
}, async t => {
  const { qualificationSources, QUALIFICATION_SOURCE_PINS } = await import('./test-fixtures/topic-selection-codex-qualification-sources.js');
  const { qualificationRunner } = await import('./test-fixtures/topic-selection-codex-qualification-runner.js');
  const sourceFile = process.env.TOPIC_SELECTION_QUALIFICATION_SOURCES;
  const outputRoot = process.env.TOPIC_SELECTION_QUALIFICATION_OUTPUT;
  const model = process.env.TOPIC_SELECTION_CODEX_MODEL;
  const home = process.env.TOPIC_SELECTION_CODEX_HOME;
  const runId = process.env.TOPIC_SELECTION_QUALIFICATION_RUN_ID;
  if (!sourceFile || !outputRoot || !model || !home || !runId || !/^[a-zA-Z0-9_-]{1,40}$/.test(runId)
    || process.env.TOPIC_SELECTION_QUALIFICATION_UNCAPPED !== '1') throw new Error('Explicit live sampling qualification configuration is required.');
  await qualificationSources(sourceFile, TITLE_CARD_ID); // Verify the original abstract checksums before metered work.
  const sources = JSON.parse(await fs.readFile(sourceFile, 'utf8')) as Array<{ id: string; url: string; abstract: string }>;
  const metadata = {
    '2004.04906v3': ['Dense Passage Retrieval for Open-Domain Question Answering', 2020],
    '2104.08663v4': ['BEIR: A Heterogeneous Benchmark for Zero-shot Evaluation of Information Retrieval Models', 2021],
    '2307.03172v3': ['Lost in the Middle: How Language Models Use Long Contexts', 2023],
  } as const;
  const records = QUALIFICATION_SOURCE_PINS.map(pin => {
    const s = sources.find(source => source.id === pin.id)!;
    return { ...literature(`arxiv:${s.id}`, metadata[pin.id][0], s.abstract),
      authors: [], year: metadata[pin.id][1], arxivId: s.id };
  });
  const limits = { attempts: null, tokens: null, duration_ms: null,
    attempt_ms: Number(process.env.TOPIC_SELECTION_QUALIFICATION_ATTEMPT_MS) };
  const { runner, budget, directory } = qualificationRunner({ codex_home: home, model, reasoning_effort: 'high',
    binary: process.env.TOPIC_SELECTION_CODEX_BINARY, timeout_ms: limits.attempt_ms }, outputRoot, limits);
  t.after(() => runner.shutdown());
  t.after(() => budget?.close());
  await fs.writeFile(join(directory, `${runId}-manifest.json`), JSON.stringify({ kind: 'sampling', model, limits,
    source_file: sourceFile, isolated_candidate_pool: true, started_at: new Date().toISOString() }, null, 2), { mode: 0o600, flag: 'wx' });
  const controlPlane = new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository());
  const registry = createDefaultTopicSelectionModelProfileRegistry();
  if (process.env.TOPIC_SELECTION_QUALIFICATION_SHIPPED !== '1') {
    const profile = registry.profiles.find(p => p.profile_id === TOPIC_SELECTION_RESOURCE_SAMPLING_WORKFLOW_PROFILE_KEY)!;
    if (!profile.allowed_execution_modes.includes('codex_cli')) profile.allowed_execution_modes.push('codex_cli');
    profile.run_mode_eligibility.codex_cli = ['product'];
  }
  const modelProfileRegistry = new TopicSelectionModelProfileRegistryService({ registry });
  const gateway = new StubLlmGateway(new Error('Unexpected provider work in CLI qualification'));
  const repository = new InMemoryTopicSelectionResourceSamplingRepository();
  const ids = makeIdFactory();
  const opts = { repository, controlPlaneService: controlPlane, modelProfileRegistry, idFactory: (prefix: string) => `${runId}_${ids(prefix)}`,
    agentOrchestrator: new TopicSelectionAgentOrchestratorService({ controlPlane, modelProfileRegistry,
      llmGateway: gateway, codexCliRunner: runner, codexCliModelId: model }) };
  const service = makeService(makeLlmOutput(), records, opts);
  const create = repository.createResourceSampleSet.bind(repository);
  repository.createResourceSampleSet = async () => { throw new Error('Qualification simulated commit interruption'); };
  const before = budget!.snapshot().attempts.length;
  const request = { topic_id: TOPIC_ID, title_card_id: TITLE_CARD_ID, sample_size: 3,
    execution_spec: { execution_mode: 'codex_cli' as const, submission_id: runId } };
  await assert.rejects(service.createResourceSampleSet(request), /Qualification simulated commit interruption/);
  repository.createResourceSampleSet = create;
  const result = await makeService(makeLlmOutput(), [], opts).createResourceSampleSet(request);
  const artifacts = await controlPlane.listArtifactRefsByWorkflowRunId(result.sample_set.workflow_run_id!);
  await fs.writeFile(join(directory, `${runId}-result.json`), JSON.stringify({ result, artifacts }, null, 2), { mode: 0o600 });
  assert.equal(budget!.snapshot().attempts.length, before + 1);
  assert.equal(budget!.snapshot().attempts.at(-1)?.status, 'succeeded');
  assert.equal(gateway.calls.length, 0);
  assert.equal(result.sample_set.model.provider_id, 'codex');
  assert.equal(result.sample_set.model.model_id, model);
  assert.notEqual(result.sample_set.status, 'blocked');
  const classifications = result.audit.llm_structured_output.classifications as TopicSelectionResourceCandidateClassificationDraft[];
  assert.deepEqual(classifications.map(c => c.literature_ref.ref_id).sort(), records.map(r => r.id).sort());
  for (const c of classifications) {
    assert.equal(c.literature_ref.ref_type, 'literature_record');
    assert.equal(c.literature_ref.title_card_id, TITLE_CARD_ID);
    assert.equal(c.literature_ref.version_id, null);
    assert.equal(c.literature_ref.legacy_ref ?? null, null);
  }
  assert.ok(result.selected_items.length > 0);
  assert.ok(artifacts.some(a => a.payload?.schema_version === 'topic-selection-codex-cli-trace-v1'));
  assert.deepEqual(await service.createResourceSampleSet(request), result);
  assert.equal(budget!.snapshot().attempts.length, before + 1);
});

function ref(id: string): TopicSelectionFunctionalRef {
  return {
    ref_type: 'literature_record',
    ref_id: id,
    title_card_id: TITLE_CARD_ID,
    version_id: null,
  };
}

function makeTelemetry(): LlmCallTelemetry {
  return {
    provider_id: 'openai',
    model_id: 'gpt-6.1-sol',
    profile_id: TOPIC_SELECTION_RESOURCE_SAMPLING_WORKFLOW_PROFILE_KEY,
    prompt_template_id: TOPIC_SELECTION_RESOURCE_SAMPLING_PROMPT_TEMPLATE_ID,
    prompt_template_version: TOPIC_SELECTION_RESOURCE_SAMPLING_PROMPT_TEMPLATE_VERSION,
    elapsed_ms: 10,
    request_count: 1,
    retry_count: 0,
    timeout_count: 0,
    rate_limit_count: 0,
    input_tokens: 100,
    output_tokens: 200,
    embedding_input_tokens: null,
    total_tokens: 300,
    cost_usd: null,
    provider_side_cache_hit: null,
    provider_side_cache_read_tokens: null,
    provider_side_cache_write_tokens: null,
  };
}

class StubLlmGateway implements TopicSelectionAgentOrchestratorLlmGateway {
  calls: LlmStructuredOutputRequest[] = [];

  constructor(private readonly output: TopicSelectionResourceSamplingLlmOutput | Error) {}

  async createStructuredOutput<T>(request: LlmStructuredOutputRequest) {
    this.calls.push(request);
    if (this.output instanceof Error) {
      throw this.output;
    }
    return {
      parsed: this.output as T,
      raw: { output: this.output },
      telemetry: makeTelemetry(),
    };
  }
}

function makeIdFactory() {
  const counters = new Map<string, number>();
  return (prefix: string) => {
    const next = (counters.get(prefix) ?? 0) + 1;
    counters.set(prefix, next);
    return `${prefix}_${next}`;
  };
}

function literature(id: string, title: string, keyContentDigest: string, tags: string[] = []): LiteratureRecord {
  return {
    id,
    title,
    abstractText: keyContentDigest,
    keyContentDigest,
    authors: ['A. Author'],
    year: 2025,
    doiNormalized: null,
    arxivId: null,
    normalizedTitle: title.toLowerCase(),
    titleAuthorsYearHash: `${id}_hash`,
    rightsClass: 'OA',
    tags,
    activeEmbeddingVersionId: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function scope(literatureId: string, activationScore = 0.8): TopicLiteratureScopeRecord {
  return {
    id: `scope_${literatureId}`,
    topicId: TOPIC_ID,
    literatureId,
    scopeStatus: 'in_scope',
    reason: null,
    activationStatus: 'active',
    activationReason: 'Activated for topic sampling.',
    activationScore,
    activatedAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function pipeline(literatureId: string): LiteraturePipelineStateRecord {
  return {
    id: `pipeline_${literatureId}`,
    literatureId,
    citationComplete: true,
    abstractReady: true,
    keyContentReady: true,
    dedupStatus: 'unique',
    updatedAt: NOW,
  };
}

function source(literatureId: string): LiteratureSourceRecord {
  return {
    id: `source_${literatureId}`,
    literatureId,
    provider: 'manual',
    sourceItemId: `source_item_${literatureId}`,
    sourceUrl: `https://example.test/${literatureId}`,
    rawPayload: {},
    fetchedAt: NOW,
  };
}

function makeLiteratureRepository(records: LiteratureRecord[]): LiteratureRepository {
  const byId = new Map(records.map((record) => [record.id, record]));
  const scopes = records.map((record, index) => scope(record.id, 0.9 - index * 0.03));
  const pipelines = records.map((record) => pipeline(record.id));
  const sources = records.map((record) => source(record.id));
  return {
    listTopicScopesByTopicId: async (topicId: string) =>
      topicId === TOPIC_ID ? scopes : [],
    listLiteraturesByIds: async (ids: string[]) =>
      ids.map((id) => byId.get(id)).filter((record): record is LiteratureRecord => Boolean(record)),
    listPipelineStatesByLiteratureIds: async (ids: string[]) =>
      pipelines.filter((record) => ids.includes(record.literatureId)),
    listSourcesByLiteratureId: async (literatureId: string) =>
      sources.filter((record) => record.literatureId === literatureId),
  } as Partial<LiteratureRepository> as LiteratureRepository;
}

function makeLlmOutput(): TopicSelectionResourceSamplingLlmOutput {
  const scores = {
    support: 0,
    challenge: 0,
    baseline: 0,
    context: 0,
    review: 0,
    excluded: 0,
  };
  return {
    classifications: [
      {
        literature_ref: ref('lit_rag_positive'),
        primary_role: 'support',
        topic_relevance: 0.94,
        evidence_polarity: 'positive_method',
        role_scores: { ...scores, support: 0.95 },
        confidence: 0.9,
        classification_rationale: 'Shows a positive RAG method result.',
        method_families: ['rag'],
      },
      {
        literature_ref: ref('lit_poisoning_risk'),
        primary_role: 'support',
        topic_relevance: 0.9,
        evidence_polarity: 'risk_or_failure',
        role_scores: { ...scores, support: 0.92, challenge: 0.86 },
        confidence: 0.88,
        classification_rationale: 'Discusses poisoning attacks and source verification failure modes.',
        method_families: ['rag_security'],
      },
      {
        literature_ref: ref('lit_benchmark'),
        primary_role: 'baseline',
        topic_relevance: 0.86,
        evidence_polarity: 'evaluation_baseline',
        role_scores: { ...scores, baseline: 0.91 },
        confidence: 0.84,
        classification_rationale: 'Benchmark and comparison evidence for retrieval methods.',
        method_families: ['benchmark'],
      },
      {
        literature_ref: ref('lit_foundation'),
        primary_role: 'context',
        topic_relevance: 0.79,
        evidence_polarity: 'foundation_context',
        role_scores: { ...scores, context: 0.88 },
        confidence: 0.82,
        classification_rationale: 'Foundation context for retrieval augmented generation.',
        method_families: ['foundation'],
      },
      {
        literature_ref: ref('lit_topic_drift'),
        primary_role: 'excluded',
        topic_relevance: 0.1,
        evidence_polarity: 'topic_drift',
        role_scores: { ...scores, excluded: 0.9 },
        confidence: 0.92,
        classification_rationale: 'Drifts into unrelated wireless sensing.',
        exclusion_reason: 'TOPIC_DRIFT',
        method_families: [],
      },
      {
        literature_ref: ref('lit_lora_review'),
        primary_role: 'review',
        topic_relevance: 0.72,
        evidence_polarity: 'mixed',
        role_scores: { ...scores, review: 0.8 },
        confidence: 0.75,
        classification_rationale: 'LoRA fine-tuning evidence needs human review before sampling.',
        review_reason: 'FINE_TUNING_AMBIGUOUS',
        method_families: ['lora'],
      },
    ],
  };
}

function makeAgentOrchestrator(
  controlPlane: TopicSelectionControlPlaneService,
  llmGateway: TopicSelectionAgentOrchestratorLlmGateway,
): TopicSelectionAgentOrchestratorService {
  return new TopicSelectionAgentOrchestratorService({
    controlPlane,
    llmGateway,
  });
}

function makeService(
  output: TopicSelectionResourceSamplingLlmOutput | Error,
  records: LiteratureRecord[] = [
    literature('lit_rag_positive', 'RAG improves answer grounding', 'Retrieval augmented generation improves factual grounding.', ['rag']),
    literature('lit_poisoning_risk', 'Poisoning attacks against RAG', 'Adversarial poisoning and source verification failures in RAG.', ['security']),
    literature('lit_benchmark', 'RAG benchmark comparison', 'Benchmark evaluation and comparison dataset for retrieval methods.', ['benchmark']),
    literature('lit_foundation', 'Foundation overview for RAG', 'Foundation context and background for retrieval augmented systems.', ['context']),
    literature('lit_topic_drift', 'Wireless sensor routing', 'Wireless routing unrelated to RAG and fine-tuning.', ['drift']),
    literature('lit_lora_review', 'LoRA fine-tuning for RAG', 'LoRA fine-tuning adapter evidence for RAG workflows.', ['fine-tuning']),
  ],
  extraOptions: Partial<ConstructorParameters<typeof TopicSelectionResourceSamplingService>[0]> = {},
) {
  const controlPlane = new TopicSelectionControlPlaneService(
    new InMemoryTopicSelectionControlPlaneRepository(),
    { idFactory: makeIdFactory(), now: () => NOW },
  );
  const llmGateway = new StubLlmGateway(output);
  return new TopicSelectionResourceSamplingService({
    repository: new InMemoryTopicSelectionResourceSamplingRepository(),
    literatureRepository: makeLiteratureRepository(records),
    controlPlaneService: controlPlane,
    agentOrchestrator: makeAgentOrchestrator(controlPlane, llmGateway),
    idFactory: makeIdFactory(),
    now: () => NOW,
    // Zero backoff in tests: failure-path tests would otherwise sleep the real 1.5s/3s
    // production backoff between retries (review finding — one gateway-failure test cost ~4.5s).
    classificationRetryPolicy: { backoffMs: () => 0 },
    ...extraOptions,
  });
}

async function makeCliSampling(t: TestContext, outcome: 'success' | 'timeout' = 'success', output = makeLlmOutput()) {
  const home = await fs.mkdtemp(join(tmpdir(), 'sampling-cli-'));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  const controlPlane = new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository());
  const registry = createDefaultTopicSelectionModelProfileRegistry();
  const profile = registry.profiles.find(p => p.profile_id === TOPIC_SELECTION_RESOURCE_SAMPLING_WORKFLOW_PROFILE_KEY)!;
  if (!profile.allowed_execution_modes.includes('codex_cli')) profile.allowed_execution_modes.push('codex_cli');
  profile.run_mode_eligibility.codex_cli = ['product'];
  const modelProfileRegistry = new TopicSelectionModelProfileRegistryService({ registry });
  let calls = 0;
  const runner = fakeCodexCliRunner({ codex_home: home, model: 'gpt-6-astra', reasoning_effort: 'high' }, async ({ prompt }) => {
    calls++;
    if (outcome === 'timeout') return { timeout: true };
    assert.match(prompt, /RAG improves answer grounding/);
    return JSON.stringify(output);
  });
  t.after(() => runner.shutdown());
  const gateway = new StubLlmGateway(new Error('Unexpected provider call'));
  const repository = new InMemoryTopicSelectionResourceSamplingRepository();
  const serviceOptions = { repository, controlPlaneService: controlPlane, modelProfileRegistry,
    agentOrchestrator: new TopicSelectionAgentOrchestratorService({ controlPlane, modelProfileRegistry,
      llmGateway: gateway, codexCliRunner: runner, codexCliModelId: 'gpt-6-astra' }) };
  const restart = () => makeService(makeLlmOutput(), [], serviceOptions);
  const service = makeService(makeLlmOutput(), undefined, serviceOptions);
  return { service, restart, repository, controlPlane, gateway, modelProfileRegistry, get calls() { return calls; } };
}

test('CLI sampling recovers its exact prepared sample after a failed domain transaction, including concurrent recovery', async t => {
  const ctx = await makeCliSampling(t);
  const create = ctx.repository.createResourceSampleSet.bind(ctx.repository);
  ctx.repository.createResourceSampleSet = async () => { throw new Error('Database unavailable'); };
  const input = { topic_id: TOPIC_ID, title_card_id: TITLE_CARD_ID, sample_size: 4,
    execution_spec: { execution_mode: 'codex_cli' as const, submission_id: 'sampling-recovery-1' } };
  await assert.rejects(ctx.service.createResourceSampleSet(input), /Database unavailable/);
  ctx.repository.createResourceSampleSet = create;
  const [a, b] = await Promise.all([ctx.restart().createResourceSampleSet(input), ctx.restart().createResourceSampleSet(input)]);
  assert.deepEqual(a, b);
  assert.equal(a.candidate_items.length, 6);
  assert.ok(a.selected_items.length > 0);
  assert.equal(ctx.calls, 1);
  assert.equal(ctx.gateway.calls.length, 0);
});

test('CLI sampling prevents concurrent paid work and refuses interrupted submissions before preparation', async t => {
  const ctx = await makeCliSampling(t);
  const input = { topic_id: TOPIC_ID, title_card_id: TITLE_CARD_ID,
    execution_spec: { execution_mode: 'codex_cli' as const, submission_id: 'sampling-race-1' } };
  const outcomes = await Promise.allSettled([ctx.service.createResourceSampleSet(input), ctx.service.createResourceSampleSet(input)]);
  assert.equal(outcomes.filter(o => o.status === 'fulfilled').length, 1);
  assert.equal(ctx.calls, 1);
  const compile = ctx.controlPlane.compileInputSnapshot.bind(ctx.controlPlane);
  ctx.controlPlane.compileInputSnapshot = async () => { throw new Error('Process interrupted before model'); };
  const interrupted = { ...input, execution_spec: { ...input.execution_spec, submission_id: 'sampling-interrupted-1' } };
  await assert.rejects(ctx.service.createResourceSampleSet(interrupted), /Process interrupted/);
  ctx.controlPlane.compileInputSnapshot = compile;
  await assert.rejects(ctx.restart().createResourceSampleSet(interrupted), /in progress or interrupted before preparation/);
  assert.equal(ctx.calls, 1);
});

test('resource sampling does not retry an ambiguous CLI timeout or fall back to a provider', async t => {
  const ctx = await makeCliSampling(t, 'timeout');
  const result = await ctx.service.createResourceSampleSet({ topic_id: TOPIC_ID, title_card_id: TITLE_CARD_ID,
    execution_spec: { execution_mode: 'codex_cli', submission_id: 'sampling-timeout' } });
  assert.equal(ctx.calls, 1);
  assert.equal(ctx.gateway.calls.length, 0);
  assert.equal(result.sample_set.status, 'blocked');
  assert.equal(result.selected_items.length, 0);
  assert.equal(result.sample_set.model.provider_id, 'codex');
});

test('resource sampling routes provider batches through runtime audit and token budget gate', async () => {
  const controlPlaneRepository = new InMemoryTopicSelectionControlPlaneRepository();
  const controlPlane = new TopicSelectionControlPlaneService(
    controlPlaneRepository,
    { idFactory: makeIdFactory(), now: () => NOW },
  );
  const llmGateway = new StubLlmGateway({ classifications: makeLlmOutput().classifications.slice(0, 4) });
  const service = new TopicSelectionResourceSamplingService({
    repository: new InMemoryTopicSelectionResourceSamplingRepository(),
    literatureRepository: makeLiteratureRepository([
      literature('lit_rag_positive', 'RAG improves answer grounding', 'Retrieval augmented generation improves factual grounding.', ['rag']),
      literature('lit_poisoning_risk', 'Poisoning attacks against RAG', 'Adversarial poisoning and source verification failures in RAG.', ['security']),
      literature('lit_benchmark', 'RAG benchmark comparison', 'Benchmark evaluation and comparison dataset for retrieval methods.', ['benchmark']),
      literature('lit_foundation', 'Foundation overview for RAG', 'Foundation context and background for retrieval augmented systems.', ['context']),
    ]),
    controlPlaneService: controlPlane,
    agentOrchestrator: makeAgentOrchestrator(controlPlane, llmGateway),
    idFactory: makeIdFactory(),
    now: () => NOW,
  });

  const result = await service.createResourceSampleSet({
    topic_id: TOPIC_ID,
    title_card_id: TITLE_CARD_ID,
    sample_size: 4,
  });

  assert.equal(llmGateway.calls.length, 1);
  assert.equal(llmGateway.calls[0]!.model.providerId, 'openai');
  assert.equal(llmGateway.calls[0]!.model.modelId, 'gpt-6.1-sol');
  assert.equal(llmGateway.calls[0]!.model.profileId, TOPIC_SELECTION_RESOURCE_SAMPLING_WORKFLOW_PROFILE_KEY);
  assert.equal(
    llmGateway.calls[0]!.executionContext.metadata?.model_option_id,
    `${TOPIC_SELECTION_RESOURCE_SAMPLING_WORKFLOW_PROFILE_KEY}.openai-balanced`,
  );
  assert.equal(result.sample_set.workflow_run_id?.startsWith('workflow_run_'), true);
  const artifacts = await controlPlane.listArtifactRefsByWorkflowRunId(result.sample_set.workflow_run_id!);
  const runtimeAudit = artifacts.find((artifact) => {
    const payload = artifact.payload as Record<string, unknown> | null;
    return payload?.schema_version === 'topic-selection-agent-invocation-audit-v1';
  });
  assert.ok(runtimeAudit);
  const auditPayload = runtimeAudit.payload as {
    node_id: string;
    provenance: {
      prompt_packet_hash: string;
      prompt_quality_report_ref?: TopicSelectionFunctionalRef | null;
      redacted_prompt_artifact_ref?: TopicSelectionFunctionalRef | null;
      source_kind: string;
      non_provider: boolean;
      cache_status: string;
    };
    token_budget_gate_result: { decision: string } | null;
  };
  assert.equal(auditPayload.node_id, TOPIC_SELECTION_RESOURCE_SAMPLING_NODE_ID);
  assert.equal(auditPayload.provenance.source_kind, 'provider_response');
  assert.equal(auditPayload.provenance.non_provider, false);
  assert.equal(auditPayload.provenance.cache_status, 'not_applicable');
  assert.equal(auditPayload.provenance.prompt_packet_hash.length, 64);
  assert.equal(auditPayload.provenance.prompt_quality_report_ref?.ref_type, 'artifact_ref');
  assert.equal(auditPayload.provenance.redacted_prompt_artifact_ref?.ref_type, 'artifact_ref');
  assert.equal(auditPayload.token_budget_gate_result?.decision, 'within_budget');
  assert.equal(
    artifacts.some((artifact) =>
      (artifact.payload as Record<string, unknown> | null)?.payload_schema
        === 'TopicSelectionPromptQualityReport@v1'),
    true,
  );
  assert.equal(
    artifacts.some((artifact) =>
      (artifact.payload as Record<string, unknown> | null)?.payload_schema
        === 'TopicSelectionRedactedPromptPacketArtifact@v1'),
    true,
  );
});
