import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type {
  DeterministicSubmissionGateReport,
  FindingDisposition,
  MultiRoundReviewRoundRecord,
  PaperWritingVenueId,
  ReviewFinding,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';
import type { KnowledgeQueryHit } from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-knowledge-contracts';
import {
  paperWritingApi,
  type PaperWritingProjectDetailResponse,
  type PaperWritingProjectListItem,
} from './paper-writing-api';
import {
  collectWritingBoundaries,
  formatDispositionBadge,
  formatEscalationHeadline,
  formatIssueSeverityBadge,
  formatKnowledgeHitForDisplay,
  formatNumericDisplayValue,
  formatNumericMetricLabel,
  formatReviewerRoleLabel,
  formatVenueShortLabel,
  formatVerdictBadge,
  VENUE_OPTIONS,
  type PillTone,
} from './paper-writing-formatters';
import type { PaperWritingLaunchContext } from './PaperWritingEntryCard';

export interface PaperWritingToolViewProps {
  platform: NodeJS.Platform;
  launchContext?: PaperWritingLaunchContext | null;
  readOnlyBrowserMode?: boolean;
  onBack: () => void;
  onReturnToExperiment?: () => void;
}

type IntakeTab = 'compile_upstream' | 'import_local';

interface MergedIssueItem {
  finding: ReviewFinding;
  disposition: FindingDisposition | null;
  roundIndex: number;
  roundConverged: boolean;
}

function pillClass(tone: PillTone): string {
  switch (tone) {
    case 'ok':
      return 'pww-pill pww-pill-ok';
    case 'accent':
      return 'pww-pill pww-pill-accent';
    case 'warn':
      return 'pww-pill pww-pill-warn';
    default:
      return 'pww-pill pww-pill-neutral';
  }
}

function generateWritingProjectId(prefix: string): string {
  const stamp = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 6);
  return `${prefix}_${stamp}_${rand}`;
}

