import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import type { RightsClass } from '@paper-engineering-assistant/shared/research-lifecycle/literature-contracts';
import { InMemoryLiteratureRepository } from '../repositories/in-memory-literature-repository.js';
import type { LiteratureRepository } from '../repositories/literature-repository.js';
import { AppError } from '../errors/app-error.js';
import type { LiteratureContentProcessingSettingsService } from './literature-content-processing-settings-service.js';
import { LiteratureFlowArtifactRuntime } from './literature-flow/literature-flow-artifact-runtime.js';
import { LiteratureFlowService, PIPELINE_STAGE_CODES } from './literature-flow-service.js';

const tempDirs = new Set<string>();

after(async () => {
  await Promise.all([...tempDirs].map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function seedLiterature(
  repository: LiteratureRepository,
  literatureId: string,
  rightsClass: RightsClass,
  options: {
    abstractText?: string | null;
    keyContentDigest?: string | null;
    fulltextText?: string;
    fulltextExtension?: '.txt' | '.md' | '.pdf';
  } = {},
): Promise<void> {
  const now = new Date().toISOString();
  await repository.createLiterature({
    id: literatureId,
    title: `Pipeline ${literatureId}`,
    abstractText: options.abstractText ?? null,
    keyContentDigest: options.keyContentDigest ?? null,
    authors: ['Ada Lovelace'],
    year: 2025,
    doiNormalized: `10.1000/${literatureId.toLowerCase()}`,
    arxivId: null,
    normalizedTitle: `pipeline ${literatureId.toLowerCase()}`,
    titleAuthorsYearHash: `hash-${literatureId.toLowerCase()}`,
    rightsClass,
    tags: ['pipeline-test'],
    activeEmbeddingVersionId: null,
    createdAt: now,
    updatedAt: now,
  });

  await repository.upsertLiteratureSource({
    id: `${literatureId}-source`,
    literatureId,
    provider: 'manual',
    sourceItemId: `${literatureId}-source-item`,
    sourceUrl: `https://example.test/${literatureId.toLowerCase()}`,
    rawPayload: {},
    fetchedAt: now,
  });

  if (options.fulltextText !== undefined) {
    await seedRawFulltextAsset(repository, literatureId, options.fulltextText, options.fulltextExtension ?? '.txt');
  }
}

async function seedRawFulltextAsset(
  repository: LiteratureRepository,
  literatureId: string,
  text: string,
  extension: '.txt' | '.md' | '.pdf' = '.txt',
): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pea-lit-fulltext-'));
  tempDirs.add(dir);
  const localPath = path.join(dir, `paper${extension}`);
  await fs.writeFile(localPath, text, 'utf8');
  const checksum = crypto.createHash('sha256').update(text).digest('hex');
  const now = new Date().toISOString();
  await repository.upsertContentAsset({
    id: `${literatureId}-asset-${Date.now()}`,
    literatureId,
    assetKind: 'raw_fulltext',
    sourceKind: 'local_path',
    localPath,
    checksum,
    mimeType: extension === '.md' ? 'text/markdown' : extension === '.pdf' ? 'application/pdf' : 'text/plain',
    byteSize: Buffer.byteLength(text),
    rightsClass: 'OA',
    status: 'registered',
    metadata: {},
    createdAt: now,
    updatedAt: now,
  });
  return localPath;
}

async function waitForTerminalRun(repository: LiteratureRepository, runId: string) {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const run = await repository.findPipelineRunById(runId);
    if (!run) {
      throw new Error(`Pipeline run ${runId} not found.`);
    }
    if (run.status === 'SUCCESS' || run.status === 'FAILED' || run.status === 'PARTIAL' || run.status === 'SKIPPED') {
      return run;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }

  throw new Error(`Timed out waiting for run ${runId}.`);
}

function createMockSettingsService(
  options: { grobidEndpointUrl?: string } = {},
): LiteratureContentProcessingSettingsService {
  const root = path.join(os.tmpdir(), `pea-lit-content-processing-${crypto.randomUUID()}`);
  tempDirs.add(root);
  return {
    resolveStorageRoot: async (key: string) => {
      const directory = path.join(root, String(key));
      await fs.mkdir(directory, { recursive: true });
      return directory;
    },
    resolveGrobidEndpointUrl: async () => options.grobidEndpointUrl ?? 'http://localhost:8070',
    resolveOpenAIProviderApiKey: async () => 'sk-test',
    resolveExtractionConfig: async () => ({
      apiKey: 'sk-test',
      provider: 'openai',
      model: 'gpt-6.1-sol',
      profileId: 'default',
      runtime: {
        preferred_key_content_method: 'llm_gateway',
        section_concurrency: 3,
        request_timeout_ms: 120_000,
        max_retries: 1,
        prompt_profile_id: 'literature_key_content_v2',
        diagnostic_policy: 'actionable_v1',
      },
    }),
    resolveOpenAIEmbeddingConfig: async () => ({
      apiKey: 'sk-test',
      profileId: 'default',
      model: 'text-embedding-3-large',
      dimensions: 3,
    }),
    resolveActiveEmbeddingProfile: async () => ({
      profileId: 'default',
      provider: 'openai',
      model: 'text-embedding-3-large',
      dimensions: 3,
    }),
    resolvePreferredKeyContentMethod: async () => 'llm_gateway',
  } as LiteratureContentProcessingSettingsService;
}

function mockOpenAIContentProcessing(): () => void {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    if (url.endsWith('/v1/responses')) {
      return new Response(JSON.stringify({
        output_text: JSON.stringify(buildMockDossierPayload()),
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.endsWith('/v1/embeddings')) {
      const rawInput = body.input;
      const inputs = Array.isArray(rawInput) ? rawInput : [rawInput];
      return new Response(JSON.stringify({
        data: inputs.map((_item, index) => ({
          index,
          embedding: [0.1 + index / 100, 0.2, 0.3],
        })),
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  return () => {
    globalThis.fetch = previousFetch;
  };
}

function buildMockDossierPayload() {
  const item = (id: string, type: string, statement: string) => ({
    id,
    type,
    statement,
    details: `${statement} details.`,
    source_refs: [{ ref_type: 'paragraph', ref_id: 'para-0001' }],
    confidence: 0.9,
    evidence_strength: 'high',
    notes: null,
  });
  return {
    categories: {
      research_problem: [item('rp-1', 'problem', 'The paper studies retrieval evidence workflows.')],
      contributions: [item('contrib-1', 'contribution', 'The paper contributes a source-grounded pipeline.')],
      method: [item('method-1', 'method', 'The method uses staged processing.')],
      datasets_and_benchmarks: [],
      experiments: [],
      key_findings: [item('finding-1', 'finding', 'The pipeline preserves provenance.')],
      limitations: [],
      reproducibility: [item('repro-1', 'reproducibility', 'The fixture includes reproducible anchors.')],
      related_work_positioning: [],
      evidence_candidates: [item('evidence-1', 'evidence', 'Paragraph evidence supports the claim.')],
      figure_insights: [],
      table_insights: [],
      claim_evidence_map: [item('claim-map-1', 'claim_evidence', 'The claim maps to paragraph evidence.')],
      automation_signals: [item('signal-1', 'automation', 'Useful for retrieval automation.')],
    },
    quality_report: {
      extraction_diagnostics: [],
    },
    display_digest: 'Source-grounded pipeline dossier.',
  };
}

function buildCuratedDossierPayload(paragraphId: string, documentChecksum: string) {
  const ref = { ref_type: 'paragraph' as const, ref_id: paragraphId };
  const item = (id: string, type: string, statement: string) => ({
    id,
    type,
    statement,
    details: `${statement} details.`,
    source_refs: [ref],
    confidence: 0.95,
    evidence_strength: 'high' as const,
    notes: null,
    provenance: 'model_generated' as const,
  });
  return {
    schema_version: 'key_content.v1' as const,
    extraction_profile: 'paper_semantic_dossier.v1' as const,
    readiness_status: 'READY' as const,
    input_refs: {
      fulltext_checksum: documentChecksum,
    },
    categories: {
      research_problem: [item('curated-rp-1', 'problem', 'The paper needs curated evidence extraction.')],
      contributions: [item('curated-contrib-1', 'contribution', 'The curated path imports source-grounded dossiers.')],
      method: [item('curated-method-1', 'method', 'The method validates source refs before import.')],
      datasets_and_benchmarks: [],
      experiments: [],
      key_findings: [item('curated-finding-1', 'finding', 'Curated import reaches KEY_CONTENT_READY without provider calls.')],
      limitations: [],
      reproducibility: [],
      related_work_positioning: [],
      evidence_candidates: [item('curated-evidence-1', 'evidence', 'The paragraph source ref grounds the dossier.')],
      figure_insights: [],
      table_insights: [],
      claim_evidence_map: [],
      automation_signals: [],
    },
    quality_report: {
      completeness_score: 0.357,
      confidence: 0.95,
      blockers: [],
      warnings: [],
      conflicts: [],
      extraction_diagnostics: [],
    },
    display_digest: 'Curated source-grounded key-content dossier.',
    generated_at: '2026-05-10T00:00:00.000Z',
  };
}

test('literature flow executes all seven stages and persists stage artifacts', async () => {
  const repository = new InMemoryLiteratureRepository();
  const service = new LiteratureFlowService(repository, createMockSettingsService());
  const restoreFetch = mockOpenAIContentProcessing();
  await seedLiterature(repository, 'LIT-FLOW-1', 'OA', {
    abstractText: 'Trusted abstract for pipeline execution.',
    keyContentDigest: 'Trusted key content digest for pipeline execution.',
    fulltextText: '# Abstract\n\nTrusted abstract for pipeline execution.\n\n# Method\n\nFulltext evidence for pipeline execution.',
  });

  try {
    const run = await service.triggerContentProcessingRun('LIT-FLOW-1', [...PIPELINE_STAGE_CODES]);

    const terminal = await waitForTerminalRun(repository, run.run_id);
    assert.equal(terminal.status, 'SUCCESS');
  } finally {
    restoreFetch();
  }

  const stageStates = await repository.listPipelineStageStatesByLiteratureId('LIT-FLOW-1');
  const statusMap = new Map(stageStates.map((item) => [item.stageCode, item.status]));
  for (const stageCode of PIPELINE_STAGE_CODES) {
    assert.equal(statusMap.get(stageCode), 'SUCCEEDED');
  }

  const artifacts = await repository.listPipelineArtifactsByLiteratureId('LIT-FLOW-1');
  const artifactTypes = artifacts.map((item) => item.artifactType).sort();
  assert.deepEqual(artifactTypes, ['CHUNKS', 'EMBEDDINGS', 'KEY_CONTENT_DOSSIER', 'LOCAL_INDEX', 'PREPROCESSED_TEXT']);

  const versions = await repository.listEmbeddingVersionsByLiteratureIds(['LIT-FLOW-1']);
  assert.equal(versions.length, 1);
  assert.equal(versions[0]?.versionNo, 1);
  assert.equal(versions[0]?.status, 'INDEXED');

  const literature = await repository.findLiteratureById('LIT-FLOW-1');
  assert.ok(literature);
  assert.equal(literature.activeEmbeddingVersionId, versions[0]?.id ?? null);

  const activeChunkRows = await repository.listEmbeddingChunksByEmbeddingVersionId(versions[0]!.id);
  assert.equal(activeChunkRows.length > 0, true);
  assert.equal(activeChunkRows.some((row) => row.chunkType === 'evidence'), true);
  // T-130 W-09 (D9): token-index writes stopped — activation leaves the deprecated table empty.
  const activeTokenRows = await repository.listEmbeddingTokenIndexesByEmbeddingVersionId(versions[0]!.id);
  assert.equal(activeTokenRows.length, 0);
});

test('literature flow blocks deep stages for RESTRICTED rights class', async () => {
  const repository = new InMemoryLiteratureRepository();
  const service = new LiteratureFlowService(repository);
  await seedLiterature(repository, 'LIT-FLOW-RESTRICTED', 'RESTRICTED', {
    abstractText: 'Trusted abstract for restricted rights gate.',
    keyContentDigest: 'Trusted key content digest for restricted rights gate.',
  });

  const run = await service.triggerContentProcessingRun('LIT-FLOW-RESTRICTED', [...PIPELINE_STAGE_CODES]);

  const terminal = await waitForTerminalRun(repository, run.run_id);
  assert.equal(terminal.status, 'PARTIAL');
  assert.equal(terminal.errorCode, 'RIGHTS_RESTRICTED');

  const stageStates = await repository.listPipelineStageStatesByLiteratureId('LIT-FLOW-RESTRICTED');
  const fulltext = stageStates.find((item) => item.stageCode === 'FULLTEXT_PREPROCESSED');
  assert.equal(fulltext?.status, 'BLOCKED');
});

test('literature flow rejects curated key-content dossier with unresolved source refs', async () => {
  const repository = new InMemoryLiteratureRepository();
  const service = new LiteratureFlowService(repository, createMockSettingsService());
  await seedLiterature(repository, 'LIT-FLOW-CURATED-BAD-REF', 'OA', {
    abstractText: 'Trusted abstract for curated key-content validation.',
    fulltextText: '# Method\n\nCurated paragraph evidence for validation.',
  });
  const prepRun = await service.triggerContentProcessingRun('LIT-FLOW-CURATED-BAD-REF', ['ABSTRACT_READY', 'FULLTEXT_PREPROCESSED']);
  assert.equal((await waitForTerminalRun(repository, prepRun.run_id)).status, 'SUCCESS');
  const bundle = await service.getKeyContentCurationBundle('LIT-FLOW-CURATED-BAD-REF');
  const dossier = buildCuratedDossierPayload('missing-paragraph', bundle.document.normalized_text_checksum);

  await assert.rejects(
    service.importKeyContentDossier('LIT-FLOW-CURATED-BAD-REF', {
      curation_source: 'codex_curated',
      expected_publication_revision: bundle.document.publication_revision,
      dossier,
    }),
    (error) => error instanceof AppError
      && error.statusCode === 400
      && error.errorCode === 'INVALID_PAYLOAD'
      && Array.isArray(error.details?.issues),
  );
});

test('literature flow blocks embedding activation when native vector coverage is incomplete', async () => {
  class IncompleteNativeCoverageRepository extends InMemoryLiteratureRepository {
    forceMissingCoverage = false;

    override async summarizeEmbeddingRetrievalVectorCoverage(
      query: Parameters<InMemoryLiteratureRepository['summarizeEmbeddingRetrievalVectorCoverage']>[0],
    ) {
      const coverage = await super.summarizeEmbeddingRetrievalVectorCoverage(query);
      if (!this.forceMissingCoverage) {
        return coverage;
      }
      return {
        ...coverage,
        nativeVectorCount: 0,
        missingNativeVectorCount: coverage.chunkCount,
        coverageRatio: 0,
        byVersion: coverage.byVersion.map((row) => ({
          ...row,
          nativeVectorCount: 0,
          missingNativeVectorCount: row.chunkCount,
        })),
      };
    }
  }

  const repository = new IncompleteNativeCoverageRepository();
  const service = new LiteratureFlowService(repository, createMockSettingsService());
  const restoreFetch = mockOpenAIContentProcessing();
  await seedLiterature(repository, 'LIT-FLOW-NATIVE-GUARD', 'OA', {
    abstractText: 'Trusted abstract for native vector activation guard.',
    keyContentDigest: 'Trusted key content digest for native vector activation guard.',
    fulltextText: 'Initial fulltext evidence for native vector activation guard.',
  });

  try {
    const firstRun = await service.triggerContentProcessingRun('LIT-FLOW-NATIVE-GUARD', ['ABSTRACT_READY', 'FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY', 'CHUNKED', 'EMBEDDED', 'INDEXED']);
    const firstTerminal = await waitForTerminalRun(repository, firstRun.run_id);
    assert.equal(firstTerminal.status, 'SUCCESS');

    const literatureAfterFirst = await repository.findLiteratureById('LIT-FLOW-NATIVE-GUARD');
    assert.ok(literatureAfterFirst?.activeEmbeddingVersionId);
    const activeVersionBeforeFailure = literatureAfterFirst.activeEmbeddingVersionId;

    await new Promise((resolve) => setTimeout(resolve, 5));
    await seedRawFulltextAsset(
      repository,
      'LIT-FLOW-NATIVE-GUARD',
      'Changed fulltext evidence that should be blocked before active pointer update.',
    );

    repository.forceMissingCoverage = true;
    const failedRun = await service.triggerContentProcessingRun('LIT-FLOW-NATIVE-GUARD', ['FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY', 'CHUNKED', 'EMBEDDED', 'INDEXED']);
    const failedTerminal = await waitForTerminalRun(repository, failedRun.run_id);
    assert.equal(failedTerminal.status, 'PARTIAL');

    const literatureAfterFailure = await repository.findLiteratureById('LIT-FLOW-NATIVE-GUARD');
    assert.equal(literatureAfterFailure?.activeEmbeddingVersionId, activeVersionBeforeFailure);
  } finally {
    restoreFetch();
  }
});

test('literature flow keeps active embedding version unchanged when INDEXED stage fails', async () => {
  // T-130 W-09 (D9): token-index writes are gone, so the mid-INDEXED failure is injected at the
  // version activation patch instead — same intent: INDEXED fails after EMBEDDED, pointer must hold.
  class FailingIndexActivationRepository extends InMemoryLiteratureRepository {
    failTokenWrite = false;

    override async updateEmbeddingVersion(
      embeddingVersionId: string,
      patch: Parameters<InMemoryLiteratureRepository['updateEmbeddingVersion']>[1],
      options?: Parameters<InMemoryLiteratureRepository['updateEmbeddingVersion']>[2],
    ) {
      if (this.failTokenWrite && patch.status === 'INDEXED') {
        throw new Error('index activation write failed');
      }
      return super.updateEmbeddingVersion(embeddingVersionId, patch, options);
    }
  }

  const repository = new FailingIndexActivationRepository();
  const service = new LiteratureFlowService(repository, createMockSettingsService());
  const restoreFetch = mockOpenAIContentProcessing();
  await seedLiterature(repository, 'LIT-FLOW-ACTIVE-GUARD', 'OA', {
    abstractText: 'Trusted abstract for active version guard.',
    keyContentDigest: 'Trusted key content digest for active version guard.',
    fulltextText: 'Fulltext evidence for active version guard.',
  });

  try {
    const firstRun = await service.triggerContentProcessingRun('LIT-FLOW-ACTIVE-GUARD', ['ABSTRACT_READY', 'FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY', 'CHUNKED', 'EMBEDDED', 'INDEXED']);
    const firstTerminal = await waitForTerminalRun(repository, firstRun.run_id);
    assert.equal(firstTerminal.status, 'SUCCESS');

    const literatureAfterFirst = await repository.findLiteratureById('LIT-FLOW-ACTIVE-GUARD');
    assert.ok(literatureAfterFirst?.activeEmbeddingVersionId);
    const activeVersionBeforeFailure = literatureAfterFirst.activeEmbeddingVersionId;

    repository.failTokenWrite = true;
    const failedRun = await service.triggerContentProcessingRun('LIT-FLOW-ACTIVE-GUARD', ['FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY', 'CHUNKED', 'EMBEDDED', 'INDEXED']);
    const failedTerminal = await waitForTerminalRun(repository, failedRun.run_id);
    assert.equal(failedTerminal.status, 'PARTIAL');

    const literatureAfterFailure = await repository.findLiteratureById('LIT-FLOW-ACTIVE-GUARD');
    assert.equal(literatureAfterFailure?.activeEmbeddingVersionId, activeVersionBeforeFailure);
  } finally {
    restoreFetch();
  }
});

test('literature flow resolves ABSTRACT_READY from attached fulltext with a single fulltext preprocess parse when FULLTEXT_PREPROCESSED is requested', async () => {
  const repository = new InMemoryLiteratureRepository();
  const service = new LiteratureFlowService(repository, createMockSettingsService());
  await seedLiterature(repository, 'LIT-FLOW-PDF-ABSTRACT', 'OA', {
    abstractText: null,
    keyContentDigest: null,
    fulltextText: '# Abstract\n\nExtracted abstract solely from attached local fulltext document.\n\n# Method\n\nDetailed experimental pipeline.',
  });

  const origEnsure = LiteratureFlowArtifactRuntime.prototype.ensureFulltextPreprocessed;
  let preprocessCalls = 0;
  LiteratureFlowArtifactRuntime.prototype.ensureFulltextPreprocessed = async function (
    ...args: Parameters<typeof origEnsure>
  ) {
    preprocessCalls += 1;
    return origEnsure.apply(this, args);
  };

  try {
    const run = await service.triggerContentProcessingRun('LIT-FLOW-PDF-ABSTRACT', [
      'ABSTRACT_READY',
      'FULLTEXT_PREPROCESSED',
    ]);
    const terminal = await waitForTerminalRun(repository, run.run_id);
    assert.equal(terminal.status, 'SUCCESS');
    assert.equal(preprocessCalls, 1);

    const stageStates = await repository.listPipelineStageStatesByLiteratureId('LIT-FLOW-PDF-ABSTRACT');
    const statusMap = new Map(stageStates.map((item) => [item.stageCode, item.status]));
    assert.equal(statusMap.get('ABSTRACT_READY'), 'SUCCEEDED');
    assert.equal(statusMap.get('FULLTEXT_PREPROCESSED'), 'SUCCEEDED');
    assert.notEqual(statusMap.get('KEY_CONTENT_READY'), 'SUCCEEDED');
    assert.notEqual(statusMap.get('INDEXED'), 'SUCCEEDED');

    const abstractProfile = await repository.findAbstractProfileByLiteratureId('LIT-FLOW-PDF-ABSTRACT');
    assert.equal(abstractProfile?.abstractSource, 'parsed_fulltext');
    assert.ok(abstractProfile?.abstractText?.includes('Extracted abstract solely'));
  } finally {
    LiteratureFlowArtifactRuntime.prototype.ensureFulltextPreprocessed = origEnsure;
  }
});

test('R11-P2-1: key-content curation refuses STALE FULLTEXT_PREPROCESSED and superseded PDF generations until reprocessed', async () => {
  const repository = new InMemoryLiteratureRepository();
  const service = new LiteratureFlowService(repository, createMockSettingsService());
  const litId = 'LIT-FLOW-R11-CURATION-GEN';
  await seedLiterature(repository, litId, 'OA', {
    abstractText: 'Trusted abstract for curation lineage check.',
    fulltextText: '# Intro\n\nOriginal PDF generation paragraph.',
  });
  const prepRun = await service.triggerContentProcessingRun(litId, ['ABSTRACT_READY', 'FULLTEXT_PREPROCESSED']);
  assert.equal((await waitForTerminalRun(repository, prepRun.run_id)).status, 'SUCCESS');

  // Freshly processed current generation succeeds
  const initialBundle = await service.getKeyContentCurationBundle(litId);
  assert.ok(initialBundle.document.id);

  // 1. If FULLTEXT_PREPROCESSED is marked STALE (e.g. migration or reattach), curation must reject
  await service.markStagesStale({
    literatureId: litId,
    stages: ['FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY', 'CHUNKED', 'EMBEDDED', 'INDEXED'],
    reasonCode: 'RAW_FULLTEXT_ASSET_CHANGED',
    reasonMessage: 'New PDF attached.',
  });
  await assert.rejects(
    () => service.getKeyContentCurationBundle(litId),
    (err: unknown) => err instanceof AppError && err.statusCode === 409,
  );

  // 2. Even if stage status were SUCCEEDED, registering a newer raw_fulltext asset generation
  // invalidates the previous document in loadLatestReadyFulltextBundle until reprocessed!
  const nowIso = new Date().toISOString();
  await repository.upsertPipelineStageState({
    id: 'st_r11_force_ok',
    literatureId: litId,
    stageCode: 'FULLTEXT_PREPROCESSED',
    status: 'SUCCEEDED',
    lastRunId: prepRun.run_id,
    detail: {},
    updatedAt: nowIso,
  });
  await repository.upsertContentAsset({
    id: 'asset_r11_v2',
    literatureId: litId,
    assetKind: 'raw_fulltext',
    sourceKind: 'local_path',
    localPath: '/tmp/nonexistent-v2.pdf',
    checksum: 'sha256_v2_new_generation',
    mimeType: 'application/pdf',
    byteSize: 128,
    rightsClass: 'OA',
    status: 'registered',
    metadata: {},
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  await assert.rejects(
    () => service.getKeyContentCurationBundle(litId),
    (err: unknown) => err instanceof AppError && err.statusCode === 409,
  );
});
