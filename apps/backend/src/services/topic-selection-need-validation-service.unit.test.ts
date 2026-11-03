import assert from 'node:assert/strict';
import test from 'node:test';
import type { TopicSelectionFunctionalRef } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type { TopicSelectionEvidenceSourceLocator } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-evidence-map-contracts';
import type { HumanConfirmationInput, TopicSelectionGapSelectionReview } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-need-validation-contracts';
import { AppError } from '../errors/app-error.js';
import { InMemoryLiteratureRepository } from '../repositories/in-memory-literature-repository.js';
import { InMemoryTitleCardManagementRepository } from '../repositories/title-card-management.repository.js';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { InMemoryTopicSelectionEvidenceMapRepository } from '../repositories/in-memory-topic-selection-evidence-map-repository.js';
import { InMemoryTopicSelectionNeedValidationRepository } from '../repositories/in-memory-topic-selection-need-validation-repository.js';
import { InMemoryTopicSelectionResearchCheckpointRepository } from '../repositories/in-memory-topic-selection-research-checkpoint-repository.js';
import { InMemoryTopicSelectionSearchResourceRepository } from '../repositories/in-memory-topic-selection-search-resource-repository.js';
import type { LiteratureFulltextExtractionBundle, LiteratureRecord } from '../repositories/literature-repository.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import { TopicSelectionEvidenceMapService } from './topic-selection-evidence-map-service.js';
import {
  buildTopicSelectionHumanConfirmNeedIntent,
  topicSelectionHumanConfirmedDecisionId,
  topicSelectionHumanConfirmNeedIntentStableKey,
} from './topic-selection-human-confirm-need-intent.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';
import { TopicSelectionNeedValidationService } from './topic-selection-need-validation-service.js';
import { TopicSelectionResearchCheckpointService } from './topic-selection-research-checkpoint-service.js';
import { TopicSelectionSearchResourceService } from './topic-selection-search-resource-service.js';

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
    abstractText: 'Abstract states that retrieval evidence is brittle.',
    keyContentDigest: 'problem: brittle retrieval; limitation: missing counter-evidence',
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

function makeFulltextBundle(literatureId: string): LiteratureFulltextExtractionBundle {
  return {
    document: {
      id: 'doc_001',
      literatureId,
      sourceAssetId: 'asset_001',
      normalizedText: 'Robust retrieval evidence remains brittle. Baselines often fail.',
      normalizedTextPath: null,
      normalizedTextChecksum: 'doc-checksum',
      parserName: 'fixture',
      parserVersion: '1',
      parserArtifactPath: null,
      parserArtifactMimeType: null,
      status: 'READY',
      diagnostics: [],
      createdAt: '2026-05-13T00:00:00.000Z',
      updatedAt: '2026-05-13T00:00:00.000Z',
    },
    sections: [
      {
        id: 'section_001',
        documentId: 'doc_001',
        sectionId: 'sec:intro',
        title: 'Introduction',
        level: 1,
        orderIndex: 1,
        startOffset: 0,
        endOffset: 48,
        pageStart: 1,
        pageEnd: 1,
        checksum: 'section-checksum',
        createdAt: '2026-05-13T00:00:00.000Z',
        updatedAt: '2026-05-13T00:00:00.000Z',
      },
    ],
    paragraphs: [
      {
        id: 'paragraph_001',
        documentId: 'doc_001',
        paragraphId: 'para:intro:1',
        sectionId: 'sec:intro',
        orderIndex: 1,
        text: 'Robust retrieval evidence remains brittle.',
        startOffset: 0,
        endOffset: 43,
        pageNumber: 1,
        checksum: 'paragraph-checksum',
        confidence: 0.98,
        createdAt: '2026-05-13T00:00:00.000Z',
        updatedAt: '2026-05-13T00:00:00.000Z',
      },
    ],
    anchors: [
      {
        id: 'anchor_001',
        documentId: 'doc_001',
        anchorId: 'tbl:baseline',
        anchorType: 'table',
        label: 'Table 1',
        text: 'Baseline failures',
        pageNumber: 1,
        bbox: null,
        targetRefs: [],
        metadata: {},
        checksum: 'anchor-checksum',
        createdAt: '2026-05-13T00:00:00.000Z',
        updatedAt: '2026-05-13T00:00:00.000Z',
      },
    ],
  };
}

function makeContext() {
  let sequence = 0;
  const now = () => '2026-05-13T00:00:00.000Z';
  const idFactory = (prefix: string) => `${prefix}_${++sequence}`;
  const titleCards = new InMemoryTitleCardManagementRepository();
  const literature = new InMemoryLiteratureRepository();
  const controlPlaneRepository = new InMemoryTopicSelectionControlPlaneRepository();
  const controlPlane = new TopicSelectionControlPlaneService(controlPlaneRepository, { idFactory, now });
  const searchResourceRepository = new InMemoryTopicSelectionSearchResourceRepository();
  const evidenceRepository = new InMemoryTopicSelectionEvidenceMapRepository();
  const needValidationRepository = new InMemoryTopicSelectionNeedValidationRepository();
  const searchService = new TopicSelectionSearchResourceService(
    searchResourceRepository,
    controlPlane,
    titleCards,
    literature,
    { idFactory, now },
  );
  const evidenceService = new TopicSelectionEvidenceMapService(
    evidenceRepository,
    controlPlane,
    searchResourceRepository,
    literature,
    { idFactory, now },
  );
  const needService = new TopicSelectionNeedValidationService(
    needValidationRepository,
    controlPlane,
    evidenceService,
    searchService,
    { idFactory, now },
  );
  return {
    controlPlane,
    controlPlaneRepository,
    evidenceRepository,
    evidenceService,
    literature,
    needService,
    needValidationRepository,
    searchResourceRepository,
    searchService,
    titleCards,
  };
}

test('HumanConfirmNeed intent identity binds both semantic submission and live checkpoint snapshot', () => {
  const confirmationInput: HumanConfirmationInput = {
    schema_version: 'HumanConfirmationInput@v1',
    actor_mode: 'human',
    accountable_human_ref: { actor_type: 'human', actor_id: 'reviewer_1' },
    rationale: 'Confirm the current evidence-bound submission.',
    accepted_risk_refs: [],
    required_check_results: [],
    delegated_executor: null,
    gap_selection_review: null,
    arena_advisory_review_ref: null,
  };
  const build = (rationale: string) => buildTopicSelectionHumanConfirmNeedIntent({
    schema_version: 'TopicSelectionHumanConfirmNeedIntent@v1',
    adjudication_result_ref: ref('validate_need_adjudication_result', 'adjudication_1'),
    output_validated_need_ref: ref('validated_need', 'validated_need_1'),
    confirmation_input: { ...confirmationInput, rationale },
  });

  assert.notEqual(
    topicSelectionHumanConfirmNeedIntentStableKey(build('First current submission.'), 'gap_snapshot_1'),
    topicSelectionHumanConfirmNeedIntentStableKey(build('Refreshed current submission.'), 'gap_snapshot_1'),
  );
  assert.notEqual(
    topicSelectionHumanConfirmNeedIntentStableKey(build('First current submission.'), 'gap_snapshot_1'),
    topicSelectionHumanConfirmNeedIntentStableKey(build('First current submission.'), 'gap_snapshot_2'),
  );
});

