import type {
  PaperWorkspaceAuthorizationFlowState,
  PaperWorkspaceExperimentAuthorizationItem,
  PaperWorkspaceExperimentCellAttemptProjection,
  PaperWorkspaceExperimentCellProjection,
  PaperWorkspaceExperimentProjection,
  PaperWorkspaceWritingDeliverySummary,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type { PaperImplementationWritingEntryPacket } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import { AppError } from '../errors/app-error.js';
import type { ExperimentFoundationExecutionAuthorizationV2Repository } from '../repositories/experiment-foundation-execution-authorization-v2.repository.js';
import type {
  ExperimentFoundationCollectionAttemptV2Record,
  ExperimentFoundationExecutionAttemptV2Record,
  ExperimentFoundationExecutionV2Repository,
  ExperimentFoundationProviderCommandV2Record,
  ExperimentFoundationProvisionalOutputV2Record,
} from '../repositories/experiment-foundation-execution-v2.repository.js';
import type { ExperimentFoundationScientificValidationV2Repository } from '../repositories/experiment-foundation-scientific-validation-v2.repository.js';
import type { ExperimentPreparationRepository } from '../repositories/experiment-preparation.repository.js';
import type { PaperImplementationExperimentSpineV2Repository } from '../repositories/experiment-spine-v2.repository.js';
import type { PaperImplementationExperimentLineageV2Repository } from '../repositories/paper-implementation-experiment-lineage-v2.repository.js';
import type { ExperimentFoundationRealProviderIntakeV2Service } from './experiment-foundation-real-provider-intake-v2-service.js';
import { resolveVerifiedRunN7QueueReceipts } from './n7-queue-receipt-snapshot.js';
import { readScientificWritingDelivery } from './paper-implementation-writing-delivery-service.js';

export interface ExperimentAndWritingProjectionDeps {
  efAuthRepo?: Pick<
    ExperimentFoundationExecutionAuthorizationV2Repository,
    'listByImplementationProject' | 'findByExecutionAttempt'
  > & Partial<
    Pick<
      ExperimentFoundationExecutionAuthorizationV2Repository,
      'listReservationsByAuthorizationId'
    >
  >;
  efExecutionV2Repo?: Partial<
    Pick<
      ExperimentFoundationExecutionV2Repository,
      | 'resolveRealProviderRunPrerequisite'
      | 'findRealProviderExecutionStart'
      | 'listRunAttempts'
      | 'listAttemptCommands'
      | 'listAttemptCollections'
      | 'listAttemptProvisionalOutputs'
      | 'readRunProjectionFacts'
    >
  >;
  efScientificValidationRepo?: Pick<
    ExperimentFoundationScientificValidationV2Repository,
    'loadSourceBoundRunResults'
  >;
  efRealProviderIntakeService?: Pick<ExperimentFoundationRealProviderIntakeV2Service, 'inspectStart'>;
  piExperimentLineageV2Repo?: Pick<
    PaperImplementationExperimentLineageV2Repository,
    'listProjectValidationCycles'
  > & Partial<
    Pick<
      PaperImplementationExperimentLineageV2Repository,
      'findValidationCycleExperimentLineage'
    >
  >;
  piExperimentSpineV2Repo?: Pick<PaperImplementationExperimentSpineV2Repository, 'findRevisionBundle'>;
  experimentPreparationRepo?: Pick<ExperimentPreparationRepository, 'find'>;
}

const SUPPORTED_PREPARATION_TEMPLATES = new Set([
  'hf-ag-news-lora@v1',
  'hf-jobs-roundtrip-diagnostic@v1',
  'paper1-clef-tar-order-preservation@v1',
  'paper1-clef-tar-order-preservation@v2',
  'wing2-pmc-gate1ab@v1',
  'paper2-musique-cycle1-audit@v1',
]);

function classifyAxisA(
  attempt: ExperimentFoundationExecutionAttemptV2Record,
  commands: ExperimentFoundationProviderCommandV2Record[],
  nowMs: number,
  retryCeiling: number,
): {
  status: string;
  label: string;
  isAmbiguous: boolean;
  queuedCancelPending: boolean;
  canRetryRealProvider: boolean;
} {
  if (attempt.execution_mode === 'simulation' || attempt.provenance !== 'real_provider') {
    const simLabel =
      attempt.lifecycle_state === 'succeeded'
        ? '本地模拟成功'
        : attempt.lifecycle_state === 'failed'
          ? `本地模拟失败（${attempt.terminal_reason_code ?? 'simulation_failed'}）`
          : attempt.lifecycle_state === 'cancelled'
            ? '本地模拟已取消'
            : '本地模拟运行中';
    return {
      status: `simulation_${attempt.lifecycle_state}`,
      label: simLabel,
      isAmbiguous: false,
      queuedCancelPending: false,
      canRetryRealProvider: false,
    };
  }

  const submitCmds = commands
    .filter((cmd) => cmd.operation === 'submit')
    .sort((a, b) => b.command_sequence - a.command_sequence);
  const submit = submitCmds[0] ?? null;
  const followUpCmds = commands
    .filter((cmd) => cmd.operation === 'sync' || cmd.operation === 'reconcile' || cmd.operation === 'cancel')
    .sort((a, b) => b.command_sequence - a.command_sequence);
  const queuedCancelPending =
    attempt.lifecycle_state === 'prepared'
    && commands.some((cmd) => cmd.operation === 'cancel' && cmd.state === 'pending');

  const isLeaseExpired = (cmd: ExperimentFoundationProviderCommandV2Record | null): boolean => {
    if (!cmd || cmd.state !== 'claimed') return false;
    const expMs = cmd.lease_expires_at ? Date.parse(cmd.lease_expires_at) : NaN;
    return !Number.isFinite(expMs) || expMs <= nowMs;
  };

  if (attempt.lifecycle_state === 'prepared' && attempt.external_job_ref == null) {
    if (submit && submit.state === 'pending' && submit.attempt_count === 0) {
      return {
        status: submit.last_error_code ? 'queued_unsent_retry' : 'queued_pending_submit',
        label: submit.last_error_code
          ? `未送出待重试（${submit.last_error_code}）`
          : '排队待提交',
        isAmbiguous: false,
        queuedCancelPending,
        canRetryRealProvider: false,
      };
    }
    if (submit && submit.state === 'claimed' && !isLeaseExpired(submit)) {
      if (submit.attempt_count === 1) {
        return {
          status: 'submitting_initial',
          label: '初次提交中',
          isAmbiguous: false,
          queuedCancelPending,
          canRetryRealProvider: false,
        };
      }
      return {
        status: 'verifying_prior_submit',
        label: '正在核查前次提交结果（仅发现、不新建提交）',
        isAmbiguous: false,
        queuedCancelPending,
        canRetryRealProvider: false,
      };
    }
    return {
      status: 'ambiguous_submit_unverified',
      label: '提交状态未确认（需人工核查远端作业）',
      isAmbiguous: true,
      queuedCancelPending,
      canRetryRealProvider: false,
    };
  }

  if (attempt.lifecycle_state === 'submitted' || attempt.lifecycle_state === 'running') {
    const expiredFollowUp = followUpCmds.some((cmd) => isLeaseExpired(cmd));
    if (expiredFollowUp) {
      return {
        status: 'ambiguous_followup_lease_expired',
        label: '远端同步/控制命令租约已过期（需人工核查远端）',
        isAmbiguous: true,
        queuedCancelPending: false,
        canRetryRealProvider: false,
      };
    }
    const activeCancel = followUpCmds.some(
      (cmd) => cmd.operation === 'cancel' && (cmd.state === 'pending' || cmd.state === 'claimed'),
    );
    return {
      status: activeCancel ? 'cancelling_remote' : 'running_remote',
      label: activeCancel ? '正在取消远端作业' : '远端运行与轮询中',
      isAmbiguous: false,
      queuedCancelPending: false,
      canRetryRealProvider: false,
    };
  }

  if (attempt.lifecycle_state === 'succeeded') {
    return {
      status: 'succeeded',
      label: '远端执行已成功',
      isAmbiguous: false,
      queuedCancelPending: false,
      canRetryRealProvider: false,
    };
  }

  if (attempt.lifecycle_state === 'cancelled') {
    if (attempt.terminal_reason_code === 'operator_cancelled') {
      return {
        status: 'cancelled_confirmed',
        label: '已确认取消',
        isAmbiguous: false,
        queuedCancelPending: false,
        canRetryRealProvider: attempt.attempt_sequence < retryCeiling,
      };
    }
    return {
      status: 'cancelled_cleanup_unverified',
      label: '本地已取消 · 远端作业清理未核验（需人工核查远端）',
      isAmbiguous: true,
      queuedCancelPending: false,
      canRetryRealProvider: false,
    };
  }

  // Positive 3-case confirmed failure whitelist (02-architecture.md Section 3 Axis A ⑥(b))
  const preCreateLocalRejection =
    attempt.external_job_ref == null
    && submit?.state === 'terminal'
    && submit.attempt_count === 1
    && (attempt.terminal_reason_code === 'real_provider_failed'
      || submit.last_error_code === 'REAL_PROVIDER_OUTPUT_REPO_NOT_PRIVATE');
  const observedRemoteJobFailed =
    attempt.external_job_ref != null
    && attempt.terminal_reason_code === 'real_provider_failed'
    && followUpCmds.some(
      (cmd) => cmd.state === 'terminal' && cmd.last_error_code === 'REAL_PROVIDER_JOB_FAILED',
    );
  const verifiedTimeoutCleanup =
    attempt.external_job_ref != null && attempt.terminal_reason_code === 'real_provider_timeout';

  if (preCreateLocalRejection || observedRemoteJobFailed || verifiedTimeoutCleanup) {
    return {
      status: 'failed_confirmed',
      label: preCreateLocalRejection
        ? '创建前本地校验拒收（未新建远端作业）'
        : verifiedTimeoutCleanup
          ? '远端执行超时（已确认清理）'
          : '远端作业执行失败',
      isAmbiguous: false,
      queuedCancelPending: false,
      canRetryRealProvider: attempt.attempt_sequence < retryCeiling,
    };
  }

  if (submit?.state === 'terminal' && submit.last_error_code === 'REAL_PROVIDER_RECOVERY_DUPLICATE') {
    return {
      status: 'failed_remote_duplicate',
      label: '本地失败 · 远端发现多个同标签重复作业（需人工核查远端）',
      isAmbiguous: true,
      queuedCancelPending: false,
      canRetryRealProvider: false,
    };
  }

  if (attempt.external_job_ref == null) {
    return {
      status: 'failed_remote_unverified_no_ref',
      label: '本地失败 · 远端受理或作业状态未确认（需人工核查远端）',
      isAmbiguous: true,
      queuedCancelPending: false,
      canRetryRealProvider: false,
    };
  }

  return {
    status: 'failed_remote_unverified_with_ref',
    label: '本地终态 · 远端作业状态或清理未核验（需人工核查远端）',
    isAmbiguous: true,
    queuedCancelPending: false,
    canRetryRealProvider: false,
  };
}

function classifyAxisB(
  attempt: ExperimentFoundationExecutionAttemptV2Record,
  collections: ExperimentFoundationCollectionAttemptV2Record[],
  commands: ExperimentFoundationProviderCommandV2Record[],
  provisionalOutputs: ExperimentFoundationProvisionalOutputV2Record[],
  hasScientificResult: boolean,
  isDiagnosticTemplate: boolean,
  nowMs: number,
  provisionalOutputsQueried: boolean,
): { status: string | null; label: string | null } {
  if (attempt.lifecycle_state !== 'succeeded') {
    return { status: null, label: null };
  }
  const latestCollection = [...collections].sort((a, b) =>
    b.updated_at.localeCompare(a.updated_at),
  )[0] ?? null;
  const collectCmd = [...commands]
    .filter((cmd) => cmd.operation === 'collect')
    .sort((a, b) => b.command_sequence - a.command_sequence)[0] ?? null;

  if (!latestCollection) {
    return { status: 'collection_pending', label: '执行已成功 · 产物待回收' };
  }
  if (latestCollection.collection_state === 'prepared') {
    if (collectCmd?.state === 'claimed') {
      const expMs = collectCmd.lease_expires_at ? Date.parse(collectCmd.lease_expires_at) : NaN;
      if (Number.isFinite(expMs) && expMs > nowMs) {
        return { status: 'collecting', label: '执行已成功 · 产物回收中' };
      }
      return { status: 'collection_failed', label: '执行已成功 · 产物回收租约已过期（待核查）' };
    }
    return { status: 'collection_pending', label: '执行已成功 · 产物待回收' };
  }
  if (latestCollection.collection_state === 'collected') {
    if (isDiagnosticTemplate || hasScientificResult) {
      return { status: 'completed', label: '执行与产物/结果均完成' };
    }
    const hasSealedScientificSource = provisionalOutputs.some(
      (out) =>
        out.collection_attempt_id === latestCollection.id
        && (out.output_class === 'scientific_source' || out.output_kind === 'scientific_result_manifest'),
    );
    if (hasSealedScientificSource || !provisionalOutputsQueried) {
      return { status: 'result_pending', label: '产物已回收（已封存科学源）· 科学结果待生成' };
    }
    return {
      status: 'diagnostic_only_blocked',
      label: '产物仅诊断回收 · 缺少已封存科学源（无法生成科学结果）',
    };
  }
  return { status: 'collection_failed', label: '执行已成功 · 产物回收失败/待核查' };
}

const ACTIVE_CYCLE_STATUSES = new Set(['proposed', 'admitted', 'running', 'interpreting']);
const EXCLUDED_CYCLE_STATUSES = new Set(['aborted', 'superseded']);

export interface WorkspaceCycleSelectionCandidate {
  validation_cycle_id: string;
  created_at: string;
  status?: string | null;
}

/**
 * Single canonical active-cycle selector shared across workspace gate projection,
 * experiment projection, and runtime-slot coverage. Excludes aborted/superseded
 * cycles and selects the newest remaining cycle deterministically (breaking
 * equal-timestamp ties in favor of active statuses, then descending cycle ID),
 * so abandoned historical `admitted` cycles (such as P513's v0 cycle) do not
 * hide a newer completed cycle before Phase 2 `supersedes_cycle_id` exists.
 */
export function selectActiveWorkspaceValidationCycleId(
  candidates: readonly WorkspaceCycleSelectionCandidate[],
): string | null {
  const byId = new Map<string, WorkspaceCycleSelectionCandidate>();
  for (const item of candidates) {
    const existing = byId.get(item.validation_cycle_id);
    if (!existing) {
      byId.set(item.validation_cycle_id, item);
    } else {
      byId.set(item.validation_cycle_id, {
        validation_cycle_id: item.validation_cycle_id,
        created_at: item.created_at || existing.created_at,
        status: existing.status ?? item.status ?? null,
      });
    }
  }
  const usable = [...byId.values()]
    .filter((cycle) => !cycle.status || !EXCLUDED_CYCLE_STATUSES.has(cycle.status))
    .sort((left, right) => {
      const timeCmp = right.created_at.localeCompare(left.created_at);
      if (timeCmp !== 0) return timeCmp;
      const leftActive = left.status != null && ACTIVE_CYCLE_STATUSES.has(left.status) ? 1 : 0;
      const rightActive = right.status != null && ACTIVE_CYCLE_STATUSES.has(right.status) ? 1 : 0;
      if (rightActive !== leftActive) return rightActive - leftActive;
      return right.validation_cycle_id.localeCompare(left.validation_cycle_id);
    });
  return usable[0]?.validation_cycle_id ?? null;
}

/**
 * Deterministically selects the newest `packet_status === 'current'` WritingEntryPacket
 * independent of repository list order (Prisma returns newest-first while InMemory returns
 * insertion order).
 */
export function selectNewestCurrentWritingPacket(
  writingPackets: readonly PaperImplementationWritingEntryPacket[],
): PaperImplementationWritingEntryPacket | null {
  const current = writingPackets.filter((packet) => packet.packet_status === 'current');
  if (current.length === 0) return null;
  return [...current].sort((left, right) => {
    const byCreated = right.created_at.localeCompare(left.created_at);
    if (byCreated !== 0) return byCreated;
    if (right.dossier_version !== left.dossier_version) {
      return right.dossier_version - left.dossier_version;
    }
    return right.writing_entry_packet_id.localeCompare(left.writing_entry_packet_id);
  })[0] ?? null;
}

/**
 * Pure local-DB computation of Phase 4 Experiment & Fixed Writing Delivery workspace projections.
 * Strictly NEVER performs external HF `whoami()` calls or mutates any repository state.
 */
export async function buildExperimentAndWritingProjection(
  deps: ExperimentAndWritingProjectionDeps,
  implId: string | null,
  writingPackets: PaperImplementationWritingEntryPacket[],
  selectedCycleId?: string | null,
): Promise<{
  experiment: PaperWorkspaceExperimentProjection | null;
  writing_delivery: PaperWorkspaceWritingDeliverySummary | null;
}> {
  if (!implId) {
    return { experiment: null, writing_delivery: null };
  }

  const nowMs = Date.now();
  const [projectCycles, authorizations] = await Promise.all([
    deps.piExperimentLineageV2Repo?.listProjectValidationCycles(implId).catch(() => null) ?? null,
    deps.efAuthRepo?.listByImplementationProject(implId).catch(() => []) ?? [],
  ]);

  const cycles = projectCycles?.cycles ?? [];
  const resolvedCycleId =
    selectedCycleId !== undefined
      ? selectedCycleId
      : selectActiveWorkspaceValidationCycleId(
          cycles.map((cycle) => ({
            validation_cycle_id: cycle.validation_cycle_id,
            created_at: cycle.created_at,
            status: cycle.lifecycle_status ?? null,
          })),
        );
  const activeCycle = resolvedCycleId
    ? cycles.find((cycle) => cycle.validation_cycle_id === resolvedCycleId) ?? null
    : null;
  const activeCycleId = activeCycle?.validation_cycle_id ?? resolvedCycleId ?? null;
  const cycleLineage = activeCycleId && deps.piExperimentLineageV2Repo?.findValidationCycleExperimentLineage
    ? await deps.piExperimentLineageV2Repo
        .findValidationCycleExperimentLineage(implId, activeCycleId)
        .catch(() => null)
    : null;

  const candidateBranches = (cycleLineage?.branches ?? []).filter((branch) => !branch.retired_at);
  const inspectedBranches = await Promise.all(
    candidateBranches.map(async (branch) => {
      const bundle = deps.piExperimentSpineV2Repo
        ? await deps.piExperimentSpineV2Repo
            .findRevisionBundle(branch.branch_id, branch.current_admitted_revision_id)
            .catch(() => null)
        : null;
      const rev = bundle?.revision.work_order_revision;
      const binding =
        rev?.work_order_schema_version === 'v2' ? rev.preparation_binding : undefined;
      const receipt =
        binding?.preparation_id && deps.experimentPreparationRepo
          ? await deps.experimentPreparationRepo.find(binding.preparation_id).catch(() => null)
          : null;
      const tpl = receipt?.preview.intent.template_id ?? null;
      const isDiagnostic = tpl === 'hf-jobs-roundtrip-diagnostic@v1';
      const isScientific = tpl != null && SUPPORTED_PREPARATION_TEMPLATES.has(tpl) && !isDiagnostic;
      return {
        branch,
        bundle,
        receipt,
        templateId: tpl,
        isScientific,
        isDiagnostic,
        hasHeadRun: Boolean(branch.head_run),
        acceptedAt: receipt?.accepted_at ?? '',
      };
    }),
  );

  // P2-5: Select the intended branch deterministically instead of alphabetically first `branches[0]`:
  // prefer supported scientific templates over diagnostic-only branches, then branches with an active
  // head run, then higher admitted revision sequence, then most recently accepted preparation.
  const rankedBranches = [...inspectedBranches].sort((a, b) => {
    if (a.isScientific !== b.isScientific) return a.isScientific ? -1 : 1;
    if (a.isDiagnostic !== b.isDiagnostic) return a.isDiagnostic ? 1 : -1;
    if (a.hasHeadRun !== b.hasHeadRun) return a.hasHeadRun ? -1 : 1;
    if (a.branch.current_admitted_revision_sequence !== b.branch.current_admitted_revision_sequence) {
      return b.branch.current_admitted_revision_sequence - a.branch.current_admitted_revision_sequence;
    }
    if (a.acceptedAt !== b.acceptedAt) return b.acceptedAt.localeCompare(a.acceptedAt);
    return a.branch.branch_key.localeCompare(b.branch.branch_key);
  });

  const selectedEntry = rankedBranches[0] ?? null;
  const activeBranch = selectedEntry?.branch ?? null;
  const latestPrepReceipt = selectedEntry?.receipt ?? null;

  const templateId = selectedEntry?.templateId ?? null;
  const templateSupported = templateId != null && SUPPORTED_PREPARATION_TEMPLATES.has(templateId);
  const isDiagnosticTemplate = templateId === 'hf-jobs-roundtrip-diagnostic@v1';

  let requiredFlavor: string | null =
    latestPrepReceipt?.preview.intent.resources.execution_flavor ?? null;
  let requiredTimeoutSeconds: number | null =
    latestPrepReceipt?.preview.intent.resources.timeout_seconds ?? null;

  const headRun = activeBranch?.head_run ?? null;
  let latestRunProjection: PaperWorkspaceExperimentProjection['latest_run'] = null;
  let runnableCellCount = 0;
  let hasNonRealProviderAttempt = false;
  let hasAmbiguousEfAttempt = false;
  let hasHistoricalAuthProvenance = false;

  if (headRun && deps.efExecutionV2Repo) {
    const [prereq, runAttempts, startReadiness, runResults] = await Promise.all([
      deps.efExecutionV2Repo.resolveRealProviderRunPrerequisite
        ? deps.efExecutionV2Repo.resolveRealProviderRunPrerequisite(headRun.run_id).catch(() => null)
        : Promise.resolve(null),
      deps.efExecutionV2Repo.listRunAttempts
        ? deps.efExecutionV2Repo.listRunAttempts(headRun.run_id).catch(() => [])
        : Promise.resolve([]),
      deps.efRealProviderIntakeService
        ? deps.efRealProviderIntakeService.inspectStart(headRun.run_id, { readOnly: true }).catch(() => ({
            available: false,
            reason_code: 'INSPECT_START_UNAVAILABLE',
          }))
        : Promise.resolve({ available: false, reason_code: null }),
      deps.efScientificValidationRepo
        ? deps.efScientificValidationRepo.loadSourceBoundRunResults(headRun.run_id).catch(() => [])
        : Promise.resolve([]),
    ]);

    if (!requiredFlavor && prereq?.cells[0]) {
      requiredFlavor = prereq.cells[0].task_spec.resource_snapshot.execution_flavor ?? null;
    }
    if (!requiredTimeoutSeconds && prereq?.cells[0]) {
      requiredTimeoutSeconds = prereq.cells[0].task_spec.retry_snapshot.timeout_seconds ?? null;
    }

    const prereqCellById = new Map((prereq?.cells ?? []).map((c) => [c.run_cell.run_cell_id, c]));
    const resultsByCellId = new Set(runResults.map((r) => r.run_cell_id));
    const supportsProvisionalOutputQuery = Boolean(deps.efExecutionV2Repo.listAttemptProvisionalOutputs);

    const cells: PaperWorkspaceExperimentCellProjection[] = [];
    for (const cell of headRun.cells) {
      const pCell = prereqCellById.get(cell.run_cell_id);
      const retryCeiling = pCell?.retry_ceiling ?? 1;
      const cellAttempts = runAttempts
        .filter((a) => a.run_cell_id === cell.run_cell_id)
        .sort((a, b) => b.attempt_sequence - a.attempt_sequence);
      const latest = cellAttempts[0] ?? null;
      let latestAttemptProj: PaperWorkspaceExperimentCellAttemptProjection | null = null;
      if (latest) {
        const [cmds, collections, provisionalOutputs, reservationLink] = await Promise.all([
          deps.efExecutionV2Repo.listAttemptCommands
            ? deps.efExecutionV2Repo.listAttemptCommands(latest.id).catch(() => [])
            : Promise.resolve([]),
          deps.efExecutionV2Repo.listAttemptCollections
            ? deps.efExecutionV2Repo.listAttemptCollections(latest.id).catch(() => [])
            : Promise.resolve([]),
          deps.efExecutionV2Repo.listAttemptProvisionalOutputs
            ? deps.efExecutionV2Repo.listAttemptProvisionalOutputs(latest.id).catch(() => [])
            : Promise.resolve([]),
          deps.efAuthRepo?.findByExecutionAttempt(latest.id).catch(() => null) ?? null,
        ]);
        if (reservationLink) {
          hasHistoricalAuthProvenance = true;
        }
        if (latest.execution_mode !== 'real_provider' || latest.provenance !== 'real_provider') {
          hasNonRealProviderAttempt = true;
        }
        const axisA = classifyAxisA(latest, cmds, nowMs, retryCeiling);
        const axisB = classifyAxisB(
          latest,
          collections,
          cmds,
          provisionalOutputs,
          resultsByCellId.has(cell.run_cell_id),
          isDiagnosticTemplate,
          nowMs,
          supportsProvisionalOutputQuery,
        );
        if (axisA.isAmbiguous) {
          hasAmbiguousEfAttempt = true;
        }
        if (axisA.canRetryRealProvider) {
          runnableCellCount += 1;
        }
        latestAttemptProj = {
          attempt_id: latest.id,
          attempt_sequence: latest.attempt_sequence,
          execution_mode: latest.execution_mode,
          provenance: latest.provenance,
          lifecycle_state: latest.lifecycle_state,
          external_job_ref: latest.external_job_ref,
          terminal_reason_code: latest.terminal_reason_code,
          axis_a_status: axisA.status,
          axis_a_label: axisA.label,
          axis_a_is_ambiguous: axisA.isAmbiguous,
          queued_cancel_pending: axisA.queuedCancelPending,
          axis_b_status: axisB.status,
          axis_b_label: axisB.label,
          can_retry_real_provider: axisA.canRetryRealProvider,
        };
      } else {
        runnableCellCount += 1;
      }

      cells.push({
        run_cell_id: cell.run_cell_id,
        cell_key: cell.cell_key,
        execution_flavor: pCell?.task_spec.resource_snapshot.execution_flavor ?? requiredFlavor,
        timeout_seconds: pCell?.task_spec.retry_snapshot.timeout_seconds ?? requiredTimeoutSeconds,
        retry_ceiling: retryCeiling,
        latest_attempt: latestAttemptProj,
      });
    }

    const contributingRealAttemptIds = cells
      .map((cell) => cell.latest_attempt)
      .filter((attempt): attempt is NonNullable<typeof attempt> => (
        attempt !== null && attempt.execution_mode === 'real_provider'
      ))
      .map((attempt) => attempt.attempt_id);
    let queueObligationReceipts: NonNullable<
      NonNullable<PaperWorkspaceExperimentProjection['latest_run']>['queue_obligation_receipts']
    > = [];
    let queueObligationReceiptsError: string | undefined;
    if (
      deps.efExecutionV2Repo.listRunAttempts
      && deps.efExecutionV2Repo.findRealProviderExecutionStart
      && contributingRealAttemptIds.length > 0
    ) {
      try {
        queueObligationReceipts = await resolveVerifiedRunN7QueueReceipts(
          headRun.run_id,
          {
            listRunAttempts: deps.efExecutionV2Repo.listRunAttempts.bind(deps.efExecutionV2Repo),
            findRealProviderExecutionStart: deps.efExecutionV2Repo.findRealProviderExecutionStart.bind(
              deps.efExecutionV2Repo,
            ),
          },
          { contributingAttemptIds: contributingRealAttemptIds },
        );
      } catch (error) {
        const domainReasonCode =
          error instanceof AppError && typeof error.details?.reason_code === 'string'
            ? error.details.reason_code
            : error instanceof AppError
              ? error.errorCode
              : null;
        queueObligationReceiptsError = domainReasonCode ?? 'N7_RECEIPT_VERIFICATION_FAILED';
      }
    }

    latestRunProjection = {
      run_id: headRun.run_id,
      run_manifest_hash: headRun.run_manifest_hash,
      start_readiness: startReadiness,
      cells,
      ...(queueObligationReceipts.length > 0
        ? { queue_obligation_receipts: queueObligationReceipts }
        : {}),
      ...(queueObligationReceiptsError
        ? { queue_obligation_receipts_error: queueObligationReceiptsError }
        : {}),
    };
  }

  // Classify standing provider authorizations strictly using local DB state (ZERO external whoami() calls!)
  const expectedProvider =
    templateId === 'paper1-clef-tar-order-preservation@v1'
    || templateId === 'paper1-clef-tar-order-preservation@v2'
    || templateId === 'wing2-pmc-gate1ab@v1'
    || templateId === 'paper2-musique-cycle1-audit@v1'
      ? 'local_process'
      : 'hf_jobs';
  const activeAuthRows = authorizations.filter(
    (entry) => (templateId === null || entry.authorization.provider === expectedProvider)
      && entry.authorization.revoked_at === null,
  );
  const activeAuthorizations: PaperWorkspaceExperimentAuthorizationItem[] = [];
  for (const entry of activeAuthRows) {
    const auth = entry.authorization;
    const usage = entry.usage;
    let settledMicroUsd: number | null = null;
    let activeReservedMicroUsd: number | null = null;
    if (deps.efAuthRepo?.listReservationsByAuthorizationId) {
      const reservations = await deps.efAuthRepo
        .listReservationsByAuthorizationId(auth.authorization_id)
        .catch(() => null);
      if (reservations) {
        settledMicroUsd = reservations
          .filter((r) => r.state === 'settled')
          .reduce((sum, r) => sum + (r.settled_micro_usd ?? 0), 0);
        activeReservedMicroUsd = reservations
          .filter((r) => r.state === 'reserved')
          .reduce((sum, r) => sum + r.reserved_micro_usd, 0);
      }
    }
    const expMs = Date.parse(auth.expires_at);
    const expired = !Number.isFinite(expMs) || expMs <= nowMs;
    const staticIssues: string[] = [];
    if (expired) staticIssues.push('AUTHORIZATION_EXPIRED');
    if (requiredFlavor && !auth.allowed_flavors.includes(requiredFlavor)) {
      staticIssues.push(`FLAVOR_NOT_ALLOWED:${requiredFlavor}`);
    }
    if (requiredTimeoutSeconds && auth.max_timeout_seconds < requiredTimeoutSeconds) {
      staticIssues.push(`TIMEOUT_EXCEEDS_ENVELOPE:${requiredTimeoutSeconds}`);
    }
    const neededCells = Math.max(1, runnableCellCount);
    if (auth.max_concurrency < neededCells) {
      staticIssues.push(`CONCURRENCY_BELOW_BATCH:${neededCells}`);
    }
    const isZeroUnitCostProvider = auth.provider === 'local_process';
    if (
      settledMicroUsd !== null
      && (isZeroUnitCostProvider
        ? settledMicroUsd > auth.spend_ceiling_micro_usd
        : settledMicroUsd >= auth.spend_ceiling_micro_usd)
    ) {
      staticIssues.push('SPEND_CEILING_PERMANENTLY_EXHAUSTED');
    }
    activeAuthorizations.push({
      authorization_id: auth.authorization_id,
      provider: auth.provider,
      provider_namespace: auth.provider_namespace,
      spend_ceiling_micro_usd: auth.spend_ceiling_micro_usd,
      committed_micro_usd: usage.committed_micro_usd,
      remaining_micro_usd: usage.remaining_micro_usd,
      active_reservation_count: usage.active_reservation_count,
      settled_micro_usd: settledMicroUsd,
      active_reserved_micro_usd: activeReservedMicroUsd,
      allowed_flavors: auth.allowed_flavors,
      max_concurrency: auth.max_concurrency,
      max_timeout_seconds: auth.max_timeout_seconds,
      expires_at: auth.expires_at,
      expired,
      static_issues: staticIssues,
    });
  }

  let flowState: PaperWorkspaceAuthorizationFlowState = 'none';
  if (activeAuthorizations.length === 0) {
    flowState = 'none';
  } else if (activeAuthorizations.length > 1) {
    flowState = 'ambiguous_multiple';
  } else {
    const sole = activeAuthorizations[0]!;
    const neededCells = Math.max(1, runnableCellCount);
    const isZeroUnitCostSole = sole.provider === 'local_process';
    const spendBlockedInFlight = isZeroUnitCostSole
      ? sole.committed_micro_usd > sole.spend_ceiling_micro_usd
      : sole.remaining_micro_usd <= 0;
    if (sole.static_issues.length > 0) {
      flowState = 'single_invalid_replace';
    } else if (
      sole.active_reservation_count > 0
      && (sole.active_reservation_count + neededCells > sole.max_concurrency
        || spendBlockedInFlight)
    ) {
      flowState = 'single_wait_in_flight';
    } else {
      flowState = 'single_usable_pending_identity';
    }
  }

  const experiment: PaperWorkspaceExperimentProjection = {
    implementation_project_id: implId,
    active_validation_cycle_id: activeCycleId,
    active_branch_id: activeBranch?.branch_id ?? null,
    active_branch_key: activeBranch?.branch_key ?? null,
    current_admitted_revision_id: activeBranch?.current_admitted_revision_id ?? null,
    branches: rankedBranches.map((entry) => ({
      branch_id: entry.branch.branch_id,
      branch_key: entry.branch.branch_key,
      current_admitted_revision_id: entry.branch.current_admitted_revision_id,
      current_admitted_revision_sequence: entry.branch.current_admitted_revision_sequence,
      template_id: entry.templateId,
      head_run_id: entry.branch.head_run_id,
      is_selected: entry.branch.branch_id === activeBranch?.branch_id,
    })),
    identity_verification_state: 'not_checked_in_projection',
    template_id: templateId,
    template_supported: templateSupported,
    required_flavor: requiredFlavor,
    required_timeout_seconds: requiredTimeoutSeconds,
    runnable_cell_count: runnableCellCount,
    has_non_real_provider_attempt: hasNonRealProviderAttempt,
    has_historical_authorization_provenance: hasHistoricalAuthProvenance,
    latest_preparation: latestPrepReceipt
      ? {
          preparation_id: latestPrepReceipt.preparation_id,
          branch_key: latestPrepReceipt.branch_key,
          template_id: latestPrepReceipt.preview.intent.template_id,
          source_kind: latestPrepReceipt.preview.intent.source?.kind,
          execution_intent: latestPrepReceipt.preview.intent.execution_intent,
          preview_hash: latestPrepReceipt.preview.preview_hash,
          source_hash: latestPrepReceipt.preview.source_hash,
          confirmation_record_id: latestPrepReceipt.confirmation_record_id,
          completed_branch_id: latestPrepReceipt.completed_branch_id,
          completed_revision_id: latestPrepReceipt.completed_revision_id,
          last_error_code: latestPrepReceipt.last_error_code,
          accepted_at: latestPrepReceipt.accepted_at,
        }
      : null,
    authorization_state: {
      flow_state: flowState,
      active_count: activeAuthorizations.length,
      active_authorizations: activeAuthorizations,
    },
    latest_run: latestRunProjection,
    has_ambiguous_ef_attempt: hasAmbiguousEfAttempt,
  };

  // Fixed Writing Delivery projection (reads immutable committed snapshot only)
  const currentWritingPacket =
    selectNewestCurrentWritingPacket(writingPackets) ?? writingPackets[0] ?? null;
  let writingDelivery: PaperWorkspaceWritingDeliverySummary | null = null;
  if (currentWritingPacket) {
    try {
      const delivery = readScientificWritingDelivery(currentWritingPacket);
      const verdict = delivery.comparison.registered_relation;
      const basePath = `/paper-implementation/projects/${encodeURIComponent(implId)}/writing-entry-packets/${encodeURIComponent(currentWritingPacket.writing_entry_packet_id)}/delivery`;
      writingDelivery = {
        implementation_project_id: implId,
        writing_entry_packet_id: currentWritingPacket.writing_entry_packet_id,
        dossier_id: currentWritingPacket.dossier_id,
        available: true,
        unavailable_reason: null,
        delivery_hash: delivery.content_hash,
        n7_confirmation_qualification:
          delivery.closure.scientific_authority?.n7_confirmation_qualification ?? 'not_established',
        ...(delivery.queue_obligation_receipt_refs?.length
          ? { queue_obligation_receipt_refs: delivery.queue_obligation_receipt_refs }
          : {}),
        comparison_verdict: verdict,
        threshold_ppm: 20_000,
        rows: delivery.rows.map((row) => ({
          row_key: row.row_key,
          value: row.value,
          unit: row.unit,
          display_value: row.display_value,
          display_unit: row.display_unit,
          observation_count: row.observation_refs.length,
          observation_refs: row.observation_refs.map((ref) => ({
            run_cell_id: ref.run_cell_id,
            result_id: ref.result_id,
            observation_id: ref.observation_id,
            observation_key: ref.observation_key,
            observation_hash: ref.observation_hash,
          })),
        })),
        limitations: delivery.accepted_preview.limitations ?? [],
        json_endpoint: basePath,
        csv_endpoint: `${basePath}?format=csv`,
      };
    } catch (err) {
      writingDelivery = {
        implementation_project_id: implId,
        writing_entry_packet_id: currentWritingPacket.writing_entry_packet_id,
        dossier_id: currentWritingPacket.dossier_id,
        available: false,
        unavailable_reason:
          err instanceof Error ? err.message : '当前写作入口包未绑定固定科学实验交付快照。',
        delivery_hash: null,
        n7_confirmation_qualification: null,
        comparison_verdict: null,
        threshold_ppm: null,
        rows: [],
        limitations: [],
        json_endpoint: null,
        csv_endpoint: null,
      };
    }
  }

  return { experiment, writing_delivery: writingDelivery };
}
