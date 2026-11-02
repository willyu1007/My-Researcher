import assert from 'node:assert/strict';
import test from 'node:test';
import type { TopicSelectionFunctionalRef } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import { AppError } from '../errors/app-error.js';
import { InMemoryLiteratureRepository } from '../repositories/in-memory-literature-repository.js';
import { InMemoryTitleCardManagementRepository } from '../repositories/title-card-management.repository.js';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { InMemoryTopicSelectionSearchResourceRepository } from '../repositories/in-memory-topic-selection-search-resource-repository.js';
import type { LiteratureRecord } from '../repositories/literature-repository.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import { TopicSelectionSearchResourceService } from './topic-selection-search-resource-service.js';

function makeService(options: ConstructorParameters<typeof TopicSelectionSearchResourceService>[4] = {}) {
  let sequence = 0;
  const now = () => '2026-05-13T00:00:00.000Z';
  const idFactory = (prefix: string) => `${prefix}_${++sequence}`;
  const titleCards = new InMemoryTitleCardManagementRepository();
  const literature = new InMemoryLiteratureRepository();
  const controlPlaneRepository = new InMemoryTopicSelectionControlPlaneRepository();
  const controlPlane = new TopicSelectionControlPlaneService(controlPlaneRepository, { idFactory, now });
  const searchResourceRepository = new InMemoryTopicSelectionSearchResourceRepository();
  const service = new TopicSelectionSearchResourceService(
    searchResourceRepository,
    controlPlane,
    titleCards,
    literature,
    { idFactory, now, ...options },
  );
  return {
    controlPlane,
    controlPlaneRepository,
    literature,
    searchResourceRepository,
    service,
    titleCards,
  };
}

function ref(refType: string, refId: string, titleCardId = 'title_card_1'): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: titleCardId,
  };
}

function makeLiterature(id: string): LiteratureRecord {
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
    createdAt: '2026-05-13T00:00:00.000Z',
    updatedAt: '2026-05-13T00:00:00.000Z',
  };
}

async function seedTitleCardWithLiterature(
  options: ConstructorParameters<typeof TopicSelectionSearchResourceService>[4] = {},
) {
  const ctx = makeService(options);
  const titleCard = await ctx.titleCards.createTitleCard({
    working_title: 'Robust evidence retrieval',
    brief: 'Find unmet needs in evidence-grounded literature retrieval.',
  });
  await ctx.literature.createLiterature(makeLiterature('lit_001'));
  await ctx.literature.upsertLiteratureSource({
    id: 'source_001',
    literatureId: 'lit_001',
    provider: 'manual',
    sourceItemId: 'manual-lit-001',
    sourceUrl: 'file://lit_001.pdf',
    rawPayload: {},
    fetchedAt: '2026-05-13T00:00:00.000Z',
  });
  await ctx.literature.upsertPipelineState({
    id: 'pipeline_state_001',
    literatureId: 'lit_001',
    citationComplete: true,
    abstractReady: true,
    keyContentReady: true,
    dedupStatus: 'unique',
    updatedAt: '2026-05-13T00:00:00.000Z',
  });
  await ctx.titleCards.updateEvidenceBasket(titleCard.title_card_id, {
    add_literature_ids: ['lit_001'],
  });
  return { ...ctx, titleCard };
}

