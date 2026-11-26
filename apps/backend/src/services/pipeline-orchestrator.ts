import crypto from 'node:crypto';
import type {
  LiteraturePipelineRunRecord,
  LiteraturePipelineRunStatus,
  LiteraturePipelineStageCode,
  LiteraturePipelineStageStatus,
  LiteraturePipelineTriggerSource,
  LiteratureRepository,
} from '../repositories/literature-repository.js';

type StageExecutionResult = {
  status: Extract<LiteraturePipelineStageStatus, 'SUCCEEDED' | 'FAILED' | 'BLOCKED' | 'SKIPPED'>;
  detail?: Record<string, unknown>;
  inputRef?: Record<string, unknown>;
  outputRef?: Record<string, unknown>;
  errorCode?: string | null;
  errorMessage?: string | null;
  expectedContentAssetGeneration?: {
    assetId: string;
    registrationSeq: string | null;
    checksum: string;
  };
  stageStateAlreadyCommitted?: boolean;
};

const FULLTEXT_INTEGRITY_SHORT_CIRCUIT_CODES = new Set<string>([
  'FULLTEXT_SOURCE_SUPERSEDED',
  'FULLTEXT_SOURCE_CHECKSUM_MISMATCH',
  'N7_PROTECTED_PATH_ACCESS_DENIED',
  'FULLTEXT_SOURCE_MISSING',
  'FULLTEXT_EMPTY',
  'LEGACY_SOURCE_ORDER_UNVERIFIED',
  'RIGHTS_RESTRICTED',
  'USER_AUTH_DISABLED',
]);

const FULLTEXT_DEPENDENT_STAGES = new Set<LiteraturePipelineStageCode>([
  'FULLTEXT_PREPROCESSED',
  'KEY_CONTENT_READY',
  'CHUNKED',
  'EMBEDDED',
  'INDEXED',
]);

export type EmbeddingDispatchGuard = {
  expectedChunkChecksum: string | null;
  maxEmbeddingBatches: number;
  enforceSingleAttempt?: boolean;
};

export type KeyContentDispatchGuard = {
  pinnedMethod: 'llm_gateway' | 'codex_curated' | 'manual_curated';
  maxProviderCalls?: number;
  enforceSingleAttempt?: boolean;
};

type StageExecutionContext = {
  literatureId: string;
  runId: string;
  stageCode: LiteraturePipelineStageCode;
  requestedStages: LiteraturePipelineStageCode[];
  embeddingDispatchGuard?: EmbeddingDispatchGuard;
  keyContentDispatchGuard?: KeyContentDispatchGuard;
};

type PipelineOrchestratorCallbacks = {
  executeStage: (context: StageExecutionContext) => Promise<StageExecutionResult>;
  onRunCompleted?: (context: {
    literatureId: string;
    runId: string;
    status: LiteraturePipelineRunStatus;
  }) => Promise<void> | void;
};

// T-130 W-01: an in-flight run whose updatedAt is older than this window is treated as orphaned
// (its worker died — in-memory run jobs do not survive a process restart) and is closed so the
// single-flight guard cannot deadlock the literature record forever.
const ORPHANED_RUN_STALE_MS = 15 * 60_000;

export class PipelineOrchestrator {
  private readonly runJobs = new Map<string, Promise<void>>();
  private readonly runEmbeddingGuards = new Map<string, EmbeddingDispatchGuard>();
  private readonly runKeyContentGuards = new Map<string, KeyContentDispatchGuard>();

  constructor(
    private readonly repository: LiteratureRepository,
    private readonly callbacks: PipelineOrchestratorCallbacks,
  ) {}

  // T-130 W-01: startup sweep — close every in-flight run left behind by a previous process.
  // Single-instance deployment assumption (same as AutoPullScheduler): at process start no
  // legitimate worker can own an in-flight run, so all of them are orphans.
  async recoverOrphanedRuns(): Promise<{ recoveredRunIds: string[] }> {
    const inFlight = await this.repository.listInFlightPipelineRuns();
    const recoveredRunIds: string[] = [];
    for (const run of inFlight) {
      if (this.runJobs.has(run.id)) {
        continue;
      }
      await this.repository.closePipelineRunAsOrphaned(run.id, new Date().toISOString());
      recoveredRunIds.push(run.id);
    }
    return { recoveredRunIds };
  }

