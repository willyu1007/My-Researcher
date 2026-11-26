import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import type {
  LiteratureContentProcessingRunDTO,
  LiteratureContentProcessingStageCode,
  RightsClass,
} from '@paper-engineering-assistant/shared/research-lifecycle/literature-contracts';
import { InMemoryLiteratureRepository } from '../repositories/in-memory-literature-repository.js';
import type { LiteratureFlowService } from './literature-flow-service.js';
import { LiteratureBackfillService } from './literature-backfill-service.js';

class FakeFlowRunner {
  readonly calls: Array<{
    literatureId: string;
    stages: LiteratureContentProcessingStageCode[];
    triggerSource: string;
  }> = [];
  readonly activeByStage = new Map<LiteratureContentProcessingStageCode, number>();
  readonly maxActiveByStage = new Map<LiteratureContentProcessingStageCode, number>();

  constructor(
    readonly options: {
      delayMs?: number;
      failStage?: LiteratureContentProcessingStageCode;
      failCode?: string;
      failMessage?: string;
      pendingStage?: LiteratureContentProcessingStageCode;
    } = {},
  ) {}

  async findFirstUnusablePrerequisiteStage(
    _literatureId: string,
    _stageCode: LiteratureContentProcessingStageCode,
  ): Promise<LiteratureContentProcessingStageCode | null> {
    return null;
  }

  async triggerContentProcessingRun(
    literatureId: string,
    stages: LiteratureContentProcessingStageCode[],
    triggerSource = 'CONTENT_PROCESSING_ACTION',
  ): Promise<LiteratureContentProcessingRunDTO> {
    this.calls.push({ literatureId, stages, triggerSource });
    const primaryStage = stages[0];
    if (primaryStage) {
      const active = (this.activeByStage.get(primaryStage) ?? 0) + 1;
      this.activeByStage.set(primaryStage, active);
      this.maxActiveByStage.set(primaryStage, Math.max(active, this.maxActiveByStage.get(primaryStage) ?? 0));
    }
    try {
      if (this.options.delayMs) {
        await new Promise((resolve) => setTimeout(resolve, this.options.delayMs));
      }
      const now = new Date().toISOString();
      const failed = this.options.failStage && stages.includes(this.options.failStage);
      const pending = this.options.pendingStage && stages.includes(this.options.pendingStage);
      return {
        run_id: crypto.randomUUID(),
        literature_id: literatureId,
        trigger_source: triggerSource as LiteratureContentProcessingRunDTO['trigger_source'],
        status: pending ? 'RUNNING' : failed ? 'FAILED' : 'SUCCESS',
        requested_stages: stages,
        error_code: failed ? this.options.failCode ?? 'OPENAI_RATE_LIMIT' : null,
        error_message: failed ? this.options.failMessage ?? 'Provider rate limit.' : null,
        created_at: now,
        started_at: now,
        finished_at: pending ? null : now,
        updated_at: now,
      };
    } finally {
      if (primaryStage) {
        this.activeByStage.set(primaryStage, Math.max(0, (this.activeByStage.get(primaryStage) ?? 1) - 1));
      }
    }
  }
}

test('backfill job pause stops new items and resume finishes remaining work', async () => {
  const repository = new InMemoryLiteratureRepository();
  const fakeFlow = new FakeFlowRunner({ delayMs: 25 });
  const service = new LiteratureBackfillService(repository, fakeFlow as unknown as LiteratureFlowService, {
    pollIntervalMs: 1,
  });
  await seedLiterature(repository, 'LIT-BACKFILL-PAUSE-1');
  await seedLiterature(repository, 'LIT-BACKFILL-PAUSE-2');

  const created = await service.createJob({
    target_stage: 'CITATION_NORMALIZED',
    workset: {
      literature_ids: ['LIT-BACKFILL-PAUSE-1', 'LIT-BACKFILL-PAUSE-2'],
    },
    options: {
      max_parallel_literature_runs: 1,
    },
  });
  await service.pauseJob(created.job.job_id);

  let paused = await waitForJobStatus(service, created.job.job_id, 'PAUSED');
  assert.equal(paused.totals.queued >= 1, true);

  await service.resumeJob(created.job.job_id);
  paused = await waitForJobTerminal(service, created.job.job_id);
  assert.equal(paused.status, 'SUCCEEDED');
  assert.equal(paused.totals.succeeded, 2);
});