async function createBasePlan(
  options: ConstructorParameters<typeof TopicSelectionSearchResourceService>[4] = {},
) {
  const ctx = await seedTitleCardWithLiterature(options);
  const seed = await ctx.service.createTopicSeedFromTitleCard({
    title_card_id: ctx.titleCard.title_card_id,
    created_by: 'system',
  });
  const snapshot = await ctx.service.createLiteratureResourcePoolSnapshot({
    title_card_id: ctx.titleCard.title_card_id,
    topic_seed_id: seed.topic_seed_id,
    created_by: 'system',
  });
  const plan = await ctx.service.createSearchPlan({
    title_card_id: ctx.titleCard.title_card_id,
    topic_seed_id: seed.topic_seed_id,
    literature_resource_pool_snapshot_id: snapshot.literature_resource_pool_snapshot_id,
    query_intents: ['robust retrieval evidence gaps', 'baseline retrieval limitations'],
    must_check_constraints: ['include baseline and counter-evidence'],
    exclusion_rules: ['exclude non-CS papers'],
    coverage_intents: [
      {
        coverage_key: 'support-gap',
        intent_type: 'support',
        query: 'robust retrieval evidence gaps',
        expected_evidence_role: 'support',
      },
      {
        coverage_key: 'baseline-check',
        intent_type: 'baseline',
        query: 'baseline retrieval limitations',
        expected_evidence_role: 'baseline',
      },
    ],
    created_by: 'system',
  });
  return { ...ctx, plan, seed, snapshot };
}

test('fake v1a slice creates seed, literature snapshot, SearchPlan, SearchRun, and matrix from child records', async () => {
  const ctx = await createBasePlan();
  const supportIntent = ctx.plan.coverage_row_intents[0]!;
  const searchRun = await ctx.service.recordSearchRun({
    title_card_id: ctx.titleCard.title_card_id,
    search_plan_id: ctx.plan.search_plan.search_plan_id,
    result_accounting: {
      total_result_count: 3,
      unique_literature_count: 1,
      duplicate_result_count: 1,
      failed_source_count: 0,
      skipped_source_count: 0,
    },
    source_health_summary: {
      source_count: 1,
      degraded_source_count: 0,
      warning_codes: [],
    },
    dedup_summary: {
      canonical_work_refs: [ref('literature_record', 'lit_001', ctx.titleCard.title_card_id)],
    },
    evidence_map_input_refs: [
      ref('literature_record', 'lit_001', ctx.titleCard.title_card_id),
      ref('literature_source', 'source_001', ctx.titleCard.title_card_id),
    ],
    raw_log_artifact: {
      provider: 'fixture',
      hits: ['lit_001'],
    },
    coverage_observations: [
      {
        coverage_row_intent_id: supportIntent.coverage_row_intent_id,
        status: 'succeeded',
        result_count: 3,
        source_count: 1,
      },
    ],
    evidence_bindings: [
      {
        coverage_row_intent_id: supportIntent.coverage_row_intent_id,
        literature_ref: ref('literature_record', 'lit_001', ctx.titleCard.title_card_id),
        source_refs: [ref('literature_source', 'source_001', ctx.titleCard.title_card_id)],
        binding_kind: 'retrieval_hit',
        result_rank: 1,
      },
    ],
    coverage_assessments: [
      {
        coverage_row_intent_id: supportIntent.coverage_row_intent_id,
        verdict: 'satisfied',
        confidence: 0.82,
        assessed_by: 'system',
      },
    ],
    created_by: 'system',
  });

  const matrix = await ctx.service.getCoverageMatrix(ctx.plan.search_plan.search_plan_id);

  assert.equal(ctx.seed.title_card_id, ctx.titleCard.title_card_id);
  assert.equal(ctx.snapshot.literature_refs[0]?.ref_id, 'lit_001');
  assert.equal(ctx.plan.search_plan.literature_snapshot_ref.ref_id, ctx.snapshot.literature_resource_pool_snapshot_id);
  assert.equal(searchRun.search_run.search_plan_ref.ref_id, ctx.plan.search_plan.search_plan_id);
  assert.equal(searchRun.search_run.artifact_refs.length, 1);
  assert.equal(matrix.rows.length, 2);
  assert.equal(matrix.summary.satisfied_count, 1);
  assert.equal(matrix.summary.unassessed_count, 1);
  assert.equal(matrix.rows[0]?.evidence_bindings[0]?.literature_ref.ref_id, 'lit_001');
});

