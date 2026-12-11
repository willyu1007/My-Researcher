import { useEffect, useState } from 'react';
import type { PaperWorkspaceRecord } from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import {
  paperWritingApi,
  type PaperWritingProjectListItem,
} from './paper-writing-api';
import { formatVenueShortLabel } from './paper-writing-formatters';

export interface PaperWritingLaunchContext {
  workspaceId?: string | null;
  workspaceTitle?: string | null;
  workspaceRoot?: string | null;
  projectId?: string | null;
  initialViewMode?: 'overview' | 'import_local' | 'compile_upstream';
}

export interface PaperWritingEntryCardProps {
  workspace: PaperWorkspaceRecord;
  forceVisible?: boolean;
  onOpenPaperWriting: (ctx: PaperWritingLaunchContext) => void;
}

export function PaperWritingEntryCard({
  workspace,
  forceVisible = false,
  onOpenPaperWriting,
}: PaperWritingEntryCardProps) {
  const [projects, setProjects] = useState<PaperWritingProjectListItem[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    void paperWritingApi
      .listProjects(workspace.id)
      .then((res) => {
        if (!cancelled) {
          setProjects(res.items ?? []);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setProjects([]);
          setLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [workspace.id]);

  const latest = projects[0] ?? null;
  if (!forceVisible && !latest) {
    return null;
  }

  const venueLabel = latest
    ? formatVenueShortLabel(latest.project.venue_profile.venue_id)
    : null;

  const statusChip = !latest
    ? { label: loaded ? '待启动' : '加载中', className: '' }
    : latest.escalation_status === 'open'
      ? { label: '需你拍板', className: 'warm' }
      : latest.latest_round_decision === 'converged'
        ? { label: `第 ${latest.rounds_count} 轮已通过`, className: 'green' }
        : latest.rounds_count > 0
          ? { label: `第 ${latest.rounds_count} 轮进行中`, className: '' }
          : { label: '已同步', className: 'green' };

  const subtitle = latest
    ? latest.project.source_mode === 'my_researcher_upstream'
      ? `已关联本项目 ${latest.knowledge_summary?.literature_count ?? 0} 篇文献与全部核验实验结果`
      : `已导入本地英文稿件 · 共 ${latest.knowledge_summary?.literature_count ?? 0} 篇核验文献`
    : '自动复用本项目文献、研究边界与实验结果，或导入本地英文 LaTeX 稿件开始多轮评审';

  return (
    <section className="pw-decision-surface" aria-label="英文顶会写作与评审入口">
      <div className="pw-decision-head">
        <div>
          <h4 className="pw-decision-title">
            英文顶会写作与评审{venueLabel ? ` · ${venueLabel}` : ''}
          </h4>
          <p className="pw-decision-sub">{subtitle}</p>
        </div>
        <span className={`pw-status-chip${statusChip.className ? ` ${statusChip.className}` : ''}`}>
          {statusChip.label}
        </span>
      </div>

      {latest && latest.latest_all_gates_passed !== null && (
        <div className="pww-status-inline">
          <span className="pww-check-item">
            <span className={latest.latest_all_gates_passed ? 'pww-check-mark' : 'pww-check-warn'}>
              {latest.latest_all_gates_passed ? '✓' : '!'}
            </span>
            {latest.latest_all_gates_passed ? '格式与排版检查通过' : '存在格式或双盲待处理项'}
          </span>
          <span className="pww-check-item">
            <span className="pww-check-mark">✓</span>
            正文上限 {latest.project.venue_profile.body_page_limit} 页
          </span>
          {latest.latest_all_gates_passed && (
            <span className="pww-check-item">
              <span className="pww-check-mark">✓</span>
              双盲无泄露
            </span>
          )}
        </div>
      )}

      <div className="pw-action-row">
        <button
          type="button"
          className="pw-btn primary"
          onClick={() =>
            onOpenPaperWriting({
              workspaceId: workspace.id,
              workspaceTitle: workspace.display_title,
              workspaceRoot: workspace.workspace_dir,
              projectId: latest?.project.project_id ?? null,
              initialViewMode: 'overview',
            })
          }
        >
          打开写作工作台
        </button>
        <button
          type="button"
          className="pw-btn"
          onClick={() =>
            onOpenPaperWriting({
              workspaceId: workspace.id,
              workspaceTitle: workspace.display_title,
              workspaceRoot: workspace.workspace_dir,
              projectId: latest?.project.project_id ?? null,
              initialViewMode: 'compile_upstream',
            })
          }
        >
          同步项目实验与文献
        </button>
        <button
          type="button"
          className="pw-btn pww-btn-ghost"
          onClick={() =>
            onOpenPaperWriting({
              workspaceId: workspace.id,
              workspaceTitle: workspace.display_title,
              workspaceRoot: workspace.workspace_dir,
              projectId: null,
              initialViewMode: 'import_local',
            })
          }
        >
          导入本地稿件
        </button>
      </div>
    </section>
  );
}
