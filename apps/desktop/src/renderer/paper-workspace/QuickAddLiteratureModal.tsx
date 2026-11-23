import { useEffect, useState } from 'react';
import type { PaperWorkspaceRecord } from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type {
  LiteratureOverviewItem,
  LiteratureProvider,
  RightsClass,
} from '@paper-engineering-assistant/shared/research-lifecycle/literature-contracts';
import { paperWorkspaceApi } from './paper-workspace-api';

export interface QuickAddLiteratureModalProps {
  open: boolean;
  activeWorkspace: PaperWorkspaceRecord | null;
  onClose: () => void;
  onCompleted: () => Promise<void>;
}

type QuickAddMode = 'new_record' | 'attach_existing';

function inferProviderAndExternalId(sourceUrl: string, doi: string, arxivId: string): {
  provider: LiteratureProvider;
  externalId: string;
  normalizedUrl: string;
} {
  const trimmedDoi = doi.trim();
  const trimmedArxiv = arxivId.trim();
  const trimmedUrl = sourceUrl.trim();

  if (trimmedArxiv || /arxiv\.org\/(?:abs|pdf)\/([0-9]{4}\.[0-9]{4,5}(?:v\d+)?)/i.test(trimmedUrl)) {
    const match = trimmedUrl.match(/arxiv\.org\/(?:abs|pdf)\/([0-9]{4}\.[0-9]{4,5}(?:v\d+)?)/i);
    const id = trimmedArxiv || match?.[1] || `arxiv_${Date.now()}`;
    return {
      provider: 'arxiv',
      externalId: id,
      normalizedUrl: trimmedUrl || `https://arxiv.org/abs/${id}`,
    };
  }
  if (trimmedDoi || /^https?:\/\/(?:dx\.)?doi\.org\//i.test(trimmedUrl)) {
    const extracted = trimmedDoi || trimmedUrl.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '');
    return {
      provider: 'crossref',
      externalId: extracted,
      normalizedUrl: trimmedUrl || `https://doi.org/${extracted}`,
    };
  }
  return {
    provider: 'manual',
    externalId: trimmedUrl || `manual_${Date.now()}`,
    normalizedUrl: trimmedUrl,
  };
}

