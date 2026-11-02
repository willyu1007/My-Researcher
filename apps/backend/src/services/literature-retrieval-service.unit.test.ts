import assert from 'node:assert/strict';
import test from 'node:test';
import { InMemoryLiteratureRepository } from '../repositories/in-memory-literature-repository.js';
import type { LiteratureContentProcessingSettingsService } from './literature-content-processing-settings-service.js';
import { LiteratureRetrievalService } from './literature-retrieval-service.js';

async function seedLocalLiterature(
  repository: InMemoryLiteratureRepository,
  input: {
    literatureId: string;
    title: string;
    chunkText: string;
    versionId: string;
    chunkType?: string;
    profileId?: 'default' | 'economy';
    model?: string;
    dimension?: number;
    vector?: number[];
    authors?: string[];
    year?: number | null;
    doiNormalized?: string | null;
    arxivId?: string | null;
    titleAuthorsYearHash?: string | null;
  },
): Promise<void> {
  const now = new Date().toISOString();
  await repository.createLiterature({
    id: input.literatureId,
    title: input.title,
    abstractText: null,
    keyContentDigest: null,
    authors: input.authors ?? ['Tester'],
    year: input.year === undefined ? 2025 : input.year,
    doiNormalized: input.doiNormalized === undefined ? `10.1000/${input.literatureId.toLowerCase()}` : input.doiNormalized,
    arxivId: input.arxivId === undefined ? null : input.arxivId,
    normalizedTitle: input.title.toLowerCase(),
    titleAuthorsYearHash: input.titleAuthorsYearHash === undefined ? `hash-${input.literatureId}` : input.titleAuthorsYearHash,
    rightsClass: 'OA',
    tags: [],
    activeEmbeddingVersionId: input.versionId,
    createdAt: now,
    updatedAt: now,
  });

  await repository.createEmbeddingVersion({
    id: input.versionId,
    literatureId: input.literatureId,
    versionNo: 1,
    status: 'INDEXED',
    profileId: input.profileId ?? 'default',
    provider: 'openai',
    model: input.model ?? 'text-embedding-3-large',
    dimension: input.dimension ?? 3,
    chunkCount: 1,
    vectorCount: 1,
    tokenCount: 0,
    inputChecksum: 'input-checksum',
    chunkArtifactChecksum: 'chunk-checksum',
    embeddingArtifactChecksum: 'embedding-checksum',
    indexArtifactChecksum: 'index-checksum',
    indexedAt: now,
    activatedAt: now,
    createdAt: now,
    updatedAt: now,
  });

  await repository.createEmbeddingChunks([
    {
      id: `${input.versionId}-chunk-1`,
      embeddingVersionId: input.versionId,
      literatureId: input.literatureId,
      chunkId: 'chunk-0001',
      chunkIndex: 0,
      text: input.chunkText,
      startOffset: 0,
      endOffset: input.chunkText.length,
      chunkType: input.chunkType ?? 'fulltext_paragraph',
      sourceRefs: [{ ref_type: 'paragraph', ref_id: 'para-1' }],
      metadata: { origin_stage: 'FULLTEXT_PREPROCESSED' },
      contentChecksum: 'content-checksum',
      createdAt: now,
      updatedAt: now,
    },
  ]);
  await repository.writeEmbeddingRetrievalVectors([{
    embeddingChunkId: `${input.versionId}-chunk-1`,
    normalizedVector: normalizeTestVector(input.vector ?? [0.1, 0.2, 0.3]),
    updatedAt: now,
  }]);

  await repository.upsertPipelineState({
    id: `${input.literatureId}-pipeline-state`,
    literatureId: input.literatureId,
    citationComplete: true,
    abstractReady: true,
    keyContentReady: true,
    dedupStatus: 'unique',
    updatedAt: now,
  });

  await repository.upsertQualityAssessment({
    id: `${input.literatureId}-quality`,
    literatureId: input.literatureId,
    qualityStatus: 'high_confidence',
    qualityScore: 100,
    qualityComponents: { test_fixture: true },
    blockerCodes: [],
    source: 'test_fixture',
    assessedAt: now,
    createdAt: now,
    updatedAt: now,
  });
}

