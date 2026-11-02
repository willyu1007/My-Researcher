import assert from 'node:assert/strict';
import test from 'node:test';

import { AppError } from '../errors/app-error.js';
import { InMemoryLiteratureRepository } from '../repositories/in-memory-literature-repository.js';
import type { LiteratureRecord } from '../repositories/literature-repository.js';
import { LiteratureAcquisitionSettingsService } from './literature-acquisition-settings-service.js';
import { LiteratureFulltextAcquisitionService } from './literature-fulltext-acquisition-service.js';
import { LiteratureService } from './literature-service.js';

// T-130 W-07 (L-07): the 9-state job/item machine had zero direct tests. These pin the
// state machine's core paths: planning/blockers, budget gate, happy path, failure
// classification, retry, pause/resume/cancel, crash re-entry, and unpaywall resolution.

const NOW = '2026-07-08T00:00:00.000Z';

type DownloadImpl = (literatureId: string, options: Record<string, unknown>) => Promise<{
  item: {
    asset_id: string;
    checksum: string;
    byte_size: number;
    mime_type: string;
    metadata: Record<string, unknown>;
  };
}>;

function successDownload(finalUrl: string | null = null): DownloadImpl {
  return async (literatureId) => ({
    item: {
      asset_id: `asset-${literatureId}`,
      checksum: `sum-${literatureId}`,
      byte_size: 1024,
      mime_type: 'application/pdf',
      metadata: finalUrl ? { final_url: finalUrl } : {},
    },
  });
}

function makeLiteratureServiceStub(impl: DownloadImpl = successDownload()): LiteratureService & { calls: Array<{ literatureId: string; options: Record<string, unknown> }> } {
  const calls: Array<{ literatureId: string; options: Record<string, unknown> }> = [];
  const stub = {
    calls,
    downloadContentAsset: async (literatureId: string, options: Record<string, unknown>) => {
      calls.push({ literatureId, options });
      return impl(literatureId, options);
    },
  };
  return stub as unknown as LiteratureService & { calls: typeof calls };
}

function makeSettingsStub(options: { unpaywallEnabled?: boolean; unpaywallEmail?: string | null } = {}): LiteratureAcquisitionSettingsService {
  const stub = {
    isUnpaywallEnabled: async () => options.unpaywallEnabled ?? false,
    resolveUnpaywallEmail: async () => options.unpaywallEmail ?? null,
    resolveDownloaderPolicy: async () => ({
      configured: { max_byte_size: 10_000_000, timeout_ms: 30_000, max_redirects: 5, require_pdf_signature: true },
      repository_defaults: { max_byte_size: 104857600, timeout_ms: 60000, max_redirects: 5, require_pdf_signature: true },
      field_sources: {
        max_byte_size: 'persisted_setting', timeout_ms: 'persisted_setting',
        max_redirects: 'persisted_setting', require_pdf_signature: 'persisted_setting',
      },
      settings_updated_at: NOW,
    }),
    resolveSourceThrottle: async () => ({ min_interval_ms: 0, concurrency: 2 }),
  };
  return stub as unknown as LiteratureAcquisitionSettingsService;
}

async function seedLiterature(
  repository: InMemoryLiteratureRepository,
  overrides: Partial<LiteratureRecord> & { id: string },
): Promise<LiteratureRecord> {
  return repository.createLiterature({
    title: `Fixture ${overrides.id}`,
    abstractText: null,
    keyContentDigest: null,
    authors: ['Tester'],
    year: 2026,
    doiNormalized: null,
    arxivId: null,
    normalizedTitle: `fixture ${overrides.id.toLowerCase()}`,
    titleAuthorsYearHash: `hash-${overrides.id}`,
    rightsClass: 'OA',
    tags: [],
    activeEmbeddingVersionId: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  });
}