test('managed-library corpus can narrow only through a strict Human-confirmed scope', async () => {
  const ctx = makeService({
    managedLibraryEligibilityResolver: {
      resolveManagedLibraryEligibility: async () => ({
        eligible_embedding_versions: ['lit_001', 'lit_002'].map((literatureId, index) => ({
          embedding_version_id: `embedding_${index + 1}`,
          literature_id: literatureId,
          input_checksum: `input-${index + 1}`,
          index_artifact_checksum: `index-${index + 1}`,
        })),
        retrieval_stack_identity: {
          index_kind: 'pgvector',
          embedding_profile_id: 'default',
          embedding_provider: 'openai',
          embedding_model: 'text-embedding-3-small',
          embedding_dimension: 1536,
          freshness_policy: 'current_only',
          retrieval_policy_version: 'literature-retrieval.v1',
          reranker_policy_version: 'hybrid-reranker.v1',
          candidate_window: {
            floor: 200,
            unscoped_ceiling: 1200,
            scoped_ceiling: 2000,
            profile_multipliers: { general: 8, topic_exploration: 10, writing_evidence: 10, paper_management: 12 },
            per_literature_cap_min: 4,
            per_literature_cap_max: 12,
            query_timeout_ms: 5000,
          },
          corpus_scope: { mode: 'full_managed_library', human_confirmation_ref: null },
        },
      }),
    },
  });
  const titleCard = await ctx.titleCards.createTitleCard({
    working_title: 'Human-scoped managed corpus',
    brief: 'Preserve an explicit Human corpus constraint without accepting an implicit basket.',
  });
  for (const literatureId of ['lit_001', 'lit_002']) {
    await ctx.literature.createLiterature(makeLiterature(literatureId));
    await ctx.literature.upsertPipelineState({
      id: `pipeline_${literatureId}`,
      literatureId,
      citationComplete: true,
      abstractReady: true,
      keyContentReady: true,
      dedupStatus: 'unique',
      updatedAt: '2026-05-13T00:00:00.000Z',
    });
  }
  const seed = await ctx.service.createTopicSeedFromTitleCard({ title_card_id: titleCard.title_card_id });
  const scopeTarget = ref('managed_library_corpus_scope', 'scope_001', titleCard.title_card_id);
  const confirmed = await ctx.controlPlane.recordHumanDecision({
    title_card_id: titleCard.title_card_id,
    target_ref: scopeTarget,
    decision_type: 'confirm',
    actor: { actor_type: 'human', actor_id: 'reviewer_001' },
    resulting_authority_refs: [ref('literature_record', 'lit_002', titleCard.title_card_id)],
  });
  const createSnapshot = ctx.service.createLiteratureResourcePoolSnapshot.bind(ctx.service) as (
    input: Parameters<typeof ctx.service.createLiteratureResourcePoolSnapshot>[0] & {
      human_corpus_constraint_ref: TopicSelectionFunctionalRef;
    },
  ) => ReturnType<typeof ctx.service.createLiteratureResourcePoolSnapshot>;

  const snapshot = await createSnapshot({
    title_card_id: titleCard.title_card_id,
    topic_seed_id: seed.topic_seed_id,
    source_scope: 'managed_library',
    human_corpus_constraint_ref: ref(
      'human_confirmed_decision',
      confirmed.human_confirmed_decision_id,
      titleCard.title_card_id,
    ),
  });

  assert.deepEqual(snapshot.literature_refs.map((item) => item.ref_id), ['lit_002']);
  assert.deepEqual(
    (snapshot.retrieval_stack_identity as unknown as {
      corpus_scope: { mode: string; human_confirmation_ref: TopicSelectionFunctionalRef | null };
    }).corpus_scope,
    {
      mode: 'human_confirmed_subset',
      human_confirmation_ref: ref(
        'human_confirmed_decision',
        confirmed.human_confirmed_decision_id,
        titleCard.title_card_id,
      ),
    },
  );

  const nonHuman = await ctx.controlPlane.recordHumanDecision({
    title_card_id: titleCard.title_card_id,
    target_ref: ref('managed_library_corpus_scope', 'scope_002', titleCard.title_card_id),
    decision_type: 'confirm',
    actor: { actor_type: 'llm', actor_id: 'model_001' },
    resulting_authority_refs: [ref('literature_record', 'lit_001', titleCard.title_card_id)],
  });
  await assert.rejects(
    () => createSnapshot({
      title_card_id: titleCard.title_card_id,
      topic_seed_id: seed.topic_seed_id,
      source_scope: 'managed_library',
      human_corpus_constraint_ref: ref(
        'human_confirmed_decision',
        nonHuman.human_confirmed_decision_id,
        titleCard.title_card_id,
      ),
    }),
    /strict Human confirmation/u,
  );
});

