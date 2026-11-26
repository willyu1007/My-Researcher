import { useEffect, useMemo, useRef, useState } from 'react';
import {
  N7_DEFERRED_ACTION_POLICIES,
  type N7DeferredAction,
  type N7DeferredCategory,
} from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';
import type {
  NativeCodexClaimDisposition,
  PaperWorkspaceActiveGateSummary,
  PaperWorkspaceCommandLedgerRecord,
  PaperWorkspacePendingProposalRecord,
  PaperWorkspaceRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type { TopicSelectionFunctionalRef } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import {
  TOPIC_SELECTION_GAP_DISTINCTNESS_AXES,
  TOPIC_SELECTION_HUMAN_CONFIRM_NEED_INTENT_SCHEMA_VERSION,
  TOPIC_SELECTION_HUMAN_CONFIRMATION_INPUT_SCHEMA_VERSION,
  type HumanConfirmationInput,
  type TopicSelectionGapCandidateDisposition,
  type TopicSelectionGapDistinctnessAxis,
  type TopicSelectionGapSelectionReview,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-need-validation-contracts';
import {
  TOPIC_SELECTION_QUESTION_DEFERRED_FIELDS,
  TOPIC_SELECTION_QUESTION_REVIEW_VERSION_V2,
  type TopicSelectionQuestionDeferredField,
  type TopicSelectionQuestionDeferredItemReview,
  type TopicSelectionResearchArenaAdvisoryReviewResponse,
  type TopicSelectionResearchCheckpointAction,
  type TopicSelectionResearchCheckpointPacket,
  type TopicSelectionTopicQuestionReviewPayloadV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-research-checkpoint-contracts';
import type {
  TopicSelectionSliceLoopbackTarget,
  TopicSelectionSliceSelectionDecision,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-research-slice-contracts';
import type {
  TopicSelectionHumanPromotionDecisionKind,
  TopicSelectionPromotionCondition,
  TopicSelectionPromotionLoopbackTarget,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-human-promotion-decision-contracts';
import type {
  TopicSelectionPromotionGateCheckRecord,
  TopicSelectionPromotionGateLoopbackTarget,
  TopicSelectionPromotionGateRequiredAction,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-promotion-gate-contracts';
import {
  GovernanceApiError,
  isDesktopClientAvailable,
  paperWorkspaceApi,
} from './paper-workspace-api';

const HUMAN_ACTOR = { actor_type: 'human' as const, actor_id: 'desktop_researcher' };

const N7_REVIEW_CHECK_ITEMS = [
  { key: 'relation_testability_reviewed', label: '核验主研究关系与直接对比可检验且条件陈述清晰' },
  { key: 'proxy_operationalized', label: '核验核心评测代理指标与可观测成功标准已操作化' },
  { key: 'confounds_reviewed', label: '核验关键混淆因素、替代解释与依赖风险已复核' },
  { key: 'falsification_reviewed', label: '核验反证条件明确且具备可证伪性' },
  { key: 'claim_ceiling_reviewed', label: '核验当前主张上限与外推边界无过度声明' },
  { key: 'objections_reviewed', label: '核验现有开放异议与挑战证据引用已审阅' },
  { key: 'deferred_obligations_reviewed', label: '核验全部开放依赖、已知缺口及延后核验义务绑定' },
] as const;

type N7CheckKey = (typeof N7_REVIEW_CHECK_ITEMS)[number]['key'];

const DISTINCTNESS_AXIS_LABELS: Record<TopicSelectionGapDistinctnessAxis, string> = {
  research_object: '研究对象',
  mechanism: '作用机制',
  intervention: '干预方式',
  comparison: '对比基线',
  outcome: '结果指标',
};

const PROMOTION_DECISION_OPTIONS: Array<{
  value: TopicSelectionHumanPromotionDecisionKind;
  label: string;
  requiresPromoteAllowed: boolean;
}> = [
  { value: 'promote_to_paper_project', label: '直接立项晋升（进入论文实施）', requiresPromoteAllowed: true },
  { value: 'promote_with_conditions', label: '附条件立项晋升（冻结前期核验义务）', requiresPromoteAllowed: true },
  { value: 'refine_package', label: '退回完善选题包', requiresPromoteAllowed: false },
  { value: 'reassess_value', label: '退回重评研究价值', requiresPromoteAllowed: false },
  { value: 'revise_question', label: '退回修订研究问题', requiresPromoteAllowed: false },
  { value: 'revise_slice', label: '退回调整研究切片', requiresPromoteAllowed: false },
  { value: 'recheck_evidence_or_search', label: '退回复核证据与检索计划', requiresPromoteAllowed: false },
  { value: 'park', label: '暂存搁置', requiresPromoteAllowed: false },
  { value: 'drop', label: '放弃立项', requiresPromoteAllowed: false },
];

const PROMOTION_REVISION_CONFIG: Partial<
  Record<
    TopicSelectionHumanPromotionDecisionKind,
    {
      loopback_target: TopicSelectionPromotionLoopbackTarget & TopicSelectionPromotionGateLoopbackTarget;
      default_action_code: string;
      placeholder_reason: string;
    }
  >
> = {
  refine_package: {
    loopback_target: 'package',
    default_action_code: 'HUMAN_REFINE_PACKAGE',
    placeholder_reason: '说明选题包需要补充或修订的定位、表述或组装内容...',
  },
  reassess_value: {
    loopback_target: 'value',
    default_action_code: 'HUMAN_REASSESS_VALUE',
    placeholder_reason: '说明需要重新评估的研究价值维度、对比基线或贡献边界...',
  },
  revise_question: {
    loopback_target: 'question',
    default_action_code: 'HUMAN_REVISE_QUESTION',
    placeholder_reason: '说明主问题、预期声明或评测设置需要修订的具体内容...',
  },
  revise_slice: {
    loopback_target: 'slice',
    default_action_code: 'HUMAN_REVISE_SLICE',
    placeholder_reason: '说明研究切片范围或约束画像需要调整的方向...',
  },
  recheck_evidence_or_search: {
    loopback_target: 'evidence_or_search',
    default_action_code: 'HUMAN_RECHECK_EVIDENCE_OR_SEARCH',
    placeholder_reason: '说明需要补充复核的文献证据或检索计划缺口...',
  },
};

type DeferredBindingDraft = {
  pairKey: string;
  completionEvidence: string;
};

type DependencyDraft = {
  disposition: '' | 'deferred_spec' | 'research_unknown' | 'unresolved';
  rationale: string;
  bindings: DeferredBindingDraft[];
};

type GapCandidateDraft = {
  disposition: '' | TopicSelectionGapCandidateDisposition;
  rationale: string;
  rejectionReason: string;
  distinctAxes: TopicSelectionGapDistinctnessAxis[];
};

type GapCandidatePacketEntry = {
  need_candidate_ref: TopicSelectionFunctionalRef;
  candidate_need: string;
  unmet_need_statement: string;
  machine_viable: boolean;
  machine_blocker_codes: string[];
};

const ALL_LEGAL_DEFERRED_PAIRS: Array<{
  key: string;
  category: N7DeferredCategory;
  action: N7DeferredAction;
  label: string;
}> = (Object.entries(N7_DEFERRED_ACTION_POLICIES) as Array<
  [N7DeferredAction, { categories: readonly N7DeferredCategory[] }]
>).flatMap(([action, policy]) =>
  policy.categories.map((category) => ({
    key: `${category}::${action}`,
    category,
    action,
    label: `${category} · ${action}`,
  })),
);

function generateUniqueKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now()}_${rand}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function toFunctionalRef(value: unknown): TopicSelectionFunctionalRef | null {
  const rec = asRecord(value);
  if (
    !rec
    || typeof rec.ref_type !== 'string'
    || rec.ref_type.length === 0
    || typeof rec.ref_id !== 'string'
    || rec.ref_id.length === 0
  ) {
    return null;
  }
  const ref: TopicSelectionFunctionalRef = {
    ref_type: rec.ref_type,
    ref_id: rec.ref_id,
  };
  if (typeof rec.version_id === 'string' && rec.version_id.length > 0) {
    ref.version_id = rec.version_id;
  } else if (rec.version_id === null) {
    ref.version_id = null;
  }
  if (typeof rec.title_card_id === 'string' && rec.title_card_id.length > 0) {
    ref.title_card_id = rec.title_card_id;
  } else if (rec.title_card_id === null) {
    ref.title_card_id = null;
  }
  const legacyRef = asRecord(rec.legacy_ref);
  if (legacyRef) {
    ref.legacy_ref = legacyRef;
  } else if (rec.legacy_ref === null) {
    ref.legacy_ref = null;
  }
  return ref;
}

export interface InlineDecisionCardsProps {
  workspace: PaperWorkspaceRecord;
  activeGate: PaperWorkspaceActiveGateSummary;
  pendingProposals: PaperWorkspacePendingProposalRecord[];
  ambiguousCommands: PaperWorkspaceCommandLedgerRecord[];
  onRefreshAll: () => Promise<void>;
  onTriggerLoopbackTurn?: (promptText: string) => Promise<void>;
}

function formatCommandHaltReason(command: PaperWorkspaceCommandLedgerRecord): string | null {
  if (command.claim_status === 'completed') {
    return null;
  }
  const receipt =
    command.receipt_ref && typeof command.receipt_ref === 'object'
      ? command.receipt_ref
      : null;
  const haltMessage =
    typeof receipt?.halt_message === 'string' && receipt.halt_message.trim()
      ? receipt.halt_message.trim()
      : null;
  const haltReason =
    typeof receipt?.halt_reason === 'string' && receipt.halt_reason.trim()
      ? receipt.halt_reason.trim()
      : null;
  const stepNode =
    typeof receipt?.step_node_id === 'string' && receipt.step_node_id.trim()
      ? receipt.step_node_id.trim()
      : typeof receipt?.halt_node_id === 'string' && receipt.halt_node_id.trim()
        ? receipt.halt_node_id.trim()
        : null;
  const gateStatus =
    typeof receipt?.gate_status === 'string' && receipt.gate_status.trim()
      ? receipt.gate_status.trim()
      : null;
  const routeDecision =
    typeof receipt?.route_decision === 'string' && receipt.route_decision.trim()
      ? receipt.route_decision.trim()
      : null;
  const rawBlockers = Array.isArray(receipt?.halt_blockers)
    ? receipt.halt_blockers
    : Array.isArray(receipt?.blockers)
      ? receipt.blockers
      : [];
  const blockerTexts = rawBlockers
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const msg = typeof rec.message === 'string' ? rec.message.trim() : '';
        const code = typeof rec.code === 'string' ? rec.code.trim() : '';
        if (msg && code) return `${code}: ${msg}`;
        return msg || code;
      }
      return '';
    })
    .filter(Boolean);

  const detailParts: string[] = [];
  if (haltMessage) detailParts.push(haltMessage);
  if (haltReason && (!haltMessage || !haltMessage.includes(haltReason))) {
    detailParts.push(`停滞原因：${haltReason}`);
  }
  if (gateStatus || routeDecision) {
    const statusSummary = [
      gateStatus ? `门控=${gateStatus}` : null,
      routeDecision ? `路由=${routeDecision}` : null,
    ]
      .filter(Boolean)
      .join('，');
    if (statusSummary) detailParts.push(statusSummary);
  }
  if (blockerTexts.length > 0) {
    detailParts.push(`阻断项：${blockerTexts.slice(0, 3).join(' / ')}`);
  }

  const nodeLabel = stepNode ? `（${stepNode}）` : '';
  const detailsSuffix = detailParts.length > 0 ? `：${detailParts.join('；')}` : '';

  if (command.claim_status === 'ambiguous') {
    return `已批准的操作${nodeLabel}执行结果未明${detailsSuffix}。请在下方人工核对并完成和解后再继续推进。`;
  }
  if (command.claim_status === 'failed_recoverable') {
    return `已批准的工作流步骤${nodeLabel}未能继续推进${detailsSuffix}。请根据上述原因调整或重新发起执行。`;
  }
  return `已批准的操作${nodeLabel}当前状态为 ${command.claim_status}${detailsSuffix}。`;
}

export function InlineDecisionCards({
  workspace,
  activeGate,
  pendingProposals,
  ambiguousCommands,
  onRefreshAll,
  onTriggerLoopbackTurn,
}: InlineDecisionCardsProps) {
  const desktopWriteReady = isDesktopClientAvailable();
  const [busy, setBusy] = useState(false);
  const actionsDisabled = busy || !desktopWriteReady;
  const [error, setError] = useState<string | null>(null);
  const [approvalOutcomeError, setApprovalOutcomeError] = useState<string | null>(null);
  const [approvalContinuationNotice, setApprovalContinuationNotice] = useState<string | null>(null);
  const [packetReloadNonce, setPacketReloadNonce] = useState(0);
  const [rejectRationaleByProposal, setRejectRationaleByProposal] = useState<Record<string, string>>({});
  const [reconcileRationale, setReconcileRationale] = useState('');
  const [reconcileDisposition, setReconcileDisposition] = useState<
    'mark_completed' | 'mark_failed_recoverable' | 'supersede'
  >('mark_failed_recoverable');
  // R46-P2-1: Surface unresolved native Codex attempt claims returned by the N2/N5 reconciliation
  // guard (`NATIVE_CODEX_RECONCILIATION_REQUIRED`) so the researcher can explicitly dispose them
  // via the privileged native-codex-claims reconciliation route without getting permanently stuck.
  const [unresolvedNativeCodexClaims, setUnresolvedNativeCodexClaims] = useState<{
    workflowRunId: string | null;
    claimArtifactIds: string[];
  } | null>(null);
  const [nativeClaimDispositionById, setNativeClaimDispositionById] = useState<
    Record<string, NativeCodexClaimDisposition>
  >({});
  const [nativeClaimRationaleById, setNativeClaimRationaleById] = useState<Record<string, string>>(
    {},
  );
  // R49-P2-1: Surface exhausted v1b loopback budgets (e.g. N5 request_more_options 2/2 -> N4) so
  // the researcher can record an audited raise (up to 5) and resume the server-resolved retry target.
  const [exhaustedLoopbackBudget, setExhaustedLoopbackBudget] = useState<{
    workflowRunId: string;
    haltNodeId: string;
    pendingRetryNodeId: string | null;
    loopbackCount: number;
  } | null>(null);
  const [loopbackRaiseTarget, setLoopbackRaiseTarget] = useState<number>(3);
  const [loopbackRaiseRationale, setLoopbackRaiseRationale] = useState('');

  const captureLoopbackBudgetExhausted = (err: unknown): boolean => {
    const details =
      err instanceof GovernanceApiError
        ? err.details
        : (err && typeof err === 'object' && 'details' in err
          ? (err as { details?: Record<string, unknown> }).details
          : undefined);
    if (!details || details.halt_reason !== 'loopback_budget_exhausted') {
      return false;
    }
    const wfId =
      typeof details.workflow_run_id === 'string' && details.workflow_run_id.trim().length > 0
        ? details.workflow_run_id.trim()
        : null;
    const nodeId =
      typeof details.halt_node_id === 'string' && details.halt_node_id.trim().length > 0
        ? details.halt_node_id.trim()
        : null;
    if (!wfId || !nodeId) {
      return false;
    }
    const pendingRetry =
      typeof details.pending_retry_node_id === 'string' && details.pending_retry_node_id.trim().length > 0
        ? details.pending_retry_node_id.trim()
        : null;
    const count =
      typeof details.loopback_count === 'number' && Number.isFinite(details.loopback_count)
        ? details.loopback_count
        : 2;
    setExhaustedLoopbackBudget({
      workflowRunId: wfId,
      haltNodeId: nodeId,
      pendingRetryNodeId: pendingRetry,
      loopbackCount: count,
    });
    setLoopbackRaiseTarget(Math.min(5, Math.max(count + 1, 3)));
    setLoopbackRaiseRationale('');
    return true;
  };

  const captureNativeCodexReconciliation = (err: unknown): boolean => {
    const details =
      err instanceof GovernanceApiError
        ? err.details
        : (err && typeof err === 'object' && 'details' in err
          ? (err as { details?: Record<string, unknown> }).details
          : undefined);
    if (!details || details.reason_code !== 'NATIVE_CODEX_RECONCILIATION_REQUIRED') {
      return false;
    }
    const rawIds = Array.isArray(details.unresolved_claim_artifact_ids)
      ? details.unresolved_claim_artifact_ids.filter(
          (item): item is string => typeof item === 'string' && item.trim().length > 0,
        )
      : [];
    if (rawIds.length === 0) {
      return false;
    }
    setUnresolvedNativeCodexClaims({
      workflowRunId:
        typeof details.workflow_run_id === 'string' && details.workflow_run_id.trim().length > 0
          ? details.workflow_run_id.trim()
          : null,
      claimArtifactIds: [...new Set(rawIds)],
    });
    return true;
  };

  useEffect(() => {
    setUnresolvedNativeCodexClaims(null);
    setNativeClaimDispositionById({});
    setNativeClaimRationaleById({});
    setExhaustedLoopbackBudget(null);
    setLoopbackRaiseRationale('');
  }, [workspace.id]);

  // Checkpoint packet & native gate state (STRICTLY unprefilled defaults per D10)
  const [packetData, setPacketData] = useState<TopicSelectionResearchCheckpointPacket | null>(null);
  const [loadingPacket, setLoadingPacket] = useState(false);
  const [promotionGateCheck, setPromotionGateCheck] =
    useState<TopicSelectionPromotionGateCheckRecord | null>(null);
  const [sliceOptions, setSliceOptions] = useState<
    Array<{ option_id: string; label: string; summary: string; status: string }>
  >([]);

  // Shared unprefilled decision drafts
  const [decisionRationale, setDecisionRationale] = useState('');
  const [reviewNotesText, setReviewNotesText] = useState('');

  // Evidence landscape drafts
  const [evChecks, setEvChecks] = useState<[boolean, boolean, boolean]>([false, false, false]);
  const [evLimitationsText, setEvLimitationsText] = useState('');
  const [evLoopbackTarget, setEvLoopbackTarget] = useState<'search_plan' | 'evidence_map'>('search_plan');
  const [evAcceptMissingCoverage, setEvAcceptMissingCoverage] = useState(false);
  const [evAcceptCoverageRationale, setEvAcceptCoverageRationale] = useState('');

  // Gap selection drafts
  const [gapDrafts, setGapDrafts] = useState<Record<string, GapCandidateDraft>>({});
  const [gapPriorArtReviewed, setGapPriorArtReviewed] = useState(false);
  const [gapDisconfirmingReviewed, setGapDisconfirmingReviewed] = useState(false);
  const [gapRequiredChecks, setGapRequiredChecks] = useState<Record<string, boolean>>({});
  const [gapArenaResponse, setGapArenaResponse] = useState<'' | 'follow' | 'override'>('');
  const [gapArenaRationale, setGapArenaRationale] = useState('');
  const [gapObjectionLoopback, setGapObjectionLoopback] = useState<'evidence_landscape' | 'gap_selection'>('evidence_landscape');
  const [gapObjectionSummary, setGapObjectionSummary] = useState('');

  // N2 constraints drafts (unprefilled)
  const [n2TargetCommunity, setN2TargetCommunity] = useState('');
  const [n2ClaimCeiling, setN2ClaimCeiling] = useState('');
  const [n2VenueClass, setN2VenueClass] = useState('');
  const [n2ResourceConstraintsText, setN2ResourceConstraintsText] = useState('');
  const [n2MethodConstraintsText, setN2MethodConstraintsText] = useState('');
  const [n2HumanNotes, setN2HumanNotes] = useState('');

  // N5 slice selection drafts (unprefilled)
  const [selectedSliceId, setSelectedSliceId] = useState('');
  const [n5LoopbackTarget, setN5LoopbackTarget] =
    useState<TopicSelectionSliceLoopbackTarget>('plan_research_slice_run');
  // R34-P2-6: Retain a stable X-Coordinator-Attempt-Nonce per unchanged N2/N5 submission payload
  // so retrying after a lost response deduplicates cleanly at the coordinator instead of recording
  // a second human attempt.
  const n2SubmitNonceRef = useRef<{ fingerprint: string; nonce: string } | null>(null);
  const n5SubmitNonceRef = useRef<{ fingerprint: string; nonce: string } | null>(null);

  const resolveStableAttemptNonce = (
    ref: { current: { fingerprint: string; nonce: string } | null },
    fingerprint: string,
  ): string => {
    if (ref.current && ref.current.fingerprint === fingerprint) {
      return ref.current.nonce;
    }
    const nonce =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `pw_n_${crypto.randomUUID()}`
        : `pw_n_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    ref.current = { fingerprint, nonce };
    return nonce;
  };

  // N7 question contract v2 drafts (unprefilled)
  const [n7Checks, setN7Checks] = useState<Partial<Record<N7CheckKey, boolean>>>({});
  const [depDrafts, setDepDrafts] = useState<Record<string, DependencyDraft>>({});
  const [n7LoopbackTarget, setN7LoopbackTarget] = useState<
    'question_contract' | 'research_slice' | 'validated_need' | 'evidence_map' | 'search_plan'
  >('question_contract');

  // N9 -> N7 question refinement drafts (unprefilled, R8-P1-3)
  const [n9RefineMainQuestion, setN9RefineMainQuestion] = useState('');
  const [n9RefineExpectedClaim, setN9RefineExpectedClaim] = useState('');
  const [n9RefineEvalSetting, setN9RefineEvalSetting] = useState('');
  const [n9RefineMetricsText, setN9RefineMetricsText] = useState('');
  const [n9RefineBaselinesText, setN9RefineBaselinesText] = useState('');
  const [n9RefineRiskNotesText, setN9RefineRiskNotesText] = useState('');

  // Promotion decision drafts (unprefilled)
  const [promoDecision, setPromoDecision] = useState<'' | TopicSelectionHumanPromotionDecisionKind>('');
  const [promoConditionCode, setPromoConditionCode] = useState('');
  const [promoConditionObligationsText, setPromoConditionObligationsText] = useState('');
  const [promoConditionActionCode, setPromoConditionActionCode] = useState('');
  const [promoConditionActionReason, setPromoConditionActionReason] = useState('');
  const [promoConditionVerificationNote, setPromoConditionVerificationNote] = useState('');
  const [promoRevisionActionCode, setPromoRevisionActionCode] = useState('');
  const [promoRevisionActionReason, setPromoRevisionActionReason] = useState('');

  useEffect(() => {
    let active = true;
    setError(null);
    setPacketData(null);
    setLoadingPacket(false);
    setPromotionGateCheck(null);
    setSelectedSliceId('');
    setDecisionRationale('');
    setReviewNotesText('');
    setEvChecks([false, false, false]);
    setEvLimitationsText('');
    setEvAcceptMissingCoverage(false);
    setEvAcceptCoverageRationale('');
    setGapDrafts({});
    setGapPriorArtReviewed(false);
    setGapDisconfirmingReviewed(false);
    setGapRequiredChecks({});
    setGapArenaResponse('');
    setGapArenaRationale('');
    setGapObjectionSummary('');
    setN2TargetCommunity('');
    setN2ClaimCeiling('');
    setN2VenueClass('');
    setN2ResourceConstraintsText('');
    setN2MethodConstraintsText('');
    setN2HumanNotes('');
    n2SubmitNonceRef.current = null;
    n5SubmitNonceRef.current = null;
    setN7Checks({});
    setDepDrafts({});
    setN9RefineMainQuestion('');
    setN9RefineExpectedClaim('');
    setN9RefineEvalSetting('');
    setN9RefineMetricsText('');
    setN9RefineBaselinesText('');
    setN9RefineRiskNotesText('');
    setPromoDecision('');
    setPromoConditionCode('');
    setPromoConditionObligationsText('');
    setPromoConditionActionCode('');
    setPromoConditionActionReason('');
    setPromoConditionVerificationNote('');
    setPromoRevisionActionCode('');
    setPromoRevisionActionReason('');

    if (
      activeGate.checkpoint_id
      && (activeGate.gate_kind === 'evidence_landscape'
        || activeGate.gate_kind === 'gap_selection'
        || activeGate.gate_kind === 'n7_question_contract')
    ) {
      setLoadingPacket(true);
      void paperWorkspaceApi
        .getCheckpointPacket(activeGate.checkpoint_id)
        .then((res) => {
          if (active) setPacketData(res);
        })
        .catch((err) => {
          if (active) {
            setPacketData(null);
            setError(err instanceof Error ? err.message : String(err));
          }
        })
        .finally(() => {
          if (active) setLoadingPacket(false);
        });
    }

    if (activeGate.gate_kind === 'promotion') {
      const gateCheckId = activeGate.promotion_gate_check_id ?? activeGate.checkpoint_id;
      if (gateCheckId) {
        setLoadingPacket(true);
        void paperWorkspaceApi
          .getPromotionGateCheck(gateCheckId)
          .then((res) => {
            if (active) setPromotionGateCheck(res);
          })
          .catch((err) => {
            if (active) {
              setPromotionGateCheck(null);
              setError(err instanceof Error ? err.message : String(err));
            }
          })
          .finally(() => {
            if (active) setLoadingPacket(false);
          });
      }
    }

    return () => {
      active = false;
    };
  }, [
    activeGate.gate_kind,
    activeGate.checkpoint_id,
    activeGate.intake_snapshot_id,
    activeGate.option_set_id,
    activeGate.promotion_gate_check_id,
    packetReloadNonce,
  ]);

  // R35-P2-4: Synchronize N5 slice option display separately from the draft-reset effect so
  // projection refreshes with a new option_set_options array reference never wipe the researcher's
  // selected option, rationale, or stable retry nonce while the N5 gate identity is unchanged.
  useEffect(() => {
    let active = true;
    if (activeGate.gate_kind !== 'n5_slice_selection') {
      setSliceOptions([]);
      return () => {
        active = false;
      };
    }
    if (activeGate.option_set_options && activeGate.option_set_options.length > 0) {
      setSliceOptions(
        activeGate.option_set_options.map((opt) => ({
          option_id: opt.option_id,
          label: opt.label,
          summary: opt.summary,
          status: typeof opt.status === 'string' && opt.status.trim() ? opt.status.trim() : 'candidate',
        })),
      );
      return () => {
        active = false;
      };
    }
    if (activeGate.option_set_id) {
      setSliceOptions([]);
      void paperWorkspaceApi
        .listResearchSliceOptions(activeGate.option_set_id)
        .then((res) => {
          if (!active) return;
          setSliceOptions(
            (res.items ?? []).map((opt) => ({
              option_id: String(opt.research_slice_option_id ?? ''),
              label: String(opt.option_key ?? opt.title ?? opt.research_slice_option_id ?? ''),
              summary: String(opt.slice_statement ?? ''),
              status: typeof opt.status === 'string' && opt.status.trim() ? opt.status.trim() : 'candidate',
            })),
          );
        })
        .catch(() => {
          if (active) setSliceOptions([]);
        });
    } else {
      setSliceOptions([]);
    }
    return () => {
      active = false;
    };
  }, [activeGate.gate_kind, activeGate.option_set_id, activeGate.option_set_options]);

  // Evidence landscape missing coverage rows extracted from native packet_payload.policy_issues
  const missingCoverageRefs = useMemo(() => {
    if (!packetData || packetData.checkpoint_kind !== 'evidence_landscape') return [];
    const rawIssues = packetData.packet_payload.policy_issues;
    if (!Array.isArray(rawIssues)) return [];
    const out: TopicSelectionFunctionalRef[] = [];
    const seen = new Set<string>();
    for (const rawIssue of rawIssues) {
      const issue = asRecord(rawIssue);
      if (issue?.code !== 'REQUIRED_COVERAGE_MISSING' || !Array.isArray(issue.refs)) continue;
      for (const rawRef of issue.refs) {
        const ref = toFunctionalRef(rawRef);
        if (!ref) continue;
        const key = `${ref.ref_type}:${ref.ref_id}:${ref.version_id ?? ''}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push(ref);
        }
      }
    }
    return out;
  }, [packetData]);

  // Gap selection candidate entries from native packet_payload.candidate_entries
  const gapCandidateEntries = useMemo<GapCandidatePacketEntry[]>(() => {
    if (!packetData || packetData.checkpoint_kind !== 'gap_selection') return [];
    const rawEntries = packetData.packet_payload.candidate_entries;
    if (!Array.isArray(rawEntries)) return [];
    const out: GapCandidatePacketEntry[] = [];
    for (const raw of rawEntries) {
      const rec = asRecord(raw);
      const ref = rec ? toFunctionalRef(rec.need_candidate_ref) : null;
      if (!rec || !ref) continue;
      out.push({
        need_candidate_ref: ref,
        candidate_need: typeof rec.candidate_need === 'string' ? rec.candidate_need : ref.ref_id,
        unmet_need_statement: typeof rec.unmet_need_statement === 'string' ? rec.unmet_need_statement : '',
        machine_viable: Boolean(rec.machine_viable),
        machine_blocker_codes: Array.isArray(rec.machine_blocker_codes)
          ? rec.machine_blocker_codes.filter((c): c is string => typeof c === 'string')
          : [],
      });
    }
    return out;
  }, [packetData]);

  const gapCandidateMetaById = useMemo(() => {
    const map = new Map(
      (activeGate.gap_selection_candidates ?? []).map((item) => [item.need_candidate_id, item]),
    );
    return map;
  }, [activeGate.gap_selection_candidates]);

  const selectedGapCandidateId = useMemo(() => {
    for (const [id, draft] of Object.entries(gapDrafts)) {
      if (draft.disposition === 'selected') return id;
    }
    return '';
  }, [gapDrafts]);

  const selectedGapCandidateMeta = selectedGapCandidateId
    ? gapCandidateMetaById.get(selectedGapCandidateId) ?? null
    : null;

  const gapHasArenaAdvisory = Boolean(
    packetData
    && packetData.checkpoint_kind === 'gap_selection'
    && packetData.packet_payload.arena_advisory
    && typeof packetData.packet_payload.arena_advisory === 'object',
  );

  // N7 v2 deferred items from native packet_payload.deferred_source
  const n7Dependencies = useMemo(() => {
    if (!packetData || packetData.checkpoint_kind !== 'question_contract') return [];
    const deferredSource = asRecord(packetData.packet_payload.deferred_source);
    const out: Array<{
      id: string;
      source_field: TopicSelectionQuestionDeferredField;
      source_index: number;
      exact_text: string;
    }> = [];
    for (const field of TOPIC_SELECTION_QUESTION_DEFERRED_FIELDS) {
      const list = deferredSource?.[field] ?? packetData.packet_payload[field];
      if (Array.isArray(list)) {
        list.forEach((item, index) => {
          const text = typeof item === 'string' ? item : JSON.stringify(item);
          out.push({
            id: `${field}:${index}`,
            source_field: field,
            source_index: index,
            exact_text: text,
          });
        });
      }
    }
    return out;
  }, [packetData]);

  const n7SemanticBasis = useMemo(() => {
    if (!packetData || packetData.checkpoint_kind !== 'question_contract') return null;
    return asRecord(packetData.packet_payload.semantic_basis);
  }, [packetData]);

  const n7AnswerabilityPlan = useMemo(() => {
    if (!packetData || packetData.checkpoint_kind !== 'question_contract') return null;
    return asRecord(packetData.packet_payload.answerability_plan);
  }, [packetData]);

  const n7QuestionFrame = useMemo(
    () => asRecord(n7SemanticBasis?.question_frame),
    [n7SemanticBasis],
  );

  // R14-P2-2: Gate all checkpoint buttons and submit guards on the freshly fetched packet's
  // effective allowed_actions (which reflects live open blocking objections) rather than the
  // coarser projection summary.
  const packetAllowedActions = packetData?.allowed_actions ?? [];
  const packetBlockingObjections = useMemo(
    () => (packetData?.open_objections ?? []).filter((obj) => obj.severity === 'blocking'),
    [packetData],
  );

  const asStringList = (value: unknown): string[] =>
    Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : [];

  const n7Assumptions = useMemo(() => {
    const raw = n7SemanticBasis?.assumptions;
    if (!Array.isArray(raw)) return [];
    return raw
      .map((item) => asRecord(item))
      .filter((rec): rec is Record<string, unknown> => rec !== null && typeof rec.statement === 'string');
  }, [n7SemanticBasis]);

  const n7Boundaries = useMemo(() => {
    const raw = n7SemanticBasis?.boundaries;
    if (!Array.isArray(raw)) return [];
    return raw
      .map((item) => asRecord(item))
      .filter((rec): rec is Record<string, unknown> => rec !== null);
  }, [n7SemanticBasis]);

  const n7Falsifications = useMemo(() => {
    const raw = n7SemanticBasis?.falsification_conditions;
    if (!Array.isArray(raw)) return [];
    return raw
      .map((item) => asRecord(item))
      .filter((rec): rec is Record<string, unknown> => rec !== null && typeof rec.statement === 'string');
  }, [n7SemanticBasis]);

  const n7NeedsRematerialize =
    activeGate.requires_rematerialize
    || (packetData?.checkpoint_kind === 'question_contract'
      && packetData.packet_payload.review_release_status === 'pairing_pending');

  const updateDepDraft = (depId: string, updater: (prev: DependencyDraft) => DependencyDraft) => {
    setDepDrafts((prev) => {
      const current: DependencyDraft = prev[depId] ?? {
        disposition: '',
        rationale: '',
        bindings: [{ pairKey: '', completionEvidence: '' }],
      };
      return { ...prev, [depId]: updater(current) };
    });
  };

  const updateGapDraft = (
    candidateId: string,
    updater: (prev: GapCandidateDraft) => GapCandidateDraft,
  ) => {
    setGapDrafts((prev) => {
      const current: GapCandidateDraft = prev[candidateId] ?? {
        disposition: '',
        rationale: '',
        rejectionReason: '',
        distinctAxes: [],
      };
      const nextDraft = updater(current);
      const next: Record<string, GapCandidateDraft> = { ...prev, [candidateId]: nextDraft };
      // Ensure at most one candidate is marked 'selected'
      if (nextDraft.disposition === 'selected') {
        for (const [otherId, otherDraft] of Object.entries(next)) {
          if (otherId !== candidateId && otherDraft.disposition === 'selected') {
            next[otherId] = { ...otherDraft, disposition: '' };
          }
        }
      }
      return next;
    });
  };

  const handleApproveProposal = async (proposal: PaperWorkspacePendingProposalRecord) => {
    setBusy(true);
    setError(null);
    setApprovalOutcomeError(null);
    setApprovalContinuationNotice(null);
    try {
      const result = await paperWorkspaceApi.approveProposal(workspace.id, proposal.id, {});
      await onRefreshAll();
      // R25-P2-1: Surface native halt/failure reasons returned inside HTTP 200 command receipts
      // (e.g. failed_recoverable or ambiguous) so the approval card never vanishes silently.
      const haltNotice = formatCommandHaltReason(result.command);
      if (haltNotice) {
        setApprovalOutcomeError(haltNotice);
      } else if (result.continuation_error) {
        // R26-P2-3: When the approved command succeeded but its automatic follow-up stopped,
        // surface continuation_error separately without implying the completed step failed.
        const errCode = result.continuation_error.code?.trim();
        const errMsg = result.continuation_error.message?.trim() || '后续自动推进已中止';
        setApprovalContinuationNotice(
          `已批准的操作已成功完成，但后续自动续跑已中止（${errCode ? `${errCode}：` : ''}${errMsg}）。请确认当前工作区状态后再按需继续。`,
        );
      }
    } catch (err) {
      captureNativeCodexReconciliation(err);
      captureLoopbackBudgetExhausted(err);
      setError(err instanceof Error ? err.message : String(err));
      // R8-P2-6: Refresh after approval error (e.g. 504 timeout -> ambiguous command) so the
      // researcher immediately sees the reconciliation card instead of the stale consumed proposal.
      await onRefreshAll().catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  const handleRaiseLoopbackBudgetAndResume = async () => {
    if (!exhaustedLoopbackBudget) return;
    if (exhaustedLoopbackBudget.loopbackCount >= 5) {
      setError('当前节点回退次数已达 5/5 审计上限，无法继续提额。请回退上游阶段或发起新运行。');
      return;
    }
    const rationale = loopbackRaiseRationale.trim();
    if (!rationale) {
      setError('请填写回退预算提额的研究依据（不可留空）。');
      return;
    }
    const targetBudget = Math.min(5, Math.max(exhaustedLoopbackBudget.loopbackCount + 1, loopbackRaiseTarget));
    setBusy(true);
    setError(null);
    try {
      await paperWorkspaceApi.recordLoopbackBudgetRaise(exhaustedLoopbackBudget.workflowRunId, {
        schema_version: 'TopicSelectionLoopbackBudgetRaise@v1',
        raise_id: generateUniqueKey('loopback_raise'),
        workflow_run_id: exhaustedLoopbackBudget.workflowRunId,
        node_id: exhaustedLoopbackBudget.haltNodeId,
        raised_to: targetBudget,
        rationale,
        raised_by: HUMAN_ACTOR,
        raised_at: new Date().toISOString(),
      });
      if (exhaustedLoopbackBudget.pendingRetryNodeId) {
        const retryNodeId = exhaustedLoopbackBudget.pendingRetryNodeId;
        const needsCodex =
          retryNodeId === 'topic-selection.v1b.generate-research-slice-options.v1'
          || retryNodeId === 'topic-selection.v1b.assess-topic-value.v1';
        await paperWorkspaceApi.advanceV1bRunRetry(
          exhaustedLoopbackBudget.workflowRunId,
          retryNodeId,
          needsCodex
            ? { [retryNodeId]: { execution_spec: { execution_mode: 'codex_cli', model_option_id: null } } }
            : undefined,
        );
      }
      setExhaustedLoopbackBudget(null);
      setLoopbackRaiseRationale('');
      await onRefreshAll();
    } catch (err) {
      captureNativeCodexReconciliation(err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRejectProposal = async (proposal: PaperWorkspacePendingProposalRecord) => {
    const rationale = (rejectRationaleByProposal[proposal.id] ?? '').trim();
    if (!rationale) {
      setError('拒绝提案需要填写简短理由。');
      return;
    }
    setBusy(true);
    setError(null);
    setApprovalOutcomeError(null);
    setApprovalContinuationNotice(null);
    try {
      await paperWorkspaceApi.rejectProposal(workspace.id, proposal.id, { rationale });
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReconcileAmbiguous = async (cmd: PaperWorkspaceCommandLedgerRecord) => {
    if (!reconcileRationale.trim()) {
      setError('人工和解必须填写核对说明。');
      return;
    }
    setBusy(true);
    setError(null);
    setApprovalOutcomeError(null);
    setApprovalContinuationNotice(null);
    try {
      await paperWorkspaceApi.reconcileCommand(workspace.id, cmd.id, {
        disposition: reconcileDisposition,
        rationale: reconcileRationale.trim(),
      });
      setReconcileRationale('');
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReconcileNativeCodexClaim = async (claimArtifactId: string) => {
    const rationale = (nativeClaimRationaleById[claimArtifactId] ?? '').trim();
    if (!rationale) {
      setError(`和解原生 Codex 尝试声明 ${claimArtifactId} 必须填写核对说明。`);
      return;
    }
    const disposition: NativeCodexClaimDisposition =
      nativeClaimDispositionById[claimArtifactId] ?? 'allow_retry';
    setBusy(true);
    setError(null);
    try {
      await paperWorkspaceApi.reconcileNativeCodexClaim(claimArtifactId, {
        disposition,
        rationale,
      });
      setNativeClaimRationaleById((prev) => {
        const next = { ...prev };
        delete next[claimArtifactId];
        return next;
      });
      setUnresolvedNativeCodexClaims((prev) => {
        if (!prev) return null;
        const remaining = prev.claimArtifactIds.filter((id) => id !== claimArtifactId);
        return remaining.length > 0 ? { ...prev, claimArtifactIds: remaining } : null;
      });
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleEvidenceLandscapeDecision = async (action: TopicSelectionResearchCheckpointAction) => {
    if (!activeGate.checkpoint_id) return;
    if (!packetData || packetData.checkpoint_kind !== 'evidence_landscape') {
      setError('审阅包尚未加载完成，请稍候重试。');
      return;
    }
    if (!packetData.allowed_actions.includes(action)) {
      setError('当前冻结审阅包不允许执行该操作（可能存在未关闭的阻断异议或前置条件未满足）。');
      return;
    }
    if (!decisionRationale.trim()) {
      setError('请填写决定理由（不可留空）。');
      return;
    }
    if (action === 'advance' && !evChecks.every(Boolean)) {
      setError('推进前请完成全部 3 项证据版图审阅核验。');
      return;
    }
    if (action === 'advance' && missingCoverageRefs.length > 0) {
      if (!evAcceptMissingCoverage || !evAcceptCoverageRationale.trim()) {
        setError('当前证据版图存在缺失覆盖行，推进前须显式勾选接受并填写说明。');
        return;
      }
    }

    const limitations = evLimitationsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    setBusy(true);
    setError(null);
    try {
      await paperWorkspaceApi.submitCheckpointDecision(activeGate.checkpoint_id, {
        decision_key: generateUniqueKey('pw_ev'),
        decision: action,
        actor: HUMAN_ACTOR,
        confirmed_snapshot_hash: packetData.target_snapshot_hash,
        rationale: decisionRationale.trim(),
        review_payload: {
          review_kind: 'evidence_landscape',
          nearest_work_reviewed: evChecks[0],
          disconfirming_evidence_reviewed: evChecks[1],
          source_quality_reviewed: evChecks[2],
          limitations,
          accepted_coverage:
            action === 'advance' && missingCoverageRefs.length > 0
              ? {
                  coverage_row_refs: missingCoverageRefs,
                  rationale: evAcceptCoverageRationale.trim(),
                }
              : null,
        },
        ...(action === 'loopback' ? { loopback_target: evLoopbackTarget } : {}),
      });
      await onRefreshAll();
    } catch (err) {
      captureNativeCodexReconciliation(err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGapConfirm = async () => {
    if (!activeGate.checkpoint_id || !packetData || packetData.checkpoint_kind !== 'gap_selection') {
      setError('需求确认审阅包尚未加载完成，请稍候重试。');
      return;
    }
    if (!packetData.allowed_actions.includes('advance')) {
      setError('当前候选池审阅包禁止直接推进（存在未关闭的阻断异议或策略阻断），请先处置阻断项或退回上游。');
      return;
    }
    if (!decisionRationale.trim()) {
      setError('请填写研究需求确认理由（不可留空）。');
      return;
    }
    if (!gapPriorArtReviewed || !gapDisconfirmingReviewed) {
      setError('确认研究需求前须勾选直接先例压力与反证核验。');
      return;
    }
    if (gapCandidateEntries.length === 0) {
      setError('当前冻结候选池为空，无法执行确认；可记录阻断异议退回上游。');
      return;
    }
    if (!selectedGapCandidateId) {
      setError('请在冻结候选池中选定一条候选研究需求。');
      return;
    }
    const selectedEntry = gapCandidateEntries.find(
      (entry) => entry.need_candidate_ref.ref_id === selectedGapCandidateId,
    );
    if (!selectedEntry) {
      setError('选定候选不在当前冻结池中。');
      return;
    }
    if (!selectedGapCandidateMeta?.adjudication_result_id || selectedGapCandidateMeta.final_decision !== 'validate') {
      setError('所选候选尚未生成待确认的 validate 裁定结果，无法直接确认需求；可先推进裁定或记录退回异议。');
      return;
    }
    for (const checkId of selectedGapCandidateMeta.required_human_checks) {
      if (!gapRequiredChecks[checkId]) {
        setError(`确认前必须完成必需核验项：${checkId}`);
        return;
      }
    }

    const candidateReviews: TopicSelectionGapSelectionReview['candidate_reviews'] = [];
    for (const entry of gapCandidateEntries) {
      const id = entry.need_candidate_ref.ref_id;
      const draft = gapDrafts[id];
      if (!draft || !draft.disposition || !draft.rationale.trim()) {
        setError(`请为候选「${entry.candidate_need.slice(0, 32)}」选择处置并填写审阅理由。`);
        return;
      }
      if (draft.disposition === 'rejected' && !draft.rejectionReason.trim()) {
        setError(`被拒绝的候选「${entry.candidate_need.slice(0, 32)}」必须填写明确拒绝原因。`);
        return;
      }
      candidateReviews.push({
        need_candidate_ref: entry.need_candidate_ref,
        disposition: draft.disposition,
        distinct_from_selected_axes:
          draft.disposition === 'viable_alternative' ? draft.distinctAxes : [],
        rationale: draft.rationale.trim(),
        ...(draft.disposition === 'rejected'
          ? { rejection_reason: draft.rejectionReason.trim() }
          : {}),
      });
    }

    const gapSelectionReview: TopicSelectionGapSelectionReview = {
      research_checkpoint_id: packetData.research_checkpoint_id,
      confirmed_candidate_pool_hash: packetData.target_snapshot_hash,
      selected_candidate_ref: selectedEntry.need_candidate_ref,
      direct_prior_art_pressure_reviewed: gapPriorArtReviewed,
      disconfirming_evidence_reviewed: gapDisconfirmingReviewed,
      candidate_reviews: candidateReviews,
    };

    const acceptedRiskRefs: TopicSelectionFunctionalRef[] = selectedGapCandidateMeta.required_risk_refs
      .map((ref) => toFunctionalRef(ref))
      .filter((ref): ref is TopicSelectionFunctionalRef => ref !== null);
    const requiredCheckResults = selectedGapCandidateMeta.required_human_checks.map((checkId) => ({
      check_id: checkId,
      result: 'accepted' as const,
    }));

    const baseConfirmationInput: HumanConfirmationInput = {
      schema_version: TOPIC_SELECTION_HUMAN_CONFIRMATION_INPUT_SCHEMA_VERSION,
      actor_mode: 'human',
      accountable_human_ref: HUMAN_ACTOR,
      rationale: decisionRationale.trim(),
      accepted_risk_refs: acceptedRiskRefs,
      required_check_results: requiredCheckResults,
      delegated_executor: null,
      gap_selection_review: gapSelectionReview,
      arena_advisory_review_ref: null,
    };

    setBusy(true);
    setError(null);
    try {
      let arenaReviewRef: TopicSelectionFunctionalRef | null = null;
      if (gapHasArenaAdvisory) {
        if (!gapArenaResponse) {
          throw new Error('当前候选池附带 Arena 参考建议，请先明确选择采纳（follow）或覆写（override）。');
        }
        if (
          !activeGate.gap_input_snapshot_id
          || !activeGate.gap_arena_advisory_snapshot_hash
          || !selectedGapCandidateMeta.output_validated_need_id
        ) {
          throw new Error('缺少 Arena 审阅绑定所需的快照标识或目标需求 ID，请刷新后重试。');
        }
        const arenaResult = await paperWorkspaceApi.recordArenaAdvisoryReview(
          activeGate.checkpoint_id,
          {
            idempotency_key: generateUniqueKey('pw_arena'),
            actor: HUMAN_ACTOR,
            confirmed_input_snapshot_id: activeGate.gap_input_snapshot_id,
            confirmed_candidate_pool_hash: packetData.target_snapshot_hash,
            advisory_snapshot_hash: activeGate.gap_arena_advisory_snapshot_hash,
            response: gapArenaResponse as TopicSelectionResearchArenaAdvisoryReviewResponse,
            rationale: (gapArenaRationale.trim() || decisionRationale.trim()),
            human_gap_selection_review: gapSelectionReview,
            human_confirm_need_intent: {
              schema_version: TOPIC_SELECTION_HUMAN_CONFIRM_NEED_INTENT_SCHEMA_VERSION,
              adjudication_result_ref: {
                ref_type: 'validate_need_adjudication_result',
                ref_id: selectedGapCandidateMeta.adjudication_result_id,
                title_card_id: packetData.title_card_id,
              },
              output_validated_need_ref: {
                ref_type: 'validated_need',
                ref_id: selectedGapCandidateMeta.output_validated_need_id,
                title_card_id: packetData.title_card_id,
              },
              confirmation_input: baseConfirmationInput,
            },
          },
        );
        arenaReviewRef = arenaResult.review_ref;
      }

      await paperWorkspaceApi.confirmValidatedNeed(
        selectedGapCandidateMeta.adjudication_result_id,
        {
          confirmation_input: {
            ...baseConfirmationInput,
            arena_advisory_review_ref: arenaReviewRef,
          },
        },
      );
      await onRefreshAll();
    } catch (err) {
      captureNativeCodexReconciliation(err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGapBlockingObjection = async () => {
    if (!activeGate.checkpoint_id || !packetData || packetData.checkpoint_kind !== 'gap_selection') {
      setError('审阅包尚未加载完成，请稍候重试。');
      return;
    }
    if (!gapObjectionSummary.trim() || !decisionRationale.trim()) {
      setError('记录退回异议须填写异议摘要与研究理由。');
      return;
    }
    setBusy(true);
    setError(null);
    const selectedLoopback = gapObjectionLoopback;
    const summaryText = gapObjectionSummary.trim();
    const rationaleText = decisionRationale.trim();
    try {
      await paperWorkspaceApi.recordCheckpointObjection(activeGate.checkpoint_id, {
        objection_key: generateUniqueKey('pw_gap_obj'),
        severity: 'blocking',
        summary: summaryText,
        rationale: rationaleText,
        required_loopback: selectedLoopback,
        actor: HUMAN_ACTOR,
        confirmed_snapshot_hash: packetData.target_snapshot_hash,
      });
      await onRefreshAll();
      setPacketReloadNonce((n) => n + 1);
      // R23-P1-1: Immediately route the recorded blocking objection to the selected native
      // loopback so the operator runs the revision step and produces a replacement checkpoint.
      if (onTriggerLoopbackTurn) {
        const targetText =
          selectedLoopback === 'evidence_landscape'
            ? '证据版图补充检索（evidence_landscape）'
            : '重生成候选研究需求（gap_selection）';
        await onTriggerLoopbackTurn(
          `已记录研究需求阻断异议（${summaryText}），请按所选回退目标「${targetText}」推进原生回退并生成修订后的审阅检查点。`,
        );
        setPacketReloadNonce((n) => n + 1);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResolveGapBlockingObjection = async (
    objection: TopicSelectionResearchCheckpointPacket['open_objections'][number],
  ) => {
    if (!packetData || packetData.checkpoint_kind !== 'gap_selection') return;
    if (packetData.target_snapshot_hash === objection.target_snapshot_hash) {
      setError('请先完成回退并等待生成修订后的候选池检查点，再关闭该阻断异议。');
      return;
    }
    const rationale = decisionRationale.trim() || `已核验修订后的研究需求审阅包，关闭阻断异议：${objection.summary}`;
    const refEqual = (a: TopicSelectionFunctionalRef, b: TopicSelectionFunctionalRef) =>
      a.ref_type === b.ref_type
      && a.ref_id === b.ref_id
      && (a.version_id ?? null) === (b.version_id ?? null);
    const currentRefs = [packetData.target_ref, ...packetData.source_refs];
    const revisedRefs = currentRefs.filter(
      (ref) => !objection.source_refs.some((prev) => refEqual(prev, ref)),
    );
    const evidenceRef = packetData.source_refs.find((ref) =>
      ref.ref_type === 'evidence_map'
      || ref.ref_type === 'validated_need'
      || ref.ref_type === 'search_run',
    );
    const outputRefs: TopicSelectionFunctionalRef[] = [packetData.target_ref];
    for (const candidateRef of [...revisedRefs, ...(evidenceRef ? [evidenceRef] : [])]) {
      if (!outputRefs.some((existing) => refEqual(existing, candidateRef))) {
        outputRefs.push(candidateRef);
      }
    }
    setBusy(true);
    setError(null);
    try {
      await paperWorkspaceApi.resolveCheckpointObjection(objection.research_objection_id, {
        resolution_key: generateUniqueKey('pw_gap_obj_res'),
        resolution_type: 'resolved_with_revision',
        actor: HUMAN_ACTOR,
        resolved_snapshot_hash: packetData.target_snapshot_hash,
        rationale,
        output_refs: outputRefs,
      });
      await onRefreshAll();
      setPacketReloadNonce((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleN2Submit = async () => {
    if (!activeGate.intake_snapshot_id) {
      setError('当前缺少待处理的 v1b 接入快照 ID，无法提交研究约束画像。');
      return;
    }
    if (!n2TargetCommunity.trim() || !n2ClaimCeiling.trim()) {
      setError('请填写目标学术社区与主张上限（必填）。');
      return;
    }
    const resourceConstraints = n2ResourceConstraintsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const methodConstraints = n2MethodConstraintsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const payload = {
      actor: HUMAN_ACTOR,
      workflow_run_id: activeGate.workflow_run_id ?? null,
      profile: {
        target_community: n2TargetCommunity.trim(),
        claim_ceiling: n2ClaimCeiling.trim(),
        target_venue_class: n2VenueClass.trim() || null,
        method_constraints: methodConstraints,
        resource_constraints: resourceConstraints,
        human_constraint_notes: n2HumanNotes.trim() || null,
      },
    };
    const attemptNonce = resolveStableAttemptNonce(
      n2SubmitNonceRef,
      JSON.stringify({ intake_snapshot_id: activeGate.intake_snapshot_id, payload }),
    );

    const extractBlockedMessage = (res: Record<string, unknown> | null | undefined): string | null => {
      if (!res || res.gate_status !== 'blocked') return null;
      const blockers = Array.isArray(res.blockers)
        ? res.blockers
            .map((item) => {
              const rec = asRecord(item);
              const msg = typeof rec?.message === 'string' ? rec.message.trim() : '';
              const code = typeof rec?.code === 'string' ? rec.code.trim() : '';
              if (msg && code) return `[${code}] ${msg}`;
              return msg || code;
            })
            .filter(Boolean)
        : [];
      if (blockers.length > 0) {
        return `门禁阻断，未能推进：${blockers.join('；')}`;
      }
      const errMsg = typeof res.error_message === 'string' ? res.error_message.trim() : '';
      const errCode = typeof res.error_code === 'string' ? res.error_code.trim() : '';
      if (errMsg || errCode) {
        return `门禁阻断，未能推进：${errCode ? `[${errCode}] ` : ''}${errMsg}`;
      }
      return '门禁返回 blocked，未能推进，请检查当前输入或候选状态后重试。';
    };

    setBusy(true);
    setError(null);
    try {
      const res = await paperWorkspaceApi.submitN2Constraints(
        activeGate.intake_snapshot_id,
        payload,
        attemptNonce,
      );
      n2SubmitNonceRef.current = null;
      const blockedMsg = extractBlockedMessage(res);
      await onRefreshAll();
      if (blockedMsg) {
        setError(blockedMsg);
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const status =
        err instanceof GovernanceApiError
          ? err.status
          : (typeof (err as { status?: unknown })?.status === 'number'
            ? (err as { status: number }).status
            : null);
      captureNativeCodexReconciliation(err);
      // R39-P2-2: On 409 conflict (e.g. lost response retry, stale frontier, or pending
      // reconciliation), clear the retained nonce and refresh authoritative state immediately.
      if (status === 409) {
        n2SubmitNonceRef.current = null;
        await onRefreshAll().catch(() => {});
      }
      setError(errMsg);
    } finally {
      setBusy(false);
    }
  };

  const isSliceOptionIneligible = (status: string): boolean =>
    status === 'blocked' || status === 'deferred' || status === 'rejected';

  const handleN5Decision = async (decision: TopicSelectionSliceSelectionDecision) => {
    if (!activeGate.option_set_id) return;
    if (!decisionRationale.trim()) {
      setError('请填写研究切片选择或回退/搁置/拒绝理由。');
      return;
    }
    if (decision === 'select') {
      if (!selectedSliceId) {
        setError('请先选定一条候选研究切片。');
        return;
      }
      const chosenOption = sliceOptions.find((opt) => opt.option_id === selectedSliceId);
      if (chosenOption && isSliceOptionIneligible(chosenOption.status)) {
        setError(`候选研究切片「${chosenOption.label}」当前状态为 ${chosenOption.status}，不可直接选定；请选择可用候选或要求补充候选。`);
        return;
      }
    }
    const payload = {
      decision,
      selected_option_id: decision === 'select' ? selectedSliceId : null,
      selection_rationale: decisionRationale.trim(),
      actor: HUMAN_ACTOR,
      workflow_run_id: activeGate.workflow_run_id ?? null,
      loopback_target: decision === 'request_more_options' ? n5LoopbackTarget : null,
      loopback_reason_code:
        decision === 'request_more_options' ? 'HUMAN_REQUESTED_MORE_SLICE_OPTIONS' : null,
    };
    const attemptNonce = resolveStableAttemptNonce(
      n5SubmitNonceRef,
      JSON.stringify({ option_set_id: activeGate.option_set_id, payload }),
    );
    setBusy(true);
    setError(null);
    try {
      const res = await paperWorkspaceApi.submitN5SliceSelection(
        activeGate.option_set_id,
        payload,
        attemptNonce,
      );
      n5SubmitNonceRef.current = null;
      // R38-P2-3: Harness returns HTTP 201 even when gate_status is 'blocked'; surface the exact
      // server blocker instead of silently refreshing with no explanation.
      let blockedMsg: string | null = null;
      if (res && res.gate_status === 'blocked') {
        const blockers = Array.isArray(res.blockers)
          ? res.blockers
              .map((item) => {
                const rec = asRecord(item);
                const msg = typeof rec?.message === 'string' ? rec.message.trim() : '';
                const code = typeof rec?.code === 'string' ? rec.code.trim() : '';
                if (msg && code) return `[${code}] ${msg}`;
                return msg || code;
              })
              .filter(Boolean)
          : [];
        const errMsg = typeof res.error_message === 'string' ? res.error_message.trim() : '';
        const errCode = typeof res.error_code === 'string' ? res.error_code.trim() : '';
        blockedMsg = blockers.length > 0
          ? `研究切片选择被门禁阻断，未能推进：${blockers.join('；')}`
          : (errMsg || errCode)
            ? `研究切片选择被门禁阻断，未能推进：${errCode ? `[${errCode}] ` : ''}${errMsg}`
            : '研究切片选择被门禁阻断，未能推进，请改选可用候选或要求补充候选。';
      }
      await onRefreshAll();
      if (blockedMsg) {
        setError(blockedMsg);
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const status =
        err instanceof GovernanceApiError
          ? err.status
          : (typeof (err as { status?: unknown })?.status === 'number'
            ? (err as { status: number }).status
            : null);
      captureNativeCodexReconciliation(err);
      // R39-P2-2: On 409 conflict (e.g. lost response retry, consumed option set, or pending
      // reconciliation), clear the retained nonce and refresh authoritative state immediately.
      if (status === 409) {
        n5SubmitNonceRef.current = null;
        await onRefreshAll().catch(() => {});
      }
      setError(errMsg);
    } finally {
      setBusy(false);
    }
  };

  const handleN7Decision = async (action: TopicSelectionResearchCheckpointAction) => {
    if (!activeGate.checkpoint_id) return;
    if (!packetData || packetData.checkpoint_kind !== 'question_contract') {
      setError('问题契约审阅包尚未加载完成，请稍候重试。');
      return;
    }
    if (!packetData.allowed_actions.includes(action)) {
      setError('当前冻结问题契约审阅包不允许执行该操作（存在未关闭的阻断异议或策略阻断）。');
      return;
    }
    if (!decisionRationale.trim()) {
      setError('请先填写你的研究决定理由（不可留空）。');
      return;
    }
    if (action === 'advance') {
      const allChecked = N7_REVIEW_CHECK_ITEMS.every((item) => Boolean(n7Checks[item.key]));
      if (!allChecked) {
        setError('推进前必须逐项勾选全部 7 项核验项。');
        return;
      }
      for (const dep of n7Dependencies) {
        const draft = depDrafts[dep.id];
        if (!draft || !draft.disposition || !draft.rationale.trim()) {
          setError(`请为「${dep.exact_text.slice(0, 32)}」选择处置方式并填写理由。`);
          return;
        }
        if (draft.disposition === 'deferred_spec') {
          const validBindings = draft.bindings.filter(
            (b) => b.pairKey.includes('::') && b.completionEvidence.trim().length > 0,
          );
          if (validBindings.length === 0) {
            setError(`为「${dep.exact_text.slice(0, 32)}」绑定延后义务时，须选择合法 (D1–D7, 动作) 组合并填写完成证据说明。`);
            return;
          }
        }
      }
    }

    const deferredItemReviews: TopicSelectionQuestionDeferredItemReview[] = [];
    for (const dep of n7Dependencies) {
      const draft = depDrafts[dep.id];
      if (!draft || !draft.disposition || !draft.rationale.trim()) {
        if (action === 'advance') {
          setError(`请完成「${dep.exact_text.slice(0, 32)}」的处置填写。`);
          return;
        }
        continue;
      }
      if (draft.disposition === 'deferred_spec') {
        const bindings = draft.bindings
          .filter((b) => b.pairKey.includes('::') && b.completionEvidence.trim().length > 0)
          .map((b) => {
            const [category, actionName] = b.pairKey.split('::');
            return {
              category: category as N7DeferredCategory,
              action: actionName as N7DeferredAction,
              completion_evidence_description: b.completionEvidence.trim(),
            };
          });
        if (bindings.length === 0) {
          if (action === 'advance') {
            setError(`请为「${dep.exact_text.slice(0, 32)}」补充至少一条完整的延后核验义务绑定。`);
            return;
          }
          continue;
        }
        deferredItemReviews.push({
          source_field: dep.source_field,
          source_index: dep.source_index,
          exact_text: dep.exact_text,
          rationale: draft.rationale.trim(),
          disposition: 'deferred_spec',
          bindings,
        });
      } else {
        // Strict schema: research_unknown / unresolved MUST NOT include a bindings key
        deferredItemReviews.push({
          source_field: dep.source_field,
          source_index: dep.source_index,
          exact_text: dep.exact_text,
          rationale: draft.rationale.trim(),
          disposition: draft.disposition,
        });
      }
    }

    const reviewPayload: TopicSelectionTopicQuestionReviewPayloadV2 = {
      review_kind: 'question_contract',
      review_version: TOPIC_SELECTION_QUESTION_REVIEW_VERSION_V2,
      relation_testability_reviewed: Boolean(n7Checks.relation_testability_reviewed),
      proxy_operationalized: Boolean(n7Checks.proxy_operationalized),
      confounds_reviewed: Boolean(n7Checks.confounds_reviewed),
      falsification_reviewed: Boolean(n7Checks.falsification_reviewed),
      claim_ceiling_reviewed: Boolean(n7Checks.claim_ceiling_reviewed),
      objections_reviewed: Boolean(n7Checks.objections_reviewed),
      deferred_obligations_reviewed: Boolean(n7Checks.deferred_obligations_reviewed),
      deferred_item_reviews: deferredItemReviews,
      review_notes: reviewNotesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
    };

    setBusy(true);
    setError(null);
    try {
      await paperWorkspaceApi.submitCheckpointDecision(activeGate.checkpoint_id, {
        decision_key: generateUniqueKey('pw_n7'),
        decision: action,
        actor: HUMAN_ACTOR,
        confirmed_snapshot_hash: packetData.target_snapshot_hash,
        rationale: decisionRationale.trim(),
        review_payload: reviewPayload,
        ...(action === 'loopback' ? { loopback_target: n7LoopbackTarget } : {}),
      });
      await onRefreshAll();
    } catch (err) {
      captureNativeCodexReconciliation(err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const publishAndBindPromotionBridge = async (promotionDecisionId: string) => {
    let bridgeId: string | null = null;
    try {
      const bridgeRes = await paperWorkspaceApi.createPaperProjectBridge({
        promotion_decision_id: promotionDecisionId,
      });
      bridgeId = bridgeRes.paper_project_bridge?.paper_project_bridge_id ?? null;
    } catch (bridgeErr) {
      if (workspace.title_card_id) {
        const existing = await paperWorkspaceApi
          .listPaperProjectBridgesByTitleCard(workspace.title_card_id)
          .catch(() => null);
        const matched = existing?.items?.find(
          (item) => item.source_promotion_decision_id === promotionDecisionId,
        );
        bridgeId = matched?.paper_project_bridge_id ?? null;
      }
      if (!bridgeId) {
        throw bridgeErr;
      }
    }
    if (bridgeId) {
      await paperWorkspaceApi.updateWorkspace(workspace.id, {
        accepted_bridge_id: bridgeId,
      });
    }
  };

  const handleRetryPublishPromotionBridge = async () => {
    const decisionId = activeGate.existing_promotion_decision_id;
    if (!decisionId) return;
    setBusy(true);
    setError(null);
    try {
      await publishAndBindPromotionBridge(decisionId);
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      await onRefreshAll().catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitN9Refinement = async () => {
    const workflowRunId = activeGate.workflow_run_id;
    if (!workflowRunId) {
      setError('缺少待修订的 v1b 工作流运行 ID，无法提交 N9→N7 人工修订。');
      return;
    }
    if (!decisionRationale.trim()) {
      setError('请填写人工修订理由。');
      return;
    }
    const splitItems = (raw: string) =>
      raw
        .split(/[\n,，]+/)
        .map((item) => item.trim())
        .filter(Boolean);
    const updates: Record<string, unknown> = {};
    if (n9RefineMainQuestion.trim()) updates.main_question = n9RefineMainQuestion.trim();
    if (n9RefineExpectedClaim.trim()) updates.expected_claim = n9RefineExpectedClaim.trim();
    if (n9RefineEvalSetting.trim()) updates.evaluation_setting = n9RefineEvalSetting.trim();
    const metrics = splitItems(n9RefineMetricsText);
    if (metrics.length > 0) updates.metrics = metrics;
    const baselines = splitItems(n9RefineBaselinesText);
    if (baselines.length > 0) updates.baselines = baselines;
    const riskNotes = splitItems(n9RefineRiskNotesText);
    if (riskNotes.length > 0) updates.risk_notes = riskNotes;
    if (Object.keys(updates).length === 0) {
      setError('请至少填写一项需要修订的契约字段（主问题、预期主张、评测设置、指标、基线或风险说明）。');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await paperWorkspaceApi.submitV1bN9QuestionRefinement(workflowRunId, {
        schema_version: 'TopicSelectionV1bN9QuestionRefinement@v1',
        refinement_id: generateUniqueKey('n9_refinement'),
        actor: HUMAN_ACTOR,
        rationale: decisionRationale.trim(),
        updates,
      });
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      await onRefreshAll().catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  const handlePromotionSubmit = async () => {
    const gateCheckId = activeGate.promotion_gate_check_id ?? activeGate.checkpoint_id;
    const snapshotHash =
      promotionGateCheck?.promotion_input_snapshot_hash
      ?? activeGate.promotion_input_snapshot_hash;
    if (!gateCheckId || !snapshotHash) {
      setError('立项门控检查记录尚未加载完整，缺少快照哈希，请稍候重试。');
      return;
    }
    if (!promoDecision) {
      setError('请先选择立项决定类型。');
      return;
    }
    if (!decisionRationale.trim()) {
      setError('请填写立项或回退决定的研究依据（不可留空）。');
      return;
    }

    const sourceRef: TopicSelectionFunctionalRef =
      promotionGateCheck?.promotion_input_snapshot_ref
      ?? {
        ref_type: 'promotion_input_snapshot',
        ref_id: activeGate.promotion_input_snapshot_id ?? gateCheckId,
        title_card_id: workspace.title_card_id ?? undefined,
      };

    let conditions: TopicSelectionPromotionCondition[] | undefined;
    let requiredActions: TopicSelectionPromotionGateRequiredAction[] | undefined;
    let loopbackTarget: TopicSelectionPromotionLoopbackTarget | undefined;
    if (promoDecision === 'promote_with_conditions') {
      const obligations = promoConditionObligationsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      if (
        !promoConditionCode.trim()
        || !promoConditionActionCode.trim()
        || !promoConditionActionReason.trim()
        || obligations.length === 0
      ) {
        setError('附条件立项须填写条件编号、前期核验义务、行动编号与行动说明。');
        return;
      }
      conditions = [
        {
          condition_id: generateUniqueKey('promo_cond'),
          condition_code: promoConditionCode.trim(),
          owner: HUMAN_ACTOR,
          required_action: {
            action_code: promoConditionActionCode.trim(),
            severity: 'warning',
            loopback_target: 'package',
            refs: [sourceRef],
            reason: promoConditionActionReason.trim(),
          },
          refs: [sourceRef],
          early_check_obligations: obligations,
          verification_note: promoConditionVerificationNote.trim() || null,
        },
      ];
    } else {
      const revisionSpec = PROMOTION_REVISION_CONFIG[promoDecision];
      if (revisionSpec) {
        loopbackTarget = revisionSpec.loopback_target;
        const hasGateDefaultActions = (promotionGateCheck?.required_actions?.length ?? 0) > 0;
        const customReason = promoRevisionActionReason.trim();
        if (customReason) {
          requiredActions = [
            {
              action_code: promoRevisionActionCode.trim() || revisionSpec.default_action_code,
              severity: 'blocking',
              loopback_target: revisionSpec.loopback_target,
              refs: [sourceRef],
              reason: customReason,
            },
          ];
        } else if (!hasGateDefaultActions) {
          setError('当前门控无默认退回行动项，请填写具体的退回修订要求后再提交。');
          return;
        }
      }
    }

    setBusy(true);
    setError(null);
    try {
      const decisionRes = await paperWorkspaceApi.submitPromotionDecision({
        promotion_gate_check_id: gateCheckId,
        decision: promoDecision,
        human_actor: HUMAN_ACTOR,
        rationale: decisionRationale.trim(),
        confirmed_snapshot_hash: snapshotHash,
        ...(conditions ? { conditions } : {}),
        ...(requiredActions ? { required_actions: requiredActions } : {}),
        ...(loopbackTarget ? { loopback_target: loopbackTarget } : {}),
      });
      const promoRecord = decisionRes.promotion_decision;
      if (promoRecord?.bridge_eligible && promoRecord.promotion_decision_id) {
        await publishAndBindPromotionBridge(promoRecord.promotion_decision_id);
      }
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      // R8-P2-2: Refresh even on error so if the promotion decision already committed before
      // bridge publication failed, the UI exposes the idempotent retry action immediately.
      await onRefreshAll().catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  const promoteAllowed =
    promotionGateCheck?.promote_allowed
    ?? activeGate.allowed_actions.includes('promote_to_paper_project');
  const hasInteractiveCards =
    ambiguousCommands.length > 0
    || pendingProposals.length > 0
    || activeGate.gate_kind !== 'none';

  return (
    <>
      {!desktopWriteReady && hasInteractiveCards && (
        <div className="pw-decision-callout">
          当前处于浏览器只读预览模式，提案审批、命令和解与研究门控提交请在 Electron 桌面客户端中执行。
        </div>
      )}
      {error && <div className="pw-decision-callout danger">{error}</div>}
      {approvalOutcomeError && (
        <div className="pw-decision-callout danger" role="alert">
          <div>{approvalOutcomeError}</div>
          <div className="pw-action-row">
            <button
              type="button"
              className="pw-btn"
              onClick={() => setApprovalOutcomeError(null)}
            >
              知道了
            </button>
          </div>
        </div>
      )}
      {approvalContinuationNotice && (
        <div className="pw-decision-callout warm" role="status">
          <div>{approvalContinuationNotice}</div>
          <div className="pw-action-row">
            <button
              type="button"
              className="pw-btn"
              onClick={() => setApprovalContinuationNotice(null)}
            >
              知道了
            </button>
          </div>
        </div>
      )}

      {/* 1. Ambiguous command reconciliation surface */}
      {ambiguousCommands.map((cmd) => (
        <section className="pw-decision-surface" key={cmd.id} aria-label="结果未明命令人工和解">
          <div className="pw-decision-head">
            <div>
              <h4 className="pw-decision-title">需要人工核对上一次中断的操作</h4>
              <p className="pw-decision-sub">
                系统重启前存在尚未结算的高影响命令。在核对外部或本地实际结果并完成和解之前，自动推进已暂停以防重复派发。
              </p>
            </div>
            <span className="pw-status-chip rejected">需核对</span>
          </div>

          <div className="pw-decision-section">
            <div className="pw-field">
              <label className="pw-field-label" htmlFor={`reconcile-disp-${cmd.id}`}>
                核对结论
              </label>
              <select
                id={`reconcile-disp-${cmd.id}`}
                className="pw-select"
                value={reconcileDisposition}
                onChange={(e) =>
                  setReconcileDisposition(
                    e.target.value as 'mark_completed' | 'mark_failed_recoverable' | 'supersede',
                  )
                }
              >
                <option value="mark_failed_recoverable">确认未生效，标记为可安全重试</option>
                <option value="mark_completed">确认已完成并核对结果有效</option>
                <option value="supersede">作废该次尝试并准备发起新操作</option>
              </select>
            </div>

            <div className="pw-field">
              <label className="pw-field-label" htmlFor={`reconcile-note-${cmd.id}`}>
                核对说明（必填）
              </label>
              <textarea
                id={`reconcile-note-${cmd.id}`}
                className="pw-textarea"
                placeholder="写下你的核查依据，例如确认未产生外部任务或已核对本地文件..."
                value={reconcileRationale}
                onChange={(e) => setReconcileRationale(e.target.value)}
              />
            </div>

            <details className="pw-hash-details">
              <summary>展开 64 位请求与源哈希摘要</summary>
              <div>请求哈希：<code>{cmd.request_hash}</code></div>
              <div>源快照哈希：<code>{cmd.target_source_hash}</code></div>
            </details>

            <div className="pw-action-row">
              <button
                type="button"
                className="pw-btn primary"
                disabled={actionsDisabled}
                onClick={() => void handleReconcileAmbiguous(cmd)}
              >
                提交和解决定
              </button>
            </div>
          </div>
        </section>
      ))}

      {/* 1a. R49-P2-1: Loopback budget exhausted recovery card */}
      {exhaustedLoopbackBudget && (
        <section className="pw-decision-surface" aria-label="回退预算提额与恢复">
          <div className="pw-decision-head">
            <div>
              <h4 className="pw-decision-title">节点回退预算已耗尽，需人工确认是否提额继续</h4>
              <p className="pw-decision-sub">
                当前节点已累计回退 {exhaustedLoopbackBudget.loopbackCount} 次（单次审计上限为 5 次）。
                {exhaustedLoopbackBudget.pendingRetryNodeId
                  ? '确认提额后将自动按服务端解析的重入目标继续推进。'
                  : '确认提额后可重新发起推进，或选择回到上游调整方向。'}
              </p>
            </div>
            <span className="pw-status-chip warm">预算已满</span>
          </div>

          <div className="pw-decision-section">
            {exhaustedLoopbackBudget.loopbackCount >= 5 ? (
              <div className="pw-decision-callout danger">
                该节点已达到 5/5 最高回退上限，无法继续提额重开；请回退至更上游阶段或开启新的探索方向。
              </div>
            ) : (
              <>
                <div className="pw-field">
                  <label className="pw-field-label" htmlFor="loopback-raise-target">
                    目标回退上限（需高于当前 {exhaustedLoopbackBudget.loopbackCount} 次，最高 5 次）
                  </label>
                  <select
                    id="loopback-raise-target"
                    className="pw-select"
                    disabled={actionsDisabled}
                    value={String(loopbackRaiseTarget)}
                    onChange={(e) => setLoopbackRaiseTarget(Number(e.target.value))}
                  >
                    {[3, 4, 5]
                      .filter((n) => n > exhaustedLoopbackBudget.loopbackCount)
                      .map((n) => (
                        <option key={n} value={String(n)}>
                          提升至 {n} 次
                        </option>
                      ))}
                  </select>
                </div>

                <div className="pw-field">
                  <label className="pw-field-label" htmlFor="loopback-raise-rationale">
                    提额依据（必填，不预填）
                  </label>
                  <textarea
                    id="loopback-raise-rationale"
                    className="pw-textarea"
                    placeholder="说明为什么需要追加一次回退重算..."
                    disabled={actionsDisabled}
                    value={loopbackRaiseRationale}
                    onChange={(e) => setLoopbackRaiseRationale(e.target.value)}
                  />
                </div>

                <div className="pw-action-row">
                  <button
                    type="button"
                    className="pw-btn primary"
                    disabled={actionsDisabled || !loopbackRaiseRationale.trim()}
                    onClick={() => void handleRaiseLoopbackBudgetAndResume()}
                  >
                    {exhaustedLoopbackBudget.pendingRetryNodeId ? '确认提额并继续重算' : '确认记录提额'}
                  </button>
                  <button
                    type="button"
                    className="pw-btn"
                    disabled={busy}
                    onClick={() => setExhaustedLoopbackBudget(null)}
                  >
                    暂不提额
                  </button>
                </div>
              </>
            )}
          </div>
        </section>
      )}

      {/* 1b. R46-P2-1: Native Codex attempt claim reconciliation surface */}
      {unresolvedNativeCodexClaims && unresolvedNativeCodexClaims.claimArtifactIds.length > 0 && (
        <section className="pw-decision-surface" aria-label="原生 Codex 尝试声明人工和解">
          <div className="pw-decision-head">
            <div>
              <h4 className="pw-decision-title">需要和解未结算的原生 Codex 尝试声明</h4>
              <p className="pw-decision-sub">
                工作流运行
                {unresolvedNativeCodexClaims.workflowRunId
                  ? `（${unresolvedNativeCodexClaims.workflowRunId}）`
                  : ''}
                存在尚未落盘结果的原生 Codex 尝试声明。请逐项核对并提交处置结论后，再重新提交当前研究决定。
              </p>
            </div>
            <span className="pw-status-chip rejected">需和解</span>
          </div>

          {unresolvedNativeCodexClaims.claimArtifactIds.map((claimId) => (
            <div className="pw-decision-section" key={claimId}>
              <div className="pw-field">
                <label className="pw-field-label" htmlFor={`native-claim-disp-${claimId}`}>
                  声明 ID：<code>{claimId}</code>
                </label>
                <select
                  id={`native-claim-disp-${claimId}`}
                  className="pw-select"
                  value={nativeClaimDispositionById[claimId] ?? 'allow_retry'}
                  onChange={(e) =>
                    setNativeClaimDispositionById((prev) => ({
                      ...prev,
                      [claimId]: e.target.value as NativeCodexClaimDisposition,
                    }))
                  }
                >
                  <option value="allow_retry">确认未生效，允许安全重试（allow_retry）</option>
                  <option value="mark_completed">确认已完成且结果有效（mark_completed）</option>
                  <option value="mark_failed_terminal">标记为终止失败，不再重试（mark_failed_terminal）</option>
                </select>
              </div>

              <div className="pw-field">
                <label className="pw-field-label" htmlFor={`native-claim-note-${claimId}`}>
                  核对说明（必填）
                </label>
                <textarea
                  id={`native-claim-note-${claimId}`}
                  className="pw-textarea"
                  placeholder="说明本次核查依据（如确认中断未产生副作用或已核实产物状态）..."
                  value={nativeClaimRationaleById[claimId] ?? ''}
                  onChange={(e) =>
                    setNativeClaimRationaleById((prev) => ({
                      ...prev,
                      [claimId]: e.target.value,
                    }))
                  }
                />
              </div>

              <div className="pw-action-row">
                <button
                  type="button"
                  className="pw-btn primary"
                  disabled={actionsDisabled}
                  onClick={() => void handleReconcileNativeCodexClaim(claimId)}
                >
                  提交声明和解
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* 2. Pending operator proposals */}
      {pendingProposals.map((proposal) => (
        <section className="pw-decision-surface" key={proposal.id} aria-label="待确认操作提案">
          <div className="pw-decision-head">
            <div>
              <h4 className="pw-decision-title">
                {proposal.proposal_kind === 'workspace_write_confirm'
                  ? `确认写入本地文件：${String(proposal.payload.rel_path ?? '')}`
                  : '确认待执行研究操作'}
              </h4>
              <p className="pw-decision-sub">
                {String(proposal.payload.summary ?? '此操作经你确认后才会落盘执行，并记录可核验的基线 Diff。')}
              </p>
              {Array.isArray(proposal.payload.requested_effects)
                && proposal.payload.requested_effects.length > 0 && (
                  <p className="pw-decision-sub">
                    涉及效果：
                    {proposal.payload.requested_effects
                      .map((eff) =>
                        eff === 'provider_or_material_cost'
                          ? '外部模型调用（provider_or_material_cost）'
                          : String(eff),
                      )
                      .join('、')}
                  </p>
                )}
            </div>
            <span className="pw-status-chip warm">待确认</span>
          </div>

          {proposal.proposal_kind === 'workspace_write_confirm' &&
            typeof proposal.payload.content === 'string' && (
              <div className="pw-decision-section">
                <pre className="pw-diff-pre">{proposal.payload.content}</pre>
              </div>
            )}

          <div className="pw-decision-section">
            <details className="pw-hash-details">
              <summary>展开 64 位 SHA-256 核验摘要</summary>
              <div>源哈希：<code>{proposal.source_hash}</code></div>
              {proposal.preview_hash && (
                <div>内容预览哈希：<code>{proposal.preview_hash}</code></div>
              )}
            </details>

            <div className="pw-field">
              <input
                className="pw-input"
                placeholder="若拒绝此提案，请填写拒绝理由..."
                value={rejectRationaleByProposal[proposal.id] ?? ''}
                onChange={(e) =>
                  setRejectRationaleByProposal((prev) => ({
                    ...prev,
                    [proposal.id]: e.target.value,
                  }))
                }
              />
            </div>

            <div className="pw-action-row">
              <button
                type="button"
                className="pw-btn primary"
                disabled={actionsDisabled}
                onClick={() => void handleApproveProposal(proposal)}
              >
                确认并执行
              </button>
              <button
                type="button"
                className="pw-btn danger"
                disabled={actionsDisabled}
                onClick={() => void handleRejectProposal(proposal)}
              >
                拒绝该提案
              </button>
            </div>
          </div>
        </section>
      ))}

      {/* 3A. Evidence Landscape Checkpoint Gate */}
      {activeGate.gate_kind === 'evidence_landscape' && (
        <section className="pw-decision-surface" aria-label="证据景观确认">
          <div className="pw-decision-head">
            <div>
              <h4 className="pw-decision-title">证据景观确认</h4>
              <p className="pw-decision-sub">{activeGate.summary}</p>
            </div>
            <span className="pw-status-chip warm">待确认</span>
          </div>

          <div className="pw-decision-section">
            {loadingPacket && <div className="pw-decision-sub">正在载入证据景观审阅包...</div>}

            {[
              '已核验最接近先例与现有工作边界（nearest_work）',
              '已审阅反证与挑战证据（disconfirming_evidence）',
              '已核验证据来源质量与可检视性（source_quality）',
            ].map((label, idx) => (
              <label className="pw-check-row" key={label}>
                <input
                  type="checkbox"
                  checked={evChecks[idx]}
                  onChange={(e) => {
                    const next: [boolean, boolean, boolean] = [...evChecks] as [
                      boolean,
                      boolean,
                      boolean,
                    ];
                    next[idx] = e.target.checked;
                    setEvChecks(next);
                  }}
                />
                <span>{label}</span>
              </label>
            ))}

            {missingCoverageRefs.length > 0 && (
              <div className="pw-decision-callout warm">
                <div>当前存在 {missingCoverageRefs.length} 项缺失覆盖行，若坚持推进须显式接受：</div>
                <label className="pw-check-row">
                  <input
                    type="checkbox"
                    checked={evAcceptMissingCoverage}
                    onChange={(e) => setEvAcceptMissingCoverage(e.target.checked)}
                  />
                  <span>我已审阅上述缺失覆盖行并显式接受当前覆盖范围</span>
                </label>
                <input
                  className="pw-input"
                  placeholder="填写接受缺失覆盖行的理由（推进前必填）..."
                  value={evAcceptCoverageRationale}
                  onChange={(e) => setEvAcceptCoverageRationale(e.target.value)}
                />
              </div>
            )}

            <div className="pw-field">
              <label className="pw-field-label" htmlFor="ev-limitations">
                已识别局限列表（每行一条，可选）
              </label>
              <textarea
                id="ev-limitations"
                className="pw-textarea"
                placeholder="例如：尚未覆盖工业界闭源长上下文评测集..."
                value={evLimitationsText}
                onChange={(e) => setEvLimitationsText(e.target.value)}
              />
            </div>

            <div className="pw-field">
              <label className="pw-field-label" htmlFor="ev-loopback-target">
                如选择退回，目标阶段
              </label>
              <select
                id="ev-loopback-target"
                className="pw-select"
                value={evLoopbackTarget}
                onChange={(e) => setEvLoopbackTarget(e.target.value as 'search_plan' | 'evidence_map')}
              >
                <option value="search_plan">退回检索计划补充检索</option>
                <option value="evidence_map">退回重构证据版图</option>
              </select>
            </div>

            <div className="pw-field">
              <label className="pw-field-label" htmlFor="ev-rationale">决定理由（必填，不预填）</label>
              <textarea
                id="ev-rationale"
                className="pw-textarea"
                placeholder="请填写对当前证据版图与后续走向的判断依据..."
                value={decisionRationale}
                onChange={(e) => setDecisionRationale(e.target.value)}
              />
            </div>

            {packetData && (
              <details className="pw-hash-details">
                <summary>展开 64 位冻结快照哈希</summary>
                <div>目标快照哈希：<code>{packetData.target_snapshot_hash}</code></div>
              </details>
            )}

            {packetData && !packetAllowedActions.includes('advance') && (
              <div className="pw-decision-callout warm">
                当前审阅包暂不允许推进
                {packetBlockingObjections.length > 0
                  ? `（存在 ${packetBlockingObjections.length} 条未关闭阻断异议：${packetBlockingObjections.map((o) => o.summary).join('；')}）`
                  : '（策略门控要求回退、搁置或拒绝）'}
                。
              </div>
            )}

            <div className="pw-action-row">
              <button
                type="button"
                className="pw-btn primary"
                disabled={actionsDisabled || !packetData || !packetAllowedActions.includes('advance')}
                onClick={() => void handleEvidenceLandscapeDecision('advance')}
              >
                确认证据版图并继续
              </button>
              <button
                type="button"
                className="pw-btn"
                disabled={actionsDisabled || !packetData || !packetAllowedActions.includes('loopback')}
                onClick={() => void handleEvidenceLandscapeDecision('loopback')}
              >
                退回补充检索
              </button>
              <button
                type="button"
                className="pw-btn"
                disabled={actionsDisabled || !packetData || !packetAllowedActions.includes('hold')}
                onClick={() => void handleEvidenceLandscapeDecision('hold')}
              >
                暂存搁置
              </button>
              {packetAllowedActions.includes('reject') && (
                <button
                  type="button"
                  className="pw-btn danger"
                  disabled={actionsDisabled || !packetData}
                  onClick={() => void handleEvidenceLandscapeDecision('reject')}
                >
                  拒绝当前方向
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* 3B. Gap Selection Checkpoint Gate (P1-5) */}
      {activeGate.gate_kind === 'gap_selection' && (
        <section className="pw-decision-surface" aria-label="研究需求确认">
          <div className="pw-decision-head">
            <div>
              <h4 className="pw-decision-title">研究需求确认（候选缺口池审阅）</h4>
              <p className="pw-decision-sub">
                {activeGate.summary} 此次仅确认值得深入的研究需要，不确认创新或机制效果。
              </p>
            </div>
            <span className="pw-status-chip warm">待确认</span>
          </div>

          <div className="pw-decision-section">
            {loadingPacket && <div className="pw-decision-sub">正在载入冻结候选需求池...</div>}

            {gapCandidateEntries.map((entry) => {
              const id = entry.need_candidate_ref.ref_id;
              const meta = gapCandidateMetaById.get(id);
              const draft: GapCandidateDraft = gapDrafts[id] ?? {
                disposition: '',
                rationale: '',
                rejectionReason: '',
                distinctAxes: [],
              };
              const hasValidateAdj = Boolean(meta?.adjudication_result_id && meta.final_decision === 'validate');
              return (
                <div className="pw-decision-section" key={id}>
                  <div className="pw-field-label">
                    {entry.candidate_need}
                    {' '}
                    <span className={`pw-status-chip ${entry.machine_viable ? 'green' : 'rejected'}`}>
                      {entry.machine_viable ? '可推进' : '存在前置阻断'}
                    </span>
                    {hasValidateAdj && <span className="pw-micro-tag">已具 validate 裁定</span>}
                  </div>
                  {entry.unmet_need_statement && (
                    <div className="pw-decision-sub">{entry.unmet_need_statement}</div>
                  )}

                  <select
                    className="pw-select"
                    value={draft.disposition}
                    onChange={(e) =>
                      updateGapDraft(id, (prev) => ({
                        ...prev,
                        disposition: e.target.value as GapCandidateDraft['disposition'],
                      }))
                    }
                  >
                    <option value="">-- 选择本候选处置（默认未选）--</option>
                    <option value="selected" disabled={!entry.machine_viable || !hasValidateAdj}>
                      选定进入问题形成（selected）
                    </option>
                    <option value="viable_alternative">保留为可行备选（viable_alternative）</option>
                    <option value="rejected">拒绝本候选（rejected）</option>
                  </select>

                  {draft.disposition === 'viable_alternative' && (
                    <div className="pw-action-row">
                      {TOPIC_SELECTION_GAP_DISTINCTNESS_AXES.map((axis) => {
                        const checked = draft.distinctAxes.includes(axis);
                        return (
                          <label className="pw-check-row" key={axis}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                updateGapDraft(id, (prev) => ({
                                  ...prev,
                                  distinctAxes: e.target.checked
                                    ? [...prev.distinctAxes, axis]
                                    : prev.distinctAxes.filter((item) => item !== axis),
                                }))
                              }
                            />
                            <span>{DISTINCTNESS_AXIS_LABELS[axis]}</span>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {draft.disposition === 'rejected' && (
                    <input
                      className="pw-input"
                      placeholder="填写明确拒绝原因（例如：先例已覆盖、伪缺口...）"
                      value={draft.rejectionReason}
                      onChange={(e) =>
                        updateGapDraft(id, (prev) => ({
                          ...prev,
                          rejectionReason: e.target.value,
                        }))
                      }
                    />
                  )}

                  <input
                    className="pw-input"
                    placeholder="填写该候选的审阅理由（必填，不预填）..."
                    value={draft.rationale}
                    onChange={(e) =>
                      updateGapDraft(id, (prev) => ({
                        ...prev,
                        rationale: e.target.value,
                      }))
                    }
                  />
                </div>
              );
            })}

            <label className="pw-check-row">
              <input
                type="checkbox"
                checked={gapPriorArtReviewed}
                onChange={(e) => setGapPriorArtReviewed(e.target.checked)}
              />
              <span>已审阅直接先例压力与现有最强替代方案</span>
            </label>
            <label className="pw-check-row">
              <input
                type="checkbox"
                checked={gapDisconfirmingReviewed}
                onChange={(e) => setGapDisconfirmingReviewed(e.target.checked)}
              />
              <span>已审阅反证与失败条件证据</span>
            </label>

            {selectedGapCandidateMeta && selectedGapCandidateMeta.required_human_checks.length > 0 && (
              <div className="pw-decision-section">
                <div className="pw-field-label">所选候选必需人工核验项</div>
                {selectedGapCandidateMeta.required_human_checks.map((checkId) => (
                  <label className="pw-check-row" key={checkId}>
                    <input
                      type="checkbox"
                      checked={Boolean(gapRequiredChecks[checkId])}
                      onChange={(e) =>
                        setGapRequiredChecks((prev) => ({ ...prev, [checkId]: e.target.checked }))
                      }
                    />
                    <span>已核验：{checkId}</span>
                  </label>
                ))}
              </div>
            )}

            {gapHasArenaAdvisory && (
              <div className="pw-decision-callout warm">
                <div className="pw-field-label">Arena 候选比较参考建议（需显式表态后推进）</div>
                <select
                  className="pw-select"
                  value={gapArenaResponse}
                  onChange={(e) => setGapArenaResponse(e.target.value as '' | 'follow' | 'override')}
                >
                  <option value="">-- 选择对参考建议的响应（默认未选）--</option>
                  <option value="follow">采纳参考建议（follow）</option>
                  <option value="override">覆写参考建议并保留我方选择（override）</option>
                </select>
                <input
                  className="pw-input"
                  placeholder="说明采纳或覆写参考建议的理由（可选，留空沿用决定理由）..."
                  value={gapArenaRationale}
                  onChange={(e) => setGapArenaRationale(e.target.value)}
                />
              </div>
            )}

            <div className="pw-field">
              <label className="pw-field-label" htmlFor="gap-rationale">决定理由（必填，不预填）</label>
              <textarea
                id="gap-rationale"
                className="pw-textarea"
                placeholder="说明你的机会审查范围、最强先例、剩余关键问题及下一步检查..."
                value={decisionRationale}
                onChange={(e) => setDecisionRationale(e.target.value)}
              />
            </div>

            {packetData && !packetAllowedActions.includes('advance') && (
              <div className="pw-decision-callout warm">
                <div>
                  当前候选池审阅包禁止直接推进
                  {packetBlockingObjections.length > 0
                    ? `（存在 ${packetBlockingObjections.length} 条未关闭阻断异议：${packetBlockingObjections.map((o) => o.summary).join('；')}）`
                    : '（请先处理前置阻断或退回上游）'}
                  。
                </div>
                {packetBlockingObjections
                  .filter((obj) => obj.target_snapshot_hash !== packetData.target_snapshot_hash)
                  .map((obj) => (
                    <div className="pw-action-row" key={obj.research_objection_id}>
                      <button
                        type="button"
                        className="pw-btn"
                        disabled={actionsDisabled}
                        onClick={() => void handleResolveGapBlockingObjection(obj)}
                      >
                        核验修订并解除异议：{obj.summary}
                      </button>
                    </div>
                  ))}
              </div>
            )}

            <div className="pw-action-row">
              <button
                type="button"
                className="pw-btn primary"
                disabled={actionsDisabled || !packetData || !packetAllowedActions.includes('advance')}
                onClick={() => void handleGapConfirm()}
              >
                确认选定研究需求并推进
              </button>
            </div>

            <details className="pw-decision-section">
              <summary className="pw-field-label">若暂不推进，记录阻断异议并退回上游</summary>
              <div className="pw-field">
                <label className="pw-field-label" htmlFor="gap-obj-target">退回目标</label>
                <select
                  id="gap-obj-target"
                  className="pw-select"
                  value={gapObjectionLoopback}
                  onChange={(e) =>
                    setGapObjectionLoopback(e.target.value as 'evidence_landscape' | 'gap_selection')
                  }
                >
                  <option value="evidence_landscape">退回证据版图补充检索</option>
                  <option value="gap_selection">退回重生成候选研究需求</option>
                </select>
              </div>
              <div className="pw-field">
                <label className="pw-field-label" htmlFor="gap-obj-summary">异议摘要</label>
                <input
                  id="gap-obj-summary"
                  className="pw-input"
                  placeholder="简要说明阻断推进的关键缺陷..."
                  value={gapObjectionSummary}
                  onChange={(e) => setGapObjectionSummary(e.target.value)}
                />
              </div>
              <div className="pw-action-row">
                <button
                  type="button"
                  className="pw-btn danger"
                  disabled={actionsDisabled || !packetData}
                  onClick={() => void handleGapBlockingObjection()}
                >
                  记录阻断异议并退回
                </button>
              </div>
            </details>

            {packetData && (
              <details className="pw-hash-details">
                <summary>展开 64 位冻结候选池哈希</summary>
                <div>候选池快照哈希：<code>{packetData.target_snapshot_hash}</code></div>
              </details>
            )}
          </div>
        </section>
      )}

      {/* 3C. N2 Research Constraint Profile Gate (P1-2) */}
      {activeGate.gate_kind === 'n2_constraints' && (
        <section className="pw-decision-surface" aria-label="研究约束画像">
          <div className="pw-decision-head">
            <div>
              <h4 className="pw-decision-title">研究约束画像确认</h4>
              <p className="pw-decision-sub">{activeGate.summary}</p>
            </div>
            <span className="pw-status-chip warm">待确认</span>
          </div>
          <div className="pw-decision-section">
            <div className="pw-field">
              <label className="pw-field-label" htmlFor="n2-comm">目标学术社区 / 会议方向（必填）</label>
              <input
                id="n2-comm"
                className="pw-input"
                placeholder="例如：ACL / EMNLP 信息检索与长文本推理"
                value={n2TargetCommunity}
                onChange={(e) => setN2TargetCommunity(e.target.value)}
              />
            </div>
            <div className="pw-field">
              <label className="pw-field-label" htmlFor="n2-ceiling">可主张上限（claim_ceiling，必填）</label>
              <input
                id="n2-ceiling"
                className="pw-input"
                placeholder="例如：在受控多跳检索基准上的条件性精度与鲁棒性改进，不外推至通用推理"
                value={n2ClaimCeiling}
                onChange={(e) => setN2ClaimCeiling(e.target.value)}
              />
            </div>
            <div className="pw-field">
              <label className="pw-field-label" htmlFor="n2-venue">目标投稿层级（可选）</label>
              <input
                id="n2-venue"
                className="pw-input"
                placeholder="例如：top_conference / workshop / journal"
                value={n2VenueClass}
                onChange={(e) => setN2VenueClass(e.target.value)}
              />
            </div>
            <div className="pw-field">
              <label className="pw-field-label" htmlFor="n2-res">算力与资源约束（每行一条，可选）</label>
              <textarea
                id="n2-res"
                className="pw-textarea"
                placeholder="例如：单机 2×A100 80GB，实验预算不超过 48 GPU 小时..."
                value={n2ResourceConstraintsText}
                onChange={(e) => setN2ResourceConstraintsText(e.target.value)}
              />
            </div>
            <div className="pw-field">
              <label className="pw-field-label" htmlFor="n2-method">方法与评测约束（每行一条，可选）</label>
              <textarea
                id="n2-method"
                className="pw-textarea"
                placeholder="例如：需保留公开基准可复现基线..."
                value={n2MethodConstraintsText}
                onChange={(e) => setN2MethodConstraintsText(e.target.value)}
              />
            </div>
            <div className="pw-field">
              <label className="pw-field-label" htmlFor="n2-notes">补充约束备注（可选）</label>
              <textarea
                id="n2-notes"
                className="pw-textarea"
                placeholder="说明不可接受的风险、时间边界或其他约束..."
                value={n2HumanNotes}
                onChange={(e) => setN2HumanNotes(e.target.value)}
              />
            </div>
            <div className="pw-action-row">
              <button
                type="button"
                className="pw-btn primary"
                disabled={actionsDisabled || !activeGate.intake_snapshot_id}
                onClick={() => void handleN2Submit()}
              >
                保存研究约束并继续
              </button>
            </div>
          </div>
        </section>
      )}

      {/* 3D. N5 Research Slice Selection Gate (P1-3) */}
      {activeGate.gate_kind === 'n5_slice_selection' && (
        <section className="pw-decision-surface" aria-label="研究切片选择">
          <div className="pw-decision-head">
            <div>
              <h4 className="pw-decision-title">研究切片方向选择</h4>
              <p className="pw-decision-sub">{activeGate.summary}</p>
            </div>
            <span className="pw-status-chip warm">待确认</span>
          </div>
          <div className="pw-decision-section">
            {sliceOptions.length === 0 ? (
              <div className="pw-decision-sub">正在加载候选研究切片...</div>
            ) : (
              sliceOptions.map((opt) => {
                const ineligible = isSliceOptionIneligible(opt.status);
                const statusBadgeLabel =
                  opt.status === 'blocked'
                    ? '已阻断（不可选）'
                    : opt.status === 'deferred'
                      ? '已延后（不可选）'
                      : opt.status === 'rejected'
                        ? '已拒绝（不可选）'
                        : opt.status === 'recommended'
                          ? '推荐'
                          : null;
                return (
                  <label className="pw-check-row" key={opt.option_id}>
                    <input
                      type="radio"
                      name="n5-slice-choice"
                      disabled={actionsDisabled || ineligible}
                      checked={!ineligible && selectedSliceId === opt.option_id}
                      onChange={() => {
                        if (!ineligible) setSelectedSliceId(opt.option_id);
                      }}
                    />
                    <span>
                      <strong>{opt.label}</strong>
                      {statusBadgeLabel && (
                        <>
                          {' '}
                          <span className={ineligible ? 'pw-status-chip warm' : 'pw-status-chip'}>
                            {statusBadgeLabel}
                          </span>
                        </>
                      )}
                      {opt.summary ? ` — ${opt.summary}` : ''}
                    </span>
                  </label>
                );
              })
            )}

            <div className="pw-field">
              <label className="pw-field-label" htmlFor="n5-loopback-target">
                如要求补充候选，回退目标阶段
              </label>
              <select
                id="n5-loopback-target"
                className="pw-select"
                value="plan_research_slice_run"
                onChange={() => setN5LoopbackTarget('plan_research_slice_run')}
              >
                <option value="plan_research_slice_run">重规划研究切片生成（补充新候选方向）</option>
              </select>
            </div>

            <textarea
              className="pw-textarea"
              placeholder="填写你的选择依据，或说明为何需要补充更多候选方向（必填，不预填）..."
              value={decisionRationale}
              onChange={(e) => setDecisionRationale(e.target.value)}
            />
            <div className="pw-action-row">
              <button
                type="button"
                className="pw-btn primary"
                disabled={actionsDisabled}
                onClick={() => void handleN5Decision('select')}
              >
                选定该方向并继续
              </button>
              <button
                type="button"
                className="pw-btn"
                disabled={actionsDisabled}
                onClick={() => void handleN5Decision('request_more_options')}
              >
                要求补充候选方向
              </button>
              <button
                type="button"
                className="pw-btn"
                disabled={actionsDisabled}
                onClick={() => void handleN5Decision('park')}
              >
                暂存搁置
              </button>
              <button
                type="button"
                className="pw-btn danger"
                disabled={actionsDisabled}
                onClick={() => void handleN5Decision('reject')}
              >
                拒绝全部方向
              </button>
            </div>
          </div>
        </section>
      )}

      {/* 3E. N7 Question Contract Checkpoint Gate (P1-4) */}
      {activeGate.gate_kind === 'n7_question_contract' && (
        <section className="pw-decision-surface" aria-label="研究问题与探索契约确认">
          <div className="pw-decision-head">
            <div>
              <h4 className="pw-decision-title">探索问题契约确认</h4>
              <p className="pw-decision-sub">
                仅审阅当前冻结问题契约（尚未得出效果或新颖性结论），不授出任何实验费用权限。
              </p>
            </div>
            <span className="pw-status-chip warm">待确认</span>
          </div>

          {n7NeedsRematerialize ? (
            <div className="pw-decision-section">
              <div className="pw-decision-callout warm">
                当前检查点属于旧版快照或待配对状态，须先生成新版审阅包后再就新哈希完成逐项核验。
              </div>
              <div className="pw-action-row">
                <button
                  type="button"
                  className="pw-btn primary"
                  disabled={actionsDisabled}
                  onClick={async () => {
                    if (!activeGate.checkpoint_id) {
                      setError('缺少待重物化的 N7 检查点 ID。');
                      return;
                    }
                    setBusy(true);
                    setError(null);
                    try {
                      await paperWorkspaceApi.rematerializeN7Checkpoint(workspace.id, {
                        expected_checkpoint_id: activeGate.checkpoint_id,
                        expected_target_snapshot_hash:
                          activeGate.checkpoint_snapshot_hash
                          ?? packetData?.target_snapshot_hash
                          ?? null,
                        expected_workflow_run_id: activeGate.workflow_run_id,
                      });
                      await onRefreshAll();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : String(err));
                      await onRefreshAll().catch(() => {});
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  重新生成新版审阅包
                </button>
              </div>
            </div>
          ) : (
            <>
              <details className="pw-decision-section" open>
                <summary className="pw-field-label">
                  契约逐项核验与开放依赖处置（推进前必选 · 7 项独立核验）
                </summary>

                {loadingPacket && <div className="pw-decision-sub">正在载入冻结问题契约审阅包...</div>}

                {(n7SemanticBasis || n7AnswerabilityPlan) && (
                  <div className="pw-n7-evidence">
                    {n7SemanticBasis && (
                      <div className="pw-n7-evidence-group">
                        <div className="pw-n7-evidence-heading">冻结问题契约与评测路径</div>
                        <div className="pw-n7-evidence-lead">
                          {String(
                            n7SemanticBasis.main_question
                              ?? '请对照下方冻结问题契约与反证条件逐项核验。',
                          )}
                        </div>
                        <div className="pw-n7-meta-row">
                          {typeof n7SemanticBasis.question_type === 'string' && n7SemanticBasis.question_type && (
                            <span className="pw-micro-tag">问题类型：{n7SemanticBasis.question_type}</span>
                          )}
                          {typeof n7SemanticBasis.contribution_hypothesis === 'string'
                            && n7SemanticBasis.contribution_hypothesis && (
                              <span className="pw-micro-tag">贡献假设：{n7SemanticBasis.contribution_hypothesis}</span>
                            )}
                          {typeof n7SemanticBasis.target_community === 'string' && n7SemanticBasis.target_community && (
                            <span className="pw-micro-tag">目标社区：{n7SemanticBasis.target_community}</span>
                          )}
                          {typeof n7SemanticBasis.target_setting === 'string' && n7SemanticBasis.target_setting && (
                            <span className="pw-micro-tag">目标场景：{n7SemanticBasis.target_setting}</span>
                          )}
                        </div>
                        {typeof n7SemanticBasis.evaluation_route === 'string' && n7SemanticBasis.evaluation_route && (
                          <div className="pw-decision-sub">评测路径：{n7SemanticBasis.evaluation_route}</div>
                        )}
                      </div>
                    )}

                    {n7QuestionFrame && (
                      <div className="pw-n7-evidence-group">
                        <div className="pw-n7-evidence-heading">核心关系与可检验框架</div>
                        <dl className="pw-n7-dl">
                          {typeof n7QuestionFrame.object_scope === 'string' && n7QuestionFrame.object_scope && (
                            <div className="pw-n7-dl-row">
                              <dt>研究对象</dt>
                              <dd>{n7QuestionFrame.object_scope}</dd>
                            </div>
                          )}
                          {typeof n7QuestionFrame.task_scope === 'string' && n7QuestionFrame.task_scope && (
                            <div className="pw-n7-dl-row">
                              <dt>任务范围</dt>
                              <dd>{n7QuestionFrame.task_scope}</dd>
                            </div>
                          )}
                          {typeof n7QuestionFrame.intervention_or_approach === 'string'
                            && n7QuestionFrame.intervention_or_approach && (
                              <div className="pw-n7-dl-row">
                                <dt>干预/机制</dt>
                                <dd>{n7QuestionFrame.intervention_or_approach}</dd>
                              </div>
                            )}
                          {typeof n7QuestionFrame.comparison_baseline === 'string'
                            && n7QuestionFrame.comparison_baseline && (
                              <div className="pw-n7-dl-row">
                                <dt>对照基线</dt>
                                <dd>{n7QuestionFrame.comparison_baseline}</dd>
                              </div>
                            )}
                          {typeof n7QuestionFrame.observable_outcome === 'string'
                            && n7QuestionFrame.observable_outcome && (
                              <div className="pw-n7-dl-row">
                                <dt>可观测结果</dt>
                                <dd>{n7QuestionFrame.observable_outcome}</dd>
                              </div>
                            )}
                        </dl>
                      </div>
                    )}

                    {n7AnswerabilityPlan && (
                      <div className="pw-n7-evidence-group">
                        <div className="pw-n7-evidence-heading">
                          操作化代理与可答复性方案
                          {typeof n7AnswerabilityPlan.answerability_verdict === 'string'
                            && n7AnswerabilityPlan.answerability_verdict && (
                              <span className="pw-micro-tag">{n7AnswerabilityPlan.answerability_verdict}</span>
                            )}
                        </div>
                        <dl className="pw-n7-dl">
                          {typeof n7AnswerabilityPlan.evaluation_setting === 'string'
                            && n7AnswerabilityPlan.evaluation_setting && (
                              <div className="pw-n7-dl-row">
                                <dt>评测环境</dt>
                                <dd>{n7AnswerabilityPlan.evaluation_setting}</dd>
                              </div>
                            )}
                          {asStringList(n7AnswerabilityPlan.metrics).length > 0 && (
                            <div className="pw-n7-dl-row">
                              <dt>核心指标</dt>
                              <dd>{asStringList(n7AnswerabilityPlan.metrics).join('；')}</dd>
                            </div>
                          )}
                          {asStringList(n7AnswerabilityPlan.datasets_or_resources).length > 0 && (
                            <div className="pw-n7-dl-row">
                              <dt>数据/资源</dt>
                              <dd>{asStringList(n7AnswerabilityPlan.datasets_or_resources).join('；')}</dd>
                            </div>
                          )}
                          {asStringList(n7AnswerabilityPlan.baselines).length > 0 && (
                            <div className="pw-n7-dl-row">
                              <dt>对比基线</dt>
                              <dd>{asStringList(n7AnswerabilityPlan.baselines).join('；')}</dd>
                            </div>
                          )}
                          {asStringList(n7AnswerabilityPlan.ablations_or_comparisons).length > 0 && (
                            <div className="pw-n7-dl-row">
                              <dt>消融/对照</dt>
                              <dd>{asStringList(n7AnswerabilityPlan.ablations_or_comparisons).join('；')}</dd>
                            </div>
                          )}
                        </dl>
                      </div>
                    )}

                    {n7Assumptions.length > 0 && (
                      <div className="pw-n7-evidence-group">
                        <div className="pw-n7-evidence-heading">关键假设与混杂因素（{n7Assumptions.length}）</div>
                        <ul className="pw-n7-list">
                          {n7Assumptions.map((assumption, idx) => (
                            <li key={String(assumption.topic_question_assumption_ref_id ?? idx)}>
                              <span className="pw-micro-tag">
                                {String(assumption.assumption_type ?? 'assumption')} · 风险 {String(assumption.risk_level ?? 'unknown')}
                              </span>
                              {' '}
                              {String(assumption.statement)}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {(n7Falsifications.length > 0
                      || asStringList(n7SemanticBasis?.stop_reopen_conditions).length > 0) && (
                      <div className="pw-n7-evidence-group">
                        <div className="pw-n7-evidence-heading">反证条件与中止/重开条件</div>
                        {n7Falsifications.length > 0 && (
                          <ul className="pw-n7-list">
                            {n7Falsifications.map((cond, idx) => (
                              <li key={String(cond.topic_question_falsification_condition_id ?? idx)}>
                                <span className="pw-micro-tag">
                                  {String(cond.severity ?? 'hard')} · {String(cond.condition_type ?? 'falsification')}
                                </span>
                                {' '}
                                {String(cond.statement)}
                                {typeof cond.expected_action === 'string' && cond.expected_action && (
                                  <span className="pw-decision-sub">（触发动作：{cond.expected_action}）</span>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                        {asStringList(n7SemanticBasis?.stop_reopen_conditions).length > 0 && (
                          <div className="pw-decision-sub">
                            中止/重开条件：{asStringList(n7SemanticBasis?.stop_reopen_conditions).join('；')}
                          </div>
                        )}
                      </div>
                    )}

                    {(n7Boundaries.length > 0
                      || asStringList(n7SemanticBasis?.allowed_refinements).length > 0) && (
                      <div className="pw-n7-evidence-group">
                        <div className="pw-n7-evidence-heading">边界约束、主张上限与允许细化</div>
                        {n7Boundaries.length > 0 && (
                          <ul className="pw-n7-list">
                            {n7Boundaries.map((boundary, idx) => (
                              <li key={String(boundary.topic_question_boundary_ref_id ?? idx)}>
                                <span className="pw-micro-tag">{String(boundary.boundary_kind ?? 'boundary')}</span>
                                {' '}
                                {typeof boundary.question_part === 'string' && boundary.question_part
                                  ? `${boundary.question_part}：`
                                  : ''}
                                {String(boundary.note ?? '')}
                              </li>
                            ))}
                          </ul>
                        )}
                        {asStringList(n7SemanticBasis?.allowed_refinements).length > 0 && (
                          <div className="pw-decision-sub">
                            允许细化范围：{asStringList(n7SemanticBasis?.allowed_refinements).join('；')}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {N7_REVIEW_CHECK_ITEMS.map((item) => (
                  <label className="pw-check-row" key={item.key}>
                    <input
                      type="checkbox"
                      checked={Boolean(n7Checks[item.key])}
                      onChange={(e) =>
                        setN7Checks((prev) => ({ ...prev, [item.key]: e.target.checked }))
                      }
                    />
                    <span>{item.label}</span>
                  </label>
                ))}

                {n7Dependencies.map((dep) => {
                  const draft = depDrafts[dep.id] ?? {
                    disposition: '',
                    rationale: '',
                    bindings: [{ pairKey: '', completionEvidence: '' }],
                  };
                  return (
                    <div className="pw-decision-section" key={dep.id}>
                      <div className="pw-field-label">
                        <span className="pw-micro-tag">{dep.source_field}</span> {dep.exact_text}
                      </div>
                      <select
                        className="pw-select"
                        value={draft.disposition}
                        onChange={(e) =>
                          updateDepDraft(dep.id, (prev) => ({
                            ...prev,
                            disposition: e.target.value as DependencyDraft['disposition'],
                          }))
                        }
                      >
                        <option value="">-- 请选择处置方式（默认未选）--</option>
                        <option value="deferred_spec">绑定后续必查核验义务</option>
                        <option value="research_unknown">作为待探索未知项继续研究</option>
                        <option value="unresolved">暂未解决（暂缓推进）</option>
                      </select>

                      <input
                        className="pw-input"
                        placeholder="填写该项处置理由（不预填）..."
                        value={draft.rationale}
                        onChange={(e) =>
                          updateDepDraft(dep.id, (prev) => ({
                            ...prev,
                            rationale: e.target.value,
                          }))
                        }
                      />

                      {draft.disposition === 'deferred_spec' && (
                        <>
                          {draft.bindings.map((binding, bIdx) => (
                            <div className="pw-field-row" key={bIdx}>
                              <select
                                className="pw-select"
                                value={binding.pairKey}
                                onChange={(e) =>
                                  updateDepDraft(dep.id, (prev) => {
                                    const next = [...prev.bindings];
                                    next[bIdx] = { ...next[bIdx], pairKey: e.target.value };
                                    return { ...prev, bindings: next };
                                  })
                                }
                              >
                                <option value="">-- 选择合法 (D1–D7, 动作) 组合 --</option>
                                {ALL_LEGAL_DEFERRED_PAIRS.map((pair) => (
                                  <option key={pair.key} value={pair.key}>
                                    {pair.label}
                                  </option>
                                ))}
                              </select>
                              <input
                                className="pw-input"
                                placeholder="预期核验证据描述..."
                                value={binding.completionEvidence}
                                onChange={(e) =>
                                  updateDepDraft(dep.id, (prev) => {
                                    const next = [...prev.bindings];
                                    next[bIdx] = {
                                      ...next[bIdx],
                                      completionEvidence: e.target.value,
                                    };
                                    return { ...prev, bindings: next };
                                  })
                                }
                              />
                            </div>
                          ))}
                          <button
                            type="button"
                            className="pw-btn"
                            onClick={() =>
                              updateDepDraft(dep.id, (prev) => ({
                                ...prev,
                                bindings: [...prev.bindings, { pairKey: '', completionEvidence: '' }],
                              }))
                            }
                          >
                            ＋ 为本项添加另一条义务绑定
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}

                <div className="pw-field">
                  <label className="pw-field-label" htmlFor="n7-review-notes">
                    审阅备注（可选，每行一条，留空则不附备注）
                  </label>
                  <textarea
                    id="n7-review-notes"
                    className="pw-textarea"
                    placeholder="可选补充备注..."
                    value={reviewNotesText}
                    onChange={(e) => setReviewNotesText(e.target.value)}
                  />
                </div>
              </details>

              <div className="pw-decision-section">
                <div className="pw-field">
                  <label className="pw-field-label" htmlFor="n7-loopback-target">
                    如选择回退，目标阶段
                  </label>
                  <select
                    id="n7-loopback-target"
                    className="pw-select"
                    value={n7LoopbackTarget}
                    onChange={(e) =>
                      setN7LoopbackTarget(
                        e.target.value as
                          | 'question_contract'
                          | 'research_slice'
                          | 'validated_need'
                          | 'evidence_map'
                          | 'search_plan',
                      )
                    }
                  >
                    <option value="question_contract">重拟当前问题契约（question_contract）</option>
                    <option value="research_slice">回退研究切片选择（research_slice）</option>
                    <option value="validated_need">回退研究需求确认（validated_need）</option>
                    <option value="evidence_map">回退证据版图（evidence_map）</option>
                    <option value="search_plan">回退检索计划（search_plan）</option>
                  </select>
                </div>

                <div className="pw-field">
                  <label className="pw-field-label" htmlFor="n7-rationale">
                    决定理由（必填，不预填）
                  </label>
                  <textarea
                    id="n7-rationale"
                    className="pw-textarea"
                    placeholder="请写下你接受、回退、搁置或拒绝当前问题契约的研究判断依据..."
                    value={decisionRationale}
                    onChange={(e) => setDecisionRationale(e.target.value)}
                  />
                </div>

                {packetData && (
                  <details className="pw-hash-details">
                    <summary>展开 64 位冻结快照哈希</summary>
                    <div>问题契约快照哈希：<code>{packetData.target_snapshot_hash}</code></div>
                  </details>
                )}

                {packetData && !packetAllowedActions.includes('advance') && (
                  <div className="pw-decision-callout warm">
                    当前问题契约审阅包暂不允许推进
                    {packetBlockingObjections.length > 0
                      ? `（存在 ${packetBlockingObjections.length} 条未关闭阻断异议：${packetBlockingObjections.map((o) => o.summary).join('；')}）`
                      : '（策略门控要求回退、搁置或拒绝）'}
                    。
                  </div>
                )}

                <div className="pw-action-row">
                  <button
                    type="button"
                    className="pw-btn primary"
                    disabled={actionsDisabled || !packetData || !packetAllowedActions.includes('advance')}
                    onClick={() => void handleN7Decision('advance')}
                  >
                    接受当前契约并继续
                  </button>
                  <button
                    type="button"
                    className="pw-btn"
                    disabled={actionsDisabled || !packetData || !packetAllowedActions.includes('loopback')}
                    onClick={() => void handleN7Decision('loopback')}
                  >
                    记录回退决定
                  </button>
                  <button
                    type="button"
                    className="pw-btn"
                    disabled={actionsDisabled || !packetData || !packetAllowedActions.includes('hold')}
                    onClick={() => void handleN7Decision('hold')}
                  >
                    暂存搁置
                  </button>
                  <button
                    type="button"
                    className="pw-btn danger"
                    disabled={actionsDisabled || !packetData || !packetAllowedActions.includes('reject')}
                    onClick={() => void handleN7Decision('reject')}
                  >
                    拒绝当前问题
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {/* 3E-2. N9 -> N7 Human Question Refinement Gate (R8-P1-3) */}
      {activeGate.gate_kind === 'n9_refine_question' && (
        <section className="pw-decision-surface" aria-label="问题契约人工修订（N9→N7）">
          <div className="pw-decision-head">
            <div>
              <h4 className="pw-decision-title">问题契约人工修订（N9→N7）</h4>
              <p className="pw-decision-sub">{activeGate.summary}</p>
            </div>
            <span className="pw-status-chip warm">待人工修订</span>
          </div>

          <div className="pw-decision-section">
            <div className="pw-field">
              <label className="pw-field-label" htmlFor="n9-refinement-rationale">
                修订说明（必填）
              </label>
              <textarea
                id="n9-refinement-rationale"
                className="pw-textarea"
                rows={2}
                placeholder="请说明为何按 N9 价值处置意见调整问题契约..."
                value={decisionRationale}
                onChange={(e) => setDecisionRationale(e.target.value)}
              />
            </div>

            <div className="pw-field">
              <label className="pw-field-label" htmlFor="n9-refine-main-question">
                修订主问题（选填）
              </label>
              <textarea
                id="n9-refine-main-question"
                className="pw-textarea"
                rows={2}
                placeholder="如需调整主研究问题，请填写更新后的问题表述"
                value={n9RefineMainQuestion}
                onChange={(e) => setN9RefineMainQuestion(e.target.value)}
              />
            </div>

            <div className="pw-field">
              <label className="pw-field-label" htmlFor="n9-refine-expected-claim">
                修订预期主张（选填）
              </label>
              <textarea
                id="n9-refine-expected-claim"
                className="pw-textarea"
                rows={2}
                placeholder="如需收敛预期主张，请填写更新后的主张表述"
                value={n9RefineExpectedClaim}
                onChange={(e) => setN9RefineExpectedClaim(e.target.value)}
              />
            </div>

            <div className="pw-field">
              <label className="pw-field-label" htmlFor="n9-refine-eval-setting">
                修订评测设置（选填）
              </label>
              <input
                id="n9-refine-eval-setting"
                className="pw-input"
                type="text"
                placeholder="例如：固定覆盖率下的受控对照评测"
                value={n9RefineEvalSetting}
                onChange={(e) => setN9RefineEvalSetting(e.target.value)}
              />
            </div>

            <div className="pw-field">
              <label className="pw-field-label" htmlFor="n9-refine-metrics">
                修订指标列表（每行或逗号分隔，选填）
              </label>
              <textarea
                id="n9-refine-metrics"
                className="pw-textarea"
                rows={2}
                placeholder="每行一项评测指标"
                value={n9RefineMetricsText}
                onChange={(e) => setN9RefineMetricsText(e.target.value)}
              />
            </div>

            <div className="pw-field">
              <label className="pw-field-label" htmlFor="n9-refine-baselines">
                修订基线列表（每行或逗号分隔，选填）
              </label>
              <textarea
                id="n9-refine-baselines"
                className="pw-textarea"
                rows={2}
                placeholder="每行一项对照基线"
                value={n9RefineBaselinesText}
                onChange={(e) => setN9RefineBaselinesText(e.target.value)}
              />
            </div>

            <div className="pw-field">
              <label className="pw-field-label" htmlFor="n9-refine-risk-notes">
                补充风险说明（每行或逗号分隔，选填）
              </label>
              <textarea
                id="n9-refine-risk-notes"
                className="pw-textarea"
                rows={2}
                placeholder="每行一条补充风险或边界备注"
                value={n9RefineRiskNotesText}
                onChange={(e) => setN9RefineRiskNotesText(e.target.value)}
              />
            </div>

            <div className="pw-action-row">
              <button
                type="button"
                className="pw-btn primary"
                disabled={actionsDisabled}
                onClick={() => void handleSubmitN9Refinement()}
              >
                提交人工修订至 N7
              </button>
            </div>
          </div>
        </section>
      )}

      {/* 3F. V1c Human Promotion Decision Gate (P1-5 + R8-P2-2 retryable bridge publish) */}
      {activeGate.gate_kind === 'promotion' && (
        <section className="pw-decision-surface" aria-label="立项晋升决定">
          <div className="pw-decision-head">
            <div>
              <h4 className="pw-decision-title">
                {activeGate.existing_promotion_decision_id ? '完成立项桥接发布' : '立项晋升决定'}
              </h4>
              <p className="pw-decision-sub">
                {activeGate.summary}
                {promotionGateCheck && !activeGate.existing_promotion_decision_id && (
                  <>
                    {' '}门控结论：<strong>{promotionGateCheck.disposition}</strong>
                    （{promotionGateCheck.promote_allowed ? '允许立项晋升' : '当前存在门控阻断，仅允许非晋升处置'}）
                  </>
                )}
              </p>
            </div>
            <span
              className={`pw-status-chip ${
                activeGate.existing_promotion_decision_id || promoteAllowed ? 'warm' : 'rejected'
              }`}
            >
              {activeGate.existing_promotion_decision_id
                ? '待发布桥接'
                : promoteAllowed
                  ? '待立项决定'
                  : '门控受阻'}
            </span>
          </div>

          {activeGate.existing_promotion_decision_id ? (
            <div className="pw-decision-section">
              <div className="pw-decision-callout warm">
                立项晋升决定已持久化，当前工作区尚未完成晋升桥接发布与原地绑定。点击下方按钮可幂等发布或复查既有桥接并绑定到当前工作区。
              </div>
              <div className="pw-action-row">
                <button
                  type="button"
                  className="pw-btn primary"
                  disabled={actionsDisabled}
                  onClick={() => void handleRetryPublishPromotionBridge()}
                >
                  发布晋升桥接并绑定工作区
                </button>
              </div>
            </div>
          ) : (
            <div className="pw-decision-section">
            {loadingPacket && <div className="pw-decision-sub">正在载入立项门控检查结果...</div>}

            {promotionGateCheck && promotionGateCheck.blockers.length > 0 && (
              <div className="pw-decision-callout danger">
                <strong>门控阻断项（{promotionGateCheck.blockers.length}）：</strong>
                {promotionGateCheck.blockers.map((b) => b.message).join('；')}
              </div>
            )}

            <div className="pw-field">
              <label className="pw-field-label" htmlFor="promo-decision">
                立项决定类型（必填，默认未选）
              </label>
              <select
                id="promo-decision"
                className="pw-select"
                value={promoDecision}
                onChange={(e) =>
                  setPromoDecision(e.target.value as '' | TopicSelectionHumanPromotionDecisionKind)
                }
              >
                <option value="">-- 请选择立项或退回决定 --</option>
                {PROMOTION_DECISION_OPTIONS.map((opt) => (
                  <option
                    key={opt.value}
                    value={opt.value}
                    disabled={opt.requiresPromoteAllowed && !promoteAllowed}
                  >
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {promoDecision === 'promote_with_conditions' && (
              <div className="pw-decision-section">
                <div className="pw-field-label">附条件立项冻结条款（必填）</div>
                <div className="pw-field-row">
                  <div className="pw-field pw-field-grow-1">
                    <label className="pw-field-label" htmlFor="promo-cond-code">条件编号</label>
                    <input
                      id="promo-cond-code"
                      className="pw-input"
                      placeholder="例如：COND_BASELINE_VERIFY"
                      value={promoConditionCode}
                      onChange={(e) => setPromoConditionCode(e.target.value)}
                    />
                  </div>
                  <div className="pw-field pw-field-grow-1">
                    <label className="pw-field-label" htmlFor="promo-act-code">行动编号</label>
                    <input
                      id="promo-act-code"
                      className="pw-input"
                      placeholder="例如：VERIFY_STRONG_BASELINE"
                      value={promoConditionActionCode}
                      onChange={(e) => setPromoConditionActionCode(e.target.value)}
                    />
                  </div>
                </div>
                <div className="pw-field">
                  <label className="pw-field-label" htmlFor="promo-act-reason">必查行动说明</label>
                  <input
                    id="promo-act-reason"
                    className="pw-input"
                    placeholder="说明立项进入论文实施后首要核验的行动内容..."
                    value={promoConditionActionReason}
                    onChange={(e) => setPromoConditionActionReason(e.target.value)}
                  />
                </div>
                <div className="pw-field">
                  <label className="pw-field-label" htmlFor="promo-obligations">
                    前期核验义务（每行一条，必填）
                  </label>
                  <textarea
                    id="promo-obligations"
                    className="pw-textarea"
                    placeholder="例如：在全量实验前完成最强对比基线的同口径复现..."
                    value={promoConditionObligationsText}
                    onChange={(e) => setPromoConditionObligationsText(e.target.value)}
                  />
                </div>
                <div className="pw-field">
                  <label className="pw-field-label" htmlFor="promo-verif-note">核验备注（可选）</label>
                  <input
                    id="promo-verif-note"
                    className="pw-input"
                    placeholder="可选补充验收标准..."
                    value={promoConditionVerificationNote}
                    onChange={(e) => setPromoConditionVerificationNote(e.target.value)}
                  />
                </div>
              </div>
            )}

            {promoDecision && PROMOTION_REVISION_CONFIG[promoDecision] && (
              <div className="pw-decision-section">
                <div className="pw-field-label">
                  退回修订必查行动（{(promotionGateCheck?.required_actions?.length ?? 0) === 0 ? '必填' : '可选覆盖门控默认行动'}）
                </div>
                <div className="pw-field">
                  <label className="pw-field-label" htmlFor="promo-rev-act-code">
                    行动编号（可选，留空自动使用 {PROMOTION_REVISION_CONFIG[promoDecision]!.default_action_code}）
                  </label>
                  <input
                    id="promo-rev-act-code"
                    className="pw-input"
                    placeholder={PROMOTION_REVISION_CONFIG[promoDecision]!.default_action_code}
                    value={promoRevisionActionCode}
                    onChange={(e) => setPromoRevisionActionCode(e.target.value)}
                  />
                </div>
                <div className="pw-field">
                  <label className="pw-field-label" htmlFor="promo-rev-act-reason">
                    退回修订具体要求（{(promotionGateCheck?.required_actions?.length ?? 0) === 0 ? '必填，不预填' : '可选'}）
                  </label>
                  <textarea
                    id="promo-rev-act-reason"
                    className="pw-textarea"
                    placeholder={PROMOTION_REVISION_CONFIG[promoDecision]!.placeholder_reason}
                    value={promoRevisionActionReason}
                    onChange={(e) => setPromoRevisionActionReason(e.target.value)}
                  />
                </div>
              </div>
            )}

            <div className="pw-field">
              <label className="pw-field-label" htmlFor="promo-rationale">决定理由（必填，不预填）</label>
              <textarea
                id="promo-rationale"
                className="pw-textarea"
                placeholder="写下你的立项批准、附条件要求、回退或放弃依据..."
                value={decisionRationale}
                onChange={(e) => setDecisionRationale(e.target.value)}
              />
            </div>

            {(promotionGateCheck?.promotion_input_snapshot_hash || activeGate.promotion_input_snapshot_hash) && (
              <details className="pw-hash-details">
                <summary>展开 64 位立项快照哈希</summary>
                <div>
                  立项输入快照哈希：
                  <code>
                    {promotionGateCheck?.promotion_input_snapshot_hash
                      ?? activeGate.promotion_input_snapshot_hash}
                  </code>
                </div>
              </details>
            )}

            <div className="pw-action-row">
              <button
                type="button"
                className="pw-btn primary"
                disabled={actionsDisabled || !promoDecision}
                onClick={() => void handlePromotionSubmit()}
              >
                提交立项决定
              </button>
            </div>
          </div>
          )}
        </section>
      )}
    </>
  );
}
