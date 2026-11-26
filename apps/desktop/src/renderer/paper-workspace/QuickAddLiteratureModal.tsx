import { useEffect, useRef, useState, type DragEvent } from 'react';
import type { PaperWorkspaceRecord } from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type {
  LiteratureOverviewItem,
  LiteratureProvider,
  RightsClass,
} from '@paper-engineering-assistant/shared/research-lifecycle/literature-contracts';
import { isDesktopClientAvailable, paperWorkspaceApi } from './paper-workspace-api';

const BIBLIOGRAPHY_DROP_EXTENSIONS = new Set(['.bib', '.bibtex', '.ris', '.json', '.csv', '.txt']);

function getLowerExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  return idx >= 0 ? fileName.slice(idx).toLowerCase() : '';
}

export interface QuickAddLiteratureModalProps {
  open: boolean;
  activeWorkspace: PaperWorkspaceRecord | null;
  onClose: () => void;
  onCompleted: () => Promise<void>;
}

type QuickAddMode = 'new_record' | 'attach_existing' | 'zotero';

const CATALOG_PAGE_SIZE = 50;

function inferProviderAndIdentifiers(
  sourceUrl: string,
  explicitDoi: string,
  explicitArxivId: string,
  importedProvider?: string,
  importedExternalId?: string,
): {
  provider: LiteratureProvider;
  externalId: string;
  normalizedUrl: string;
  doi?: string;
  arxivId?: string;
} {
  const extractDoiFromInput = (value: string): string => {
    const trimmed = value.trim();
    if (!trimmed) return '';
    // R44-P2-5 & R45-P2-1: Strip query/fragment ONLY from doi.org / dx.doi.org resolver URLs
    // before decoding, so bare DOI values preserve literal `?` / `#` characters verbatim.
    if (/^https?:\/\/(?:dx\.)?doi\.org\//i.test(trimmed)) {
      try {
        const parsed = new URL(trimmed);
        let pathDoi = parsed.pathname.replace(/^\/+/, '').trim();
        try {
          pathDoi = decodeURIComponent(pathDoi);
        } catch {
          // Keep raw pathname if percent-encoding is malformed.
        }
        return pathDoi.replace(/^doi:\s*/i, '').trim();
      } catch {
        return trimmed
          .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
          .replace(/[?#].*$/, '')
          .replace(/^doi:\s*/i, '')
          .trim();
      }
    }
    return trimmed
      .replace(/^doi:\s*/i, '')
      .trim();
  };
  const trimmedDoi = extractDoiFromInput(explicitDoi);
  const trimmedArxiv = explicitArxivId
    .trim()
    .replace(/^https?:\/\/arxiv\.org\/(?:abs|pdf)\//i, '')
    .replace(/[?#].*$/, '')
    .replace(/^arxiv:\s*/i, '')
    .replace(/\.pdf$/i, '')
    .trim();
  const trimmedUrl = sourceUrl.trim();

  // R45-P3-1: Recognize both modern numeric (2405.01234v2) and legacy subject-prefixed
  // (hep-th/9901001, math.GT/0309136v2) arXiv IDs and /abs/ or /pdf/ URLs.
  const arxivUrlMatch = trimmedUrl.match(
    /arxiv\.org\/(?:abs|pdf)\/((?:[0-9]{4}\.[0-9]{4,5}|[a-z-]+(?:\.[a-z-]+)?\/[0-9]{7})(?:v\d+)?)(?:\.pdf)?(?:[?#].*)?$/i,
  );
  const bareArxivMatch = !arxivUrlMatch
    ? trimmedUrl.match(
        /^(?:arxiv:\s*)?((?:[0-9]{4}\.[0-9]{4,5}|[a-z-]+(?:\.[a-z-]+)?\/[0-9]{7})(?:v\d+)?)$/i,
      )
    : null;
  const doiFromUrlPath = /^https?:\/\/(?:dx\.)?doi\.org\//i.test(trimmedUrl)
    ? extractDoiFromInput(trimmedUrl)
    : '';
  const bareDoiMatch = !doiFromUrlPath
    ? trimmedUrl.match(/^(?:doi:\s*)?(10\.\d{4,9}\/\S+)$/i)
    : null;

  const urlArxiv = arxivUrlMatch?.[1]?.replace(/\.pdf$/i, '') || bareArxivMatch?.[1] || undefined;
  const urlDoi = (doiFromUrlPath && /^10\.\d{4,9}\/\S+$/i.test(doiFromUrlPath)
    ? doiFromUrlPath
    : bareDoiMatch?.[1]) || undefined;

  // R14-P2-5: Prefer identifiers parsed directly from the current source locator so a stale
  // hidden DOI/arXiv/externalId from an earlier paper can never hijack a newly edited locator.
  const canonicalArxiv = urlArxiv || (!urlDoi ? trimmedArxiv || undefined : undefined);
  const canonicalDoi = urlDoi || trimmedDoi || undefined;
  const locatorMatchesExternalId =
    Boolean(importedExternalId?.trim())
    && (
      (canonicalArxiv && importedExternalId!.trim().toLowerCase() === canonicalArxiv.toLowerCase())
      || (canonicalDoi && importedExternalId!.trim().toLowerCase() === canonicalDoi.toLowerCase())
      || (!urlArxiv && !urlDoi && Boolean(trimmedUrl) && importedExternalId!.trim() === trimmedUrl)
    );

  if (canonicalArxiv) {
    return {
      provider: 'arxiv',
      externalId: locatorMatchesExternalId ? importedExternalId!.trim() : canonicalArxiv,
      normalizedUrl: /^https?:\/\//i.test(trimmedUrl)
        ? trimmedUrl
        : `https://arxiv.org/abs/${canonicalArxiv}`,
      arxivId: canonicalArxiv,
      ...(canonicalDoi ? { doi: canonicalDoi } : {}),
    };
  }
  if (canonicalDoi) {
    const encodedDoiUrl = `https://doi.org/${encodeURI(canonicalDoi).replace(/\?/g, '%3F').replace(/#/g, '%23')}`;
    return {
      provider: 'crossref',
      externalId: locatorMatchesExternalId ? importedExternalId!.trim() : canonicalDoi,
      normalizedUrl:
        /^https?:\/\//i.test(trimmedUrl) && !/^https?:\/\/(?:dx\.)?doi\.org\//i.test(trimmedUrl)
          ? trimmedUrl
          : encodedDoiUrl,
      doi: canonicalDoi,
    };
  }
  const allowedProviders: LiteratureProvider[] = [
    'crossref',
    'arxiv',
    'manual',
    'web',
    'zotero',
  ];
  const resolvedProvider: LiteratureProvider =
    importedProvider && allowedProviders.includes(importedProvider as LiteratureProvider)
      ? (importedProvider as LiteratureProvider)
      : 'manual';
  return {
    provider: resolvedProvider,
    externalId:
      importedExternalId?.trim() && (!trimmedUrl || locatorMatchesExternalId)
        ? importedExternalId.trim()
        : trimmedUrl || `manual_${Date.now()}`,
    normalizedUrl: trimmedUrl,
  };
}

function authorsRequireSemicolonDelimiter(authors: string[]): boolean {
  return authors.some((a) => /[,，]/.test(a));
}

function formatAuthorsForInput(authors: string[]): string {
  const cleaned = authors.map((a) => a.trim()).filter(Boolean);
  if (cleaned.length === 0) return '';
  return cleaned.join(authorsRequireSemicolonDelimiter(cleaned) ? '; ' : ', ');
}

function parseAuthorsInput(
  raw: string,
  preserved: string[] | null,
  preferSemicolon = false,
): string[] {
  if (preserved !== null) {
    return preserved.map((a) => a.trim()).filter(Boolean);
  }
  const delimiter = preferSemicolon || /[;；\n]/.test(raw) ? /[;；\n]+/ : /[,，]+/;
  return raw
    .split(delimiter)
    .map((a) => a.trim())
    .filter(Boolean);
}

export function QuickAddLiteratureModal({
  open,
  activeWorkspace,
  onClose,
  onCompleted,
}: QuickAddLiteratureModalProps) {
  const desktopWriteReady = isDesktopClientAvailable();
  const [mode, setMode] = useState<QuickAddMode>('new_record');
  const [sourceUrl, setSourceUrl] = useState('');
  const [title, setTitle] = useState('');
  const [authorsText, setAuthorsText] = useState('');
  const [preservedAuthors, setPreservedAuthors] = useState<string[] | null>(null);
  // R33-P3-1: Retain semicolon author separation after editing an imported citation whose author
  // names contain commas (e.g., single BibTeX author "Doe, Jane"), until cleared or replaced.
  const [authorsUseSemicolonDelimiter, setAuthorsUseSemicolonDelimiter] = useState(false);
  const [yearText, setYearText] = useState('');
  const [doiText, setDoiText] = useState('');
  const [arxivIdText, setArxivIdText] = useState('');
  const [importedProvider, setImportedProvider] = useState<string | undefined>(undefined);
  const [importedExternalId, setImportedExternalId] = useState<string | undefined>(undefined);
  const [importedTags, setImportedTags] = useState<string[]>([]);
  // R15-P2-7: Track which source locator autofilled the current metadata so editing the source
  // from Paper A to Paper B invalidates Paper A's autofilled title/authors/year/abstract/tags.
  const [autofilledSourceKey, setAutofilledSourceKey] = useState<string | null>(null);
  const [abstractText, setAbstractText] = useState('');
  // R49-P2-2: Keep citation-draft rights independent from existing-record attachment rights so
  // switching tabs never silently resets a RESTRICTED/USER_AUTH citation draft back to OA.
  const [newRightsClass, setNewRightsClass] = useState<RightsClass>('OA');
  const [attachRightsClass, setAttachRightsClass] = useState<RightsClass>('OA');
  const activeRightsClass = mode === 'attach_existing' ? attachRightsClass : newRightsClass;
  const setActiveRightsClass = (next: RightsClass) => {
    if (mode === 'attach_existing') {
      setAttachRightsClass(next);
    } else {
      setNewRightsClass(next);
    }
  };
  // R49-P2-4: Zotero preview & skip_auto_advance import state inside Quick Add.
  const [zoteroLibraryType, setZoteroLibraryType] = useState<'users' | 'groups'>('users');
  const [zoteroLibraryId, setZoteroLibraryId] = useState('');
  const [zoteroApiKey, setZoteroApiKey] = useState('');
  const [zoteroQuery, setZoteroQuery] = useState('');
  const [zoteroPreviewing, setZoteroPreviewing] = useState(false);
  const [zoteroPreviewItems, setZoteroPreviewItems] = useState<
    Array<{ title?: string; authors?: string[]; year?: number | null; source_url?: string }>
  >([]);
  const [zoteroPreviewCount, setZoteroPreviewCount] = useState<number | null>(null);
  const [localPdfPath, setLocalPdfPath] = useState('');
  // R20-P2-4: Bind pending PDF selection to the locator & title it was picked for (independently
  // of autofill) so replacing a manually entered citation requires explicit PDF reconfirmation.
  const [pdfBoundLocator, setPdfBoundLocator] = useState('');
  const [pdfBoundTitle, setPdfBoundTitle] = useState('');
  const [includeInCurrentPaper, setIncludeInCurrentPaper] = useState(true);
  const [runBoundedPreprocess, setRunBoundedPreprocess] = useState(false); // Default UNCHECKED per D11
  const [submitting, setSubmitting] = useState(false);
  const [resolvingIdentifier, setResolvingIdentifier] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [userAuthProcessingEnabled, setUserAuthProcessingEnabled] = useState<boolean>(false);

  // Existing-record PDF attachment state (D11) with server-side search & pagination
  const [existingItems, setExistingItems] = useState<LiteratureOverviewItem[]>([]);
  const [existingTotalCount, setExistingTotalCount] = useState(0);
  // R39-P2-3: Track consumed server offset independently of deduplicated row count.
  const [existingNextOffset, setExistingNextOffset] = useState(0);
  const [existingExhausted, setExistingExhausted] = useState(false);
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [loadingMoreExisting, setLoadingMoreExisting] = useState(false);
  const [existingSearch, setExistingSearch] = useState('');
  const [debouncedExistingSearch, setDebouncedExistingSearch] = useState('');
  const [selectedLiteratureId, setSelectedLiteratureId] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [processingDrop, setProcessingDrop] = useState(false);
  const dragDepthRef = useRef(0);
  const fileIntakeGenRef = useRef(0);
  const identifierLookupGenRef = useRef(0);
  const selectedLiteratureIdRef = useRef('');
  selectedLiteratureIdRef.current = selectedLiteratureId;

  const invalidatePendingIdentifierLookup = () => {
    identifierLookupGenRef.current += 1;
    setResolvingIdentifier(false);
  };

  const invalidatePendingFileIntake = () => {
    fileIntakeGenRef.current += 1;
    setProcessingDrop(false);
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedExistingSearch(existingSearch.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [existingSearch]);

  const catalogQueryGenRef = useRef(0);

  // R11-P2-6: Fetch backend effective USER_AUTH processing capability whenever the modal opens
  useEffect(() => {
    if (!open) {
      dragDepthRef.current = 0;
      setDragActive(false);
      fileIntakeGenRef.current += 1;
      setProcessingDrop(false);
      identifierLookupGenRef.current += 1;
      setResolvingIdentifier(false);
      return;
    }
    let active = true;
    void paperWorkspaceApi
      .getLiteratureCatalog({ limit: 1, offset: 0 })
      .then((res) => {
        if (!active) return;
        setUserAuthProcessingEnabled(Boolean(res.user_auth_content_processing_enabled));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open || mode !== 'attach_existing') {
      catalogQueryGenRef.current += 1;
      return;
    }
    const queryGen = ++catalogQueryGenRef.current;
    let active = true;
    setLoadingExisting(true);
    setLoadingMoreExisting(false);
    void paperWorkspaceApi
      .getLiteratureCatalog({
        q: debouncedExistingSearch || undefined,
        limit: CATALOG_PAGE_SIZE,
        offset: 0,
      })
      .then((res) => {
        if (!active || queryGen !== catalogQueryGenRef.current) return;
        const nextItems = res.items ?? [];
        const nextTotal = res.total_count ?? nextItems.length;
        setExistingItems(nextItems);
        setExistingTotalCount(nextTotal);
        setExistingNextOffset(nextItems.length);
        setExistingExhausted(nextItems.length === 0 || nextItems.length >= nextTotal);
        setUserAuthProcessingEnabled(Boolean(res.user_auth_content_processing_enabled));
        // R28-P2-3: If refreshing the catalog search invalidates the previously selected record,
        // clear any PDF and pending drop bound to that record so selecting a different record on
        // the new page can never silently inherit the previous record's PDF.
        const prevSelected = selectedLiteratureIdRef.current;
        if (prevSelected && !nextItems.some((item) => item.literature_id === prevSelected)) {
          invalidatePendingFileIntake();
          clearLocalPdf();
          setSelectedLiteratureId('');
        }
      })
      .catch((err) => {
        if (!active || queryGen !== catalogQueryGenRef.current) return;
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active && queryGen === catalogQueryGenRef.current) setLoadingExisting(false);
      });
    return () => {
      active = false;
    };
  }, [open, mode, debouncedExistingSearch]);

  if (!open) return null;

  const canIncludeInPaper = Boolean(activeWorkspace?.literature_topic_id);
  const hasMoreExisting = !existingExhausted && existingNextOffset < existingTotalCount;

  const handleLoadMoreExisting = async () => {
    if (loadingMoreExisting || !hasMoreExisting) return;
    // R9-P3-1: Capture active query generation so late Load More responses from a superseded
    // search query are discarded rather than appended onto the new search results.
    const queryGen = catalogQueryGenRef.current;
    const reqOffset = existingNextOffset;
    setLoadingMoreExisting(true);
    try {
      const res = await paperWorkspaceApi.getLiteratureCatalog({
        q: debouncedExistingSearch || undefined,
        limit: CATALOG_PAGE_SIZE,
        offset: reqOffset,
      });
      if (queryGen !== catalogQueryGenRef.current) return;
      const pageItems = res.items ?? [];
      const nextOffset = reqOffset + pageItems.length;
      const updatedTotal = res.total_count ?? existingTotalCount;
      setExistingItems((prev) => {
        const seen = new Set(prev.map((item) => item.literature_id));
        const next = [...prev];
        for (const item of pageItems) {
          if (!seen.has(item.literature_id)) {
            next.push(item);
          }
        }
        return next;
      });
      setExistingTotalCount(updatedTotal);
      setExistingNextOffset(nextOffset);
      setExistingExhausted(pageItems.length === 0 || nextOffset >= updatedTotal);
    } catch (err) {
      if (queryGen !== catalogQueryGenRef.current) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (queryGen === catalogQueryGenRef.current) {
        setLoadingMoreExisting(false);
      }
    }
  };

  const applyParsedLiteratureImportResponse = (
    res: {
      canceled: boolean;
      format?: string;
      items?: unknown[];
      error?: string;
    },
    options?: { keepPendingPdfNotice?: boolean },
  ): { locator: string; title: string } | null => {
    if (res.canceled) return null;
    if (res.error) {
      setError(res.error);
      return null;
    }
    const first = res.items?.[0] as
      | {
          title: string;
          authors: string[];
          year?: number;
          source_url: string;
          abstract?: string;
          doi?: string;
          arxiv_id?: string;
          provider?: string;
          external_id?: string;
          tags?: string[];
          rights_class?: RightsClass;
        }
      | undefined;
    if (!first) {
      setError('未能从所选文件中解析出有效文献条目。');
      return null;
    }
    const nextTitle = first.title ?? '';
    const nextSourceUrl = first.source_url ?? '';
    // R27-P2-2: Discard any in-flight DOI/arXiv lookup once a newer local citation is loaded.
    invalidatePendingIdentifierLookup();
    setTitle(nextTitle);
    const parsedList = Array.isArray(first.authors)
      ? first.authors.map((a) => a.trim()).filter(Boolean)
      : [];
    setAuthorsText(formatAuthorsForInput(parsedList));
    setPreservedAuthors(parsedList.length > 0 ? parsedList : null);
    setAuthorsUseSemicolonDelimiter(authorsRequireSemicolonDelimiter(parsedList));
    setYearText(first.year ? String(first.year) : '');
    setSourceUrl(nextSourceUrl);
    setDoiText(first.doi ?? '');
    setArxivIdText(first.arxiv_id ?? '');
    setImportedProvider(first.provider);
    setImportedExternalId(first.external_id);
    setImportedTags(Array.isArray(first.tags) ? first.tags : []);
    // R6-P2-8: Reset optional fields unconditionally so loading a second citation file without
    // an abstract or rights_class never retains metadata from the previously loaded file.
    setNewRightsClass(first.rights_class ?? 'OA');
    setAbstractText(first.abstract ?? '');
    setAutofilledSourceKey(nextSourceUrl.trim() || first.doi?.trim() || first.arxiv_id?.trim() || '__imported__');
    // R17-P2-4: Clear previously attached local PDF when loading a different citation from file.
    const hadPdf = Boolean(localPdfPath.trim());
    if (hadPdf) clearLocalPdf();
    if (!options?.keepPendingPdfNotice) {
      setFeedback(
        `已从本地 ${res.format?.toUpperCase() ?? ''} 文件载入首条题录，核对后即可入库。${hadPdf ? '（已清除先前选择的本地 PDF，请确认后重新挂载）' : ''}`,
      );
    }
    return { locator: nextSourceUrl.trim(), title: nextTitle.trim() };
  };

  const handleImportLocalBibFile = async () => {
    if (submitting) return;
    setError(null);
    const parseFn = window.desktopApi?.selectAndParseLiteratureImportFile;
    if (!parseFn) {
      setError('本地文件解析仅在桌面客户端中可用。');
      return;
    }
    const opGen = ++fileIntakeGenRef.current;
    setProcessingDrop(false);
    const res = await parseFn();
    if (opGen !== fileIntakeGenRef.current) return;
    applyParsedLiteratureImportResponse(res);
  };

  const clearLocalPdf = () => {
    setLocalPdfPath('');
    setPdfBoundLocator('');
    setPdfBoundTitle('');
  };

  const bindLocalPdf = (
    nextPath: string,
    override?: { locator?: string; title?: string },
  ) => {
    setLocalPdfPath(nextPath);
    if (nextPath.trim()) {
      setPdfBoundLocator((override?.locator ?? sourceUrl).trim());
      setPdfBoundTitle((override?.title ?? title).trim());
    } else {
      setPdfBoundLocator('');
      setPdfBoundTitle('');
    }
  };

  const handleModalDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setDragActive(true);
  };

  const handleModalDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = desktopWriteReady && !submitting ? 'copy' : 'none';
    }
  };

  const handleModalDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setDragActive(false);
    }
  };

  const handleModalDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setDragActive(false);

    if (!desktopWriteReady) {
      setError('当前处于浏览器只读预览模式，拖拽导入本地题录或 PDF 仅在 Electron 桌面客户端中可用。');
      return;
    }
    if (processingDrop || submitting) {
      return;
    }

    const droppedFiles = Array.from(e.dataTransfer?.files ?? []);
    if (droppedFiles.length === 0) {
      return;
    }

    const bibFiles: File[] = [];
    const pdfFiles: File[] = [];
    const unsupportedNames: string[] = [];

    for (const file of droppedFiles) {
      const ext = getLowerExtension(file.name);
      if (ext === '.pdf') {
        pdfFiles.push(file);
      } else if (BIBLIOGRAPHY_DROP_EXTENSIONS.has(ext)) {
        bibFiles.push(file);
      } else {
        unsupportedNames.push(file.name || '未知文件');
      }
    }

    if (unsupportedNames.length > 0) {
      setError(
        `不支持的文件格式（${unsupportedNames.join('、')}）。支持拖入 BibTeX / RIS / JSON / CSV / TXT 题录或 .pdf 本地全文。`,
      );
      return;
    }
    if (bibFiles.length > 1 || pdfFiles.length > 1) {
      setError('一次最多拖入 1 个题录文件与 1 个本地 PDF 文件。');
      return;
    }

    const opGen = ++fileIntakeGenRef.current;
    setError(null);
    setFeedback(null);
    setProcessingDrop(true);
    try {
      let loadedCitation: { locator: string; title: string } | null = null;
      let effectiveMode: QuickAddMode = mode;

      if (bibFiles.length === 1) {
        const parseDropFn = window.desktopApi?.parseDroppedLiteratureImportFile;
        if (!parseDropFn) {
          setError('本地题录拖拽解析仅在 Electron 桌面客户端中可用。');
          return;
        }
        if (effectiveMode !== 'new_record') {
          clearLocalPdf();
          setMode('new_record');
          effectiveMode = 'new_record';
        }
        const parsedRes = await parseDropFn(bibFiles[0]!);
        if (opGen !== fileIntakeGenRef.current) {
          return;
        }
        loadedCitation = applyParsedLiteratureImportResponse(parsedRes, {
          keepPendingPdfNotice: pdfFiles.length === 1,
        });
        if (!loadedCitation) {
          return;
        }
      }

      if (pdfFiles.length === 1) {
        const resolvePdfFn = window.desktopApi?.resolveDroppedLocalPdf;
        if (!resolvePdfFn) {
          setError('本地 PDF 拖拽校验仅在 Electron 桌面客户端中可用，请使用“选择 PDF”按钮。');
          return;
        }
        const pdfRes = await resolvePdfFn(pdfFiles[0]!);
        if (opGen !== fileIntakeGenRef.current) {
          return;
        }
        if (pdfRes.error || !pdfRes.file_path) {
          setError(pdfRes.error ?? '无法解析拖入的本地 PDF 文件路径。');
          return;
        }
        bindLocalPdf(
          pdfRes.file_path,
          loadedCitation ? { locator: loadedCitation.locator, title: loadedCitation.title } : undefined,
        );
        const fileName = pdfFiles[0]!.name || pdfRes.file_path;
        if (loadedCitation) {
          setFeedback(`已同时载入题录与本地 PDF（${fileName}），请核对文献信息后点击“添加到文献库”。`);
        } else if (effectiveMode === 'attach_existing') {
          setFeedback(`已载入本地 PDF（${fileName}），请在上方确认要挂载的已有文献记录后再提交。`);
        } else {
          setFeedback(
            `已载入本地 PDF（${fileName}）。请补充或确认对应的 DOI / arXiv 与标题后提交入库；若要挂载到已有文献，请先切换至“挂载到已有文献记录”后再拖入或选择该 PDF。`,
          );
        }
      }
    } catch (err) {
      if (opGen === fileIntakeGenRef.current) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (opGen === fileIntakeGenRef.current) {
        setProcessingDrop(false);
      }
    }
  };

  const pdfNeedsReconfirm =
    mode === 'new_record'
    && Boolean(localPdfPath.trim())
    && (
      (Boolean(pdfBoundLocator) && sourceUrl.trim() !== pdfBoundLocator)
      || (Boolean(pdfBoundTitle) && title.trim() !== pdfBoundTitle)
    );

  const handlePickPdf = async () => {
    if (submitting) return;
    const opGen = ++fileIntakeGenRef.current;
    setProcessingDrop(false);
    const picked = await window.desktopApi?.selectLocalPdf?.({ title: '挂载本地全文 PDF' });
    if (opGen !== fileIntakeGenRef.current) return;
    if (picked) bindLocalPdf(picked);
  };

  const currentInferred = inferProviderAndIdentifiers(
    sourceUrl,
    doiText,
    arxivIdText,
    importedProvider,
    importedExternalId,
  );
  // R48-P2-4: Pass explicit doi.org / dx.doi.org resolver URLs intact to identifier resolution
  // so backend prose-punctuation fallback only applies to bare DOI strings pasted from prose.
  const buildLookupIdentifier = (
    rawInput: string,
    inferredIds: { arxivId?: string; doi?: string },
  ): string | null => {
    if (inferredIds.arxivId) {
      return inferredIds.arxivId;
    }
    if (inferredIds.doi) {
      const trimmedInput = rawInput.trim();
      if (/^https?:\/\/(?:dx\.)?doi\.org\//i.test(trimmedInput)) {
        return trimmedInput;
      }
      return inferredIds.doi;
    }
    return null;
  };
  const resolvableIdentifier = buildLookupIdentifier(sourceUrl, currentInferred);

  const handleSourceUrlChange = (nextValue: string) => {
    invalidatePendingIdentifierLookup();
    invalidatePendingFileIntake();
    setSourceUrl(nextValue);
    // R14-P2-5, R15-P2-7, R17-P2-4 & R20-P2-4: Clear derived hidden citation identity, autofilled
    // metadata, AND any previously selected local PDF bound to a different locator (even for
    // manually entered citations) so Paper A's PDF is never silently submitted for Paper B.
    setDoiText('');
    setArxivIdText('');
    setImportedProvider(undefined);
    setImportedExternalId(undefined);
    const hadPdf = Boolean(localPdfPath.trim());
    const boundLocatorChanged =
      hadPdf && Boolean(pdfBoundLocator) && nextValue.trim() !== pdfBoundLocator;
    if (autofilledSourceKey !== null && nextValue.trim() !== autofilledSourceKey) {
      setTitle('');
      setAuthorsText('');
      setPreservedAuthors(null);
      setAuthorsUseSemicolonDelimiter(false);
      setYearText('');
      setAbstractText('');
      setImportedTags([]);
      if (hadPdf) clearLocalPdf();
      setAutofilledSourceKey(null);
      setFeedback(
        hadPdf ? '来源链接/标识符已变更，已清除原题录与本地 PDF 附件，请确认后重新挂载。' : null,
      );
    } else if (boundLocatorChanged) {
      clearLocalPdf();
      setFeedback('来源链接/标识符已变更，已清除原本地 PDF 附件，请确认后重新挂载。');
    }
  };

  const handleResolveIdentifier = async () => {
    if (!desktopWriteReady || !resolvableIdentifier || resolvingIdentifier || submitting) return;
    const lookupGen = ++identifierLookupGenRef.current;
    setError(null);
    setFeedback(null);
    setResolvingIdentifier(true);
    try {
      const res = await paperWorkspaceApi.resolveLiteratureIdentifier(resolvableIdentifier);
      // R27-P2-2: Discard late identifier lookup results if a newer citation was loaded or draft changed.
      if (lookupGen !== identifierLookupGenRef.current) {
        return;
      }
      if (res.resolved) {
        const item = res.item;
        const resolvedAuthors = item.authors.map((a) => a.trim()).filter(Boolean);
        setTitle(item.title);
        setAuthorsText(formatAuthorsForInput(resolvedAuthors));
        setPreservedAuthors(resolvedAuthors.length > 0 ? resolvedAuthors : null);
        setAuthorsUseSemicolonDelimiter(authorsRequireSemicolonDelimiter(resolvedAuthors));
        setYearText(item.year ? String(item.year) : '');
        setDoiText(item.doi ?? '');
        setArxivIdText(item.arxiv_id ?? '');
        setSourceUrl(item.source_url);
        setAbstractText(item.abstract ?? '');
        setImportedProvider(item.provider);
        setImportedExternalId(item.external_id);
        setImportedTags([]);
        setAutofilledSourceKey(item.source_url.trim());
        const hadPdf = Boolean(localPdfPath.trim());
        if (hadPdf) clearLocalPdf();
        setFeedback(
          `已自动解析 ${item.provider === 'arxiv' ? 'arXiv' : 'Crossref DOI'} 题录，可在下方核对或修改后入库。${hadPdf ? '（已清除先前选择的本地 PDF，请确认后重新挂载）' : ''}`,
        );
      } else {
        if (res.source_url) setSourceUrl(res.source_url);
        setDoiText(res.doi ?? '');
        setArxivIdText(res.arxiv_id ?? '');
        setImportedProvider(undefined);
        setImportedExternalId(undefined);
        setAutofilledSourceKey(null);
        setError(res.reason_message);
      }
    } catch (err) {
      if (lookupGen === identifierLookupGenRef.current) {
        setError(`题录自动识别失败（${err instanceof Error ? err.message : String(err)}），请手动补充标题后入库。`);
      }
    } finally {
      if (lookupGen === identifierLookupGenRef.current) {
        setResolvingIdentifier(false);
      }
    }
  };

  const handleSubmit = async () => {
    if (!desktopWriteReady) {
      setError('当前处于浏览器只读预览模式，文献入库与 PDF 挂载仅在 Electron 桌面客户端中可用。');
      return;
    }
    if (processingDrop) {
      setError('正在解析拖入文件，请稍候完成后再提交。');
      return;
    }
    if (pdfNeedsReconfirm) {
      setError('题录信息已变更，请先确认待挂载的本地 PDF 属于当前文献，或清除后重新选择 PDF。');
      return;
    }
    setError(null);
    setFeedback(null);

    if (mode === 'attach_existing') {
      if (
        !selectedLiteratureId
        || !existingItems.some((item) => item.literature_id === selectedLiteratureId)
      ) {
        setError('请先从当前可见列表中选择一条已有文献记录。');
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
          attachRightsClass,
        );

        if (canIncludeInPaper && includeInCurrentPaper && activeWorkspace?.literature_topic_id) {
          await paperWorkspaceApi.upsertTopicLiteratureScope(
            activeWorkspace.literature_topic_id,
            selectedLiteratureId,
            'in_scope',
          );
        }

        // R11-P2-6: Check backend's effective rights gate and post-attachment readiness before
        // queuing bounded preprocessing; never enqueue a blocked USER_AUTH/RESTRICTED fulltext job.
        let skippedNotice: string | null = null;
        if (runBoundedPreprocess) {
          const cp = await paperWorkspaceApi.getLiteratureContentProcessing(selectedLiteratureId);
          const deepAllowed = cp.deep_stage_rights
            ? cp.deep_stage_rights.allowed
            : attachRightsClass !== 'RESTRICTED' && (attachRightsClass !== 'USER_AUTH' || userAuthProcessingEnabled);
          const hasPdf = cp.has_authoritative_fulltext_asset ?? Boolean(localPdfPath.trim());
          const stages: Array<'ABSTRACT_READY' | 'FULLTEXT_PREPROCESSED'> = [];
          if (cp.state.abstract_ready || (hasPdf && deepAllowed)) {
            stages.push('ABSTRACT_READY');
          }
          if (deepAllowed && hasPdf) {
            stages.push('FULLTEXT_PREPROCESSED');
          }
          let runRespStatus: string | null = null;
          let runRespReason: string | null = null;
          if (stages.length > 0) {
            const runResp = await paperWorkspaceApi.triggerBoundedContentProcessing(
              selectedLiteratureId,
              stages,
            );
            runRespStatus = runResp.run?.status ?? null;
            runRespReason = runResp.run?.error_message || runResp.run?.error_code || null;
          }
          // R46-P2-5: Report when backend returns SKIPPED (e.g. an existing in-flight run blocked
          // queuing stages for the newly attached PDF) or FAILED instead of silently closing.
          if (runRespStatus === 'SKIPPED' || runRespStatus === 'FAILED') {
            const detail =
              runRespReason || '当前文献已有正在执行中的处理任务，本次预处理未入队。';
            skippedNotice = `PDF 挂载已完成，但预处理未入队（状态：${runRespStatus}）：${detail} 请待现有任务结束后再手动重新触发预处理。`;
          } else if (!deepAllowed || !hasPdf) {
            const reason =
              !deepAllowed
                ? (cp.deep_stage_rights?.reason_message || '当前版权策略禁止自动执行全文预处理。')
                : '未检测到可处理的 PDF 全文资产。';
            skippedNotice =
              stages.length > 0
                ? `PDF 挂载已完成（已执行摘要阶段）；全文预处理已跳过：${reason}`
                : `PDF 挂载已完成；未触发全文预处理：${reason}`;
          }
        }

        await onCompleted();
        setSelectedLiteratureId('');
        setExistingSearch('');
        setAttachRightsClass('OA');
        clearLocalPdf();
        setRunBoundedPreprocess(false);
        if (skippedNotice) {
          setFeedback(skippedNotice);
        } else {
          onClose();
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'zotero') {
      const libId = zoteroLibraryId.trim();
      if (!libId) {
        setError('请填写 Zotero Library ID。');
        return;
      }
      setSubmitting(true);
      try {
        const imported = await paperWorkspaceApi.importZoteroCollection({
          library_type: zoteroLibraryType,
          library_id: libId,
          ...(zoteroApiKey.trim() ? { api_key: zoteroApiKey.trim() } : {}),
          ...(zoteroQuery.trim() ? { query: zoteroQuery.trim() } : {}),
          ...(canIncludeInPaper && includeInCurrentPaper && activeWorkspace?.literature_topic_id
            ? {
                topic_id: activeWorkspace.literature_topic_id,
                scope_status: 'in_scope' as const,
                scope_reason: 'Added via paper workspace Zotero quick add',
              }
            : {}),
          rights_class: newRightsClass,
          skip_auto_advance: true,
        });
        await onCompleted();
        const count = imported.imported_count ?? imported.results?.length ?? 0;
        setFeedback(`已从 Zotero 导入 ${count} 条文献（未触发自动全链路回填）。`);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    let cleanTitle = title.trim();
    let cleanUrl = sourceUrl.trim();
    let effectiveAuthorsText = authorsText;
    let effectivePreservedAuthors = preservedAuthors;
    let effectiveAuthorsUseSemicolon = authorsUseSemicolonDelimiter;
    let effectiveYearText = yearText;
    let effectiveDoiText = doiText;
    let effectiveArxivIdText = arxivIdText;
    let effectiveAbstractText = abstractText;
    let effectiveImportedProvider = importedProvider;
    let effectiveImportedExternalId = importedExternalId;

    let inferred = inferProviderAndIdentifiers(
      cleanUrl,
      effectiveDoiText,
      effectiveArxivIdText,
      effectiveImportedProvider,
      effectiveImportedExternalId,
    );

    // R13-P2-6 & R33-P2-2: Resolve bare DOI or arXiv inputs before rejecting a blank title,
    // guarding the async lookup with identifierLookupGenRef so any modal close or draft mutation
    // discards stale results instead of overwriting/importing an outdated paper.
    if (!cleanTitle && (inferred.arxivId || inferred.doi)) {
      const submitLookupGen = ++identifierLookupGenRef.current;
      setSubmitting(true);
      try {
        const lookupId = buildLookupIdentifier(cleanUrl, inferred)!;
        const resolved = await paperWorkspaceApi.resolveLiteratureIdentifier(lookupId);
        if (submitLookupGen !== identifierLookupGenRef.current) {
          setSubmitting(false);
          return;
        }
        if (!resolved.resolved) {
          if (resolved.source_url) setSourceUrl(resolved.source_url);
          if (resolved.doi) setDoiText(resolved.doi);
          if (resolved.arxiv_id) setArxivIdText(resolved.arxiv_id);
          setError(`${resolved.reason_message}`);
          setSubmitting(false);
          return;
        }
        const item = resolved.item;
        cleanTitle = item.title;
        cleanUrl = item.source_url;
        setTitle(item.title);
        setSourceUrl(item.source_url);
        // R16-P2-6: Record autofill provenance identically to explicit lookup so editing the
        // locator after a failed later step (e.g., unreadable PDF) clears these autofilled fields.
        setImportedTags([]);
        setAutofilledSourceKey(item.source_url.trim());
        if (!effectiveAuthorsText.trim() && item.authors.length > 0) {
          const resolvedAuthors = item.authors.map((a) => a.trim()).filter(Boolean);
          effectiveAuthorsText = formatAuthorsForInput(resolvedAuthors);
          effectivePreservedAuthors = resolvedAuthors.length > 0 ? resolvedAuthors : null;
          effectiveAuthorsUseSemicolon = authorsRequireSemicolonDelimiter(resolvedAuthors);
          setAuthorsText(effectiveAuthorsText);
          setPreservedAuthors(effectivePreservedAuthors);
          setAuthorsUseSemicolonDelimiter(effectiveAuthorsUseSemicolon);
        }
        if (!effectiveYearText.trim() && item.year) {
          effectiveYearText = String(item.year);
          setYearText(effectiveYearText);
        }
        effectiveDoiText = item.doi ?? '';
        setDoiText(effectiveDoiText);
        effectiveArxivIdText = item.arxiv_id ?? '';
        setArxivIdText(effectiveArxivIdText);
        if (!effectiveAbstractText.trim() && item.abstract) {
          effectiveAbstractText = item.abstract;
          setAbstractText(effectiveAbstractText);
        }
        effectiveImportedProvider = item.provider;
        effectiveImportedExternalId = item.external_id;
        setImportedProvider(item.provider);
        setImportedExternalId(item.external_id);
        inferred = inferProviderAndIdentifiers(
          cleanUrl,
          effectiveDoiText,
          effectiveArxivIdText,
          effectiveImportedProvider,
          effectiveImportedExternalId,
        );
      } catch (err) {
        if (submitLookupGen === identifierLookupGenRef.current) {
          setError(
            `无法自动解析该 DOI / arXiv 题录（${err instanceof Error ? err.message : String(err)}），请手动填写论文标题后重试。`,
          );
        }
        setSubmitting(false);
        return;
      }
    }

    if (!cleanTitle) {
      setError('请填写论文标题，或输入标准 DOI / arXiv 编号以自动解析题录。');
      setSubmitting(false);
      return;
    }

    if (!inferred.doi && !inferred.arxivId && !/^https?:\/\//i.test(inferred.normalizedUrl)) {
      setError('必须提供有效的来源定位符（DOI、arXiv ID 或 HTTP(S) URL），不支持无定位符的纯标题建档。');
      setSubmitting(false);
      return;
    }

    const authors = parseAuthorsInput(
      effectiveAuthorsText,
      effectivePreservedAuthors,
      effectiveAuthorsUseSemicolon,
    );
    const parsedYear = effectiveYearText.trim() ? Number(effectiveYearText.trim()) : undefined;
    if (parsedYear !== undefined && (!Number.isInteger(parsedYear) || parsedYear < 1900 || parsedYear > 2100)) {
      setError('年份须为 1900–2100 之间的整数。');
      setSubmitting(false);
      return;
    }

    setSubmitting(true);
    try {
      // Always send skip_auto_advance: true so Quick-Add NEVER accidentally triggers full 7-stage INDEXED backfill
      const imported = await paperWorkspaceApi.importLiteratureCollection({
        items: [
          {
            provider: inferred.provider,
            external_id: inferred.externalId,
            title: cleanTitle,
            abstract: effectiveAbstractText.trim() || undefined,
            authors,
            year: parsedYear,
            ...(inferred.doi ? { doi: inferred.doi } : {}),
            ...(inferred.arxivId ? { arxiv_id: inferred.arxivId } : {}),
            source_url: inferred.normalizedUrl,
            rights_class: newRightsClass,
            ...(importedTags.length > 0 ? { tags: importedTags } : {}),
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
        await paperWorkspaceApi.registerLocalPdfAsset(litId, localPdfPath.trim(), newRightsClass);
      }

      // R11-P2-6: Choose bounded preprocessing stages strictly from backend effective rights
      // and post-attachment readiness, informing the researcher when only import/attachment ran.
      let skippedNotice: string | null = null;
      if (runBoundedPreprocess) {
        const cp = await paperWorkspaceApi.getLiteratureContentProcessing(litId);
        const deepAllowed = cp.deep_stage_rights
          ? cp.deep_stage_rights.allowed
          : newRightsClass !== 'RESTRICTED' && (newRightsClass !== 'USER_AUTH' || userAuthProcessingEnabled);
        const hasPdf = cp.has_authoritative_fulltext_asset ?? Boolean(localPdfPath.trim());
        const hasAbstractOrEligiblePdf = Boolean(
          effectiveAbstractText.trim() || cp.state.abstract_ready || (hasPdf && deepAllowed),
        );
        const stages: Array<'ABSTRACT_READY' | 'FULLTEXT_PREPROCESSED'> = [];
        if (hasAbstractOrEligiblePdf) {
          stages.push('ABSTRACT_READY');
        }
        if (deepAllowed && hasPdf) {
          stages.push('FULLTEXT_PREPROCESSED');
        }
        let runRespStatus: string | null = null;
        let runRespReason: string | null = null;
        if (stages.length > 0) {
          const runResp = await paperWorkspaceApi.triggerBoundedContentProcessing(litId, stages);
          runRespStatus = runResp.run?.status ?? null;
          runRespReason = runResp.run?.error_message || runResp.run?.error_code || null;
        }
        // R46-P2-5: Report when backend returns SKIPPED (existing in-flight run blocked queuing)
        // or FAILED instead of closing the modal as if preprocessing had been queued.
        if (runRespStatus === 'SKIPPED' || runRespStatus === 'FAILED') {
          const detail =
            runRespReason || '当前文献已有正在执行中的处理任务，本次预处理未入队。';
          const subject = localPdfPath.trim() ? '文献入库与 PDF 挂载' : '文献入库';
          skippedNotice = `${subject}已完成，但预处理未入队（状态：${runRespStatus}）：${detail} 请待现有任务结束后再手动重新触发预处理。`;
        } else if (!deepAllowed && hasPdf) {
          const reason =
            cp.deep_stage_rights?.reason_message || '当前版权策略禁止自动执行全文预处理。';
          skippedNotice =
            stages.length > 0
              ? `文献入库与 PDF 挂载已完成（已执行摘要阶段）；全文预处理已跳过：${reason}`
              : `文献入库与 PDF 挂载已完成；未触发全文预处理：${reason}`;
        } else if (stages.length === 0) {
          skippedNotice = '文献入库已完成；因缺少摘要或可处理的 PDF 来源，已跳过预处理。';
        }
      }

      await onCompleted();
      setSourceUrl('');
      setTitle('');
      setAuthorsText('');
      setPreservedAuthors(null);
      setAuthorsUseSemicolonDelimiter(false);
      setYearText('');
      setDoiText('');
      setArxivIdText('');
      setImportedProvider(undefined);
      setImportedExternalId(undefined);
      setImportedTags([]);
      setAutofilledSourceKey(null);
      setNewRightsClass('OA');
      setAbstractText('');
      clearLocalPdf();
      setRunBoundedPreprocess(false);
      if (skippedNotice) {
        setFeedback(skippedNotice);
      } else {
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handlePreviewZotero = async () => {
    const libId = zoteroLibraryId.trim();
    if (!libId) {
      setError('请先填写 Zotero Library ID。');
      return;
    }
    setError(null);
    setFeedback(null);
    setZoteroPreviewing(true);
    try {
      const res = await paperWorkspaceApi.previewZoteroCollection({
        library_type: zoteroLibraryType,
        library_id: libId,
        ...(zoteroApiKey.trim() ? { api_key: zoteroApiKey.trim() } : {}),
        ...(zoteroQuery.trim() ? { query: zoteroQuery.trim() } : {}),
      });
      const items = Array.isArray(res.items) ? res.items : [];
      setZoteroPreviewItems(items);
      setZoteroPreviewCount(typeof res.fetched_count === 'number' ? res.fetched_count : items.length);
      setFeedback(
        items.length > 0
          ? `Zotero 预览完成：共拉取 ${typeof res.fetched_count === 'number' ? res.fetched_count : items.length} 条题录，确认后点击下方导入（仅入库，不自动触发全链路回填）。`
          : 'Zotero 连接成功，但当前筛选条件下未返回题录。',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setZoteroPreviewing(false);
    }
  };

  return (
    <div className="pw-modal-backdrop" role="dialog" aria-modal="true" aria-label="快速添加文献">
      <div
        className="pw-modal"
        onDragEnter={handleModalDragEnter}
        onDragOver={handleModalDragOver}
        onDragLeave={handleModalDragLeave}
        onDrop={(e) => void handleModalDrop(e)}
      >
        <div className="pw-modal-head">
          <h3>快速添加文献</h3>
          <button
            type="button"
            className="pw-icon-btn"
            onClick={onClose}
            disabled={submitting}
            aria-label="关闭"
          >
            ✕
          </button>
        </div>

        <div className="pw-modal-body pw-scroll">
          {!desktopWriteReady && (
            <div className="pw-decision-callout">
              当前处于浏览器只读预览模式，文献入库、本地题录解析与 PDF 挂载仅在 Electron 桌面客户端中可用。
            </div>
          )}
          {error && <div className="pw-decision-callout danger">{error}</div>}
          {feedback && <div className="pw-decision-callout">{feedback}</div>}

          <div
            className={`pw-dropzone${dragActive ? ' active' : ''}${!desktopWriteReady || submitting ? ' disabled' : ''}`}
            aria-label="拖拽题录或本地 PDF 文件区域"
          >
            <div className="pw-dropzone-title">
              {processingDrop
                ? '正在解析拖入文件...'
                : dragActive
                  ? '松开鼠标以载入本地文件'
                  : '拖入 BibTeX / RIS / JSON / CSV 题录或本地 PDF'}
            </div>
            <div className="pw-dropzone-hint">
              {desktopWriteReady
                ? '题录文件会自动填充下方字段；拖入 PDF 会填入本地全文路径，请显式确认新建题录或挂载到已有文献后再提交。'
                : '拖拽本地文件仅在 Electron 桌面客户端中启用。'}
            </div>
          </div>

          <div className="pw-seg-tabs" role="tablist" aria-label="快速添加方式">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'new_record'}
              disabled={submitting}
              className={`pw-seg-tab${mode === 'new_record' ? ' active' : ''}`}
              onClick={() => {
                if (mode !== 'new_record') {
                  // R19-P2-5, R26-P2-2, R27-P2-2 & R49-P2-2: Invalidate pending async ops and
                  // clear local PDF binding when switching tabs, while preserving the citation
                  // draft's own rights selection independently of the attachment tab.
                  invalidatePendingFileIntake();
                  invalidatePendingIdentifierLookup();
                  clearLocalPdf();
                }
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
              disabled={submitting}
              className={`pw-seg-tab${mode === 'attach_existing' ? ' active' : ''}`}
              onClick={() => {
                if (mode !== 'attach_existing') {
                  invalidatePendingFileIntake();
                  invalidatePendingIdentifierLookup();
                  clearLocalPdf();
                }
                setMode('attach_existing');
                setError(null);
              }}
            >
              挂载到已有文献记录
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'zotero'}
              disabled={submitting}
              className={`pw-seg-tab${mode === 'zotero' ? ' active' : ''}`}
              onClick={() => {
                if (mode !== 'zotero') {
                  invalidatePendingFileIntake();
                  invalidatePendingIdentifierLookup();
                  clearLocalPdf();
                }
                setMode('zotero');
                setError(null);
              }}
            >
              从 Zotero 导入
            </button>
          </div>

          {mode === 'new_record' ? (
            <>
              <div className="pw-action-row">
                <button
                  type="button"
                  className="pw-btn"
                  disabled={!desktopWriteReady || submitting || processingDrop}
                  onClick={() => void handleImportLocalBibFile()}
                >
                  从本地文件导入题录（BibTeX / RIS / JSON / CSV）
                </button>
              </div>

              <div className="pw-field">
                <label className="pw-field-label" htmlFor="qa-url">
                  DOI / arXiv ID / 来源链接（必填）
                </label>
                <div className="pw-field-row">
                  <input
                    id="qa-url"
                    className="pw-input"
                    placeholder="10.1145/...、2405.01234、https://arxiv.org/abs/... 或 HTTP(S) 链接"
                    disabled={!desktopWriteReady || resolvingIdentifier || submitting || processingDrop}
                    value={sourceUrl}
                    onChange={(e) => handleSourceUrlChange(e.target.value)}
                  />
                  <button
                    type="button"
                    className="pw-btn"
                    disabled={!desktopWriteReady || !resolvableIdentifier || resolvingIdentifier || submitting || processingDrop}
                    title="根据 DOI 或 arXiv 编号自动获取题录元数据"
                    onClick={() => void handleResolveIdentifier()}
                  >
                    {resolvingIdentifier ? '解析中…' : '自动识别题录'}
                  </button>
                </div>
              </div>

              <div className="pw-field">
                <label className="pw-field-label" htmlFor="qa-title">
                  论文标题（可由上方 DOI / arXiv 自动填充，或手动填写）
                </label>
                <input
                  id="qa-title"
                  className="pw-input"
                  placeholder="输入论文完整标题"
                  disabled={!desktopWriteReady || submitting || processingDrop}
                  value={title}
                  onChange={(e) => {
                    invalidatePendingIdentifierLookup();
                    invalidatePendingFileIntake();
                    setTitle(e.target.value);
                  }}
                />
              </div>

              <div className="pw-field-row">
                <div className="pw-field pw-field-grow-2">
                  <label className="pw-field-label" htmlFor="qa-authors">
                    {authorsUseSemicolonDelimiter ? '作者（分号分隔）' : '作者（逗号或分号分隔）'}
                  </label>
                  <input
                    id="qa-authors"
                    className="pw-input"
                    placeholder={authorsUseSemicolonDelimiter ? 'Doe, Jane; Smith, John' : 'Alice Smith, Bob Lee'}
                    disabled={!desktopWriteReady || submitting || processingDrop}
                    value={authorsText}
                    onChange={(e) => {
                      invalidatePendingIdentifierLookup();
                      invalidatePendingFileIntake();
                      setPreservedAuthors(null);
                      const nextValue = e.target.value;
                      if (!nextValue.trim()) {
                        setAuthorsUseSemicolonDelimiter(false);
                      }
                      setAuthorsText(nextValue);
                    }}
                  />
                </div>
                <div className="pw-field pw-field-grow-1">
                  <label className="pw-field-label" htmlFor="qa-year">年份</label>
                  <input
                    id="qa-year"
                    className="pw-input"
                    placeholder="2025"
                    disabled={!desktopWriteReady || submitting || processingDrop}
                    value={yearText}
                    onChange={(e) => {
                      invalidatePendingIdentifierLookup();
                      invalidatePendingFileIntake();
                      setYearText(e.target.value);
                    }}
                  />
                </div>
              </div>

              <div className="pw-field">
                <label className="pw-field-label" htmlFor="qa-abstract">摘要（可选）</label>
                <textarea
                  id="qa-abstract"
                  className="pw-textarea"
                  placeholder="粘贴可信来源摘要（用于摘要就绪校验）..."
                  disabled={!desktopWriteReady || submitting || processingDrop}
                  value={abstractText}
                  onChange={(e) => {
                    invalidatePendingIdentifierLookup();
                    invalidatePendingFileIntake();
                    setAbstractText(e.target.value);
                  }}
                />
              </div>
            </>
          ) : mode === 'attach_existing' ? (
            <>
              <div className="pw-field">
                <label className="pw-field-label" htmlFor="qa-existing-search">
                  检索全局文献库（标题 / 作者 / DOI / arXiv）
                </label>
                <input
                  id="qa-existing-search"
                  type="search"
                  className="pw-input"
                  placeholder="输入关键词按服务端检索..."
                  disabled={submitting}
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
                  disabled={submitting}
                  value={selectedLiteratureId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    // R19-P2-5 & R27-P2-3: Preserve an unbound PDF dropped/picked before choosing
                    // the first target record, while still clearing any PDF already bound to a
                    // different existing record.
                    if (selectedLiteratureId && nextId !== selectedLiteratureId) {
                      invalidatePendingFileIntake();
                      clearLocalPdf();
                    }
                    setSelectedLiteratureId(nextId);
                    const matched = existingItems.find((item) => item.literature_id === nextId);
                    if (matched) {
                      setAttachRightsClass(matched.rights_class);
                    }
                  }}
                >
                  <option value="">
                    {loadingExisting
                      ? '正在读取文献库...'
                      : existingItems.length === 0
                        ? '-- 暂无匹配文献记录 --'
                        : `-- 选择文献记录（已载入 ${existingItems.length} / ${existingTotalCount} 条）--`}
                  </option>
                  {existingItems.map((item) => (
                    <option key={item.literature_id} value={item.literature_id}>
                      {item.title}
                      {item.year ? ` (${item.year})` : ''}
                    </option>
                  ))}
                </select>
                {hasMoreExisting && (
                  <div className="pw-action-row">
                    <button
                      type="button"
                      className="pw-btn"
                      disabled={loadingMoreExisting || submitting}
                      onClick={() => void handleLoadMoreExisting()}
                    >
                      {loadingMoreExisting
                        ? '正在加载更多...'
                        : `加载更多已有文献（${existingItems.length}/${existingTotalCount}）`}
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : null}

          {mode === 'zotero' && (
            <div className="pw-decision-section">
              <div className="pw-field-row">
                <div className="pw-field pw-field-grow-1">
                  <label className="pw-field-label" htmlFor="qa-zotero-type">Zotero 库类型</label>
                  <select
                    id="qa-zotero-type"
                    className="pw-select"
                    disabled={!desktopWriteReady || submitting || zoteroPreviewing}
                    value={zoteroLibraryType}
                    onChange={(e) => setZoteroLibraryType(e.target.value as 'users' | 'groups')}
                  >
                    <option value="users">个人库（users）</option>
                    <option value="groups">群组库（groups）</option>
                  </select>
                </div>
                <div className="pw-field pw-field-grow-2">
                  <label className="pw-field-label" htmlFor="qa-zotero-id">Zotero Library ID（必填）</label>
                  <input
                    id="qa-zotero-id"
                    className="pw-input"
                    placeholder="例如：1234567"
                    disabled={!desktopWriteReady || submitting || zoteroPreviewing}
                    value={zoteroLibraryId}
                    onChange={(e) => setZoteroLibraryId(e.target.value)}
                  />
                </div>
              </div>
              <div className="pw-field-row">
                <div className="pw-field pw-field-grow-1">
                  <label className="pw-field-label" htmlFor="qa-zotero-key">API Key（私有库必填，公开库可留空）</label>
                  <input
                    id="qa-zotero-key"
                    type="password"
                    className="pw-input"
                    placeholder="可选"
                    disabled={!desktopWriteReady || submitting || zoteroPreviewing}
                    value={zoteroApiKey}
                    onChange={(e) => setZoteroApiKey(e.target.value)}
                  />
                </div>
                <div className="pw-field pw-field-grow-1">
                  <label className="pw-field-label" htmlFor="qa-zotero-query">筛选关键词（可选）</label>
                  <input
                    id="qa-zotero-query"
                    className="pw-input"
                    placeholder="按标题或主题过滤"
                    disabled={!desktopWriteReady || submitting || zoteroPreviewing}
                    value={zoteroQuery}
                    onChange={(e) => setZoteroQuery(e.target.value)}
                  />
                </div>
              </div>
              <div className="pw-action-row">
                <button
                  type="button"
                  className="pw-btn"
                  disabled={!desktopWriteReady || submitting || zoteroPreviewing}
                  onClick={() => void handlePreviewZotero()}
                >
                  {zoteroPreviewing ? '正在拉取 Zotero 预览…' : '预览 Zotero 条目'}
                </button>
              </div>
              {zoteroPreviewCount !== null && (
                <div className="pw-decision-callout">
                  <div>共预览到 {zoteroPreviewCount} 条 Zotero 题录（最多展示前 5 条）：</div>
                  {zoteroPreviewItems.slice(0, 5).map((item, idx) => (
                    <div key={`${item.source_url ?? item.title ?? 'item'}-${idx}`} className="pw-decision-sub">
                      · {item.title || '（无标题）'}
                      {item.year ? ` (${item.year})` : ''}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="pw-field">
            <label className="pw-field-label" htmlFor="qa-rights">全文版权与处理权限</label>
            <select
              id="qa-rights"
              className="pw-select"
              disabled={!desktopWriteReady || submitting}
              value={activeRightsClass}
              onChange={(e) => setActiveRightsClass(e.target.value as RightsClass)}
            >
              <option value="OA">开放获取（允许全文预处理）</option>
              <option value="USER_AUTH">
                {userAuthProcessingEnabled
                  ? '个人已授权副本（当前环境允许全文预处理）'
                  : '个人已授权副本（当前环境未开启 USER_AUTH 预处理，仅入库/挂载）'}
              </option>
              <option value="UNKNOWN">未确认版权</option>
              <option value="RESTRICTED">受限版权（仅保留题录与摘要）</option>
            </select>
          </div>

          {mode !== 'zotero' && (
          <div className="pw-field">
            <label className="pw-field-label" htmlFor="qa-pdf">
              {mode === 'attach_existing' ? '挂载本地 PDF 全文（必填）' : '挂载本地 PDF 全文（可选）'}
            </label>
            <div className="pw-field-row">
              <input
                id="qa-pdf"
                className="pw-input"
                placeholder="本地 PDF 绝对路径"
                disabled={!desktopWriteReady || submitting}
                value={localPdfPath}
                onChange={(e) => {
                  invalidatePendingFileIntake();
                  bindLocalPdf(e.target.value);
                }}
              />
              {window.desktopApi?.selectLocalPdf && (
                <button
                  type="button"
                  className="pw-btn"
                  disabled={!desktopWriteReady || submitting}
                  onClick={() => void handlePickPdf()}
                >
                  选择 PDF
                </button>
              )}
            </div>
            {pdfNeedsReconfirm && (
              <div className="pw-decision-callout">
                <div>题录信息已相对选择 PDF 时发生变更，请确认该 PDF 属于当前文献，或清除后重选。</div>
                <div className="pw-action-row">
                  <button
                    type="button"
                    className="pw-btn"
                    disabled={submitting}
                    onClick={() => {
                      setPdfBoundLocator(sourceUrl.trim());
                      setPdfBoundTitle(title.trim());
                      setError(null);
                    }}
                  >
                    确认绑定到当前题录
                  </button>
                  <button
                    type="button"
                    className="pw-btn"
                    disabled={submitting}
                    onClick={() => {
                      invalidatePendingFileIntake();
                      clearLocalPdf();
                      setError(null);
                    }}
                  >
                    清除已选 PDF
                  </button>
                </div>
              </div>
            )}
          </div>
          )}

          <label className="pw-check-row">
            <input
              type="checkbox"
              disabled={!desktopWriteReady || !canIncludeInPaper || submitting}
              checked={canIncludeInPaper && includeInCurrentPaper}
              onChange={(e) => setIncludeInCurrentPaper(e.target.checked)}
            />
            <span>
              {canIncludeInPaper
                ? `同时纳入当前论文「${activeWorkspace?.display_title}」的文献范围`
                : '当前论文尚未绑定文献主题作用域，本次将保留在全局文献库'}
            </span>
          </label>

          {mode !== 'zotero' && (
          <label className="pw-check-row">
            <input
              type="checkbox"
              disabled={!desktopWriteReady || submitting}
              checked={runBoundedPreprocess}
              onChange={(e) => setRunBoundedPreprocess(e.target.checked)}
            />
            <span>
              {mode === 'attach_existing'
                ? '挂载后仅执行有界摘要与全文预处理（默认不勾选；版权受限时自动跳过）'
                : '入库后仅执行有界摘要与全文预处理（默认不勾选；版权受限或缺少摘要/PDF 时自动跳过）'}
            </span>
          </label>
          )}
        </div>

        <div className="pw-modal-foot">
          <button type="button" className="pw-btn" onClick={onClose} disabled={submitting}>
            取消
          </button>
          <button
            type="button"
            className="pw-btn primary"
            disabled={submitting || processingDrop || zoteroPreviewing || !desktopWriteReady || (mode !== 'zotero' && pdfNeedsReconfirm)}
            onClick={() => void handleSubmit()}
          >
            {processingDrop
              ? '正在解析拖入文件...'
              : submitting
                ? mode === 'attach_existing'
                  ? '正在挂载...'
                  : mode === 'zotero'
                    ? '正在从 Zotero 导入...'
                    : '正在入库...'
                : mode === 'attach_existing'
                  ? '挂载 PDF 到所选文献'
                  : mode === 'zotero'
                    ? '从 Zotero 导入到文献库'
                    : '添加到文献库'}
          </button>
        </div>
      </div>
    </div>
  );
}