  async enqueueRun(input: {
    literatureId: string;
    triggerSource: LiteraturePipelineTriggerSource;
    requestedStages: LiteraturePipelineStageCode[];
    embeddingDispatchGuard?: EmbeddingDispatchGuard;
    keyContentDispatchGuard?: KeyContentDispatchGuard;
    beforeSchedule?: (run: LiteraturePipelineRunRecord) => Promise<void>;
  }): Promise<LiteraturePipelineRunRecord> {
    const now = new Date().toISOString();
    const staleBeforeIso = new Date(Date.now() - ORPHANED_RUN_STALE_MS).toISOString();
    // T-130 W-01: atomic single-flight admission — the repository re-checks in-flight runs under
    // a per-literature mutex, closes stale orphans, and inserts only when no live run remains.
    const admission = await this.repository.createPipelineRunExclusive(
      {
        id: crypto.randomUUID(),
        literatureId: input.literatureId,
        triggerSource: input.triggerSource,
        status: 'PENDING',
        requestedStages: [...input.requestedStages],
        errorCode: null,
        errorMessage: null,
        createdAt: now,
        startedAt: null,
        finishedAt: null,
        updatedAt: now,
      },
      staleBeforeIso,
    );

    if (admission.outcome === 'in_flight') {
      const skippedAt = new Date().toISOString();
      return this.repository.createPipelineRun({
        id: crypto.randomUUID(),
        literatureId: input.literatureId,
        triggerSource: input.triggerSource,
        status: 'SKIPPED',
        requestedStages: [...input.requestedStages],
        errorCode: 'CONTENT_PROCESSING_RUN_SKIPPED_SINGLE_FLIGHT',
        errorMessage: 'Existing content-processing run is still in-flight.',
        createdAt: skippedAt,
        startedAt: skippedAt,
        finishedAt: skippedAt,
        updatedAt: skippedAt,
      });
    }

    if (input.beforeSchedule) {
      try {
        await input.beforeSchedule(admission.run);
      } catch (error) {
        await this.repository.closePipelineRunAsOrphaned(admission.run.id, new Date().toISOString()).catch(() => {});
        throw error;
      }
    }

    if (input.embeddingDispatchGuard) {
      this.runEmbeddingGuards.set(admission.run.id, input.embeddingDispatchGuard);
    }
    if (input.keyContentDispatchGuard) {
      this.runKeyContentGuards.set(admission.run.id, input.keyContentDispatchGuard);
    }
    this.scheduleRun(admission.run.id);
    return admission.run;
  }

  private scheduleRun(runId: string): void {
    if (this.runJobs.has(runId)) {
      return;
    }

    const task = this.processRun(runId)
      .catch(async (error) => {
        await this.failRunOnUnhandledError(runId, error);
      })
      .finally(() => {
        this.runJobs.delete(runId);
        this.runEmbeddingGuards.delete(runId);
        this.runKeyContentGuards.delete(runId);
      });

    this.runJobs.set(runId, task);
  }

