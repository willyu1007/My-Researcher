import { useCallback, useEffect, useRef, useState } from 'react';
import type { PaperWorkspaceRecord } from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type { LiteratureOverviewItem } from '@paper-engineering-assistant/shared/research-lifecycle/literature-contracts';
import { isDesktopClientAvailable, paperWorkspaceApi } from './paper-workspace-api';

export interface WorkspaceLiteratureViewProps {
  activeWorkspace: PaperWorkspaceRecord | null;
  refreshSignal: number;
  onOpenQuickAdd: () => void;
  onOpenFullLegacyLiterature: () => void;
}

const GLOBAL_CATALOG_PAGE_SIZE = 50;

export function WorkspaceLiteratureView({
  activeWorkspace,
  refreshSignal,
  onOpenQuickAdd,
  onOpenFullLegacyLiterature,
}: WorkspaceLiteratureViewProps) {
  const desktopWriteReady = isDesktopClientAvailable();
  const [scope, setScope] = useState<'paper' | 'global'>(
    activeWorkspace?.literature_topic_id || activeWorkspace?.paper_project_id ? 'paper' : 'global',
  );
  const [items, setItems] = useState<LiteratureOverviewItem[]>([]);
  const [globalTotalCount, setGlobalTotalCount] = useState(0);
  const [basketIds, setBasketIds] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadGenerationRef = useRef(0);
  const activeTargetRef = useRef({
    workspaceId: activeWorkspace?.id ?? null,
    titleCardId: activeWorkspace?.title_card_id ?? null,
    scope,
    debouncedQuery,
  });
  activeTargetRef.current = {
    workspaceId: activeWorkspace?.id ?? null,
    titleCardId: activeWorkspace?.title_card_id ?? null,
    scope,
    debouncedQuery,
  };

  const hasPaperScope = Boolean(
    activeWorkspace?.literature_topic_id || activeWorkspace?.paper_project_id,
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (scope === 'paper' && !hasPaperScope) {
      setScope('global');
    }
  }, [scope, hasPaperScope]);

  const load = useCallback(async () => {
    const requestGen = ++loadGenerationRef.current;
    const reqWorkspaceId = activeWorkspace?.id ?? null;
    const reqTitleCardId = activeWorkspace?.title_card_id ?? null;
    const reqScope = scope;
    const reqQuery = debouncedQuery;

    const isStillCurrent = () =>
      loadGenerationRef.current === requestGen
      && activeTargetRef.current.workspaceId === reqWorkspaceId
      && activeTargetRef.current.scope === reqScope
      && activeTargetRef.current.debouncedQuery === reqQuery;

    // Clear stale rows/basket/pagination state immediately when switching target to prevent cross-paper leakage
    setItems([]);
    setGlobalTotalCount(0);
    setBasketIds(new Set());
    setLoadingMore(false);
    setLoading(true);
    setError(null);
    try {
      let nextItems: LiteratureOverviewItem[] = [];
      let nextTotal = 0;
      if (reqScope === 'paper') {
        const topicId = activeWorkspace?.literature_topic_id ?? null;
        const paperId = activeWorkspace?.paper_project_id ?? null;
        if (topicId || paperId) {
          const overview = await paperWorkspaceApi.getLiteratureOverview({ topicId, paperId });
          nextItems = overview.items ?? [];
          nextTotal = nextItems.length;
        }
      } else {
        const catalog = await paperWorkspaceApi.getLiteratureCatalog({
          q: reqQuery || undefined,
          limit: GLOBAL_CATALOG_PAGE_SIZE,
          offset: 0,
        });
        nextItems = catalog.items ?? [];
        nextTotal = catalog.total_count ?? nextItems.length;
      }

      const nextBasket = reqTitleCardId
        ? await paperWorkspaceApi.getEvidenceBasket(reqTitleCardId).catch(() => null)
        : null;

      if (!isStillCurrent()) {
        return;
      }
      setItems(nextItems);
      setGlobalTotalCount(nextTotal);
      setBasketIds(new Set((nextBasket?.items ?? []).map((entry) => entry.literature_id)));
    } catch (err) {
      if (!isStillCurrent()) {
        return;
      }
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (isStillCurrent()) {
        setLoading(false);
      }
    }
  }, [activeWorkspace, scope, debouncedQuery]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  const handleLoadMoreGlobal = async () => {
    if (scope !== 'global' || loadingMore || items.length >= globalTotalCount) return;
    const requestGen = loadGenerationRef.current;
    const reqWorkspaceId = activeWorkspace?.id ?? null;
    const reqQuery = debouncedQuery;
    const isStillCurrent = () =>
      loadGenerationRef.current === requestGen
      && activeTargetRef.current.workspaceId === reqWorkspaceId
      && activeTargetRef.current.scope === 'global'
      && activeTargetRef.current.debouncedQuery === reqQuery;

    setLoadingMore(true);
    setError(null);
    try {
      const catalog = await paperWorkspaceApi.getLiteratureCatalog({
        q: reqQuery || undefined,
        limit: GLOBAL_CATALOG_PAGE_SIZE,
        offset: items.length,
      });
      if (!isStillCurrent()) {
        return;
      }
      setItems((prev) => {
        const seen = new Set(prev.map((item) => item.literature_id));
        const next = [...prev];
        for (const item of catalog.items ?? []) {
          if (!seen.has(item.literature_id)) {
            next.push(item);
          }
        }
        return next;
      });
      setGlobalTotalCount(catalog.total_count ?? globalTotalCount);
    } catch (err) {
      if (!isStillCurrent()) {
        return;
      }
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (isStillCurrent()) {
        setLoadingMore(false);
      }
    }
  };

  const toggleEvidenceBasket = async (literatureId: string) => {
    const targetTitleCardId = activeWorkspace?.title_card_id ?? null;
    if (!desktopWriteReady || !targetTitleCardId) return;
    const inBasket = basketIds.has(literatureId);
    try {
      const updated = await paperWorkspaceApi.updateEvidenceBasket(
        targetTitleCardId,
        inBasket
          ? { remove_literature_ids: [literatureId] }
          : { add_literature_ids: [literatureId] },
      );
      if (activeTargetRef.current.titleCardId !== targetTitleCardId) {
        return;
      }
      setBasketIds(new Set((updated.items ?? []).map((entry) => entry.literature_id)));
    } catch (err) {
      if (activeTargetRef.current.titleCardId !== targetTitleCardId) {
        return;
      }
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const visibleItems =
    scope === 'paper' && query.trim()
      ? items.filter((item) => {
          const q = query.trim().toLowerCase();
          return (
            item.title.toLowerCase().includes(q)
            || item.authors.some((a) => a.toLowerCase().includes(q))
            || (item.doi?.toLowerCase().includes(q) ?? false)
            || (item.arxiv_id?.toLowerCase().includes(q) ?? false)
          );
        })
      : items;

  const hasMoreGlobal = scope === 'global' && items.length < globalTotalCount;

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
            placeholder={scope === 'global' ? '服务端检索标题 / 作者 / DOI / arXiv...' : '搜索标题或作者...'}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {activeWorkspace?.title_card_id && (
            <span className="pw-status-chip green pw-num">
              已纳入证据篮 {basketIds.size}
            </span>
          )}
          <button
            type="button"
            className="pw-btn primary"
            disabled={!desktopWriteReady}
            title={desktopWriteReady ? '快速添加文献' : '仅桌面客户端支持文献入库与挂载'}
            onClick={onOpenQuickAdd}
          >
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
            <h2>{scope === 'paper' ? '当前论文尚未关联文献' : '暂无匹配的文献记录'}</h2>
            <p>
              点击右上角「快速添加文献」可通过 DOI、arXiv 链接、本地 BibTeX/RIS/JSON 或本地 PDF 快速入库。
            </p>
            <button
              type="button"
              className="pw-btn primary"
              disabled={!desktopWriteReady}
              onClick={onOpenQuickAdd}
            >
              ＋ 快速添加文献
            </button>
          </div>
        ) : (
          <>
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
                            disabled={!desktopWriteReady}
                            title={desktopWriteReady ? undefined : '仅桌面客户端支持调整证据篮'}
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
            {hasMoreGlobal && (
              <div className="pw-action-row">
                <button
                  type="button"
                  className="pw-btn"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMoreGlobal()}
                >
                  {loadingMore
                    ? '正在加载更多...'
                    : `加载更多（已显示 ${items.length} / ${globalTotalCount}）`}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