async function createSearchRunFixture() {
  const ctx = makeContext();
  const titleCard = await ctx.titleCards.createTitleCard({
    working_title: 'Robust evidence retrieval',
    brief: 'Find unmet needs in evidence-grounded literature retrieval.',
  });
  const titleCardId = titleCard.title_card_id;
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
  await ctx.literature.upsertFulltextExtractionBundle(makeFulltextBundle('lit_001'));
  await ctx.titleCards.updateEvidenceBasket(titleCardId, {
    add_literature_ids: ['lit_001'],
  });
  const seed = await ctx.searchService.createTopicSeedFromTitleCard({
    title_card_id: titleCardId,
    created_by: 'system',
  });
  const snapshot = await ctx.searchService.createLiteratureResourcePoolSnapshot({
    title_card_id: titleCardId,
    topic_seed_id: seed.topic_seed_id,
    created_by: 'system',
  });
  const plan = await ctx.searchService.createSearchPlan({
    title_card_id: titleCardId,
    topic_seed_id: seed.topic_seed_id,
    literature_resource_pool_snapshot_id: snapshot.literature_resource_pool_snapshot_id,
    query_intents: [
      'support robust retrieval gap',
      'counter evidence robust retrieval gap',
      'baseline robust retrieval failures',
      'context robust retrieval setting',
    ],
    coverage_intents: [
      {
        coverage_key: 'support-gap',
        intent_type: 'support',
        query: 'support robust retrieval gap',
        expected_evidence_role: 'support',
      },
      {
        coverage_key: 'counter-evidence',
        intent_type: 'challenge',
        query: 'counter evidence robust retrieval gap',
        expected_evidence_role: 'challenge',
      },
      {
        coverage_key: 'baseline',
        intent_type: 'baseline',
        query: 'baseline robust retrieval failures',
        expected_evidence_role: 'baseline',
      },
      {
        coverage_key: 'context',
        intent_type: 'context',
        query: 'context robust retrieval setting',
        expected_evidence_role: 'context',
      },
    ],
    created_by: 'system',
  });
  const contentRefs = [
    ref('fulltext_section', 'section_001', titleCardId),
    ref('fulltext_paragraph', 'paragraph_001', titleCardId),
    ref('fulltext_anchor', 'anchor_001', titleCardId),
  ];
  const searchRun = await ctx.searchService.recordSearchRun({
    title_card_id: titleCardId,
    search_plan_id: plan.search_plan.search_plan_id,
    result_accounting: {
      total_result_count: 4,
      unique_literature_count: 1,
      duplicate_result_count: 0,
      failed_source_count: 0,
      skipped_source_count: 0,
    },
    source_health_summary: {
      source_count: 1,
      warning_codes: [],
    },
    dedup_summary: {
      canonical_work_refs: [ref('literature_record', 'lit_001', titleCardId)],
    },
    evidence_map_input_refs: [
      ref('literature_record', 'lit_001', titleCardId),
      ref('literature_source', 'source_001', titleCardId),
      ...contentRefs,
    ],
    evidence_bindings: plan.coverage_row_intents.map((intent) => ({
      coverage_row_intent_id: intent.coverage_row_intent_id,
      literature_ref: ref('literature_record', 'lit_001', titleCardId),
      source_refs: [
        ref('literature_source', 'source_001', titleCardId),
        ...contentRefs,
      ],
      binding_kind: 'retrieval_hit' as const,
      result_rank: 1,
    })),
    created_by: 'system',
  });

  return { ...ctx, plan, searchRun: searchRun.search_run, snapshot, titleCard };
}

function locator(
  locatorType: TopicSelectionEvidenceSourceLocator['locator_type'],
  locatorRef: TopicSelectionFunctionalRef,
  titleCardId: string,
): TopicSelectionEvidenceSourceLocator {
  return {
    locator_type: locatorType,
    locator_ref: locatorRef,
    literature_ref: ref('literature_record', 'lit_001', titleCardId),
    source_ref: ref('literature_source', 'source_001', titleCardId),
    content_ref: locatorType === 'manual' || locatorType === 'abstract' ? null : locatorRef,
    section_ref: locatorType === 'section' ? locatorRef : null,
    paragraph_ref: locatorType === 'paragraph' ? locatorRef : null,
    anchor_ref: locatorType === 'anchor' ? locatorRef : null,
    manual_label: locatorType === 'manual' ? 'manual note from reviewer' : null,
  };
}

type EvidenceMapFixtureOptions = {
  support?: 'section' | 'abstract' | 'none';
  includeChallenge?: boolean;
  includeBaseline?: boolean;
  includeContext?: boolean;
};