function createEmbeddingSettingsService(): LiteratureContentProcessingSettingsService {
  return {
    resolveOpenAIProviderApiKey: async () => 'sk-test',
    resolveActiveEmbeddingProfile: async () => ({
      profileId: 'default',
      provider: 'openai',
      model: 'text-embedding-3-large',
      dimensions: 3,
    }),
    resolveOpenAIEmbeddingConfig: async () => ({
      apiKey: 'sk-test',
      profileId: 'default',
      model: 'text-embedding-3-large',
      dimensions: 3,
    }),
  } as LiteratureContentProcessingSettingsService;
}

function createRetrievalService(repository: InMemoryLiteratureRepository): LiteratureRetrievalService {
  return new LiteratureRetrievalService(repository, createEmbeddingSettingsService());
}

async function withEmbeddingFetch<T>(
  vector: number[],
  callback: () => Promise<T>,
): Promise<T> {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({
    data: [{ embedding: vector }],
    usage: { prompt_tokens: 2, total_tokens: 2 },
  }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })) as typeof fetch;
  try {
    return await callback();
  } finally {
    globalThis.fetch = previousFetch;
  }
}

function normalizeTestVector(vector: number[]): number[] {
  const magnitude = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return magnitude === 0 ? vector : vector.map((value) => value / magnitude);
}

async function retrieveWithTestEmbedding(
  service: LiteratureRetrievalService,
  request: Parameters<LiteratureRetrievalService['retrieve']>[0],
  vector: number[] = [1, 0, 0],
): Promise<Awaited<ReturnType<LiteratureRetrievalService['retrieve']>>> {
  return withEmbeddingFetch(vector, () => service.retrieve(request));
}

test('retrieve deduplicates split records by canonical work identity before applying top-k', async () => {
  const repository = new InMemoryLiteratureRepository();
  const service = createRetrievalService(repository);

  await seedLocalLiterature(repository, {
    literatureId: 'LIT-RET-DUP-DOI',
    title: 'Canonical Duplicate Work',
    versionId: 'EV-RET-DUP-DOI',
    chunkText: 'canonical duplicate evidence from doi record',
    authors: ['Ada Lovelace'],
    year: 2026,
    doiNormalized: '10.1000/canonical-duplicate',
    arxivId: null,
    titleAuthorsYearHash: null,
  });
  await seedLocalLiterature(repository, {
    literatureId: 'LIT-RET-DUP-ARXIV',
    title: 'Canonical Duplicate Work',
    versionId: 'EV-RET-DUP-ARXIV',
    chunkText: 'canonical duplicate evidence from arxiv record with extra evidence',
    authors: ['Ada Lovelace'],
    year: 2026,
    doiNormalized: null,
    arxivId: '2601.00001',
    titleAuthorsYearHash: null,
  });
  await seedLocalLiterature(repository, {
    literatureId: 'LIT-RET-DUP-HISTORICAL',
    title: 'Canonical Duplicate Work',
    versionId: 'EV-RET-DUP-HISTORICAL',
    chunkText: 'canonical duplicate evidence from a historical split record with the strongest lexical match',
    authors: ['Ada Lovelace'],
    year: 2026,
    doiNormalized: null,
    arxivId: null,
    titleAuthorsYearHash: null,
  });
  await seedLocalLiterature(repository, {
    literatureId: 'LIT-RET-UNIQUE',
    title: 'Unique Neighbor Work',
    versionId: 'EV-RET-UNIQUE',
    chunkText: 'canonical duplicate evidence from a separate comparison work',
    authors: ['Grace Hopper'],
    year: 2026,
    doiNormalized: '10.1000/unique-neighbor',
    arxivId: null,
    titleAuthorsYearHash: null,
  });

  const response = await retrieveWithTestEmbedding(service, {
    query: 'canonical duplicate evidence',
    top_k: 5,
  });

  assert.equal(response.items.length, 2);
  assert.equal(
    response.items.filter((item) => item.title === 'Canonical Duplicate Work').length,
    1,
  );
  assert.equal(
    response.items.find((item) => item.title === 'Canonical Duplicate Work')?.canonical_work_key,
    'doi:10.1000/canonical-duplicate',
  );
  assert.equal(
    response.items.find((item) => item.title === 'Canonical Duplicate Work')?.literature_id,
    'LIT-RET-DUP-DOI',
  );
  assert.equal(response.items.some((item) => item.literature_id === 'LIT-RET-DUP-HISTORICAL'), false);
  assert.equal(response.items.some((item) => item.literature_id === 'LIT-RET-UNIQUE'), true);
});

