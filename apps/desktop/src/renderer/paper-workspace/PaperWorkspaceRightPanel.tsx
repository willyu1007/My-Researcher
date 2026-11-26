import type {
  PaperWorkspaceMaterialDiffResponse,
  PaperWorkspaceMaterialEntry,
  PaperWorkspaceProjection,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import { isDesktopClientAvailable } from './paper-workspace-api';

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
          onClick={() => {
            onChangeTab('materials');
            if (materialsLoaded) {
              onRefreshMaterials();
            }
          }}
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
            {projection.current_phase === 'topic_selection' ? (
              <div className="pw-decision-callout">
                当前论文处于选题收敛阶段，尚未产生实验工作单或外部计算费用授权。完成立项晋升并承接论文实施后，将在此展示实验准备预览、两步授权与在途批次状态。
              </div>
            ) : (
              <div className="pw-decision-callout warm">
                当前论文已关联实施血缘。完整的实验准备接受、项目级执行与费用授权以及固定写作交付交互将在下一阶段（Phase 4）开放；可从下方入口直接进入实验基础工作台查看或继续操作。
              </div>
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