async function createEvidenceMapFixture(options: EvidenceMapFixtureOptions = {}) {
  const ctx = await createSearchRunFixture();
  const titleCardId = ctx.titleCard.title_card_id;
  const [supportRow, challengeRow, baselineRow, contextRow] = ctx.plan.coverage_row_intents;
  const support = options.support ?? 'section';
  const evidenceUnits = [];
  if (support !== 'none') {
    evidenceUnits.push({
      client_unit_key: 'support',
      coverage_row_intent_id: supportRow?.coverage_row_intent_id,
      evidence_role: 'support' as const,
      literature_ref: ref('literature_record', 'lit_001', titleCardId),
      source_refs: [ref('literature_source', 'source_001', titleCardId)],
      locator: support === 'abstract'
        ? locator('abstract', ref('literature_abstract', 'lit_001', titleCardId), titleCardId)
        : locator('section', ref('fulltext_section', 'section_001', titleCardId), titleCardId),
      source_statement: 'Robust retrieval evidence remains brittle.',
      normalized_statement: 'Retrieval evidence has robustness gaps.',
    });
  }
  if (options.includeChallenge ?? true) {
    evidenceUnits.push({
      client_unit_key: 'challenge',
      coverage_row_intent_id: challengeRow?.coverage_row_intent_id,
      evidence_role: 'challenge' as const,
      literature_ref: ref('literature_record', 'lit_001', titleCardId),
      source_refs: [ref('literature_source', 'source_001', titleCardId)],
      locator: locator('paragraph', ref('fulltext_paragraph', 'paragraph_001', titleCardId), titleCardId),
      source_statement: 'A counter example reports stable retrieval under curated sources.',
    });
  }
  if (options.includeBaseline ?? true) {
    evidenceUnits.push({
      client_unit_key: 'baseline',
      coverage_row_intent_id: baselineRow?.coverage_row_intent_id,
      evidence_role: 'baseline' as const,
      literature_ref: ref('literature_record', 'lit_001', titleCardId),
      source_refs: [ref('literature_source', 'source_001', titleCardId)],
      locator: locator('anchor', ref('fulltext_anchor', 'anchor_001', titleCardId), titleCardId),
      source_statement: 'Table 1 reports baseline retrieval failures.',
    });
  }
  if (options.includeContext ?? true) {
    evidenceUnits.push({
      client_unit_key: 'context',
      coverage_row_intent_id: contextRow?.coverage_row_intent_id,
      evidence_role: 'context' as const,
      literature_ref: ref('literature_record', 'lit_001', titleCardId),
      source_refs: [ref('literature_source', 'source_001', titleCardId)],
      locator: locator('manual', ref('manual_locator', 'manual_001', titleCardId), titleCardId),
      source_statement: 'The setting focuses on reviewer-aligned evidence workflows.',
    });
  }
  const map = await ctx.evidenceService.createEvidenceMapFromSearchRun({
    title_card_id: titleCardId,
    search_run_id: ctx.searchRun.search_run_id,
    evidence_units: evidenceUnits,
    conflict_sets: options.includeChallenge === false
      ? []
      : [
          {
            conflict_type: 'claim_conflict',
            severity: 'moderate',
            support_unit_keys: support === 'none' ? [] : ['support'],
            challenge_unit_keys: ['challenge'],
            issue_codes: ['COUNTER_EVIDENCE_PRESENT'],
          },
        ],
    created_by: 'system',
  });
  return { ...ctx, evidenceMap: map.evidence_map, evidenceUnits: map.evidence_units };
}

async function createCandidateFixture(options: EvidenceMapFixtureOptions & {
  speculative?: boolean;
  openRecheck?: boolean;
  unresolvedChallenge?: boolean;
  priorArtStatus?: 'unknown' | 'no_strong_solution_found' | 'already_solved';
  gapCodes?: string[];
} = {}) {
  const ctx = await createEvidenceMapFixture(options);
  const challengeUnit = ctx.evidenceUnits.find((unit) => unit.evidence_role === 'challenge');
  const candidate = await ctx.needService.createNeedCandidateFromEvidenceMap({
    title_card_id: ctx.titleCard.title_card_id,
    evidence_map_id: ctx.evidenceMap.evidence_map_id,
    candidate_need: 'Reviewer-aligned retrieval needs stronger evidence traceability.',
    mechanism_type: 'workflow_gap',
    mechanism_summary: 'Evidence traceability remains brittle across retrieval and review.',
    scope_notes: 'CS literature assistant workflows that prepare reviewer-facing claims.',
    prior_art_status: options.priorArtStatus ?? 'no_strong_solution_found',
    speculative: options.speculative ?? false,
    open_recheck_request_refs: options.openRecheck
      ? [ref('search_plan_recheck_request', 'search_recheck_open', ctx.titleCard.title_card_id)]
      : [],
    unresolved_challenge_refs: options.unresolvedChallenge && challengeUnit
      ? [ref('evidence_unit', challengeUnit.evidence_unit_id, ctx.titleCard.title_card_id)]
      : [],
    gap_codes: options.gapCodes ?? [],
    created_by: 'system',
  });
  return { ...ctx, candidate };
}

async function createReadyPacketFixture() {
  const ctx = await createCandidateFixture();
  const readiness = await ctx.needService.assessCandidateReadiness({
    need_candidate_id: ctx.candidate.need_candidate_id,
    assessed_by: 'system',
  });
  const packet = await ctx.needService.createValidationDecisionSupportPacket({
    need_candidate_id: ctx.candidate.need_candidate_id,
    readiness_assessment_id: readiness.readiness_assessment_id,
    created_by: 'system',
  });
  return { ...ctx, packet, readiness };
}

test('support packet carries challenge and conflict refs as default residual risks', async () => {
  const ctx = await createCandidateFixture({ includeChallenge: true });
  const readiness = await ctx.needService.assessCandidateReadiness({
    need_candidate_id: ctx.candidate.need_candidate_id,
  });
  const packet = await ctx.needService.createValidationDecisionSupportPacket({
    need_candidate_id: ctx.candidate.need_candidate_id,
    readiness_assessment_id: readiness.readiness_assessment_id,
    created_by: 'system',
  });
  const explicitPacket = await ctx.needService.createValidationDecisionSupportPacket({
    need_candidate_id: ctx.candidate.need_candidate_id,
    readiness_assessment_id: readiness.readiness_assessment_id,
    residual_risk_refs: [],
    created_by: 'system',
  });

  assert.ok(packet.residual_risk_refs.some((item) => item.ref_type === 'evidence_unit'));
  assert.ok(packet.residual_risk_refs.some((item) => item.ref_type === 'evidence_conflict_set'));
  assert.deepEqual(explicitPacket.residual_risk_refs, []);
});

