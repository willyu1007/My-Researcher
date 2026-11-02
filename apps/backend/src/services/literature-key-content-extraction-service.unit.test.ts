import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { InMemoryLiteratureRepository } from '../repositories/in-memory-literature-repository.js';
import type { LiteratureRepository } from '../repositories/literature-repository.js';
import type {
  LiteratureContentProcessingSettingsService,
  OpenAIExtractionConfig,
} from './literature-content-processing-settings-service.js';
import { LiteratureKeyContentExtractionService } from './literature-key-content-extraction-service.js';

const CATEGORY_KEYS = [
  'research_problem',
  'contributions',
  'method',
  'datasets_and_benchmarks',
  'experiments',
  'key_findings',
  'limitations',
  'reproducibility',
  'related_work_positioning',
  'evidence_candidates',
  'figure_insights',
  'table_insights',
  'claim_evidence_map',
  'automation_signals',
] as const;

async function seedLiterature(repository: LiteratureRepository, literatureId: string): Promise<void> {
  const now = new Date().toISOString();
  await repository.createLiterature({
    id: literatureId,
    title: `Key Content ${literatureId}`,
    abstractText: 'The paper studies source-grounded literature processing.',
    keyContentDigest: 'Existing display digest.',
    authors: ['Grace Hopper'],
    year: 2026,
    doiNormalized: `10.1000/${literatureId.toLowerCase()}`,
    arxivId: null,
    normalizedTitle: `key content ${literatureId.toLowerCase()}`,
    titleAuthorsYearHash: `hash-${literatureId.toLowerCase()}`,
    rightsClass: 'OA',
    tags: [],
    activeEmbeddingVersionId: null,
    createdAt: now,
    updatedAt: now,
  });
}

async function seedSourceBundle(
  repository: LiteratureRepository,
  literatureId: string,
  options: { sectionCount?: number } = {},
): Promise<void> {
  const now = new Date().toISOString();
  const abstractText = 'The paper studies source-grounded literature processing.';
  const paragraphText = 'The method extracts claims with stable paragraph provenance and checks retrieval readiness.';
  const sectionCount = options.sectionCount ?? 1;
  const sections = Array.from({ length: sectionCount }, (_, index) => {
    const position = index + 1;
    return {
      id: `${literatureId}-section-row-${position}`,
      documentId: `${literatureId}-doc`,
      sectionId: `section-${String(position).padStart(4, '0')}`,
      title: position === 1 ? 'Method' : `Evaluation ${position}`,
      level: 1,
      orderIndex: index,
      startOffset: 0,
      endOffset: paragraphText.length,
      pageStart: null,
      pageEnd: null,
      checksum: sha256(`${paragraphText}:${position}`),
      createdAt: now,
      updatedAt: now,
    };
  });
  const paragraphs = sections.map((section, index) => {
    const position = index + 1;
    return {
      id: `${literatureId}-paragraph-row-${position}`,
      documentId: `${literatureId}-doc`,
      paragraphId: `para-${String(position).padStart(4, '0')}`,
      sectionId: section.sectionId,
      orderIndex: 0,
      text: `${paragraphText} Section ${position}.`,
      startOffset: 0,
      endOffset: paragraphText.length,
      pageNumber: null,
      checksum: sha256(`${paragraphText}:${position}`),
      confidence: 1,
      createdAt: now,
      updatedAt: now,
    };
  });
  await repository.upsertAbstractProfile({
    id: `${literatureId}-abstract`,
    literatureId,
    abstractText,
    abstractSource: 'metadata',
    sourceRef: { provider: 'manual' },
    checksum: sha256(abstractText),
    language: 'en',
    confidence: 0.95,
    reasonCodes: [],
    generated: false,
    createdAt: now,
    updatedAt: now,
  });
  await repository.upsertFulltextExtractionBundle({
    document: {
      id: `${literatureId}-doc`,
      literatureId,
      sourceAssetId: `${literatureId}-asset`,
      normalizedText: paragraphText,
      normalizedTextPath: null,
      normalizedTextChecksum: sha256(paragraphText),
      parserArtifactPath: null,
      parserArtifactMimeType: null,
      parserName: 'unit-test',
      parserVersion: '1',
      status: 'READY',
      diagnostics: [],
      createdAt: now,
      updatedAt: now,
    },
    sections,
    paragraphs,
    anchors: [
      {
        id: `${literatureId}-anchor-row`,
        documentId: `${literatureId}-doc`,
        anchorId: 'figure-0001',
        anchorType: 'figure',
        label: 'Figure 1',
        text: 'Pipeline overview',
        pageNumber: 1,
        bbox: null,
        targetRefs: [],
        metadata: {},
        checksum: sha256('Pipeline overview'),
        createdAt: now,
        updatedAt: now,
      },
    ],
  });
}