test('SearchRun cannot become consumable without source health and result accounting', async () => {
  const ctx = await createBasePlan();

  await assert.rejects(
    () => ctx.service.recordSearchRun({
      title_card_id: ctx.titleCard.title_card_id,
      search_plan_id: ctx.plan.search_plan.search_plan_id,
      result_accounting: {
        total_result_count: Number.NaN,
        unique_literature_count: 1,
        duplicate_result_count: 0,
        failed_source_count: 0,
        skipped_source_count: 0,
      },
      source_health_summary: {},
      evidence_map_input_refs: [ref('literature_record', 'lit_001', ctx.titleCard.title_card_id)],
      created_by: 'system',
    }),
    (error: unknown) =>
      error instanceof AppError
      && error.statusCode === 409
      && error.errorCode === 'GATE_CONSTRAINT_FAILED',
  );
});

test('SearchPlanRecheckRequest claim and human resolution have one atomic winner', async () => {
  const ctx = await createBasePlan();
  const request = await ctx.service.createSearchPlanRecheckRequest({
    title_card_id: ctx.titleCard.title_card_id,
    source_ref: ref('need_candidate', 'need_candidate_race', ctx.titleCard.title_card_id),
    target_search_plan_id: ctx.plan.search_plan.search_plan_id,
    reason: 'Exercise the execution-claim race.',
  });

  const [claimed, resolved] = await Promise.all([
    ctx.searchResourceRepository.claimSearchPlanRecheckRequestExecution(
      request.search_plan_recheck_request_id,
    ),
    ctx.searchResourceRepository.transitionSearchPlanRecheckRequest(
      request.search_plan_recheck_request_id,
      'open',
      {
        status: 'accepted',
        decision_summary: 'Human resolution won the race.',
        resolved_at: '2026-09-07T00:00:00.000Z',
      },
    ),
  ]);

  assert.equal(Number(claimed !== null) + Number(resolved !== null), 1);
  const persisted = await ctx.searchResourceRepository.findSearchPlanRecheckRequestById(
    request.search_plan_recheck_request_id,
  );
  assert.ok(persisted?.status === 'executing' || persisted?.status === 'accepted');
});

