import { useEffect, useMemo, useState } from 'react';
import type {
  EfProviderIdentityResponse,
  PaperWorkspaceActiveGateSummary,
  PaperWorkspacePendingProposalRecord,
  PaperWorkspaceProjection,
  PaperWorkspaceRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type { TopicSelectionFunctionalRef } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import { isDesktopClientAvailable, paperWorkspaceApi } from './paper-workspace-api';

export interface ExperimentAndWritingCardsProps {
  workspace: PaperWorkspaceRecord;
  projection: PaperWorkspaceProjection;
  activeGate: PaperWorkspaceActiveGateSummary;
  pendingProposals: PaperWorkspacePendingProposalRecord[];
  onRefreshAll: () => Promise<void>;
  onOpenExperimentFoundation: () => void;
}

function generateKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

function formatUsdFromMicro(microUsd: number): string {
  return `$${(microUsd / 1_000_000).toFixed(4)}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

const SUPPORTED_TEMPLATES = new Set([
  'hf-ag-news-lora@v1',
  'hf-jobs-roundtrip-diagnostic@v1',
]);

/**
 * Phase 4 conversation-stream surfaces for:
 *  1. Unbootstrapped promoted bridge -> Paper Implementation handoff (`POST /paper-implementation/topic-handoffs`)
 *  2. Two-step Experiment Preparation (`prepare_only`) & Project-level EF Execution Authorization (5-state + privileged `whoami()`)
 *  3. Pre-start N7 Native Queue Review Preview & Explicit Real-Provider Run Start
 *  4. Native EF Remote-Unverified / Ambiguous Attempt Protection (`s-ambiguous`)
 *  5. Fixed Scientific Writing Delivery Preview (`s-writing`, including compact-width inline preview)
 */
export function ExperimentAndWritingCards({
  workspace,
  projection,
  activeGate,
  pendingProposals,
  onRefreshAll,
  onOpenExperimentFoundation,
}: ExperimentAndWritingCardsProps) {
  const desktopWriteReady = isDesktopClientAvailable();
  const experiment = projection.experiment ?? null;
  const writingDelivery = projection.writing_delivery ?? null;

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Privileged read-only HF account identity verification (Electron desktop only; never called from browser)
  const [providerIdentity, setProviderIdentity] = useState<EfProviderIdentityResponse | null>(null);
  const [checkingIdentity, setCheckingIdentity] = useState(false);

  // Step 1: Experiment Preparation (`prepare_only`) unprefilled human confirmation state
  const [prepConfirmed, setPrepConfirmed] = useState(false);
  const [prepRationale, setPrepRationale] = useState('');
  const [recomputedPreview, setRecomputedPreview] = useState<Record<string, unknown> | null>(null);

  // Step 2: Project-level EF Execution Authorization state (unprefilled confirmation)
  const [authConfirmed, setAuthConfirmed] = useState(false);
  const [authCeilingUsd, setAuthCeilingUsd] = useState('5.00');
  const [authMaxConcurrency, setAuthMaxConcurrency] = useState('2');
  const [authExpiryHours, setAuthExpiryHours] = useState('24');
  const [revokeReasonByAuthId, setRevokeReasonByAuthId] = useState<Record<string, string>>({});

  // Explicit Start & Pre-start N7 Queue Review Preview state
  const [queueBusinessKey, setQueueBusinessKey] = useState(() => generateKey('ef_queue'));
  const [queuePreviewStage1, setQueuePreviewStage1] = useState<Record<string, unknown> | null>(null);
  const [queuePreviewStage2, setQueuePreviewStage2] = useState<Record<string, unknown> | null>(null);
  const [queueMappingJson, setQueueMappingJson] = useState('');
  const [queueConfirmRationale, setQueueConfirmRationale] = useState('');
  const [cancelReasonByAttemptId, setCancelReasonByAttemptId] = useState<Record<string, string>>({});

  // Compact-screen in-place writing delivery source preview toggle
  const [writingPreviewExpanded, setWritingPreviewExpanded] = useState(false);

  const pendingExpPrepProposal = useMemo(
    () =>
      pendingProposals.find(
        (p) => p.proposal_kind === 'experiment_preparation' && p.status === 'pending',
      ) ?? null,
    [pendingProposals],
  );

  // Reset form drafts on workspace change
  useEffect(() => {
    setError(null);
    setNotice(null);
    setPrepConfirmed(false);
    setPrepRationale('');
    setRecomputedPreview(null);
    setAuthConfirmed(false);
    setRevokeReasonByAuthId({});
    setQueueBusinessKey(generateKey('ef_queue'));
    setQueuePreviewStage1(null);
    setQueuePreviewStage2(null);
    setQueueMappingJson('');
    setQueueConfirmRationale('');
    setCancelReasonByAttemptId({});
  }, [workspace.id]);

  // Verify live HF account namespace ONLY via privileged Electron IPC when implementation project exists
  const refreshProviderIdentity = async () => {
    if (!desktopWriteReady) {
      setProviderIdentity({
        provider: 'hf_jobs',
        verified: false,
        reason_code: 'EXECUTION_AUTHORIZATION_IDENTITY_UNAVAILABLE',
      });
      return;
    }
    setCheckingIdentity(true);
    try {
      const res = await paperWorkspaceApi.checkEfProviderIdentity();
      setProviderIdentity(res);
    } catch {
      setProviderIdentity({
        provider: 'hf_jobs',
        verified: false,
        reason_code: 'EXECUTION_AUTHORIZATION_IDENTITY_UNAVAILABLE',
      });
    } finally {
      setCheckingIdentity(false);
    }
  };

  useEffect(() => {
    if (experiment?.implementation_project_id) {
      void refreshProviderIdentity();
    } else {
      setProviderIdentity(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [experiment?.implementation_project_id, desktopWriteReady]);

  // Combine local DB authorization state with desktop-verified live HF namespace
  const effectiveAuthAssessment = useMemo(() => {
    if (!experiment) return null;
    const { flow_state, active_authorizations } = experiment.authorization_state;
    const verifiedNamespace =
      providerIdentity && providerIdentity.verified ? providerIdentity.provider_namespace : null;

    if (active_authorizations.length === 0) {
      return {
        effectiveState: 'none' as const,
        verifiedNamespace,
        namespaceMismatch: false,
      };
    }
    if (active_authorizations.length > 1) {
      return {
        effectiveState: 'ambiguous_multiple' as const,
        verifiedNamespace,
        namespaceMismatch: false,
      };
    }
    const sole = active_authorizations[0]!;
    const namespaceMismatch =
      verifiedNamespace !== null && sole.provider_namespace !== verifiedNamespace;
    if (flow_state === 'single_invalid_replace' || namespaceMismatch) {
      return {
        effectiveState: 'single_invalid_replace' as const,
        verifiedNamespace,
        namespaceMismatch,
      };
    }
    if (flow_state === 'single_wait_in_flight') {
      return {
        effectiveState: 'single_wait_in_flight' as const,
        verifiedNamespace,
        namespaceMismatch: false,
      };
    }
    return {
      effectiveState:
        verifiedNamespace !== null
          ? ('single_usable_verified' as const)
          : ('single_usable_pending_identity' as const),
      verifiedNamespace,
      namespaceMismatch: false,
    };
  }, [experiment, providerIdentity]);

  const handleTriggerPiHandoff = async () => {
    if (!workspace.accepted_bridge_id) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await paperWorkspaceApi.triggerPaperImplementationTopicHandoff(
        workspace.accepted_bridge_id,
      );
      setNotice(
        res.status === 'created'
          ? '已完成论文实施项目承接与初始化。'
          : '已幂等关联现有论文实施项目。',
      );
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRecomputePreparationPreview = async () => {
    if (!pendingExpPrepProposal) return;
    const projectId =
      pendingExpPrepProposal.implementation_project_id ?? experiment?.implementation_project_id;
    const cycleId =
      pendingExpPrepProposal.validation_cycle_id ?? experiment?.active_validation_cycle_id;
    const rawIntent = asRecord(pendingExpPrepProposal.payload.intent);
    if (!projectId || !cycleId || !rawIntent) {
      setError('实验准备提案缺少项目、验证周期或模板意图，无法重算预览。');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const forcedIntent = { ...rawIntent, execution_intent: 'prepare_only' };
      const preview = await paperWorkspaceApi.previewExperimentPreparation(
        projectId,
        cycleId,
        forcedIntent,
      );
      setRecomputedPreview(preview);
      setNotice('已实时重算实验准备预览摘要（prepare_only，不含执行或付费授权）。');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptPreparationStep1 = async () => {
    if (!pendingExpPrepProposal) return;
    if (!prepConfirmed) {
      setError('请先勾选确认仅接受实验资产准备（不触发执行与扣费）。');
      return;
    }
    if (!prepRationale.trim()) {
      setError('请填写实验准备确认理由（不可留空）。');
      return;
    }
    const projectId =
      pendingExpPrepProposal.implementation_project_id ?? experiment?.implementation_project_id;
    const cycleId =
      pendingExpPrepProposal.validation_cycle_id ?? experiment?.active_validation_cycle_id;
    const rawIntent = asRecord(pendingExpPrepProposal.payload.intent);
    if (!projectId || !cycleId || !rawIntent) {
      setError('实验准备提案缺少必要上下文，无法提交。');
      return;
    }
    const templateId = typeof rawIntent.template_id === 'string' ? rawIntent.template_id : '';
    if (!SUPPORTED_TEMPLATES.has(templateId)) {
      setError('当前实验设计暂不支持自动准备模板。');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const forcedIntent = { ...rawIntent, execution_intent: 'prepare_only' };
      const preview =
        recomputedPreview
        ?? (await paperWorkspaceApi.previewExperimentPreparation(projectId, cycleId, forcedIntent));
      const previewHash = String(preview.preview_hash ?? pendingExpPrepProposal.preview_hash ?? '');
      const sourceHash = String(preview.source_hash ?? pendingExpPrepProposal.source_hash ?? '');
      const validationCycleId = String(preview.validation_cycle_id ?? cycleId);
      const confirmationRecordId =
        pendingExpPrepProposal.reserved_confirmation_record_id ?? generateKey('pihc_prep');
      const businessKey =
        pendingExpPrepProposal.acceptance_business_idempotency_key ?? generateKey('prep_accept');

      await paperWorkspaceApi.createPiHumanConfirmation(projectId, {
        confirmation_record_id: confirmationRecordId,
        confirmation_scope: 'work_order_admission',
        rationale: prepRationale.trim(),
        confirmed_by_actor_type: 'human',
        confirmed_by_actor_id: 'desktop_researcher',
        target_refs: [
          { ref_type: 'validation_cycle', ref_id: validationCycleId },
          { ref_type: 'experiment_preparation_preview', ref_id: previewHash },
        ],
        reviewed_sources: [
          {
            source_ref: { ref_type: 'experiment_preparation_preview', ref_id: previewHash },
            source_hash: previewHash,
          },
          {
            source_ref: { ref_type: 'experiment_preparation_source', ref_id: validationCycleId },
            source_hash: sourceHash,
          },
        ],
      });

      await paperWorkspaceApi.acceptExperimentPreparation(projectId, validationCycleId, {
        intent: forcedIntent,
        expected_preview_hash: previewHash,
        business_idempotency_key: businessKey,
        confirmation_record_id: confirmationRecordId,
      });

      setPrepConfirmed(false);
      setPrepRationale('');
      setRecomputedPreview(null);
      setNotice('步骤 1/2 已完成：实验资产准备与工作单准入已受理（尚未授予外部计算费用授权）。');
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleIssueAuthorizationStep2 = async () => {
    if (!experiment?.implementation_project_id) return;
    if (!providerIdentity?.verified) {
      setError('HF 账号命名空间尚未核验，禁止签发执行与费用授权。');
      return;
    }
    if (!authConfirmed) {
      setError('请先逐项确认供应商、实名账号命名空间、机型、并发、超时与预算上限。');
      return;
    }
    const ceilingDollars = Number(authCeilingUsd);
    const maxConcurrency = Number(authMaxConcurrency);
    const expiryHours = Number(authExpiryHours);
    if (!Number.isFinite(ceilingDollars) || ceilingDollars <= 0) {
      setError('请输入大于 0 的预算上限（美元）。');
      return;
    }
    if (!Number.isInteger(maxConcurrency) || maxConcurrency < 1 || maxConcurrency > 16) {
      setError('最大并发数须为 1–16 之间的整数。');
      return;
    }
    if (!Number.isFinite(expiryHours) || expiryHours <= 0 || expiryHours > 720) {
      setError('授权有效期须为 1–720 小时。');
      return;
    }
    const requiredFlavor = experiment.required_flavor ?? 'l4x1';
    const maxTimeout = Math.max(60, experiment.required_timeout_seconds ?? 3600);
    const expiresAt = new Date(Date.now() + expiryHours * 3600 * 1000).toISOString();

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await paperWorkspaceApi.issueEfExecutionAuthorization({
        business_idempotency_key: generateKey('ef_auth_issue'),
        implementation_project_id: experiment.implementation_project_id,
        provider_namespace: providerIdentity.provider_namespace,
        spend_ceiling_micro_usd: Math.round(ceilingDollars * 1_000_000),
        allowed_flavors: [requiredFlavor],
        max_concurrency: maxConcurrency,
        max_timeout_seconds: maxTimeout,
        expires_at: expiresAt,
      });
      setAuthConfirmed(false);
      setNotice(
        `已为账号 ${providerIdentity.provider_namespace} 签发项目级有期执行与费用授权（尚未自动启动远端作业）。`,
      );
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeAuthorization = async (authorizationId: string) => {
    const reason = (revokeReasonByAuthId[authorizationId] ?? '').trim();
    if (!reason) {
      setError('撤销执行授权须填写明确理由。');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await paperWorkspaceApi.revokeEfExecutionAuthorization(authorizationId, {
        business_idempotency_key: generateKey('ef_auth_revoke'),
        reason,
      });
      setRevokeReasonByAuthId((prev) => {
        const next = { ...prev };
        delete next[authorizationId];
        return next;
      });
      setNotice('已撤销指定执行授权，可重新核对并签发新授权。');
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLoadQueueReviewStage1 = async (runId: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const preview = await paperWorkspaceApi.previewEfNativeQueueReview(runId, {
        business_idempotency_key: queueBusinessKey,
      });
      setQueuePreviewStage1(preview);
      setQueuePreviewStage2(null);
      setNotice('已拉取冻结延后义务目录，请核对并填写映射后再校验确认摘要。');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyQueueReviewStage2 = async (runId: string) => {
    let parsedMapping: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(queueMappingJson);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('映射须为 JSON 对象。');
      }
      parsedMapping = parsed as Record<string, unknown>;
    } catch (err) {
      setError(`延后义务映射 JSON 解析失败：${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const verified = await paperWorkspaceApi.previewEfNativeQueueReview(runId, {
        business_idempotency_key: queueBusinessKey,
        mapping: parsedMapping,
      });
      setQueuePreviewStage2(verified);
      setNotice('入队义务映射与回执核验通过，请填写人工确认理由后启动远端批次。');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExplicitStartRun = async (runId: string, withN7QueueReview: boolean) => {
    if (!experiment?.implementation_project_id) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      let n7DeferredReview:
        | { confirmation_record_id: string; mapping: Record<string, unknown> }
        | undefined;
      if (withN7QueueReview) {
        if (!queuePreviewStage2 || !queueConfirmRationale.trim()) {
          setError('完成 N7 入队义务审阅启动前，请先通过映射校验并填写独立确认理由。');
          setBusy(false);
          return;
        }
        const parsedMapping = JSON.parse(queueMappingJson) as Record<string, unknown>;
        const targetRefs = (queuePreviewStage2.target_refs ?? []) as TopicSelectionFunctionalRef[];
        const reviewedSources = (queuePreviewStage2.reviewed_sources ?? []) as Array<{
          source_ref: TopicSelectionFunctionalRef;
          source_hash: string;
        }>;
        const queueConfirmId = generateKey('pihc_queue');
        await paperWorkspaceApi.createPiHumanConfirmation(experiment.implementation_project_id, {
          confirmation_record_id: queueConfirmId,
          confirmation_scope: 'work_order_admission',
          rationale: queueConfirmRationale.trim(),
          confirmed_by_actor_type: 'human',
          confirmed_by_actor_id: 'desktop_researcher',
          target_refs: targetRefs,
          reviewed_sources: reviewedSources,
        });
        n7DeferredReview = {
          confirmation_record_id: queueConfirmId,
          mapping: parsedMapping,
        };
      }
      await paperWorkspaceApi.startEfRealProviderExecution(runId, {
        business_idempotency_key: queueBusinessKey,
        ...(n7DeferredReview ? { n7_deferred_review: n7DeferredReview } : {}),
      });
      setQueuePreviewStage1(null);
      setQueuePreviewStage2(null);
      setQueueConfirmRationale('');
      setQueueBusinessKey(generateKey('ef_queue'));
      setNotice('已显式启动远端受控实验批次并落盘队列回执。');
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCancelRemoteAttempt = async (attemptId: string) => {
    const reason = (cancelReasonByAttemptId[attemptId] ?? '').trim() || '研究者主动取消远端实验尝试';
    setBusy(true);
    setError(null);
    try {
      await paperWorkspaceApi.cancelEfRealProviderAttempt(attemptId, {
        business_idempotency_key: generateKey('ef_cancel'),
        reason,
      });
      setNotice('已提交远端实验取消请求，系统将在排空周期内确认远端终止。');
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const showPiHandoff = activeGate.gate_kind === 'pi_handoff_pending' && Boolean(workspace.accepted_bridge_id);
  const showExperimentSurface = Boolean(experiment || pendingExpPrepProposal);
  const showWritingSurface = Boolean(writingDelivery);

  if (!showPiHandoff && !showExperimentSurface && !showWritingSurface) {
    return null;
  }

  const actionsDisabled = busy || !desktopWriteReady;
  const prepIntent = pendingExpPrepProposal ? asRecord(pendingExpPrepProposal.payload.intent) : null;
  const prepTemplateId = typeof prepIntent?.template_id === 'string' ? prepIntent.template_id : null;
  const prepTemplateSupported = prepTemplateId != null && SUPPORTED_TEMPLATES.has(prepTemplateId);
  const activeRun = experiment?.latest_run ?? null;
  const needsQueueReview = activeRun?.start_readiness.reason_code === 'N7_QUEUE_REVIEW_REQUIRED';

  return (
    <>
      {error && (
        <div className="pw-decision-callout danger" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="pw-decision-callout" role="status">
          {notice}
        </div>
      )}

      {/* 1. Unbootstrapped promoted bridge explicit PI handoff */}
      {showPiHandoff && (
        <section className="pw-decision-surface" aria-label="论文实施承接引导">
          <div className="pw-decision-head">
            <div>
              <h4 className="pw-decision-title">已立项晋升 · 等待承接论文实施</h4>
              <p className="pw-decision-sub">
                选题晋升桥接已冻结保存，尚未初始化论文实施项目。点击下方按钮将幂等创建并绑定实施工作区，保留当前所有会话与材料。
              </p>
            </div>
            <span className="pw-status-chip warm">待承接</span>
          </div>
          <div className="pw-action-row">
            <button
              type="button"
              className="pw-btn primary"
              disabled={actionsDisabled}
              onClick={() => void handleTriggerPiHandoff()}
            >
              {busy ? '正在承接…' : '承接并进入论文实施'}
            </button>
          </div>
        </section>
      )}

      {/* 2. Step 1/2: Experiment Preparation Acceptance (`prepare_only`) */}
      {pendingExpPrepProposal && (
        <section className="pw-decision-surface" aria-label="实验准备接受（步骤 1 / 2）">
          <div className="pw-decision-head">
            <div>
              <h4 className="pw-decision-title">步骤 1 / 2 · 仅接受实验准备（不执行、不含费用授权）</h4>
              <p className="pw-decision-sub">
                核对实验资产、冻结版本与运行边界后受理工作单准备。此操作不向外部平台提交作业，也不授予任何外部计算扣费权限。
              </p>
            </div>
            <span className="pw-status-chip warm">待确认</span>
          </div>

          <div className="pw-decision-section">
            {!prepTemplateSupported ? (
              <div className="pw-decision-callout danger">
                当前实验模板暂不支持自动准备，仅支持受管对照模板（AG News LoRA 对照与最小联通诊断）；请在实验基础工作台手动维护。
              </div>
            ) : (
              <>
                <div className="pw-action-row">
                  <button
                    type="button"
                    className="pw-btn"
                    disabled={actionsDisabled}
                    onClick={() => void handleRecomputePreparationPreview()}
                  >
                    重算最新准备预览
                  </button>
                </div>

                <details className="pw-hash-details">
                  <summary>展开完整 64 位摘要与 40 位代码版本核对</summary>
                  <div>
                    预览摘要：
                    <code>
                      {String(
                        recomputedPreview?.preview_hash
                          ?? pendingExpPrepProposal.preview_hash
                          ?? '（待重算）',
                      )}
                    </code>
                  </div>
                  <div>
                    来源摘要：
                    <code>
                      {String(
                        recomputedPreview?.source_hash ?? pendingExpPrepProposal.source_hash,
                      )}
                    </code>
                  </div>
                  {prepIntent?.materials && typeof prepIntent.materials === 'object' ? (
                    <div>
                      代码与模型提交：
                      <code>{JSON.stringify(prepIntent.materials)}</code>
                    </div>
                  ) : null}
                </details>

                <label className="pw-check-row">
                  <input
                    type="checkbox"
                    disabled={actionsDisabled}
                    checked={prepConfirmed}
                    onChange={(e) => setPrepConfirmed(e.target.checked)}
                  />
                  <span>
                    我已核对实验准备预览与数据/代码版本，确认本次仅受理准备与工作单准入（不自动执行、不授予费用权限）
                  </span>
                </label>

                <div className="pw-field">
                  <label className="pw-field-label" htmlFor="exp-prep-rationale">
                    准备确认理由（必填，不预填）
                  </label>
                  <textarea
                    id="exp-prep-rationale"
                    className="pw-textarea"
                    placeholder="写下核对代码版本、数据集范围与准备边界后的确认依据..."
                    disabled={actionsDisabled}
                    value={prepRationale}
                    onChange={(e) => setPrepRationale(e.target.value)}
                  />
                </div>

                <div className="pw-action-row">
                  <button
                    type="button"
                    className="pw-btn primary"
                    disabled={actionsDisabled || !prepConfirmed || !prepRationale.trim()}
                    onClick={() => void handleAcceptPreparationStep1()}
                  >
                    确认仅接受实验准备
                  </button>
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {/* 3. Step 2/2: Project-level Bounded EF Execution & Spend Authorization (5-state) */}
      {experiment && effectiveAuthAssessment && (
        <section className="pw-decision-surface" aria-label="项目级有期执行与费用授权（步骤 2 / 2）">
          <div className="pw-decision-head">
            <div>
              <h4 className="pw-decision-title">步骤 2 / 2 · 项目级有期执行与费用授权</h4>
              <p className="pw-decision-sub">
                外部供应商：<strong>hf_jobs</strong> · 实名账号命名空间：
                {checkingIdentity ? (
                  <span> 核验中…</span>
                ) : providerIdentity?.verified ? (
                  <strong> {providerIdentity.provider_namespace}（已核验）</strong>
                ) : (
                  <strong> 未核验（请先在桌面端配置有效 HF 凭证）</strong>
                )}
              </p>
            </div>
            <span
              className={`pw-status-chip ${
                effectiveAuthAssessment.effectiveState === 'single_usable_verified'
                  ? 'green'
                  : effectiveAuthAssessment.effectiveState === 'ambiguous_multiple'
                    ? 'rejected'
                    : 'warm'
              }`}
            >
              {effectiveAuthAssessment.effectiveState === 'single_usable_verified'
                ? '可复用有效授权'
                : effectiveAuthAssessment.effectiveState === 'single_wait_in_flight'
                  ? '在途预留等待结算'
                  : effectiveAuthAssessment.effectiveState === 'ambiguous_multiple'
                    ? '多条授权冲突'
                    : effectiveAuthAssessment.effectiveState === 'single_invalid_replace'
                      ? '需先撤销旧授权'
                      : '待授权'}
            </span>
          </div>

          <div className="pw-decision-section">
            {experiment.has_non_real_provider_attempt ? (
              <div className="pw-decision-callout danger">
                当前运行包含非真实供应商（本地模拟）尝试，原生真实供应商入队不可直接启动；请先检查或新建真实供应商工作单版本，无需重复签发或替换 HF 授权。
              </div>
            ) : (
              <>
                <div className="pw-action-row">
                  <button
                    type="button"
                    className="pw-btn"
                    disabled={checkingIdentity || !desktopWriteReady}
                    onClick={() => void refreshProviderIdentity()}
                  >
                    {checkingIdentity ? '核验中…' : '重新核验 HF 账号身份'}
                  </button>
                  <button
                    type="button"
                    className="pw-btn"
                    disabled={!desktopWriteReady}
                    onClick={onOpenExperimentFoundation}
                  >
                    打开实验基础工作台
                  </button>
                </div>

                {/* Active authorizations list with 5-state honest actions */}
                {experiment.authorization_state.active_authorizations.map((auth) => (
                  <div className="pw-decision-callout" key={auth.authorization_id}>
                    <div>
                      <strong>存储账号命名空间：{auth.provider_namespace}</strong> · 上限{' '}
                      {formatUsdFromMicro(auth.spend_ceiling_micro_usd)} · 已占/已用{' '}
                      {formatUsdFromMicro(auth.committed_micro_usd)} · 剩余{' '}
                      {formatUsdFromMicro(auth.remaining_micro_usd)} · 机型{' '}
                      {auth.allowed_flavors.join(', ')} · 并发 {auth.max_concurrency} · 单次超时{' '}
                      {auth.max_timeout_seconds}s · 到期 {auth.expires_at}
                    </div>
                    {auth.active_reservation_count > 0 && (
                      <div className="pw-decision-sub">
                        当前存在 {auth.active_reservation_count} 笔在途预留
                        {auth.active_reserved_micro_usd !== null
                          ? `（在途预留 ${formatUsdFromMicro(auth.active_reserved_micro_usd)}，已结算 ${formatUsdFromMicro(auth.settled_micro_usd ?? 0)}）`
                          : ''}
                        。
                      </div>
                    )}
                    {auth.static_issues.length > 0 && (
                      <div className="pw-decision-sub">
                        不可直接复用原因：{auth.static_issues.join('；')}
                      </div>
                    )}
                    {(effectiveAuthAssessment.effectiveState === 'single_invalid_replace'
                      || effectiveAuthAssessment.effectiveState === 'ambiguous_multiple') && (
                      <div className="pw-field-row">
                        <input
                          className="pw-input"
                          placeholder="填写撤销该授权的原因（例如：旧授权已过期/命名空间不符/消除多条授权歧义）..."
                          disabled={actionsDisabled}
                          value={revokeReasonByAuthId[auth.authorization_id] ?? ''}
                          onChange={(e) =>
                            setRevokeReasonByAuthId((prev) => ({
                              ...prev,
                              [auth.authorization_id]: e.target.value,
                            }))
                          }
                        />
                        <button
                          type="button"
                          className="pw-btn danger"
                          disabled={
                            actionsDisabled
                            || !(revokeReasonByAuthId[auth.authorization_id] ?? '').trim()
                          }
                          onClick={() => void handleRevokeAuthorization(auth.authorization_id)}
                        >
                          撤销此授权
                        </button>
                      </div>
                    )}
                  </div>
                ))}

                {effectiveAuthAssessment.effectiveState === 'single_wait_in_flight' && (
                  <div className="pw-decision-callout warm">
                    当前授权的静态边界满足本批次，但因在途预留暂占并发或额度而无法立即准入。请等待在途预留结算后重检，<strong>切勿贸然撤销</strong>（撤销正承托未提交预留的授权会导致在途作业首次提交直接终态失败）。
                  </div>
                )}

                {effectiveAuthAssessment.effectiveState === 'single_usable_verified' && (
                  <div className="pw-decision-callout">
                    已有唯一有效授权覆盖当前批次与已核验账号，可直接复用，无需重复签发或撤销。
                  </div>
                )}

                {effectiveAuthAssessment.effectiveState === 'none' && (
                  <>
                    {!providerIdentity?.verified ? (
                      <div className="pw-decision-callout warm">
                        当前未通过桌面端实名 HF 账号核验，已禁用授权签发。请在桌面端配置有效 HF 凭证后点击“重新核验 HF 账号身份”。
                      </div>
                    ) : (
                      <>
                        <div className="pw-field-row">
                          <div className="pw-field pw-field-grow-1">
                            <label className="pw-field-label" htmlFor="ef-auth-ceiling">
                              预算上限（USD）
                            </label>
                            <input
                              id="ef-auth-ceiling"
                              className="pw-input"
                              disabled={actionsDisabled}
                              value={authCeilingUsd}
                              onChange={(e) => setAuthCeilingUsd(e.target.value)}
                            />
                          </div>
                          <div className="pw-field pw-field-grow-1">
                            <label className="pw-field-label" htmlFor="ef-auth-conc">
                              最大并发数
                            </label>
                            <input
                              id="ef-auth-conc"
                              className="pw-input"
                              disabled={actionsDisabled}
                              value={authMaxConcurrency}
                              onChange={(e) => setAuthMaxConcurrency(e.target.value)}
                            />
                          </div>
                          <div className="pw-field pw-field-grow-1">
                            <label className="pw-field-label" htmlFor="ef-auth-exp">
                              有效期（小时）
                            </label>
                            <input
                              id="ef-auth-exp"
                              className="pw-input"
                              disabled={actionsDisabled}
                              value={authExpiryHours}
                              onChange={(e) => setAuthExpiryHours(e.target.value)}
                            />
                          </div>
                        </div>

                        <label className="pw-check-row">
                          <input
                            type="checkbox"
                            disabled={actionsDisabled}
                            checked={authConfirmed}
                            onChange={(e) => setAuthConfirmed(e.target.checked)}
                          />
                          <span>
                            确认授权供应商 <strong>hf_jobs</strong> · 实名账号{' '}
                            <strong>{providerIdentity.provider_namespace}</strong> · 机型{' '}
                            <strong>{experiment.required_flavor ?? 'l4x1'}</strong> · 单次超时{' '}
                            <strong>{experiment.required_timeout_seconds ?? 3600}s</strong> · 最大并发{' '}
                            <strong>{authMaxConcurrency}</strong> · 预算上限{' '}
                            <strong>${authCeilingUsd}</strong>（有效 {authExpiryHours} 小时）
                          </span>
                        </label>

                        <div className="pw-action-row">
                          <button
                            type="button"
                            className="pw-btn primary"
                            disabled={actionsDisabled || !authConfirmed}
                            onClick={() => void handleIssueAuthorizationStep2()}
                          >
                            签发项目级执行与费用授权
                          </button>
                        </div>
                      </>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </section>
      )}

      {/* 4. Explicit Start & Pre-Start N7 Native Queue Review Preview */}
      {activeRun && !experiment?.has_non_real_provider_attempt && (
        <section className="pw-decision-surface" aria-label="实验受控运行与入队审阅">
          <div className="pw-decision-head">
            <div>
              <h4 className="pw-decision-title">
                {experiment?.has_ambiguous_ef_attempt
                  ? '远端实验批次存在未核验/歧义状态'
                  : needsQueueReview
                    ? '启动前需完成 N7 延后义务入队审阅'
                    : '实验批次运行状态与启动控制'}
              </h4>
              <p className="pw-decision-sub">
                {experiment?.has_ambiguous_ef_attempt
                  ? '本地工作台和解不会释放原生实验尝试次数；仅当原生尝试确证终态且未达重试上限时，系统才允许后继尝试。'
                  : needsQueueReview
                    ? '当前项目存在冻结延后义务，须先预览义务目录并核验受管回执摘要，再提交独立的人工确认记录后方可启动。'
                    : `当前批次包含 ${activeRun.cells.length} 个执行单元。`}
              </p>
            </div>
            <span
              className={`pw-status-chip ${
                experiment?.has_ambiguous_ef_attempt
                  ? 'rejected'
                  : needsQueueReview
                    ? 'warm'
                    : activeRun.start_readiness.available
                      || activeRun.start_readiness.reason_code === 'EXECUTION_FLAVOR_PRICE_RECHECK_REQUIRED'
                      ? 'green'
                      : 'warm'
              }`}
            >
              {experiment?.has_ambiguous_ef_attempt
                ? '需人工核查远端'
                : needsQueueReview
                  ? '待入队审阅'
                  : activeRun.start_readiness.available
                    ? '可启动'
                    : activeRun.start_readiness.reason_code === 'EXECUTION_FLAVOR_PRICE_RECHECK_REQUIRED'
                      ? '就绪（启动时核价）'
                      : '受控状态'}
            </span>
          </div>

          <div className="pw-decision-section">
            {activeRun.cells.map((cell) => {
              const att = cell.latest_attempt;
              return (
                <div
                  key={cell.run_cell_id}
                  className={`pw-decision-callout${att?.axis_a_is_ambiguous ? ' danger' : ''}`}
                >
                  <div>
                    <strong>{cell.cell_key}</strong> · 机型 {cell.execution_flavor ?? '未指定'} · 尝试上限{' '}
                    {att ? `${att.attempt_sequence}/${cell.retry_ceiling}` : `0/${cell.retry_ceiling}`}
                  </div>
                  <div className="pw-decision-sub">
                    {att
                      ? `${att.axis_a_label}${att.queued_cancel_pending ? '（已请求取消，待提交收敛）' : ''}${att.axis_b_label ? ` · ${att.axis_b_label}` : ''}`
                      : '尚未启动真实供应商尝试'}
                  </div>
                  {att && (att.lifecycle_state === 'submitted' || att.lifecycle_state === 'running') && (
                    <div className="pw-field-row">
                      <input
                        className="pw-input"
                        placeholder="取消原因（可选）"
                        disabled={actionsDisabled}
                        value={cancelReasonByAttemptId[att.attempt_id] ?? ''}
                        onChange={(e) =>
                          setCancelReasonByAttemptId((prev) => ({
                            ...prev,
                            [att.attempt_id]: e.target.value,
                          }))
                        }
                      />
                      <button
                        type="button"
                        className="pw-btn danger"
                        disabled={actionsDisabled}
                        onClick={() => void handleCancelRemoteAttempt(att.attempt_id)}
                      >
                        取消远端作业
                      </button>
                    </div>
                  )}
                </div>
              );
            })}

            {needsQueueReview ? (
              <>
                <div className="pw-action-row">
                  <button
                    type="button"
                    className="pw-btn"
                    disabled={actionsDisabled}
                    onClick={() => void handleLoadQueueReviewStage1(activeRun.run_id)}
                  >
                    1. 拉取冻结 N7 延后义务目录
                  </button>
                </div>

                {queuePreviewStage1 && (
                  <>
                    <details className="pw-hash-details" open>
                      <summary>展开目录与已知 D1/D3 证据引用（只读预览）</summary>
                      <pre className="pw-diff-pre">
                        {JSON.stringify(
                          {
                            catalogue_hash: queuePreviewStage1.catalogue_hash,
                            known_evidence_refs: queuePreviewStage1.known_evidence_refs,
                            catalogue: queuePreviewStage1.catalogue,
                          },
                          null,
                          2,
                        )}
                      </pre>
                    </details>

                    <div className="pw-field">
                      <label className="pw-field-label" htmlFor="ef-queue-mapping">
                        2. 填写延后义务映射与受管回执引用（JSON）
                      </label>
                      <textarea
                        id="ef-queue-mapping"
                        className="pw-textarea"
                        placeholder='{"catalogue_hash":"...","items":[...]}'
                        disabled={actionsDisabled}
                        value={queueMappingJson}
                        onChange={(e) => setQueueMappingJson(e.target.value)}
                      />
                    </div>

                    <div className="pw-action-row">
                      <button
                        type="button"
                        className="pw-btn"
                        disabled={actionsDisabled || !queueMappingJson.trim()}
                        onClick={() => void handleVerifyQueueReviewStage2(activeRun.run_id)}
                      >
                        校验映射并计算确认摘要
                      </button>
                    </div>
                  </>
                )}

                {queuePreviewStage2 && (
                  <>
                    <div className="pw-field">
                      <label className="pw-field-label" htmlFor="ef-queue-rationale">
                        3. 独立入队确认理由（将写入新的确认记录，必填）
                      </label>
                      <textarea
                        id="ef-queue-rationale"
                        className="pw-textarea"
                        placeholder="写下核验完延后义务与受管回执后的入队放行依据..."
                        disabled={actionsDisabled}
                        value={queueConfirmRationale}
                        onChange={(e) => setQueueConfirmRationale(e.target.value)}
                      />
                    </div>
                    <div className="pw-action-row">
                      <button
                        type="button"
                        className="pw-btn primary"
                        disabled={actionsDisabled || !queueConfirmRationale.trim()}
                        onClick={() => void handleExplicitStartRun(activeRun.run_id, true)}
                      >
                        提交独立确认并启动远端批次
                      </button>
                    </div>
                  </>
                )}
              </>
            ) : (
              experiment && experiment.runnable_cell_count > 0 && !experiment.has_ambiguous_ef_attempt && (
                <div className="pw-action-row">
                  <button
                    type="button"
                    className="pw-btn primary"
                    disabled={
                      actionsDisabled
                      || effectiveAuthAssessment?.effectiveState !== 'single_usable_verified'
                    }
                    onClick={() => void handleExplicitStartRun(activeRun.run_id, false)}
                  >
                    显式启动远端实验批次
                  </button>
                </div>
              )
            )}
          </div>
        </section>
      )}

      {/* 5. Fixed Scientific Writing Delivery Preview (`s-writing`) */}
      {writingDelivery && (
        <section className="pw-decision-surface" aria-label="固定写作交付包预览">
          <div className="pw-decision-head">
            <div>
              <h4 className="pw-decision-title">固定科学写作交付包</h4>
              <p className="pw-decision-sub">
                {writingDelivery.available
                  ? `不可变交付快照已锁定${writingDelivery.comparison_verdict ? ` · 阈值归类（±20,000 ppm）：${writingDelivery.comparison_verdict}` : ''} · 确证资格：${writingDelivery.n7_confirmation_qualification ?? '未确立'}`
                  : (writingDelivery.unavailable_reason ?? '当前实验设计暂不支持固定写作交付包。')}
              </p>
            </div>
            <span className={`pw-status-chip ${writingDelivery.available ? 'green' : 'warm'}`}>
              {writingDelivery.available ? '已锁定' : '不可用'}
            </span>
          </div>

          {writingDelivery.available && (
            <div className="pw-decision-section">
              <div className="pw-action-row">
                <button
                  type="button"
                  className="pw-btn"
                  onClick={() => setWritingPreviewExpanded((prev) => !prev)}
                >
                  {writingPreviewExpanded ? '收起交付表格与来源预览' : '展开交付表格与来源预览'}
                </button>
              </div>

              {writingPreviewExpanded && (
                <>
                  <div className="pw-table-wrap">
                    <table className="pw-table">
                      <thead>
                        <tr>
                          <th>对照项</th>
                          <th>展示值</th>
                          <th>原始值（ppm）</th>
                          <th>封存观测数</th>
                        </tr>
                      </thead>
                      <tbody>
                        {writingDelivery.rows.map((row) => (
                          <tr key={row.row_key}>
                            <td>{row.row_key}</td>
                            <td>
                              {row.display_value} {row.display_unit}
                            </td>
                            <td>{row.value}</td>
                            <td>{row.observation_count}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="pw-decision-sub">
                    注：以上为 JSON 交付视图（含封存观测引用与 ±20,000 ppm 差值阈值归类，非统计显著性检验）；原生 CSV 导出仅含 7 列定值摘要，不含观测引用与比较归类。
                  </div>
                  {writingDelivery.limitations.length > 0 && (
                    <div className="pw-decision-callout warm">
                      <strong>结论与数据集边界：</strong>
                      {writingDelivery.limitations.join('；')}
                    </div>
                  )}
                  {writingDelivery.delivery_hash && (
                    <details className="pw-hash-details">
                      <summary>展开 64 位交付包校验摘要</summary>
                      <code>{writingDelivery.delivery_hash}</code>
                    </details>
                  )}
                </>
              )}
            </div>
          )}
        </section>
      )}
    </>
  );
}