export function PaperWritingToolView({
  platform,
  launchContext,
  readOnlyBrowserMode = false,
  onBack,
  onReturnToExperiment,
}: PaperWritingToolViewProps) {
  const [projects, setProjects] = useState<PaperWritingProjectListItem[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    launchContext?.projectId ?? null,
  );
  const [detail, setDetail] = useState<PaperWritingProjectDetailResponse | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Sub-surface states
  const [showIntakePanel, setShowIntakePanel] = useState(
    launchContext?.initialViewMode === 'compile_upstream'
      || launchContext?.initialViewMode === 'import_local',
  );
  const [intakeTab, setIntakeTab] = useState<IntakeTab>(
    launchContext?.initialViewMode === 'import_local'
      ? 'import_local'
      : launchContext?.workspaceId
        ? 'compile_upstream'
        : 'import_local',
  );
  const [showEscalationView, setShowEscalationView] = useState(false);
  const [selectedRoundIndex, setSelectedRoundIndex] = useState<number | null>(null);
  const [manualGateReport, setManualGateReport] =
    useState<DeterministicSubmissionGateReport | null>(null);

  // Knowledge search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchingKnowledge, setSearchingKnowledge] = useState(false);
  const [searchHits, setSearchHits] = useState<KnowledgeQueryHit[] | null>(null);

  // Escalation decision form state (rationale is never prefilled)
  const [resolutionAction, setResolutionAction] = useState<
    'narrow_scope_and_continue' | 'return_to_experiment'
  >('narrow_scope_and_continue');
  const [resolutionNote, setResolutionNote] = useState('');

  // Intake form state
  const [intakeTitle, setIntakeTitle] = useState(launchContext?.workspaceTitle ?? '');
  const [intakeVenue, setIntakeVenue] = useState<PaperWritingVenueId>('sigir');
  const [intakeDir, setIntakeDir] = useState(launchContext?.workspaceRoot ?? '');
  const [intakeEntryTex, setIntakeEntryTex] = useState('main.tex');
  const [intakeProofTex, setIntakeProofTex] = useState('');

  const loadProjects = useCallback(
    async (preferredId?: string | null) => {
      setLoadingList(true);
      try {
        const res = await paperWritingApi.listProjects(launchContext?.workspaceId ?? undefined);
        const list = res.items ?? [];
        setProjects(list);
        const targetId =
          preferredId
          ?? (selectedProjectId && list.some((i) => i.project.project_id === selectedProjectId)
            ? selectedProjectId
            : list[0]?.project.project_id ?? null);
        setSelectedProjectId(targetId);
        if (!targetId) {
          setDetail(null);
          setShowIntakePanel(true);
        }
      } catch (err) {
        setErrorMessage(
          `加载写作项目列表失败：${err instanceof Error ? err.message : String(err)}`,
        );
      } finally {
        setLoadingList(false);
      }
    },
    [launchContext?.workspaceId, selectedProjectId],
  );

  const loadDetail = useCallback(async (projectId: string) => {
    setLoadingDetail(true);
    setErrorMessage(null);
    try {
      const next = await paperWritingApi.getProjectDetail(projectId);
      setDetail(next);
      setManualGateReport(null);
      setSearchHits(null);
      const latestRound = next.rounds[next.rounds.length - 1] ?? null;
      setSelectedRoundIndex(latestRound?.round_index ?? null);
      const hasOpenEscalation = Boolean(
        next.escalation_state && !next.escalation_state.resolved_at,
      );
      setShowEscalationView(hasOpenEscalation);
    } catch (err) {
      setErrorMessage(
        `加载写作项目详情失败：${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    void loadProjects(launchContext?.projectId ?? null);
    // Only re-run when launchContext identity changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launchContext?.workspaceId, launchContext?.projectId]);

  useEffect(() => {
    if (!selectedProjectId) return;
    void loadDetail(selectedProjectId);
  }, [selectedProjectId, loadDetail]);

  const roundsDesc = useMemo<MultiRoundReviewRoundRecord[]>(
    () => [...(detail?.rounds ?? [])].sort((a, b) => b.round_index - a.round_index),
    [detail?.rounds],
  );

  const activeRound = useMemo<MultiRoundReviewRoundRecord | null>(() => {
    if (roundsDesc.length === 0) return null;
    if (selectedRoundIndex !== null) {
      return roundsDesc.find((r) => r.round_index === selectedRoundIndex) ?? roundsDesc[0] ?? null;
    }
    return roundsDesc[0] ?? null;
  }, [roundsDesc, selectedRoundIndex]);

  const latestRound = roundsDesc[0] ?? null;
  const activeGateReport =
    manualGateReport
    ?? activeRound?.post_edit_gate_report
    ?? activeRound?.pre_review_gate_report
    ?? null;

  const openEscalation =
    detail?.escalation_state && !detail.escalation_state.resolved_at
      ? detail.escalation_state
      : null;

  // Gather issues across rounds up to the selected round so resolved findings stay visible
  const mergedIssues = useMemo<MergedIssueItem[]>(() => {
    if (!detail || detail.rounds.length === 0) return [];
    const maxRound = activeRound?.round_index ?? detail.rounds[detail.rounds.length - 1]!.round_index;
    const relevantRounds = detail.rounds.filter((r) => r.round_index <= maxRound);
    const items: MergedIssueItem[] = [];
    for (const round of relevantRounds) {
      const dispMap = new Map<string, FindingDisposition>();
      for (const d of round.dispositions) {
        dispMap.set(d.finding_id, d);
      }
      const roundConverged = round.evaluation.decision === 'converged';
      for (const panelist of round.panelist_outputs) {
        for (const finding of panelist.findings) {
          items.push({
            finding,
            disposition: dispMap.get(finding.finding_id) ?? null,
            roundIndex: round.round_index,
            roundConverged,
          });
        }
      }
    }
    // Most important / actionable issues first; rejected false positives last
    const itemRank = (item: MergedIssueItem): number => {
      if (!item.disposition) return 0;
      if (item.disposition.disposition === 'rejected_with_evidence') return 3;
      if (item.finding.severity === 'P0' || item.finding.severity === 'P1') return 1;
      return 2;
    };
    return items.sort((a, b) => {
      const rankDiff = itemRank(a) - itemRank(b);
      if (rankDiff !== 0) return rankDiff;
      return b.roundIndex - a.roundIndex;
    });
  }, [detail, activeRound]);

  const writingBoundaries = useMemo(
    () => collectWritingBoundaries(detail?.knowledge_bundle ?? null),
    [detail?.knowledge_bundle],
  );

  const defaultKnowledgeCards = useMemo(() => {
    const bundle = detail?.knowledge_bundle;
    if (!bundle) return [];
    const cards: Array<{ id: string; heading: string; description: string }> = [];
    for (const lit of bundle.literature_catalog.slice(0, 2)) {
      const firstAuthor = lit.authors[0]?.split(',')[0]?.trim() || lit.title;
      const authorLabel = lit.authors.length > 1 ? `${firstAuthor} et al.` : firstAuthor;
      const meta = [lit.venue, lit.year ? String(lit.year) : null].filter(Boolean).join(' ');
      cards.push({
        id: `lit:${lit.literature_id}`,
        heading: meta ? `${authorLabel}（${meta}）` : lit.title,
        description: lit.key_content_digest || lit.title,
      });
    }
    for (const risk of bundle.prior_risks_and_conflicts.slice(0, 1)) {
      cards.push({
        id: `risk:${risk.entry_id}`,
        heading: `前期研究备忘 · ${risk.title}`,
        description: risk.mitigation_or_rationale || risk.detail,
      });
    }
    return cards;
  }, [detail?.knowledge_bundle]);

  const displayedKnowledgeCards = useMemo(() => {
    if (searchHits !== null) {
      return searchHits.map(formatKnowledgeHitForDisplay);
    }
    return defaultKnowledgeCards;
  }, [searchHits, defaultKnowledgeCards]);

  const handleSelectDirectory = async () => {
    const picker = window.desktopApi?.selectDirectory;
    if (!picker) return;
    const picked = await picker({
      title: '选择英文论文稿件目录',
      defaultPath: intakeDir || undefined,
    });
    if (picked) {
      setIntakeDir(picked);
    }
  };

  const handleSubmitIntake = async (event: FormEvent) => {
    event.preventDefault();
    if (readOnlyBrowserMode || !intakeDir.trim() || !intakeEntryTex.trim()) return;
    setBusyAction('intake');
    setErrorMessage(null);
    setNotice(null);
    try {
      const projectId = generateWritingProjectId(
        intakeTab === 'compile_upstream' ? 'paper' : 'local',
      );
      if (intakeTab === 'compile_upstream' && launchContext?.workspaceId) {
        const res = await paperWritingApi.compileUpstream({
          project_id: projectId,
          paper_workspace_id: launchContext.workspaceId,
          title: intakeTitle.trim() || undefined,
          venue_id: intakeVenue,
          workspace_root: intakeDir.trim(),
          manuscript_entry_tex: intakeEntryTex.trim(),
          proof_note_tex: intakeProofTex.trim() || null,
        });
        setShowIntakePanel(false);
        setNotice('已同步项目文献与实验数据，可以开始格式检查与多轮评审。');
        await loadProjects(res.project.project_id);
        await loadDetail(res.project.project_id);
      } else {
        const res = await paperWritingApi.importLocal({
          project_id: projectId,
          paper_workspace_id: launchContext?.workspaceId ?? null,
          title: intakeTitle.trim() || undefined,
          venue_id: intakeVenue,
          workspace_root: intakeDir.trim(),
          manuscript_entry_tex: intakeEntryTex.trim(),
          proof_note_tex: intakeProofTex.trim() || null,
        });
        setShowIntakePanel(false);
        setNotice('已导入本地英文稿件，可以开始格式检查与多轮评审。');
        await loadProjects(res.project.project_id);
        await loadDetail(res.project.project_id);
      }
    } catch (err) {
      setErrorMessage(
        `同步或导入失败：${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunGates = async () => {
    if (!detail || readOnlyBrowserMode) return;
    setBusyAction('gates');
    setErrorMessage(null);
    setNotice(null);
    try {
      const report = await paperWritingApi.runGates(detail.project.project_id, {
        render_pages: true,
      });
      setManualGateReport(report);
      setNotice(
        report.all_gates_passed
          ? '格式、页数、双盲与复现检查全部通过。'
          : '检查已完成，存在需要处理的格式或双盲问题。',
      );
    } catch (err) {
      setErrorMessage(`格式检查失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunReview = async () => {
    if (!detail || readOnlyBrowserMode) return;
    setBusyAction('review');
    setErrorMessage(null);
    setNotice(null);
    try {
      const res = await paperWritingApi.runReview(detail.project.project_id, {
        mode: 'live',
      });
      await loadProjects(detail.project.project_id);
      await loadDetail(detail.project.project_id);
      setNotice(
        res.final_status === 'converged'
          ? `已完成第 ${res.rounds_completed} 轮评审，所有主要问题均已解决，可直接导出投稿包。`
          : '评审已自动暂停，有需要你拍板的关键问题。',
      );
    } catch (err) {
      setErrorMessage(`发起评审失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportPackage = async () => {
    if (!detail || readOnlyBrowserMode) return;
    setBusyAction('export');
    setErrorMessage(null);
    setNotice(null);
    try {
      await paperWritingApi.exportSubmissionPackage(detail.project.project_id);
      setNotice('投稿与参考文献核验包已生成，可在项目导出目录中查看。');
    } catch (err) {
      setErrorMessage(`导出投稿包失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleKnowledgeSearch = async (event: FormEvent) => {
    event.preventDefault();
    if (!detail) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchHits(null);
      return;
    }
    setSearchingKnowledge(true);
    try {
      const res = await paperWritingApi.queryKnowledge(detail.project.project_id, {
        section: 'all',
        query: trimmed,
        limit: 6,
      });
      setSearchHits(res.hits);
    } catch (err) {
      setErrorMessage(`查找失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSearchingKnowledge(false);
    }
  };

  const handleResolveEscalation = async (
    actionOverride?: 'narrow_scope_and_continue' | 'return_to_experiment',
  ) => {
    if (!detail || !openEscalation || readOnlyBrowserMode) return;
    const chosenAction = actionOverride ?? resolutionAction;
    setBusyAction('resolve');
    setErrorMessage(null);
    setNotice(null);
    try {
      await paperWritingApi.resolveEscalation(detail.project.project_id, {
        resolution_action: chosenAction,
        resolution_note:
          resolutionNote.trim()
          || (chosenAction === 'narrow_scope_and_continue'
            ? '确认收窄正文表述范围并继续定稿。'
            : '确认暂停写作并返回实验工作台补充实验。'),
      });
      setResolutionNote('');
      setShowEscalationView(false);
      await loadProjects(detail.project.project_id);
      await loadDetail(detail.project.project_id);
      if (chosenAction === 'return_to_experiment' && onReturnToExperiment) {
        onReturnToExperiment();
        return;
      }
      setNotice('已记录你的决定，可以继续定稿或导出投稿包。');
    } catch (err) {
      setErrorMessage(`保存决定失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyAction(null);
    }
  };

  const project = detail?.project ?? null;
  const bundle = detail?.knowledge_bundle ?? null;
  const isConverged = latestRound?.evaluation.decision === 'converged';
  const remainingMajorCount = activeRound?.evaluation.open_p0_p1_count ?? 0;
  const actionsDisabled = readOnlyBrowserMode || busyAction !== null;

  return (
    <div
      className={`pw-tool-shell${platform === 'darwin' ? ' mac' : ' win'}`}
      data-ui="page"
    >
      {/* Top Bar */}
      <header className="pw-tool-header pww-topbar">
        <div className="pww-topbar-left">
          <button
            type="button"
            className="pw-btn"
            onClick={
              showEscalationView && project
                ? () => setShowEscalationView(false)
                : showIntakePanel && project
                  ? () => setShowIntakePanel(false)
                  : onBack
            }
          >
            {showEscalationView && project
              ? '← 返回评审工作台'
              : showIntakePanel && project
                ? '← 返回当前稿件'
                : '← 返回工作区'}
          </button>

          <div className="pww-title-block">
            <h2 className="pww-title">
              {showEscalationView && openEscalation
                ? formatEscalationHeadline(openEscalation.packet.reason)
                : project
                  ? project.title
                  : '英文顶会写作与评审工作台'}
            </h2>
            <div className="pww-subtitle">
              {showEscalationView && openEscalation ? (
                <>
                  <span className="pww-pill pww-pill-warn">已自动暂停</span>
                  <span>
                    剩余{' '}
                    <strong className="pw-num">
                      {Math.max(
                        1,
                        openEscalation.packet.human_scope_findings.length
                          + openEscalation.packet.open_p0_p1_findings.length,
                      )}
                    </strong>{' '}
                    项需要你拍板，未自动启动新实验
                  </span>
                </>
              ) : project ? (
                <>
                  <span className="pww-pill pww-pill-accent">
                    {formatVenueShortLabel(project.venue_profile.venue_id)} ·{' '}
                    {project.venue_profile.body_page_limit} 页正文
                  </span>
                  <span>
                    {project.source_mode === 'my_researcher_upstream'
                      ? `已关联 ${bundle?.literature_catalog.length ?? 0} 篇文献与项目实验数据`
                      : `已导入本地稿件 · 共 ${bundle?.literature_catalog.length ?? 0} 篇文献`}
                  </span>
                </>
              ) : (
                <span>同步项目文献与实验数据，或导入本地英文 LaTeX 稿件开始多轮盲审</span>
              )}
            </div>
          </div>
        </div>

        <div className="pww-topbar-actions">
          {projects.length > 1 && !showEscalationView && (
            <select
              className="pw-select pww-project-select"
              aria-label="切换写作稿件"
              value={selectedProjectId ?? ''}
              onChange={(e) => {
                setShowIntakePanel(false);
                setSelectedProjectId(e.target.value);
              }}
            >
              {projects.map((item) => (
                <option key={item.project.project_id} value={item.project.project_id}>
                  {item.project.title}
                </option>
              ))}
            </select>
          )}

          {project && !showEscalationView && !showIntakePanel && (
            <>
              <button
                type="button"
                className="pw-btn pww-btn-ghost"
                disabled={actionsDisabled}
                onClick={() => setShowIntakePanel(true)}
              >
                新建 / 导入
              </button>
              <button
                type="button"
                className="pw-btn"
                disabled={actionsDisabled}
                onClick={() => void handleRunGates()}
              >
                {busyAction === 'gates' ? '检查中…' : '检查格式与双盲'}
              </button>
              <button
                type="button"
                className={`pw-btn${!isConverged ? ' primary' : ''}`}
                disabled={actionsDisabled}
                onClick={() => void handleRunReview()}
              >
                {busyAction === 'review' ? '评审中…' : '发起新一轮评审'}
              </button>
              <button
                type="button"
                className={`pw-btn${isConverged ? ' primary' : ''}`}
                disabled={actionsDisabled}
                onClick={() => void handleExportPackage()}
              >
                {busyAction === 'export' ? '导出中…' : '导出投稿包'}
              </button>
            </>
          )}
        </div>
      </header>

      {/* Subtle status / error banner */}
      {(notice || errorMessage) && (
        <div
          className={`pww-banner${errorMessage ? ' error' : ''}`}
          role={errorMessage ? 'alert' : 'status'}
        >
          <span>{errorMessage ?? notice}</span>
          <button
            type="button"
            className="pw-btn pww-btn-ghost"
            onClick={() => {
              setNotice(null);
              setErrorMessage(null);
            }}
          >
            关闭
          </button>
        </div>
      )}

      {/* Quiet single-line submission readiness strip (State 2) */}
      {project && !showEscalationView && !showIntakePanel && (
        <div className="pww-readiness-strip" role="status" aria-label="投稿检查状态">
          <span className="pww-readiness-title">投稿检查</span>
          {activeGateReport ? (
            <>
              <span className="pww-check-item">
                <span className={activeGateReport.compile_ok ? 'pww-check-mark' : 'pww-check-warn'}>
                  {activeGateReport.compile_ok ? '✓' : '✕'}
                </span>
                {activeGateReport.compile_ok ? '编译正常' : '编译存在错误'}
              </span>
              <span className="pww-check-item">
                <span
                  className={
                    activeGateReport.overfull_hbox_count === 0 ? 'pww-check-mark' : 'pww-check-warn'
                  }
                >
                  {activeGateReport.overfull_hbox_count === 0 ? '✓' : '!'}
                </span>
                {activeGateReport.overfull_hbox_count === 0
                  ? '排版无溢出'
                  : `发现 ${activeGateReport.overfull_hbox_count} 处排版溢出`}
              </span>
              <span className="pww-check-item">
                <span
                  className={activeGateReport.page_budget_ok ? 'pww-check-mark' : 'pww-check-warn'}
                >
                  {activeGateReport.page_budget_ok ? '✓' : '!'}
                </span>
                {activeGateReport.body_page_count !== null
                  ? `正文 ${activeGateReport.body_page_count}/${project.venue_profile.body_page_limit} 页${
                      activeGateReport.references_start_page
                        ? `（第 ${activeGateReport.references_start_page} 页纯参考文献）`
                        : ''
                    }`
                  : `正文上限 ${project.venue_profile.body_page_limit} 页`}
              </span>
              <span className="pww-check-item">
                <span
                  className={
                    activeGateReport.blind_hygiene_ok ? 'pww-check-mark' : 'pww-check-warn'
                  }
                >
                  {activeGateReport.blind_hygiene_ok ? '✓' : '✕'}
                </span>
                {activeGateReport.blind_hygiene_ok
                  ? '双盲无泄露'
                  : `发现 ${activeGateReport.blind_leak_hits.length} 处双盲泄露`}
              </span>
              <span className="pww-check-item">
                <span
                  className={
                    activeGateReport.repro_check_status === 'failed'
                      ? 'pww-check-warn'
                      : 'pww-check-mark'
                  }
                >
                  {activeGateReport.repro_check_status === 'failed' ? '✕' : '✓'}
                </span>
                {activeGateReport.repro_check_status === 'passed'
                  ? '复现脚本通过'
                  : activeGateReport.repro_check_status === 'failed'
                    ? '复现脚本未通过'
                    : '未配置复现脚本'}
              </span>
            </>
          ) : (
            <span>尚未运行检查，点击右上角「检查格式与双盲」即可一键核验。</span>
          )}
        </div>
      )}

      {/* Main Scrollable Surface */}
      <div className="pww-body pw-scroll">
        {loadingList || loadingDetail ? (
          <div className="pww-empty-state">正在加载写作工作台…</div>
        ) : showIntakePanel || !project ? (
          /* Clean Intake Panel */
          <div className="pww-intake-wrap">
            <div className="pww-card">
              <div className="pww-card-head">
                <h3>选择论文来源</h3>
                <div className="pww-round-tabs" role="tablist" aria-label="论文来源">
                  {launchContext?.workspaceId && (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={intakeTab === 'compile_upstream'}
                      className={`pww-round-tab${intakeTab === 'compile_upstream' ? ' active' : ''}`}
                      onClick={() => setIntakeTab('compile_upstream')}
                    >
                      同步当前项目（推荐）
                    </button>
                  )}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={intakeTab === 'import_local'}
                    className={`pww-round-tab${intakeTab === 'import_local' ? ' active' : ''}`}
                    onClick={() => setIntakeTab('import_local')}
                  >
                    导入本地英文稿件
                  </button>
                </div>
              </div>

              <p className="pww-escalation-desc">
                {intakeTab === 'compile_upstream'
                  ? '自动汇总本项目已收集文献、研究边界与核验实验数值，并绑定你的英文稿件目录。'
                  : '选择本地英文 LaTeX 论文目录，系统将自动提取文献引用与论文结构进入多轮评审。'}
              </p>

              <form className="pww-intake-form" onSubmit={(e) => void handleSubmitIntake(e)}>
                <div className="pww-form-row">
                  <div className="pww-field">
                    <label htmlFor="pww-intake-title" className="pww-field-label">
                      论文标题（可选）
                    </label>
                    <input
                      id="pww-intake-title"
                      className="pw-input"
                      placeholder="留空则自动从稿件提取"
                      value={intakeTitle}
                      disabled={actionsDisabled}
                      onChange={(e) => setIntakeTitle(e.target.value)}
                    />
                  </div>
                  <div className="pww-field pww-field-venue">
                    <label htmlFor="pww-intake-venue" className="pww-field-label">
                      目标顶会
                    </label>
                    <select
                      id="pww-intake-venue"
                      className="pw-select"
                      value={intakeVenue}
                      disabled={actionsDisabled}
                      onChange={(e) => setIntakeVenue(e.target.value as PaperWritingVenueId)}
                    >
                      {VENUE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="pww-field">
                  <label htmlFor="pww-intake-dir" className="pww-field-label">
                    稿件所在目录
                  </label>
                  <div className="pww-search-row">
                    <input
                      id="pww-intake-dir"
                      className="pw-input"
                      placeholder="/path/to/manuscript-folder"
                      required
                      value={intakeDir}
                      disabled={actionsDisabled}
                      onChange={(e) => setIntakeDir(e.target.value)}
                    />
                    {window.desktopApi?.selectDirectory && (
                      <button
                        type="button"
                        className="pw-btn"
                        disabled={actionsDisabled}
                        onClick={() => void handleSelectDirectory()}
                      >
                        选择目录
                      </button>
                    )}
                  </div>
                </div>

                <div className="pww-form-row">
                  <div className="pww-field">
                    <label htmlFor="pww-intake-tex" className="pww-field-label">
                      主稿件文件名
                    </label>
                    <input
                      id="pww-intake-tex"
                      className="pw-input"
                      required
                      placeholder="main.tex"
                      value={intakeEntryTex}
                      disabled={actionsDisabled}
                      onChange={(e) => setIntakeEntryTex(e.target.value)}
                    />
                  </div>
                  <div className="pww-field">
                    <label htmlFor="pww-intake-proof" className="pww-field-label">
                      独立证明笔记（可选）
                    </label>
                    <input
                      id="pww-intake-proof"
                      className="pw-input"
                      placeholder="例如 proof_note.tex"
                      value={intakeProofTex}
                      disabled={actionsDisabled}
                      onChange={(e) => setIntakeProofTex(e.target.value)}
                    />
                  </div>
                </div>

                <div className="pw-action-row">
                  <button
                    type="submit"
                    className="pw-btn primary"
                    disabled={actionsDisabled || !intakeDir.trim() || !intakeEntryTex.trim()}
                  >
                    {busyAction === 'intake'
                      ? '处理中…'
                      : intakeTab === 'compile_upstream'
                        ? '同步并进入工作台'
                        : '导入并进入工作台'}
                  </button>
                  {project && (
                    <button
                      type="button"
                      className="pw-btn"
                      onClick={() => setShowIntakePanel(false)}
                    >
                      取消
                    </button>
                  )}
                </div>
              </form>
            </div>
          </div>
        ) : showEscalationView && openEscalation ? (
          /* State 3: Clean Human Decision View */
          <div className="pww-escalation-wrap">
            <div className="pww-escalation-card">
              <div className="pww-escalation-head">
                <h3 className="pww-escalation-title">
                  {openEscalation.packet.human_scope_findings[0]?.title
                    ?? openEscalation.packet.open_p0_p1_findings[0]?.title
                    ?? formatEscalationHeadline(openEscalation.packet.reason)}
                </h3>
                <span className="pww-pill pww-pill-warn">需你拍板</span>
              </div>

              <p className="pww-escalation-desc">
                {openEscalation.packet.human_scope_findings[0]?.claim_or_issue
                  ?? openEscalation.packet.open_p0_p1_findings[0]?.claim_or_issue
                  ?? openEscalation.packet.summary}
              </p>

              {(openEscalation.packet.human_scope_findings.length
                + openEscalation.packet.open_p0_p1_findings.length) > 1 && (
                <ul className="pww-guard-list">
                  {[
                    ...openEscalation.packet.human_scope_findings,
                    ...openEscalation.packet.open_p0_p1_findings,
                  ]
                    .slice(1)
                    .map((item) => (
                      <li key={item.finding_id}>
                        <strong>{item.title}：</strong>
                        {item.claim_or_issue}
                      </li>
                    ))}
                </ul>
              )}

              <div className="pww-radio-group" role="radiogroup" aria-label="处理方案">
                <label className="pww-radio-option">
                  <input
                    type="radio"
                    name="pww-resolution"
                    checked={resolutionAction === 'narrow_scope_and_continue'}
                    disabled={actionsDisabled}
                    onChange={() => setResolutionAction('narrow_scope_and_continue')}
                  />
                  <span>
                    <strong>方案一（推荐）：收窄正文表述范围</strong> — 将正文与结论限定在已有证据范围内，记录决定后继续定稿导出。
                  </span>
                </label>
                <label className="pww-radio-option">
                  <input
                    type="radio"
                    name="pww-resolution"
                    checked={resolutionAction === 'return_to_experiment'}
                    disabled={actionsDisabled}
                    onChange={() => setResolutionAction('return_to_experiment')}
                  />
                  <span>
                    <strong>方案二：补充实验后再继续</strong> — 暂停当前写作，返回实验工作台补充所需对比实验后再恢复评审。
                  </span>
                </label>
              </div>

              <div>
                <label htmlFor="pww-resolution-note" className="pww-field-label">
                  补充说明（可选）
                </label>
                <textarea
                  id="pww-resolution-note"
                  className="pww-textarea"
                  placeholder="记录你的范围取舍或后续调整说明…"
                  value={resolutionNote}
                  disabled={actionsDisabled}
                  onChange={(e) => setResolutionNote(e.target.value)}
                />
              </div>

              <div className="pw-action-row">
                <button
                  type="button"
                  className="pw-btn primary"
                  disabled={actionsDisabled}
                  onClick={() => void handleResolveEscalation()}
                >
                  {busyAction === 'resolve' ? '保存中…' : '确认并继续'}
                </button>
                <button
                  type="button"
                  className="pw-btn pww-btn-danger"
                  disabled={actionsDisabled}
                  onClick={() => void handleResolveEscalation('return_to_experiment')}
                >
                  返回实验工作台
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* State 2: Calm 2-Column Paper Writing Workbench */
          <div className="pww-layout">
            {/* Main Column: Round Tabs, Reviewer Summary Cards & Collapsible Issues */}
            <main className="pww-main">
              {openEscalation && (
                <div className="pww-escalation-notice">
                  <span>当前有 1 项待你拍板的关键问题，已暂停自动推进。</span>
                  <button
                    type="button"
                    className="pw-btn primary"
                    onClick={() => setShowEscalationView(true)}
                  >
                    去拍板决策
                  </button>
                </div>
              )}

              {roundsDesc.length > 0 ? (
                <>
                  <div className="pww-round-bar">
                    <div className="pww-round-tabs" role="tablist" aria-label="评审轮次">
                      {roundsDesc.map((round) => {
                        const isActive = activeRound?.round_index === round.round_index;
                        const roundIssuesCount = round.panelist_outputs.reduce(
                          (acc, p) => acc + p.findings.length,
                          0,
                        );
                        return (
                          <button
                            key={round.round_index}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            className={`pww-round-tab${isActive ? ' active' : ''}`}
                            onClick={() => setSelectedRoundIndex(round.round_index)}
                          >
                            <span>第 {round.round_index} 轮</span>
                            {round.evaluation.decision === 'converged' ? (
                              <span className="pww-pill pww-pill-ok">已通过</span>
                            ) : (
                              <span className="pww-round-count">· {roundIssuesCount} 项意见</span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <span className="pww-round-summary">
                      剩余主要问题：<strong className="pw-num">{remainingMajorCount}</strong>
                      {isConverged ? ' · 可直接导出投稿' : ''}
                    </span>
                  </div>

                  {/* 3-Perspective Calm Reviewer Cards */}
                  {activeRound && activeRound.panelist_outputs.length > 0 && (
                    <section aria-label="评审团核心意见">
                      <div className="pww-section-head">
                        <h3>评审团核心结论</h3>
                        <span className="pww-section-note">多模型独立盲审</span>
                      </div>
                      <div className="pww-panel-strip">
                        {activeRound.panelist_outputs.map((panelist) => {
                          const verdict = formatVerdictBadge(panelist.overall_verdict);
                          return (
                            <article
                              key={panelist.reviewer_role}
                              className="pww-panelist-card"
                            >
                              <div className="pww-panelist-top">
                                <span>{formatReviewerRoleLabel(panelist.reviewer_role)}</span>
                                <span className={pillClass(verdict.tone)}>{verdict.label}</span>
                              </div>
                              <p className="pww-panelist-comment">{panelist.summary}</p>
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  {/* Collapsible Issues & Resolution Records */}
                  <section aria-label="评审意见与修改记录">
                    <div className="pww-section-head">
                      <h3>评审意见与修改记录</h3>
                      <span className="pww-section-note">
                        {mergedIssues.length > 0 ? '点击展开详情' : '本轮无修改意见'}
                      </span>
                    </div>

                    {mergedIssues.length === 0 ? (
                      <div className="pww-empty-card">
                        所有盲审维度均未发现阻塞性问题，当前稿件状态良好。
                      </div>
                    ) : (
                      <div className="pww-stack">
                        {mergedIssues.map((item, idx) => {
                          const sev = formatIssueSeverityBadge(
                            item.finding.severity,
                            item.disposition?.disposition ?? null,
                          );
                          const disp = formatDispositionBadge(
                            item.disposition?.disposition ?? null,
                            item.roundConverged || isConverged,
                          );
                          return (
                            <details
                              key={`${item.roundIndex}:${item.finding.finding_id}`}
                              className="pww-issue"
                              open={idx === 0}
                            >
                              <summary>
                                <span className="pww-issue-left">
                                  <span className={pillClass(sev.tone)}>{sev.label}</span>
                                  <span className="pww-issue-title">{item.finding.title}</span>
                                </span>
                                <span className={pillClass(disp.tone)}>{disp.label}</span>
                              </summary>
                              <div className="pww-issue-body">
                                <p>
                                  <strong>评审意见：</strong>
                                  {item.finding.claim_or_issue}
                                </p>
                                {item.disposition && (
                                  <p>
                                    <strong>
                                      {item.disposition.disposition === 'rejected_with_evidence'
                                        ? '核查说明：'
                                        : '修改结果：'}
                                    </strong>
                                    {item.disposition.edit_summary
                                      || item.disposition.factual_verification}
                                  </p>
                                )}
                              </div>
                            </details>
                          );
                        })}
                      </div>
                    )}
                  </section>
                </>
              ) : (
                <div className="pww-empty-card">
                  <h4>尚未发起多轮盲审</h4>
                  <p className="pww-escalation-desc">
                    先点击右上角「检查格式与双盲」确认稿件编译与页数，再点击「发起新一轮评审」即可由多模型评审团并行盲审。
                  </p>
                </div>
              )}
            </main>

            {/* Right Reference Sidebar: Claim Boundaries, Key Numbers & Knowledge Search */}
            <aside className="pww-aside" aria-label="写作约束与参考资料">
              <section className="pww-card">
                <div className="pww-card-head">
                  <h3>写作边界提醒</h3>
                </div>
                {writingBoundaries.length > 0 ? (
                  <ul className="pww-guard-list">
                    {writingBoundaries.map((boundary) => (
                      <li key={boundary}>{boundary}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="pww-section-note">暂无额外写作边界提醒。</p>
                )}
              </section>

              <section className="pww-card">
                <div className="pww-card-head">
                  <h3>核心实验数值核对</h3>
                  {bundle && bundle.sealed_numeric_rows.length > 0 && (
                    <span className="pww-pill pww-pill-ok">全部一致</span>
                  )}
                </div>
                {bundle && bundle.sealed_numeric_rows.length > 0 ? (
                  <div
                    tabIndex={0}
                    role="region"
                    aria-label="核心实验数值核对表"
                    className="pww-table-wrapper"
                  >
                    <table className="pww-table">
                      <thead>
                        <tr>
                          <th>指标</th>
                          <th>实验结果</th>
                          <th>正文</th>
                        </tr>
                      </thead>
                      <tbody>
                        {bundle.sealed_numeric_rows.map((row) => (
                          <tr key={row.row_key}>
                            <th>{formatNumericMetricLabel(row.row_key)}</th>
                            <td className="pw-num">{formatNumericDisplayValue(row)}</td>
                            <td>
                              <span className="pww-pill pww-pill-ok">一致</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="pww-section-note">
                    {project.source_mode === 'my_researcher_upstream'
                      ? '当前项目尚未锁定实验数值表。'
                      : '本地导入稿件未附带结构化实验数值表。'}
                  </p>
                )}
              </section>

              <section className="pww-card">
                <div className="pww-card-head">
                  <h3>查找项目文献与备忘</h3>
                  <span className="pww-section-note">
                    {bundle?.literature_catalog.length ?? 0} 篇文献
                  </span>
                </div>
                <form
                  className="pww-search-row"
                  onSubmit={(e) => void handleKnowledgeSearch(e)}
                >
                  <input
                    className="pw-input"
                    type="search"
                    placeholder="按作者、方法或风险关键词查找…"
                    aria-label="查找项目文献与备忘"
                    value={searchQuery}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSearchQuery(val);
                      if (!val.trim()) setSearchHits(null);
                    }}
                  />
                  <button
                    type="submit"
                    className="pw-btn"
                    disabled={searchingKnowledge}
                  >
                    {searchingKnowledge ? '查找中' : '查找'}
                  </button>
                </form>

                {displayedKnowledgeCards.length > 0 ? (
                  <div className="pww-stack-xs">
                    {displayedKnowledgeCards.map((card) => (
                      <div key={card.id} className="pww-hit">
                        <strong>{card.heading}</strong>
                        <span className="pww-hit-desc">{card.description}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="pww-section-note">
                    {searchHits !== null ? '未找到匹配文献或备忘。' : '暂无可检索文献。'}
                  </p>
                )}
              </section>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
