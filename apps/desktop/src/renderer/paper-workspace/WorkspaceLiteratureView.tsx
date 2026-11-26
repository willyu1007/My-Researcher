import { useCallback, useEffect, useRef, useState } from 'react';
import type { PaperWorkspaceRecord } from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type {
  LiteratureKeyContentCurationBundleResponse,
  LiteratureOverviewItem,
} from '@paper-engineering-assistant/shared/research-lifecycle/literature-contracts';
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
  // R39-P2-3: Track consumed server offset independently of deduplicated row counts so imports
  // shifting page boundaries never cause "Load more" to request the same offset indefinitely.
  const [globalNextOffset, setGlobalNextOffset] = useState(0);
  const [globalExhausted, setGlobalExhausted] = useState(false);
  const [basketIds, setBasketIds] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // R31-P2-5: Read-only excerpt & source-location inspection for parsed literature rows.
  const [excerptTargetId, setExcerptTargetId] = useState<string | null>(null);
  const [excerptTargetTitle, setExcerptTargetTitle] = useState<string>('');
  const [excerptBundle, setExcerptBundle] = useState<LiteratureKeyContentCurationBundleResponse | null>(null);
  const [excerptLoading, setExcerptLoading] = useState(false);
  const [excerptError, setExcerptError] = useState<string | null>(null);
  const [selectedSectionId, setSelectedSectionId] = useState<string>('all');

  const loadGenerationRef = useRef(0);
  const excerptGenRef = useRef(0);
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

    // Clear stale rows/basket/pagination/excerpt state immediately when switching target to prevent cross-paper leakage
    excerptGenRef.current += 1;
    setExcerptTargetId(null);
    setExcerptTargetTitle('');
    setExcerptBundle(null);
    setExcerptLoading(false);
    setExcerptError(null);
    setSelectedSectionId('all');
    setItems([]);
    setGlobalTotalCount(0);
    setGlobalNextOffset(0);
    setGlobalExhausted(false);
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
      setGlobalNextOffset(nextItems.length);
      setGlobalExhausted(nextItems.length === 0 || nextItems.length >= nextTotal);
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
    if (scope !== 'global' || loadingMore || globalExhausted || globalNextOffset >= globalTotalCount) return;
    const requestGen = loadGenerationRef.current;
    const reqWorkspaceId = activeWorkspace?.id ?? null;
    const reqQuery = debouncedQuery;
    const reqOffset = globalNextOffset;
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
        offset: reqOffset,
      });
      if (!isStillCurrent()) {
        return;
      }
      const pageItems = catalog.items ?? [];
      const nextOffset = reqOffset + pageItems.length;
      const updatedTotal = catalog.total_count ?? globalTotalCount;
      setItems((prev) => {
        const seen = new Set(prev.map((item) => item.literature_id));
        const next = [...prev];
        for (const item of pageItems) {
          if (!seen.has(item.literature_id)) {
            next.push(item);
          }
        }
        return next;
      });
      setGlobalTotalCount(updatedTotal);
      setGlobalNextOffset(nextOffset);
      setGlobalExhausted(pageItems.length === 0 || nextOffset >= updatedTotal);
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

  const closeExcerpts = () => {
    excerptGenRef.current += 1;
    setExcerptTargetId(null);
    setExcerptTargetTitle('');
    setExcerptBundle(null);
    setExcerptLoading(false);
    setExcerptError(null);
    setSelectedSectionId('all');
  };

  const inspectExcerpts = async (item: LiteratureOverviewItem) => {
    if (excerptTargetId === item.literature_id && (excerptBundle || excerptLoading)) {
      closeExcerpts();
      return;
    }
    const reqGen = ++excerptGenRef.current;
    setExcerptTargetId(item.literature_id);
    setExcerptTargetTitle(item.title);
    setExcerptBundle(null);
    setExcerptError(null);
    setSelectedSectionId('all');
    setExcerptLoading(true);
    try {
      const bundle = await paperWorkspaceApi.getLiteratureExcerptBundle(item.literature_id);
      if (excerptGenRef.current !== reqGen) return;
      setExcerptBundle(bundle);
    } catch (err) {
      if (excerptGenRef.current !== reqGen) return;
      setExcerptError(err instanceof Error ? err.message : String(err));
    } finally {
      if (excerptGenRef.current === reqGen) {
        setExcerptLoading(false);
      }
    }
  };

  // R32-P2-5: Use explicit stage freshness statuses matching getKeyContentCurationBundle
  // (requires both ABSTRACT_READY and FULLTEXT_PREPROCESSED === 'SUCCEEDED') so stale full text
  // is surfaced honestly as needing reprocessing rather than hitting a 409 on excerpt inspection.
  const hasFreshParsedFulltext = (item: LiteratureOverviewItem): boolean =>
    item.content_processing_stage_status?.FULLTEXT_PREPROCESSED === 'SUCCEEDED'
    && item.content_processing_stage_status?.ABSTRACT_READY === 'SUCCEEDED';

  const getLiteratureStatusLabel = (item: LiteratureOverviewItem): string => {
    const fulltextStatus = item.content_processing_stage_status?.FULLTEXT_PREPROCESSED;
    const abstractStatus = item.content_processing_stage_status?.ABSTRACT_READY;
    if (fulltextStatus === 'SUCCEEDED' && abstractStatus === 'SUCCEEDED') {
      return '全文已解析';
    }
    if (fulltextStatus === 'STALE') {
      return '全文待重解析';
    }
    if (abstractStatus === 'SUCCEEDED') {
      return '摘要就绪';
    }
    if (abstractStatus === 'STALE') {
      return '摘要待刷新';
    }
    return '待预处理';
  };

  // R34-P2-5: Surface topic scope, evidence activation, and paper citation status independently
  // from processing readiness and evidence-basket membership so union rows remain unambiguous.
  const getTopicScopeLabel = (status: LiteratureOverviewItem['topic_scope_status']): string | null => {
    if (status === 'in_scope') return '主题范围内';
    if (status === 'excluded') return '主题已排除';
    if (scope === 'paper' && activeWorkspace?.literature_topic_id) {
      return '未入主题范围';
    }
    return null;
  };

  const getEvidenceActivationLabel = (
    status: LiteratureOverviewItem['evidence_activation_status'],
  ): string | null => {
    switch (status) {
      case 'active':
        return '证据已激活';
      case 'eligible':
        return '证据可激活';
      case 'candidate':
        return '证据候选';
      case 'needs_review':
        return '证据待复核';
      case 'blocked':
        return '证据受阻';
      case 'excluded':
        return '证据已排除';
      default:
        return scope === 'paper' && activeWorkspace?.literature_topic_id ? '未激活证据' : null;
    }
  };

  const getCitationStatusLabel = (
    status: LiteratureOverviewItem['citation_status'],
  ): string | null => {
    switch (status) {
      case 'seeded':
        return '引用种子';
      case 'selected':
        return '引用已选';
      case 'used':
        return '已使用';
      case 'cited':
        return '已引用';
      case 'dropped':
        return '已放弃引用';
      default:
        return scope === 'paper' && activeWorkspace?.paper_project_id ? '未关联引用' : null;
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

  const hasMoreGlobal = scope === 'global' && !globalExhausted && globalNextOffset < globalTotalCount;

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
          <button
            type="button"
            className="pw-btn"
            disabled={!desktopWriteReady}
            title={desktopWriteReady ? undefined : '高级文献管理仅在 Electron 桌面客户端中可用'}
            onClick={onOpenFullLegacyLiterature}
          >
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
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {visibleItems.map((item) => {
                  const inBasket = basketIds.has(item.literature_id);
                  const parsedReady = hasFreshParsedFulltext(item);
                  const isInspecting = excerptTargetId === item.literature_id;
                  const statusLabel = getLiteratureStatusLabel(item);
                  const topicScopeLabel = getTopicScopeLabel(item.topic_scope_status);
                  const activationLabel = getEvidenceActivationLabel(item.evidence_activation_status);
                  const citationLabel = getCitationStatusLabel(item.citation_status);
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
                        <div className="pw-lit-status-badges">
                          <span className="pw-micro-tag">{statusLabel}</span>
                          {topicScopeLabel && (
                            <span className="pw-micro-tag">{topicScopeLabel}</span>
                          )}
                          {activationLabel && (
                            <span className="pw-micro-tag">{activationLabel}</span>
                          )}
                          {citationLabel && (
                            <span className="pw-micro-tag">{citationLabel}</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="pw-lit-row-actions">
                          {parsedReady && (
                            <button
                              type="button"
                              className={`pw-btn${isInspecting ? ' primary' : ''}`}
                              onClick={() => void inspectExcerpts(item)}
                            >
                              {isInspecting ? '收起摘录定位' : '查看摘录定位'}
                            </button>
                          )}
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
                          ) : !parsedReady ? (
                            <span className="pw-decision-sub">—</span>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {excerptTargetId && (
              <section className="pw-excerpt-panel" aria-label="原文摘录与定位">
                <div className="pw-excerpt-panel-head">
                  <div>
                    <h3 className="pw-excerpt-panel-title">原文摘录与定位 · {excerptTargetTitle}</h3>
                    {excerptBundle && (
                      <div className="pw-excerpt-panel-meta pw-num">
                        共 {excerptBundle.sections.length} 个章节 · {excerptBundle.paragraphs.length} 段可定位原文
                      </div>
                    )}
                  </div>
                  <button type="button" className="pw-btn" onClick={closeExcerpts}>
                    关闭
                  </button>
                </div>
                {excerptLoading && (
                  <div className="pw-decision-sub">正在读取已解析原文与段落定位...</div>
                )}
                {excerptError && (
                  <div className="pw-decision-callout danger">{excerptError}</div>
                )}
                {excerptBundle && (() => {
                  const sectionMap = new Map(
                    excerptBundle.sections.map((sec) => [sec.section_id, sec]),
                  );
                  const filteredParagraphs = (
                    selectedSectionId === 'all'
                      ? excerptBundle.paragraphs
                      : excerptBundle.paragraphs.filter((p) => p.section_id === selectedSectionId)
                  ).slice(0, 40);
                  return (
                    <>
                      {excerptBundle.sections.length > 0 && (
                        <div className="pw-excerpt-sections" role="tablist" aria-label="按章节筛选摘录">
                          <button
                            type="button"
                            className={`pw-btn${selectedSectionId === 'all' ? ' primary' : ''}`}
                            onClick={() => setSelectedSectionId('all')}
                          >
                            全部章节
                          </button>
                          {excerptBundle.sections.map((sec) => (
                            <button
                              key={sec.section_id}
                              type="button"
                              className={`pw-btn${selectedSectionId === sec.section_id ? ' primary' : ''}`}
                              onClick={() => setSelectedSectionId(sec.section_id)}
                            >
                              {sec.title || sec.section_id}
                            </button>
                          ))}
                        </div>
                      )}
                      {filteredParagraphs.length === 0 ? (
                        <div className="pw-decision-sub">当前筛选条件下暂无已解析原文段落。</div>
                      ) : (
                        <div className="pw-excerpt-list">
                          {filteredParagraphs.map((para) => {
                            const sec = sectionMap.get(para.section_id);
                            const pageText =
                              para.page_number !== null && para.page_number !== undefined
                                ? `p.${para.page_number}`
                                : sec?.page_start !== null && sec?.page_start !== undefined
                                  ? sec.page_end && sec.page_end !== sec.page_start
                                    ? `p.${sec.page_start}–${sec.page_end}`
                                    : `p.${sec.page_start}`
                                  : null;
                            return (
                              <article key={para.paragraph_id} className="pw-excerpt-item">
                                <div className="pw-excerpt-locator pw-num">
                                  <span>
                                    § {sec?.title || para.section_id} · {para.paragraph_id}
                                  </span>
                                  {pageText && <span>{pageText}</span>}
                                </div>
                                <blockquote className="pw-excerpt-quote">{para.text}</blockquote>
                              </article>
                            );
                          })}
                        </div>
                      )}
                    </>
                  );
                })()}
              </section>
            )}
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