test('a single evidence-grounded candidate reaches exact Human confirmation without an invented alternative', async () => {
  const ctx = await createReadyPacketFixture();
  const checkpoints = new TopicSelectionResearchCheckpointService(
    new InMemoryTopicSelectionResearchCheckpointRepository(), ctx.controlPlane,
  );
  const adjudication = await ctx.needService.adjudicateNeed({
    need_candidate_id: ctx.candidate.need_candidate_id,
    support_packet_id: ctx.packet.validation_support_packet_id,
    final_decision: 'validate',
    rationale: 'The source-grounded need survives the strongest prior and counter-evidence review.',
    adjudicated_by: { actor_type: 'human', actor_id: 'reviewer_1' },
  });
  const candidate = adjudication.need_candidate;
  const checkpoint = await checkpoints.materializeGapSelectionCheckpoint({
    title_card_id: candidate.title_card_id,
    evidence_map_ref: candidate.evidence_map_ref,
    candidates: [candidate],
  });
  assert.ok(checkpoint.allowed_actions.includes('advance'), 'One viable candidate is sufficient for Human review.');
  assert.equal(checkpoint.policy_version_id, 'topic-selection-gap-selection@v2');
  const humanView = await checkpoints.getStageView(candidate.title_card_id, 'research_gap', 'human');
  assert.match(humanView.markdown, /单候选与多候选适用相同的需求实质标准/);
  const candidateRef = { ...ref('need_candidate', candidate.need_candidate_id, candidate.title_card_id),
    version_id: candidate.candidate_version };
  const confirmation: HumanConfirmationInput = {
    schema_version: 'HumanConfirmationInput@v1',
    actor_mode: 'human',
    accountable_human_ref: { actor_type: 'human', actor_id: 'reviewer_1' },
    rationale: 'Reviewed supplied nearest work and alternative framings; only this bounded need has support. Mechanism effects remain unknown; next check tests that uncertainty.',
    accepted_risk_refs: ctx.packet.residual_risk_refs,
    required_check_results: ctx.packet.required_human_checks.map(check_id => ({ check_id, result: 'accepted' })),
    gap_selection_review: {
      research_checkpoint_id: checkpoint.research_checkpoint_id,
      confirmed_candidate_pool_hash: checkpoint.target_snapshot_hash,
      selected_candidate_ref: candidateRef,
      direct_prior_art_pressure_reviewed: true,
      disconfirming_evidence_reviewed: true,
      candidate_reviews: [{ need_candidate_ref: candidateRef, disposition: 'selected',
        distinct_from_selected_axes: [], rationale: 'Only supported framing after the documented opportunity review; not a claim of global uniqueness.' }],
    },
  };
  const needService = new TopicSelectionNeedValidationService(
    ctx.needValidationRepository, ctx.controlPlane, ctx.evidenceService, ctx.searchService,
    { checkpointGuard: {
      assertTransitionAllowed: input => checkpoints.assertTransitionAllowed(input),
      materializeGapSelectionCheckpoint: input => checkpoints.materializeGapSelectionCheckpoint(input),
      assertGapSelectionConfirmation: input => checkpoints.assertGapSelectionConfirmation(input),
      assertGapArenaAdvisoryReviewBinding: input => checkpoints.assertGapArenaAdvisoryReviewBinding(input),
      adaptExistingStageDecision: (id, input) => checkpoints.adaptExistingStageDecision(id, input),
    } },
  );
  const input = { adjudication_result_id: adjudication.adjudication_result.adjudication_result_id,
    confirmation_input: confirmation };
  const confirmed = await needService.confirmValidatedNeed(input);
  assert.equal(confirmed.validated_need.source_need_candidate_id, candidate.need_candidate_id);
  assert.deepEqual(await needService.confirmValidatedNeed(input), confirmed);
  await assert.rejects(needService.confirmValidatedNeed({ ...input, confirmation_input: {
    ...confirmation, rationale: 'Changed after confirmation.',
  } }), /different|conflict|match/i);
});

test('a speculative Need asks for evidence before validation', async () => {
  const { candidate, needService } = await createCandidateFixture({ speculative: true });
  const readiness = await needService.assessCandidateReadiness({ need_candidate_id: candidate.need_candidate_id });
  const blocker = readiness.blockers.find(issue => issue.code === 'SPECULATIVE_CANDIDATE_SCOPE_REVISION_REQUIRED');
  assert.match(blocker?.message ?? '', /unmet need lacks sufficient evidence/);
});

test('count-independent gap review preserves eligibility, full-pool review and policy boundaries', async t => {
  const ctx = await createCandidateFixture();
  const checkpoints = new TopicSelectionResearchCheckpointService(
    new InMemoryTopicSelectionResearchCheckpointRepository(), ctx.controlPlane,
  );
  const candidate = ctx.candidate;
  const materialize = (candidates: typeof candidate[]) => checkpoints.materializeGapSelectionCheckpoint({
    title_card_id: candidate.title_card_id, evidence_map_ref: candidate.evidence_map_ref, candidates,
    policy_version_id: 'topic-selection-gap-selection@v1', // Upstream labels cannot select the old gate.
  });
  const blockedPools: [string, typeof candidate[]][] = [
    ['empty', []], ['speculative', [{ ...candidate, speculative: true }]],
    ['solved', [{ ...candidate, prior_art_status: 'already_solved' as const }]],
    ['stale', [{ ...candidate, freshness_status: 'stale' as const }]],
    ['pseudo-gap', [{ ...candidate, gap_codes: ['PSEUDO_GAP_RISK'] }]],
  ];
  for (const [name, candidates] of blockedPools) {
    await t.test(name, async () => {
      const checkpoint = await materialize([...candidates]);
      assert.equal(checkpoint.policy_version_id, 'topic-selection-gap-selection@v2');
      assert.equal(checkpoint.allowed_actions.includes('advance'), false);
      assert.deepEqual((await checkpoints.getPacket(checkpoint.research_checkpoint_id)).packet_payload.policy_issue_codes,
        ['VIABLE_CANDIDATE_REQUIRED']);
    });
  }
  const candidateRef = { ...ref('need_candidate', candidate.need_candidate_id, candidate.title_card_id), version_id: candidate.candidate_version };
  const checkpoint = await materialize([candidate]);
  const review: TopicSelectionGapSelectionReview = { research_checkpoint_id: checkpoint.research_checkpoint_id, confirmed_candidate_pool_hash: checkpoint.target_snapshot_hash,
    selected_candidate_ref: candidateRef, direct_prior_art_pressure_reviewed: true, disconfirming_evidence_reviewed: true,
    candidate_reviews: [{ need_candidate_ref: candidateRef, disposition: 'selected' as const, distinct_from_selected_axes: [],
      rationale: 'Reviewed actual alternatives and strongest prior; retain this bounded question without claiming uniqueness.' }] };
  const confirm = (r = review) => checkpoints.assertGapSelectionConfirmation({ title_card_id: candidate.title_card_id, selected_candidate: candidate, review: r });
  assert.equal((await confirm()).research_checkpoint_id, checkpoint.research_checkpoint_id);
  await assert.rejects(confirm({ ...review, candidate_reviews: [] }), /every candidate/);
  await assert.rejects(confirm({ ...review, candidate_reviews: [...review.candidate_reviews, ...review.candidate_reviews] }), /duplicate/);
  await assert.rejects(confirm({ ...review, disconfirming_evidence_reviewed: false }), /disconfirming/);
  await assert.rejects(confirm({ ...review, confirmed_candidate_pool_hash: 'f'.repeat(64) }), /stale/);
  await assert.rejects(confirm({ ...review, candidate_reviews: [{ ...review.candidate_reviews[0]!, need_candidate_ref: {
    ...candidateRef, version_id: 'stale-version',
  } }] }), /stale version/);
  const sameFrame = { ...candidate, need_candidate_id: 'same_frame_reworded' };
  const largerPool = await materialize([candidate, sameFrame]);
  assert.ok(largerPool.allowed_actions.includes('advance'), 'Semantic groups describe alternatives, not a count gate.');
  const largerReview = { ...review, research_checkpoint_id: largerPool.research_checkpoint_id, confirmed_candidate_pool_hash: largerPool.target_snapshot_hash };
  await assert.rejects(confirm(largerReview), /every candidate/);
  const rejectedReview = { ...largerReview, candidate_reviews: [...largerReview.candidate_reviews, {
    need_candidate_ref: { ...candidateRef, ref_id: sameFrame.need_candidate_id }, disposition: 'rejected' as const,
    distinct_from_selected_axes: [], rationale: 'Cosmetic duplicate.', rejection_reason: 'Same question under rewording.',
  }] };
  assert.equal((await confirm(rejectedReview)).research_checkpoint_id, largerPool.research_checkpoint_id);
  await assert.rejects(confirm({ ...largerReview, candidate_reviews: [largerReview.candidate_reviews[0]!, {
    ...largerReview.candidate_reviews[0]!, need_candidate_ref: { ...candidateRef, ref_id: sameFrame.need_candidate_id },
  }] }), /exactly one selected/);
  await checkpoints.recordObjection(largerPool.research_checkpoint_id, {
    objection_key: 'direct-coverage', severity: 'critical', summary: 'The claimed Need is directly answered by prior work.',
    rationale: 'The supplied theorem covers this exact question under matching assumptions.', required_loopback: 'gap_selection',
    actor: { actor_type: 'human', actor_id: 'reviewer_1' }, confirmed_snapshot_hash: largerPool.target_snapshot_hash,
  });
  await assert.rejects(confirm(rejectedReview), /blocking objections/);
  for (const policy of ['topic-selection-gap-selection@v1', 'unknown-policy']) {
    const old = await checkpoints.materializeCheckpoint({ title_card_id: candidate.title_card_id, checkpoint_kind: 'gap_selection',
      policy_version_id: policy, target_ref: checkpoint.target_ref, target_snapshot_hash: checkpoint.target_snapshot_hash,
      source_refs: [candidateRef], allowed_actions: ['advance'], packet_payload: { candidate_entries: [
        { need_candidate_ref: candidateRef, semantic_group_key: 'one', machine_viable: true },
      ] } });
    await assert.rejects(confirm({ ...review, research_checkpoint_id: old.research_checkpoint_id }), /policy|legacy/);
  }
  const mismatched = await checkpoints.materializeCheckpoint({ title_card_id: candidate.title_card_id, checkpoint_kind: 'gap_selection',
    policy_version_id: 'topic-selection-gap-selection@v2', target_ref: checkpoint.target_ref, target_snapshot_hash: checkpoint.target_snapshot_hash,
    source_refs: [candidateRef], allowed_actions: ['advance'], packet_payload: { policy_version_id: 'topic-selection-gap-selection@v1' } });
  await assert.rejects(confirm({ ...review, research_checkpoint_id: mismatched.research_checkpoint_id }), /policy do not match/);
});

