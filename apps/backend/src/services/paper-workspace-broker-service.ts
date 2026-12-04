import crypto from 'node:crypto';
import EventEmitter from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  NATIVE_CODEX_CLAIM_DISPOSITIONS,
  type ApproveProposalRequest,
  type CreatePaperWorkspaceTurnRequest,
  type NativeCodexClaimDisposition,
  type PaperWorkspaceAutonomyMode,
  type PaperWorkspaceCommandLedgerRecord,
  type PaperWorkspaceFileDiffSnapshotRecord,
  type PaperWorkspaceOperatorRunRecord,
  type PaperWorkspaceOrchestratorTraceStep,
  type PaperWorkspaceOriginChannel,
  type PaperWorkspacePendingProposalRecord,
  type PaperWorkspaceRecord,
  type PaperWorkspaceThreadEventRecord,
  type ReconcileWorkspaceCommandRequest,
  type RejectProposalRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type { TopicSelectionResearchContinuationEffectClass } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-research-checkpoint-contracts';
import { resolveRuntimeDir } from '@paper-engineering-assistant/shared/research-lifecycle/loopback-authority';
import {
  assertPathNotN7Protected,
  N7ProtectedAccessError,
  normalizeCanonicalPath,
  pathsOverlap,
  publishUnprotectedWorkspaceFileSafely,
  readUnprotectedFile,
  withOsFileLock,
} from '@paper-engineering-assistant/shared/research-lifecycle/n7-protected-access-guard';
import { AppError } from '../errors/app-error.js';
import { normalizeCanonicalDir } from '../repositories/in-memory-paper-workspace-repository.js';
import type { PaperWorkspaceRepository } from '../repositories/paper-workspace-repository.js';
import type { PaperWorkspaceProjectionService } from './paper-workspace-projection-service.js';
import {
  OperatorAdapterRegistry,
  type AuthorizedRoutineChainResult,
  type OperatorConversationTurnMessage,
  type OperatorProposedAction,
  type ResolvedWorkflowAdvanceTarget,
  validateBrokerAdvanceRequest,
} from './paper-workspace-operator-adapter.js';
import { deriveWorkflowTargetEffects } from './paper-workspace-workflow-orchestrator.js';
import {
  buildLiteratureDoiResolverUrl,
  normalizeLiteratureDoi,
} from './literature-work-identity.js';

export interface ContinuationEnvelopeCheckResult {
  decision: 'allow' | 'refresh_envelope' | 'stop_for_human' | 'require_confirmation';
  blockers: string[];
  manifest_rejected?: boolean;
}

export interface WorkflowAdvanceDispatchInput {
  workspace_id: string;
  title_card_id: string | null;
  command_id: string;
  workflow_run_id: string;
  expected_target_node_id: string;
  expected_source_hash: string;
  max_steps: 1;
  retry_node_id?: string;
  execution_spec?: { execution_mode: 'codex_cli'; model_option_id: string | null };
  /**
   * R6-P1-1 & R11-P1-2: Optional callback invoked ONLY AFTER the native orchestrator/coordinator
   * verifies the live workflow frontier and lock eligibility (before executing any mutation),
   * passing the exact native attempt identity (`dispatched_node_attempt_id`) to persist on the
   * command ledger before invoking the node.
   */
  onFrontierValidated?: (meta?: { dispatched_node_attempt_id?: string | null }) => Promise<void>;
}

export interface PaperWorkspaceBrokerDeps {
  workspaceRepo: PaperWorkspaceRepository;
  projectionService: PaperWorkspaceProjectionService;
  adapterRegistry?: OperatorAdapterRegistry;
  evaluateContinuation?: (input: {
    workspaceId: string;
    actionScope: string;
    sourceHash: string;
    targetNodeId?: string | null;
    proposedEffects?: TopicSelectionResearchContinuationEffectClass[];
    attempt: number;
  }) => Promise<ContinuationEnvelopeCheckResult>;
  dispatchWorkflowAdvance?: (
    input: WorkflowAdvanceDispatchInput,
  ) => Promise<Record<string, unknown>>;
  resolveWorkflowAdvanceTarget?: (
    workspace: {
      id: string;
      title_card_id: string | null;
      adopted_waiting_workflow_run_id: string | null;
    },
    requestedRunId: string | null,
  ) => Promise<ResolvedWorkflowAdvanceTarget | null>;
  rematerializeN7Checkpoint?: (
    workspace: PaperWorkspaceRecord,
    input: {
      expected_checkpoint_id: string;
      expected_target_snapshot_hash?: string | null;
      expected_workflow_run_id?: string | null;
    },
  ) => Promise<Record<string, unknown>>;
  reconcileNativeCodexClaim?: (
    claimArtifactId: string,
    input: { disposition: NativeCodexClaimDisposition; rationale: string },
  ) => Promise<Record<string, unknown>>;
  verifyWriterLease?: () => Promise<void>;
  runtimeDir?: string;
  onBeforeWorkspaceWritePublish?: (ctx: {
    commandId: string;
    targetPath: string;
    phase: 'before_lock' | 'before_rename' | 'after_rename' | 'after_link';
  }) => Promise<void>;
  now?: () => string;
}

const ALLOWED_BIBLIOGRAPHY_IMPORT_EXTENSIONS = new Set([
  '.bib',
  '.bibtex',
  '.ris',
  '.json',
  '.csv',
  '.txt',
]);

const FORBIDDEN_IMPORT_PATH_SEGMENTS = new Set([
  '.git',
  '.ssh',
  '.aws',
  '.gnupg',
  '.kube',
  '.codex',
  '.secrets-store',
  '.my-researcher-backups',
  '.my-researcher-conflicts',
]);

function isSensitiveImportBasename(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  if (
    lower === '.env'
    || lower.startsWith('.env.')
    || lower.endsWith('.token')
    || lower.endsWith('.pem')
    || lower.endsWith('.key')
    || lower.endsWith('.p12')
    || lower.endsWith('.pfx')
    || lower.endsWith('.identities.json')
    || lower === 'path-reservations.json'
    || lower.startsWith('desktop-privileged.')
    || lower === '.npmrc'
    || lower === '.netrc'
    || lower === '.pypirc'
    || lower === '.git-credentials'
    || lower === 'auth.json'
    || lower.startsWith('id_rsa')
    || lower.startsWith('id_ed25519')
    || lower.startsWith('id_ecdsa')
    || lower.startsWith('id_dsa')
    || lower.includes('credential')
    || lower.includes('secret')
    || lower.includes('keychain')
  ) {
    return true;
  }
  return false;
}

/**
 * R14-P2-1: Validate extension and canonical path before reading any local bibliography file.
 * Blocks runtime tokens/metadata, credential directories, VCS/secrets folders, and disallowed extensions.
 */
export async function validateLocalLiteratureImportFilePath(
  filePath: string,
  options?: { runtimeDir?: string },
): Promise<string> {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath.trim())) {
    throw new AppError(400, 'INVALID_PAYLOAD', 'file_path must be an absolute local path.');
  }
  const trimmed = filePath.trim();
  const rawExt = path.extname(trimmed).toLowerCase();
  if (!ALLOWED_BIBLIOGRAPHY_IMPORT_EXTENSIONS.has(rawExt)) {
    throw new AppError(
      400,
      'INVALID_PAYLOAD',
      `Unsupported bibliography import file extension "${rawExt || '(none)'}". Allowed: .bib, .bibtex, .ris, .json, .csv, .txt.`,
    );
  }

  let canonicalPath: string;
  try {
    const stat = await fs.lstat(trimmed);
    if (stat.isSymbolicLink()) {
      throw new AppError(403, 'FORBIDDEN', 'Symbolic links are not allowed for bibliography import files.');
    }
    canonicalPath = await fs.realpath(trimmed);
  } catch (err) {
    if (err instanceof AppError) throw err;
    canonicalPath = normalizeCanonicalPath(trimmed);
  }

  const canonicalExt = path.extname(canonicalPath).toLowerCase();
  if (!ALLOWED_BIBLIOGRAPHY_IMPORT_EXTENSIONS.has(canonicalExt)) {
    throw new AppError(
      400,
      'INVALID_PAYLOAD',
      `Resolved bibliography import file extension "${canonicalExt || '(none)'}" is not supported.`,
    );
  }

  const segments = canonicalPath
    .split(/[\\/]/)
    .filter(Boolean)
    .map((segment) => segment.toLowerCase());
  for (const segment of segments) {
    if (FORBIDDEN_IMPORT_PATH_SEGMENTS.has(segment)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        `Refused to read bibliography import file inside restricted directory "${segment}".`,
      );
    }
  }

  const baseName = path.basename(canonicalPath);
  if (isSensitiveImportBasename(baseName)) {
    throw new AppError(
      403,
      'FORBIDDEN',
      `Refused to read sensitive file "${baseName}" as a bibliography import.`,
    );
  }

  const runtimeDir = options?.runtimeDir ?? resolveRuntimeDir();
  const restrictedRoots: string[] = [runtimeDir];
  if (process.env.TOPIC_SELECTION_CODEX_HOME?.trim()) {
    restrictedRoots.push(process.env.TOPIC_SELECTION_CODEX_HOME.trim());
  }
  const homeDir = os.homedir();
  if (homeDir) {
    restrictedRoots.push(
      path.join(homeDir, '.ssh'),
      path.join(homeDir, '.aws'),
      path.join(homeDir, '.gnupg'),
      path.join(homeDir, '.kube'),
      path.join(homeDir, '.codex'),
      path.join(homeDir, '.config', 'gh'),
      path.join(homeDir, '.config', 'gcloud'),
      path.join(homeDir, '.docker'),
      path.join(homeDir, 'Library', 'Keychains'),
    );
  }
  for (const restricted of restrictedRoots) {
    if (pathsOverlap(canonicalPath, restricted)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Refused to read bibliography import file from a protected runtime or credential directory.',
      );
    }
  }

  return trimmed;
}

function sha256Hex(content: Buffer | string): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function buildUnifiedDiff(relPath: string, beforeText: string | null, afterText: string): string {
  const beforeLines = beforeText === null ? [] : beforeText.split('\n');
  const afterLines = afterText.split('\n');
  const out: string[] = [
    `--- ${beforeText === null ? '/dev/null' : `a/${relPath}`}`,
    `+++ b/${relPath}`,
    `@@ -1,${beforeLines.length} +1,${afterLines.length} @@`,
  ];
  for (const line of beforeLines) {
    out.push(`-${line}`);
  }
  for (const line of afterLines) {
    out.push(`+${line}`);
  }
  const text = out.join('\n') + '\n';
  return text.length > 64 * 1024 ? `${text.slice(0, 64 * 1024)}\n... (truncated)\n` : text;
}

function validateSafeRelPath(rawPath: string): string {
  const normalized = path.posix.normalize(String(rawPath).replace(/\\/g, '/')).replace(/^\/+/, '');
  if (
    normalized.length === 0
    || normalized === '.'
    || normalized === '..'
    || normalized.startsWith('../')
    || path.isAbsolute(rawPath)
  ) {
    throw new AppError(400, 'INVALID_PAYLOAD', `Invalid workspace relative path "${rawPath}".`);
  }
  const firstSegment = normalized.split('/')[0]?.toLowerCase() ?? '';
  if (
    firstSegment === '.my-researcher-backups'
    || firstSegment === '.my-researcher-conflicts'
    || firstSegment === '.git'
  ) {
    throw new AppError(
      403,
      'FORBIDDEN',
      `Writing to reserved workspace directory "${firstSegment}" is forbidden.`,
    );
  }
  return normalized;
}

export class PaperWorkspaceBrokerService {
  private readonly now: () => string;
  private readonly adapterRegistry: OperatorAdapterRegistry;
  private readonly eventBus = new EventEmitter();
  private readonly runningTurns = new Map<string, AbortController>();
  private readonly runSubmissionIds = new Map<string, string>();
  private readonly preCancelledSubmissionIds = new Map<
    string,
    { originChannel: PaperWorkspaceOriginChannel; expiresAt: number }
  >();
  private readonly inFlightTurnSettlements = new Map<string, Promise<void>>();
  private readonly pendingTurnSubmissions = new Map<
    string,
    {
      runId: string;
      clientSubmissionId: string | null;
      originChannel: PaperWorkspaceOriginChannel;
      controller: AbortController;
      settled: Promise<void>;
      outcome?:
        | {
            ok: true;
            value: {
              run: PaperWorkspaceOperatorRunRecord;
              user_message_id: string;
              assistant_message_id: string | null;
              pending_proposal_id: string | null;
              clamped_autonomy_mode: PaperWorkspaceAutonomyMode;
            };
          }
        | { ok: false; error: unknown };
    }
  >();

  constructor(private readonly deps: PaperWorkspaceBrokerDeps) {
    this.now = deps.now ?? (() => new Date().toISOString());
    this.adapterRegistry = deps.adapterRegistry ?? new OperatorAdapterRegistry();
    this.eventBus.setMaxListeners(100);
  }

  subscribeThreadEvents(
    threadId: string,
    listener: (event: PaperWorkspaceThreadEventRecord) => void,
  ): () => void {
    const channel = `thread:${threadId}`;
    this.eventBus.on(channel, listener);
    return () => {
      this.eventBus.off(channel, listener);
    };
  }

  private async emitAndPersistEvent(
    input: Parameters<PaperWorkspaceRepository['appendThreadEvent']>[0],
  ): Promise<PaperWorkspaceThreadEventRecord> {
    const event = await this.deps.workspaceRepo.appendThreadEvent(input);
    this.eventBus.emit(`thread:${input.thread_id}`, event);
    return event;
  }

  private async emitAndPersistEventIfRunRunning(
    input: Parameters<PaperWorkspaceRepository['appendThreadEvent']>[0],
  ): Promise<PaperWorkspaceThreadEventRecord | null> {
    const event = await this.deps.workspaceRepo.appendThreadEventIfRunRunning(input);
    if (event) {
      this.eventBus.emit(`thread:${input.thread_id}`, event);
    }
    return event;
  }