test('manual materialization resumes the same SearchPlan and planned SearchRun after restart', async () => {
  const runFailure = await createBasePlan();
  const runFailureRequest = await runFailure.service.createSearchPlanRecheckRequest({
    title_card_id: runFailure.titleCard.title_card_id,
    source_ref: ref('need_candidate', 'need_candidate_run_failure', runFailure.titleCard.title_card_id),
    target_search_plan_id: runFailure.plan.search_plan.search_plan_id,
    reason: 'Exercise follow-up SearchRun materialization recovery.',
  });
  const resolveInput: Parameters<TopicSelectionSearchResourceService['resolveSearchPlanRecheckRequest']>[0] = {
    request_id: runFailureRequest.search_plan_recheck_request_id,
    outcome: 'materialized',
    decision_summary: 'Attempt a revised plan and follow-up run.',
    revised_search_plan: {
      plan_version: 'run-failure-v1',
      query_intents: ['recovery query'],
    },
    follow_up_search_run: {
      run_status: 'failed',
      result_accounting: {
        total_result_count: 0,
        unique_literature_count: 0,
        duplicate_result_count: 0,
        failed_source_count: 1,
        skipped_source_count: 0,
      },
      source_health_summary: { warning_codes: ['SEARCH_PROVIDER_FAILED'] },
      evidence_map_input_refs: [],
    },
  };
  const persistRun = runFailure.searchResourceRepository.createSearchRunWithCoverageRecords.bind(
    runFailure.searchResourceRepository,
  );
  let failRunPersistence = true;
  runFailure.searchResourceRepository.createSearchRunWithCoverageRecords = async (...args) => {
    if (failRunPersistence) {
      failRunPersistence = false;
      throw new Error('simulated SearchRun persistence failure');
    }
    return persistRun(...args);
  };
  await assert.rejects(
    runFailure.service.resolveSearchPlanRecheckRequest(resolveInput),
    /simulated SearchRun persistence failure/u,
  );
  const pending = await runFailure.searchResourceRepository.findSearchPlanRecheckRequestById(
    runFailureRequest.search_plan_recheck_request_id,
  );
  assert.equal(pending?.status, 'executing');
  assert.ok(pending?.resulting_search_plan_ref);
  assert.ok(pending?.resulting_search_run_ref);

  const restartedService = new TopicSelectionSearchResourceService(
    runFailure.searchResourceRepository,
    runFailure.controlPlane,
    runFailure.titleCards,
    runFailure.literature,
    { now: () => '2026-05-13T00:00:00.000Z' },
  );
  const resumed = await restartedService.resolveSearchPlanRecheckRequest(resolveInput);
  assert.equal(resumed.request.status, 'materialized');
  assert.equal(resumed.revised_search_plan?.search_plan_id, pending?.resulting_search_plan_ref?.ref_id);
  assert.equal(resumed.follow_up_search_run?.search_run_id, pending?.resulting_search_run_ref?.ref_id);
  const revisedPlans = (await runFailure.searchResourceRepository.listSearchPlansByTitleCardId(
    runFailure.titleCard.title_card_id,
  )).filter((item) => item.recheck_request_ref?.ref_id === runFailureRequest.search_plan_recheck_request_id);
  assert.equal(revisedPlans.length, 1);
});