test('completed legacy Human confirmation replays its original policy, hash and full intent', async () => {
  const ctx = await createReadyPacketFixture();
  const checkpoints = new TopicSelectionResearchCheckpointService(
    new InMemoryTopicSelectionResearchCheckpointRepository(), ctx.controlPlane,
  );
  const adjudication = await ctx.needService.adjudicateNeed({ need_candidate_id: ctx.candidate.need_candidate_id,
    support_packet_id: ctx.packet.validation_support_packet_id, final_decision: 'validate',
    rationale: 'Historical prior-art and counter-evidence review.', adjudicated_by: { actor_type: 'human', actor_id: 'reviewer_1' } });
  const candidate = adjudication.need_candidate;
  const candidateRef = { ...ref('need_candidate', candidate.need_candidate_id, candidate.title_card_id), version_id: candidate.candidate_version };
  const alternativeRef = { ...candidateRef, ref_id: 'legacy_alternative' };
  const checkpoint = await checkpoints.materializeCheckpoint({ title_card_id: candidate.title_card_id, checkpoint_kind: 'gap_selection',
    policy_version_id: 'v1', target_ref: ref('need_candidate_arena', 'legacy_pool', candidate.title_card_id),
    target_snapshot_hash: 'e'.repeat(64), source_refs: [candidateRef, alternativeRef], allowed_actions: ['advance'],
    packet_payload: { candidate_entries: [
      { need_candidate_ref: candidateRef, semantic_group_key: 'selected', machine_viable: true },
      { need_candidate_ref: alternativeRef, semantic_group_key: 'alternative', machine_viable: true },
    ] } });
  const confirmation: HumanConfirmationInput = { schema_version: 'HumanConfirmationInput@v1', actor_mode: 'human',
    accountable_human_ref: { actor_type: 'human', actor_id: 'reviewer_1' }, rationale: 'Historical Human comparison of two viable framings.',
    accepted_risk_refs: ctx.packet.residual_risk_refs,
    required_check_results: ctx.packet.required_human_checks.map(check_id => ({ check_id, result: 'accepted' })),
    gap_selection_review: { research_checkpoint_id: checkpoint.research_checkpoint_id, confirmed_candidate_pool_hash: checkpoint.target_snapshot_hash,
      selected_candidate_ref: candidateRef, direct_prior_art_pressure_reviewed: true, disconfirming_evidence_reviewed: true,
      candidate_reviews: [
        { need_candidate_ref: candidateRef, disposition: 'selected', distinct_from_selected_axes: [], rationale: 'Historical priority.' },
        { need_candidate_ref: alternativeRef, disposition: 'viable_alternative', distinct_from_selected_axes: ['mechanism'], rationale: 'Historical different mechanism.' },
      ] } };
  const input = { adjudication_result_id: adjudication.adjudication_result.adjudication_result_id, confirmation_input: confirmation };
  const intent = buildTopicSelectionHumanConfirmNeedIntent({ schema_version: 'TopicSelectionHumanConfirmNeedIntent@v1',
    adjudication_result_ref: ref('validate_need_adjudication_result', input.adjudication_result_id, candidate.title_card_id),
    output_validated_need_ref: ref('validated_need', adjudication.adjudication_result.output_validated_need_id!, candidate.title_card_id),
    confirmation_input: confirmation });
  await checkpoints.adaptExistingStageDecision(checkpoint.research_checkpoint_id, {
    decision_authority_ref: ref('human_confirmed_decision', topicSelectionHumanConfirmedDecisionId(intent), candidate.title_card_id),
    confirmed_snapshot_hash: checkpoint.target_snapshot_hash,
  });
  const legacyNeedService = new TopicSelectionNeedValidationService(ctx.needValidationRepository, ctx.controlPlane, ctx.evidenceService, ctx.searchService,
    { checkpointGuard: {
      assertTransitionAllowed: input => checkpoints.assertTransitionAllowed(input),
      assertGapSelectionConfirmation: input => checkpoints.assertGapSelectionConfirmation(input),
      assertGapArenaAdvisoryReviewBinding: input => checkpoints.assertGapArenaAdvisoryReviewBinding(input),
      adaptExistingStageDecision: (id, input) => checkpoints.adaptExistingStageDecision(id, input),
    } });
  const original = await legacyNeedService.confirmValidatedNeed(input);
  const before = await checkpoints.getPacket(checkpoint.research_checkpoint_id);
  const needService = new TopicSelectionNeedValidationService(ctx.needValidationRepository, ctx.controlPlane, ctx.evidenceService, ctx.searchService,
    { checkpointGuard: {
      assertTransitionAllowed: input => checkpoints.assertTransitionAllowed(input),
      materializeGapSelectionCheckpoint: input => checkpoints.materializeGapSelectionCheckpoint(input),
      assertGapSelectionConfirmation: input => checkpoints.assertGapSelectionConfirmation(input),
      assertGapArenaAdvisoryReviewBinding: input => checkpoints.assertGapArenaAdvisoryReviewBinding(input),
      adaptExistingStageDecision: (id, input) => checkpoints.adaptExistingStageDecision(id, input),
    } });
  assert.deepEqual(await needService.confirmValidatedNeed(input), original);
  assert.deepEqual(await checkpoints.getPacket(checkpoint.research_checkpoint_id), before);
  await assert.rejects(needService.confirmValidatedNeed({ ...input, confirmation_input: {
    ...confirmation, accountable_human_ref: { actor_type: 'human', actor_id: 'another_human' },
  } }), /different|match|conflict/i);
});

