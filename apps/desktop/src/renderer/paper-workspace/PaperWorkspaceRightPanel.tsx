import { useEffect, useState } from 'react';
import type {
  EfProviderIdentityResponse,
  PaperWorkspaceMaterialDiffResponse,
  PaperWorkspaceMaterialEntry,
  PaperWorkspaceProjection,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import { isDesktopClientAvailable, paperWorkspaceApi } from './paper-workspace-api';

export type RightPanelTab = 'progress' | 'experiment' | 'materials';

export interface PaperWorkspaceRightPanelProps {
  open: boolean;
  activeTab: RightPanelTab;
  onChangeTab: (tab: RightPanelTab) => void;
  projection: PaperWorkspaceProjection | null;
  materials: PaperWorkspaceMaterialEntry[];
  materialsLoaded: boolean;
  loadingMaterials: boolean;
  selectedDiff: PaperWorkspaceMaterialDiffResponse | null;
  loadingDiff: boolean;
  onSelectMaterialPath: (relPath: string) => void;
  onRefreshMaterials: () => void;
  onOpenExperimentFoundation: () => void;
}

export function PaperWorkspaceRightPanel({
  open,
  activeTab,
  onChangeTab,
  projection,
  materials,
  materialsLoaded,
  loadingMaterials,
  selectedDiff,
  loadingDiff,
  onSelectMaterialPath,
  onRefreshMaterials,
  onOpenExperimentFoundation,
}: PaperWorkspaceRightPanelProps) {
  const desktopShellAvailable = isDesktopClientAvailable();
  const [providerIdentity, setProviderIdentity] = useState<EfProviderIdentityResponse | null>(null);
  const experiment = projection?.experiment ?? null;
  const writingDelivery = projection?.writing_delivery ?? null;

  useEffect(() => {
    if (!open || activeTab !== 'experiment' || !experiment?.implementation_project_id) {
      return;
    }
    let cancelled = false;
    void paperWorkspaceApi
      .checkEfProviderIdentity()
      .then((res) => {
        if (!cancelled) setProviderIdentity(res);
      })
      .catch(() => {
        if (!cancelled) {
          setProviderIdentity({
            provider: 'hf_jobs',
            verified: false,
            reason_code: 'EXECUTION_AUTHORIZATION_IDENTITY_UNAVAILABLE',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, activeTab, experiment?.implementation_project_id]);

  if (!open) {
    return null;
  }

  return (
    <aside className="pw-float-panel" aria-label="论文悬浮信息栏">
      <div className="pw-float-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'progress'}
          className={`pw-float-tab${activeTab === 'progress' ? ' active' : ''}`}
          onClick={() => onChangeTab('progress')}
        >
          <span>进度</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'experiment'}
          className={`pw-float-tab${activeTab === 'experiment' ? ' active' : ''}`}
          onClick={() => onChangeTab('experiment')}
        >
          <span>实验</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'materials'}
          className={`pw-float-tab${activeTab === 'materials' ? ' active' : ''}`}
          onClick={() => onChangeTab('materials')}
        >
          <span>材料</span>
          <span className="pw-num">{materialsLoaded ? materials.length : '—'}</span>
        </button>
      </div>

      <div className="pw-float-body pw-scroll">
        {activeTab === 'progress' && projection && (
          <div>
            <div className="pw-decision-head">
              <div>
                <div className="pw-decision-title">{projection.current_stage_label}</div>
                <div className="pw-decision-sub">
                  已完成{' '}
                  <span className="pw-num">
                    {projection.completed_leaf_count}/{projection.total_leaf_count}
                  </span>{' '}
                  项 · {projection.status_badge}
                </div>
              </div>
            </div>

            {projection.alerts.map((alert) => (
              <div
                key={alert.code}
                className={`pw-decision-callout${alert.severity === 'error' ? ' danger' : alert.severity === 'warning' ? ' warm' : ''}`}
              >
                {alert.message}
              </div>
            ))}

            <div className="pw-decision-section">
              {projection.phases.map((phase) => {
                const isDefaultOpen = phase.key === projection.current_phase;
                return (
                  <details className="pw-spine-phase" key={phase.key} open={isDefaultOpen}>
                    <summary>
                      <span>{phase.label}</span>
                      <span className="pw-num">
                        {phase.status_tag} · {phase.completed_count}/{phase.total_count}
                      </span>
                    </summary>
                    <div>
                      {phase.steps.map((step) => (
                        <details
                          className="pw-spine-step"
                          key={step.key}
                          open={step.status === 'waiting_human' || step.status === 'active'}
                        >
                          <summary>
                            <span>{step.label}</span>
                            <span className="pw-num">
                              {step.authority === 'local_unmanaged'
                                ? '本地未纳管'
                                : `${step.completed_count}/${step.total_count}`}
                            </span>
                          </summary>
                          <ul className="pw-micro-list">
                            {step.leaves.map((leaf) => (
                              <li className={`pw-micro-item ${leaf.status}`} key={leaf.key}>
                                <span>
                                  {leaf.status === 'done'
                                    ? '✓ '
                                    : leaf.status === 'waiting_human'
                                      ? '● '
                                      : '○ '}
                                  {leaf.label}
                                </span>
                                {leaf.human_gate && (
                                  <span className="pw-micro-tag gate">人审</span>
                                )}
                                {leaf.authority === 'local_unmanaged' && (
                                  <span className="pw-micro-tag">本地</span>
                                )}
                              </li>
                            ))}
                          </ul>
                        </details>
                      ))}
                    </div>
                  </details>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'experiment' && projection && (
          <div className="pw-decision-section">
            <div className="pw-decision-title">实验执行与费用边界</div>
            {!experiment ? (
              <div className="pw-decision-callout">
                {projection.current_phase === 'topic_selection'
                  ? '当前论文处于选题收敛阶段，尚未产生实验工作单或外部计算费用授权。完成立项晋升并承接论文实施后，将在此实时展示实验准备、授权边界与远端批次状态。'
                  : '当前论文已立项晋升但尚未完成论文实施项目承接；在主对话区点击「承接并进入论文实施」后将自动显示实时实验状态。'}
              </div>
            ) : (
              <>
                <div className="pw-decision-callout">
                  <div>
                    <strong>供应商 / 实名命名空间：</strong>hf_jobs ·{' '}
                    {providerIdentity?.verified
                      ? `${providerIdentity.provider_namespace}（已核验）`
                      : '未核验（仅桌面端可核验）'}
                  </div>
                  <div>
                    <strong>运行边界：</strong>
                    {experiment.required_flavor ?? '未指定机型'} · 单次超时{' '}
                    {experiment.required_timeout_seconds != null
                      ? `${experiment.required_timeout_seconds}s`
                      : '未指定超时'}{' '}
                    · 待运行单元 {experiment.runnable_cell_count}
                  </div>
                  {experiment.branches.length > 1 && (
                    <div>
                      <strong>当前选中分支：</strong>
                      {experiment.active_branch_key ?? '未指定'}（共 {experiment.branches.length} 条分支：
                      {experiment.branches.map((b) => b.branch_key).join(' / ')}）
                    </div>
                  )}
                  <div>
                    <strong>授权状态：</strong>
                    {experiment.authorization_state.active_count === 0
                      ? '暂无有效执行授权（需人工签发）'
                      : experiment.authorization_state.active_count > 1
                        ? `存在 ${experiment.authorization_state.active_count} 条未撤销授权（冲突待撤销）`
                        : (() => {
                            const sole = experiment.authorization_state.active_authorizations[0]!;
                            return `上限 $${(sole.spend_ceiling_micro_usd / 1_000_000).toFixed(2)} · 剩余 $${(sole.remaining_micro_usd / 1_000_000).toFixed(4)} · 并发 ${sole.max_concurrency} · 在途预留 ${sole.active_reservation_count}`;
                          })()}
                  </div>
                </div>

                {experiment.latest_run && (
                  <div className="pw-decision-section">
                    <div className="pw-decision-title">最近实验批次</div>
                    <ul className="pw-micro-list">
                      {experiment.latest_run.cells.map((cell) => (
                        <li
                          key={cell.run_cell_id}
                          className={`pw-micro-item ${
                            cell.latest_attempt?.axis_a_is_ambiguous
                              ? 'blocked'
                              : cell.latest_attempt?.execution_mode === 'real_provider'
                                  && cell.latest_attempt?.provenance === 'real_provider'
                                  && cell.latest_attempt?.lifecycle_state === 'succeeded'
                                ? 'done'
                                : 'active'
                          }`}
                        >
                          <span>
                            {cell.cell_key}（
                            {cell.latest_attempt
                              ? `${cell.latest_attempt.attempt_sequence}/${cell.retry_ceiling} · ${cell.latest_attempt.axis_a_label}`
                              : `0/${cell.retry_ceiling} · 未启动`}
                            ）
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {writingDelivery && (
                  <div className="pw-decision-callout">
                    <strong>固定写作交付包：</strong>
                    {writingDelivery.available
                      ? `已锁定（${writingDelivery.rows.length} 行定值观测）`
                      : '暂不可用'}
                  </div>
                )}
              </>
            )}
            <div className="pw-action-row">
              <button
                type="button"
                className="pw-btn primary"
                disabled={!desktopShellAvailable}
                title={desktopShellAvailable ? undefined : '实验基础工作台仅在 Electron 桌面客户端中可用'}
                onClick={onOpenExperimentFoundation}
              >
                打开实验基础工作台
              </button>
            </div>
          </div>
        )}

        {activeTab === 'materials' && (
          <div>
            <div className="pw-action-row">
              <button
                type="button"
                className="pw-btn"
                disabled={loadingMaterials}
                onClick={onRefreshMaterials}
              >
                {loadingMaterials ? '正在扫描目录...' : '刷新目录'}
              </button>
            </div>
            <div className="pw-decision-section">
              {loadingMaterials && !materialsLoaded ? (
                <div className="pw-decision-sub">正在扫描工作区目录材料...</div>
              ) : materials.length === 0 ? (
                <div className="pw-decision-sub">
                  工作区目录暂无材料文件。可在对话中让助手起草笔记或大纲（例如「起草 notes/outline.md」）。
                </div>
              ) : (
                materials.map((entry) => (
                  <button
                    key={entry.rel_path}
                    type="button"
                    className={`pw-thread-btn${selectedDiff?.rel_path === entry.rel_path ? ' active' : ''}`}
                    onClick={() => onSelectMaterialPath(entry.rel_path)}
                  >
                    <span>{entry.rel_path}</span>
                    {entry.diff_stale_external_edit ? (
                      <span className="pw-status-chip warm">外部已改</span>
                    ) : entry.has_diff_snapshot ? (
                      <span className="pw-status-chip green">有 Diff</span>
                    ) : null}
                  </button>
                ))
              )}
            </div>

            {loadingDiff && <div className="pw-decision-sub">正在核验磁盘哈希与 Diff...</div>}

            {selectedDiff && !loadingDiff && (
              <div className="pw-decision-section">
                <div className="pw-decision-title">{selectedDiff.rel_path}</div>
                {selectedDiff.stale_external_edit && (
                  <div className="pw-decision-callout warm">
                    {selectedDiff.stale_reason ?? '文件已被外部修改，Diff 已过期。'}
                  </div>
                )}
                {selectedDiff.snapshot ? (
                  <>
                    <pre className="pw-diff-pre">{selectedDiff.snapshot.unified_diff_text}</pre>
                    <details className="pw-hash-details">
                      <summary>展开 64 位 SHA-256 核验摘要</summary>
                      <div>
                        基线哈希：<code>{selectedDiff.snapshot.after_sha256}</code>
                      </div>
                      <div>
                        当前磁盘：<code>{selectedDiff.current_sha256 ?? '（文件已不存在）'}</code>
                      </div>
                    </details>
                  </>
                ) : (
                  <div className="pw-decision-sub">
                    该文件尚无助手写入 Diff 快照（当前磁盘 SHA-256 已核验）。
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