  private async processRun(runId: string): Promise<void> {
    const queued = await this.repository.findPipelineRunById(runId);
    if (!queued) {
      return;
    }

    const startedAt = new Date().toISOString();
    const running = await this.repository.updatePipelineRun(runId, {
      status: 'RUNNING',
      startedAt,
      updatedAt: startedAt,
      errorCode: null,
      errorMessage: null,
    });

    if (running.requestedStages.length === 0) {
      const finishedAt = new Date().toISOString();
      await this.repository.updatePipelineRun(runId, {
        status: 'SKIPPED',
        finishedAt,
        updatedAt: finishedAt,
      });
      await this.notifyRunCompleted(running.literatureId, runId, 'SKIPPED');
      return;
    }

    const terminalStatuses: LiteraturePipelineStageStatus[] = [];
    let firstFailure: { code: string | null; message: string | null } | null = null;
    let fulltextIntegrityBlock: {
      stageCode: LiteraturePipelineStageCode;
      errorCode: string | null;
    } | null = null;

    for (const stageCode of running.requestedStages) {
      if (fulltextIntegrityBlock && FULLTEXT_DEPENDENT_STAGES.has(stageCode)) {
        // R36-P2-1: Short-circuit downstream stages dependent on FULLTEXT_PREPROCESSED after any
        // source integrity/superseded/N7 blocker, recording SKIPPED steps without modifying shared
        // stage rows or diluting zero-success FAILED runs into PARTIAL.
        const skippedAt = new Date().toISOString();
        await this.repository.createPipelineRunStep({
          id: crypto.randomUUID(),
          runId: running.id,
          stageCode,
          status: 'SKIPPED',
          inputRef: {
            literature_id: running.literatureId,
            run_id: running.id,
            stage_code: stageCode,
            dependency_skipped: true,
            blocked_by_stage: fulltextIntegrityBlock.stageCode,
          },
          outputRef: {},
          errorCode: fulltextIntegrityBlock.errorCode,
          errorMessage: `Skipped ${stageCode} because ${fulltextIntegrityBlock.stageCode} failed integrity validation (${fulltextIntegrityBlock.errorCode ?? 'BLOCKED'}).`,
          startedAt: skippedAt,
          finishedAt: skippedAt,
        });
        continue;
      }

      const stageQueuedAt = new Date().toISOString();
      await this.repository.upsertPipelineStageState({
        id: crypto.randomUUID(),
        literatureId: running.literatureId,
        stageCode,
        status: 'PENDING',
        lastRunId: running.id,
        detail: {
          queued_at: stageQueuedAt,
        },
        updatedAt: stageQueuedAt,
      });

      const stepId = crypto.randomUUID();
      await this.repository.createPipelineRunStep({
        id: stepId,
        runId: running.id,
        stageCode,
        status: 'RUNNING',
        inputRef: {
          literature_id: running.literatureId,
          run_id: running.id,
          stage_code: stageCode,
        },
        outputRef: {},
        errorCode: null,
        errorMessage: null,
        startedAt: stageQueuedAt,
        finishedAt: null,
      });

      await this.repository.upsertPipelineStageState({
        id: crypto.randomUUID(),
        literatureId: running.literatureId,
        stageCode,
        status: 'RUNNING',
        lastRunId: running.id,
        detail: {
          started_at: stageQueuedAt,
        },
        updatedAt: stageQueuedAt,
      });

      let result: StageExecutionResult;
      try {
        result = await this.callbacks.executeStage({
          literatureId: running.literatureId,
          runId: running.id,
          stageCode,
          requestedStages: running.requestedStages,
          embeddingDispatchGuard: this.runEmbeddingGuards.get(running.id),
          keyContentDispatchGuard: this.runKeyContentGuards.get(running.id),
        });
      } catch (error) {
        result = {
          status: 'FAILED',
          detail: {},
          inputRef: {},
          outputRef: {},
          errorCode: 'STAGE_EXECUTION_FAILED',
          errorMessage: error instanceof Error ? error.message : 'Stage execution failed.',
        };
      }

      const stageFinishedAt = new Date().toISOString();
      // R13-P2-1 & R36-P1-2: Commit stage state under the per-literature lock unless already
      // atomically committed inside upsertFulltextExtractionBundle's single repository transaction.
      const stageWrite = result.stageStateAlreadyCommitted
        ? { rejectedStaleGeneration: false }
        : await this.repository.upsertPipelineStageState(
            {
              id: crypto.randomUUID(),
              literatureId: running.literatureId,
              stageCode,
              status: result.status,
              lastRunId: running.id,
              detail: result.detail ?? {},
              updatedAt: stageFinishedAt,
            },
            result.expectedContentAssetGeneration
              ? { expectedContentAssetGeneration: result.expectedContentAssetGeneration }
              : undefined,
          );

      const effectiveStatus = stageWrite.rejectedStaleGeneration ? 'BLOCKED' : result.status;
      const effectiveErrorCode = stageWrite.rejectedStaleGeneration
        ? 'FULLTEXT_SOURCE_SUPERSEDED'
        : (result.errorCode ?? null);
      const effectiveErrorMessage = stageWrite.rejectedStaleGeneration
        ? 'A newer raw fulltext asset was registered before stage completion; rerun FULLTEXT_PREPROCESSED for the active PDF.'
        : (result.errorMessage ?? null);

      await this.repository.updatePipelineRunStep(stepId, {
        status: effectiveStatus,
        inputRef: result.inputRef ?? {},
        outputRef: stageWrite.rejectedStaleGeneration ? {} : (result.outputRef ?? {}),
        errorCode: effectiveErrorCode,
        errorMessage: effectiveErrorMessage,
        finishedAt: stageFinishedAt,
      });

      terminalStatuses.push(effectiveStatus);
      if (!firstFailure && (effectiveStatus === 'FAILED' || effectiveStatus === 'BLOCKED')) {
        firstFailure = {
          code: effectiveErrorCode ?? 'CONTENT_PROCESSING_STAGE_FAILED',
          message: effectiveErrorMessage ?? `Stage ${stageCode} failed.`,
        };
      }
      if (
        stageWrite.rejectedStaleGeneration
        || (
          (stageCode === 'FULLTEXT_PREPROCESSED' || stageCode === 'ABSTRACT_READY')
          && (effectiveStatus === 'BLOCKED' || effectiveStatus === 'FAILED')
          && effectiveErrorCode !== null
          && FULLTEXT_INTEGRITY_SHORT_CIRCUIT_CODES.has(effectiveErrorCode)
        )
      ) {
        fulltextIntegrityBlock = {
          stageCode,
          errorCode: effectiveErrorCode,
        };
        // R38-P2-1: When reprocessing detects an out-of-band source PDF checksum mismatch on
        // an already-indexed record, keep retained vectors usable while marking the INDEXED
        // stage STALE so retrieval readiness reports freshness: 'stale' with the mismatch reason.
        if (effectiveErrorCode === 'FULLTEXT_SOURCE_CHECKSUM_MISMATCH') {
          const existingStageStates = await this.repository.listPipelineStageStatesByLiteratureId(
            running.literatureId,
          );
          const existingIndexed = existingStageStates.find(
            (entry) => entry.stageCode === 'INDEXED',
          );
          if (
            existingIndexed
            && (existingIndexed.status === 'SUCCEEDED' || existingIndexed.status === 'STALE')
          ) {
            await this.repository.upsertPipelineStageState({
              id: existingIndexed.id,
              literatureId: running.literatureId,
              stageCode: 'INDEXED',
              status: 'STALE',
              lastRunId: running.id,
              detail: {
                ...(existingIndexed.detail ?? {}),
                reason_code: 'FULLTEXT_SOURCE_CHECKSUM_MISMATCH',
                reason_message:
                  effectiveErrorMessage
                  ?? 'Attached PDF bytes changed on disk since indexing; retained vectors are stale until the file is reattached and reindexed.',
                stale_marked_by_stage: stageCode,
                stale_marked_at: stageFinishedAt,
              },
              updatedAt: stageFinishedAt,
            });
          }
        }
      }
    }

    const runStatus = this.resolveRunStatus(terminalStatuses);
    const finishedAt = new Date().toISOString();

    await this.repository.updatePipelineRun(runId, {
      status: runStatus,
      finishedAt,
      updatedAt: finishedAt,
      errorCode: runStatus === 'FAILED' || runStatus === 'PARTIAL' ? (firstFailure?.code ?? null) : null,
      errorMessage: runStatus === 'FAILED' || runStatus === 'PARTIAL' ? (firstFailure?.message ?? null) : null,
    });

    await this.notifyRunCompleted(running.literatureId, runId, runStatus);
  }