test('HumanConfirmNeed advances only the reviewed current candidate-pool checkpoint', async () => {
  const ctx = await createReadyPacketFixture();
  const adjudication = await ctx.needService.adjudicateNeed({
    need_candidate_id: ctx.candidate.need_candidate_id,
    support_packet_id: ctx.packet.validation_support_packet_id,
    final_decision: 'validate',
    rationale: 'The selected gap remains credible after candidate competition review.',
    adjudicated_by: { actor_type: 'human', actor_id: 'reviewer_1' },
  });
  let sequence = 0;
  const checkpointService = new TopicSelectionResearchCheckpointService(
    new InMemoryTopicSelectionResearchCheckpointRepository(),
    ctx.controlPlane,
    {
      idFactory: (prefix) => `${prefix}_guarded_${++sequence}`,
      now: () => '2026-05-13T00:00:00.000Z',
    },
  );
  const selectedCandidate = adjudication.need_candidate;
  const alternative = {
    ...selectedCandidate,
    need_candidate_id: 'need_candidate_alternative',
    candidate_version: 'v-alt',
    candidate_need: 'Test an adaptive evidence-routing intervention.',
    unmet_need_statement: 'Adaptive routing remains untested under reviewer-facing constraints.',
    mechanism_type: 'system_gap' as const,
    mechanism_payload: { intervention: 'adaptive evidence routing' },
    semantic_group_key: 'alternative-semantic-group',
  };
  await ctx.needValidationRepository.createNeedCandidate(alternative);
  const candidateRef = ref('need_candidate', selectedCandidate.need_candidate_id, ctx.titleCard.title_card_id);
  candidateRef.version_id = selectedCandidate.candidate_version;
  const alternativeRef = ref('need_candidate', alternative.need_candidate_id, ctx.titleCard.title_card_id);
  alternativeRef.version_id = alternative.candidate_version;
  const arenaAdvisory = {
    schema_version: 'TopicSelectionResearchGapArenaAdvisory@v1' as const,
    arena_session_ref: ref('research_arena_session', 'arena_1', ctx.titleCard.title_card_id),
    arena_input_snapshot_ref: ref('input_snapshot', 'arena_input_1', ctx.titleCard.title_card_id),
    arena_synthesis_ref: ref('artifact_ref', 'arena_synthesis_1', ctx.titleCard.title_card_id),
    arena_synthesis_hash: 'b'.repeat(64),
    outcome: 'selected' as const,
    summary: 'The first candidate currently has the strongest evidence-grounded path.',
    candidate_dispositions: [
      {
        candidate_ref: candidateRef,
        disposition: 'selected' as const,
        rationale: 'Best identifiable evaluation object.',
        drop_reason_code: null,
        reopening_conditions: [],
        selected_against_candidate_ref: null,
        role_positions: [
          { participant_role: 'opportunity_scout' as const, recommended_disposition: 'selected' as const },
          { participant_role: 'prior_art_topic_killer' as const, recommended_disposition: 'selected' as const },
        ],
      },
      {
        candidate_ref: alternativeRef,
        disposition: 'parked' as const,
        rationale: 'Retain as the viable alternative.',
        drop_reason_code: null,
        reopening_conditions: ['Reopen if the selected intervention becomes infeasible.'],
        selected_against_candidate_ref: candidateRef,
        role_positions: [
          { participant_role: 'opportunity_scout' as const, recommended_disposition: 'parked' as const },
          { participant_role: 'prior_art_topic_killer' as const, recommended_disposition: 'parked' as const },
        ],
      },
    ],
    risk_finding_refs: [],
    preserved_finding_ids: [],
    unresolved_dissent: [],
    required_next_delta: null,
    support_only: true as const,
  };
  const checkpoint = await checkpointService.materializeCheckpoint({
    title_card_id: ctx.titleCard.title_card_id,
    checkpoint_kind: 'gap_selection',
    target_ref: ref('need_candidate_arena', 'arena_target_1', ctx.titleCard.title_card_id),
    policy_version_id: 'topic-selection-gap-selection@v2',
    target_snapshot_hash: 'a'.repeat(64),
    source_refs: [selectedCandidate.evidence_map_ref, candidateRef, alternativeRef],
    allowed_actions: ['advance', 'hold', 'loopback', 'reject'],
    packet_payload: {
      policy_version_id: 'topic-selection-gap-selection@v2',
      candidate_entries: [
        { need_candidate_ref: candidateRef, semantic_group_key: selectedCandidate.semantic_group_key, machine_viable: true },
        { need_candidate_ref: alternativeRef, semantic_group_key: alternative.semantic_group_key, machine_viable: true },
      ],
      arena_advisory: arenaAdvisory,
      arena_advisory_issue_codes: [],
    },
  });
  const gapSelectionReview = {
    research_checkpoint_id: checkpoint.research_checkpoint_id,
    confirmed_candidate_pool_hash: checkpoint.target_snapshot_hash,
    selected_candidate_ref: candidateRef,
    direct_prior_art_pressure_reviewed: true,
    disconfirming_evidence_reviewed: true,
    candidate_reviews: [
      {
        need_candidate_ref: candidateRef,
        disposition: 'selected' as const,
        distinct_from_selected_axes: [],
        rationale: 'Best identifiable evaluation object.',
      },
      {
        need_candidate_ref: alternativeRef,
        disposition: 'viable_alternative' as const,
        distinct_from_selected_axes: ['intervention' as const],
        rationale: 'Changes the intervention and remains academically viable.',
      },
    ],
  };
  const confirmationIntentInput: HumanConfirmationInput = {
    schema_version: 'HumanConfirmationInput@v1',
    actor_mode: 'human',
    accountable_human_ref: { actor_type: 'human', actor_id: 'reviewer_1' },
    rationale: 'Selected after comparing a substantively different intervention path.',
    accepted_risk_refs: ctx.packet.residual_risk_refs,
    required_check_results: ctx.packet.required_human_checks.map((checkId) => ({ check_id: checkId, result: 'accepted' })),
    delegated_executor: null,
    gap_selection_review: gapSelectionReview,
    arena_advisory_review_ref: null,
  };
  const reservedValidatedNeedId = adjudication.adjudication_result.output_validated_need_id;
  assert.ok(reservedValidatedNeedId);
  const arenaReview = await checkpointService.recordArenaAdvisoryReview(
    checkpoint.research_checkpoint_id,
    {
      idempotency_key: 'review_selected_candidate_once',
      actor: { actor_type: 'human', actor_id: 'reviewer_1' },
      confirmed_input_snapshot_id: checkpoint.input_snapshot_id,
      confirmed_candidate_pool_hash: checkpoint.target_snapshot_hash,
      advisory_snapshot_hash: sha256Text(stableStringify(arenaAdvisory)),
      response: 'accept',
      rationale: 'I agree with the recommended active path and parked alternative.',
      human_gap_selection_review: gapSelectionReview,
      human_confirm_need_intent: {
        schema_version: 'TopicSelectionHumanConfirmNeedIntent@v1',
        adjudication_result_ref: ref(
          'validate_need_adjudication_result',
          adjudication.adjudication_result.adjudication_result_id,
          ctx.titleCard.title_card_id,
        ),
        output_validated_need_ref: ref('validated_need', reservedValidatedNeedId, ctx.titleCard.title_card_id),
        confirmation_input: confirmationIntentInput,
      },
    },
  );
  const guardedNeedService = new TopicSelectionNeedValidationService(
    ctx.needValidationRepository,
    ctx.controlPlane,
    ctx.evidenceService,
    ctx.searchService,
    {
      checkpointGuard: {
        assertTransitionAllowed: (input) => checkpointService.assertTransitionAllowed(input),
        assertGapSelectionConfirmation: (input) => checkpointService.assertGapSelectionConfirmation(input),
        assertGapArenaAdvisoryReviewBinding: (input) =>
          checkpointService.assertGapArenaAdvisoryReviewBinding(input),
        adaptExistingStageDecision: (checkpointId, input) =>
          checkpointService.adaptExistingStageDecision(checkpointId, input),
      },
    },
  );
  const confirmationInput: HumanConfirmationInput = {
    ...confirmationIntentInput,
    arena_advisory_review_ref: arenaReview.review_ref,
  };
  assert.deepEqual(
    arenaReview.review.human_confirm_need_intent,
    buildTopicSelectionHumanConfirmNeedIntent({
      schema_version: 'TopicSelectionHumanConfirmNeedIntent@v1',
      adjudication_result_ref: ref(
        'validate_need_adjudication_result',
        adjudication.adjudication_result.adjudication_result_id,
        ctx.titleCard.title_card_id,
      ),
      output_validated_need_ref: ref('validated_need', reservedValidatedNeedId, ctx.titleCard.title_card_id),
      confirmation_input: confirmationInput,
    }),
  );
  const confirmationWithoutArenaReview = {
    ...confirmationInput,
    arena_advisory_review_ref: null,
  };
  await assert.rejects(
    guardedNeedService.confirmValidatedNeed({
      adjudication_result_id: adjudication.adjudication_result.adjudication_result_id,
      confirmation_input: confirmationWithoutArenaReview,
    }),
    (error: unknown) => error instanceof AppError
      && error.statusCode === 400
      && error.errorCode === 'INVALID_PAYLOAD',
  );
  const incompleteGuardNeedService = new TopicSelectionNeedValidationService(
    ctx.needValidationRepository,
    ctx.controlPlane,
    ctx.evidenceService,
    ctx.searchService,
    {
      checkpointGuard: {
        assertTransitionAllowed: (input) => checkpointService.assertTransitionAllowed(input),
        assertGapSelectionConfirmation: (input) => checkpointService.assertGapSelectionConfirmation(input),
        adaptExistingStageDecision: (checkpointId, input) =>
          checkpointService.adaptExistingStageDecision(checkpointId, input),
      },
    },
  );
  await assert.rejects(
    incompleteGuardNeedService.confirmValidatedNeed({
      adjudication_result_id: adjudication.adjudication_result.adjudication_result_id,
      confirmation_input: confirmationInput,
    }),
    (error: unknown) => error instanceof AppError
      && error.statusCode === 409
      && error.errorCode === 'GATE_CONSTRAINT_FAILED',
  );
  assert.equal(
    (await ctx.controlPlaneRepository.listHumanConfirmedDecisionsByTargetRef(
      ref('validated_need', reservedValidatedNeedId, ctx.titleCard.title_card_id),
    )).length,
    0,
  );
  assert.equal(await ctx.needValidationRepository.findValidatedNeedById(reservedValidatedNeedId), null);
  await assert.rejects(
    guardedNeedService.confirmValidatedNeed({
      adjudication_result_id: adjudication.adjudication_result.adjudication_result_id,
      confirmation_input: {
        ...confirmationInput,
        required_check_results: [
          ...confirmationInput.required_check_results,
          { check_id: 'unreviewed_extra_check', result: 'accepted' },
        ],
      },
    }),
    (error: unknown) => error instanceof AppError
      && error.statusCode === 409
      && error.errorCode === 'VERSION_CONFLICT'
      && error.message.includes('intent'),
  );
  assert.equal(
    (await ctx.controlPlaneRepository.listHumanConfirmedDecisionsByTargetRef(
      ref('validated_need', reservedValidatedNeedId, ctx.titleCard.title_card_id),
    )).length,
    0,
  );
  assert.equal(await ctx.needValidationRepository.findValidatedNeedById(reservedValidatedNeedId), null);
  const [confirmation, concurrentReplay] = await Promise.all([
    guardedNeedService.confirmValidatedNeed({
      adjudication_result_id: adjudication.adjudication_result.adjudication_result_id,
      confirmation_input: confirmationInput,
    }),
    guardedNeedService.confirmValidatedNeed({
      adjudication_result_id: adjudication.adjudication_result.adjudication_result_id,
      confirmation_input: confirmationInput,
    }),
  ]);
  assert.equal(concurrentReplay.validated_need.validated_need_id, confirmation.validated_need.validated_need_id);
  assert.equal(concurrentReplay.validated_need.human_decision_id, confirmation.validated_need.human_decision_id);
  assert.equal(
    (await ctx.controlPlaneRepository.listHumanConfirmedDecisionsByTargetRef(
      ref('validated_need', reservedValidatedNeedId, ctx.titleCard.title_card_id),
    )).length,
    1,
  );
  const advanced = await checkpointService.assertTransitionAllowed({
    title_card_id: ctx.titleCard.title_card_id,
    checkpoint_kind: 'gap_selection',
  });
  assert.equal(advanced.decision_authority_ref?.ref_id, confirmation.validated_need.human_decision_id);
  const humanDecision = await ctx.controlPlaneRepository.findHumanConfirmedDecisionById(
    confirmation.validated_need.human_decision_id,
  );
  assert.equal(
    humanDecision?.human_confirmed_decision_id,
    topicSelectionHumanConfirmedDecisionId(arenaReview.review.human_confirm_need_intent!),
  );
  assert.equal(
    humanDecision?.artifact_refs.some((artifactRef) => artifactRef.ref_id === arenaReview.review_ref.ref_id),
    true,
  );
  const intentRef = humanDecision?.artifact_refs.find(
    (artifactRef) => artifactRef.version_id === 'TopicSelectionHumanConfirmNeedIntent@v1',
  );
  assert.ok(intentRef);
  const intentArtifact = await ctx.controlPlane.getArtifactRef(intentRef.ref_id);
  assert.equal(intentArtifact?.payload?.schema_version, 'TopicSelectionHumanConfirmNeedIntent@v1');
  const intentArtifacts = (await ctx.controlPlane.listArtifactRefsByInputSnapshotId(checkpoint.input_snapshot_id))
    .filter((artifact) => artifact.payload?.schema_version === 'TopicSelectionHumanConfirmNeedIntent@v1');
  assert.equal(intentArtifacts.length, 1);
  const replay = await guardedNeedService.confirmValidatedNeed({
    adjudication_result_id: adjudication.adjudication_result.adjudication_result_id,
    confirmation_input: confirmationInput,
  });
  assert.equal(replay.validated_need.validated_need_id, confirmation.validated_need.validated_need_id);
  const bundle = await guardedNeedService.publishV1bInputBundle({
    validated_need_id: confirmation.validated_need.validated_need_id,
  });
  assert.equal(bundle.validated_need_id, confirmation.validated_need.validated_need_id);
});