function createSettingsService(
  runtime: Partial<OpenAIExtractionConfig['runtime']> = {},
  profile: Pick<OpenAIExtractionConfig, 'provider' | 'model' | 'profileId'> = {
    provider: 'openai',
    model: 'gpt-6.1-sol',
    profileId: 'default',
  },
): LiteratureContentProcessingSettingsService {
  return {
    resolveOpenAIProviderApiKey: async () => 'sk-test',
    resolveDashScopeProviderApiKey: async () => 'dashscope-test',
    resolveExtractionConfig: async () => ({
      apiKey: 'sk-test',
      ...profile,
      runtime: {
        section_concurrency: 3,
        request_timeout_ms: 120_000,
        max_retries: 1,
        prompt_profile_id: 'literature_key_content_v2',
        diagnostic_policy: 'actionable_v1',
        ...runtime,
      },
    }),
  } as LiteratureContentProcessingSettingsService;
}

function mockResponses(payload: unknown): () => void {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })) as typeof fetch;
  return () => {
    globalThis.fetch = previousFetch;
  };
}

function buildOutputPayload(options: { sourceRefId?: string; sourceRefs?: unknown[]; blankIds?: boolean } = {}) {
  const sourceRefs = options.sourceRefs ?? [{ ref_type: 'paragraph', ref_id: options.sourceRefId ?? 'para-0001' }];
  const item = (id: string, type: string, statement: string) => ({
    id: options.blankIds ? '' : id,
    type,
    statement,
    details: `${statement} details.`,
    source_refs: sourceRefs,
    confidence: 0.9,
    evidence_strength: 'high',
    notes: null,
  });
  return {
    categories: {
      ...emptyCategories(),
      research_problem: [item('rp-1', 'problem', 'The work studies source-grounded processing.')],
      contributions: [item('contrib-1', 'contribution', 'It contributes a staged dossier pipeline.')],
      method: [item('method-1', 'method', 'The method validates paragraph source refs.')],
      key_findings: [item('finding-1', 'finding', 'Validated refs preserve provenance.')],
      evidence_candidates: [item('evidence-1', 'evidence', 'The paragraph supports retrieval readiness.')],
    },
    quality_report: {
      extraction_diagnostics: [] as Array<Record<string, unknown>>,
    },
    display_digest: 'Generated digest.',
  };
}

function emptyCategories(): Record<(typeof CATEGORY_KEYS)[number], unknown[]> {
  return Object.fromEntries(CATEGORY_KEYS.map((key) => [key, []])) as unknown as Record<(typeof CATEGORY_KEYS)[number], unknown[]>;
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

test('key-content extraction returns READY dossier with resolved source refs and preserved user edits', async () => {
  const repository = new InMemoryLiteratureRepository();
  const literatureId = 'KEY-READY-1';
  await seedLiterature(repository, literatureId);
  await seedSourceBundle(repository, literatureId);
  const now = new Date().toISOString();
  await repository.upsertPipelineArtifact({
    id: `${literatureId}-existing-dossier`,
    literatureId,
    stageCode: 'KEY_CONTENT_READY',
    artifactType: 'KEY_CONTENT_DOSSIER',
    payload: {
      categories: {
        ...emptyCategories(),
        limitations: [
          {
            id: 'user-limit-1',
            type: 'limitation',
            statement: 'User-confirmed limitation.',
            details: '',
            source_refs: [{ ref_type: 'manual', ref_id: 'note-1' }],
            confidence: 1,
            evidence_strength: 'medium',
            notes: null,
            provenance: 'user_edited',
          },
        ],
      },
    },
    payloadPath: null,
    checksum: 'existing',
    createdAt: now,
    updatedAt: now,
  });
  const literature = await repository.findLiteratureById(literatureId);
  assert.ok(literature);
  const restoreFetch = mockResponses({ output_text: JSON.stringify(buildOutputPayload()) });

  try {
    const result = await new LiteratureKeyContentExtractionService(repository, createSettingsService()).extract(literature);

    assert.equal(result.ready, true);
    assert.equal(result.readinessStatus, 'READY');
    assert.equal(result.displayDigest, 'Existing display digest.');
    const sourceRef = result.payload.categories.research_problem[0]?.source_refs[0];
    assert.equal(sourceRef?.ref_type, 'paragraph');
    assert.equal(sourceRef?.paragraph_id, 'para-0001');
    assert.equal(typeof sourceRef?.checksum, 'string');
    assert.equal(result.payload.categories.limitations.some((item) => item.id === 'user-limit-1' && item.provenance === 'user_edited'), true);
  } finally {
    restoreFetch();
  }
});

test('key-content extraction fails core items that cannot resolve source refs', async () => {
  const repository = new InMemoryLiteratureRepository();
  const literatureId = 'KEY-BAD-REF-1';
  await seedLiterature(repository, literatureId);
  await seedSourceBundle(repository, literatureId);
  const literature = await repository.findLiteratureById(literatureId);
  assert.ok(literature);
  const restoreFetch = mockResponses({ output_text: JSON.stringify(buildOutputPayload({ sourceRefId: 'missing-paragraph' })) });

  try {
    const result = await new LiteratureKeyContentExtractionService(repository, createSettingsService()).extract(literature);

    assert.equal(result.ready, false);
    assert.equal(result.reasonCode, 'KEY_CONTENT_VALIDATION_FAILED');
    assert.equal(result.diagnostics.some((item) => item.code === 'SOURCE_REF_UNRESOLVED'), true);
  } finally {
    restoreFetch();
  }
});
