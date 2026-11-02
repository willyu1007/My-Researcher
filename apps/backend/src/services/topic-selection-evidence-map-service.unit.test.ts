import assert from 'node:assert/strict';
import test from 'node:test';
import type { TopicSelectionFunctionalRef } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type { TopicSelectionEvidenceSourceLocator } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-evidence-map-contracts';
import { AppError } from '../errors/app-error.js';
import { InMemoryLiteratureRepository } from '../repositories/in-memory-literature-repository.js';
import { InMemoryTitleCardManagementRepository } from '../repositories/title-card-management.repository.js';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { InMemoryTopicSelectionEvidenceMapRepository } from '../repositories/in-memory-topic-selection-evidence-map-repository.js';
import { InMemoryTopicSelectionSearchResourceRepository } from '../repositories/in-memory-topic-selection-search-resource-repository.js';
import type { LiteratureFulltextExtractionBundle, LiteratureRecord } from '../repositories/literature-repository.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import {
  TopicSelectionEvidenceMapService,
} from './topic-selection-evidence-map-service.js';
import type {
  TopicSelectionResearchCheckpointService,
} from './topic-selection-research-checkpoint-service.js';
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

function makeContext(
  checkpointControl?: Pick<TopicSelectionResearchCheckpointService, 'materializeEvidenceLandscapeCheckpoint'>,
) {
  let sequence = 0;
  const now = () => '2026-05-13T00:00:00.000Z';
  const idFactory = (prefix: string) => `${prefix}_${++sequence}`;
  const titleCards = new InMemoryTitleCardManagementRepository();
  const literature = new InMemoryLiteratureRepository();
  const controlPlaneRepository = new InMemoryTopicSelectionControlPlaneRepository();
  const controlPlane = new TopicSelectionControlPlaneService(controlPlaneRepository, { idFactory, now });
  const searchResourceRepository = new InMemoryTopicSelectionSearchResourceRepository();
  const evidenceRepository = new InMemoryTopicSelectionEvidenceMapRepository();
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
    { idFactory, now, checkpointControl },
  );
  return {
    evidenceRepository,
    evidenceService,
    literature,
    searchResourceRepository,
    searchService,
    titleCards,
  };
}

