import type { HfJobsExternalJobRefV1 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-hf-jobs-provider-v1-contracts';
import type { LocalProcessExternalJobRefV1 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-local-process-provider-v1-contracts';
import type { ExperimentFoundationExecutionAuthorizationV2 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-authorization-v2-contracts';
import type { ExperimentFoundationExecutionAuthorizationV2Repository } from '../repositories/experiment-foundation-execution-authorization-v2.repository.js';
import { assertExecutionReservationStillAuthorizedV2, ExecutionAuthorizationAdmissionErrorV2 } from './experiment-foundation-execution-authorization-v2-admission.js';
import { randomUUID } from 'node:crypto';
import type { N7ReceiptSource } from '@paper-engineering-assistant/shared/research-lifecycle/n7-action-receipt-contracts';
import type { TopicSelectionFunctionalRef } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import { matchesN7ReceiptSource } from '@paper-engineering-assistant/shared/research-lifecycle/n7-action-receipt-contracts';
import { AppError } from '../errors/app-error.js';
import { readN7QueueReceiptSnapshot, readN7QueueNativeSource, n7QueueAuthorizationRef } from './n7-queue-receipt-snapshot.js';
import { stableStringify } from './literature-content-processing-utils.js';
import { createN7DeferredCatalogue } from './n7-deferred-obligation-service.js';

import {
  EXPERIMENT_FOUNDATION_REAL_PROVIDER_CONTROL_HASH_PROFILE_V2,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-real-provider-v2-contracts';
import {
  serverHashExperimentFoundationExternalJobRefV2,
  serverHashExperimentFoundationProviderControlV2Semantic,
  serverHashExperimentV2SemanticContent,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';

import {
  isExecutionAttemptTerminal,
} from '../repositories/experiment-foundation-execution-v2-invariants.js';
import {
  ExperimentFoundationExecutionV2ConstraintError,
  type ExperimentFoundationCollectionAttemptV2Record,
  type ExperimentFoundationExecutionAttemptV2Record,
  type ExperimentFoundationExecutionV2Repository,
  type ExperimentFoundationProviderCommandV2Record,
  type ExperimentFoundationProvisionalOutputV2Record,
  type ExperimentFoundationRealProviderExecutionV2Prerequisite,
} from '../repositories/experiment-foundation-execution-v2.repository.js';
import { ExperimentFoundationHfJobsErrorV1, HfJobsWriterUnavailableV1 } from './experiment-foundation-hf-jobs-error-v1.js';
import type { HfJobsCollectSuccessV1, HfJobsTransportInputV1, HfJobsTransportV1,
  HfJobsTransportOutcomeV1 } from './experiment-foundation-hf-jobs-transport-v1.js';
import {
  createExecutionAttemptEventV2Record,
  createProviderCommandV2Record,
} from './experiment-foundation-execution-v2-service.js';
import type {
  ExperimentFoundationRealProviderExecutionBundleResolverV2,
  ExperimentFoundationRealProviderIntakeV2ServiceOptions,
} from './experiment-foundation-real-provider-intake-v2-service.js';
import {
  ExperimentFoundationHfJobsPayloadV1Service,
  type MaterializedHfJobsPayloadV1,
} from './experiment-foundation-hf-jobs-payload-v1-service.js';
import {
  ExperimentFoundationLocalProcessErrorV1,
  ExperimentFoundationLocalProcessPayloadV1Service,
  type MaterializedLocalProcessPayloadV1,
} from './experiment-foundation-local-process-payload-v1-service.js';
import type {
  LocalProcessCollectSuccessV1,
  LocalProcessTransportInputV1,
  LocalProcessTransportOutcomeV1,
  LocalProcessTransportV1,
} from './experiment-foundation-local-process-transport-v1.js';
import type { LocalProcessProfileResolverV1 } from './experiment-foundation-local-process-composition-v1.js';
import {
  ExperimentFoundationScientificSourcePreparationErrorV1,
  ExperimentFoundationTransientScientificSourceCommitErrorV1,
  type ExperimentFoundationScientificSourcePreparationServiceV1,
} from './experiment-foundation-scientific-source-v1-service.js';
import {
  incrementExperimentV2Int32Counter,
  nextExperimentV2Int32Sequence,
} from './experiment-v2-int32.js';

type RealProviderExternalJobRefV1 = HfJobsExternalJobRefV1 | LocalProcessExternalJobRefV1;
type RealProviderTransportOutcomeV1 = HfJobsTransportOutcomeV1 | LocalProcessTransportOutcomeV1;
type RealProviderCollectSuccessV1 = HfJobsCollectSuccessV1 | LocalProcessCollectSuccessV1;

type ResolvedRealProviderExactV1 =
  | {
    provider: 'hf_jobs';
    prerequisite: ExperimentFoundationRealProviderExecutionV2Prerequisite;
    cell: ExperimentFoundationRealProviderExecutionV2Prerequisite['cells'][number];
    materialized: MaterializedHfJobsPayloadV1;
  }
  | {
    provider: 'local_process';
    prerequisite: ExperimentFoundationRealProviderExecutionV2Prerequisite;
    cell: ExperimentFoundationRealProviderExecutionV2Prerequisite['cells'][number];
    materialized: MaterializedLocalProcessPayloadV1;
  };

interface ExperimentFoundationRealProviderCommandV2WorkerOptions {
  repository: ExperimentFoundationExecutionV2Repository;
  transport?: HfJobsTransportV1;
  executionBundleResolver: ExperimentFoundationRealProviderExecutionBundleResolverV2;
  authorizationRepository: ExperimentFoundationExecutionAuthorizationV2Repository;
  profileResolver?: ExperimentFoundationRealProviderIntakeV2ServiceOptions['profileResolver'];
  controlDrainEnabled: () => boolean;
  canCollectResult?: (attempt: ExperimentFoundationExecutionAttemptV2Record) => Promise<boolean>;
  canSubmitSource?: (attempt: ExperimentFoundationExecutionAttemptV2Record) => Promise<boolean | N7ReceiptSource>;
  /** R11-P1-1: Live single-writer lease & epoch check re-run immediately before billable HF job creation. */
  verifyWriterLeaseBeforeCreate?: () => Promise<void>;
  payloadService?: ExperimentFoundationHfJobsPayloadV1Service;
  localProcess?: {
    transport: LocalProcessTransportV1;
    profileResolver: LocalProcessProfileResolverV1;
    payloadService?: ExperimentFoundationLocalProcessPayloadV1Service;
  };
  scientificSourcePreparationService: Pick<
    ExperimentFoundationScientificSourcePreparationServiceV1,
    'prepare'
  >;
  leaseOwner?: string;
  leaseMs?: number;
  maximumCommandAttempts?: number;
  watchdogGraceMs?: number;
  now?: () => string;
  idGenerator?: (
    kind: 'event' | 'command' | 'collection',
    seed: string,
  ) => string;
}

interface ExperimentFoundationRealProviderCommandV2WorkerResult {
  claimed_count: number;
  completed_count: number;
  released_count: number;
  terminal_count: number;
}

/**
 * M7 real-provider control-plane drain. It owns no provider credentials or
 * client construction; the injected transports are the sole execution boundaries.
 */
export class ExperimentFoundationRealProviderCommandV2Worker {
  private readonly repository: ExperimentFoundationExecutionV2Repository;
  private readonly transport: HfJobsTransportV1 | undefined;
  private readonly authorizationRepository: ExperimentFoundationExecutionAuthorizationV2Repository;
  private readonly executionBundleResolver: ExperimentFoundationRealProviderExecutionBundleResolverV2;
  private readonly profileResolver: ExperimentFoundationRealProviderCommandV2WorkerOptions['profileResolver'];
  private readonly controlDrainEnabled: () => boolean;
  private readonly canSubmitSource: ExperimentFoundationRealProviderCommandV2WorkerOptions['canSubmitSource'];
  private readonly canCollectResult: ExperimentFoundationRealProviderCommandV2WorkerOptions['canCollectResult'];
  private readonly verifyWriterLeaseBeforeCreate:
    ExperimentFoundationRealProviderCommandV2WorkerOptions['verifyWriterLeaseBeforeCreate'];
  private readonly payloadService: ExperimentFoundationHfJobsPayloadV1Service;
  private readonly localProcess: {
    transport: LocalProcessTransportV1;
    profileResolver: LocalProcessProfileResolverV1;
    payloadService: ExperimentFoundationLocalProcessPayloadV1Service;
  } | undefined;
  private readonly scientificSourcePreparationService:
    Pick<ExperimentFoundationScientificSourcePreparationServiceV1, 'prepare'>;
  private readonly leaseOwner: string;
  private readonly leaseMs: number;
  private readonly maximumCommandAttempts: number;
  private readonly watchdogGraceMs: number;
  private readonly now: () => string;
  private readonly idGenerator: NonNullable<
    ExperimentFoundationRealProviderCommandV2WorkerOptions['idGenerator']
  >;

  constructor(options: ExperimentFoundationRealProviderCommandV2WorkerOptions) {
    if (!options.scientificSourcePreparationService) {
      throw new Error('Scientific source preparation is required for real-provider collection.');
    }
    if (!options.transport && !options.localProcess) {
      throw new Error('At least one real-provider transport (HF Jobs or local_process) is required.');
    }
    this.repository = options.repository;
    this.transport = options.transport;
    this.authorizationRepository = options.authorizationRepository;
    this.executionBundleResolver = options.executionBundleResolver;
    this.profileResolver = options.profileResolver;
    this.controlDrainEnabled = options.controlDrainEnabled;
    this.canSubmitSource = options.canSubmitSource;
    this.canCollectResult = options.canCollectResult;
    this.verifyWriterLeaseBeforeCreate = options.verifyWriterLeaseBeforeCreate;
    this.payloadService = options.payloadService
      ?? new ExperimentFoundationHfJobsPayloadV1Service();
    this.localProcess = options.localProcess
      ? {
        transport: options.localProcess.transport,
        profileResolver: options.localProcess.profileResolver,
        payloadService: options.localProcess.payloadService
          ?? new ExperimentFoundationLocalProcessPayloadV1Service(),
      }
      : undefined;
    this.scientificSourcePreparationService = options.scientificSourcePreparationService;
    this.leaseOwner = options.leaseOwner ?? `ef-v2-real-provider-worker-${randomUUID()}`;
    this.leaseMs = Math.max(1_000, options.leaseMs ?? 30_000);
    this.maximumCommandAttempts = Math.max(1, options.maximumCommandAttempts ?? 12);
    this.watchdogGraceMs = Math.max(0, options.watchdogGraceMs ?? 900_000);
    this.now = options.now ?? (() => new Date().toISOString());
    this.idGenerator = options.idGenerator
      ?? deterministicRealProviderWorkerId;
  }

  async runOnce(limit = 25): Promise<ExperimentFoundationRealProviderCommandV2WorkerResult> {
    // Capability-off is deliberately first and therefore performs zero DB
    // reads, leases, provider calls, or writes.
    if (!this.controlDrainEnabled()) return emptyResult();
    const claimedAt = this.now();
    const claimLimit = Math.max(1, Math.floor(limit));
    const cancellations = await this.repository.claimCommands({
      lease_owner: this.leaseOwner,
      claimed_at: claimedAt,
      lease_expires_at: addMilliseconds(claimedAt, this.leaseMs),
      limit: claimLimit,
      command_kinds: ['cancel'],
      execution_modes: ['real_provider'],
    });
    const remaining = Math.max(0, claimLimit - cancellations.length);
    const progressions = remaining === 0 ? [] : await this.repository.claimCommands({
      lease_owner: this.leaseOwner,
      claimed_at: claimedAt,
      lease_expires_at: addMilliseconds(claimedAt, this.leaseMs),
      limit: remaining,
      command_kinds: ['submit', 'sync', 'reconcile', 'collect'],
      execution_modes: ['real_provider'],
    });
    const result = emptyResult();
    const commands = [...cancellations, ...progressions];
    result.claimed_count = commands.length;
    for (const command of commands) {
      const outcome = await this.process(command);
      result[`${outcome}_count`] += 1;
    }
    return result;
  }

  async drainUntilIdle(options: { limit?: number; max_passes?: number } = {}) {
    const aggregate = emptyResult();
    const maximumPasses = Math.max(1, Math.floor(options.max_passes ?? 100));
    for (let pass = 0; pass < maximumPasses; pass += 1) {
      const result = await this.runOnce(options.limit ?? 100);
      aggregate.claimed_count += result.claimed_count;
      aggregate.completed_count += result.completed_count;
      aggregate.released_count += result.released_count;
      aggregate.terminal_count += result.terminal_count;
      if (result.claimed_count === 0 || result.released_count > 0) break;
    }
    return aggregate;
  }

  private async process(
    claimed: ExperimentFoundationProviderCommandV2Record,
  ): Promise<'completed' | 'released' | 'terminal'> {
    const attempt = await this.repository.findAttempt(claimed.execution_attempt_id);
    if (
      !attempt
      || attempt.execution_mode !== 'real_provider'
      || attempt.provenance !== 'real_provider'
      || claimed.state !== 'claimed'
      || claimed.lease_owner !== this.leaseOwner
      || !commandCanRun(claimed, attempt)
    ) {
      await this.terminalize(claimed, 'EXECUTION_ATTEMPT_STATE_CONFLICT');
      return 'terminal';
    }

    let command: ExperimentFoundationProviderCommandV2Record;
    try {
      const heartbeatAt = this.now();
      command = await this.repository.heartbeatCommand({
        command_id: claimed.id,
        lease_owner: this.leaseOwner,
        expected_lease_version: claimed.lease_version,
        heartbeat_at: heartbeatAt,
        lease_expires_at: addMilliseconds(heartbeatAt, this.leaseMs),
      });
    } catch (error) {
      if (isLeaseConflict(error)) return 'released';
      throw error;
    }

    const admission = await this.authorizationRepository.findByExecutionAttempt(attempt.id);
    if (!admission) {
      await this.commitFailure(command, attempt, 'EXECUTION_RESERVATION_NOT_FOUND', null);
      return 'terminal';
    }
    let currentSource: boolean | N7ReceiptSource | undefined;
    if (command.operation === 'submit' && command.attempt_count === 1) {
      currentSource = await this.canSubmitSource?.(attempt);
      if (this.canSubmitSource && !currentSource) {
        await this.commitFailure(command, attempt, 'EXECUTION_SCOPE_DRIFT', null, 'real_provider_failed', undefined, undefined, true);
        return 'terminal';
      }
      try {
        assertExecutionReservationStillAuthorizedV2({ ...admission, now: this.now() });
      } catch (error) {
        if (!(error instanceof ExecutionAuthorizationAdmissionErrorV2)) throw error;
        // The persisted terminal vocabulary groups local admission refusals under real_provider_failed;
        // the exact authorization reason remains on the terminal command and event.
        await this.commitFailure(command, attempt, error.reasonCode, error, 'real_provider_failed', undefined, undefined, true);
        return 'terminal';
      }
    }

    let queueAcceptance: { receipt_ref?: TopicSelectionFunctionalRef; reason_code?: string } | undefined;
    if (command.operation === 'submit') {
      try {
        queueAcceptance = { receipt_ref: await this.readQueueAcceptance(attempt, admission.authorization,
          currentSource, command.attempt_count === 1) };
      } catch (error) {
        if (command.attempt_count === 1) {
          await this.commitFailure(command, attempt, 'N7_QUEUE_ACCEPTANCE_UNVERIFIED', error,
            'real_provider_failed', undefined, undefined, true);
          return 'terminal';
        }
        // Discovery/cleanup must recover an existing remote identity even when its N7 metadata is invalid.
        queueAcceptance = { reason_code: 'N7_QUEUE_ACCEPTANCE_UNVERIFIED' };
      }
    }

    if (command.operation === 'collect' && this.canCollectResult && !await this.canCollectResult(attempt)) {
      await this.commitFailure(command, attempt, 'N7_CONFIRMATION_ACCESS_UNVERIFIED', null);
      return 'terminal';
    }

    let exact: ResolvedRealProviderExactV1;
    try {
      exact = await this.resolveExact(attempt, admission.authorization);
    } catch (error) {
      await this.commitFailure(command, attempt, 'REAL_PROVIDER_PAYLOAD_CONFLICT', error, 'real_provider_failed', undefined, undefined, true);
      return 'terminal';
    }

    const createPermitted = command.operation === 'submit' && command.attempt_count === 1;
    const beforeCreate = command.operation === 'submit' && this.verifyWriterLeaseBeforeCreate
      ? { before_create_job: this.verifyWriterLeaseBeforeCreate }
      : {};
    const attemptExternalRef = externalRef(attempt);

    let outcome: RealProviderTransportOutcomeV1;
    let collectSuccess: RealProviderCollectSuccessV1 | null = null;
    try {
      if (exact.provider === 'local_process') {
        if (!this.localProcess) {
          throw new ExperimentFoundationLocalProcessErrorV1(
            'REAL_PROVIDER_PAYLOAD_CONFLICT',
            false,
            'Local-process transport is not configured.',
          );
        }
        if (attemptExternalRef && attemptExternalRef.ref_type !== 'local_process_job') {
          throw new ExperimentFoundationLocalProcessErrorV1(
            'REAL_PROVIDER_PAYLOAD_CONFLICT',
            false,
            'Local-process attempt external job ref drifted.',
          );
        }
        const localInput: LocalProcessTransportInputV1 = {
          materialized: exact.materialized,
          task_spec: exact.cell.task_spec,
          provider_idempotency_key: attempt.provider_idempotency_key,
          create_permitted: createPermitted,
          external_job_ref: attemptExternalRef,
          ...beforeCreate,
        };
        if (command.operation === 'collect') {
          collectSuccess = await this.localProcess.transport.collect(localInput);
          outcome = collectSuccess.outcome;
        } else {
          outcome = await this.localProcess.transport[command.operation](localInput);
        }
      } else {
        if (!this.transport) {
          throw new ExperimentFoundationHfJobsErrorV1(
            'REAL_PROVIDER_PAYLOAD_CONFLICT',
            false,
            'HF Jobs transport is not configured.',
          );
        }
        if (attemptExternalRef && attemptExternalRef.ref_type !== 'hf_jobs_job') {
          throw new ExperimentFoundationHfJobsErrorV1(
            'REAL_PROVIDER_PAYLOAD_CONFLICT',
            false,
            'HF Jobs attempt external job ref drifted.',
          );
        }
        const hfInput: HfJobsTransportInputV1 = {
          materialized: exact.materialized,
          task_spec: exact.cell.task_spec,
          provider_idempotency_key: attempt.provider_idempotency_key,
          create_permitted: createPermitted,
          external_job_ref: attemptExternalRef,
          ...beforeCreate,
        };
        if (command.operation === 'collect') {
          collectSuccess = await this.transport.collect(hfInput);
          outcome = collectSuccess.outcome;
        } else {
          outcome = await this.transport[command.operation](hfInput);
        }
      }
    } catch (error) {
      if (
        typeof error === 'object'
        && error !== null
        && 'errorCode' in error
        && (error as { errorCode?: unknown }).errorCode === 'WORKSPACE_WRITER_LEASE_LOST'
      ) {
        // R11-P1-1: Single-writer lease lost before job creation; do not mutate DB under a stale epoch.
        return 'released';
      }
      if (error instanceof HfJobsWriterUnavailableV1) {
        try {
          await this.release(command, error.reasonCode, createPermitted);
        } catch (releaseError) {
          if (!isLeaseConflict(releaseError)) throw releaseError;
        }
        return 'released';
      }
      if (
        isProviderTransportError(error)
        && error.retryable
        && (
          command.attempt_count < this.maximumCommandAttempts
          || this.withinWatchdogDeadline(command, attempt, exact.cell.task_spec)
        )
      ) {
        await this.release(command, error.reasonCode);
        return 'released';
      }
      const terminalReason = isProviderTransportError(error)
        && (error.reasonCode === 'REAL_PROVIDER_CLEANUP_UNVERIFIED'
          || error.reasonCode === 'REAL_PROVIDER_RECOVERY_NOT_FOUND')
        ? 'real_provider_cleanup_unverified'
        : 'provider_response_invalid';
      await this.commitFailure(
        command,
        attempt,
        isProviderTransportError(error)
          ? error.reasonCode
          : 'REAL_PROVIDER_RESPONSE_INVALID',
        error,
        terminalReason,
      );
      return 'terminal';
    }

    try {
      if (command.operation === 'collect') {
        if (!collectSuccess) {
          throw new Error('Collect dispatch returned no internal validated handoff.');
        }
        await this.commitCollection(command, attempt, collectSuccess, exact);
        return 'completed';
      }
      if (command.operation === 'cancel') {
        if (outcome.normalized_state === 'cancelled') {
          await this.commitTransition(command, attempt, outcome, 'cancelled', null);
          return 'completed';
        }
        if (outcome.normalized_state === 'failed') {
          await this.commitFailure(command, attempt, 'REAL_PROVIDER_JOB_FAILED', null, 'real_provider_failed', outcome.response_hash, outcome);
        } else {
          await this.terminalize(command, 'EXECUTION_ATTEMPT_STATE_CONFLICT');
        }
        return 'terminal';
      }
      if (outcome.normalized_state === 'failed' || outcome.normalized_state === 'cancelled') {
        await this.commitFailure(command, attempt, 'REAL_PROVIDER_JOB_FAILED', null, 'real_provider_failed', outcome.response_hash, outcome);
        return 'terminal';
      }
      if (command.operation === 'reconcile') {
        if (outcome.normalized_state === 'succeeded') {
          await this.prepareCollection(command, attempt, outcome);
          return 'completed';
        }
        // The local watchdog is wall-clock against the frozen TaskSpec
        // timeout, never a poll-attempt count: a healthy nonterminal job keeps
        // polling until the deadline expires, then cancel-on-timeout runs.
        if (this.withinWatchdogDeadline(command, attempt, exact.cell.task_spec)) {
          await this.release(command, 'REAL_PROVIDER_NOT_TERMINAL');
          return 'released';
        }
        await this.cleanupAfterTimeout(command, attempt, exact, attemptExternalRef);
        return 'terminal';
      }
      // Submit always establishes the durable provider identity first. A sync
      // observation is represented as running. Both paths converge through a
      // reconcile command, which alone may freeze successful collection.
      const nextState = command.operation === 'submit' ? 'submitted' : 'running';
      await this.commitTransition(command, attempt, outcome, nextState, 'reconcile', queueAcceptance);
      return 'completed';
    } catch (error) {
      if (isLeaseConflict(error)) return 'released';
      if (error instanceof ExperimentFoundationScientificSourcePreparationErrorV1) {
        if (error.retryable && command.attempt_count < this.maximumCommandAttempts) {
          await this.release(command, error.reasonCode);
          return 'released';
        }
        await this.commitFailure(command, attempt, error.reasonCode, error);
        return 'terminal';
      }
      if (error instanceof ExperimentFoundationExecutionV2ConstraintError) {
        // An operator cancel enqueued while this outcome was in flight takes
        // the next command sequence or fences collection. Retry instead of
        // abandoning the job: submit re-adopts it by discovery and its cancel
        // then runs; a reconcile collects once a cancel that found the job
        // finished has itself terminated. The conflict recurs only if another
        // cancel arrives, so submit retries without the attempt cap; polling
        // commands stay bounded by the watchdog.
        if (
          command.operation !== 'cancel'
          && (command.operation === 'submit'
            || this.withinWatchdogDeadline(command, attempt, exact.cell.task_spec))
          && await this.lostToLaterCancel(command)
        ) {
          await this.release(command, error.reasonCode);
          return 'released';
        }
        await this.terminalize(command, error.reasonCode);
        return 'terminal';
      }
      throw error;
    }
  }

  /** True when the Attempt is still live and a cancel, in any state, was enqueued after this command. */
  private async lostToLaterCancel(command: ExperimentFoundationProviderCommandV2Record): Promise<boolean> {
    const [attempt, commands] = await Promise.all([
      this.repository.findAttempt(command.execution_attempt_id),
      this.repository.listAttemptCommands(command.execution_attempt_id),
    ]);
    return !!attempt
      && !['succeeded', 'failed', 'cancelled'].includes(attempt.lifecycle_state)
      && commands.some((candidate) => candidate.operation === 'cancel'
        && candidate.command_sequence > command.command_sequence);
  }

  private withinWatchdogDeadline(
    command: ExperimentFoundationProviderCommandV2Record,
    attempt: ExperimentFoundationExecutionAttemptV2Record,
    taskSpec: ExperimentFoundationRealProviderExecutionV2Prerequisite['cells'][number]['task_spec'],
  ): boolean {
    if (command.operation !== 'sync' && command.operation !== 'reconcile') return false;
    const deadline = Date.parse(attempt.created_at)
      + (taskSpec.retry_snapshot.timeout_seconds * 1_000)
      + this.watchdogGraceMs;
    return Date.parse(this.now()) < deadline;
  }

  private async resolveExact(
    attempt: ExperimentFoundationExecutionAttemptV2Record,
    authorization: ExperimentFoundationExecutionAuthorizationV2,
  ): Promise<ResolvedRealProviderExactV1> {
    const prerequisite = await this.repository.resolveRealProviderRunCellPrerequisite(
      attempt.run_id,
      attempt.run_cell_id,
    );
    if (!prerequisite || prerequisite.cells.length !== 1 || !prerequisite.cells[0]) {
      throw scopeDrift('Exact real-provider RunCell prerequisite is missing.');
    }
    assertAttemptStillExact(attempt, prerequisite);
    const cell = prerequisite.cells[0];
    const persisted = await this.repository.findProviderPayload(attempt.provider_payload_id);
    if (!persisted || persisted.payload_hash !== attempt.provider_payload_hash) {
      throw scopeDrift('Committed real-provider payload is missing or drifted.');
    }
    const bundleRef = cell.task_spec.execution_bundle;
    const bundle = await this.executionBundleResolver.resolveActiveReadyExact({
      execution_bundle_revision_id: bundleRef.execution_bundle_revision_id,
      content_hash: bundleRef.content_hash,
    });
    if (authorization.provider === 'local_process') {
      if (!this.localProcess || bundle.revision.schema_version !== 'v4') {
        throw scopeDrift('Local-process execution requires a configured local runner and v4 ExecutionBundle.');
      }
      const profile = await this.localProcess.profileResolver(prerequisite, authorization);
      const materialized = this.localProcess.payloadService.rematerializeAndVerify({
        run: prerequisite.run,
        run_cell: cell.run_cell,
        task_spec: cell.task_spec,
        execution_bundle_revision: bundle.revision,
        provider_idempotency_key: attempt.provider_idempotency_key,
      }, profile, persisted);
      return { provider: 'local_process', prerequisite, cell, materialized };
    }
    if (!this.profileResolver) {
      throw scopeDrift('HF Jobs profile resolver is not configured.');
    }
    const profile = await this.profileResolver(prerequisite, authorization);
    const materialized = this.payloadService.rematerializeAndVerify({
      run: prerequisite.run,
      run_cell: cell.run_cell,
      task_spec: cell.task_spec,
      execution_bundle_revision: bundle.revision,
      provider_idempotency_key: attempt.provider_idempotency_key,
    }, profile, persisted);
    return { provider: 'hf_jobs', prerequisite, cell, materialized };
  }

  /** Reuse the consumed queue review; only a new create needs a current source recheck. */
  private async readQueueAcceptance(attempt: ExperimentFoundationExecutionAttemptV2Record,
    authorization: ExperimentFoundationExecutionAuthorizationV2, current: boolean | N7ReceiptSource | undefined, first: boolean) {
    const original = await this.repository.findRealProviderExecutionStart(attempt.run_id, attempt.workflow_business_key);
    const snapshot = original ? readN7QueueReceiptSnapshot(original, attempt.workflow_business_key) : null;
    if (!snapshot && !(first && current && typeof current === 'object')) return undefined; // receipt-free legacy execution
    if (!snapshot || !original?.attempts.some((item) => item.id === attempt.id
      && item.provider_payload_hash === attempt.provider_payload_hash && item.workflow_request_hash === attempt.workflow_request_hash)) {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Original queue acceptance is missing or outside this Attempt.');
    }
    if (first && current && typeof current === 'object' && 'deferred' in current && !snapshot.native_review
      && createN7DeferredCatalogue(readN7QueueNativeSource(current)).items.length > 0) {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Legacy queue acceptance cannot authorize current native obligations.');
    }
    if (first && (!snapshot.receipts[0]!.source || !current || typeof current !== 'object'
      || !matchesN7ReceiptSource(current, snapshot.receipts[0]!.source)
      || (snapshot.native_review && (stableStringify(readN7QueueNativeSource(current)) !== stableStringify(snapshot.native_review.source)
        || stableStringify(n7QueueAuthorizationRef(authorization)) !== stableStringify(snapshot.native_review.authorization_ref))))) {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Current execution source or authority differs from original queue acceptance.');
    }
    return snapshot.receipt_ref;
  }

  private async commitTransition(
    command: ExperimentFoundationProviderCommandV2Record,
    attempt: ExperimentFoundationExecutionAttemptV2Record,
    outcome: RealProviderTransportOutcomeV1,
    nextState: 'submitted' | 'running' | 'cancelled',
    nextOperation: 'reconcile' | null,
    queueAcceptance?: { receipt_ref?: TopicSelectionFunctionalRef; reason_code?: string },
  ): Promise<void> {
    const now = this.now();
    const [events, commands] = await Promise.all([
      this.repository.listAttemptEvents(attempt.id),
      this.repository.listAttemptCommands(attempt.id),
    ]);
    const nextAttempt = transitionAttempt(
      attempt,
      nextState,
      now,
      requireExternalRef(outcome),
      nextState === 'cancelled' ? 'operator_cancelled' : null,
    );
    const eventSequence = nextSequence(events.map((item) => item.event_sequence), 'event');
    const event = createExecutionAttemptEventV2Record({
      id: this.idGenerator('event', idSeed(attempt.id, eventSequence)),
      attempt: nextAttempt,
      sequence: eventSequence,
      eventType: nextState,
      priorState: attempt.lifecycle_state,
      nextState,
      commandId: command.id,
      reasonCode: nextState === 'cancelled' ? 'operator_cancelled' : queueAcceptance?.reason_code ?? null,
      observedProviderState: outcome.provider_stage,
      occurredAt: now,
      n7QueueAcceptanceRef: queueAcceptance?.receipt_ref,
    });
    const commandSequence = nextOperation
      ? nextSequence(commands.map((item) => item.command_sequence), 'command')
      : null;
    const nextCommand = nextOperation ? createProviderCommandV2Record({
      id: this.idGenerator('command', idSeed(attempt.id, commandSequence!)),
      attempt: nextAttempt,
      sequence: commandSequence!,
      operation: nextOperation,
      providerIdempotencyKey: `${attempt.id}:${nextOperation}:1`,
      externalJobRef: nextAttempt.external_job_ref,
      collectionAttemptId: null,
      cancellationReason: null,
      now,
    }) : undefined;
    await this.repository.commitCommandOutcome({
      command_id: command.id,
      lease_owner: this.leaseOwner,
      expected_lease_version: command.lease_version,
      committed_at: now,
      response_hash: outcome.response_hash,
      expected_attempt_state_version: attempt.state_version,
      next_attempt: nextAttempt,
      billable_time: outcome.billable_time,
      event,
      next_command: nextCommand,
    });
  }

  private async prepareCollection(
    command: ExperimentFoundationProviderCommandV2Record,
    attempt: ExperimentFoundationExecutionAttemptV2Record,
    outcome: RealProviderTransportOutcomeV1,
  ): Promise<void> {
    const now = this.now();
    const external = requireExternalRef(outcome);
    const externalHash = serverHashExperimentFoundationExternalJobRefV2(external);
    const [events, commands, collections] = await Promise.all([
      this.repository.listAttemptEvents(attempt.id),
      this.repository.listAttemptCommands(attempt.id),
      this.repository.listAttemptCollections(attempt.id),
    ]);
    const eventSequence = nextSequence(events.map((item) => item.event_sequence), 'event');
    const preparedEventSequence = increment(eventSequence, 'event');
    const commandSequence = nextSequence(
      commands.map((item) => item.command_sequence),
      'command',
    );
    const collectionSequence = increment(collections.length, 'collection');
    const nextAttempt = transitionAttempt(
      attempt,
      'succeeded',
      now,
      external,
      'real_provider_succeeded',
    );
    const succeededEvent = createExecutionAttemptEventV2Record({
      id: this.idGenerator('event', idSeed(attempt.id, eventSequence)),
      attempt: nextAttempt,
      sequence: eventSequence,
      eventType: 'succeeded',
      priorState: attempt.lifecycle_state,
      nextState: 'succeeded',
      commandId: command.id,
      reasonCode: 'real_provider_succeeded',
      observedProviderState: outcome.provider_stage,
      occurredAt: now,
    });
    const collectionId = this.idGenerator(
      'collection',
      idSeed(attempt.id, collectionSequence),
    );
    const collection: ExperimentFoundationCollectionAttemptV2Record = {
      id: collectionId,
      execution_attempt_id: attempt.id,
      provider_payload_id: attempt.provider_payload_id,
      provider_payload_hash: attempt.provider_payload_hash,
      external_job_ref: external.job_id,
      external_job_ref_hash: externalHash,
      external_job_ref_type: external.ref_type,
      external_job_ref_region_hash: null,
      external_job_ref_namespace_hash: external.namespace_hash,
      business_idempotency_key: `${attempt.id}:collection:1`,
      request_hash: serverHashExperimentFoundationProviderControlV2Semantic(
        'ExperimentFoundationRealProviderCollectionRequestV2',
        {
          execution_attempt_id: attempt.id,
          external_job_ref: external,
          provider_payload_hash: attempt.provider_payload_hash,
        },
      ),
      collection_state: 'prepared',
      state_version: 0,
      created_at: now,
      updated_at: now,
      terminal_at: null,
    };
    const preparedEvent = createExecutionAttemptEventV2Record({
      id: this.idGenerator('event', idSeed(attempt.id, preparedEventSequence)),
      attempt: nextAttempt,
      sequence: preparedEventSequence,
      eventType: 'collection_prepared',
      priorState: 'succeeded',
      nextState: 'succeeded',
      commandId: null,
      reasonCode: null,
      observedProviderState: outcome.provider_stage,
      occurredAt: now,
    });
    const collectCommand = createProviderCommandV2Record({
      id: this.idGenerator('command', idSeed(attempt.id, commandSequence)),
      attempt: nextAttempt,
      sequence: commandSequence,
      operation: 'collect',
      providerIdempotencyKey: `${attempt.id}:collect:1`,
      externalJobRef: external.job_id,
      collectionAttemptId: collectionId,
      cancellationReason: null,
      now,
    });
    await this.repository.prepareCollection({
      command_id: command.id,
      lease_owner: this.leaseOwner,
      expected_lease_version: command.lease_version,
      response_hash: outcome.response_hash,
      committed_at: now,
      expected_attempt_state_version: attempt.state_version,
      next_attempt: nextAttempt,
      billable_time: outcome.billable_time,
      succeeded_event: succeededEvent,
      collection,
      collection_prepared_event: preparedEvent,
      collect_command: collectCommand,
    });
  }

  private async commitCollection(
    command: ExperimentFoundationProviderCommandV2Record,
    attempt: ExperimentFoundationExecutionAttemptV2Record,
    collectSuccess: RealProviderCollectSuccessV1,
    exact: ResolvedRealProviderExactV1,
  ): Promise<void> {
    const outcome = collectSuccess.outcome;
    if (outcome.normalized_state !== 'succeeded' || !outcome.result_manifest_hash) {
      throw new Error('Real-provider collection returned no exact result manifest.');
    }
    const collection = (await this.repository.listAttemptCollections(attempt.id)).find(
      (item) => item.id === command.collection_attempt_id,
    );
    if (!collection || collection.collection_state !== 'prepared') {
      throw new Error('Real-provider CollectionAttempt is absent or not prepared.');
    }
    const now = this.now();
    const outputHash = outcome.result_manifest_hash;
    const output: ExperimentFoundationProvisionalOutputV2Record = {
      id: `real_provider_output_${outputHash.slice('sha256:'.length, 'sha256:'.length + 32)}`,
      collection_attempt_id: collection.id,
      ordinal: 1,
      output_kind: 'real_provider_result_envelope',
      output_manifest_schema_version: 'v1',
      output_class: 'diagnostic_only',
      redacted_manifest: {
        manifest_schema_version: 'v1',
        output_class: 'diagnostic_only',
        output_kind: 'real_provider_result_envelope',
        media_type: 'application/json',
        redacted_locator: `result-manifest://${outputHash}`,
      },
      output_hash: outputHash,
      created_at: now,
    };
    const preparation = await this.scientificSourcePreparationService.prepare({
        collect_success: collectSuccess,
        collection_attempt_id: collection.id,
        execution_attempt_id: attempt.id,
        run_manifest_hash: attempt.run_manifest_hash,
        run_cell: exact.cell.run_cell,
        task_spec: exact.cell.task_spec,
      });
    const provisionalOutputs: ExperimentFoundationProvisionalOutputV2Record[] = [output];
    if (preparation.status === 'sealed') {
      provisionalOutputs.push({
        id: preparation.source_output_id,
        collection_attempt_id: collection.id,
        ordinal: 2,
        output_kind: 'scientific_result_manifest',
        output_manifest_schema_version:
          'ExperimentFoundationScientificSourceManifest@v1',
        output_class: 'scientific_source',
        redacted_manifest: preparation.manifest,
        output_hash: preparation.source_output_hash,
        created_at: now,
      });
    }
    const nextCollection: ExperimentFoundationCollectionAttemptV2Record = {
      ...collection,
      collection_state: 'collected',
      state_version: increment(collection.state_version, 'collection'),
      updated_at: now,
      terminal_at: now,
    };
    const events = await this.repository.listAttemptEvents(attempt.id);
    const eventSequence = nextSequence(events.map((item) => item.event_sequence), 'event');
    const event = createExecutionAttemptEventV2Record({
      id: this.idGenerator('event', idSeed(attempt.id, eventSequence)),
      attempt,
      sequence: eventSequence,
      eventType: 'collection_collected',
      priorState: 'succeeded',
      nextState: 'succeeded',
      commandId: command.id,
      reasonCode: null,
      observedProviderState: outcome.provider_stage,
      occurredAt: now,
    });
    try {
      await this.repository.commitCollectionCompletion({
        collection_id: collection.id,
        command_id: command.id,
        lease_owner: this.leaseOwner,
        expected_lease_version: command.lease_version,
        response_hash: outcome.response_hash,
        committed_at: now,
        expected_collection_state_version: collection.state_version,
        next_collection: nextCollection,
        provisional_outputs: provisionalOutputs,
        event,
      });
    } catch (error) {
      if (preparation.status !== 'sealed' || isLeaseConflict(error)) throw error;
      if (error instanceof ExperimentFoundationExecutionV2ConstraintError) {
        throw new ExperimentFoundationScientificSourcePreparationErrorV1(
          'SCIENTIFIC_SOURCE_COMMIT_CONFLICT',
          false,
          'Scientific source atomic commit conflicted with durable authority.',
          { cause: error },
        );
      }
      throw new ExperimentFoundationScientificSourcePreparationErrorV1(
        'SCIENTIFIC_SOURCE_COMMIT_FAILED',
        error instanceof ExperimentFoundationTransientScientificSourceCommitErrorV1,
        'Scientific source atomic commit failed.',
        { cause: error },
      );
    }
  }

  private async cleanupAfterTimeout(
    command: ExperimentFoundationProviderCommandV2Record,
    attempt: ExperimentFoundationExecutionAttemptV2Record,
    exact: ResolvedRealProviderExactV1,
    attemptExternalRef: RealProviderExternalJobRefV1 | null,
  ): Promise<void> {
    if (!attemptExternalRef) {
      await this.commitFailure(
        command,
        attempt,
        'REAL_PROVIDER_CLEANUP_UNVERIFIED',
        null,
        'real_provider_cleanup_unverified',
      );
      return;
    }
    try {
      let cleanup: RealProviderTransportOutcomeV1;
      if (exact.provider === 'local_process') {
        if (!this.localProcess || attemptExternalRef.ref_type !== 'local_process_job') {
          throw new Error('Local-process cleanup ref or transport unavailable.');
        }
        cleanup = await this.localProcess.transport.cancel({
          materialized: exact.materialized,
          task_spec: exact.cell.task_spec,
          provider_idempotency_key: attempt.provider_idempotency_key,
          create_permitted: false,
          external_job_ref: attemptExternalRef,
        });
      } else {
        if (!this.transport || attemptExternalRef.ref_type !== 'hf_jobs_job') {
          throw new Error('HF cleanup ref or transport unavailable.');
        }
        cleanup = await this.transport.cancel({
          materialized: exact.materialized,
          task_spec: exact.cell.task_spec,
          provider_idempotency_key: attempt.provider_idempotency_key,
          create_permitted: false,
          external_job_ref: attemptExternalRef,
        });
      }
      if (cleanup.normalized_state !== 'cancelled') throw new Error('Cleanup did not stop the job.');
      await this.commitFailure(
        command,
        attempt,
        'REAL_PROVIDER_TIMEOUT',
        null,
        'real_provider_timeout',
        cleanup.response_hash,
        cleanup,
      );
    } catch (error) {
      await this.commitFailure(
        command,
        attempt,
        'REAL_PROVIDER_CLEANUP_UNVERIFIED',
        error,
        'real_provider_cleanup_unverified',
      );
    }
  }

  private async commitFailure(
    command: ExperimentFoundationProviderCommandV2Record,
    attempt: ExperimentFoundationExecutionAttemptV2Record,
    errorCode: string,
    error: unknown,
    terminalReason: ExperimentFoundationExecutionAttemptV2Record['terminal_reason_code'] =
      'real_provider_failed',
    responseHash?: string,
    outcome?: RealProviderTransportOutcomeV1,
    refusedBeforeProviderCall = false,
  ): Promise<void> {
    const now = this.now();
    // A refusal before the first submit reached HF created no job, so it settles at zero.
    const billableTime = outcome?.billable_time
      ?? (refusedBeforeProviderCall && command.operation === 'submit' && command.attempt_count === 1
        ? { started_at: now, finished_at: now }
        : undefined);
    const resolvedResponseHash = responseHash
      ?? serverHashExperimentFoundationProviderControlV2Semantic(
        'ExperimentFoundationRealProviderTerminalFailureV2',
        {
          command_hash: command.command_hash,
          error_code: errorCode,
          error_name: error instanceof Error ? error.name : 'UnknownError',
        },
      );
    if (command.operation === 'collect' && command.collection_attempt_id) {
      const collection = (await this.repository.listAttemptCollections(attempt.id)).find(
        (item) => item.id === command.collection_attempt_id,
      );
      if (!collection) {
        await this.terminalize(command, errorCode);
        return;
      }
      const events = await this.repository.listAttemptEvents(attempt.id);
      const nextCollection: ExperimentFoundationCollectionAttemptV2Record = {
        ...collection,
        collection_state: 'failed',
        state_version: increment(collection.state_version, 'collection'),
        updated_at: now,
        terminal_at: null,
      };
      const eventSequence = nextSequence(
        events.map((item) => item.event_sequence),
        'event',
      );
      const event = createExecutionAttemptEventV2Record({
        id: this.idGenerator('event', idSeed(attempt.id, eventSequence)),
        attempt,
        sequence: eventSequence,
        eventType: 'collection_failed',
        priorState: 'succeeded',
        nextState: 'succeeded',
        commandId: command.id,
        reasonCode: errorCode,
        observedProviderState: null,
        occurredAt: now,
      });
      await this.repository.commitCollectionCompletion({
        collection_id: collection.id,
        command_id: command.id,
        lease_owner: this.leaseOwner,
        expected_lease_version: command.lease_version,
        response_hash: resolvedResponseHash,
        command_terminal_error_code: errorCode,
        committed_at: now,
        expected_collection_state_version: collection.state_version,
        next_collection: nextCollection,
        provisional_outputs: [],
        event,
      });
      return;
    }
    if (isExecutionAttemptTerminal(attempt.lifecycle_state)) {
      await this.terminalize(command, errorCode);
      return;
    }
    const nextAttempt = transitionAttempt(
      attempt,
      'failed',
      now,
      outcome?.external_job_ref ?? externalRef(attempt),
      terminalReason,
    );
    const events = await this.repository.listAttemptEvents(attempt.id);
    const eventSequence = nextSequence(events.map((item) => item.event_sequence), 'event');
    const event = createExecutionAttemptEventV2Record({
      id: this.idGenerator('event', idSeed(attempt.id, eventSequence)),
      attempt: nextAttempt,
      sequence: eventSequence,
      eventType: 'failed',
      priorState: attempt.lifecycle_state,
      nextState: 'failed',
      commandId: command.id,
      reasonCode: errorCode,
      observedProviderState: null,
      occurredAt: now,
    });
    await this.repository.commitCommandOutcome({
      command_id: command.id,
      lease_owner: this.leaseOwner,
      expected_lease_version: command.lease_version,
      committed_at: now,
      response_hash: resolvedResponseHash,
      command_terminal_error_code: errorCode,
      expected_attempt_state_version: attempt.state_version,
      next_attempt: nextAttempt,
      billable_time: billableTime,
      event,
    });
  }

  private async release(command: ExperimentFoundationProviderCommandV2Record, errorCode: string, restoreUnsentSubmit = false) {
    const now = this.now();
    await this.repository.releaseCommand({
      command_id: command.id,
      lease_owner: this.leaseOwner,
      expected_lease_version: command.lease_version,
      released_at: now,
      next_attempt_at: addMilliseconds(now, retryDelayMs(command.attempt_count)),
      ...(restoreUnsentSubmit ? { restore_unsent_submit: true } : {}),
      error_code: errorCode,
    });
  }

  private async terminalize(command: ExperimentFoundationProviderCommandV2Record, errorCode: string) {
    await this.repository.terminalizeCommand({
      command_id: command.id,
      lease_owner: command.lease_owner === this.leaseOwner ? this.leaseOwner : null,
      expected_lease_version: command.lease_owner === this.leaseOwner
        ? command.lease_version
        : null,
      terminal_at: this.now(),
      error_code: errorCode,
    });
  }
}

function assertAttemptStillExact(
  attempt: ExperimentFoundationExecutionAttemptV2Record,
  prerequisite: ExperimentFoundationRealProviderExecutionV2Prerequisite,
): void {
  const cell = prerequisite.cells[0];
  if (
    !cell
    || attempt.run_id !== prerequisite.run.run_id
    || attempt.run_manifest_hash !== prerequisite.run.run_manifest_hash
    || attempt.run_cell_id !== cell.run_cell.run_cell_id
    || attempt.cell_key !== cell.run_cell.cell_key
    || attempt.training_task_spec_id !== cell.task_spec.training_task_spec_id
    || attempt.training_task_spec_hash !== cell.task_spec.task_spec_hash
    || attempt.external_pi_work_order_revision_id
      !== prerequisite.run.external_pi_work_order_revision_id
    || attempt.external_pi_work_order_revision_hash
      !== prerequisite.run.external_pi_work_order_revision_hash
    || attempt.external_pi_revision_sequence
      !== prerequisite.run.external_pi_branch_revision_sequence
    || attempt.implementation_project_id !== prerequisite.implementation_project_id
    || attempt.validation_cycle_id !== prerequisite.validation_cycle_id
    || attempt.external_pi_branch_id !== prerequisite.external_pi_branch_id
    || attempt.head_acknowledgement_inbox_id !== prerequisite.head_acknowledgement.inbox_id
  ) {
    throw scopeDrift('Real-provider Attempt no longer matches its exact RunCell lineage.');
  }
}

function transitionAttempt(
  attempt: ExperimentFoundationExecutionAttemptV2Record,
  nextState: ExperimentFoundationExecutionAttemptV2Record['lifecycle_state'],
  now: string,
  ref: RealProviderExternalJobRefV1 | null,
  terminalReason: ExperimentFoundationExecutionAttemptV2Record['terminal_reason_code'],
): ExperimentFoundationExecutionAttemptV2Record {
  return {
    ...attempt,
    lifecycle_state: nextState,
    state_version: increment(attempt.state_version, 'attempt'),
    external_job_ref: ref?.job_id ?? null,
    external_job_ref_hash: ref ? serverHashExperimentFoundationExternalJobRefV2(ref) : null,
    external_job_ref_type: ref?.ref_type ?? null,
    external_job_ref_region_hash: null,
    ...(ref ? { external_job_ref_namespace_hash: ref.namespace_hash } : {}),
    terminal_reason_code: terminalReason,
    updated_at: now,
    terminal_at: isExecutionAttemptTerminal(nextState) ? now : null,
  };
}

function externalRef(
  attempt: ExperimentFoundationExecutionAttemptV2Record,
): RealProviderExternalJobRefV1 | null {
  if (
    attempt.external_job_ref === null
    && attempt.external_job_ref_hash === null
    && (attempt.external_job_ref_type === null || attempt.external_job_ref_type === undefined)
    && (attempt.external_job_ref_namespace_hash === null
      || attempt.external_job_ref_namespace_hash === undefined)
  ) return null;
  if (
    !attempt.external_job_ref
    || (attempt.external_job_ref_type !== 'hf_jobs_job' && attempt.external_job_ref_type !== 'local_process_job')
    || !attempt.external_job_ref_namespace_hash
  ) throw scopeDrift('Real-provider external job reference is partial or has the wrong type.');
  const ref: RealProviderExternalJobRefV1 = {
    ref_type: attempt.external_job_ref_type,
    job_id: attempt.external_job_ref,
    namespace_hash: attempt.external_job_ref_namespace_hash,
  };
  if (serverHashExperimentFoundationExternalJobRefV2(ref) !== attempt.external_job_ref_hash) {
    throw scopeDrift('Real-provider external job reference hash drifted.');
  }
  return ref;
}

function requireExternalRef(
  outcome: RealProviderTransportOutcomeV1,
): RealProviderExternalJobRefV1 {
  if (!outcome.external_job_ref) throw new Error('Provider outcome has no external job reference.');
  return outcome.external_job_ref;
}

function isProviderTransportError(
  error: unknown,
): error is ExperimentFoundationHfJobsErrorV1 | ExperimentFoundationLocalProcessErrorV1 {
  return error instanceof ExperimentFoundationHfJobsErrorV1
    || error instanceof ExperimentFoundationLocalProcessErrorV1;
}

function commandCanRun(
  command: ExperimentFoundationProviderCommandV2Record,
  attempt: ExperimentFoundationExecutionAttemptV2Record,
): boolean {
  if (command.operation === 'submit') return attempt.lifecycle_state === 'prepared';
  if (command.operation === 'sync') return attempt.lifecycle_state === 'submitted';
  if (command.operation === 'reconcile' || command.operation === 'cancel') {
    return attempt.lifecycle_state === 'submitted' || attempt.lifecycle_state === 'running';
  }
  return command.operation === 'collect' && attempt.lifecycle_state === 'succeeded';
}

function emptyResult(): ExperimentFoundationRealProviderCommandV2WorkerResult {
  return { claimed_count: 0, completed_count: 0, released_count: 0, terminal_count: 0 };
}

function retryDelayMs(attemptCount: number): number {
  return Math.min(30_000, 1_000 * (2 ** Math.max(0, attemptCount - 1)));
}

function addMilliseconds(timestamp: string, milliseconds: number): string {
  return new Date(Date.parse(timestamp) + milliseconds).toISOString();
}

function increment(current: number, label: string): number {
  return incrementExperimentV2Int32Counter(
    current,
    `Real-provider ${label} counter`,
    (message) => new ExperimentFoundationExecutionV2ConstraintError(
      'EXECUTION_ATTEMPT_STATE_CONFLICT',
      message,
    ),
  );
}

function nextSequence(values: readonly number[], label: string): number {
  return nextExperimentV2Int32Sequence(
    values,
    `Real-provider ${label} sequence`,
    (message) => new ExperimentFoundationExecutionV2ConstraintError(
      'EXECUTION_ATTEMPT_STATE_CONFLICT',
      message,
    ),
  );
}

const REAL_PROVIDER_WORKER_ID_DOMAINS = {
  event: {
    prefix: 'ef_v2_real_event_',
    recordKind: 'EfV2RealProviderEventId',
    sequenceField: 'event_sequence',
  },
  command: {
    prefix: 'ef_v2_real_command_',
    recordKind: 'EfV2RealProviderCommandId',
    sequenceField: 'command_sequence',
  },
  collection: {
    prefix: 'ef_v2_real_collection_',
    recordKind: 'EfV2RealProviderCollectionId',
    sequenceField: 'collection_sequence',
  },
} as const;

function deterministicRealProviderWorkerId(
  kind: keyof typeof REAL_PROVIDER_WORKER_ID_DOMAINS,
  seed: string,
): string {
  const domain = REAL_PROVIDER_WORKER_ID_DOMAINS[kind];
  const separator = seed.lastIndexOf(':');
  const executionAttemptId = seed.slice(0, separator);
  const sequence = Number(seed.slice(separator + 1));
  const digest = serverHashExperimentV2SemanticContent({
    record_kind: domain.recordKind,
    schema_version: 'v1',
    hash_profile: EXPERIMENT_FOUNDATION_REAL_PROVIDER_CONTROL_HASH_PROFILE_V2,
    content: {
      execution_attempt_id: executionAttemptId,
      [domain.sequenceField]: sequence,
    },
  }).slice('sha256:'.length, 'sha256:'.length + 40);
  return `${domain.prefix}${digest}`;
}

function idSeed(executionAttemptId: string, sequence: number): string {
  return `${executionAttemptId}:${sequence}`;
}

function scopeDrift(message: string): ExperimentFoundationExecutionV2ConstraintError {
  return new ExperimentFoundationExecutionV2ConstraintError('EXECUTION_SCOPE_DRIFT', message);
}

function isLeaseConflict(error: unknown): boolean {
  return error instanceof ExperimentFoundationExecutionV2ConstraintError
    && error.reasonCode === 'PROVIDER_COMMAND_LEASE_CONFLICT';
}
