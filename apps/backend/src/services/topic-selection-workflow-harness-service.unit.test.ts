import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TopicSelectionCodexCliRunnerService } from './topic-selection-codex-cli-runner-service.js';
import { fakeCodexCliRunner } from './test-fixtures/topic-selection-codex-cli-fake-app-server.js';
import { TopicSelectionV1aCodexContextService } from './topic-selection-v1a-codex-context-service.js';
import { TopicSelectionResearchEvidencePacketService } from './topic-selection-research-evidence-packet-service.js';
import { TopicSelectionResearchCheckpointService } from './topic-selection-research-checkpoint-service.js';
import { TopicSelectionResearchGapProjectionService } from './topic-selection-research-gap-projection-service.js';
import { InMemoryTopicSelectionResearchCheckpointRepository } from '../repositories/in-memory-topic-selection-research-checkpoint-repository.js';
import { InMemoryTopicSelectionResearchArenaRepository } from '../repositories/in-memory-topic-selection-research-arena-repository.js';
import { TopicSelectionModelProfileRegistryService } from './topic-selection-model-profile-registry-service.js';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import {
  TOPIC_SELECTION_HUMAN_CONFIRMATION_INPUT_SCHEMA_VERSION,
  TOPIC_SELECTION_HUMAN_CONFIRMATION_SEMANTIC_REVIEW_SCHEMA_VERSION,
  TOPIC_SELECTION_NEED_ADJUDICATION_RECOMMENDATION_PACKET_SCHEMA_VERSION,
  type HumanConfirmationSemanticReview,
  type HumanConfirmationInput,
  type TopicSelectionNeedAdjudicationDecision,
  type TopicSelectionNeedAdjudicationRecommendationPacket,
  type TopicSelectionNeedDiscoveryArbiterContextPayload,
  type TopicSelectionNeedDiscoveryExplorationContextPayload,
  type TopicSelectionRankedCandidateDraftBatch,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-need-validation-contracts';
import {
  TOPIC_SELECTION_SEARCH_RUN_RECORD_BUNDLE_SCHEMA_VERSION,
  type TopicSelectionSearchPlanBlueprint,
  type TopicSelectionSearchRunRecordBundle,
  type TopicSelectionSearchRunHandoff,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-search-resource-contracts';
import {
  TOPIC_SELECTION_EVIDENCE_MAP_EXTRACTION_DRAFT_SCHEMA_VERSION,
  type TopicSelectionEvidenceMapExtractionDraft,
  type TopicSelectionEvidenceSourceLocator,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-evidence-map-contracts';
import { InMemoryTopicSelectionEvidenceMapRepository } from '../repositories/in-memory-topic-selection-evidence-map-repository.js';
import { InMemoryLiteratureRepository } from '../repositories/in-memory-literature-repository.js';
import { InMemoryTitleCardManagementRepository } from '../repositories/title-card-management.repository.js';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { InMemoryTopicSelectionNeedValidationRepository } from '../repositories/in-memory-topic-selection-need-validation-repository.js';
import { InMemoryTopicSelectionSearchResourceRepository } from '../repositories/in-memory-topic-selection-search-resource-repository.js';
import type { LiteratureRecord } from '../repositories/literature-repository.js';
import { TopicSelectionAgentOrchestratorService } from './topic-selection-agent-orchestrator-service.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import {
  type LlmCallTelemetry,
  type LlmStructuredOutputRequest,
  type LlmStructuredOutputResponse,
} from './llm-gateway.js';
import { TopicSelectionGenerateNeedCandidateOrchestratorAdapterService } from './topic-selection-generate-need-candidate-orchestrator-adapter-service.js';
import { TopicSelectionNeedDiscoveryArtifactBoundaryService } from './topic-selection-need-discovery-artifact-boundary-service.js';
import { TopicSelectionNeedDiscoveryContextCompilerService } from './topic-selection-need-discovery-context-compiler-service.js';
import { TopicSelectionContextPacketCacheService } from './topic-selection-context-packet-cache-service.js';
import {
  TopicSelectionCompressionRuntimeService,
} from './topic-selection-compression-runtime-service.js';
import { TopicSelectionPersistNeedCandidateBatchService } from './topic-selection-persist-need-candidate-batch-service.js';
import { TopicSelectionRankedCandidateDraftBatchValidatorService } from './topic-selection-ranked-candidate-draft-batch-validator-service.js';
import { TopicSelectionSearchResourceService } from './topic-selection-search-resource-service.js';
import {
  type TopicSelectionWorkflowHarnessCreateSearchPlanInput,
  type TopicSelectionWorkflowHarnessBuildEvidenceMapInput,
  type TopicSelectionWorkflowHarnessHumanConfirmNeedInput,
  type TopicSelectionWorkflowHarnessValidateNeedAdjudicationInput,
  type TopicSelectionWorkflowHarnessSnapshotLiteratureResourcePoolInput,
  type TopicSelectionWorkflowHarnessGenerateNeedCandidateInput,
  TopicSelectionWorkflowHarnessService,
} from './topic-selection-workflow-harness-service.js';
import {
  type TopicSelectionEvidenceMapEvidenceUnitInput,
  TopicSelectionEvidenceMapService,
} from './topic-selection-evidence-map-service.js';
import { TopicSelectionEvidenceMapMaterializationService } from './topic-selection-evidence-map-materialization-service.js';
import { TopicSelectionNeedValidationService } from './topic-selection-need-validation-service.js';
import {
  sha256Text,
} from './literature-content-processing-utils.js';
import {
  TOPIC_SELECTION_EVIDENCE_MAP_EXTRACTION_SINGLE_AGENT_PROFILE_ID,
  TOPIC_SELECTION_CONFIRMATION_SEMANTIC_REVIEW_SINGLE_AGENT_PROFILE_ID,
  TOPIC_SELECTION_GENERATE_NEED_CANDIDATE_SINGLE_AGENT_PROFILE_ID,
  TOPIC_SELECTION_NEED_ADJUDICATION_SINGLE_AGENT_PROFILE_ID,
} from './topic-selection-model-profile-registry-service.js';

class StubLlmGateway {
  readonly calls: LlmStructuredOutputRequest[] = [];
  private readonly outputsBySchemaName = new Map<
    string,
    unknown | ((request: LlmStructuredOutputRequest) => unknown)
  >();

  constructor(private readonly output: TopicSelectionRankedCandidateDraftBatch) {}

  setOutputForSchema(
    schemaName: string,
    output: unknown | ((request: LlmStructuredOutputRequest) => unknown),
  ): void {
    this.outputsBySchemaName.set(schemaName, output);
  }

  async createStructuredOutput<T>(
    request: LlmStructuredOutputRequest,
  ): Promise<LlmStructuredOutputResponse<T>> {
    this.calls.push(request);
    const configuredOutput = this.outputsBySchemaName.get(request.schemaName);
    const output = typeof configuredOutput === 'function'
      ? configuredOutput(request)
      : configuredOutput ?? this.output;
    return {
      parsed: output as T,
      raw: { output },
      telemetry: telemetry(),
    };
  }
}

async function makeRuntime(options: {
  productCheckpoints?: boolean;
  contextPacketCache?: TopicSelectionContextPacketCacheService;
  compressionRuntime?: TopicSelectionCompressionRuntimeService;
} = {}) {
  const controlPlaneRepository = new InMemoryTopicSelectionControlPlaneRepository();
  let sequence = 0;
  const controlPlane = new TopicSelectionControlPlaneService(controlPlaneRepository, {
    idFactory: (prefix) => `${prefix}_${++sequence}`,
    now: () => '2026-05-19T00:00:00.000Z',
  });
  const titleCards = new InMemoryTitleCardManagementRepository();
  const literature = new InMemoryLiteratureRepository();
  const searchResourceRepository = new InMemoryTopicSelectionSearchResourceRepository();
  const searchResources = new TopicSelectionSearchResourceService(
    searchResourceRepository,
    controlPlane,
    titleCards,
    literature,
    {
      idFactory: (prefix) => `${prefix}_${++sequence}`,
      now: () => '2026-05-19T00:00:00.000Z',
    },
  );
  const checkpointRepository = new InMemoryTopicSelectionResearchCheckpointRepository();
  const arenaRepository = new InMemoryTopicSelectionResearchArenaRepository();
  const checkpoints = new TopicSelectionResearchCheckpointService(checkpointRepository, controlPlane, { arenaRepository });
  const evidenceRepository = new InMemoryTopicSelectionEvidenceMapRepository();
  const evidenceMaps = new TopicSelectionEvidenceMapService(
    evidenceRepository,
    controlPlane,
    searchResourceRepository,
    literature,
    {
      checkpointControl: options.productCheckpoints ? checkpoints : undefined,
      idFactory: (prefix) => `${prefix}_${++sequence}`,
      now: () => '2026-05-19T00:00:00.000Z',
    },
  );
  const evidenceMapMaterializer = new TopicSelectionEvidenceMapMaterializationService();
  const artifactBoundary = new TopicSelectionNeedDiscoveryArtifactBoundaryService(controlPlane);
  const contextPacketCache = options.contextPacketCache ?? new TopicSelectionContextPacketCacheService();
  const contextCompiler = new TopicSelectionNeedDiscoveryContextCompilerService(artifactBoundary, {
    now: () => '2026-05-19T00:00:00.000Z',
  });
  const needValidationRepository = new InMemoryTopicSelectionNeedValidationRepository();
  const needService = new TopicSelectionNeedValidationService(
    needValidationRepository,
    controlPlane,
    evidenceMaps,
    searchResources,
    {
      checkpointGuard: options.productCheckpoints ? checkpoints : undefined,
      gapCheckpointProjector: options.productCheckpoints ? new TopicSelectionResearchGapProjectionService({ arenaRepository,
        candidateRepository: needValidationRepository, checkpointService: checkpoints, controlPlane }) : undefined,
      idFactory: (prefix) => `${prefix}_${++sequence}`,
      now: () => '2026-05-19T00:00:00.000Z',
    },
  );
  const needCandidateBatchPersistence = new TopicSelectionPersistNeedCandidateBatchService(
    needValidationRepository,
    { now: () => '2026-05-19T00:00:00.000Z', checkpointGuard: options.productCheckpoints ? checkpoints : undefined },
  );
  const llmGateway = new StubLlmGateway(rankedBatch());
  const agentOrchestrator = new TopicSelectionAgentOrchestratorService({
    controlPlane,
    llmGateway,
    now: () => '2026-05-19T00:00:00.000Z',
  });
  const buildHarness = (agentOrchestrator: TopicSelectionAgentOrchestratorService, modelProfileRegistry?: TopicSelectionModelProfileRegistryService) => {
    const generateNeedCandidateAdapter = new TopicSelectionGenerateNeedCandidateOrchestratorAdapterService({
    contextCompiler,
    agentOrchestrator,
    artifactBoundary,
    draftBatchValidator: new TopicSelectionRankedCandidateDraftBatchValidatorService({
      now: () => '2026-05-19T00:00:00.000Z',
    }),
    needCandidateBatchPersistence,
  });
  return new TopicSelectionWorkflowHarnessService({
    modelProfileRegistry,
    contextCompiler,
    generateNeedCandidateAdapter,
    artifactBoundary,
    contextPacketCache,
    controlPlane,
    searchResources,
    evidenceMaps,
    evidenceMapMaterializer,
    evidenceMapExtractionAgent: agentOrchestrator,
    codexContext: new TopicSelectionV1aCodexContextService({ literature, searchResources, evidenceMaps,
      researchEvidence: new TopicSelectionResearchEvidencePacketService({ literatureRepository: literature, evidenceMapRepository: evidenceRepository,
        directEvidenceReadinessResolver: async ids => new Map(ids.map(id => [id, { ready: true, reason: 'EVIDENCE_READY' as const,
          freshness: 'fresh' as const, freshness_detail: null }])) }) }),
    needValidation: needService,
    needAdjudicationAgent: agentOrchestrator,
    compressionRuntime: options.compressionRuntime,
  }, {
    now: () => '2026-05-19T00:00:00.000Z',
  });
  };
  const workflowHarness = buildHarness(agentOrchestrator);

  return {
    checkpoints, checkpointRepository,
    buildCliHarness: (runner: TopicSelectionCodexCliRunnerService, modelProfileRegistry: TopicSelectionModelProfileRegistryService) =>
      buildHarness(new TopicSelectionAgentOrchestratorService({ controlPlane, llmGateway, modelProfileRegistry,
        codexCliRunner: runner, codexCliModelId: runner.executionIdentity.model }), modelProfileRegistry),
    controlPlane,
    workflowHarness,
    controlPlaneRepository,
    literature,
    evidenceRepository,
    evidenceMaps,
    evidenceMapMaterializer,
    needService,
    needValidationRepository,
    searchResourceRepository,
    searchResources,
    titleCards,
    llmGateway,
    contextPacketCache,
  };
}

function ref(refType: string, refId: string): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: 'title_card_001',
  };
}