  private resolveRunStatus(stageStatuses: LiteraturePipelineStageStatus[]): LiteraturePipelineRunStatus {
    if (stageStatuses.length === 0) {
      return 'SKIPPED';
    }

    const onlySkipped = stageStatuses.every((status) => status === 'SKIPPED');
    if (onlySkipped) {
      return 'SKIPPED';
    }

    const hasFailure = stageStatuses.some((status) => status === 'FAILED' || status === 'BLOCKED');
    const hasSuccess = stageStatuses.some((status) => status === 'SUCCEEDED');
    const hasSkipped = stageStatuses.some((status) => status === 'SKIPPED');

    if (hasFailure && hasSuccess) {
      return 'PARTIAL';
    }

    if (hasFailure && hasSkipped) {
      return 'PARTIAL';
    }

    if (hasFailure) {
      return 'FAILED';
    }

    if (hasSuccess && hasSkipped) {
      return 'PARTIAL';
    }

    return 'SUCCESS';
  }

  private async notifyRunCompleted(
    literatureId: string,
    runId: string,
    status: LiteraturePipelineRunStatus,
  ): Promise<void> {
    if (!this.callbacks.onRunCompleted) {
      return;
    }

    await this.callbacks.onRunCompleted({
      literatureId,
      runId,
      status,
    });
  }

  private async failRunOnUnhandledError(runId: string, error: unknown): Promise<void> {
    try {
      const run = await this.repository.findPipelineRunById(runId);
      if (!run) {
        return;
      }

      if (run.status === 'SUCCESS' || run.status === 'FAILED' || run.status === 'PARTIAL' || run.status === 'SKIPPED') {
        return;
      }

      const finishedAt = new Date().toISOString();
      const message = error instanceof Error ? error.message : 'Content-processing run failed.';
      await this.repository.updatePipelineRun(runId, {
        status: 'FAILED',
        errorCode: 'CONTENT_PROCESSING_RUN_PROCESSING_FAILED',
        errorMessage: message,
        finishedAt,
        updatedAt: finishedAt,
      });
      await this.notifyRunCompleted(run.literatureId, run.id, 'FAILED');
    } catch {
      // Do not rethrow from async scheduler error handling.
    }
  }
}

export type { StageExecutionResult, StageExecutionContext };
