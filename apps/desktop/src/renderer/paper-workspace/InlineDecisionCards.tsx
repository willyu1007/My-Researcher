import { useEffect, useMemo, useState } from 'react';
import {
  N7_DEFERRED_ACTION_POLICIES,
  type N7DeferredAction,
  type N7DeferredCategory,
} from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';
import type {
  PaperWorkspaceActiveGateSummary,
  PaperWorkspaceCommandLedgerRecord,
  PaperWorkspacePendingProposalRecord,
  PaperWorkspaceRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import { paperWorkspaceApi } from './paper-workspace-api';

const N7_REVIEW_CHECK_ITEMS = [
  { key: 'question_statement_reviewed', label: '核验主研究问题陈述与具体研究切口一致' },
  { key: 'semantic_basis_reviewed', label: '核验问题语义依据与核心概念边界清晰' },
  { key: 'answerability_plan_reviewed', label: '核验可回答性计划与操作化评测指标可行' },
  { key: 'falsification_conditions_reviewed', label: '核验反证条件明确且具备可证伪性' },
  { key: 'evidence_alignment_reviewed', label: '核验现有支撑与挑战证据引用真实对应' },
  { key: 'claim_ceiling_reviewed', label: '核验当前主张上限与外推边界无过度声明' },
  { key: 'deferred_obligations_reviewed', label: '核验全部开放依赖、已知缺口及延后核验义务绑定' },
] as const;

type DeferredBindingDraft = {
  pairKey: string;
  completionEvidence: string;
};

type DependencyDraft = {
  disposition: '' | 'deferred_spec' | 'research_unknown' | 'unresolved';
  rationale: string;
  bindings: DeferredBindingDraft[];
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

export interface InlineDecisionCardsProps {
  workspace: PaperWorkspaceRecord;
  activeGate: PaperWorkspaceActiveGateSummary;
  pendingProposals: PaperWorkspacePendingProposalRecord[];
  ambiguousCommands: PaperWorkspaceCommandLedgerRecord[];
  onRefreshAll: () => Promise<void>;
}

export function InlineDecisionCards({
  workspace,
  activeGate,
  pendingProposals,
  ambiguousCommands,
  onRefreshAll,
}: InlineDecisionCardsProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejectRationaleByProposal, setRejectRationaleByProposal] = useState<Record<string, string>>({});
  const [reconcileRationale, setReconcileRationale] = useState('');
  const [reconcileDisposition, setReconcileDisposition] = useState<
    'mark_completed' | 'mark_failed_recoverable' | 'supersede'
  >('mark_failed_recoverable');

  // Checkpoint packet & form state (STRICTLY unprefilled defaults per D10)
  const [packetData, setPacketData] = useState<Record<string, unknown> | null>(null);
  const [sliceOptions, setSliceOptions] = useState<Array<Record<string, unknown>>>([]);
  const [selectedSliceId, setSelectedSliceId] = useState('');
  const [decisionRationale, setDecisionRationale] = useState('');
  const [reviewNotesText, setReviewNotesText] = useState('');
  const [evChecks, setEvChecks] = useState<[boolean, boolean, boolean]>([false, false, false]);
  const [n7Checks, setN7Checks] = useState<Record<string, boolean>>({});
  const [depDrafts, setDepDrafts] = useState<Record<string, DependencyDraft>>({});
  const [n2TargetCommunity, setN2TargetCommunity] = useState('');
  const [n2BudgetNote, setN2BudgetNote] = useState('');

  useEffect(() => {
    setError(null);
    setPacketData(null);
    setSliceOptions([]);
    setSelectedSliceId('');
    setDecisionRationale('');
    setReviewNotesText('');
    setEvChecks([false, false, false]);
    setN7Checks({});
    setDepDrafts({});

    if (
      activeGate.checkpoint_id
      && (activeGate.gate_kind === 'evidence_landscape'
        || activeGate.gate_kind === 'gap_selection'
        || activeGate.gate_kind === 'n7_question_contract')
    ) {
      void paperWorkspaceApi
        .getCheckpointPacket(activeGate.checkpoint_id)
        .then((res) => setPacketData(res))
        .catch(() => setPacketData(null));
    }

    if (activeGate.gate_kind === 'n5_slice_selection' && activeGate.option_set_id) {
      void paperWorkspaceApi
        .listResearchSliceOptions(activeGate.option_set_id)
        .then((res) => setSliceOptions(res.items ?? []))
        .catch(() => setSliceOptions([]));
    }
  }, [activeGate.gate_kind, activeGate.checkpoint_id, activeGate.option_set_id]);

  const n7Dependencies = useMemo(() => {
    const payload =
      packetData && typeof packetData.packet_payload === 'object' && packetData.packet_payload
        ? (packetData.packet_payload as Record<string, unknown>)
        : {};
    const fields = ['open_dependencies', 'known_gaps', 'dependency_risks'] as const;
    const out: Array<{ id: string; field: string; text: string }> = [];
    for (const field of fields) {
      const list = payload[field];
      if (Array.isArray(list)) {
        list.forEach((item, index) => {
          const text = typeof item === 'string' ? item : JSON.stringify(item);
          out.push({ id: `${field}:${index}`, field, text });
        });
      }
    }
    return out;
  }, [packetData]);

  const n7PacketPayload =
    packetData && typeof packetData.packet_payload === 'object' && packetData.packet_payload
      ? (packetData.packet_payload as Record<string, unknown>)
      : null;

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

  const handleApproveProposal = async (proposal: PaperWorkspacePendingProposalRecord) => {
    setBusy(true);
    setError(null);
    try {
      await paperWorkspaceApi.approveProposal(workspace.id, proposal.id, {});
      await onRefreshAll();
    } catch (err) {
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

  const handleN7Decision = async (action: 'advance' | 'loopback' | 'hold' | 'reject') => {
    if (!activeGate.checkpoint_id) return;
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
          setError(`请为「${dep.text.slice(0, 32)}」选择处置方式并填写理由。`);
          return;
        }
      }
    }

    setBusy(true);
    setError(null);
    try {
      const notes = reviewNotesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      await paperWorkspaceApi.submitCheckpointDecision(activeGate.checkpoint_id, {
        decision: action,
        rationale: decisionRationale.trim(),
        actor: { actor_type: 'human', actor_id: 'desktop_researcher' },
        review_payload: {
          review_kind: 'question_contract',
          review_version: 'topic-selection-question-review@v2',
          review_notes: notes,
          checklist: Object.fromEntries(
            N7_REVIEW_CHECK_ITEMS.map((item) => [item.key, Boolean(n7Checks[item.key])]),
          ),
          dependency_dispositions: n7Dependencies.map((dep) => {
            const draft = depDrafts[dep.id];
            return {
              item_id: dep.id,
              disposition: draft?.disposition ?? 'unresolved',
              rationale: draft?.rationale?.trim() ?? '',
              bindings:
                draft?.disposition === 'deferred_spec'
                  ? draft.bindings
                      .filter((b) => b.pairKey.includes('::'))
                      .map((b) => {
                        const [category, actionName] = b.pairKey.split('::');
                        return {
                          category,
                          action: actionName,
                          completion_evidence_description: b.completionEvidence.trim(),
                        };
                      })
                  : [],
            };
          }),
        },
      });
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleEvidenceLandscapeDecision = async (action: 'advance' | 'loopback' | 'hold') => {
    if (!activeGate.checkpoint_id) return;
    if (!decisionRationale.trim()) {
      setError('请填写证据局限说明与决定理由。');
      return;
    }
    if (action === 'advance' && !evChecks.every(Boolean)) {
      setError('推进前请完成全部 3 项证据版图审阅核验。');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await paperWorkspaceApi.submitCheckpointDecision(activeGate.checkpoint_id, {
        decision: action,
        rationale: decisionRationale.trim(),
        actor: { actor_type: 'human', actor_id: 'desktop_researcher' },
        review_payload: {
          review_kind: 'evidence_landscape',
          coverage_reviewed: evChecks[0],
          conflicts_reviewed: evChecks[1],
          limitations_reviewed: evChecks[2],
          limitations: decisionRationale.trim(),
        },
      });
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleN5Decision = async (
    decision: 'select' | 'request_more_options' | 'park' | 'reject',
  ) => {
    if (!activeGate.option_set_id) return;
    if (!decisionRationale.trim()) {
      setError('请填写研究切片选择或回退/搁置/拒绝理由。');
      return;
    }
    if (decision === 'select' && !selectedSliceId) {
      setError('请先选定一条候选研究切片。');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await paperWorkspaceApi.submitN5SliceSelection({
        research_slice_option_set_id: activeGate.option_set_id,
        workflow_run_id: activeGate.workflow_run_id ?? undefined,
        decision,
        selected_option_id: decision === 'select' ? selectedSliceId : null,
        selection_rationale: decisionRationale.trim(),
        loopback_target: decision === 'request_more_options' ? 'N4' : null,
        loopback_reason_code:
          decision === 'request_more_options' ? 'HUMAN_REQUESTED_MORE_SLICE_OPTIONS' : null,
        actor: { actor_type: 'human', actor_id: 'desktop_researcher' },
      });
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleN2Submit = async () => {
    if (!n2TargetCommunity.trim() || !n2BudgetNote.trim()) {
      setError('请填写目标学术社区与资源约束说明。');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await paperWorkspaceApi.submitN2Constraints({
        title_card_id: workspace.title_card_id,
        workflow_run_id: activeGate.workflow_run_id ?? undefined,
        target_community: n2TargetCommunity.trim(),
        budget_and_resource_notes: n2BudgetNote.trim(),
        actor: { actor_type: 'human', actor_id: 'desktop_researcher' },
      });
      await onRefreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {error && <div className="pw-decision-callout danger">{error}</div>}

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
                disabled={busy}
                onClick={() => void handleReconcileAmbiguous(cmd)}
              >
                提交和解决定
              </button>
            </div>
          </div>
        </section>
      ))}

      {/* 2. Pending operator proposals (e.g. workspace_write_confirm) */}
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
                disabled={busy}
                onClick={() => void handleApproveProposal(proposal)}
              >
                确认并执行
              </button>
              <button
                type="button"
                className="pw-btn danger"
                disabled={busy}
                onClick={() => void handleRejectProposal(proposal)}
              >
                拒绝该提案
              </button>
            </div>
          </div>
        </section>
      ))}

      {/* 3. Native Topic Selection Human Gate Cards */}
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
            {[
              '已复核核心文献覆盖范围与检索来源',
              '已审阅支撑与反例证据之间的主要分歧',
              '已明确当前证据版图的局限与后续需补充范围',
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
            <textarea
              className="pw-textarea"
              placeholder="请填写对当前证据局限的判断与决定理由（不预填）..."
              value={decisionRationale}
              onChange={(e) => setDecisionRationale(e.target.value)}
            />
            <div className="pw-action-row">
              <button
                type="button"
                className="pw-btn primary"
                disabled={busy || !activeGate.allowed_actions.includes('advance')}
                onClick={() => void handleEvidenceLandscapeDecision('advance')}
              >
                确认证据版图并继续
              </button>
              <button
                type="button"
                className="pw-btn"
                disabled={busy}
                onClick={() => void handleEvidenceLandscapeDecision('loopback')}
              >
                退回补充检索
              </button>
              <button
                type="button"
                className="pw-btn"
                disabled={busy}
                onClick={() => void handleEvidenceLandscapeDecision('hold')}
              >
                暂存搁置
              </button>
            </div>
          </div>
        </section>
      )}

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
              <label className="pw-field-label" htmlFor="n2-comm">目标学术社区 / 会议方向</label>
              <input
                id="n2-comm"
                className="pw-input"
                placeholder="例如：ACL / EMNLP 信息检索与长文本推理"
                value={n2TargetCommunity}
                onChange={(e) => setN2TargetCommunity(e.target.value)}
              />
            </div>
            <div className="pw-field">
              <label className="pw-field-label" htmlFor="n2-budget">算力、周期与评测约束说明</label>
              <textarea
                id="n2-budget"
                className="pw-textarea"
                placeholder="说明可用硬件、预期实验预算上限与不可接受的风险..."
                value={n2BudgetNote}
                onChange={(e) => setN2BudgetNote(e.target.value)}
              />
            </div>
            <div className="pw-action-row">
              <button
                type="button"
                className="pw-btn primary"
                disabled={busy}
                onClick={() => void handleN2Submit()}
              >
                保存研究约束并继续
              </button>
            </div>
          </div>
        </section>
      )}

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
                const id = String(opt.research_slice_option_id ?? '');
                const label = String(opt.title ?? opt.option_key ?? id);
                return (
                  <label className="pw-check-row" key={id}>
                    <input
                      type="radio"
                      name="n5-slice-choice"
                      checked={selectedSliceId === id}
                      onChange={() => setSelectedSliceId(id)}
                    />
                    <span>{label}</span>
                  </label>
                );
              })
            )}
            <textarea
              className="pw-textarea"
              placeholder="填写你的选择依据，或说明为何需要补充更多候选方向..."
              value={decisionRationale}
              onChange={(e) => setDecisionRationale(e.target.value)}
            />
            <div className="pw-action-row">
              <button
                type="button"
                className="pw-btn primary"
                disabled={busy}
                onClick={() => void handleN5Decision('select')}
              >
                选定该方向并继续
              </button>
              <button
                type="button"
                className="pw-btn"
                disabled={busy}
                onClick={() => void handleN5Decision('request_more_options')}
              >
                要求补充候选方向
              </button>
              <button
                type="button"
                className="pw-btn"
                disabled={busy}
                onClick={() => void handleN5Decision('park')}
              >
                暂存搁置
              </button>
              <button
                type="button"
                className="pw-btn danger"
                disabled={busy}
                onClick={() => void handleN5Decision('reject')}
              >
                拒绝全部方向
              </button>
            </div>
          </div>
        </section>
      )}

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

          {activeGate.requires_rematerialize ? (
            <div className="pw-decision-section">
              <div className="pw-decision-callout warm">
                当前检查点属于旧版快照，须先生成新版审阅包后再就新哈希完成逐项核验。
              </div>
              <div className="pw-action-row">
                <button
                  type="button"
                  className="pw-btn primary"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError(null);
                    try {
                      await paperWorkspaceApi.rematerializeN7Checkpoint(workspace.id);
                      await onRefreshAll();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : String(err));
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

                {n7PacketPayload && (
                  <div className="pw-decision-callout">
                    <strong>冻结语义依据与可回答性边界：</strong>
                    {String(
                      n7PacketPayload.main_question
                        ?? n7PacketPayload.semantic_basis
                        ?? '请对照下方冻结问题契约与反证条件逐项核验。',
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
                      <div className="pw-field-label">{dep.text}</div>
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

                <div className="pw-action-row">
                  <button
                    type="button"
                    className="pw-btn primary"
                    disabled={busy || !activeGate.allowed_actions.includes('advance')}
                    onClick={() => void handleN7Decision('advance')}
                  >
                    接受当前契约并继续
                  </button>
                  <button
                    type="button"
                    className="pw-btn"
                    disabled={busy || !activeGate.allowed_actions.includes('loopback')}
                    onClick={() => void handleN7Decision('loopback')}
                  >
                    记录回退决定
                  </button>
                  <button
                    type="button"
                    className="pw-btn"
                    disabled={busy || !activeGate.allowed_actions.includes('hold')}
                    onClick={() => void handleN7Decision('hold')}
                  >
                    暂存搁置
                  </button>
                  <button
                    type="button"
                    className="pw-btn danger"
                    disabled={busy || !activeGate.allowed_actions.includes('reject')}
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
    </>
  );
}