export function QuickAddLiteratureModal({
  open,
  activeWorkspace,
  onClose,
  onCompleted,
}: QuickAddLiteratureModalProps) {
  const [mode, setMode] = useState<QuickAddMode>('new_record');
  const [sourceUrl, setSourceUrl] = useState('');
  const [title, setTitle] = useState('');
  const [authorsText, setAuthorsText] = useState('');
  const [yearText, setYearText] = useState('');
  const [abstractText, setAbstractText] = useState('');
  const [rightsClass, setRightsClass] = useState<RightsClass>('OA');
  const [localPdfPath, setLocalPdfPath] = useState('');
  const [includeInCurrentPaper, setIncludeInCurrentPaper] = useState(true);
  const [runBoundedPreprocess, setRunBoundedPreprocess] = useState(false); // Default UNCHECKED per D11
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Existing-record PDF attachment state (D11)
  const [existingItems, setExistingItems] = useState<LiteratureOverviewItem[]>([]);
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [existingSearch, setExistingSearch] = useState('');
  const [selectedLiteratureId, setSelectedLiteratureId] = useState('');

  useEffect(() => {
    if (!open || mode !== 'attach_existing') return;
    let active = true;
    setLoadingExisting(true);
    void paperWorkspaceApi
      .getLiteratureCatalog({ limit: 200 })
      .then((res) => {
        if (!active) return;
        setExistingItems(res.items ?? []);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoadingExisting(false);
      });
    return () => {
      active = false;
    };
  }, [open, mode]);

  if (!open) return null;

  const canIncludeInPaper = Boolean(activeWorkspace?.literature_topic_id);

  const filteredExistingItems = existingSearch.trim()
    ? existingItems.filter((item) => {
        const q = existingSearch.trim().toLowerCase();
        return (
          item.title.toLowerCase().includes(q)
          || item.authors.some((a) => a.toLowerCase().includes(q))
          || (item.doi?.toLowerCase().includes(q) ?? false)
          || (item.arxiv_id?.toLowerCase().includes(q) ?? false)
        );
      })
    : existingItems;

  const handleImportLocalBibFile = async () => {
    setError(null);
    const parseFn = window.desktopApi?.selectAndParseLiteratureImportFile;
    if (!parseFn) {
      setError('本地文件解析仅在桌面客户端中可用。');
      return;
    }
    const res = await parseFn();
    if (res.canceled) return;
    if (res.error) {
      setError(res.error);
      return;
    }
    const first = res.items?.[0];
    if (!first) {
      setError('未能从所选文件中解析出有效文献条目。');
      return;
    }
    setTitle(first.title);
    setAuthorsText(first.authors.join(', '));
    setYearText(first.year ? String(first.year) : '');
    setSourceUrl(first.source_url);
    if (first.abstract) setAbstractText(first.abstract);
    setFeedback(`已从本地 ${res.format?.toUpperCase() ?? ''} 文件载入首条题录，核对后即可入库。`);
  };

  const handlePickPdf = async () => {
    const picked = await window.desktopApi?.selectLocalPdf?.({ title: '挂载本地全文 PDF' });
    if (picked) setLocalPdfPath(picked);
  };

  const handleSubmit = async () => {
    setError(null);
    setFeedback(null);

    if (mode === 'attach_existing') {
      if (!selectedLiteratureId) {
        setError('请先选择一条已有文献记录。');
        return;
      }
      if (!localPdfPath.trim()) {
        setError('请提供要挂载的本地 PDF 绝对路径。');
        return;
      }

      setSubmitting(true);
      try {
        await paperWorkspaceApi.registerLocalPdfAsset(
          selectedLiteratureId,
          localPdfPath.trim(),
          rightsClass,
        );

        if (canIncludeInPaper && includeInCurrentPaper && activeWorkspace?.literature_topic_id) {
          await paperWorkspaceApi.upsertTopicLiteratureScope(
            activeWorkspace.literature_topic_id,
            selectedLiteratureId,
            'in_scope',
          );
        }

        if (runBoundedPreprocess && rightsClass !== 'RESTRICTED') {
          await paperWorkspaceApi.triggerBoundedContentProcessing(selectedLiteratureId, [
            'ABSTRACT_READY',
            'FULLTEXT_PREPROCESSED',
          ]);
        }

        await onCompleted();
        setSelectedLiteratureId('');
        setExistingSearch('');
        setLocalPdfPath('');
        setRunBoundedPreprocess(false);
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const cleanTitle = title.trim();
    const cleanUrl = sourceUrl.trim();
    if (!cleanTitle) {
      setError('请填写论文标题。');
      return;
    }
    if (!/^https?:\/\//i.test(cleanUrl)) {
      setError('必须提供有效的来源链接（DOI / arXiv / HTTP(S) URL），不支持无定位符的纯标题建档。');
      return;
    }

    const authors = authorsText
      .split(/[,，;；]/)
      .map((a) => a.trim())
      .filter(Boolean);
    const parsedYear = yearText.trim() ? Number(yearText.trim()) : undefined;
    if (parsedYear !== undefined && (!Number.isInteger(parsedYear) || parsedYear < 1900 || parsedYear > 2100)) {
      setError('年份须为 1900–2100 之间的整数。');
      return;
    }

    const inferred = inferProviderAndExternalId(cleanUrl, '', '');

    setSubmitting(true);
    try {
      // Always send skip_auto_advance: true so Quick-Add NEVER accidentally triggers full 7-stage INDEXED backfill
      const imported = await paperWorkspaceApi.importLiteratureCollection({
        items: [
          {
            provider: inferred.provider,
            external_id: inferred.externalId,
            title: cleanTitle,
            abstract: abstractText.trim() || undefined,
            authors,
            year: parsedYear,
            source_url: inferred.normalizedUrl,
            rights_class: rightsClass,
          },
        ],
        skip_auto_advance: true,
      });

      const firstResult = imported.results[0];
      if (!firstResult) {
        throw new Error('文献入库未返回有效记录 ID。');
      }
      const litId = firstResult.literature_id;

      if (canIncludeInPaper && includeInCurrentPaper && activeWorkspace?.literature_topic_id) {
        await paperWorkspaceApi.upsertTopicLiteratureScope(
          activeWorkspace.literature_topic_id,
          litId,
          'in_scope',
        );
      }

      if (localPdfPath.trim()) {
        await paperWorkspaceApi.registerLocalPdfAsset(litId, localPdfPath.trim(), rightsClass);
      }

      // Bounded preprocessing strictly gated on user opt-in, rightsClass, and abstract/PDF source availability
      if (runBoundedPreprocess) {
        const hasRights = rightsClass !== 'RESTRICTED';
        const hasSource = Boolean(abstractText.trim() || localPdfPath.trim());
        if (hasRights && hasSource) {
          await paperWorkspaceApi.triggerBoundedContentProcessing(litId, [
            'ABSTRACT_READY',
            'FULLTEXT_PREPROCESSED',
          ]);
        }
      }

      await onCompleted();
      setSourceUrl('');
      setTitle('');
      setAuthorsText('');
      setYearText('');
      setAbstractText('');
      setLocalPdfPath('');
      setRunBoundedPreprocess(false);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="pw-modal-backdrop" role="dialog" aria-modal="true" aria-label="快速添加文献">
      <div className="pw-modal">
        <div className="pw-modal-head">
          <h3>快速添加文献</h3>
          <button type="button" className="pw-icon-btn" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>

        <div className="pw-modal-body pw-scroll">
          {error && <div className="pw-decision-callout danger">{error}</div>}
          {feedback && <div className="pw-decision-callout">{feedback}</div>}

          <div className="pw-seg-tabs" role="tablist" aria-label="快速添加方式">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'new_record'}
              className={`pw-seg-tab${mode === 'new_record' ? ' active' : ''}`}
              onClick={() => {
                setMode('new_record');
                setError(null);
              }}
            >
              导入新文献
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'attach_existing'}
              className={`pw-seg-tab${mode === 'attach_existing' ? ' active' : ''}`}
              onClick={() => {
                setMode('attach_existing');
                setError(null);
              }}
            >
              挂载到已有文献记录
            </button>
          </div>

          {mode === 'new_record' ? (
            <>
              <div className="pw-action-row">
                <button type="button" className="pw-btn" onClick={() => void handleImportLocalBibFile()}>
                  从本地文件导入题录（BibTeX / RIS / JSON / CSV）
                </button>
              </div>

              <div className="pw-field">
                <label className="pw-field-label" htmlFor="qa-url">
                  来源链接（必填 · DOI / arXiv / HTTP(S)）
                </label>
                <input
                  id="qa-url"
                  className="pw-input"
                  placeholder="https://arxiv.org/abs/2405.01234 或 https://doi.org/10.xxxx/..."
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                />
              </div>

              <div className="pw-field">
                <label className="pw-field-label" htmlFor="qa-title">论文标题（必填）</label>
                <input
                  id="qa-title"
                  className="pw-input"
                  placeholder="输入论文完整标题"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div className="pw-field-row">
                <div className="pw-field pw-field-grow-2">
                  <label className="pw-field-label" htmlFor="qa-authors">作者（逗号分隔）</label>
                  <input
                    id="qa-authors"
                    className="pw-input"
                    placeholder="Alice Smith, Bob Lee"
                    value={authorsText}
                    onChange={(e) => setAuthorsText(e.target.value)}
                  />
                </div>
                <div className="pw-field pw-field-grow-1">
                  <label className="pw-field-label" htmlFor="qa-year">年份</label>
                  <input
                    id="qa-year"
                    className="pw-input"
                    placeholder="2025"
                    value={yearText}
                    onChange={(e) => setYearText(e.target.value)}
                  />
                </div>
              </div>

              <div className="pw-field">
                <label className="pw-field-label" htmlFor="qa-abstract">摘要（可选）</label>
                <textarea
                  id="qa-abstract"
                  className="pw-textarea"
                  placeholder="粘贴可信来源摘要（用于摘要就绪校验）..."
                  value={abstractText}
                  onChange={(e) => setAbstractText(e.target.value)}
                />
              </div>
            </>
          ) : (
            <>
              <div className="pw-field">
                <label className="pw-field-label" htmlFor="qa-existing-search">
                  筛选已有文献记录（标题 / 作者 / DOI / arXiv）
                </label>
                <input
                  id="qa-existing-search"
                  type="search"
                  className="pw-input"
                  placeholder="输入关键词缩小范围..."
                  value={existingSearch}
                  onChange={(e) => setExistingSearch(e.target.value)}
                />
              </div>

              <div className="pw-field">
                <label className="pw-field-label" htmlFor="qa-existing-select">
                  选择要挂载 PDF 的文献记录（必填）
                </label>
                <select
                  id="qa-existing-select"
                  className="pw-select"
                  value={selectedLiteratureId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedLiteratureId(nextId);
                    const matched = existingItems.find((item) => item.literature_id === nextId);
                    if (matched) {
                      setRightsClass(matched.rights_class);
                    }
                  }}
                >
                  <option value="">
                    {loadingExisting
                      ? '正在读取文献库...'
                      : filteredExistingItems.length === 0
                        ? '-- 暂无可选文献记录 --'
                        : `-- 选择文献记录（共 ${filteredExistingItems.length} 条）--`}
                  </option>
                  {filteredExistingItems.map((item) => (
                    <option key={item.literature_id} value={item.literature_id}>
                      {item.title}
                      {item.year ? ` (${item.year})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          <div className="pw-field">
            <label className="pw-field-label" htmlFor="qa-rights">全文版权与处理权限</label>
            <select
              id="qa-rights"
              className="pw-select"
              value={rightsClass}
              onChange={(e) => setRightsClass(e.target.value as RightsClass)}
            >
              <option value="OA">开放获取（允许全文预处理）</option>
              <option value="USER_AUTH">个人已授权副本（允许全文预处理）</option>
              <option value="UNKNOWN">未确认版权</option>
              <option value="RESTRICTED">受限版权（仅保留题录与摘要）</option>
            </select>
          </div>

          <div className="pw-field">
            <label className="pw-field-label" htmlFor="qa-pdf">
              {mode === 'attach_existing' ? '挂载本地 PDF 全文（必填）' : '挂载本地 PDF 全文（可选）'}
            </label>
            <div className="pw-field-row">
              <input
                id="qa-pdf"
                className="pw-input"
                placeholder="本地 PDF 绝对路径"
                value={localPdfPath}
                onChange={(e) => setLocalPdfPath(e.target.value)}
              />
              {window.desktopApi?.selectLocalPdf && (
                <button type="button" className="pw-btn" onClick={() => void handlePickPdf()}>
                  选择 PDF
                </button>
              )}
            </div>
          </div>

          <label className="pw-check-row">
            <input
              type="checkbox"
              disabled={!canIncludeInPaper}
              checked={canIncludeInPaper && includeInCurrentPaper}
              onChange={(e) => setIncludeInCurrentPaper(e.target.checked)}
            />
            <span>
              {canIncludeInPaper
                ? `同时纳入当前论文「${activeWorkspace?.display_title}」的文献范围`
                : '当前论文尚未绑定文献主题作用域，本次将保留在全局文献库'}
            </span>
          </label>

          <label className="pw-check-row">
            <input
              type="checkbox"
              checked={runBoundedPreprocess}
              onChange={(e) => setRunBoundedPreprocess(e.target.checked)}
            />
            <span>
              {mode === 'attach_existing'
                ? '挂载后仅执行有界摘要与全文预处理（默认不勾选；版权受限时自动跳过）'
                : '入库后仅执行有界摘要与全文预处理（默认不勾选；版权受限或缺少摘要/PDF 时自动跳过）'}
            </span>
          </label>
        </div>

        <div className="pw-modal-foot">
          <button type="button" className="pw-btn" onClick={onClose} disabled={submitting}>
            取消
          </button>
          <button
            type="button"
            className="pw-btn primary"
            disabled={submitting}
            onClick={() => void handleSubmit()}
          >
            {submitting
              ? mode === 'attach_existing'
                ? '正在挂载...'
                : '正在入库...'
              : mode === 'attach_existing'
                ? '挂载 PDF 到所选文献'
                : '添加到文献库'}
          </button>
        </div>
      </div>
    </div>
  );
}