test('retrieve excludes stale indexes by default and can include them for diagnostics', async () => {
  const repository = new InMemoryLiteratureRepository();
  const service = createRetrievalService(repository);
  const now = new Date().toISOString();

  await seedLocalLiterature(repository, {
    literatureId: 'LIT-RET-STALE',
    title: 'Writing Evidence Candidate',
    versionId: 'EV-RET-STALE',
    chunkText: 'writing evidence claim paragraph with grounded provenance',
    chunkType: 'evidence',
  });
  await repository.upsertPipelineStageState({
    id: 'LIT-RET-STALE-indexed-state',
    literatureId: 'LIT-RET-STALE',
    stageCode: 'INDEXED',
    status: 'STALE',
    lastRunId: null,
    detail: {
      reason_code: 'PROFILE_CHANGED',
      reason_message: 'Embedding profile changed after the active index was built.',
    },
    updatedAt: now,
  });

  const defaultResponse = await retrieveWithTestEmbedding(service, {
    query: 'writing evidence claim',
    profile: 'writing_evidence',
    top_k: 1,
  });

  assert.equal(defaultResponse.meta.profile, 'writing_evidence');
  assert.equal(defaultResponse.meta.freshness_warnings.length, 1);
  assert.equal(defaultResponse.items.length, 0);

  const response = await retrieveWithTestEmbedding(service, {
    query: 'writing evidence claim',
    profile: 'writing_evidence',
    top_k: 1,
    include_stale: true,
  });

  assert.equal(response.meta.profile, 'writing_evidence');
  assert.equal(response.meta.freshness_warnings.length, 1);
  assert.equal(response.meta.freshness_warnings[0]?.reason_code, 'PROFILE_CHANGED');
  assert.equal(response.items[0]?.retrieval_profile, 'writing_evidence');
  assert.equal(response.items[0]?.is_stale, true);
  assert.deepEqual(response.items[0]?.warnings, ['Embedding profile changed after the active index was built.']);
  assert.equal(response.items[0]?.evidence_chunks[0]?.chunk_type, 'evidence');
  assert.equal(response.items[0]?.evidence_chunks[0]?.score_breakdown.profile_boost, 0.16);
});

test('retrieve fails instead of falling back to JSONB when pgvector candidate selection fails', async () => {
  const repository = new InMemoryLiteratureRepository();
  repository.listEmbeddingVectorCandidates = async () => {
    throw new Error('pgvector candidate query failed');
  };
  repository.listEmbeddingChunksByEmbeddingVersionIds = async () => {
    throw new Error('legacy JSONB fallback must not run');
  };
  const service = createRetrievalService(repository);

  await seedLocalLiterature(repository, {
    literatureId: 'LIT-RET-NO-FALLBACK',
    title: 'No Fallback Candidate',
    versionId: 'EV-RET-NO-FALLBACK',
    chunkText: 'pgvector failure should not fallback to jsonb',
    vector: [1, 0, 0],
  });

  await assert.rejects(() => retrieveWithTestEmbedding(service, {
    query: 'pgvector failure',
    top_k: 5,
  }), /pgvector candidate query failed/);
});
