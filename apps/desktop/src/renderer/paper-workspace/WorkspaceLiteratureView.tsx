import { useCallback, useEffect, useState } from 'react';
import type { PaperWorkspaceRecord } from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type { LiteratureOverviewItem } from '@paper-engineering-assistant/shared/research-lifecycle/literature-contracts';
import { paperWorkspaceApi } from './paper-workspace-api';

export interface WorkspaceLiteratureViewProps {
  activeWorkspace: PaperWorkspaceRecord | null;
  refreshSignal: number;
  onOpenQuickAdd: () => void;
  onOpenFullLegacyLiterature: () => void;
}

export function WorkspaceLiteratureView({
  activeWorkspace,
  refreshSignal,
  onOpenQuickAdd,
  onOpenFullLegacyLiterature,
}: WorkspaceLiteratureViewProps) {
  const [scope, setScope] = useState<'paper' | 'global'>(
    activeWorkspace?.literature_topic_id || activeWorkspace?.paper_project_id ? 'paper' : 'global',
  );
  const [items, setItems] = useState<LiteratureOverviewItem[]>([]);
  const [basketIds, setBasketIds] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasPaperScope = Boolean(
    activeWorkspace?.literature_topic_id || activeWorkspace?.paper_project_id,
  );

  useEffect(() => {
    if (scope === 'paper' && !hasPaperScope) {
      setScope('global');
    }
  }, [scope, hasPaperScope]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (scope === 'paper') {
        const topicId = activeWorkspace?.literature_topic_id ?? null;
        const paperId = activeWorkspace?.paper_project_id ?? null;
        if (topicId || paperId) {
          const overview = await paperWorkspaceApi.getLiteratureOverview({ topicId, paperId });
          setItems(overview.items ?? []);
        } else {
          setItems([]);
        }
      } else {
        const catalog = await paperWorkspaceApi.getLiteratureCatalog({ limit: 200 });
        setItems(catalog.items ?? []);
      }

      if (activeWorkspace?.title_card_id) {
        const basket = await paperWorkspaceApi
          .getEvidenceBasket(activeWorkspace.title_card_id)
          .catch(() => null);
        setBasketIds(new Set((basket?.items ?? []).map((entry) => entry.literature_id)));
      } else {
        setBasketIds(new Set());
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace, scope]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  const toggleEvidenceBasket = async (literatureId: string) => {
    if (!activeWorkspace?.title_card_id) return;
    const inBasket = basketIds.has(literatureId);
    try {
      const updated = await paperWorkspaceApi.updateEvidenceBasket(
        activeWorkspace.title_card_id,
        inBasket
          ? { remove_literature_ids: [literatureId] }
          : { add_literature_ids: [literatureId] },
      );
      setBasketIds(new Set((updated.items ?? []).map((entry) => entry.literature_id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const visibleItems = query.trim()
    ? items.filter((item) => {
        const q = query.trim().toLowerCase();
        return (
          item.title.toLowerCase().includes(q)
          || item.authors.some((a) => a.toLowerCase().includes(q))
        );
      })
    : items;

  return (
    <div className="pw-lit-view">
      <div className="pw-lit-toolbar">
        <div className="pw-seg-tabs" role="tablist" aria-label="文献范围切换">
          <button
            type="button"
            role="tab"
            aria-selected={scope === 'paper'}
            className={`pw-seg-tab${scope === 'paper' ? ' active' : ''}`}
            disabled={!hasPaperScope}
            onClick={() => setScope('paper')}
          >
            当前论文文献
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scope === 'global'}
            className={`pw-seg-tab${scope === 'global' ? ' active' : ''}`}
            onClick={() => setScope('global')}
          >
            全局文献库
          </button>
        </div>

        <div className="pw-action-row">
          <input
            type="search"
            className="pw-search-input"
            placeholder="搜索标题或作者..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {activeWorkspace?.title_card_id && (
            <span className="pw-status-chip green pw-num">
              已纳入证据篮 {basketIds.size}
            </span>
          )}
          <button type="button" className="pw-btn primary" onClick={onOpenQuickAdd}>
            ＋ 快速添加文献
          </button>
          <button type="button" className="pw-btn" onClick={onOpenFullLegacyLiterature}>
            高级文献管理
          </button>
        </div>
      </div>

      {error && <div className="pw-decision-callout danger">{error}</div>}

      <div className="pw-scroll pw-scroll-flex">
        {loading ? (
          <div className="pw-empty-state">正在加载文献库...</div>
        ) : visibleItems.length === 0 ? (
          <div className="pw-empty-state">
            <h2>{scope === 'paper' ? '当前论文尚未关联文献' : '通过快速添加或高级检索导入文献'}</h2>
            <p>
              点击右上角「快速添加文献」可通过 DOI、arXiv 链接、本地 BibTeX/RIS/JSON 或本地 PDF 快速入库。
            </p>
            <button type="button" className="pw-btn primary" onClick={onOpenQuickAdd}>
              ＋ 快速添加文献
            </button>
          </div>
        ) : (
          <table className="pw-lit-table">
            <thead>
              <tr>
                <th>题名与作者</th>
                <th>年份</th>
                <th>范围与状态</th>
                <th>证据篮</th>
              </tr>
            </thead>
            <tbody>
              {visibleItems.map((item) => {
                const inBasket = basketIds.has(item.literature_id);
                return (
                  <tr key={item.literature_id}>
                    <td>
                      <div><strong>{item.title}</strong></div>
                      <div className="pw-decision-sub">
                        {item.authors.slice(0, 4).join(', ')}
                      </div>
                    </td>
                    <td className="pw-num">{item.year ?? '—'}</td>
                    <td>
                      <span className="pw-micro-tag">
                        {item.content_processing_state?.abstract_ready ? '摘要就绪' : '待预处理'}
                      </span>
                    </td>
                    <td>
                      {activeWorkspace?.title_card_id ? (
                        <button
                          type="button"
                          className={`pw-btn${inBasket ? ' primary' : ''}`}
                          onClick={() => void toggleEvidenceBasket(item.literature_id)}
                        >
                          {inBasket ? '已在证据篮' : '加入证据篮'}
                        </button>
                      ) : (
                        <span className="pw-decision-sub">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