async function createSearchRunFixture(
  runStatus: 'succeeded' | 'partial' | 'failed' = 'succeeded',
  checkpointControl?: Pick<TopicSelectionResearchCheckpointService, 'materializeEvidenceLandscapeCheckpoint'>,
  scopeEvidenceRefs = true,
) {
  const ctx = makeContext(checkpointControl);
  const titleCard = await ctx.titleCards.createTitleCard({
    working_title: 'Robust evidence retrieval',
    brief: 'Find unmet needs in evidence-grounded literature retrieval.',
  });
  const titleCardId = titleCard.title_card_id;
  const evidenceRef = (refType: string, refId: string): TopicSelectionFunctionalRef => ({
    ref_type: refType,
    ref_id: refId,
    ...(scopeEvidenceRefs ? { title_card_id: titleCardId } : {}),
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
    evidenceRef('fulltext_section', 'section_001'),
    evidenceRef('fulltext_paragraph', 'paragraph_001'),
    evidenceRef('fulltext_anchor', 'anchor_001'),
  ];
  const isFailedRun = runStatus === 'failed';
  const searchRun = await ctx.searchService.recordSearchRun({
    title_card_id: titleCardId,
    search_plan_id: plan.search_plan.search_plan_id,
    run_status: runStatus,
    result_accounting: isFailedRun
      ? {
          total_result_count: 0,
          unique_literature_count: 0,
          duplicate_result_count: 0,
          failed_source_count: 1,
          skipped_source_count: 0,
        }
      : {
          total_result_count: 4,
          unique_literature_count: 1,
          duplicate_result_count: 0,
          failed_source_count: 0,
          skipped_source_count: 0,
        },
    source_health_summary: isFailedRun
      ? {
          source_count: 1,
          failed_source_count: 1,
          error_codes: ['SEARCH_PROVIDER_FAILED'],
          failure_summary: 'Fixture search provider failed before returning usable literature.',
        }
      : {
          source_count: 1,
          warning_codes: [],
        },
    dedup_summary: {
      canonical_work_refs: [evidenceRef('literature_record', 'lit_001')],
    },
    evidence_map_input_refs: isFailedRun
      ? []
      : [
          evidenceRef('literature_record', 'lit_001'),
          evidenceRef('literature_source', 'source_001'),
          ...contentRefs,
        ],
    evidence_bindings: isFailedRun
      ? []
      : plan.coverage_row_intents.map((intent) => ({
          coverage_row_intent_id: intent.coverage_row_intent_id,
          literature_ref: evidenceRef('literature_record', 'lit_001'),
          source_refs: [
            evidenceRef('literature_source', 'source_001'),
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

async function createEvidenceMapFixture(
  checkpointControl?: Pick<TopicSelectionResearchCheckpointService, 'materializeEvidenceLandscapeCheckpoint'>,
) {
  const ctx = await createSearchRunFixture('succeeded', checkpointControl);
  const titleCardId = ctx.titleCard.title_card_id;
  const [supportRow, challengeRow, baselineRow, contextRow] = ctx.plan.coverage_row_intents;
  const map = await ctx.evidenceService.createEvidenceMapFromSearchRun({
    title_card_id: titleCardId,
    search_run_id: ctx.searchRun.search_run_id,
    evidence_units: [
      {
        client_unit_key: 'support',
        coverage_row_intent_id: supportRow?.coverage_row_intent_id,
        evidence_role: 'support',
        literature_ref: ref('literature_record', 'lit_001', titleCardId),
        source_refs: [ref('literature_source', 'source_001', titleCardId)],
        locator: locator('section', ref('fulltext_section', 'section_001', titleCardId), titleCardId),
        source_statement: 'Robust retrieval evidence remains brittle.',
        normalized_statement: 'Retrieval evidence has robustness gaps.',
      },
      {
        client_unit_key: 'challenge',
        coverage_row_intent_id: challengeRow?.coverage_row_intent_id,
        evidence_role: 'challenge',
        literature_ref: ref('literature_record', 'lit_001', titleCardId),
        source_refs: [ref('literature_source', 'source_001', titleCardId)],
        locator: locator('paragraph', ref('fulltext_paragraph', 'paragraph_001', titleCardId), titleCardId),
        source_statement: 'A counter example reports stable retrieval under curated sources.',
      },
      {
        client_unit_key: 'baseline',
        coverage_row_intent_id: baselineRow?.coverage_row_intent_id,
        evidence_role: 'baseline',
        literature_ref: ref('literature_record', 'lit_001', titleCardId),
        source_refs: [ref('literature_source', 'source_001', titleCardId)],
        locator: locator('anchor', ref('fulltext_anchor', 'anchor_001', titleCardId), titleCardId),
        source_statement: 'Table 1 reports baseline retrieval failures.',
      },
      {
        client_unit_key: 'context',
        coverage_row_intent_id: contextRow?.coverage_row_intent_id,
        evidence_role: 'context',
        literature_ref: ref('literature_record', 'lit_001', titleCardId),
        source_refs: [ref('literature_source', 'source_001', titleCardId)],
        locator: locator('manual', ref('manual_locator', 'manual_001', titleCardId), titleCardId),
        source_statement: 'The setting focuses on reviewer-aligned evidence workflows.',
      },
    ],
    conflict_sets: [
      {
        conflict_type: 'claim_conflict',
        severity: 'moderate',
        support_unit_keys: ['support'],
        challenge_unit_keys: ['challenge'],
        issue_codes: ['COUNTER_EVIDENCE_PRESENT'],
      },
    ],
    digest_payload: {
      view_only: true,
    },
    created_by: 'system',
  });
  return { ...ctx, evidenceMap: map.evidence_map, evidenceUnits: map.evidence_units };
}

test('EvidenceMap cannot borrow another run binding or erase an explicitly foreign admitted scope', async () => {
  const ctx = await createSearchRunFixture('succeeded', undefined, false);
  const titleCardId = ctx.titleCard.title_card_id;
  const literatureRef = ref('literature_record', 'lit_001', titleCardId);
  const foreignParagraphRef = ref('fulltext_paragraph', 'paragraph_001', 'another_title_card');
  const currentRun = await ctx.searchService.recordSearchRun({
    title_card_id: titleCardId,
    search_plan_id: ctx.plan.search_plan.search_plan_id,
    result_accounting: {
      total_result_count: 1, unique_literature_count: 1, duplicate_result_count: 0,
      failed_source_count: 0, skipped_source_count: 0,
    },
    source_health_summary: { source_count: 1 },
    dedup_summary: { canonical_work_refs: [literatureRef] },
    evidence_map_input_refs: [literatureRef, foreignParagraphRef],
    evidence_bindings: [{
      coverage_row_intent_id: ctx.plan.coverage_row_intents[0]!.coverage_row_intent_id,
      literature_ref: literatureRef,
      source_refs: [foreignParagraphRef],
      binding_kind: 'retrieval_hit',
    }],
  });
  for (const scope of [null, titleCardId, 'another_title_card']) {
    const paragraphRef = { ...foreignParagraphRef, title_card_id: scope };
    await assert.rejects(
      () => ctx.evidenceService.createEvidenceMapFromSearchRun({
        title_card_id: titleCardId,
        search_run_id: currentRun.search_run.search_run_id,
        evidence_units: [{
          literature_ref: literatureRef,
          source_refs: [paragraphRef],
          locator: {
            locator_type: 'paragraph', literature_ref: literatureRef,
            source_ref: paragraphRef, locator_ref: paragraphRef,
          },
          evidence_role: 'support',
          source_statement: 'Robust retrieval evidence remains brittle.',
        }],
      }),
      (error: unknown) => error instanceof AppError
        && error.errorCode === 'GATE_CONSTRAINT_FAILED'
        && error.details?.field === 'evidence_units[0].source_refs[0]',
    );
  }
  assert.deepEqual(await ctx.evidenceService.listEvidenceMapsByTitleCardId(titleCardId), []);
});

test('EvidenceUnit locator provenance keeps section, paragraph, anchor, and manual refs traceable', async () => {
  const ctx = await createEvidenceMapFixture();
  const units = await ctx.evidenceRepository.listEvidenceUnitsByEvidenceMapId(ctx.evidenceMap.evidence_map_id);

  assert.ok(units.some((unit) => unit.locator.section_ref?.ref_id === 'section_001'));
  assert.ok(units.some((unit) => unit.locator.paragraph_ref?.ref_id === 'paragraph_001'));
  assert.ok(units.some((unit) => unit.locator.anchor_ref?.ref_id === 'anchor_001'));
  assert.ok(units.some((unit) => unit.locator.manual_label === 'manual note from reviewer'));
  assert.ok(units.every((unit) => unit.literature_ref.ref_id === 'lit_001'));
});

test('LLM inference cannot be stored as source-claim authority', async () => {
  const ctx = await createSearchRunFixture();
  const titleCardId = ctx.titleCard.title_card_id;

  await assert.rejects(
    () => ctx.evidenceService.createEvidenceMapFromSearchRun({
      title_card_id: titleCardId,
      search_run_id: ctx.searchRun.search_run_id,
      evidence_units: [
        {
          evidence_role: 'support',
          literature_ref: ref('literature_record', 'lit_001', titleCardId),
          source_refs: [ref('literature_source', 'source_001', titleCardId)],
          locator: locator('section', ref('fulltext_section', 'section_001', titleCardId), titleCardId),
          source_attribution_kind: 'llm_inference',
          source_statement: 'The model inferred an unmet need from adjacent claims.',
        },
      ],
    }),
    (error: unknown) =>
      error instanceof AppError
      && error.statusCode === 409
      && error.errorCode === 'GATE_CONSTRAINT_FAILED',
  );
});