  async listThreadEventsForStream(
    workspaceId: string,
    threadId: string,
    afterSeq: number,
  ): Promise<{
    reset_required: boolean;
    snapshot_seq: number;
    events: PaperWorkspaceThreadEventRecord[];
  }> {
    const thread = await this.deps.workspaceRepo.findThreadById(threadId);
    if (!thread || thread.workspace_id !== workspaceId) {
      throw new AppError(404, 'NOT_FOUND', `Thread "${threadId}" not found in workspace.`);
    }
    const events = await this.deps.workspaceRepo.listThreadEventsAfter(threadId, afterSeq);
    // If the client's afterSeq falls behind pruned events, force a consistent REPEATABLE READ snapshot resync
    const firstAvailable = events[0]?.seq ?? thread.last_event_seq + 1;
    const resetRequired =
      afterSeq < thread.materialized_snapshot_seq
      && events.length > 0
      && firstAvailable > afterSeq + 1;

    return {
      reset_required: resetRequired,
      snapshot_seq: thread.materialized_snapshot_seq,
      events: resetRequired ? [] : events,
    };
  }

  /**
   * Starts a workspace conversation turn.
   * When originChannel === 'browser_fallback' (unauthenticated loopback browser),
   * autonomy_mode is unconditionally clamped to 'discuss_only'.
   */
  async startTurn(
    workspaceId: string,
    threadId: string,
    input: CreatePaperWorkspaceTurnRequest,
    context: { originChannel: PaperWorkspaceOriginChannel },
  ): Promise<{
    run: PaperWorkspaceOperatorRunRecord;
    user_message_id: string;
    assistant_message_id: string | null;
    pending_proposal_id: string | null;
    clamped_autonomy_mode: PaperWorkspaceAutonomyMode;
  }> {
    const content = input.content_markdown.trim();
    if (content.length === 0) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'content_markdown cannot be empty.');
    }

    // R8-P1-1, R9-P2-5 & R11-P2-3: Register the pre-admission cancellation handle BEFORE
    // ANY repository read (findWorkspaceById / findThreadById / projection / ledger check) so
    // Stop arriving while Send awaits its initial DB lookup still cancels and awaits settlement.
    // Keyed by `${workspaceId}:${threadId}` to prevent cross-workspace key collisions.
    const submissionKey = `${workspaceId}:${threadId}`;
    const runId = `pwor_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const userMessageId = `pwm_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const abortController = new AbortController();
    let resolveSettlement: (() => void) | null = null;
    const settlementPromise = new Promise<void>((resolve) => {
      resolveSettlement = resolve;
    });
    const clientSubmissionId =
      typeof input.client_submission_id === 'string' && input.client_submission_id.trim().length > 0
        ? input.client_submission_id.trim()
        : null;

    // R40-P2-1: Make startTurn idempotent by persisted client_submission_id on (workspaceId, threadId)
    // so retrying an uncertain/transport-dropped turn with the same submission ID replays the
    // admitted turn instead of creating a duplicate user message or operator run.
    const findExistingSubmissionTurn = async () => {
      if (!clientSubmissionId) return null;
      const existingMessages = await this.deps.workspaceRepo.listMessagesByThread(threadId);
      const matchedUserMsg = existingMessages.find(
        (msg) =>
          msg.role === 'user'
          && msg.operator_run_id
          && msg.bound_action_ref
          && msg.bound_action_ref.client_submission_id === clientSubmissionId,
      );
      if (!matchedUserMsg || !matchedUserMsg.operator_run_id) {
        return null;
      }
      const existingRun = await this.deps.workspaceRepo.findOperatorRunById(
        matchedUserMsg.operator_run_id,
      );
      if (!existingRun || existingRun.workspace_id !== workspaceId || existingRun.thread_id !== threadId) {
        return null;
      }
      const existingAssistantMsg = existingMessages.find(
        (msg) => msg.role === 'assistant' && msg.operator_run_id === existingRun.id,
      );
      const existingThread = await this.deps.workspaceRepo.findThreadById(threadId);
      const isValidAutonomyMode = (value: unknown): value is PaperWorkspaceAutonomyMode =>
        value === 'stop_at_human_gates'
        || value === 'confirm_each_step'
        || value === 'discuss_only'
        || value === 'auto_safe';
      let replayedAutonomyMode: PaperWorkspaceAutonomyMode | null = isValidAutonomyMode(
        matchedUserMsg.bound_action_ref?.autonomy_mode,
      )
        ? matchedUserMsg.bound_action_ref.autonomy_mode
        : null;
      if (!replayedAutonomyMode && typeof this.deps.workspaceRepo.listThreadEventsAfter === 'function') {
        const events = await this.deps.workspaceRepo.listThreadEventsAfter(threadId, 0);
        const committedEvent = events.find(
          (ev) =>
            ev.event_type === 'user_message_committed'
            && ev.operator_run_id === existingRun.id,
        );
        if (isValidAutonomyMode(committedEvent?.payload?.autonomy_mode)) {
          replayedAutonomyMode = committedEvent.payload.autonomy_mode;
        }
      }
      if (!replayedAutonomyMode) {
        replayedAutonomyMode =
          existingRun.origin_channel === 'browser_fallback'
            ? 'discuss_only'
            : (existingThread?.autonomy_mode ?? 'discuss_only');
      }
      return {
        run: existingRun,
        user_message_id: matchedUserMsg.id,
        assistant_message_id: existingAssistantMsg?.id ?? null,
        pending_proposal_id: existingRun.pending_proposal_id ?? null,
        clamped_autonomy_mode: replayedAutonomyMode,
      };
    };

    // R41-P2-1: Synchronously check & claim the per-thread admission slot BEFORE any await
    // (including findExistingSubmissionTurn) so two overlapping requests with the same
    // client_submission_id can never interleave lookup -> commit -> settle and run twice.
    const activePending = this.pendingTurnSubmissions.get(submissionKey);
    if (activePending) {
      if (clientSubmissionId && activePending.clientSubmissionId === clientSubmissionId) {
        await activePending.settled;
        if (activePending.outcome?.ok) {
          return activePending.outcome.value;
        }
        const replayed = await findExistingSubmissionTurn();
        if (replayed) {
          return replayed;
        }
        if (activePending.outcome && !activePending.outcome.ok) {
          throw activePending.outcome.error;
        }
        throw new AppError(
          409,
          'CONCURRENT_TURN_ACTIVE',
          `Thread "${threadId}" already has an operator turn submission in progress.`,
        );
      }
      throw new AppError(
        409,
        'CONCURRENT_TURN_ACTIVE',
        `Thread "${threadId}" already has an operator turn submission in progress.`,
      );
    }

    const pendingEntry: {
      runId: string;
      clientSubmissionId: string | null;
      originChannel: PaperWorkspaceOriginChannel;
      controller: AbortController;
      settled: Promise<void>;
      outcome?:
        | {
            ok: true;
            value: {
              run: PaperWorkspaceOperatorRunRecord;
              user_message_id: string;
              assistant_message_id: string | null;
              pending_proposal_id: string | null;
              clamped_autonomy_mode: PaperWorkspaceAutonomyMode;
            };
          }
        | { ok: false; error: unknown };
    } = {
      runId,
      clientSubmissionId,
      originChannel: context.originChannel,
      controller: abortController,
      settled: settlementPromise,
    };
    this.pendingTurnSubmissions.set(submissionKey, pendingEntry);
    this.runningTurns.set(runId, abortController);
    if (clientSubmissionId) {
      this.runSubmissionIds.set(runId, clientSubmissionId);
    }
    this.inFlightTurnSettlements.set(runId, settlementPromise);
    const traceSteps: PaperWorkspaceOrchestratorTraceStep[] = [];
    let accumulatedText = '';
    let createdProposalId: string | null = null;
    let runCreated = false;

    try {
      if (clientSubmissionId) {
        const existingTurn = await findExistingSubmissionTurn();
        if (existingTurn) {
          pendingEntry.outcome = { ok: true, value: existingTurn };
          return existingTurn;
        }
      }
      // R24-P2-2: If an explicit Stop carrying this exact client_submission_id reached the backend
      // before this Send request arrived, honor it immediately without starting any DB/model work.
      if (clientSubmissionId) {
        const nowMs = Date.now();
        for (const [key, entry] of this.preCancelledSubmissionIds.entries()) {
          if (entry.expiresAt <= nowMs) {
            this.preCancelledSubmissionIds.delete(key);
          }
        }
        const tombstoneKey = `${workspaceId}:${threadId}:${clientSubmissionId}`;
        const tombstone = this.preCancelledSubmissionIds.get(tombstoneKey);
        if (
          tombstone
          && tombstone.expiresAt > nowMs
          && (tombstone.originChannel === 'desktop_privileged'
            || context.originChannel === 'browser_fallback')
        ) {
          this.preCancelledSubmissionIds.delete(tombstoneKey);
          throw new AppError(
            409,
            'GATE_CONSTRAINT_FAILED',
            'Operator turn was interrupted before admission.',
          );
        }
      }
      if (abortController.signal.aborted) {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Operator turn was interrupted before admission.');
      }

      const workspace = await this.deps.workspaceRepo.findWorkspaceById(workspaceId);
      if (abortController.signal.aborted) {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Operator turn was interrupted before admission.');
      }
      if (!workspace) {
        throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${workspaceId}" not found.`);
      }
      const thread = await this.deps.workspaceRepo.findThreadById(threadId);
      if (abortController.signal.aborted) {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Operator turn was interrupted before admission.');
      }
      if (!thread || thread.workspace_id !== workspaceId) {
        throw new AppError(404, 'NOT_FOUND', `Thread "${threadId}" not found in workspace.`);
      }
      // R23-P2-3: Never admit new turns on an archived thread.
      if (thread.thread_status === 'archived') {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          `Thread "${threadId}" is archived and cannot accept new turns.`,
        );
      }

      // Project authoritative live status first so research-rejected papers are strictly audit-read-only
      const preTurnProjection = await this.deps.projectionService.projectWorkspace(workspace, {
        includeRuntimeSlotCoverage: false,
      });
      if (abortController.signal.aborted) {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Operator turn was interrupted before admission.');
      }
      const isRejectedPaper =
        workspace.shelf_status === 'rejected' || preTurnProjection.shelf_status === 'rejected';

      // Fail-closed: clamp browser fallback and research-rejected papers to discuss_only
      const effectiveMode: PaperWorkspaceAutonomyMode =
        context.originChannel === 'browser_fallback' || isRejectedPaper
          ? 'discuss_only'
          : (input.autonomy_mode ?? thread.autonomy_mode);

      if (effectiveMode !== 'discuss_only') {
        const ambiguous = await this.deps.workspaceRepo.listCommandLedgersByWorkspace(workspaceId, {
          claimStatuses: ['ambiguous'],
        });
        if (ambiguous.length > 0) {
          throw new AppError(
            409,
            'WORKSPACE_AMBIGUOUS_COMMAND_BLOCKED',
            'Cannot run non-discussion turn while unreconciled ambiguous commands exist on this workspace.',
            { ambiguous_command_ids: ambiguous.map((c) => c.id) },
          );
        }
      }

      if (abortController.signal.aborted) {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Operator turn was interrupted before admission.');
      }

      const provider = input.provider ?? thread.provider;
      const adapter = this.adapterRegistry.getAdapter(provider);
      const now = this.now();

      const liveLineage =
        typeof this.deps.projectionService.resolveLivePromotedLineage === 'function'
          ? await this.deps.projectionService.resolveLivePromotedLineage(workspace)
          : {
              paper_project_id: workspace.paper_project_id,
              implementation_project_id: workspace.implementation_project_id,
            };

      // R42-P2-3: Recheck abort immediately after the async lineage lookup and before creating the
      // operator run or committing user_message_committed so Stop landing during lineage resolution
      // leaves zero persisted run/message.
      if (abortController.signal.aborted) {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Operator turn was interrupted before admission.');
      }

      const run = await this.deps.workspaceRepo.createOperatorRun({
        id: runId,
        workspace_id: workspaceId,
        thread_id: threadId,
        origin_channel: context.originChannel,
        provider,
        title_card_id: workspace.title_card_id,
        accepted_bridge_id: workspace.accepted_bridge_id,
        paper_project_id: liveLineage.paper_project_id,
        implementation_project_id: liveLineage.implementation_project_id,
        originating_workflow_run_id: workspace.adopted_waiting_workflow_run_id,
        run_status: 'running',
        now,
      });
      runCreated = true;

      if (abortController.signal.aborted) {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Operator turn was interrupted before message commit.');
      }

      await this.emitAndPersistEvent({
        thread_id: threadId,
        operator_run_id: runId,
        event_type: 'user_message_committed',
        payload: {
          message_id: userMessageId,
          content_markdown: content,
          origin_channel: context.originChannel,
          autonomy_mode: effectiveMode,
          ...(clientSubmissionId ? { client_submission_id: clientSubmissionId } : {}),
        },
        materialize: {
          message: {
            id: userMessageId,
            operator_run_id: runId,
            role: 'user',
            content_markdown: content,
            bound_action_ref: {
              ...(clientSubmissionId ? { client_submission_id: clientSubmissionId } : {}),
              autonomy_mode: effectiveMode,
            },
          },
          thread_status: 'running',
        },
        now,
      });

      if (abortController.signal.aborted) {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Operator turn was interrupted before execution started.');
      }

      const [projection, threadMessages] = await Promise.all([
        this.deps.projectionService.projectWorkspace(workspace, {
          includeRuntimeSlotCoverage: false,
        }),
        this.deps.workspaceRepo.listMessagesByThread(threadId),
      ]);

      if (abortController.signal.aborted) {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Operator turn was interrupted before adapter invocation.');
      }
      // Supply bounded prior conversation history (excluding the just-persisted current user message)
      const MAX_HISTORY_MESSAGES = 20;
      const MAX_HISTORY_CHARS = 12_000;
      const priorMessages = threadMessages.filter((m) => m.id !== userMessageId);
      const boundedHistory: OperatorConversationTurnMessage[] = [];
      let totalChars = 0;
      for (let i = priorMessages.length - 1; i >= 0 && boundedHistory.length < MAX_HISTORY_MESSAGES; i -= 1) {
        const msg = priorMessages[i]!;
        const text = msg.content_markdown.slice(0, 2000);
        if (totalChars + text.length > MAX_HISTORY_CHARS && boundedHistory.length > 0) {
          break;
        }
        totalChars += text.length;
        boundedHistory.unshift({ role: msg.role, content_markdown: text });
      }

      const turnResult = await adapter.runTurn({
        run_id: runId,
        workspace,
        thread_id: threadId,
        user_message: content,
        conversation_history: boundedHistory,
        autonomy_mode: effectiveMode,
        projection,
        signal: abortController.signal,
        resolveWorkflowAdvanceTarget: this.deps.resolveWorkflowAdvanceTarget
          ? (requestedRunId) => this.deps.resolveWorkflowAdvanceTarget!(workspace, requestedRunId)
          : undefined,
        executeAuthorizedRoutineChain:
          (effectiveMode === 'stop_at_human_gates' || effectiveMode === 'auto_safe')
          && this.deps.resolveWorkflowAdvanceTarget
          && this.deps.dispatchWorkflowAdvance
            ? (requestedRunId) =>
                this.runAuthorizedRoutineChain(
                  workspace,
                  threadId,
                  runId,
                  requestedRunId,
                  abortController.signal,
                  async (step) => {
                    traceSteps.push(step);
                    await this.emitAndPersistEvent({
                      thread_id: threadId,
                      operator_run_id: runId,
                      event_type: 'trace_step',
                      payload: { step },
                      materialize: {
                        run_id: runId,
                        orchestrator_trace: [...traceSteps],
                      },
                      now: this.now(),
                    });
                  },
                )
            : undefined,
        emitTrace: async (step) => {
          traceSteps.push(step);
          await this.emitAndPersistEvent({
            thread_id: threadId,
            operator_run_id: runId,
            event_type: 'trace_step',
            payload: { step },
            materialize: {
              run_id: runId,
              orchestrator_trace: [...traceSteps],
            },
            now: this.now(),
          });
        },
        emitTextDelta: async (delta) => {
          accumulatedText += delta;
          await this.emitAndPersistEvent({
            thread_id: threadId,
            operator_run_id: runId,
            event_type: 'assistant_delta',
            payload: { delta },
            materialize: {
              run_id: runId,
              partial_assistant_text: accumulatedText,
            },
            now: this.now(),
          });
        },
        proposeAction: async (proposal: OperatorProposedAction) => {
          const liveThread = await this.deps.workspaceRepo.findThreadById(threadId);
          if (effectiveMode === 'discuss_only' || liveThread?.autonomy_mode === 'discuss_only') {
            throw new AppError(
              403,
              'FORBIDDEN',
              'Proposals cannot be created in discuss_only mode.',
            );
          }
          const effectiveProposalMode: PaperWorkspaceAutonomyMode =
            liveThread?.autonomy_mode === 'confirm_each_step'
              ? 'confirm_each_step'
              : effectiveMode;
          if (proposal.target_action_scope === 'topic_selection.advance_single_step') {
            const commandPayload =
              proposal.payload.command_request !== undefined
                ? proposal.payload.command_request
                : proposal.payload;
            validateBrokerAdvanceRequest(commandPayload);
          }
          const proposalId = `pwpp_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
          const saved = await this.deps.workspaceRepo.createPendingProposal({
            id: proposalId,
            workspace_id: workspaceId,
            thread_id: threadId,
            operator_run_id: runId,
            proposal_kind: proposal.proposal_kind,
            command_class: proposal.command_class,
            target_action_scope: proposal.target_action_scope,
            payload: {
              ...proposal.payload,
              autonomy_mode: effectiveProposalMode,
            },
            preview_hash: proposal.preview_hash ?? null,
            source_hash: proposal.source_hash,
            now: this.now(),
          });
          createdProposalId = saved.id;
          await this.emitAndPersistEvent({
            thread_id: threadId,
            operator_run_id: runId,
            event_type: 'proposal_created',
            payload: { proposal: saved },
            now: this.now(),
          });
          return saved.id;
        },
      });

      const completedAt = this.now();
      const assistantMessageId = `pwm_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

      await this.deps.workspaceRepo.updateOperatorRun(runId, {
        provider_thread_id: turnResult.provider_thread_id,
        provider_turn_id: turnResult.provider_turn_id,
        pending_proposal_id: turnResult.pending_proposal_id ?? createdProposalId,
        now: completedAt,
      });

      // R12-P2-3: Evaluate abort status right before the single atomic terminal commit so
      // Stop arriving during updateOperatorRun yields one consistent terminal outcome
      // rather than conflicting completed + interrupted_recoverable writes.
      const wasInterrupted = abortController.signal.aborted;
      const ambiguousOnRun = wasInterrupted
        ? (
            await this.deps.workspaceRepo.listCommandLedgersByWorkspace(workspaceId, {
              claimStatuses: ['ambiguous'],
            })
          ).some((c) => c.operator_run_id === runId)
        : false;
      const finalRunStatus = wasInterrupted
        ? ambiguousOnRun
          ? 'interrupted_ambiguous'
          : 'interrupted_recoverable'
        : turnResult.waiting_human
          ? 'waiting_human'
          : 'completed';
      const finalThreadStatus = wasInterrupted
        ? ambiguousOnRun
          ? 'interrupted_ambiguous'
          : 'interrupted_recoverable'
        : turnResult.waiting_human
          ? 'waiting_human'
          : 'idle';

      await this.emitAndPersistEvent({
        thread_id: threadId,
        operator_run_id: runId,
        event_type: wasInterrupted ? 'turn_cancelled' : 'turn_completed',
        payload: {
          message_id: assistantMessageId,
          run_status: finalRunStatus,
          pending_proposal_id: turnResult.pending_proposal_id ?? createdProposalId,
        },
        materialize: {
          run_id: runId,
          run_status: finalRunStatus,
          partial_assistant_text: turnResult.assistant_markdown,
          orchestrator_trace: traceSteps,
          ...(wasInterrupted
            ? {
                error_code: ambiguousOnRun
                  ? 'WORKSPACE_AMBIGUOUS_COMMAND_BLOCKED'
                  : 'OPERATOR_TURN_INTERRUPTED',
                error_message: ambiguousOnRun
                  ? '本轮在存在结果未明的高影响命令时被中断，请先人工核对并和解。'
                  : '本轮已按你的请求停止，已完成的工作记录已保存，可安全从保存位置继续。',
              }
            : {}),
          ended_at: completedAt,
          thread_status: finalThreadStatus,
          clear_active_run: wasInterrupted ? false : !turnResult.waiting_human,
          message: {
            id: assistantMessageId,
            operator_run_id: runId,
            role: 'assistant',
            content_markdown: turnResult.assistant_markdown,
            orchestrator_trace: traceSteps,
            bound_action_ref:
              (turnResult.pending_proposal_id ?? createdProposalId)
                ? { proposal_id: turnResult.pending_proposal_id ?? createdProposalId }
                : null,
          },
        },
        now: completedAt,
      });

      const finalRun = await this.deps.workspaceRepo.findOperatorRunById(runId);
      const turnResponse = {
        run: finalRun ?? run,
        user_message_id: userMessageId,
        assistant_message_id: assistantMessageId,
        pending_proposal_id: turnResult.pending_proposal_id ?? createdProposalId,
        clamped_autonomy_mode: effectiveMode,
      };
      pendingEntry.outcome = { ok: true, value: turnResponse };
      return turnResponse;
    } catch (error) {
      pendingEntry.outcome = { ok: false, error };
      if (!runCreated) {
        throw error;
      }
      // R14-P1-3: If the single-writer DB lease was lost mid-turn, propagate 503 immediately
      // without attempting further fenced writes on the deposed writer.
      if (error instanceof AppError && error.errorCode === 'WORKSPACE_WRITER_LEASE_LOST') {
        throw error;
      }
      const failedAt = this.now();
      const isCancelled = abortController.signal.aborted;
      const errCode = error instanceof AppError ? error.errorCode : 'OPERATOR_TURN_FAILED';
      const errMsg = error instanceof Error ? error.message : String(error);

      // R13-P2-2: Real Codex adapters throw on AbortSignal. Use the same ledger-aware
      // classification (interrupted_ambiguous vs interrupted_recoverable) and retain the
      // active_run + saved trace/partial text so reopening the thread displays recovery state.
      if (isCancelled) {
        const ambiguousOnRun = (
          await this.deps.workspaceRepo.listCommandLedgersByWorkspace(workspaceId, {
            claimStatuses: ['ambiguous'],
          })
        ).some((c) => c.operator_run_id === runId);
        const interruptedStatus = ambiguousOnRun
          ? 'interrupted_ambiguous'
          : 'interrupted_recoverable';
        const interruptedCode = ambiguousOnRun
          ? 'WORKSPACE_AMBIGUOUS_COMMAND_BLOCKED'
          : 'OPERATOR_TURN_INTERRUPTED';
        const interruptedMessage = ambiguousOnRun
          ? '本轮在存在结果未明的高影响命令时被中断，请先人工核对并和解。'
          : '本轮已按你的请求停止，已完成的工作记录已保存，可安全从保存位置继续。';

        await this.emitAndPersistEvent({
          thread_id: threadId,
          operator_run_id: runId,
          event_type: 'turn_cancelled',
          payload: {
            run_status: interruptedStatus,
            error_code: interruptedCode,
            error_message: interruptedMessage,
          },
          materialize: {
            run_id: runId,
            run_status: interruptedStatus,
            partial_assistant_text: accumulatedText,
            orchestrator_trace: traceSteps,
            error_code: interruptedCode,
            error_message: interruptedMessage,
            ended_at: failedAt,
            thread_status: interruptedStatus,
            clear_active_run: false,
          },
          now: failedAt,
        });
        throw error;
      }

      await this.emitAndPersistEvent({
        thread_id: threadId,
        operator_run_id: runId,
        event_type: 'turn_failed',
        payload: { error_code: errCode, error_message: errMsg },
        materialize: {
          run_id: runId,
          run_status: 'failed',
          partial_assistant_text: accumulatedText,
          orchestrator_trace: traceSteps,
          error_code: errCode,
          error_message: errMsg,
          ended_at: failedAt,
          thread_status: 'idle',
          clear_active_run: true,
        },
        now: failedAt,
      });
      throw error;
    } finally {
      if (this.pendingTurnSubmissions.get(submissionKey) === pendingEntry) {
        this.pendingTurnSubmissions.delete(submissionKey);
      }
      this.runningTurns.delete(runId);
      this.runSubmissionIds.delete(runId);
      this.inFlightTurnSettlements.delete(runId);
      if (resolveSettlement) (resolveSettlement as () => void)();
    }
  }

  /**
   * Interrupts the active run on a thread.
   * Security invariant: a browser_fallback caller can NEVER interrupt a desktop_privileged run.
   * R23-P2-4: When expectedRunId and/or expectedSubmissionId is supplied, verifies the target run
   * or pending submission matches before aborting so a delayed Stop for turn A never cancels turn B.
   */
  async interruptThread(
    workspaceId: string,
    threadId: string,
    context: {
      originChannel: PaperWorkspaceOriginChannel;
      expectedRunId?: string | null;
      expectedSubmissionId?: string | null;
    },
  ): Promise<{ interrupted_run_id: string | null; stop_confirmed: boolean }> {
    const thread = await this.deps.workspaceRepo.findThreadById(threadId);
    if (!thread || thread.workspace_id !== workspaceId) {
      throw new AppError(404, 'NOT_FOUND', `Thread "${threadId}" not found in workspace.`);
    }
    const expectedRunId =
      typeof context.expectedRunId === 'string' && context.expectedRunId.trim().length > 0
        ? context.expectedRunId.trim()
        : null;
    const expectedSubmissionId =
      typeof context.expectedSubmissionId === 'string' && context.expectedSubmissionId.trim().length > 0
        ? context.expectedSubmissionId.trim()
        : null;
    const matchesTarget = (candidateRunId: string, candidateSubmissionId: string | null): boolean => {
      if (!expectedRunId && !expectedSubmissionId) {
        return true;
      }
      if (expectedRunId && candidateRunId === expectedRunId) {
        return true;
      }
      if (expectedSubmissionId && candidateSubmissionId && candidateSubmissionId === expectedSubmissionId) {
        return true;
      }
      return false;
    };

    const run = thread.active_operator_run_id
      ? await this.deps.workspaceRepo.findOperatorRunById(thread.active_operator_run_id)
      : null;
    if (!run || run.run_status !== 'running') {
      // R9-P2-5, R10-P1-4 & R11-P2-3: Check pending pre-admission turn submissions whenever there
      // is NO currently running run — including when a prior turn left `waiting_human` or while
      // startTurn is awaiting initial workspace/thread lookup.
      const pending = this.pendingTurnSubmissions.get(`${workspaceId}:${threadId}`);
      if (pending) {
        if (!matchesTarget(pending.runId, pending.clientSubmissionId)) {
          return { interrupted_run_id: null, stop_confirmed: true };
        }
        if (
          context.originChannel === 'browser_fallback'
          && pending.originChannel === 'desktop_privileged'
        ) {
          throw new AppError(
            403,
            'FORBIDDEN',
            'An unauthenticated browser fallback session cannot interrupt a desktop-privileged operator run.',
          );
        }
        if (!pending.controller.signal.aborted) {
          pending.controller.abort(new Error('Interrupted during pre-admission via API'));
        }
        const settled = await Promise.race([
          pending.settled.then(() => true),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1500).unref()),
        ]);
        return { interrupted_run_id: pending.runId, stop_confirmed: settled };
      }
      if (expectedSubmissionId) {
        const nowMs = Date.now();
        for (const [key, entry] of this.preCancelledSubmissionIds.entries()) {
          if (entry.expiresAt <= nowMs) {
            this.preCancelledSubmissionIds.delete(key);
          }
        }
        this.preCancelledSubmissionIds.set(`${workspaceId}:${threadId}:${expectedSubmissionId}`, {
          originChannel: context.originChannel,
          expiresAt: nowMs + 30_000,
        });
      }
      return { interrupted_run_id: null, stop_confirmed: true };
    }

    const activeSubmissionId = this.runSubmissionIds.get(run.id) ?? null;
    if (!matchesTarget(run.id, activeSubmissionId)) {
      if (expectedSubmissionId) {
        const nowMs = Date.now();
        for (const [key, entry] of this.preCancelledSubmissionIds.entries()) {
          if (entry.expiresAt <= nowMs) {
            this.preCancelledSubmissionIds.delete(key);
          }
        }
        this.preCancelledSubmissionIds.set(`${workspaceId}:${threadId}:${expectedSubmissionId}`, {
          originChannel: context.originChannel,
          expiresAt: nowMs + 30_000,
        });
      }
      return { interrupted_run_id: null, stop_confirmed: true };
    }

    if (
      context.originChannel === 'browser_fallback'
      && run.origin_channel === 'desktop_privileged'
    ) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'An unauthenticated browser fallback session cannot interrupt a desktop-privileged operator run.',
      );
    }

    const ctrl = this.runningTurns.get(run.id);
    const settlement = this.inFlightTurnSettlements.get(run.id);
    if (ctrl && !ctrl.signal.aborted) {
      ctrl.abort(new Error('Interrupted via API'));
    }
    const adapter = this.adapterRegistry.getAdapter(run.provider);
    await adapter.interruptTurn(run.id);

    let stopConfirmed = !settlement;
    if (settlement) {
      stopConfirmed = await Promise.race([
        settlement.then(() => true),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1500).unref()),
      ]);
    }

    const now = this.now();
    if (stopConfirmed) {
      // R12-P2-3 & R43-P1-1: Each turn must have a single terminal outcome. Append turn_interrupted
      // atomically only while the run is still active & running so settlement races never overwrite
      // an already-settled run or emit contradictory receipts.
      const settledRun = await this.deps.workspaceRepo.findOperatorRunById(run.id);
      if (!settledRun || settledRun.run_status === 'running') {
        const hasAmbiguousOnRun = (
          await this.deps.workspaceRepo.listCommandLedgersByWorkspace(workspaceId, {
            claimStatuses: ['ambiguous'],
          })
        ).some((c) => c.operator_run_id === run.id);
        await this.emitAndPersistEventIfRunRunning({
          thread_id: threadId,
          operator_run_id: run.id,
          event_type: 'turn_interrupted',
          payload: {
            interrupted_by: context.originChannel,
            stop_confirmed: true,
            cancellation_state: 'confirmed_stopped',
          },
          materialize: {
            run_id: run.id,
            run_status: hasAmbiguousOnRun ? 'interrupted_ambiguous' : 'interrupted_recoverable',
            ended_at: now,
            thread_status: hasAmbiguousOnRun ? 'interrupted_ambiguous' : 'idle',
            clear_active_run: !hasAmbiguousOnRun,
          },
          now,
        });
      }
    } else {
      // R43-P1-1: Do NOT clear active_operator_run_id while the adapter is still settling, AND
      // append turn_interrupt_requested ONLY if the run is still active & running inside the same
      // atomic transaction so a late Stop event can never receive a higher seq than turn_cancelled
      // / turn_completed and lock the composer in Stop.
      const appended = await this.emitAndPersistEventIfRunRunning({
        thread_id: threadId,
        operator_run_id: run.id,
        event_type: 'turn_interrupt_requested',
        payload: {
          interrupted_by: context.originChannel,
          stop_confirmed: false,
          cancellation_state: 'cancel_requested',
        },
        now,
      });
      if (!appended) {
        stopConfirmed = true;
      }
    }
    return { interrupted_run_id: run.id, stop_confirmed: stopConfirmed };
  }

  async listProposals(workspaceId: string): Promise<PaperWorkspacePendingProposalRecord[]> {
    const workspace = await this.deps.workspaceRepo.findWorkspaceById(workspaceId);
    if (!workspace) {
      throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${workspaceId}" not found.`);
    }
    return this.deps.workspaceRepo.listPendingProposalsByWorkspace(workspaceId);
  }

  async listCommands(workspaceId: string): Promise<PaperWorkspaceCommandLedgerRecord[]> {
    const workspace = await this.deps.workspaceRepo.findWorkspaceById(workspaceId);
    if (!workspace) {
      throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${workspaceId}" not found.`);
    }
    return this.deps.workspaceRepo.listCommandLedgersByWorkspace(workspaceId);
  }

  private async evaluateContinuationWithRefresh(input: {
    workspaceId: string;
    actionScope: string;
    sourceHash: string;
    targetNodeId?: string | null;
    proposedEffects: TopicSelectionResearchContinuationEffectClass[];
  }): Promise<ContinuationEnvelopeCheckResult | null> {
    if (!this.deps.evaluateContinuation) {
      return null;
    }
    let check: ContinuationEnvelopeCheckResult | null = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      check = await this.deps.evaluateContinuation({
        workspaceId: input.workspaceId,
        actionScope: input.actionScope,
        sourceHash: input.sourceHash,
        targetNodeId: input.targetNodeId ?? null,
        proposedEffects: input.proposedEffects,
        attempt,
      });
      if (check.decision !== 'refresh_envelope') {
        break;
      }
    }
    return check;
  }

  /**
   * Chains authorized deterministic routine one-step dispatches (`max_steps: 1` per ledgered step)
   * until hitting a human gate, an effect requiring confirmation (e.g. provider_or_material_cost),
   * an unmet precondition, or completion. Required by R8 without relaxing the one-step dispatch bound.
   */
  private async runAuthorizedRoutineChain(
    workspace: PaperWorkspaceRecord,
    threadId: string,
    operatorRunId: string,
    requestedRunId: string | null,
    signal?: AbortSignal,
    emitTrace?: (step: PaperWorkspaceOrchestratorTraceStep) => Promise<void>,
  ): Promise<AuthorizedRoutineChainResult> {
    const MAX_ROUTINE_CHAIN_STEPS = 6;
    const executedSteps: AuthorizedRoutineChainResult['executed_steps'] = [];
    if (!this.deps.resolveWorkflowAdvanceTarget || !this.deps.dispatchWorkflowAdvance) {
      return { executed_steps: executedSteps, next_confirmation_target: null, stopped_reason: 'unwired' };
    }

    const readLiveAutonomyMode = async (): Promise<PaperWorkspaceAutonomyMode | null> => {
      const liveThread = await this.deps.workspaceRepo.findThreadById(threadId);
      return liveThread?.autonomy_mode ?? null;
    };

    for (let stepIdx = 0; stepIdx < MAX_ROUTINE_CHAIN_STEPS; stepIdx += 1) {
      if (signal?.aborted) {
        return { executed_steps: executedSteps, next_confirmation_target: null, stopped_reason: 'interrupted' };
      }

      // R48-P1-1: Recheck live persisted thread autonomy mode before EVERY automatic workflow step
      // so switching to discuss_only or confirm_each_step mid-chain takes effect immediately.
      const preStepMode = await readLiveAutonomyMode();
      if (preStepMode === 'discuss_only') {
        return { executed_steps: executedSteps, next_confirmation_target: null, stopped_reason: 'autonomy_restricted' };
      }

      const projection = await this.deps.projectionService.projectWorkspace(workspace, {
        includeRuntimeSlotCoverage: false,
      });
      if (workspace.shelf_status === 'rejected' || projection.shelf_status === 'rejected') {
        return { executed_steps: executedSteps, next_confirmation_target: null, stopped_reason: 'rejected' };
      }
      if (projection.active_gate.gate_kind !== 'none') {
        return { executed_steps: executedSteps, next_confirmation_target: null, stopped_reason: 'human_gate_reached' };
      }

      const target = await this.deps.resolveWorkflowAdvanceTarget(workspace, requestedRunId);
      if (!target) {
        return { executed_steps: executedSteps, next_confirmation_target: null, stopped_reason: 'no_target' };
      }

      if (signal?.aborted) {
        return { executed_steps: executedSteps, next_confirmation_target: null, stopped_reason: 'interrupted' };
      }

      const requestedEffects =
        target.requested_effects && target.requested_effects.length > 0
          ? target.requested_effects
          : deriveWorkflowTargetEffects(target.expected_target_node_id, {
              executionSpec: target.execution_spec ?? null,
            });

      const postTargetMode = await readLiveAutonomyMode();
      if (postTargetMode === 'discuss_only') {
        return { executed_steps: executedSteps, next_confirmation_target: null, stopped_reason: 'autonomy_restricted' };
      }
      if (postTargetMode === 'confirm_each_step') {
        return {
          executed_steps: executedSteps,
          next_confirmation_target: {
            ...target,
            requested_effects: requestedEffects,
          },
          stopped_reason: 'confirmation_required',
        };
      }

      const check = await this.evaluateContinuationWithRefresh({
        workspaceId: workspace.id,
        actionScope: 'topic_selection.advance_single_step',
        sourceHash: target.expected_source_hash,
        targetNodeId: target.expected_target_node_id,
        proposedEffects: requestedEffects,
      });

      if (signal?.aborted) {
        return { executed_steps: executedSteps, next_confirmation_target: null, stopped_reason: 'interrupted' };
      }

      if (
        check
        && (check.manifest_rejected || check.blockers.includes('HUMAN_DECISION_BOUNDARY_REACHED'))
      ) {
        return { executed_steps: executedSteps, next_confirmation_target: null, stopped_reason: 'human_gate_reached' };
      }

      const hasConfirmationEffect = requestedEffects.some(
        (effect) => effect !== 'deterministic_local_write',
      );
      if (
        hasConfirmationEffect
        || (check
          && (check.decision === 'stop_for_human' || check.decision === 'require_confirmation'))
      ) {
        return {
          executed_steps: executedSteps,
          next_confirmation_target: {
            ...target,
            requested_effects: requestedEffects,
          },
          stopped_reason: 'confirmation_required',
        };
      }
      if (check && check.decision !== 'allow') {
        return { executed_steps: executedSteps, next_confirmation_target: null, stopped_reason: 'envelope_stale' };
      }

      const validated = validateBrokerAdvanceRequest({
        workflow_run_id: target.workflow_run_id,
        expected_target_node_id: target.expected_target_node_id,
        expected_source_hash: target.expected_source_hash,
        max_steps: 1,
        ...(target.retry_node_id ? { retry_node_id: target.retry_node_id } : {}),
        ...(target.execution_spec ? { execution_spec: target.execution_spec } : {}),
      });

      if (signal?.aborted) {
        return { executed_steps: executedSteps, next_confirmation_target: null, stopped_reason: 'interrupted' };
      }

      const now = this.now();
      const commandId = `pwcl_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const requestHash = sha256Hex(JSON.stringify(validated));
      let routineClaimed = false;
      let routineCancelledAfterClaim = false;
      let restrictedModeAtClaim: 'discuss_only' | 'confirm_each_step' | null = null;
      const claimRoutineCommandOnce = async (meta?: { dispatched_node_attempt_id?: string | null }) => {
        if (routineClaimed) return;
        if (signal?.aborted) {
          throw new AppError(
            409,
            'GATE_CONSTRAINT_FAILED',
            'Routine workflow step was cancelled before dispatch.',
          );
        }
        // R48-P1-1 & R49-P1-1: Final live thread autonomy check both before and atomically inside
        // createCommandLedger (under PaperWorkspaceThread FOR SHARE lock) so a concurrent PATCH to
        // discuss_only / confirm_each_step can never race past automatic workflow dispatch.
        const claimTimeMode = await readLiveAutonomyMode();
        if (claimTimeMode === 'discuss_only' || claimTimeMode === 'confirm_each_step') {
          restrictedModeAtClaim = claimTimeMode;
          throw new AppError(
            409,
            'GATE_CONSTRAINT_FAILED',
            `Automatic workflow step halted because thread autonomy mode changed to "${claimTimeMode}".`,
          );
        }
        try {
          await this.deps.workspaceRepo.createCommandLedger({
            id: commandId,
            operator_run_id: operatorRunId,
            workspace_id: workspace.id,
            thread_id: threadId,
            action_scope: 'topic_selection.advance_single_step',
            target_source_hash: validated.expected_source_hash,
            idempotency_key: `auto:${operatorRunId}:${stepIdx}:${validated.expected_source_hash}`,
            canonical_request: {
              ...(validated as unknown as Record<string, unknown>),
              ...(meta?.dispatched_node_attempt_id
                ? { dispatched_node_attempt_id: meta.dispatched_node_attempt_id }
                : {}),
            },
            request_hash: requestHash,
            claim_status: 'claimed',
            required_thread_autonomy_modes: ['stop_at_human_gates', 'auto_safe'],
            now,
          });
        } catch (claimErr) {
          if (
            claimErr instanceof AppError
            && claimErr.details?.reason_code === 'THREAD_AUTONOMY_MODE_RESTRICTED'
          ) {
            const currentMode = claimErr.details.current_autonomy_mode;
            if (currentMode === 'discuss_only' || currentMode === 'confirm_each_step') {
              restrictedModeAtClaim = currentMode;
            }
          }
          throw claimErr;
        }
        routineClaimed = true;
        // R6-P2-1: Recheck cancellation AFTER createCommandLedger commits so a Stop arriving
        // during claim persistence neither dispatches the step nor leaves an ambiguous/orphaned claim!
        if (signal?.aborted) {
          await this.deps.workspaceRepo.updateCommandLedger(commandId, {
            expected_current_status: 'claimed',
            claim_status: 'failed_recoverable',
            receipt_ref: {
              error_code: 'INTERRUPTED_BEFORE_DISPATCH',
              message: 'Routine workflow step was cancelled before dispatch.',
            },
            now: this.now(),
          });
          routineCancelledAfterClaim = true;
          throw new AppError(
            409,
            'GATE_CONSTRAINT_FAILED',
            'Routine workflow step was cancelled before dispatch.',
          );
        }
      };

      try {
        const receipt = await this.deps.dispatchWorkflowAdvance({
          workspace_id: workspace.id,
          title_card_id: workspace.title_card_id,
          command_id: commandId,
          workflow_run_id: validated.workflow_run_id,
          expected_target_node_id: validated.expected_target_node_id,
          expected_source_hash: validated.expected_source_hash,
          max_steps: 1,
          retry_node_id: validated.retry_node_id,
          execution_spec: validated.execution_spec,
          onFrontierValidated: claimRoutineCommandOnce,
        });
        if (!routineClaimed) {
          await claimRoutineCommandOnce();
        }
        const label = target.summary_hint || validated.expected_target_node_id;
        // R6-P2-3: Distinguish a blocked/retry/loopback harness attempt from an admitted advance!
        if (receipt.advanced === false) {
          await this.deps.workspaceRepo.updateCommandLedger(commandId, {
            expected_current_status: 'claimed',
            claim_status: 'failed_recoverable',
            receipt_ref: receipt,
            now: this.now(),
          });
          if (emitTrace) {
            await emitTrace({
              id: `trace_${crypto.randomUUID().slice(0, 8)}`,
              label: `节点未推进：${label}`,
              status: 'failed',
              detail: `${String(receipt.gate_status ?? 'blocked')}/${String(receipt.route_decision ?? 'blocked')}`,
              node_id: validated.expected_target_node_id,
              recorded_at: this.now(),
            });
          }
          return {
            executed_steps: executedSteps,
            next_confirmation_target: null,
            stopped_reason: 'error',
          };
        }
        await this.deps.workspaceRepo.updateCommandLedger(commandId, {
          expected_current_status: 'claimed',
          claim_status: 'completed',
          receipt_ref: receipt,
          now: this.now(),
        });
        executedSteps.push({
          target_node_id: validated.expected_target_node_id,
          summary: label,
          receipt,
        });
        if (emitTrace) {
          await emitTrace({
            id: `trace_${crypto.randomUUID().slice(0, 8)}`,
            label: `已自动推进：${label}`,
            status: 'completed',
            detail: validated.expected_target_node_id,
            node_id: validated.expected_target_node_id,
            recorded_at: this.now(),
          });
        }
      } catch (err) {
        if (restrictedModeAtClaim === 'confirm_each_step') {
          return {
            executed_steps: executedSteps,
            next_confirmation_target: {
              ...target,
              requested_effects: requestedEffects,
            },
            stopped_reason: 'confirmation_required',
          };
        }
        if (restrictedModeAtClaim === 'discuss_only') {
          return {
            executed_steps: executedSteps,
            next_confirmation_target: null,
            stopped_reason: 'autonomy_restricted',
          };
        }
        if (!routineClaimed || routineCancelledAfterClaim) {
          return {
            executed_steps: executedSteps,
            next_confirmation_target: null,
            stopped_reason: signal?.aborted ? 'interrupted' : 'precondition_unmet',
          };
        }
        const isDeterministic =
          err instanceof AppError
          && (err.statusCode === 400 || err.statusCode === 404 || err.statusCode === 409);
        const nextStatus = isDeterministic ? 'failed_recoverable' : 'ambiguous';
        await this.deps.workspaceRepo.updateCommandLedger(commandId, {
          expected_current_status: 'claimed',
          claim_status: nextStatus,
          receipt_ref: {
            error_code: err instanceof AppError ? err.errorCode : 'DISPATCH_INTERRUPTED',
            message: err instanceof Error ? err.message : String(err),
          },
          now: this.now(),
        });
        if (emitTrace) {
          await emitTrace({
            id: `trace_${crypto.randomUUID().slice(0, 8)}`,
            label: `常规推进已停顿：${target.summary_hint || validated.expected_target_node_id}`,
            status: 'blocked',
            detail: err instanceof Error ? err.message : String(err),
            node_id: validated.expected_target_node_id,
            recorded_at: this.now(),
          });
        }
        return {
          executed_steps: executedSteps,
          next_confirmation_target: null,
          stopped_reason: isDeterministic ? 'precondition_unmet' : 'ambiguous_error',
        };
      }
    }

    return { executed_steps: executedSteps, next_confirmation_target: null, stopped_reason: 'step_budget_reached' };
  }

  /**
   * Privileged single-use proposal approval:
   * - Re-evaluates continuation envelope for workflow_continuing proposals (auto-refreshing ENVELOPE_STALE
   *   up to 2 times) with real derived effects, applies the exact-approval exception ONLY to
   *   CONFIRMATION_REQUIRED_EFFECT, and NEVER exempts HUMAN_DECISION_BOUNDARY_REACHED or manifest rejection.
   * - Executes workspace_write_confirm under per-workspace OS lock verifying beforeSha256 & N7 guard.
   */
  async approveProposal(
    workspaceId: string,
    proposalId: string,
    input: ApproveProposalRequest = {},
  ): Promise<{
    proposal: PaperWorkspacePendingProposalRecord;
    command: PaperWorkspaceCommandLedgerRecord;
    diff_snapshot?: PaperWorkspaceFileDiffSnapshotRecord;
    chained_steps?: Array<{ target_node_id: string; summary: string; receipt: Record<string, unknown> }>;
    next_pending_proposal_id?: string | null;
    continuation_error?: { code: string; message: string };
  }> {
    const workspace = await this.deps.workspaceRepo.findWorkspaceById(workspaceId);
    if (!workspace) {
      throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${workspaceId}" not found.`);
    }
    const proposal = await this.deps.workspaceRepo.findPendingProposalById(proposalId);
    if (!proposal || proposal.workspace_id !== workspaceId) {
      throw new AppError(404, 'NOT_FOUND', `Pending proposal "${proposalId}" not found.`);
    }
    if (proposal.status !== 'pending') {
      throw new AppError(
        409,
        'PROPOSAL_NOT_PENDING',
        `Proposal "${proposalId}" is "${proposal.status}" and cannot be approved.`,
      );
    }

    // Enforce D12 audit-read-only boundary at approval time as well (including proposals created before rejection)
    const liveProjection = await this.deps.projectionService.projectWorkspace(workspace, {
      includeRuntimeSlotCoverage: false,
    });
    if (workspace.shelf_status === 'rejected' || liveProjection.shelf_status === 'rejected') {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        'A research-rejected paper is audit-read-only and cannot approve mutating proposals.',
      );
    }

    // R12-P2-2: Block proposal approval while any ambiguous command remains unreconciled
    // (also re-enforced atomically inside claimProposalAndCreateCommandLedger).
    const ambiguousCommands = await this.deps.workspaceRepo.listCommandLedgersByWorkspace(
      workspaceId,
      { claimStatuses: ['ambiguous'] },
    );
    if (ambiguousCommands.length > 0) {
      throw new AppError(
        409,
        'WORKSPACE_AMBIGUOUS_COMMAND_BLOCKED',
        'Workspace has unreconciled ambiguous commands; reconcile them before approving proposals.',
        { ambiguous_command_ids: ambiguousCommands.map((c) => c.id) },
      );
    }

    const extractCommandPayload = () =>
      proposal.payload.command_request !== undefined
        ? proposal.payload.command_request
        : (() => {
            const {
              summary: _ignoredSummary,
              requested_effects: _ignoredEffects,
              autonomy_mode: _ignoredMode,
              ...rest
            } = proposal.payload;
            return rest;
          })();

    // Re-evaluate live continuation envelope for workflow_continuing actions with real derived effects
    if (proposal.command_class === 'workflow_continuing' && this.deps.evaluateContinuation) {
      const storedEffects = Array.isArray(proposal.payload.requested_effects)
        ? proposal.payload.requested_effects.filter(
            (e): e is TopicSelectionResearchContinuationEffectClass => typeof e === 'string',
          )
        : [];
      const rawCmd = extractCommandPayload();
      const rawCmdRecord =
        rawCmd && typeof rawCmd === 'object' ? (rawCmd as Record<string, unknown>) : null;
      const targetNodeId =
        rawCmdRecord && typeof rawCmdRecord.expected_target_node_id === 'string'
          ? String(rawCmdRecord.expected_target_node_id)
          : '';
      const rawExecutionSpec =
        rawCmdRecord && rawCmdRecord.execution_spec && typeof rawCmdRecord.execution_spec === 'object'
          ? (rawCmdRecord.execution_spec as { execution_mode?: string | null })
          : null;
      const proposedEffects: TopicSelectionResearchContinuationEffectClass[] =
        storedEffects.length > 0
          ? storedEffects
          : targetNodeId
            ? deriveWorkflowTargetEffects(targetNodeId, { executionSpec: rawExecutionSpec })
            : ['deterministic_local_write'];

      const check = await this.evaluateContinuationWithRefresh({
        workspaceId,
        actionScope: proposal.target_action_scope,
        sourceHash: proposal.source_hash,
        targetNodeId: targetNodeId || null,
        proposedEffects,
      });
      if (check) {
        if (check.decision === 'refresh_envelope') {
          // Exhausted refresh_envelope retries: reject as stale and keep proposal pending!
          throw new AppError(
            409,
            'PROPOSAL_STALE',
            'Continuation envelope remained stale after maximum refresh retries; proposal remains pending.',
            {
              decision: check.decision,
              blockers: check.blockers,
            },
          );
        }
        const hasUnexemptedBlockers =
          Boolean(check.manifest_rejected)
          || check.blockers.includes('HUMAN_DECISION_BOUNDARY_REACHED')
          || check.blockers.some((b) => b !== 'CONFIRMATION_REQUIRED_EFFECT');
        // Exact-approval exception (02-architecture.md:85): exempt ONLY CONFIRMATION_REQUIRED_EFFECT
        // for the explicitly approved confirmation-requiring proposal, never suppressing human gates or other blockers.
        const isExactApprovalExempt =
          check.decision === 'stop_for_human'
          && !hasUnexemptedBlockers
          && check.blockers.includes('CONFIRMATION_REQUIRED_EFFECT')
          && proposedEffects.some((e) => e !== 'deterministic_local_write');

        if (hasUnexemptedBlockers || (check.decision === 'stop_for_human' && !isExactApprovalExempt)) {
          // Proposal stays UNCONSUMED!
          throw new AppError(
            409,
            'GATE_CONSTRAINT_FAILED',
            'Continuation envelope re-evaluation hit HUMAN_DECISION_BOUNDARY_REACHED or manifest rejection; workflow_continuing proposal cannot bypass human decision gates.',
            {
              blockers: check.blockers,
              manifest_rejected: check.manifest_rejected ?? false,
            },
          );
        }
        if (check.decision !== 'allow' && !isExactApprovalExempt) {
          throw new AppError(
            409,
            'PROPOSAL_STALE',
            'Continuation envelope remained unverified after maximum refresh retries; proposal remains pending.',
            {
              decision: check.decision,
              blockers: check.blockers,
            },
          );
        }
      }
    }

    if (proposal.proposal_kind === 'workspace_write_confirm') {
      return this.executeWorkspaceWriteProposal(workspace.id, workspace.workspace_dir, proposal, input);
    }

    // Standard domain/workflow proposal: validate first, claim ledger BEFORE dispatch,
    // invoke native coordinator, and mark completed ONLY after receiving native result.
    if (proposal.command_class === 'workflow_continuing') {
      const validated = validateBrokerAdvanceRequest(extractCommandPayload());
      if (!this.deps.dispatchWorkflowAdvance) {
        throw new AppError(
          503,
          'GATE_CONSTRAINT_FAILED',
          'Workflow advance coordinator dispatcher is not wired in this runtime.',
        );
      }

      const now = this.now();
      const requestHash = sha256Hex(JSON.stringify(validated));
      const commandId = `pwcl_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

      // R6-P1-1: Defer consuming the proposal and creating the command ledger until the
      // orchestrator/coordinator validates the live workflow frontier under its lock.
      let claimed = false;
      let consumedProposal: PaperWorkspacePendingProposalRecord | null = null;
      const claimProposalAndLedgerOnce = async (meta?: { dispatched_node_attempt_id?: string | null }) => {
        if (claimed) return;
        const result = await this.deps.workspaceRepo.claimProposalAndCreateCommandLedger({
          proposal_id: proposal.id,
          workspace_id: workspaceId,
          command: {
            id: commandId,
            operator_run_id: proposal.operator_run_id,
            workspace_id: workspaceId,
            thread_id: proposal.thread_id,
            action_scope: proposal.target_action_scope,
            target_source_hash: proposal.source_hash,
            idempotency_key: `proposal:${proposal.id}`,
            canonical_request: {
              ...(validated as unknown as Record<string, unknown>),
              ...(meta?.dispatched_node_attempt_id
                ? { dispatched_node_attempt_id: meta.dispatched_node_attempt_id }
                : {}),
            },
            request_hash: requestHash,
            claim_status: 'claimed',
            now,
          },
          now,
        });
        claimed = true;
        consumedProposal = result.proposal;
      };

      let originalCommandSettled = false;
      try {
        const receipt = await this.deps.dispatchWorkflowAdvance({
          workspace_id: workspace.id,
          title_card_id: workspace.title_card_id,
          command_id: commandId,
          workflow_run_id: validated.workflow_run_id,
          expected_target_node_id: validated.expected_target_node_id,
          expected_source_hash: validated.expected_source_hash,
          max_steps: 1,
          retry_node_id: validated.retry_node_id,
          execution_spec: validated.execution_spec,
          onFrontierValidated: claimProposalAndLedgerOnce,
        });

        // Compatibility fallback for minimal unit-test dispatch stubs that do not call onFrontierValidated.
        if (!claimed) {
          await claimProposalAndLedgerOnce();
        }
        const consumed = consumedProposal!;
        const completedAt = this.now();

        // R6-P2-3: If the native node attempt ran but ended in blocked/retry/loopback (did NOT advance),
        // record the ledger honestly as failed_recoverable and do NOT mark completed or chain further steps!
        if (receipt.advanced === false) {
          const haltedCommand = await this.deps.workspaceRepo.updateCommandLedger(commandId, {
            expected_current_status: 'claimed',
            claim_status: 'failed_recoverable',
            receipt_ref: receipt,
            now: completedAt,
          });
          originalCommandSettled = true;
          await this.emitAndPersistEvent({
            thread_id: proposal.thread_id,
            operator_run_id: proposal.operator_run_id,
            event_type: 'proposal_failed',
            payload: {
              proposal_id: proposal.id,
              command_id: haltedCommand.id,
              claim_status: 'failed_recoverable',
              receipt_ref: receipt,
            },
            materialize: {
              thread_status: 'idle',
              clear_active_run: true,
            },
            now: completedAt,
          });
          return {
            proposal: consumed,
            command: haltedCommand,
          };
        }

        const completedCommand = await this.deps.workspaceRepo.updateCommandLedger(commandId, {
          expected_current_status: 'claimed',
          claim_status: 'completed',
          receipt_ref: receipt,
          now: completedAt,
        });
        originalCommandSettled = true;

        // R8 + R5-P1-1 + R7-P2-5: After settling the approved workflow step independently, attempt
        // any immediately-following authorized routine steps inside an isolated try/catch so a
        // follow-up error (e.g. another thread claimed the next step) never fails the already
        // completed approval or attempts an invalid CAS from 'claimed' on the completed command.
        const thread = await this.deps.workspaceRepo.findThreadById(proposal.thread_id);
        const proposalMode =
          typeof proposal.payload.autonomy_mode === 'string'
            ? (proposal.payload.autonomy_mode as PaperWorkspaceAutonomyMode)
            : thread?.autonomy_mode;
        const allowsPostApprovalChain =
          (proposalMode === 'stop_at_human_gates' || proposalMode === 'auto_safe')
          && thread?.autonomy_mode !== 'confirm_each_step'
          && thread?.autonomy_mode !== 'discuss_only';
        let chainedSteps: AuthorizedRoutineChainResult['executed_steps'] = [];
        let nextPendingProposalId: string | null = null;
        let continuationError: { code: string; message: string } | null = null;
        if (allowsPostApprovalChain && this.deps.resolveWorkflowAdvanceTarget) {
          try {
            const chain = await this.runAuthorizedRoutineChain(
              workspace,
              proposal.thread_id,
              proposal.operator_run_id,
              validated.workflow_run_id,
            );
            chainedSteps = chain.executed_steps;
            if (chain.next_confirmation_target) {
              const postChainThread = await this.deps.workspaceRepo.findThreadById(proposal.thread_id);
              if (postChainThread?.autonomy_mode !== 'discuss_only') {
                const nextValidated = validateBrokerAdvanceRequest({
                  workflow_run_id: chain.next_confirmation_target.workflow_run_id,
                  expected_target_node_id: chain.next_confirmation_target.expected_target_node_id,
                  expected_source_hash: chain.next_confirmation_target.expected_source_hash,
                  max_steps: 1,
                  ...(chain.next_confirmation_target.retry_node_id
                    ? { retry_node_id: chain.next_confirmation_target.retry_node_id }
                    : {}),
                  ...(chain.next_confirmation_target.execution_spec
                    ? { execution_spec: chain.next_confirmation_target.execution_spec }
                    : {}),
                });
                const nextEffects =
                  chain.next_confirmation_target.requested_effects
                  ?? deriveWorkflowTargetEffects(nextValidated.expected_target_node_id, {
                    executionSpec: nextValidated.execution_spec ?? null,
                  });
                const nextProp = await this.deps.workspaceRepo.createPendingProposal({
                  id: `pwpp_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
                  workspace_id: workspaceId,
                  thread_id: proposal.thread_id,
                  operator_run_id: proposal.operator_run_id,
                  proposal_kind: 'domain_action_confirm',
                  command_class: 'workflow_continuing',
                  target_action_scope: 'topic_selection.advance_single_step',
                  payload: {
                    summary:
                      chain.next_confirmation_target.summary_hint
                      || '推进下一项需确认研究步骤',
                    requested_effects: nextEffects,
                    command_request: nextValidated,
                    ...(postChainThread?.autonomy_mode
                      ? { autonomy_mode: postChainThread.autonomy_mode }
                      : {}),
                  },
                  source_hash: nextValidated.expected_source_hash,
                  now: this.now(),
                });
                nextPendingProposalId = nextProp.id;
                await this.emitAndPersistEvent({
                  thread_id: proposal.thread_id,
                  operator_run_id: proposal.operator_run_id,
                  event_type: 'proposal_created',
                  payload: { proposal: nextProp },
                  now: this.now(),
                });
              }
            }
          } catch (chainErr) {
            continuationError = {
              code: chainErr instanceof AppError ? chainErr.errorCode : 'CONTINUATION_CHAIN_FAILED',
              message: chainErr instanceof Error ? chainErr.message : String(chainErr),
            };
          }
        }

        await this.emitAndPersistEvent({
          thread_id: proposal.thread_id,
          operator_run_id: proposal.operator_run_id,
          event_type: 'proposal_approved',
          payload: {
            proposal_id: proposal.id,
            command_id: completedCommand.id,
            receipt_ref: receipt,
            chained_step_count: chainedSteps.length,
            next_pending_proposal_id: nextPendingProposalId,
            ...(continuationError ? { continuation_error: continuationError } : {}),
          },
          materialize: {
            thread_status: nextPendingProposalId ? 'waiting_human' : 'idle',
            clear_active_run: !nextPendingProposalId,
          },
          now: this.now(),
        });

        return {
          proposal: consumed,
          command: completedCommand,
          ...(chainedSteps.length > 0 ? { chained_steps: chainedSteps } : {}),
          ...(nextPendingProposalId ? { next_pending_proposal_id: nextPendingProposalId } : {}),
          ...(continuationError ? { continuation_error: continuationError } : {}),
        };
      } catch (err) {
        // R6-P1-1 & R7-P2-5: If frontier validation failed BEFORE claimProposalAndLedgerOnce ran,
        // or if the approved command was ALREADY settled ('completed' / 'failed_recoverable'),
        // never re-CAS from 'claimed'.
        if (!claimed || originalCommandSettled) {
          throw err;
        }
        const failedAt = this.now();
        const isDeterministicRejection =
          err instanceof AppError
          && (err.statusCode === 400 || err.statusCode === 404 || err.statusCode === 409);
        const nextStatus = isDeterministicRejection ? 'failed_recoverable' : 'ambiguous';
        await this.deps.workspaceRepo.updateCommandLedger(commandId, {
          expected_current_status: 'claimed',
          claim_status: nextStatus,
          receipt_ref: {
            error_code: err instanceof AppError ? err.errorCode : 'DISPATCH_INTERRUPTED',
            message: err instanceof Error ? err.message : String(err),
          },
          now: failedAt,
        });
        await this.emitAndPersistEvent({
          thread_id: proposal.thread_id,
          operator_run_id: proposal.operator_run_id,
          event_type: nextStatus === 'ambiguous' ? 'command_ambiguous' : 'proposal_failed',
          payload: {
            proposal_id: proposal.id,
            command_id: commandId,
            claim_status: nextStatus,
            message: err instanceof Error ? err.message : String(err),
          },
          materialize: {
            thread_status: nextStatus === 'ambiguous' ? 'waiting_human' : 'idle',
            clear_active_run: true,
          },
          now: failedAt,
        });
        throw err;
      }
    }

    throw new AppError(
      400,
      'INVALID_PAYLOAD',
      `Unsupported proposal kind "${proposal.proposal_kind}" / command class "${proposal.command_class}" with no native executor.`,
    );
  }

  private async executeWorkspaceWriteProposal(
    workspaceId: string,
    workspaceDir: string,
    proposal: PaperWorkspacePendingProposalRecord,
    _input: ApproveProposalRequest,
  ): Promise<{
    proposal: PaperWorkspacePendingProposalRecord;
    command: PaperWorkspaceCommandLedgerRecord;
    diff_snapshot: PaperWorkspaceFileDiffSnapshotRecord;
  }> {
    const relPath = validateSafeRelPath(String(proposal.payload.rel_path ?? ''));
    const nextContent = typeof proposal.payload.content === 'string' ? proposal.payload.content : '';
    const expectedBeforeSha =
      typeof proposal.payload.before_sha256 === 'string' ? proposal.payload.before_sha256 : null;

    const rootDir = normalizeCanonicalDir(workspaceDir);
    let rootReal: string;
    try {
      rootReal = await fs.realpath(rootDir);
    } catch {
      rootReal = rootDir;
    }
    const absPath = path.resolve(rootReal, relPath);
    const relFromRoot = path.relative(rootReal, absPath);
    if (relFromRoot.startsWith('..') || path.isAbsolute(relFromRoot)) {
      throw new AppError(403, 'FORBIDDEN', 'Write target escapes workspace root.');
    }

    // Verify no symlinked parent directory escapes workspace root (including when target file does not yet exist)
    const segments = relFromRoot.split(path.sep).filter(Boolean);
    let walkPath = rootReal;
    for (let i = 0; i < segments.length; i += 1) {
      walkPath = path.join(walkPath, segments[i]!);
      try {
        const st = await fs.lstat(walkPath);
        if (st.isSymbolicLink()) {
          throw new AppError(
            403,
            'FORBIDDEN',
            `Write destination "${relPath}" traverses a symlink component.`,
          );
        }
        const realStep = await fs.realpath(walkPath);
        const relStep = path.relative(rootReal, realStep);
        if (relStep.startsWith('..') || path.isAbsolute(relStep)) {
          throw new AppError(403, 'FORBIDDEN', 'Resolved write destination escapes workspace root.');
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (err && typeof err === 'object' && 'code' in err && (err as { code: string }).code === 'ENOENT') {
          break;
        }
        throw err;
      }
    }

    const runtimeDir = this.deps.runtimeDir ?? resolveRuntimeDir();
    const guardOptions = { runtimeDir };
    const lockPath = path.join(runtimeDir, `workspace-write.${workspaceId}.lock`);
    return withOsFileLock(lockPath, async () => {
      try {
        await assertPathNotN7Protected(absPath, guardOptions);
      } catch (err) {
        if (err instanceof N7ProtectedAccessError) {
          throw new AppError(403, 'N7_PROTECTED_PATH_ACCESS_DENIED', err.message, err.details);
        }
        throw err;
      }

      let beforeText: string | null = null;
      let actualBeforeSha: string | null = null;
      try {
        const existingBytes = await readUnprotectedFile(absPath, guardOptions);
        beforeText = existingBytes.toString('utf8');
        actualBeforeSha = sha256Hex(existingBytes);
      } catch (err) {
        if (err instanceof N7ProtectedAccessError) {
          throw new AppError(403, 'N7_PROTECTED_PATH_ACCESS_DENIED', err.message, err.details);
        }
        if (!(err && typeof err === 'object' && 'code' in err && (err as { code: string }).code === 'ENOENT')) {
          throw err;
        }
      }

      if (expectedBeforeSha !== actualBeforeSha) {
        throw new AppError(
          409,
          'PROPOSAL_STALE',
          `File "${relPath}" changed on disk before approval (expected beforeSha256=${expectedBeforeSha ?? 'null'}, actual=${actualBeforeSha ?? 'null'}).`,
        );
      }

      const now = this.now();
      const commandId = `pwcl_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const { proposal: consumed, command } =
        await this.deps.workspaceRepo.claimProposalAndCreateCommandLedger({
          proposal_id: proposal.id,
          workspace_id: workspaceId,
          command: {
            id: commandId,
            operator_run_id: proposal.operator_run_id,
            workspace_id: workspaceId,
            thread_id: proposal.thread_id,
            action_scope: 'workspace.write_file',
            target_source_hash: proposal.source_hash,
            idempotency_key: `proposal:${proposal.id}`,
            canonical_request: { rel_path: relPath, before_sha256: expectedBeforeSha },
            request_hash: sha256Hex(nextContent),
            claim_status: 'claimed',
            now,
          },
          now,
        });

      const afterSha = sha256Hex(Buffer.from(nextContent, 'utf8'));
      let publishResult;
      try {
        publishResult = await publishUnprotectedWorkspaceFileSafely({
          targetPath: absPath,
          workspaceRoot: rootReal,
          relPath,
          commandId: command.id,
          content: nextContent,
          expectedBeforeSha256: expectedBeforeSha,
          verifyWriterLease: this.deps.verifyWriterLease,
          onBeforePublishStep: this.deps.onBeforeWorkspaceWritePublish
            ? (phase) =>
                this.deps.onBeforeWorkspaceWritePublish!({
                  commandId: command.id,
                  targetPath: absPath,
                  phase,
                })
            : undefined,
          options: guardOptions,
        });
      } catch (err) {
        if (err instanceof AppError && err.errorCode === 'WORKSPACE_WRITER_LEASE_LOST') {
          throw err;
        }
        await this.deps.workspaceRepo.updateCommandLedger(command.id, {
          expected_current_status: 'claimed',
          claim_status: 'failed_recoverable',
          receipt_ref: {
            error_code:
              err instanceof N7ProtectedAccessError
                ? err.code
                : err instanceof AppError
                  ? err.errorCode
                  : 'WORKSPACE_FILE_WRITE_FAILED',
            rel_path: relPath,
          },
          now: this.now(),
        });
        if (err instanceof N7ProtectedAccessError) {
          if (err.code === 'WORKSPACE_HARDLINK_UNSUPPORTED') {
            throw new AppError(409, 'WORKSPACE_HARDLINK_UNSUPPORTED', err.message, err.details);
          }
          throw new AppError(403, 'N7_PROTECTED_PATH_ACCESS_DENIED', err.message, err.details);
        }
        throw err;
      }

      if (publishResult.status === 'conflict') {
        const conflictNow = this.now();
        let conflictDiffSnapshotId: string | null = null;
        if (publishResult.conflictKind === 'displaced_mismatch') {
          const conflictDiff = await this.deps.workspaceRepo.createFileDiffSnapshot({
            id: `pwfds_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
            workspace_id: workspaceId,
            operator_run_id: proposal.operator_run_id,
            rel_path: relPath,
            before_sha256: actualBeforeSha,
            after_sha256: afterSha,
            unified_diff_text: buildUnifiedDiff(relPath, beforeText, nextContent),
            captured_at: conflictNow,
          });
          conflictDiffSnapshotId = conflictDiff.id;
        }
        await this.deps.workspaceRepo.updateCommandLedger(command.id, {
          expected_current_status: 'claimed',
          claim_status: 'failed_recoverable',
          receipt_ref: {
            error_code: 'WORKSPACE_FILE_MODIFIED_EXTERNALLY',
            conflict_kind: publishResult.conflictKind,
            rel_path: relPath,
            target_path: publishResult.canonicalPath,
            conflict_backup_path: publishResult.conflictBackupPath,
            after_sha256: afterSha,
            ...(conflictDiffSnapshotId ? { diff_snapshot_id: conflictDiffSnapshotId } : {}),
          },
          now: conflictNow,
        });
        await this.deps.workspaceRepo
          .updatePendingProposal(proposal.id, {
            expected_current_status: 'consumed',
            status: 'stale',
            now: conflictNow,
          })
          .catch(() => {});
        throw new AppError(
          409,
          'WORKSPACE_FILE_MODIFIED_EXTERNALLY',
          publishResult.conflictBackupPath
            ? `File "${relPath}" was modified externally during approval; external contents were preserved at "${publishResult.conflictBackupPath}".`
            : `File "${relPath}" was modified externally during approval; external contents were preserved untouched.`,
          {
            rel_path: relPath,
            target_path: publishResult.canonicalPath,
            conflict_kind: publishResult.conflictKind,
            conflict_backup_path: publishResult.conflictBackupPath,
            command_id: command.id,
          },
        );
      }

      const diffSnapshot = await this.deps.workspaceRepo.createFileDiffSnapshot({
        id: `pwfds_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        workspace_id: workspaceId,
        operator_run_id: proposal.operator_run_id,
        rel_path: relPath,
        before_sha256: actualBeforeSha,
        after_sha256: afterSha,
        unified_diff_text: buildUnifiedDiff(relPath, beforeText, nextContent),
        captured_at: now,
      });

      const completedCommand = await this.deps.workspaceRepo.updateCommandLedger(command.id, {
        expected_current_status: 'claimed',
        claim_status: 'completed',
        receipt_ref: {
          diff_snapshot_id: diffSnapshot.id,
          rel_path: relPath,
          after_sha256: afterSha,
          ...(publishResult.displacedBackupPath
            ? { displaced_backup_path: publishResult.displacedBackupPath }
            : {}),
        },
        now: this.now(),
      });

      await this.emitAndPersistEvent({
        thread_id: proposal.thread_id,
        operator_run_id: proposal.operator_run_id,
        event_type: 'workspace_file_written',
        payload: {
          proposal_id: proposal.id,
          command_id: completedCommand.id,
          diff_snapshot: diffSnapshot,
        },
        materialize: {
          thread_status: 'idle',
          clear_active_run: true,
        },
        now: this.now(),
      });

      return { proposal: consumed, command: completedCommand, diff_snapshot: diffSnapshot };
    });
  }

  async rejectProposal(
    workspaceId: string,
    proposalId: string,
    input: RejectProposalRequest,
  ): Promise<PaperWorkspacePendingProposalRecord> {
    if (!input.rationale?.trim()) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'Rejecting a proposal requires a non-empty rationale.');
    }
    const proposal = await this.deps.workspaceRepo.findPendingProposalById(proposalId);
    if (!proposal || proposal.workspace_id !== workspaceId) {
      throw new AppError(404, 'NOT_FOUND', `Pending proposal "${proposalId}" not found.`);
    }
    const now = this.now();
    const rejected = await this.deps.workspaceRepo.updatePendingProposal(proposalId, {
      expected_current_status: 'pending',
      status: 'rejected',
      payload: {
        ...proposal.payload,
        rejection_rationale: input.rationale.trim(),
      },
      now,
    });

    await this.emitAndPersistEvent({
      thread_id: proposal.thread_id,
      operator_run_id: proposal.operator_run_id,
      event_type: 'proposal_rejected',
      payload: { proposal_id: proposal.id, rationale: input.rationale.trim() },
      materialize: {
        thread_status: 'idle',
        clear_active_run: true,
      },
      now,
    });
    return rejected;
  }

  async reconcileCommand(
    workspaceId: string,
    commandId: string,
    input: ReconcileWorkspaceCommandRequest,
  ): Promise<PaperWorkspaceCommandLedgerRecord> {
    if (!input.rationale?.trim()) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'Reconciling a command requires a non-empty rationale.');
    }
    const cmd = await this.deps.workspaceRepo.findCommandLedgerById(commandId);
    if (!cmd || cmd.workspace_id !== workspaceId) {
      throw new AppError(404, 'NOT_FOUND', `Command ledger entry "${commandId}" not found.`);
    }
    if (cmd.claim_status !== 'ambiguous') {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        `Only ambiguous commands can be reconciled; command "${commandId}" is "${cmd.claim_status}".`,
      );
    }

    const nextStatus =
      input.disposition === 'mark_completed'
        ? 'completed'
        : input.disposition === 'mark_failed_recoverable'
          ? 'failed_recoverable'
          : 'disposed_superseded';

    const now = this.now();
    const updated = await this.deps.workspaceRepo.updateCommandLedger(commandId, {
      expected_current_status: 'ambiguous',
      claim_status: nextStatus,
      receipt_ref: input.receipt_ref ?? cmd.receipt_ref,
      human_disposition: {
        disposition: input.disposition,
        rationale: input.rationale.trim(),
        reconciled_at: now,
      },
      now,
    });

    const remainingAmbiguous = await this.deps.workspaceRepo.listCommandLedgersByWorkspace(
      workspaceId,
      { claimStatuses: ['ambiguous'] },
    );
    if (remainingAmbiguous.length === 0) {
      // R5-P2-1: Preserve any live turn running on this thread (e.g. a concurrent discuss_only turn).
      // Only clear thread state via atomic slot-owner check when no live run occupies the thread.
      const currentThread = await this.deps.workspaceRepo.findThreadById(cmd.thread_id);
      const activeRunId = currentThread?.active_operator_run_id ?? null;
      const activeRunIsLive =
        Boolean(activeRunId && this.runningTurns.has(activeRunId))
        || (activeRunId !== null
          && (await this.deps.workspaceRepo.findOperatorRunById(activeRunId))?.run_status === 'running');
      if (currentThread && !activeRunIsLive) {
        await this.emitAndPersistEvent({
          thread_id: cmd.thread_id,
          operator_run_id: cmd.operator_run_id,
          event_type: 'command_reconciled',
          payload: {
            command_id: commandId,
            disposition: input.disposition,
          },
          materialize: {
            run_id: activeRunId ?? cmd.operator_run_id,
            thread_status: 'idle',
            clear_active_run: activeRunId === null || activeRunId === cmd.operator_run_id,
          },
          now,
        });
      }
    }

    return updated;
  }

  async reconcileNativeCodexClaim(
    claimArtifactId: string,
    input: { disposition: NativeCodexClaimDisposition; rationale: string },
  ): Promise<Record<string, unknown>> {
    if (!(NATIVE_CODEX_CLAIM_DISPOSITIONS as readonly string[]).includes(input.disposition)) {
      throw new AppError(
        400,
        'INVALID_PAYLOAD',
        `Unsupported native Codex claim disposition "${String(input.disposition)}". Allowed: ${NATIVE_CODEX_CLAIM_DISPOSITIONS.join(', ')}.`,
      );
    }
    if (!input.rationale?.trim()) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'Reconciling a native Codex claim requires a non-empty rationale.');
    }
    if (!this.deps.reconcileNativeCodexClaim) {
      throw new AppError(
        503,
        'GATE_CONSTRAINT_FAILED',
        'Native Codex claim reconciliation handler is not configured in this runtime.',
      );
    }
    return this.deps.reconcileNativeCodexClaim(claimArtifactId, input);
  }

  async rematerializeN7Checkpoint(
    workspaceId: string,
    input: {
      expected_checkpoint_id: string;
      expected_target_snapshot_hash?: string | null;
      expected_workflow_run_id?: string | null;
    },
  ): Promise<Record<string, unknown>> {
    const workspace = await this.deps.workspaceRepo.findWorkspaceById(workspaceId);
    if (!workspace || !workspace.title_card_id) {
      throw new AppError(
        404,
        'NOT_FOUND',
        `Workspace "${workspaceId}" not found or has no bound title_card_id.`,
      );
    }
    if (!input.expected_checkpoint_id || !input.expected_checkpoint_id.trim()) {
      throw new AppError(
        400,
        'INVALID_PAYLOAD',
        'expected_checkpoint_id is required to compare-and-swap the N7 checkpoint.',
      );
    }
    if (!this.deps.rematerializeN7Checkpoint) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'N7 checkpoint rematerialization handler is not wired.',
      );
    }
    return this.deps.rematerializeN7Checkpoint(workspace, {
      expected_checkpoint_id: input.expected_checkpoint_id.trim(),
      expected_target_snapshot_hash: input.expected_target_snapshot_hash?.trim() || null,
      expected_workflow_run_id: input.expected_workflow_run_id?.trim() || null,
    });
  }

  /**
   * Privileged local literature import-file parser (BibTeX / RIS / JSON / CSV) invoked via Electron IPC.
   * Reads strictly through the shared N7 unprotected single-handle guard while preserving
   * legacy bibliography fields (external_id, provider, tags, rights_class, url, string years/authors).
   */
  async parseLocalLiteratureImportFile(filePath: string): Promise<{
    format: 'bibtex' | 'ris' | 'json' | 'csv';
    items: Array<{
      title: string;
      authors: string[];
      year: number | null;
      doi?: string;
      arxiv_id?: string;
      external_id?: string;
      provider?: string;
      tags?: string[];
      rights_class?: string;
      source_url: string;
      url?: string;
      abstract?: string;
    }>;
  }> {
    const validatedPath = await validateLocalLiteratureImportFilePath(filePath, {
      runtimeDir: this.deps.runtimeDir,
    });
    let rawBytes: Buffer;
    try {
      rawBytes = await readUnprotectedFile(
        validatedPath,
        this.deps.runtimeDir ? { runtimeDir: this.deps.runtimeDir } : {},
      );
    } catch (err) {
      if (err instanceof N7ProtectedAccessError) {
        throw new AppError(403, 'N7_PROTECTED_PATH_ACCESS_DENIED', err.message, err.details);
      }
      throw new AppError(400, 'INVALID_PAYLOAD', `Unable to read import file: ${(err as Error).message}`);
    }

    const parseYearValue = (raw: unknown): number | null => {
      if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1900 && raw <= 2100) {
        return raw;
      }
      if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (/^\d{4}$/.test(trimmed)) {
          const parsed = Number(trimmed);
          if (parsed >= 1900 && parsed <= 2100) return parsed;
        }
      }
      return null;
    };

    const parseAuthorsValue = (raw: unknown): string[] => {
      if (Array.isArray(raw)) {
        return raw
          .map((a) => (typeof a === 'string' ? a.trim() : ''))
          .filter(Boolean);
      }
      if (typeof raw === 'string' && raw.trim().length > 0) {
        return raw
          .split(/\s+and\s+|[;；|]|,(?=\s*[A-Z\u4e00-\u9fff])/i)
          .map((a) => a.trim())
          .filter(Boolean);
      }
      return [];
    };

    const parseTagsValue = (raw: unknown): string[] | undefined => {
      if (Array.isArray(raw)) {
        const list = raw
          .map((t) => (typeof t === 'string' ? t.trim() : ''))
          .filter(Boolean);
        return list.length > 0 ? list : undefined;
      }
      if (typeof raw === 'string' && raw.trim().length > 0) {
        const list = raw
          .split(/[,;；|]/)
          .map((t) => t.trim())
          .filter(Boolean);
        return list.length > 0 ? list : undefined;
      }
      return undefined;
    };

    // R45-P2-3: Normalize DOI / arXiv fallback links so full resolver URLs in bibliography `doi`
    // or `arxiv_id` fields never get double-prefixed (`https://doi.org/https://doi.org/...`).
    const resolveFallbackArxivUrl = (rawArxiv?: string): string => {
      if (!rawArxiv) return '';
      const trimmed = rawArxiv.trim();
      if (/^https?:\/\//i.test(trimmed)) return trimmed;
      const bare = trimmed.replace(/^arxiv:\s*/i, '').replace(/\.pdf$/i, '').trim();
      return bare ? `https://arxiv.org/abs/${bare}` : '';
    };

    const text = rawBytes.toString('utf8').trim();
    const looksLikeJson =
      text.startsWith('[') || text.startsWith('{') || /\.json$/i.test(filePath.trim());
    if (looksLikeJson) {
      // R45-P3-2: Translate malformed JSON syntax into an actionable 400 INVALID_PAYLOAD error
      // instead of letting JSON.parse bubble up to the generic 500 handler.
      let parsed: unknown;
      try {
        parsed = JSON.parse(text) as unknown;
      } catch (err) {
        throw new AppError(
          400,
          'INVALID_PAYLOAD',
          `Invalid JSON bibliography file: ${err instanceof Error ? err.message : 'malformed JSON syntax.'}`,
        );
      }
      const arr = Array.isArray(parsed)
        ? parsed
        : (parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
            ? (parsed as { items: unknown[] }).items
            : [parsed]);
      const items = arr
        .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
        .map((entry) => {
          const pickString = (...values: unknown[]): string | undefined => {
            for (const v of values) {
              if (typeof v === 'string' && v.trim().length > 0) return v.trim();
            }
            return undefined;
          };
          const rawDoi = pickString(entry.doi);
          const doi = normalizeLiteratureDoi(rawDoi) ?? undefined;
          // R10-P2-5: Preserve legacy desktop JSON import aliases (arxivId, eprint, abstractText,
          // sourceUrl, externalId, rightsClass) alongside canonical snake_case fields.
          const arxiv = pickString(entry.arxiv_id, entry.arxivId, entry.eprint, entry.arxiv);
          const external_id = pickString(entry.external_id, entry.externalId);
          const provider = pickString(entry.provider);
          const rights_class = pickString(entry.rights_class, entry.rightsClass);
          const explicitUrl = pickString(entry.source_url, entry.sourceUrl, entry.url);
          const fallbackUrl = rawDoi
            ? buildLiteratureDoiResolverUrl(rawDoi)
            : resolveFallbackArxivUrl(arxiv);
          const rawUrl = explicitUrl ?? fallbackUrl;
          const abstractText = pickString(entry.abstract, entry.abstractText);
          return {
            title: typeof entry.title === 'string' ? entry.title.trim() : '',
            authors: parseAuthorsValue(entry.authors ?? entry.author),
            year: parseYearValue(entry.year ?? entry.pub_year),
            doi,
            arxiv_id: arxiv,
            external_id,
            provider,
            tags: parseTagsValue(entry.tags ?? entry.keywords),
            rights_class,
            source_url: rawUrl,
            source_url_is_derived: !explicitUrl && Boolean(fallbackUrl),
            url: rawUrl || undefined,
            abstract: abstractText,
          };
        })
        .filter((item) => item.title.length > 0);
      return { format: 'json', items };
    }

    if (/^TY\s+-/m.test(text)) {
      const records = text.split(/^ER\s+-.*$/m);
      const items = records
        .map((block) => {
          const title = block.match(/^(?:TI|T1)\s+-\s+(.+)$/m)?.[1]?.trim() ?? '';
          const authors = [...block.matchAll(/^(?:AU|A1)\s+-\s+(.+)$/gm)].map((m) => m[1].trim());
          const yearStr = block.match(/^(?:PY|Y1)\s+-\s+(\d{4})/m)?.[1];
          const rawDoi = block.match(/^DO\s+-\s+(.+)$/m)?.[1]?.trim();
          const doi = normalizeLiteratureDoi(rawDoi) ?? undefined;
          const external_id = block.match(/^ID\s+-\s+(.+)$/m)?.[1]?.trim();
          const tags = [...block.matchAll(/^KW\s+-\s+(.+)$/gm)].map((m) => m[1].trim()).filter(Boolean);
          const explicitUrl = block.match(/^UR\s+-\s+(.+)$/m)?.[1]?.trim();
          const fallbackUrl = buildLiteratureDoiResolverUrl(rawDoi);
          const url = explicitUrl ?? fallbackUrl;
          const abstract = block.match(/^AB\s+-\s+(.+)$/m)?.[1]?.trim();
          return {
            title,
            authors,
            year: parseYearValue(yearStr),
            doi,
            external_id,
            tags: tags.length > 0 ? tags : undefined,
            source_url: url,
            source_url_is_derived: !explicitUrl && Boolean(fallbackUrl),
            url: url || undefined,
            abstract,
          };
        })
        .filter((item) => item.title.length > 0);
      return { format: 'ris', items };
    }

    if (/\.csv$/i.test(filePath.trim()) && !text.startsWith('@')) {
      // R48-P2-5: Parse CSV records with RFC 4180 quote state across embedded newlines so a
      // quoted multiline abstract stays on one citation row instead of truncating or splitting.
      const parseCsvRecords = (rawCsv: string): string[][] => {
        const rows: string[][] = [];
        let row: string[] = [];
        let field = '';
        let inQuotes = false;
        for (let i = 0; i < rawCsv.length; i += 1) {
          const ch = rawCsv[i]!;
          if (ch === '"') {
            if (inQuotes && rawCsv[i + 1] === '"') {
              field += '"';
              i += 1;
            } else {
              inQuotes = !inQuotes;
            }
          } else if (ch === ',' && !inQuotes) {
            row.push(field.trim());
            field = '';
          } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
            if (ch === '\r' && rawCsv[i + 1] === '\n') {
              i += 1;
            }
            row.push(field.trim());
            if (row.some((cell) => cell.length > 0)) {
              rows.push(row);
            }
            row = [];
            field = '';
          } else {
            field += ch;
          }
        }
        row.push(field.trim());
        if (row.some((cell) => cell.length > 0)) {
          rows.push(row);
        }
        return rows;
      };
      const records = parseCsvRecords(text);
      if (records.length >= 2) {
        const headers = records[0]!.map((h) => h.toLowerCase());
        const idxOf = (...names: string[]) => headers.findIndex((h) => names.includes(h));
        const titleIdx = idxOf('title', 'paper_title');
        const authorsIdx = idxOf('authors', 'author');
        const yearIdx = idxOf('year', 'pub_year');
        const doiIdx = idxOf('doi');
        const arxivIdx = idxOf('arxiv_id', 'arxiv', 'eprint');
        const externalIdIdx = idxOf('external_id', 'id');
        const providerIdx = idxOf('provider');
        const tagsIdx = idxOf('tags', 'keywords');
        const rightsIdx = idxOf('rights_class');
        const urlIdx = idxOf('source_url', 'url');
        const abstractIdx = idxOf('abstract');
        const items = records
          .slice(1)
          .map((cols) => {
            const title = titleIdx >= 0 ? (cols[titleIdx] ?? '').trim() : '';
            const authorsRaw = authorsIdx >= 0 ? (cols[authorsIdx] ?? '') : '';
            const authors = parseAuthorsValue(authorsRaw);
            const yearRaw = yearIdx >= 0 ? (cols[yearIdx] ?? '').trim() : '';
            const rawDoi = doiIdx >= 0 && cols[doiIdx]?.trim() ? cols[doiIdx].trim() : undefined;
            const doi = normalizeLiteratureDoi(rawDoi) ?? undefined;
            const arxiv_id = arxivIdx >= 0 && cols[arxivIdx]?.trim() ? cols[arxivIdx].trim() : undefined;
            const external_id = externalIdIdx >= 0 && cols[externalIdIdx]?.trim() ? cols[externalIdIdx].trim() : undefined;
            const provider = providerIdx >= 0 && cols[providerIdx]?.trim() ? cols[providerIdx].trim() : undefined;
            const tags = tagsIdx >= 0 ? parseTagsValue(cols[tagsIdx]) : undefined;
            const rights_class = rightsIdx >= 0 && cols[rightsIdx]?.trim() ? cols[rightsIdx].trim() : undefined;
            const explicitUrl = urlIdx >= 0 ? cols[urlIdx]?.trim() || '' : '';
            const fallbackUrl =
              buildLiteratureDoiResolverUrl(rawDoi) || resolveFallbackArxivUrl(arxiv_id);
            const url = explicitUrl || fallbackUrl;
            return {
              title,
              authors,
              year: parseYearValue(yearRaw),
              doi,
              arxiv_id,
              external_id,
              provider,
              tags,
              rights_class,
              source_url: url,
              source_url_is_derived: !explicitUrl && Boolean(fallbackUrl),
              url: url || undefined,
              abstract: abstractIdx >= 0 && cols[abstractIdx]?.trim() ? cols[abstractIdx].trim() : undefined,
            };
          })
          .filter((item) => item.title.length > 0);
        return { format: 'csv', items };
      }
    }

    // BibTeX fallback (R12-P2-5: balanced-brace entry & field scanner supporting nested braces)
    const parseBalancedBibtexEntries = (
      raw: string,
    ): Array<{ citeKey: string; fields: Map<string, string> }> => {
      const results: Array<{ citeKey: string; fields: Map<string, string> }> = [];
      const len = raw.length;
      let i = 0;

      const skipWs = () => {
        while (i < len && /\s/.test(raw[i]!)) i += 1;
      };

      const unwrapBibtexBraces = (value: string): string => {
        // Strip protective inner/outer braces (preserving escaped \{ and \}) and normalize whitespace
        let out = '';
        for (let idx = 0; idx < value.length; idx += 1) {
          const ch = value[idx]!;
          if (ch === '\\' && idx + 1 < value.length && (value[idx + 1] === '{' || value[idx + 1] === '}' || value[idx + 1] === '"')) {
            out += value[idx + 1]!;
            idx += 1;
            continue;
          }
          if (ch === '{' || ch === '}') {
            continue;
          }
          out += ch;
        }
        return out.replace(/\s+/g, ' ').trim();
      };

      while (i < len) {
        const atIdx = raw.indexOf('@', i);
        if (atIdx === -1) break;
        i = atIdx + 1;
        const typeStart = i;
        while (i < len && /[A-Za-z]/.test(raw[i]!)) i += 1;
        const entryType = raw.slice(typeStart, i).toLowerCase();
        skipWs();
        if (!entryType || i >= len || (raw[i] !== '{' && raw[i] !== '(')) {
          continue;
        }
        const openDelim = raw[i]!;
        const closeDelim = openDelim === '{' ? '}' : ')';
        i += 1;
        const bodyStart = i;
        let depth = 1;
        let inQuotes = false;
        while (i < len && depth > 0) {
          const ch = raw[i]!;
          if (ch === '\\' && i + 1 < len) {
            i += 2;
            continue;
          }
          if (ch === '"' && depth === 1) {
            inQuotes = !inQuotes;
            i += 1;
            continue;
          }
          if (!inQuotes) {
            if (ch === openDelim || ch === '{') depth += 1;
            else if (ch === closeDelim || ch === '}') depth -= 1;
          }
          if (depth > 0) i += 1;
        }
        const bodyEnd = i;
        if (i < len && depth === 0) i += 1;
        if (entryType === 'comment' || entryType === 'preamble' || entryType === 'string') {
          continue;
        }

        const body = raw.slice(bodyStart, bodyEnd);
        const commaIdx = body.indexOf(',');
        if (commaIdx === -1) continue;
        const citeKey = body.slice(0, commaIdx).trim();
        const fields = new Map<string, string>();
        let pos = commaIdx + 1;
        const bodyLen = body.length;
        const skipBodyWs = () => {
          while (pos < bodyLen && /[\s,]/.test(body[pos]!)) pos += 1;
        };
        while (pos < bodyLen) {
          skipBodyWs();
          if (pos >= bodyLen) break;
          const keyStart = pos;
          while (pos < bodyLen && /[A-Za-z0-9_-]/.test(body[pos]!)) pos += 1;
          const fieldName = body.slice(keyStart, pos).toLowerCase();
          while (pos < bodyLen && /\s/.test(body[pos]!)) pos += 1;
          if (!fieldName || body[pos] !== '=') {
            // Skip unrecognized token to next comma
            while (pos < bodyLen && body[pos] !== ',') pos += 1;
            continue;
          }
          pos += 1; // consume '='
          const parts: string[] = [];
          while (pos < bodyLen) {
            while (pos < bodyLen && /\s/.test(body[pos]!)) pos += 1;
            if (pos >= bodyLen) break;
            if (body[pos] === '{') {
              pos += 1;
              const valStart = pos;
              let braceDepth = 1;
              while (pos < bodyLen && braceDepth > 0) {
                if (body[pos] === '\\' && pos + 1 < bodyLen) {
                  pos += 2;
                  continue;
                }
                if (body[pos] === '{') braceDepth += 1;
                else if (body[pos] === '}') braceDepth -= 1;
                if (braceDepth > 0) pos += 1;
              }
              parts.push(body.slice(valStart, pos));
              if (pos < bodyLen && body[pos] === '}') pos += 1;
            } else if (body[pos] === '"') {
              pos += 1;
              const valStart = pos;
              let braceDepth = 0;
              while (pos < bodyLen) {
                if (body[pos] === '\\' && pos + 1 < bodyLen) {
                  pos += 2;
                  continue;
                }
                if (body[pos] === '{') braceDepth += 1;
                else if (body[pos] === '}' && braceDepth > 0) braceDepth -= 1;
                else if (body[pos] === '"' && braceDepth === 0) break;
                pos += 1;
              }
              parts.push(body.slice(valStart, pos));
              if (pos < bodyLen && body[pos] === '"') pos += 1;
            } else {
              const valStart = pos;
              while (pos < bodyLen && !/[,#]/.test(body[pos]!)) pos += 1;
              parts.push(body.slice(valStart, pos).trim());
            }
            while (pos < bodyLen && /\s/.test(body[pos]!)) pos += 1;
            if (body[pos] === '#') {
              pos += 1;
              continue;
            }
            break;
          }
          const cleaned = unwrapBibtexBraces(parts.join(''));
          if (cleaned) {
            fields.set(fieldName, cleaned);
          }
          if (body[pos] === ',') pos += 1;
        }
        results.push({ citeKey, fields });
      }
      return results;
    };

    const entries = parseBalancedBibtexEntries(text);
    const items = entries
      .map(({ citeKey, fields }) => {
        const readField = (field: string): string | undefined => fields.get(field.toLowerCase());
        const title = readField('title') ?? '';
        const authorRaw = readField('author') ?? '';
        // BibTeX separates multiple authors with "and" (commas separate "Last, First" within one author).
        const authors = authorRaw
          ? authorRaw
              .split(/\s+and\s+/i)
              .map((a) => a.trim())
              .filter(Boolean)
          : [];
        const yearStr = readField('year');
        const rawDoi = readField('doi');
        const doi = normalizeLiteratureDoi(rawDoi) ?? undefined;
        // R42-P2-4: Only treat BibTeX eprint as an arXiv ID when archivePrefix/eprinttype is absent
        // or explicitly "arXiv" AND the value matches valid modern or legacy arXiv identifier syntax.
        const rawEprint = readField('eprint');
        const archivePrefix = (readField('archiveprefix') ?? readField('eprinttype') ?? '')
          .trim()
          .toLowerCase();
        const normalizedEprintCandidate = rawEprint
          ?.trim()
          .replace(/^https?:\/\/arxiv\.org\/(?:abs|pdf)\//i, '')
          .replace(/^arxiv:\s*/i, '')
          .replace(/\.pdf$/i, '')
          .trim();
        const isValidArxivId = Boolean(
          normalizedEprintCandidate
          && (archivePrefix === '' || archivePrefix === 'arxiv')
          && (/^\d{4}\.\d{4,5}(?:v\d+)?$/i.test(normalizedEprintCandidate)
            || /^[a-z-]+(?:\.[a-z-]+)?\/\d{7}(?:v\d+)?$/i.test(normalizedEprintCandidate)),
        );
        const arxivId = isValidArxivId ? normalizedEprintCandidate : undefined;
        const tags = parseTagsValue(readField('keywords') ?? readField('tags'));
        const explicitUrl = readField('url');
        const fallbackUrl =
          buildLiteratureDoiResolverUrl(rawDoi) || resolveFallbackArxivUrl(arxivId);
        const url = explicitUrl ?? fallbackUrl;
        return {
          title,
          authors,
          year: parseYearValue(yearStr),
          doi,
          arxiv_id: arxivId,
          external_id: citeKey || undefined,
          tags,
          source_url: url,
          source_url_is_derived: !explicitUrl && Boolean(fallbackUrl),
          url: url || undefined,
          abstract: readField('abstract'),
        };
      })
      .filter((item) => item.title.length > 0);
    return { format: 'bibtex', items };
  }
}