test('backfill resume closes interrupted pipeline runs before requeueing items', async () => {
  const repository = new InMemoryLiteratureRepository();
  const fakeFlow = new FakeFlowRunner();
  const service = new LiteratureBackfillService(repository, fakeFlow as unknown as LiteratureFlowService, {
    pollIntervalMs: 1,
  });
  const literature = await seedLiterature(repository, 'LIT-BACKFILL-RECOVER');
  const now = new Date().toISOString();
  const jobId = 'JOB-BACKFILL-RECOVER';
  const itemId = 'ITEM-BACKFILL-RECOVER';
  const interruptedRunId = 'RUN-BACKFILL-INTERRUPTED';
  await repository.createPipelineRun({
    id: interruptedRunId,
    literatureId: literature.id,
    triggerSource: 'BACKFILL',
    status: 'RUNNING',
    requestedStages: ['CITATION_NORMALIZED'],
    errorCode: null,
    errorMessage: null,
    createdAt: now,
    startedAt: now,
    finishedAt: null,
    updatedAt: now,
  });
  await repository.upsertPipelineStageState({
    id: 'STAGE-BACKFILL-RECOVER',
    literatureId: literature.id,
    stageCode: 'CITATION_NORMALIZED',
    status: 'RUNNING',
    lastRunId: interruptedRunId,
    detail: {},
    updatedAt: now,
  });
  await repository.createContentProcessingBatchJob({
    id: jobId,
    status: 'RUNNING',
    targetStage: 'CITATION_NORMALIZED',
    workset: { literature_ids: [literature.id] },
    options: {
      max_parallel_literature_runs: 1,
      extraction_concurrency: 1,
      embedding_concurrency: 1,
      provider_call_budget: null,
    },
    dryRunEstimate: {},
    totals: { total: 1, queued: 0, running: 1, succeeded: 0, partial: 0, blocked: 0, failed: 0, skipped: 0, canceled: 0 },
    errorCode: null,
    errorMessage: null,
    createdAt: now,
    startedAt: now,
    pausedAt: null,
    canceledAt: null,
    finishedAt: null,
    updatedAt: now,
  }, [{
    id: itemId,
    jobId,
    literatureId: literature.id,
    status: 'RUNNING',
    requestedStages: ['CITATION_NORMALIZED'],
    nextStageIndex: 0,
    pipelineRunId: interruptedRunId,
    attemptCount: 1,
    errorCode: null,
    errorMessage: null,
    blockerCode: null,
    retryable: true,
    checkpoint: {
      current_stage: 'CITATION_NORMALIZED',
      current_stage_index: 0,
      content_processing_run_id: interruptedRunId,
    },
    createdAt: now,
    startedAt: now,
    finishedAt: null,
    updatedAt: now,
  }]);

  await service.resumeRunnableJobs();
  const recovered = await waitForJobTerminal(service, jobId);
  const interruptedRun = await repository.findPipelineRunById(interruptedRunId);

  assert.equal(recovered.status, 'SUCCEEDED');
  assert.equal(interruptedRun?.status, 'FAILED');
  assert.equal(interruptedRun?.errorCode, 'BACKFILL_RUN_INTERRUPTED');
  assert.deepEqual(fakeFlow.calls.map((call) => call.stages), [['CITATION_NORMALIZED']]);
});

async function seedLiterature(
  repository: InMemoryLiteratureRepository,
  literatureId: string,
  rightsClass: RightsClass = 'OA',
) {
  const now = new Date().toISOString();
  return repository.createLiterature({
    id: literatureId,
    title: `Backfill paper ${literatureId}`,
    abstractText: 'A trusted abstract.',
    keyContentDigest: null,
    authors: ['A. Researcher'],
    year: 2026,
    doiNormalized: null,
    arxivId: null,
    normalizedTitle: `backfill paper ${literatureId.toLowerCase()}`,
    titleAuthorsYearHash: null,
    rightsClass,
    tags: [],
    activeEmbeddingVersionId: null,
    createdAt: now,
    updatedAt: now,
  });
}

async function waitForJobTerminal(
  service: LiteratureBackfillService,
  jobId: string,
): Promise<NonNullable<Awaited<ReturnType<LiteratureBackfillService['getJob']>>['job']>> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const { job } = await service.getJob(jobId);
    if (job.status === 'SUCCEEDED' || job.status === 'PARTIAL' || job.status === 'FAILED' || job.status === 'CANCELED') {
      return job;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Timed out waiting for backfill job ${jobId}.`);
}

async function waitForJobStatus(
  service: LiteratureBackfillService,
  jobId: string,
  status: Awaited<ReturnType<LiteratureBackfillService['getJob']>>['job']['status'],
) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const { job } = await service.getJob(jobId);
    if (job.status === status) {
      return job;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Timed out waiting for backfill job ${jobId} to reach ${status}.`);
}