test('validate adjudication rejects non-human confirmation actor before persistence', async () => {
  const ctx = await createReadyPacketFixture();
  const adjudication = await ctx.needService.adjudicateNeed({
    need_candidate_id: ctx.candidate.need_candidate_id,
    support_packet_id: ctx.packet.validation_support_packet_id,
    final_decision: 'validate',
    rationale: 'System-only adjudication can only request human review, not confirmation.',
    adjudicated_by: { actor_type: 'system' },
  });

  await assert.rejects(
    () => ctx.needService.confirmValidatedNeed({
      adjudication_result_id: adjudication.adjudication_result.adjudication_result_id,
      human_actor: { actor_type: 'system' },
      human_rationale: 'System-only confirmation should not materialize a ValidatedNeed.',
    }),
    (error: unknown) =>
      error instanceof AppError
      && error.statusCode === 400
      && error.errorCode === 'INVALID_PAYLOAD',
  );
  const validatedNeed = adjudication.adjudication_result.output_validated_need_id
    ? await ctx.needValidationRepository.findValidatedNeedById(adjudication.adjudication_result.output_validated_need_id)
    : null;
  const results = await ctx.needValidationRepository.listAdjudicationResultsByNeedCandidateId(ctx.candidate.need_candidate_id);
  assert.equal(results.length, 1);
  assert.equal(validatedNeed, null);
});