test('evidence-convergence execution persists a zero-hit SearchRun and closes only exact child lineage', async () => {
  const ctx = await createBasePlan({
    managedLibraryEligibilityResolver: {
      resolveManagedLibraryEligibility: async () => ({
        eligible_embedding_versions: [{
          embedding_version_id: 'embedding_1',
          literature_id: 'lit_001',
          input_checksum: 'input-1',
          index_artifact_checksum: 'index-1',
        }],
        retrieval_stack_identity: {
          index_kind: 'pgvector',
          embedding_profile_id: 'default',
          embedding_provider: 'openai',
          embedding_model: 'text-embedding-3-small',
          embedding_dimension: 1536,
          freshness_policy: 'current_only',
          retrieval_policy_version: 'literature-retrieval.v1',
          reranker_policy_version: 'hybrid-reranker.v1',
          candidate_window: {
            floor: 200,
            unscoped_ceiling: 1200,
            scoped_ceiling: 2000,
            profile_multipliers: { general: 8, topic_exploration: 10, writing_evidence: 10, paper_management: 12 },
            per_literature_cap_min: 4,
            per_literature_cap_max: 12,
            query_timeout_ms: 5000,
          },
          corpus_scope: { mode: 'full_managed_library', human_confirmation_ref: null },
        },
      }),
    },
  });
  const manifest = await ctx.service.createLiteratureResourcePoolSnapshot({
    title_card_id: ctx.titleCard.title_card_id,
    topic_seed_id: ctx.seed.topic_seed_id,
    source_scope: 'managed_library',
  });
  const issueRef = ref(
    'coverage_row_intent',
    ctx.plan.coverage_row_intents[0]!.coverage_row_intent_id,
    ctx.titleCard.title_card_id,
  );
  const request = await ctx.service.createSearchPlanRecheckRequest({
    title_card_id: ctx.titleCard.title_card_id,
    source_ref: issueRef,
    target_search_plan_id: ctx.plan.search_plan.search_plan_id,
    reason: 'Resolve required coverage.',
    evidence_convergence_intent: {
      issue_ref: issueRef,
      originating_arena_session_ref: ref(
        'research_arena_session',
        'arena_1',
        ctx.titleCard.title_card_id,
      ),
      search_intent: 'Find missing support evidence',
      candidate_queries: ['missing support evidence'],
      expected_decision_effect: 'Recheck required support coverage',
      corpus_manifest_ref: {
        ref_type: 'literature_resource_pool_snapshot',
        ref_id: manifest.literature_resource_pool_snapshot_id,
        title_card_id: ctx.titleCard.title_card_id,
        version_id: manifest.snapshot_version,
      },
      corpus_manifest_hash: manifest.snapshot_hash,
    },
  });
  const child = await ctx.service.createSearchPlan({
    title_card_id: ctx.titleCard.title_card_id,
    topic_seed_id: ctx.seed.topic_seed_id,
    literature_resource_pool_snapshot_id: manifest.literature_resource_pool_snapshot_id,
    query_intents: ['missing support evidence'],
    parent_search_plan_ref: request.target_search_plan_ref,
    recheck_request_ref: ref(
      'search_plan_recheck_request',
      request.search_plan_recheck_request_id,
      ctx.titleCard.title_card_id,
    ),
  });
  const zeroHitRun = await ctx.service.recordSearchRun({
    title_card_id: ctx.titleCard.title_card_id,
    search_plan_id: child.search_plan.search_plan_id,
    literature_resource_pool_snapshot_id: manifest.literature_resource_pool_snapshot_id,
    run_kind: 'recheck_followup',
    run_status: 'succeeded',
    result_accounting: {
      total_result_count: 0,
      unique_literature_count: 0,
      duplicate_result_count: 0,
      failed_source_count: 0,
      skipped_source_count: 0,
    },
    source_health_summary: { warning_codes: [] },
    evidence_map_input_refs: [],
    coverage_observations: child.coverage_row_intents.map((row) => ({
      coverage_row_intent_id: row.coverage_row_intent_id,
      status: 'succeeded',
      result_count: 0,
      source_count: 0,
      missing_reason_codes: ['NO_RETRIEVAL_HITS'],
    })),
  });

  assert.equal(
    (await ctx.service.claimEvidenceConvergenceRecheckRequestExecution(
      request.search_plan_recheck_request_id,
    ))?.status,
    'executing',
  );

  const completed = await ctx.service.completeEvidenceConvergenceRecheckRequest({
    request_id: request.search_plan_recheck_request_id,
    resulting_search_plan_id: child.search_plan.search_plan_id,
    resulting_search_run_id: zeroHitRun.search_run.search_run_id,
    decision_summary: 'Persisted an exact zero-hit execution.',
  });
  assert.equal(completed.status, 'materialized');
  assert.equal(completed.resulting_search_run_ref?.ref_id, zeroHitRun.search_run.search_run_id);
  assert.equal(
    (await ctx.service.completeEvidenceConvergenceRecheckRequest({
      request_id: request.search_plan_recheck_request_id,
      resulting_search_plan_id: child.search_plan.search_plan_id,
      resulting_search_run_id: zeroHitRun.search_run.search_run_id,
      decision_summary: 'Exact replay.',
    })).resulting_search_run_ref?.ref_id,
    zeroHitRun.search_run.search_run_id,
  );
});