function refForTitleCard(
  refType: string,
  refId: string,
  titleCardId: string,
  versionId?: string | null,
): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: titleCardId,
    ...(versionId ? { version_id: versionId } : {}),
  };
}

function assertScenarioPassed(result: {
  scenario_status: 'passed' | 'failed';
  assertions: Array<{ passed: boolean }>;
}): void {
  assert.equal(
    result.scenario_status,
    'passed',
    JSON.stringify(result.assertions.filter((assertion) => !assertion.passed), null, 2),
  );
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

function rankedBatch(nodeAttemptId = 'node_attempt_001'): TopicSelectionRankedCandidateDraftBatch {
  return {
    schema_version: 'v1',
    draft_batch: {
      batch_id: nodeAttemptId === 'node_attempt_001' ? 'draft_batch_001' : `draft_batch_${nodeAttemptId}`,
      node_attempt_id: nodeAttemptId,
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

function makeLiterature(id: string, overrides: Partial<LiteratureRecord> = {}): LiteratureRecord {
  return {
    id,
    title: `Paper ${id}`,
    abstractText: 'A paper about robust literature retrieval.',
    keyContentDigest: 'problem: brittle retrieval; contribution: robust evidence indexing',
    authors: ['A. Researcher'],
    year: 2026,
    doiNormalized: null,
    arxivId: null,
    normalizedTitle: `paper ${id}`,
    titleAuthorsYearHash: `${id}-hash`,
    rightsClass: 'OA',
    tags: ['retrieval'],
    activeEmbeddingVersionId: null,
    createdAt: '2026-05-19T00:00:00.000Z',
    updatedAt: '2026-05-19T00:00:00.000Z',
    ...overrides,
  };
}

type OriginalSourceFixture = { title: string; url: string; text: string; paragraphs?: string[] };

async function seedSnapshotRuntime(options: {
  productCheckpoints?: boolean;
  sources?: OriginalSourceFixture[];
  mature?: boolean;
  missingLiterature?: boolean;
  compressionRuntime?: TopicSelectionCompressionRuntimeService;
} = {}) {
  const ctx = await makeRuntime({
    ...options,
  });
  const titleCard = await ctx.titleCards.createTitleCard({
    working_title: options.sources ? 'Reliable retrieval and context use' : 'Risk-aware RAG adaptation',
    brief: options.sources ? 'Compare source-tested retrieval and context-use capability needs.' : 'Find a bounded research need for RAG and fine-tuning decisions.',
  });
  const literatureId = options.missingLiterature ? 'missing_lit_001' : 'lit_001';
  if (!options.missingLiterature) {
    const mature = options.mature !== false;
    await ctx.literature.createLiterature(makeLiterature('lit_001', mature
      ? {}
      : {
          abstractText: null,
          keyContentDigest: null,
        }));
    if (mature && !options.sources) {
      await ctx.literature.upsertLiteratureSource({
        id: 'source_001',
        literatureId: 'lit_001',
        provider: 'manual',
        sourceItemId: 'manual-lit-001',
        sourceUrl: 'file://lit_001.pdf',
        rawPayload: {},
        fetchedAt: '2026-05-19T00:00:00.000Z',
      });
    }
    await ctx.literature.upsertPipelineState({
      id: 'pipeline_state_001',
      literatureId: 'lit_001',
      citationComplete: mature,
      abstractReady: mature,
      keyContentReady: mature,
      dedupStatus: mature ? 'unique' : 'duplicate',
      updatedAt: '2026-05-19T00:00:00.000Z',
    });
  }
  for (const [index, source] of (options.sources ?? []).entries()) {
    const id = `lit_00${index + 1}`;
    const record = makeLiterature(id, { title: source.title, abstractText: null, keyContentDigest: null });
    if (index > 0) await ctx.literature.createLiterature(record);
    else await ctx.literature.updateLiterature(record);
    await ctx.literature.upsertLiteratureSource({ id: `source_00${index + 1}`, literatureId: id, provider: 'arxiv',
      sourceItemId: source.url, sourceUrl: source.url, rawPayload: { source_hash: sha256Text(source.text) }, fetchedAt: '2026-09-10T00:00:00.000Z' });
    await ctx.literature.upsertPipelineState({ id: `pipeline_state_00${index + 1}`, literatureId: id,
      citationComplete: true, abstractReady: true, keyContentReady: true, dedupStatus: 'unique', updatedAt: '2026-09-10T00:00:00.000Z' });
  }
  await ctx.titleCards.updateEvidenceBasket(titleCard.title_card_id, {
    add_literature_ids: options.sources?.map((_, index) => `lit_00${index + 1}`) ?? [literatureId],
  });
  const topicSeed = await ctx.searchResources.createTopicSeedFromTitleCard({
    title_card_id: titleCard.title_card_id,
    intent_summary: options.sources ? 'Compare bounded retrieval and context-use capability needs in the supplied original studies.' : 'Seed v1a with a bounded RAG/fine-tuning research intent.',
    scope_notes: 'Use only the current title-card topic scope.',
    created_by: 'system',
    policy_version_id: 'v1',
  });
  return {
    ...ctx,
    titleCard,
    topicSeed,
    topicSeedRef: {
      ref_type: 'topic_seed',
      ref_id: topicSeed.topic_seed_id,
      version_id: topicSeed.seed_version,
      title_card_id: titleCard.title_card_id,
    } satisfies TopicSelectionFunctionalRef,
  };
}

function snapshotScenarioInput(
  input: {
    title_card_id: string;
    topic_seed_ref: TopicSelectionFunctionalRef;
  },
  overrides: Partial<TopicSelectionWorkflowHarnessSnapshotLiteratureResourcePoolInput> = {},
): TopicSelectionWorkflowHarnessSnapshotLiteratureResourcePoolInput {
  return {
    scenario_id: 'topic-selection.real-e2e.canary.v1',
    scenario_case_id: 'snapshot-literature-resource-pool',
    title_card_id: input.title_card_id,
    workflow_run_id: 'workflow_run_snapshot_001',
    node_attempt_id: 'node_attempt_snapshot_001',
    topic_seed_ref: input.topic_seed_ref,
    source_scope: 'title_card_evidence_basket',
    policy_version: 'v1',
    output_schema_version: 'v1',
    expectations: {
      status: 'succeeded',
    },
    ...overrides,
  };
}

async function seedSearchPlanRuntime(options: Parameters<typeof seedSnapshotRuntime>[0] = {}) {
  const ctx = await seedSnapshotRuntime({
    ...options,
  });
  const snapshotResult = await ctx.workflowHarness.runSnapshotLiteratureResourcePoolScenario(snapshotScenarioInput({
    title_card_id: ctx.titleCard.title_card_id,
    topic_seed_ref: ctx.topicSeedRef,
  }, {
    workflow_run_id: 'workflow_run_search_plan_snapshot',
    node_attempt_id: 'node_attempt_search_plan_snapshot',
  }));
  assert.equal(snapshotResult.node_result.status, 'succeeded');
  assert.ok(snapshotResult.node_result.literature_resource_pool_snapshot_ref);
  assert.ok(snapshotResult.node_result.snapshot_hash);
  return {
    ...ctx,
    literatureSnapshot: snapshotResult.node_result.literature_resource_pool_snapshot!,
    literatureSnapshotRef: snapshotResult.node_result.literature_resource_pool_snapshot_ref!,
    snapshotHash: snapshotResult.node_result.snapshot_hash!,
  };
}

function searchPlanBlueprint(input: {
  title_card_id: string;
  topic_seed_ref: TopicSelectionFunctionalRef;
  literature_resource_pool_snapshot_ref: TopicSelectionFunctionalRef;
  expected_snapshot_hash: string;
}, overrides: Partial<TopicSelectionSearchPlanBlueprint> = {}): TopicSelectionSearchPlanBlueprint {
  return {
    schema_version: 'TopicSelectionSearchPlanBlueprint@v1',
    blueprint_origin: 'workflow_scenario_fixture',
    blueprint_provenance_refs: [],
    title_card_ref: {
      ref_type: 'title_card',
      ref_id: input.title_card_id,
      title_card_id: input.title_card_id,
    },
    topic_seed_ref: input.topic_seed_ref,
    literature_resource_pool_snapshot_ref: input.literature_resource_pool_snapshot_ref,
    expected_snapshot_hash: input.expected_snapshot_hash,
    plan_version: 'v1',
    parent_search_plan_ref: null,
    recheck_request_ref: null,
    query_intents: [
      'risk-aware RAG fine-tuning evidence',
      'retrieval poisoning counter-evidence',
    ],
    coverage_intents: [
      {
        coverage_key: 'support-method',
        intent_type: 'support',
        query: 'risk-aware RAG fine-tuning evidence',
        rationale: 'Find method evidence supporting the scoped need.',
        required: true,
        priority: 1,
        expected_evidence_role: 'support',
        target_source_types: ['paper'],
        refs: [],
      },
      {
        coverage_key: 'challenge-risk',
        intent_type: 'challenge',
        query: 'retrieval poisoning counter-evidence',
        rationale: 'Find adversarial or poisoning evidence that can challenge the need.',
        required: true,
        priority: 2,
        expected_evidence_role: 'challenge',
        target_source_types: ['paper'],
        refs: [],
      },
    ],
    must_check_constraints: ['include challenge evidence before need generation'],
    exclusion_rules: ['exclude non-CS commentary'],
    coverage_strategy: { breadth: 'small', sequencing: ['support', 'challenge'] },
    role_coverage_expectation: { support: 1, challenge: 1 },
    method_family_targets: ['retrieval_augmented_generation', 'fine_tuning'],
    policy_version: 'v1',
    output_schema_version: 'v1',
    ...overrides,
  };
}

function searchPlanScenarioInput(
  blueprint: TopicSelectionSearchPlanBlueprint | null,
  overrides: Partial<TopicSelectionWorkflowHarnessCreateSearchPlanInput> = {},
): TopicSelectionWorkflowHarnessCreateSearchPlanInput {
  return {
    scenario_id: 'topic-selection.real-e2e.canary.v1',
    scenario_case_id: 'create-search-plan',
    title_card_id: blueprint?.title_card_ref.ref_id ?? 'title_card_001',
    workflow_run_id: 'workflow_run_search_plan_001',
    node_attempt_id: 'node_attempt_search_plan_001',
    blueprint,
    expectations: {
      status: 'succeeded',
      coverage_row_count: 2,
      plan_version: 'v1',
    },
    ...overrides,
  };
}

async function seedRecordSearchRunRuntime(options: Parameters<typeof seedSnapshotRuntime>[0] = {}) {
  const ctx = await seedSearchPlanRuntime({
    ...options,
  });
  const blueprint = searchPlanBlueprint({
    title_card_id: ctx.titleCard.title_card_id,
    topic_seed_ref: ctx.topicSeedRef,
    literature_resource_pool_snapshot_ref: ctx.literatureSnapshotRef,
    expected_snapshot_hash: ctx.snapshotHash,
  });
  if (options?.productCheckpoints) {
    blueprint.query_intents = ['Source-tested retrieval and context-use limitations', 'Known baselines and disconfirming findings'];
    blueprint.method_family_targets = ['information_retrieval', 'multi_document_question_answering'];
    blueprint.coverage_intents = (['support', 'baseline', 'challenge'] as const).map((role, index) => ({
      coverage_key: role, intent_type: role, query: `${role} evidence for source-tested retrieval and context-use capabilities`,
      rationale: `Inspect original ${role} findings before comparing research needs.`, required: true, priority: index + 1,
      expected_evidence_role: role, target_source_types: ['paper'], refs: [],
    }));
    blueprint.role_coverage_expectation = { support: 1, baseline: 1, challenge: 1 };
  }
  const searchPlanResult = await ctx.workflowHarness.runCreateSearchPlanScenario(searchPlanScenarioInput(blueprint, {
    title_card_id: ctx.titleCard.title_card_id,
    workflow_run_id: 'workflow_run_record_search_plan',
    node_attempt_id: 'node_attempt_record_search_plan',
    expectations: { status: 'succeeded', coverage_row_count: blueprint.coverage_intents.length, plan_version: 'v1' },
  }));
  assert.equal(searchPlanResult.node_result.status, 'succeeded');
  assert.ok(searchPlanResult.node_result.search_plan_ref);
  assert.ok(searchPlanResult.node_result.coverage_row_intent_refs[0]);
  return {
    ...ctx,
    searchPlan: searchPlanResult.node_result.search_plan!,
    searchPlanRef: searchPlanResult.node_result.search_plan_ref!,
    coverageRowIntentRefs: searchPlanResult.node_result.coverage_row_intent_refs,
  };
}

function searchRunBundle(input: {
  title_card_id: string;
  search_plan_ref: TopicSelectionFunctionalRef;
  literature_resource_pool_snapshot_ref: TopicSelectionFunctionalRef;
  expected_literature_snapshot_hash: string;
  coverage_row_intent_ref: TopicSelectionFunctionalRef;
  literature_ref: TopicSelectionFunctionalRef;
  source_ref: TopicSelectionFunctionalRef;
  locator_ref?: TopicSelectionFunctionalRef | null;
}, overrides: Partial<TopicSelectionSearchRunRecordBundle> = {}): TopicSelectionSearchRunRecordBundle {
  return {
    schema_version: TOPIC_SELECTION_SEARCH_RUN_RECORD_BUNDLE_SCHEMA_VERSION,
    title_card_ref: {
      ref_type: 'title_card',
      ref_id: input.title_card_id,
      title_card_id: input.title_card_id,
    },
    search_plan_ref: input.search_plan_ref,
    literature_resource_pool_snapshot_ref: input.literature_resource_pool_snapshot_ref,
    expected_literature_snapshot_hash: input.expected_literature_snapshot_hash,
    run_kind: 'planned_search',
    run_status: 'succeeded',
    query_provenance: [{
      query: 'risk-aware RAG fine-tuning evidence',
      coverage_key: 'support-method',
      source: 'workflow_scenario_fixture',
    }],
    result_accounting: {
      total_result_count: 1,
      unique_literature_count: 1,
      duplicate_result_count: 0,
      failed_source_count: 0,
      skipped_source_count: 0,
    },
    source_health_summary: {
      source_count: 1,
      failed_source_count: 0,
      warning_codes: [],
    },
    dedup_summary: {
      duplicate_groups: 0,
    },
    evidence_map_input_refs: [
      input.literature_ref,
      input.source_ref,
      ...(input.locator_ref ? [input.locator_ref] : []),
    ],
    coverage_observations: [{
      coverage_row_intent_ref: input.coverage_row_intent_ref,
      status: 'succeeded',
      result_count: 1,
      source_count: 1,
      missing_reason_codes: [],
      notes: 'Fixture search run found one relevant paper.',
    }],
    evidence_bindings: [{
      coverage_row_intent_ref: input.coverage_row_intent_ref,
      literature_ref: input.literature_ref,
      source_refs: [input.source_ref],
      binding_kind: 'retrieval_hit',
      result_rank: 1,
    }],
    coverage_assessments: [{
      coverage_row_intent_ref: input.coverage_row_intent_ref,
      verdict: 'satisfied',
      issue_codes: [],
      confidence: 0.9,
      assessed_by: 'system',
    }],
    coverage_risk_acceptances: [],
    raw_log_artifact_ref: {
      ref_type: 'artifact_ref',
      ref_id: 'raw_search_log_fixture_001',
      title_card_id: input.title_card_id,
    },
    raw_log_artifact_payload: {
      provider: 'fixture-search',
      result_ids: [input.literature_ref.ref_id],
    },
    policy_version: 'v1',
    output_schema_version: 'v1',
    ...overrides,
  };
}

async function seedBuildEvidenceMapRuntime() {
  const ctx = await seedRecordSearchRunRuntime();
  const bundle = searchRunBundle({
    title_card_id: ctx.titleCard.title_card_id,
    search_plan_ref: ctx.searchPlanRef,
    literature_resource_pool_snapshot_ref: ctx.literatureSnapshotRef,
    expected_literature_snapshot_hash: ctx.snapshotHash,
    coverage_row_intent_ref: ctx.coverageRowIntentRefs[0]!,
    literature_ref: ctx.literatureSnapshot.literature_refs[0]!,
    source_ref: ctx.literatureSnapshot.content_source_refs[0]!,
    locator_ref: {
      ref_type: 'literature_abstract',
      ref_id: `${ctx.literatureSnapshot.literature_refs[0]!.ref_id}_abstract`,
      title_card_id: ctx.titleCard.title_card_id,
    },
  });
  const searchRunResult = await ctx.workflowHarness.runRecordSearchRunScenario({
    scenario_id: 'topic-selection.real-e2e.canary.v1',
    scenario_case_id: 'record-search-run-for-evidence-map',
    title_card_id: ctx.titleCard.title_card_id,
    workflow_run_id: 'workflow_run_build_evidence_map_search_run',
    node_attempt_id: 'node_attempt_build_evidence_map_search_run',
    bundle,
    expectations: {
      status: 'succeeded',
      consumable_for_evidence_map: true,
      downstream_handoff_present: true,
    },
  });
  assert.equal(searchRunResult.node_result.status, 'succeeded');
  assert.ok(searchRunResult.node_result.downstream_handoff);
  return {
    ...ctx,
    searchRunHandoff: searchRunResult.node_result.downstream_handoff,
  };
}

function evidenceMapExtractionDraft(input: {
  title_card_id: string;
  handoff: TopicSelectionSearchRunHandoff;
  literature_ref: TopicSelectionFunctionalRef;
  source_ref: TopicSelectionFunctionalRef;
  coverage_row_intent_ref: TopicSelectionFunctionalRef;
  input_refs_hash: string;
}, overrides: Partial<TopicSelectionEvidenceMapExtractionDraft> = {}): TopicSelectionEvidenceMapExtractionDraft {
  return {
    schema_version: TOPIC_SELECTION_EVIDENCE_MAP_EXTRACTION_DRAFT_SCHEMA_VERSION,
    title_card_ref: {
      ref_type: 'title_card',
      ref_id: input.title_card_id,
      title_card_id: input.title_card_id,
    },
    search_run_ref: input.handoff.search_run_ref,
    search_plan_ref: input.handoff.search_plan_ref,
    literature_resource_pool_snapshot_ref: input.handoff.literature_resource_pool_snapshot_ref,
    literature_snapshot_hash: input.handoff.literature_snapshot_hash,
    producer_kind: 'fixture',
    profile_id: TOPIC_SELECTION_EVIDENCE_MAP_EXTRACTION_SINGLE_AGENT_PROFILE_ID,
    input_refs_hash: input.input_refs_hash,
    draft_units: [{
      client_unit_key: 'unit_support_001',
      coverage_row_intent_ref: input.coverage_row_intent_ref,
      evidence_role: 'support',
      literature_ref: input.literature_ref,
      source_refs: [input.source_ref],
      locator: {
        locator_type: 'abstract',
        locator_ref: {
          ref_type: 'literature_abstract',
          ref_id: `${input.literature_ref.ref_id}_abstract`,
          title_card_id: input.title_card_id,
        },
        literature_ref: input.literature_ref,
        source_ref: input.source_ref,
      },
      source_statement: 'The paper reports a source-grounded RAG fine-tuning evaluation workflow.',
      source_attribution_kind: 'source_claim',
      normalized_statement: null,
      interpretation_payload: { role_hint: 'support' },
      confidence: 0.84,
      issue_codes: [],
    }],
    draft_links: [],
    draft_clusters: [],
    draft_patterns: [],
    draft_conflicts: [],
    warning_codes: [],
    policy_version: 'v1',
    output_schema_version: 'v1',
    ...overrides,
  };
}

function buildEvidenceMapScenarioInput(
  input: {
    title_card_id: string;
    handoff: TopicSelectionSearchRunHandoff;
    draft: TopicSelectionEvidenceMapExtractionDraft;
  },
  overrides: Partial<TopicSelectionWorkflowHarnessBuildEvidenceMapInput> = {},
): TopicSelectionWorkflowHarnessBuildEvidenceMapInput {
  return {
    scenario_id: 'topic-selection.real-e2e.canary.v1',
    scenario_case_id: 'build-evidence-map',
    title_card_id: input.title_card_id,
    workflow_run_id: 'workflow_run_build_evidence_map_001',
    node_attempt_id: 'node_attempt_build_evidence_map_001',
    search_run_handoff: input.handoff,
    extraction_draft: input.draft,
    execution_mode: 'none',
    profile_id: TOPIC_SELECTION_EVIDENCE_MAP_EXTRACTION_SINGLE_AGENT_PROFILE_ID,
    policy_version: 'v1',
    output_schema_version: 'v1',
    expectations: {
      status: 'succeeded',
      materialization_status: 'ready_with_warning',
      evidence_unit_count: 1,
      downstream_handoff_present: true,
      warning_codes: ['ABSTRACT_ONLY_SUPPORT'],
    },
    ...overrides,
  };
}

function validationManualLocator(input: {
  title_card_id: string;
  literature_ref: TopicSelectionFunctionalRef;
  source_ref: TopicSelectionFunctionalRef;
  manual_ref: TopicSelectionFunctionalRef;
  manual_label: string;
}): TopicSelectionEvidenceSourceLocator {
  return {
    locator_type: 'manual',
    locator_ref: input.manual_ref,
    literature_ref: input.literature_ref,
    source_ref: input.source_ref,
    content_ref: null,
    document_ref: null,
    section_ref: null,
    paragraph_ref: null,
    anchor_ref: null,
    manual_label: input.manual_label,
  };
}

async function seedNeedValidationSearchRuntime(options: {
  productCheckpoints?: boolean;
  sources?: OriginalSourceFixture[];
  originalFulltext?: string;
  candidateNeed?: string;
  unmetNeed?: string;
  mechanismSummary?: string;
  scopeNotes?: string;
  includeContext?: boolean;
  includeChallenge?: boolean;
  gapCodes?: string[];
  compressionRuntime?: TopicSelectionCompressionRuntimeService;
} = {}) {
  const ctx = await seedRecordSearchRunRuntime({
    ...options,
  });
  const titleCardId = ctx.titleCard.title_card_id;
  const literatureRef = ctx.literatureSnapshot.literature_refs[0]!;
  const sourceRef = ctx.literatureSnapshot.content_source_refs[0]!;
  const manualLocatorRef = options.originalFulltext || options.sources?.length
    ? refForTitleCard('fulltext_paragraph', 'paragraph_001', titleCardId)
    : refForTitleCard('manual_locator', 'manual_validate_need_001', titleCardId);
  const paragraphRefs: TopicSelectionFunctionalRef[] = [];
  const originalSources: Pick<OriginalSourceFixture, 'text' | 'paragraphs'>[] = options.sources ?? (options.originalFulltext ? [{ text: options.originalFulltext }] : []);
  for (const [index, source] of originalSources.entries()) {
    const text = source.text;
    const suffix = `00${index + 1}`;
    const dates = { createdAt: '2026-05-19T00:00:00.000Z', updatedAt: '2026-05-19T00:00:00.000Z' };
    await ctx.literature.upsertFulltextExtractionBundle({
      document: { id: `document_${suffix}`, literatureId: `lit_${suffix}`, sourceAssetId: `asset_${suffix}`, normalizedText: text,
        normalizedTextPath: null, normalizedTextChecksum: sha256Text(text), parserName: 'controlled-test', parserVersion: 'v1',
        parserArtifactPath: null, parserArtifactMimeType: null, status: 'READY', diagnostics: [], ...dates },
      sections: [{ id: `section_${suffix}`, documentId: `document_${suffix}`, sectionId: `section_${suffix}`, title: 'Results', level: 1,
        orderIndex: 1, startOffset: 0, endOffset: text.length, pageStart: 1, pageEnd: 1, checksum: sha256Text(text), ...dates }],
      paragraphs: (source.paragraphs ?? [text]).map((paragraph, paragraphIndex) => {
        const start = text.indexOf(paragraph);
        assert.ok(paragraph.trim() && start >= 0, 'Every selected paragraph must be an exact original-source substring.');
        const id = `paragraph_${suffix}${paragraphIndex ? `_${paragraphIndex + 1}` : ''}`;
        paragraphRefs.push(refForTitleCard('fulltext_paragraph', id, titleCardId));
        return { id, documentId: `document_${suffix}`, paragraphId: id, sectionId: `section_${suffix}`,
          orderIndex: paragraphIndex + 1, text: paragraph, startOffset: start, endOffset: start + paragraph.length,
          pageNumber: 1, checksum: sha256Text(paragraph), confidence: 1, ...dates };
      }),
      anchors: [],
    });
  }
  const bundle = searchRunBundle({
    title_card_id: titleCardId,
    search_plan_ref: ctx.searchPlanRef,
    literature_resource_pool_snapshot_ref: ctx.literatureSnapshotRef,
    expected_literature_snapshot_hash: ctx.snapshotHash,
    coverage_row_intent_ref: ctx.coverageRowIntentRefs[0]!,
    literature_ref: literatureRef,
    source_ref: sourceRef,
    locator_ref: manualLocatorRef,
  });
  if (options.sources?.length) {
    const bindings = ctx.coverageRowIntentRefs.flatMap(row => ctx.literatureSnapshot.literature_refs.map((literature, index) => ({
      coverage_row_intent_ref: row, literature_ref: literature, source_refs: [ctx.literatureSnapshot.content_source_refs[index]!],
      binding_kind: 'retrieval_hit' as const, result_rank: index + 1,
    })));
    bundle.evidence_map_input_refs = [...ctx.literatureSnapshot.literature_refs, ...ctx.literatureSnapshot.content_source_refs,
      ...paragraphRefs];
    bundle.evidence_bindings = bindings;
    bundle.coverage_observations = ctx.coverageRowIntentRefs.map(row => ({ coverage_row_intent_ref: row, status: 'succeeded',
      result_count: options.sources!.length, source_count: options.sources!.length, missing_reason_codes: [], notes: 'Controlled retrieval of pinned original sections.' }));
    bundle.coverage_assessments = ctx.coverageRowIntentRefs.map(row => ({ coverage_row_intent_ref: row, verdict: 'satisfied',
      issue_codes: [], confidence: 0.9, assessed_by: 'system' }));
    bundle.result_accounting = { ...bundle.result_accounting, total_result_count: options.sources.length, unique_literature_count: options.sources.length };
    bundle.source_health_summary = { ...bundle.source_health_summary, source_count: options.sources.length };
    bundle.query_provenance = ctx.searchPlan.query_intents.map(query => ({ query, source: 'controlled-source-fixture' }));
  }
  const searchRunResult = await ctx.workflowHarness.runRecordSearchRunScenario({
    scenario_id: 'topic-selection.real-e2e.canary.v1',
    scenario_case_id: 'record-search-run-for-validate-need',
    title_card_id: titleCardId,
    workflow_run_id: 'workflow_run_validate_need_search_run',
    node_attempt_id: 'node_attempt_validate_need_search_run',
    bundle,
    expectations: {
      status: 'succeeded',
      consumable_for_evidence_map: true,
      downstream_handoff_present: true,
    },
  });
  assert.equal(searchRunResult.node_result.status, 'succeeded', JSON.stringify(searchRunResult.node_result));
  assertScenarioPassed(searchRunResult);
  assert.ok(searchRunResult.node_result.search_run_ref);
  return { ...ctx, searchRunResult, literatureRef, sourceRef, manualLocatorRef };
}

async function createControlledNeedEvidenceMap(
  ctx: Awaited<ReturnType<typeof seedNeedValidationSearchRuntime>>,
  options: Parameters<typeof seedNeedValidationSearchRuntime>[0] = {},
) {
  const { literatureRef, sourceRef, manualLocatorRef, searchRunResult } = ctx;
  assert.ok(searchRunResult.node_result.search_run_ref);
  const titleCardId = ctx.titleCard.title_card_id;
  const supportLocator = validationManualLocator({
    title_card_id: titleCardId,
    literature_ref: literatureRef,
    source_ref: sourceRef,
    manual_ref: manualLocatorRef,
    manual_label: 'manual support provenance for validation fixture',
  });
  const evidenceUnits: TopicSelectionEvidenceMapEvidenceUnitInput[] = [
    {
      client_unit_key: 'support_ready',
      coverage_row_intent_id: ctx.coverageRowIntentRefs[0]?.ref_id,
      evidence_role: 'support' as const,
      literature_ref: literatureRef,
      source_refs: [sourceRef],
      locator: supportLocator,
      source_statement: 'The paper reports a traceable evidence workflow gap for risk-aware RAG adaptation.',
      normalized_statement: 'Risk-aware RAG adaptation lacks traceable validation workflows.',
    },
    {
      client_unit_key: 'baseline_ready',
      coverage_row_intent_id: null,
      evidence_role: 'baseline' as const,
      literature_ref: literatureRef,
      source_refs: [sourceRef],
      locator: validationManualLocator({
        title_card_id: titleCardId,
        literature_ref: literatureRef,
        source_ref: sourceRef,
        manual_ref: refForTitleCard('manual_locator', 'manual_validate_need_baseline_001', titleCardId),
        manual_label: 'manual direct-neighbor baseline provenance for validation fixture',
      }),
      source_statement: 'The closest workflow baseline exposes the same topic-selection validation boundary.',
      normalized_statement: 'The direct-neighbor baseline lacks checkpoint-governed validation lineage.',
    },
  ];
  if (options.includeContext !== false) {
    evidenceUnits.push({
      client_unit_key: 'context_ready',
      coverage_row_intent_id: null,
      evidence_role: 'context' as const,
      literature_ref: literatureRef,
      source_refs: [sourceRef],
      locator: validationManualLocator({
        title_card_id: titleCardId,
        literature_ref: literatureRef,
        source_ref: sourceRef,
        manual_ref: manualLocatorRef,
        manual_label: 'manual context provenance for validation fixture',
      }),
      source_statement: 'The workflow setting is local-first paper engineering with reviewer-facing evidence.',
      normalized_statement: 'The candidate is scoped to local-first reviewer-facing evidence workflows.',
    });
  }
  if (options.includeChallenge !== false) {
    evidenceUnits.push({
      client_unit_key: 'challenge_ready',
      coverage_row_intent_id: null,
      evidence_role: 'challenge' as const,
      literature_ref: literatureRef,
      source_refs: [sourceRef],
      locator: validationManualLocator({
        title_card_id: titleCardId,
        literature_ref: literatureRef,
        source_ref: sourceRef,
        manual_ref: manualLocatorRef,
        manual_label: 'manual challenge provenance for validation fixture',
      }),
      source_statement: 'The same evidence notes that retrieval conflicts and source verification risks remain unresolved.',
      normalized_statement: 'Retrieval conflict and source verification risks must be carried forward.',
    });
  }
  if (options.originalFulltext) {
    for (const unit of evidenceUnits) {
      unit.source_statement = options.originalFulltext;
      unit.normalized_statement = options.originalFulltext;
      unit.locator = { locator_type: 'paragraph', literature_ref: literatureRef, source_ref: sourceRef,
        document_ref: refForTitleCard('fulltext_document', 'document_001', titleCardId),
        locator_ref: refForTitleCard('fulltext_paragraph', 'paragraph_001', titleCardId),
        paragraph_ref: refForTitleCard('fulltext_paragraph', 'paragraph_001', titleCardId) };
    }
  }
  const evidenceMapRecords = await ctx.evidenceMaps.createEvidenceMapFromSearchRun({
    title_card_id: titleCardId,
    search_run_id: searchRunResult.node_result.search_run_ref.ref_id,
    evidence_units: evidenceUnits,
    conflict_sets: options.includeChallenge === true
      ? [{
          conflict_type: 'claim_conflict',
          severity: 'moderate',
          support_unit_keys: ['support_ready'],
          challenge_unit_keys: ['challenge_ready'],
          issue_codes: ['RESIDUAL_RISK_PRESENT'],
        }]
      : [],
    created_by: 'system',
  });
  return { evidenceMap: evidenceMapRecords.evidence_map, evidenceUnits: evidenceMapRecords.evidence_units };
}

async function seedNeedValidationEvidenceRuntime(options: Parameters<typeof seedNeedValidationSearchRuntime>[0] = {}) {
  const ctx = await seedNeedValidationSearchRuntime(options);
  return { ...ctx, ...await createControlledNeedEvidenceMap(ctx, options) };
}

async function seedValidateNeedAdjudicationRuntime(options: Parameters<typeof seedNeedValidationEvidenceRuntime>[0] = {}) {
  const ctx = await seedNeedValidationEvidenceRuntime(options);
  const titleCardId = ctx.titleCard.title_card_id;
  const candidate = await ctx.needService.createNeedCandidateFromEvidenceMap({
    title_card_id: titleCardId,
    evidence_map_id: ctx.evidenceMap.evidence_map_id,
    candidate_need: options.candidateNeed ?? 'Need traceable validation before promoting RAG adaptation topics.',
    unmet_need_statement: options.unmetNeed ?? 'Existing workflows do not preserve enough evidence lineage before topic promotion.',
    mechanism_type: 'workflow_gap',
    mechanism_summary: options.mechanismSummary ?? 'Validation lineage can be lost before v1b handoff.',
    scope_notes: options.scopeNotes ?? 'Topic-selection v1a validation only.',
    prior_art_status: 'no_strong_solution_found',
    gap_codes: options.gapCodes ?? [],
    created_by: 'system',
  });
  const readiness = await ctx.needService.assessCandidateReadiness({
    need_candidate_id: candidate.need_candidate_id,
    assessed_by: 'system',
  });
  const supportPacket = readiness.recommendation === 'ready_for_validation'
    ? await ctx.needService.createValidationDecisionSupportPacket({
        need_candidate_id: candidate.need_candidate_id,
        readiness_assessment_id: readiness.readiness_assessment_id,
        created_by: 'system',
      })
    : null;
  return {
    ...ctx,
    candidate,
    readiness,
    supportPacket,
  };
}

type ValidateNeedAdjudicationSeed = Awaited<ReturnType<typeof seedValidateNeedAdjudicationRuntime>>;

function needAdjudicationRecommendationPacket(
  ctx: ValidateNeedAdjudicationSeed,
  input: {
    workflow_run_id?: string;
    node_attempt_id?: string;
    final_decision?: TopicSelectionNeedAdjudicationDecision;
  } = {},
  overrides: Partial<TopicSelectionNeedAdjudicationRecommendationPacket> = {},
): TopicSelectionNeedAdjudicationRecommendationPacket {
  assert.ok(ctx.supportPacket);
  const workflowRunId = input.workflow_run_id ?? 'workflow_run_validate_need_001';
  const nodeAttemptId = input.node_attempt_id ?? 'node_attempt_validate_need_001';
  const finalDecision = input.final_decision ?? 'validate';
  const titleCardId = ctx.titleCard.title_card_id;
  return {
    schema_version: TOPIC_SELECTION_NEED_ADJUDICATION_RECOMMENDATION_PACKET_SCHEMA_VERSION,
    workflow_run_id: workflowRunId,
    node_attempt_id: nodeAttemptId,
    recommendation_packet_id: `${nodeAttemptId}_recommendation`,
    need_candidate_ref: refForTitleCard('need_candidate', ctx.candidate.need_candidate_id, titleCardId, ctx.candidate.candidate_version),
    validation_support_packet_ref: refForTitleCard(
      'validation_decision_support_packet',
      ctx.supportPacket.validation_support_packet_id,
      titleCardId,
    ),
    readiness_assessment_ref: refForTitleCard('need_candidate_readiness', ctx.readiness.readiness_assessment_id, titleCardId),
    execution_mode: 'mocked_llm',
    profile_id: TOPIC_SELECTION_NEED_ADJUDICATION_SINGLE_AGENT_PROFILE_ID,
    final_decision: finalDecision,
    rationale: 'The support packet is sufficient for the requested adjudication route.',
    required_actions: finalDecision === 'return_to_candidate'
      ? ['revise candidate scope before another validation attempt']
      : ['route result according to deterministic node policy'],
    gap_codes: [],
    accepted_risk_refs: [],
    residual_risk_refs: ctx.supportPacket.residual_risk_refs,
    rejected_reason: finalDecision === 'reject' ? 'insufficient_evidence' : null,
    merge_target_need_candidate_ref: null,
    searchplan_recheck_reason: finalDecision === 'request_searchplan_recheck'
      ? 'Counter-evidence coverage should be refreshed before validation.'
      : null,
    searchplan_recheck_gap_codes: finalDecision === 'request_searchplan_recheck'
      ? ['COUNTER_EVIDENCE_COVERAGE_GAP']
      : [],
    source_refs: [
      refForTitleCard('need_candidate', ctx.candidate.need_candidate_id, titleCardId, ctx.candidate.candidate_version),
      refForTitleCard('need_candidate_readiness', ctx.readiness.readiness_assessment_id, titleCardId),
      refForTitleCard('validation_decision_support_packet', ctx.supportPacket.validation_support_packet_id, titleCardId),
    ],
    recommendation_payload: { confidence: 0.82 },
    policy_version: 'v1',
    output_schema_version: 'v1',
    ...overrides,
  };
}

function validateNeedAdjudicationScenarioInput(
  ctx: ValidateNeedAdjudicationSeed,
  packet: TopicSelectionNeedAdjudicationRecommendationPacket | null,
  overrides: Partial<TopicSelectionWorkflowHarnessValidateNeedAdjudicationInput> = {},
): TopicSelectionWorkflowHarnessValidateNeedAdjudicationInput {
  const titleCardId = ctx.titleCard.title_card_id;
  return {
    scenario_id: 'topic-selection.real-e2e.canary.v1',
    scenario_case_id: 'validate-need-adjudication',
    title_card_id: titleCardId,
    workflow_run_id: packet?.workflow_run_id ?? 'workflow_run_validate_need_001',
    node_attempt_id: packet?.node_attempt_id ?? 'node_attempt_validate_need_001',
    need_candidate_ref: refForTitleCard('need_candidate', ctx.candidate.need_candidate_id, titleCardId, ctx.candidate.candidate_version),
    evidence_map_ref: ctx.candidate.evidence_map_ref,
    search_run_ref: ctx.candidate.search_run_ref,
    search_plan_ref: ctx.candidate.search_plan_ref,
    literature_snapshot_ref: ctx.candidate.literature_snapshot_ref,
    readiness_assessment_ref: ctx.readiness
      ? refForTitleCard('need_candidate_readiness', ctx.readiness.readiness_assessment_id, titleCardId)
      : null,
    validation_support_packet_ref: ctx.supportPacket
      ? refForTitleCard('validation_decision_support_packet', ctx.supportPacket.validation_support_packet_id, titleCardId)
      : null,
    readiness_packet_mode: 'consume_explicit_ref',
    support_packet_mode: ctx.supportPacket ? 'consume_explicit_ref' : 'create_fresh',
    execution_mode: 'mocked_llm',
    run_mode: 'acceptance',
    profile_id: TOPIC_SELECTION_NEED_ADJUDICATION_SINGLE_AGENT_PROFILE_ID,
    mocked_output: packet
      ? {
          fixture_id: `${packet.recommendation_packet_id}_fixture`,
          output: packet,
        }
      : null,
    policy_version: 'v1',
    output_schema_version: 'v1',
    expectations: {
      status: packet ? 'ready' : 'blocked',
      route_outcome: packet ? 'advance_to_human_confirmation' : 'blocked',
      final_decision: packet?.final_decision ?? null,
      adjudication_created: Boolean(packet),
    },
    ...overrides,
  };
}

function humanConfirmationInput(ctx: ValidateNeedAdjudicationSeed, overrides: Partial<HumanConfirmationInput> = {}): HumanConfirmationInput {
  assert.ok(ctx.supportPacket);
  const residualRiskRefs = ctx.supportPacket.residual_risk_refs;
  return {
    schema_version: TOPIC_SELECTION_HUMAN_CONFIRMATION_INPUT_SCHEMA_VERSION,
    actor_mode: 'human',
    accountable_human_ref: { actor_type: 'human', actor_id: 'reviewer_1' },
    rationale: 'I reviewed the support packet, required checks, residual risks, and validate adjudication.',
    accepted_risk_refs: residualRiskRefs,
    required_check_results: ctx.supportPacket.required_human_checks.map((checkId) => ({
      check_id: checkId,
      result: 'accepted',
    })),
    delegated_executor: null,
    ...overrides,
  };
}

async function runValidateNeedForHumanConfirm(ctx: ValidateNeedAdjudicationSeed) {
  const packet = needAdjudicationRecommendationPacket(ctx, {
    workflow_run_id: 'workflow_run_human_confirm_prereq',
    node_attempt_id: 'node_attempt_human_confirm_prereq',
  });
  const result = await ctx.workflowHarness.runValidateNeedAdjudicationScenario(
    validateNeedAdjudicationScenarioInput(ctx, packet),
  );
  assertScenarioPassed(result);
  assert.ok(result.node_result.adjudication_result_ref);
  assert.ok(result.node_result.reserved_validated_need_ref);
  return result;
}

function humanConfirmNeedScenarioInput(
  ctx: ValidateNeedAdjudicationSeed,
  validateResult: Awaited<ReturnType<typeof runValidateNeedForHumanConfirm>>,
  overrides: Partial<TopicSelectionWorkflowHarnessHumanConfirmNeedInput> = {},
): TopicSelectionWorkflowHarnessHumanConfirmNeedInput {
  assert.ok(ctx.supportPacket);
  return {
    scenario_id: 'topic-selection.real-e2e.canary.v1',
    scenario_case_id: 'human-confirm-need',
    title_card_id: ctx.titleCard.title_card_id,
    workflow_run_id: 'workflow_run_human_confirm_need_001',
    node_attempt_id: 'node_attempt_human_confirm_need_001',
    adjudication_result_ref: validateResult.node_result.adjudication_result_ref!,
    need_candidate_ref: refForTitleCard('need_candidate', ctx.candidate.need_candidate_id, ctx.titleCard.title_card_id, ctx.candidate.candidate_version),
    validation_support_packet_ref: refForTitleCard(
      'validation_decision_support_packet',
      ctx.supportPacket.validation_support_packet_id,
      ctx.titleCard.title_card_id,
    ),
    reserved_validated_need_ref: validateResult.node_result.reserved_validated_need_ref!,
    confirmation_input: humanConfirmationInput(ctx),
    execution_mode: 'deterministic_parser',
    policy_version: 'v1',
    output_schema_version: 'v1',
    expectations: {
      status: 'ready',
      route_outcome: 'advance_to_publish_v1b_input_bundle',
      validated_need_created: true,
      v1b_bundle_created: false,
    },
    ...overrides,
  };
}

function humanConfirmationSemanticReviewOutput(
  ctx: ValidateNeedAdjudicationSeed,
  input: TopicSelectionWorkflowHarnessHumanConfirmNeedInput,
  overrides: Partial<HumanConfirmationSemanticReview> = {},
): HumanConfirmationSemanticReview {
  return {
    schema_version: TOPIC_SELECTION_HUMAN_CONFIRMATION_SEMANTIC_REVIEW_SCHEMA_VERSION,
    workflow_run_id: input.workflow_run_id,
    node_attempt_id: input.node_attempt_id,
    review_id: `${input.node_attempt_id}_semantic_review`,
    context_packet_ref: refForTitleCard('artifact_ref', 'semantic_context_fixture_001', ctx.titleCard.title_card_id),
    execution_mode: input.execution_mode ?? 'codex_assisted',
    profile_id: input.profile_id ?? TOPIC_SELECTION_CONFIRMATION_SEMANTIC_REVIEW_SINGLE_AGENT_PROFILE_ID,
    status: 'pass',
    alignment_codes: ['validate_alignment_clear'],
    risk_coverage: 'complete',
    required_check_coverage: 'complete',
    scope_violations: [],
    rationale_summary: input.confirmation_input.rationale,
    provenance_ref: refForTitleCard('artifact_ref', 'semantic_review_fixture_001', ctx.titleCard.title_card_id),
    warning_codes: [],
    blocker_codes: [],
    review_reason_codes: [],
    policy_version: input.policy_version,
    output_schema_version: input.output_schema_version,
    ...overrides,
  };
}

function scenarioInput(
  overrides: Partial<TopicSelectionWorkflowHarnessGenerateNeedCandidateInput> = {},
): TopicSelectionWorkflowHarnessGenerateNeedCandidateInput {
  return {
    scenario_id: 'topic-selection.debate.v1a-need-discovery.v1',
    scenario_case_id: 'mocked-finalize-persist',
    workspace_id: 'workspace_001',
    title_card_id: 'title_card_001',
    workflow_run_id: 'workflow_run_001',
    input_snapshot_id: 'input_snapshot_001',
    node_attempt_id: 'node_attempt_001',
    topic_scope_ref: ref('topic_scope', 'topic_scope_001'),
    evidence_map_ref: ref('evidence_map', 'evidence_map_001'),
    evidence_strength_ref: ref('evidence_strength_assessment', 'strength_001'),
    resource_sample_set_ref: ref('resource_sample_set', 'sample_set_001'),
    candidate_pool_projection_ref: null,
    search_snapshot_refs: [ref('search_run', 'search_run_001')],
    resource_snapshot_refs: [ref('literature_snapshot', 'literature_snapshot_001')],
    policy_version: 'v1',
    output_schema_version: 'v1',
    profile_id: TOPIC_SELECTION_GENERATE_NEED_CANDIDATE_SINGLE_AGENT_PROFILE_ID,
    execution_mode: 'mocked_llm',
    run_mode: 'acceptance',
    exploration_payload: explorationPayload(),
    arbiter_payload: arbiterPayload(),
    mocked_output: {
      fixture_id: 'fixture_generate_need_candidate_happy_path',
      output: rankedBatch(),
    },
    persist_admitted_candidates: true,
    persistence_context: {
      search_run_ref: ref('search_run', 'search_run_001'),
      search_plan_ref: ref('search_plan', 'search_plan_001'),
      literature_snapshot_ref: ref('literature_snapshot', 'literature_snapshot_001'),
    },
    expectations: {
      status: 'succeeded',
      routing_decision: 'finalize_with_admitted_batch',
      admitted_draft_count: 1,
      persisted_candidate_count: 1,
      persistence: 'required',
    },
    ...overrides,
  };
}

test('checkpoint-bound source extraction enforces evidence review without a candidate-count gate', async t => {
  const sources = [{ title: 'Controlled QA study', url: 'https://example.test/qa', text: 'Middle-position answers fail. The baseline uses edge positions. The finding is limited to tested models.' },
    { title: 'Controlled retrieval study', url: 'https://example.test/retrieval', text: 'Cross-domain retrieval degrades. A separate source paragraph.', paragraphs: ['Cross-domain retrieval degrades.', 'A separate source paragraph.'] }];
  const ctx = await seedNeedValidationSearchRuntime({ sources, productCheckpoints: true });
  const title = ctx.titleCard.title_card_id;
  const handoff = ctx.searchRunResult.node_result.downstream_handoff!;
  assert.equal(handoff.evidence_map_input_refs.filter(ref => ref.ref_type === 'fulltext_paragraph').length, 3);
  const home = await fs.mkdtemp(join(tmpdir(), 'checkpoint-cli-'));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  const draft = evidenceMapExtractionDraft({ title_card_id: title, handoff, literature_ref: ctx.literatureRef,
    source_ref: ctx.sourceRef, coverage_row_intent_ref: ctx.coverageRowIntentRefs[0]!,
    input_refs_hash: ctx.evidenceMapMaterializer.inputRefsHashForSearchRunHandoff(handoff) }, { producer_kind: 'codex_cli' });
  draft.draft_units = (['support', 'baseline', 'challenge'] as const).map((role, index) => ({ ...draft.draft_units[0]!,
    client_unit_key: role, evidence_role: role, coverage_row_intent_ref: ctx.coverageRowIntentRefs[index]!,
    locator: { locator_type: 'paragraph', locator_ref: ctx.manualLocatorRef, paragraph_ref: ctx.manualLocatorRef,
      literature_ref: ctx.literatureRef, source_ref: ctx.sourceRef }, source_statement: sources[0]!.text.split('. ')[index]!.replace(/\.$/, '') + '.',
  }));
  const alternativeRef = ctx.literatureSnapshot.literature_refs[1]!;
  const alternativeSourceRef = ctx.literatureSnapshot.content_source_refs[1]!;
  const alternativeParagraphRef = refForTitleCard('fulltext_paragraph', 'paragraph_002', title);
  draft.draft_units.push({ ...draft.draft_units[0]!, client_unit_key: 'retrieval_support', literature_ref: alternativeRef,
    source_refs: [alternativeSourceRef], source_statement: sources[1]!.paragraphs![0]!,
    locator: { locator_type: 'paragraph', locator_ref: alternativeParagraphRef, paragraph_ref: alternativeParagraphRef,
      literature_ref: alternativeRef, source_ref: alternativeSourceRef } });
  draft.draft_links = [{ source_unit_key: 'support', target_unit_key: 'challenge', link_type: 'refines', rationale: 'The limitation bounds the reported position failure.' }];
  let calls = 0;
  const runner = fakeCodexCliRunner({ codex_home: home, model: 'gpt-6-astra', reasoning_effort: 'high' }, async () => {
    calls++;
    return JSON.stringify(draft);
  });
  t.after(() => runner.shutdown());
  const profiles = new TopicSelectionModelProfileRegistryService();
  const extracted = await ctx.buildCliHarness(runner, profiles).runBuildEvidenceMapScenario({ scenario_id: 'topic-selection.real-e2e.canary.v1',
    title_card_id: title, workflow_run_id: 'checkpoint-extraction', node_attempt_id: 'checkpoint-extraction', search_run_handoff: handoff,
    execution_mode: 'codex_cli', run_mode: 'product', policy_version: 'v1', output_schema_version: 'v1' });
  assert.equal(extracted.node_result.status, 'succeeded', JSON.stringify(extracted.node_result));
  assert.equal(calls, 1);
  const mapRef = extracted.node_result.evidence_map_ref!;
  await ctx.evidenceMaps.assessEvidenceStrength({ evidence_map_id: mapRef.ref_id, target_ref: mapRef, purpose: 'need_validation',
    role_bundle: { support_unit_ids: extracted.node_result.evidence_map_records!.evidence_units.filter(unit => unit.evidence_role === 'support').map(unit => unit.evidence_unit_id) }, assessment_workflow_version: 'v1', policy_version_id: 'v1' });
  const bundle = await ctx.evidenceMaps.getNeedValidationEvidenceBundle(mapRef.ref_id);
  const compiler = new TopicSelectionV1aCodexContextService({ literature: ctx.literature, searchResources: ctx.searchResources,
    evidenceMaps: ctx.evidenceMaps, researchEvidence: new TopicSelectionResearchEvidencePacketService({ literatureRepository: ctx.literature,
      evidenceMapRepository: ctx.evidenceRepository, directEvidenceReadinessResolver: async ids => new Map(ids.map(id => [id,
        { ready: true, reason: 'EVIDENCE_READY' as const, freshness: 'fresh' as const, freshness_detail: null }])) }) });
  const discoveryInput = scenarioInput({
      title_card_id: title, topic_scope_ref: ctx.topicSeedRef, evidence_map_ref: mapRef, evidence_strength_ref: bundle.strength_assessment_refs[0]!,
      search_snapshot_refs: [bundle.search_run_ref], resource_snapshot_refs: [bundle.literature_snapshot_ref], persist_admitted_candidates: false,
    });
  const compiled = await compiler.discovery(discoveryInput);
  assert.equal(JSON.stringify(compiled).split(sources[0]!.text).length - 1, 1, 'The single agent receives each original excerpt once across its two context packets.');
  const debate = await compiler.discovery({ ...discoveryInput, executor_kind: 'multi_agent_debate' });
  for (const payload of [debate.exploration_payload, debate.arbiter_payload]) {
    const serialized = JSON.stringify(payload);
    assert.equal(serialized.split(sources[0]!.text).length - 1, 1, 'Repeated evidence units share one intact original excerpt in each role context.');
    assert.ok(serialized.includes('The finding is limited to tested models.'));
    assert.ok(serialized.includes('Cross-domain retrieval degrades.'));
  }

  const input = { title_card_id: title, evidence_map_id: mapRef.ref_id, candidate_need: 'Reliable QA', unmet_need_statement: 'Source-tested QA fails in the middle.',
    mechanism_type: 'method_gap' as const, scope_notes: 'Controlled source-tested models only.', prior_art_status: 'unknown' as const, mechanism_payload: {} };
  await assert.rejects(ctx.needService.createNeedCandidateFromEvidenceMap(input), /has not advanced/);
  assert.deepEqual(await ctx.needValidationRepository.listNeedCandidatesByTitleCardId(title), []);
  const checkpoint = await ctx.checkpointRepository.findCurrentCheckpoint(title, 'evidence_landscape');
  assert.ok(checkpoint);
  assert.ok(checkpoint.allowed_actions.includes('advance'));
  await ctx.checkpoints.recordDecision(checkpoint.research_checkpoint_id, { decision_key: 'controlled-evidence-review', decision: 'advance',
    actor: { actor_type: 'human', actor_id: 'controlled_fixture' }, confirmed_snapshot_hash: checkpoint.target_snapshot_hash,
    rationale: 'Controlled Human reviewed the exact source and its limitation.', review_payload: { review_kind: 'evidence_landscape',
      nearest_work_reviewed: true, disconfirming_evidence_reviewed: true, source_quality_reviewed: true, limitations: ['Synthetic source fixture.'] } });
  const first = await ctx.needService.createNeedCandidateFromEvidenceMap(input);
  await ctx.needService.createNeedCandidateFromEvidenceMap({ ...input, candidate_need: 'Reliable QA reworded', unmet_need_statement: 'The same source-tested position failure.' });
  const duplicateCheckpoint = await ctx.checkpointRepository.findCurrentCheckpoint(title, 'gap_selection');
  assert.ok(duplicateCheckpoint);
  assert.equal(duplicateCheckpoint.allowed_actions.includes('advance'), true, 'Semantic similarity cannot impose a viable-alternative quota; Human still reviews every frozen entry.');
  await ctx.needService.createNeedCandidateFromEvidenceMap({ ...input, candidate_need: 'Reliable cross-domain retrieval',
    unmet_need_statement: 'Source-tested cross-domain retrieval degrades.', mechanism_payload: { research_object: 'retrieval', comparison: 'across domains', outcome: 'relevance' } });
  const gap = await ctx.checkpointRepository.findCurrentCheckpoint(title, 'gap_selection');
  assert.ok(gap);
  assert.ok(gap.allowed_actions.includes('advance'));
  assert.notEqual(gap.target_snapshot_hash, duplicateCheckpoint.target_snapshot_hash);
  await assert.rejects(ctx.checkpoints.assertGapSelectionConfirmation({ title_card_id: title, selected_candidate: first, review: {
    research_checkpoint_id: duplicateCheckpoint.research_checkpoint_id, confirmed_candidate_pool_hash: duplicateCheckpoint.target_snapshot_hash,
    selected_candidate_ref: refForTitleCard('need_candidate', first.need_candidate_id, title, first.candidate_version),
    direct_prior_art_pressure_reviewed: true, disconfirming_evidence_reviewed: true, candidate_reviews: [],
  } }), /current|superseded|stale/);
});

test('product CLI validation preserves risk and Human gates and blocks unsafe retries', async t => {
  const home = await fs.mkdtemp(join(tmpdir(), 'v1a-cli-gates-'));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  for (const failure of ['risk_drop', 'high_risk', 'reference_version', 'unreadable_source'] as const) {
    await t.test(`adjudication ${failure}`, async () => {
      const ctx = await seedValidateNeedAdjudicationRuntime(failure === 'unreadable_source' ? {} : {
        originalFulltext: 'Controlled section fixture: unresolved risk. '.repeat(failure === 'risk_drop' ? 65 : 1) });
      const packet = needAdjudicationRecommendationPacket(ctx, { final_decision: failure === 'high_risk' ? 'reject' : 'validate' }, { execution_mode: 'codex_cli' });
      if (failure === 'risk_drop') packet.residual_risk_refs = [];
      if (failure === 'reference_version') packet.source_refs[0]!.version_id = 'invented-version';
      let calls = 0;
      const runner = fakeCodexCliRunner({ codex_home: home, model: 'gpt-6-astra', reasoning_effort: 'high' }, async () => {
        calls++;
        return JSON.stringify(packet);
      });
      t.after(() => runner.shutdown());
      const harness = ctx.buildCliHarness(runner, new TopicSelectionModelProfileRegistryService());
      const input = validateNeedAdjudicationScenarioInput(ctx, packet, { execution_mode: 'codex_cli', run_mode: 'product', mocked_output: null, expectations: {} });
      for (const override of [{ fixture_human_decision: true }, { adjudication_actor: { actor_type: 'human' as const } },
        { mocked_output: { fixture_id: 'forbidden-cli', output: packet } }, { executor_kind: 'multi_agent_debate' as const }]) {
        await assert.rejects(harness.runValidateNeedAdjudicationScenario({ ...input, ...override }), /without caller outputs or Human authority/);
      }
      assert.equal(calls, 0);
      const result = await harness.runValidateNeedAdjudicationScenario(input);
      assert.equal(result.node_result.status, failure === 'high_risk' ? 'require_human_review' : 'blocked', JSON.stringify(result.node_result));
      assert.equal(result.node_result.adjudication_result_ref, null);
      if (failure === 'risk_drop') assert.ok(result.node_result.blocker_codes.includes('RESIDUAL_RISK_DROPPED'));
      if (failure === 'reference_version') assert.equal(result.node_result.error_code, 'VERSION_CONFLICT');
      assert.equal(calls, failure === 'unreadable_source' ? 0 : 1);
      assert.deepEqual(await ctx.buildCliHarness(runner, new TopicSelectionModelProfileRegistryService()).runValidateNeedAdjudicationScenario(input), result);
    });
  }
  for (const failure of ['incomplete_human', 'review_lineage', 'input_scope', 'receipt_interruption'] as const) {
    await t.test(`confirmation ${failure}`, async () => {
      const ctx = await seedValidateNeedAdjudicationRuntime();
      const adjudicated = await runValidateNeedForHumanConfirm(ctx);
      const input = humanConfirmNeedScenarioInput(ctx, adjudicated, { execution_mode: 'codex_cli', run_mode: 'product', expectations: {} });
      if (failure === 'incomplete_human') input.confirmation_input.accepted_risk_refs = [];
      if (failure === 'input_scope') input.adjudication_result_ref = { ...input.adjudication_result_ref, title_card_id: 'another-title' };
      let calls = 0;
      const runner = fakeCodexCliRunner({ codex_home: home, model: 'gpt-6-astra', reasoning_effort: 'high' }, async ({ prompt }) => {
        calls++;
        const context = JSON.parse(prompt.split('[user]\n')[1]!) as { output_lineage: Partial<HumanConfirmationSemanticReview> };
        const review = humanConfirmationSemanticReviewOutput(ctx, input, context.output_lineage);
        if (failure === 'review_lineage') review.context_packet_ref = { ...review.context_packet_ref, version_id: 'invented' };
        return JSON.stringify(review);
      });
      t.after(() => runner.shutdown());
      const harness = ctx.buildCliHarness(runner, new TopicSelectionModelProfileRegistryService());
      if (failure === 'receipt_interruption') {
        const create = ctx.controlPlaneRepository.createArtifactRef.bind(ctx.controlPlaneRepository);
        ctx.controlPlaneRepository.createArtifactRef = async record => {
          if (record.stable_key?.startsWith('v1a-codex-submission:') && record.stable_key.endsWith(':result')) throw new Error('Receipt storage unavailable');
          return create(record);
        };
        await assert.rejects(harness.runHumanConfirmNeedScenario(input), /Receipt storage unavailable/);
        ctx.controlPlaneRepository.createArtifactRef = create;
        assert.ok(await ctx.needService.getValidatedNeedById(input.reserved_validated_need_ref.ref_id));
        await assert.rejects(ctx.buildCliHarness(runner, new TopicSelectionModelProfileRegistryService()).runHumanConfirmNeedScenario(input), /running or interrupted/);
      } else {
        const result = await harness.runHumanConfirmNeedScenario(input);
        assert.notEqual(result.node_result.status, 'ready', JSON.stringify(result.node_result));
        assert.equal(result.node_result.human_decision_ref, null);
        assert.equal(await ctx.needService.getValidatedNeedById(input.reserved_validated_need_ref.ref_id), null);
        assert.deepEqual(await ctx.buildCliHarness(runner, new TopicSelectionModelProfileRegistryService()).runHumanConfirmNeedScenario(input), result);
      }
      assert.equal(calls, failure === 'input_scope' ? 0 : 1);
    });
  }
});

test('product CLI extracts repository quotes, discovers a need and replays each node without more model work', async t => {
  const ctx = await seedBuildEvidenceMapRuntime();
  const home = await fs.mkdtemp(join(tmpdir(), 'v1a-cli-'));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  const original = 'The paper reports a source-grounded RAG fine-tuning evaluation workflow.';
  await ctx.literature.upsertLiteratureSource({
    id: 'source_001',
    literatureId: 'lit_001',
    provider: 'manual',
    sourceItemId: 'manual-lit-001',
    sourceUrl: 'file://lit_001.pdf',
    rawPayload: { abstract: original },
    fetchedAt: '2026-05-19T00:00:00.000Z',
  });
  await ctx.literature.upsertAbstractProfile({ id: 'lit_001_abstract', literatureId: 'lit_001', abstractText: original,
    abstractSource: 'collection_metadata', sourceRef: { ref_type: 'literature_source', source_id: 'source_001', source_url: 'file://lit_001.pdf' }, checksum: sha256Text(original), language: 'en',
    confidence: 1, reasonCodes: [], generated: false, createdAt: '2026-05-19T00:00:00.000Z', updatedAt: '2026-05-19T00:00:00.000Z' });
  const lit001 = (await ctx.literature.findLiteratureById('lit_001'))!;
  const lit001Sources = await ctx.literature.listSourcesByLiteratureId('lit_001');
  const { LiteratureAbstractReadinessService } = await import('./literature-abstract-readiness-service.js');
  await new LiteratureAbstractReadinessService(ctx.literature).resolveAndPersist(lit001, lit001Sources);
  const draft = evidenceMapExtractionDraft({ title_card_id: ctx.titleCard.title_card_id, handoff: ctx.searchRunHandoff,
    literature_ref: ctx.literatureSnapshot.literature_refs[0]!, source_ref: ctx.literatureSnapshot.content_source_refs[0]!,
    coverage_row_intent_ref: ctx.coverageRowIntentRefs[0]!,
    input_refs_hash: ctx.evidenceMapMaterializer.inputRefsHashForSearchRunHandoff(ctx.searchRunHandoff) }, { producer_kind: 'codex_cli' });
  let output: unknown = draft;
  let calls = 0;
  const runner = fakeCodexCliRunner({ codex_home: home, model: 'gpt-6-astra', reasoning_effort: 'high' }, async ({ prompt, output_schema }) => {
    calls++;
    assert.ok(prompt.includes(original), 'The actual original source crosses the model boundary.');
    if (calls === 2) {
      type ObjectSchema = { properties: Record<string, ObjectSchema>; items: ObjectSchema; anyOf: ObjectSchema[]; additionalProperties: unknown };
      const schema = output_schema as ObjectSchema;
      const mechanism = schema.properties.drafts.items.properties.mechanism_payload.anyOf[0];
      assert.deepEqual(Object.keys(mechanism.properties).sort(), ['comparison', 'intervention', 'mechanism', 'outcome', 'research_object']);
      assert.equal(mechanism.additionalProperties, false);
    }
    return JSON.stringify(output);
  });
  t.after(() => runner.shutdown());
  const profiles = new TopicSelectionModelProfileRegistryService();
  const harness = ctx.buildCliHarness(runner, profiles);
  const request = buildEvidenceMapScenarioInput({ title_card_id: ctx.titleCard.title_card_id, handoff: ctx.searchRunHandoff, draft }, {
    extraction_draft: null, execution_mode: 'codex_cli', run_mode: 'product', node_attempt_id: 'cli-extraction-1', expectations: {} });
  const simultaneous = await Promise.allSettled([harness.runBuildEvidenceMapScenario(request),
    ctx.buildCliHarness(runner, profiles).runBuildEvidenceMapScenario(request)]);
  assert.equal(simultaneous.filter(result => result.status === 'fulfilled').length, 1);
  const completed = simultaneous.find(result => result.status === 'fulfilled');
  assert.ok(completed?.status === 'fulfilled');
  const extracted = completed.value;
  assert.equal(extracted.node_result.status, 'succeeded', JSON.stringify(extracted.node_result));
  assert.deepEqual(await ctx.buildCliHarness(runner, profiles).runBuildEvidenceMapScenario(request), extracted);
  assert.equal(calls, 1);
  const evidenceMapRef = extracted.node_result.evidence_map_ref!;
  await ctx.evidenceMaps.assessEvidenceStrength({ evidence_map_id: evidenceMapRef.ref_id, target_ref: evidenceMapRef,
    purpose: 'need_validation', role_bundle: { support_unit_ids: extracted.node_result.evidence_unit_refs.map(ref => ref.ref_id) },
    assessment_workflow_version: 'v1', policy_version_id: 'v1' });
  const bundle = await ctx.evidenceMaps.getNeedValidationEvidenceBundle(evidenceMapRef.ref_id);
  const batch = rankedBatch('cli-need-1');
  batch.drafts[0]!.evidence_role_bundle = { support_unit_refs: extracted.node_result.evidence_unit_refs, challenge_unit_refs: [], baseline_unit_refs: [], context_unit_refs: [] };
  batch.drafts[0]!.strength_assessment_refs = [bundle.strength_assessment_refs[0]!];
  batch.drafts[0]!.conflict_refs = [];
  batch.drafts[0]!.mechanism_payload = { research_object: 'RAG generation', mechanism: 'position sensitivity', intervention: null, comparison: 'edge vs middle context', outcome: 'answer accuracy' };
  batch.drafts.push({ ...batch.drafts[0]!, draft_id: 'draft_002', rank: 2,
    candidate_need: 'Improve cross-domain retrieval robustness.', unmet_need_statement: 'The tested retriever does not generalize across source-tested domains.',
    mechanism_payload: { research_object: 'retrieval', mechanism: 'domain shift', intervention: null, comparison: 'BM25 vs dense retrieval', outcome: 'retrieval relevance' } });
  batch.portfolio_disposition = { outcome: 'selected', rationale: 'Controlled fixture preserves a comparison of two viable needs.', confidence: 0.8,
    evidence_refs: extracted.node_result.evidence_unit_refs, rejection_reasons: [], reopening_conditions: [],
    candidate_dispositions: batch.drafts.map((draft, index) => ({ candidate_key: draft.draft_id,
      disposition: index === 0 ? 'selected' : 'parked', rationale: 'Controlled comparative priority.', evidence_refs: extracted.node_result.evidence_unit_refs,
      drop_reason_code: null, reopening_conditions: index === 0 ? [] : ['Reconsider retrieval priority after researcher comparison.'] })) };
  output = batch;
  const discovery = scenarioInput({ title_card_id: ctx.titleCard.title_card_id, node_attempt_id: 'cli-need-1',
    workflow_run_id: 'cli-need-workflow', topic_scope_ref: ctx.topicSeedRef, evidence_map_ref: evidenceMapRef,
    evidence_strength_ref: bundle.strength_assessment_refs[0]!, execution_mode: 'codex_cli', run_mode: 'product',
    mocked_output: null, persist_admitted_candidates: true, persistence_context: { search_run_ref: bundle.search_run_ref,
      search_plan_ref: bundle.search_plan_ref, literature_snapshot_ref: bundle.literature_snapshot_ref }, expectations: {},
    resource_sample_set_ref: null, search_snapshot_refs: [bundle.search_run_ref], resource_snapshot_refs: [bundle.literature_snapshot_ref] });
  const result = await harness.runGenerateNeedCandidateScenario(discovery);
  assert.equal(result.adapter_result.status, 'succeeded');
  assert.deepEqual(result.adapter_result.persist_need_candidate_batch_result?.persisted_candidates.map(candidate => candidate.mechanism_payload), batch.drafts.map(draft => draft.mechanism_payload));
  assert.equal(result.adapter_result.persist_need_candidate_batch_result?.persisted_candidates.length, 2);
  assert.deepEqual(await ctx.buildCliHarness(runner, profiles).runGenerateNeedCandidateScenario(discovery), result);
  assert.equal(calls, 2);
  assert.equal((await ctx.needValidationRepository.listNeedCandidatesByTitleCardId(ctx.titleCard.title_card_id)).length, 2);
  assert.equal(ctx.llmGateway.calls.length, 0);
  const persistenceContext = { search_run_ref: bundle.search_run_ref, search_plan_ref: bundle.search_plan_ref,
    literature_snapshot_ref: bundle.literature_snapshot_ref };
  for (const [field, value] of [['ref_id', 'foreign-search'], ['version_id', 'stale'], ['title_card_id', 'foreign-title'], ['legacy_ref', 'foreign-legacy']] as const) {
    await assert.rejects(harness.runGenerateNeedCandidateScenario({ ...discovery, node_attempt_id: `cli-need-persistence-${field}`,
      persist_admitted_candidates: true, persistence_context: { ...persistenceContext,
        search_plan_ref: { ...persistenceContext.search_plan_ref, [field]: value } } }), /persistence lineage/);
  }
  await assert.rejects(harness.runGenerateNeedCandidateScenario({ ...discovery, node_attempt_id: 'cli-need-persistence-missing',
    persist_admitted_candidates: true, persistence_context: null }), /persistence lineage/);
  assert.equal(calls, 2, 'Reject invalid persistence lineage before charging a model call.');
  await assert.rejects(harness.runBuildEvidenceMapScenario({ ...request, policy_version: 'changed' }), /different input/);
  output = { schema_version: 'v1', debate_loop_id: 'invented-loop', round_index: 1, role: 'explorer',
    stage: 'round_1_discovery', agent_instance_id: 'explorer_1', candidate_angles: [], evidence_refs: [],
    unresolved_questions: ['Need more evidence.'], warnings: [] };
  await assert.rejects(harness.runGenerateNeedCandidateScenario({ ...discovery, node_attempt_id: 'cli-role-identity',
    executor_kind: 'multi_agent_debate' }), /role output identity differs/);
  assert.equal(calls, 3);

  output = { ...draft, draft_units: draft.draft_units.map(unit => ({ ...unit, source_statement: 'An invented empirical result.' })) };
  await assert.rejects(harness.runBuildEvidenceMapScenario({ ...request, node_attempt_id: 'cli-extraction-forged-quote' }), /quote or locator/);
  await assert.rejects(harness.runBuildEvidenceMapScenario({ ...request, extraction_draft: draft }), /compiles its own context/);
  assert.equal(calls, 4);
  output = draft;
  const record = ctx.controlPlane.recordArtifactRef.bind(ctx.controlPlane);
  ctx.controlPlane.recordArtifactRef = async input => {
    if (input.stable_key?.startsWith('v1a-codex-submission:') && input.stable_key.endsWith(':result')) throw new Error('Completion receipt unavailable');
    return record(input);
  };
  const interrupted = { ...request, node_attempt_id: 'cli-extraction-interrupted' };
  await assert.rejects(harness.runBuildEvidenceMapScenario(interrupted), /Completion receipt unavailable/);
  ctx.controlPlane.recordArtifactRef = record;
  assert.equal(calls, 5);
  await assert.rejects(ctx.buildCliHarness(runner, profiles).runBuildEvidenceMapScenario(interrupted), /running or interrupted/);
  assert.equal(calls, 5);
  const stored = await ctx.literature.findAbstractProfileByLiteratureId('lit_001');
  await ctx.literature.upsertLiteratureSource({ id: 'unselected-source', literatureId: 'lit_001', provider: 'manual',
    sourceItemId: 'other', sourceUrl: 'https://example.test/other', rawPayload: { abstract: original }, fetchedAt: stored!.updatedAt });
  await ctx.literature.upsertAbstractProfile({ ...stored!, sourceRef: { ref_type: 'literature_source', source_id: 'unselected-source', source_url: 'https://example.test/other' } });
  await assert.rejects(harness.runBuildEvidenceMapScenario({ ...request, node_attempt_id: 'cli-extraction-wrong-source' }), /source bound to this search run/);
  assert.equal(calls, 5);
});

test('workflow harness requires source-specific support/challenge conflict coverage', async () => {
  const ctx = await seedBuildEvidenceMapRuntime();
  const extraSourceRef: TopicSelectionFunctionalRef = {
    ref_type: 'literature_source',
    ref_id: 'source_other_review_only',
    title_card_id: ctx.titleCard.title_card_id,
  };
  const handoff: TopicSelectionSearchRunHandoff = {
    ...ctx.searchRunHandoff,
    coverage_row_intent_refs: [
      ...ctx.searchRunHandoff.coverage_row_intent_refs,
      ctx.coverageRowIntentRefs[1]!,
    ],
    coverage_role_expectations: [
      ...ctx.searchRunHandoff.coverage_role_expectations,
      {
        coverage_row_intent_ref: ctx.coverageRowIntentRefs[1]!,
        expected_evidence_role: 'challenge',
      },
    ],
    evidence_map_input_refs: [
      ...ctx.searchRunHandoff.evidence_map_input_refs,
      extraSourceRef,
    ],
  };
  const inputRefsHash = ctx.evidenceMapMaterializer.inputRefsHashForSearchRunHandoff(handoff);
  const baseDraft = evidenceMapExtractionDraft({
    title_card_id: ctx.titleCard.title_card_id,
    handoff,
    literature_ref: ctx.literatureSnapshot.literature_refs[0]!,
    source_ref: ctx.literatureSnapshot.content_source_refs[0]!,
    coverage_row_intent_ref: ctx.coverageRowIntentRefs[0]!,
    input_refs_hash: inputRefsHash,
  });
  const supportUnit = baseDraft.draft_units[0]!;
  const sameSourceChallenge = {
    ...supportUnit,
    client_unit_key: 'unit_challenge_same_source_001',
    evidence_role: 'challenge' as const,
    coverage_row_intent_ref: ctx.coverageRowIntentRefs[1]!,
    source_statement: 'The same paper also reports a failure mode for this approach.',
    interpretation_payload: { role_hint: 'challenge' },
  };
  const otherSourceChallenge = {
    ...supportUnit,
    client_unit_key: 'unit_challenge_other_source_001',
    evidence_role: 'challenge' as const,
    coverage_row_intent_ref: ctx.coverageRowIntentRefs[1]!,
    source_refs: [extraSourceRef],
    locator: {
      ...supportUnit.locator,
      source_ref: extraSourceRef,
    },
    source_statement: 'Another source challenges the approach.',
    interpretation_payload: { role_hint: 'challenge_other_source' },
  };
  const draft: TopicSelectionEvidenceMapExtractionDraft = {
    ...baseDraft,
    draft_units: [supportUnit, sameSourceChallenge, otherSourceChallenge],
    draft_conflicts: [{
      conflict_type: 'claim_conflict',
      severity: 'moderate',
      support_unit_keys: [supportUnit.client_unit_key],
      challenge_unit_keys: [otherSourceChallenge.client_unit_key],
      baseline_unit_keys: [],
      context_unit_keys: [],
      issue_codes: [],
    }],
  };

  const result = await ctx.workflowHarness.runBuildEvidenceMapScenario(buildEvidenceMapScenarioInput({
    title_card_id: ctx.titleCard.title_card_id,
    handoff,
    draft,
  }, {
    workflow_run_id: 'workflow_run_build_evidence_map_source_conflict_review',
    node_attempt_id: 'node_attempt_build_evidence_map_source_conflict_review',
    expectations: {
      status: 'review_required',
      materialization_status: 'review_required',
      evidence_unit_count: 0,
      downstream_handoff_present: false,
    },
  }));

  assertScenarioPassed(result);
  assert.ok(result.node_result.materialization_report.review_codes.includes('SUPPORT_CHALLENGE_POLARITY_AMBIGUOUS'));
  assert.deepEqual(
    result.node_result.materialization_report.rejection_reasons_by_client_unit_key.unit_challenge_same_source_001,
    ['SUPPORT_CHALLENGE_POLARITY_AMBIGUOUS'],
  );
  assert.equal(result.node_result.evidence_map_ref, null);
  assert.equal(result.node_result.authority_refs.length, 0);
});

// --- D-29 (T-089 ⑤): bounded supplemental auto re-entry chain -----------------

function speculativeSupplementalBatch(nodeAttemptId: string) {
  const batch = rankedBatch(nodeAttemptId);
  batch.drafts[0] = {
    ...batch.drafts[0],
    speculative: true,
    scope_notes: null,
    non_goal_notes: null,
    conflict_refs: [],
    evidence_role_bundle: {
      ...batch.drafts[0].evidence_role_bundle,
      challenge_unit_refs: [],
    },
  };
  return batch;
}

function chainProviderInput(
  caseId: string,
  nodeAttemptId: string,
  workflowRunId: string,
  overrides: Partial<TopicSelectionWorkflowHarnessGenerateNeedCandidateInput> = {},
) {
  return scenarioInput({
    scenario_case_id: caseId,
    workflow_run_id: workflowRunId,
    node_attempt_id: nodeAttemptId,
    execution_mode: 'provider_llm',
    run_mode: 'product',
    mocked_output: null,
    persist_admitted_candidates: false,
    persistence_context: null,
    expectations: undefined,
    ...overrides,
  });
}

test('supplemental chain is hard-bounded at three total rounds', async () => {
  const { workflowHarness, llmGateway } = await makeRuntime();
  const baseAttemptId = 'node_attempt_chain_bounded';
  const attemptIdForRound = (round: number) => (round === 1 ? baseAttemptId : `${baseAttemptId}__r${round}`);
  let call = 0;
  llmGateway.setOutputForSchema('topic_selection_ranked_candidate_draft_batch', () => {
    call += 1;
    return speculativeSupplementalBatch(attemptIdForRound(call));
  });

  const chain = await workflowHarness.runGenerateNeedCandidateSupplementalChain(
    chainProviderInput('supplemental-chain-bounded', baseAttemptId, 'workflow_run_chain_bounded'),
  );

  assert.equal(chain.rounds.length, 3);
  assert.equal(chain.rounds[0]?.routing_decision, 'run_supplemental_round');
  assert.equal(chain.rounds[1]?.routing_decision, 'run_supplemental_round');
  assert.notEqual(chain.rounds[2]?.routing_decision, 'run_supplemental_round');
  assert.deepEqual(
    chain.rounds.map((round) => round.node_attempt_id),
    [baseAttemptId, `${baseAttemptId}__r2`, `${baseAttemptId}__r3`],
  );
  assert.equal(llmGateway.calls.length, 3);
});