test('validated candidate cannot be re-adjudicated and confirmation replay is content-bound', async () => {
  const ctx = await createReadyPacketFixture();
  const adjudication = await ctx.needService.adjudicateNeed({
    need_candidate_id: ctx.candidate.need_candidate_id,
    support_packet_id: ctx.packet.validation_support_packet_id,
    final_decision: 'validate',
    rationale: 'Reviewer confirms the unmet need and evidence boundary.',
    adjudicated_by: { actor_type: 'human', actor_id: 'reviewer_1' },
  });
  let pendingAdjudicationError: unknown;
  try {
    await ctx.needService.adjudicateNeed({
      need_candidate_id: ctx.candidate.need_candidate_id,
      support_packet_id: ctx.packet.validation_support_packet_id,
      final_decision: 'validate',
      rationale: 'A second pending validate attempt should be rejected.',
      adjudicated_by: { actor_type: 'human', actor_id: 'reviewer_1' },
    });
  } catch (error) {
    pendingAdjudicationError = error;
  }
  assert.ok(pendingAdjudicationError instanceof AppError);
  assert.equal(pendingAdjudicationError.statusCode, 409);
  assert.equal(pendingAdjudicationError.errorCode, 'GATE_CONSTRAINT_FAILED');

  const first = await ctx.needService.confirmValidatedNeed({
    adjudication_result_id: adjudication.adjudication_result.adjudication_result_id,
    human_actor: { actor_type: 'human', actor_id: 'reviewer_1' },
    human_rationale: 'Validated after reviewing support, prior art, and scope.',
  });
  const replay = await ctx.needService.confirmValidatedNeed({
    adjudication_result_id: adjudication.adjudication_result.adjudication_result_id,
    human_actor: { actor_type: 'human', actor_id: 'reviewer_1' },
    human_rationale: 'Validated after reviewing support, prior art, and scope.',
  });
  assert.equal(replay.validated_need.validated_need_id, first.validated_need.validated_need_id);

  let duplicateConfirmationError: unknown;
  try {
    await ctx.needService.confirmValidatedNeed({
      adjudication_result_id: adjudication.adjudication_result.adjudication_result_id,
      human_actor: { actor_type: 'human', actor_id: 'reviewer_1' },
      human_rationale: 'A second confirmation should be rejected.',
    });
  } catch (error) {
    duplicateConfirmationError = error;
  }
  assert.ok(duplicateConfirmationError instanceof AppError);
  assert.equal(duplicateConfirmationError.statusCode, 409);
  assert.equal(duplicateConfirmationError.errorCode, 'VERSION_CONFLICT');

  let duplicateAdjudicationError: unknown;
  try {
    await ctx.needService.adjudicateNeed({
      need_candidate_id: ctx.candidate.need_candidate_id,
      support_packet_id: ctx.packet.validation_support_packet_id,
      final_decision: 'validate',
      rationale: 'A second validate attempt should be rejected.',
      adjudicated_by: { actor_type: 'human', actor_id: 'reviewer_1' },
    });
  } catch (error) {
    duplicateAdjudicationError = error;
  }
  assert.ok(duplicateAdjudicationError instanceof AppError);
  assert.equal(duplicateAdjudicationError.statusCode, 409);
  assert.equal(duplicateAdjudicationError.errorCode, 'GATE_CONSTRAINT_FAILED');
  assert.ok(first.validated_need.validated_need_id);
});