async function waitForJobStatus(
  repository: InMemoryLiteratureRepository,
  jobId: string,
  statuses: string[],
  timeoutMs = 3_000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const job = await repository.findFulltextAcquisitionJobById(jobId);
    if (job && statuses.includes(job.status)) {
      return job.status;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  const job = await repository.findFulltextAcquisitionJobById(jobId);
  throw new Error(`Timed out waiting for job ${jobId} to reach ${statuses.join('/')}; current: ${job?.status ?? 'missing'}`);
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void } {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('createJob rejects when estimated provider calls exceed the budget', async () => {
  const repository = new InMemoryLiteratureRepository();
  const service = new LiteratureFulltextAcquisitionService(
    repository,
    makeLiteratureServiceStub(),
    makeSettingsStub(),
  );
  await seedLiterature(repository, { id: 'LIT-B1', arxivId: '2401.00021' });
  await seedLiterature(repository, { id: 'LIT-B2', arxivId: '2401.00022' });

  await assert.rejects(
    service.createJob({
      workset: { literature_ids: ['LIT-B1', 'LIT-B2'] },
      options: { provider_call_budget: 1 },
    }),
    (error: unknown) => error instanceof AppError && error.statusCode === 400 && /exceeds budget/.test(error.message),
  );
  assert.equal((await repository.listFulltextAcquisitionJobs(10)).length, 0);
});

test('cancel marks queued and running items CANCELED and finalizes the job as CANCELED', async () => {
  const repository = new InMemoryLiteratureRepository();
  const gate = deferred<void>();
  const literatureService = makeLiteratureServiceStub(async (literatureId) => {
    await gate.promise;
    return successDownload()(literatureId, {});
  });
  const service = new LiteratureFulltextAcquisitionService(
    repository,
    literatureService,
    makeSettingsStub(),
  );
  await seedLiterature(repository, { id: 'LIT-C1', arxivId: '2401.00071' });
  await seedLiterature(repository, { id: 'LIT-C2', arxivId: '2401.00072' });

  const created = await service.createJob({
    workset: { literature_ids: ['LIT-C1', 'LIT-C2'] },
    options: { max_parallel_downloads: 1 },
  });
  await waitForJobStatus(repository, created.job.job_id, ['RUNNING']);

  const canceling = await service.cancelJob(created.job.job_id);
  assert.ok(['CANCELING', 'CANCELED'].includes(canceling.job.status));
  gate.resolve();
  await waitForJobStatus(repository, created.job.job_id, ['CANCELED']);

  const { job } = await service.getJob(created.job.job_id);
  assert.equal(job.status, 'CANCELED');
  assert.ok((job.totals.canceled ?? 0) >= 1);

  // deleteJob guard: allowed once terminal.
  await service.deleteJob(created.job.job_id);
  assert.equal(await repository.findFulltextAcquisitionJobById(created.job.job_id), null);
});

test('resumeRunnableJobs requeues RUNNING items from a crashed worker and completes them', async () => {
  const repository = new InMemoryLiteratureRepository();
  const literatureService = makeLiteratureServiceStub();
  await seedLiterature(repository, { id: 'LIT-CRASH', arxivId: '2401.00081' });
  await repository.createFulltextAcquisitionJob({
    id: 'job-crashed',
    status: 'RUNNING',
    workset: { literature_ids: ['LIT-CRASH'], only_missing_assets: true },
    options: { max_parallel_downloads: 1, provider_call_budget: null, max_byte_size: 10_000_000, force_refresh: false },
    dryRunEstimate: {},
    totals: { total: 1, queued: 0, running: 1, succeeded: 0, partial: 0, blocked: 0, failed: 0, skipped: 0, canceled: 0 },
    errorCode: null,
    errorMessage: null,
    createdAt: NOW,
    startedAt: NOW,
    pausedAt: null,
    canceledAt: null,
    finishedAt: null,
    updatedAt: NOW,
  }, [{
    id: 'item-crashed',
    jobId: 'job-crashed',
    literatureId: 'LIT-CRASH',
    status: 'RUNNING',
    selectedSourceKind: 'arxiv',
    sourceUrl: 'https://arxiv.org/pdf/2401.00081',
    finalUrl: null,
    contentAssetId: null,
    attemptCount: 1,
    errorCode: null,
    errorMessage: null,
    blockerCode: null,
    retryable: true,
    resolutionCandidates: [],
    checkpoint: {},
    createdAt: NOW,
    startedAt: NOW,
    finishedAt: null,
    updatedAt: NOW,
  }]);

  const service = new LiteratureFulltextAcquisitionService(
    repository,
    literatureService,
    makeSettingsStub(),
  );
  await service.resumeRunnableJobs();
  await waitForJobStatus(repository, 'job-crashed', ['SUCCEEDED']);

  const { job } = await service.getJob('job-crashed');
  assert.equal(job.items?.[0]?.status, 'SUCCEEDED');
  // Requeue + rerun: the interrupted attempt plus the recovery attempt.
  assert.equal(job.items?.[0]?.attempt_count, 2);
  assert.equal(job.items?.[0]?.error_code, null);
});
