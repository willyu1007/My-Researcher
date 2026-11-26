import {
  type ManualDraftRow,
  type ManualImportPayload,
  type ManualRowValidation,
} from './manual-import-types';

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function toText(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : undefined;
}

function parseAuthorsText(value: string, preferSemicolon = false): string[] {
  const delimiter = preferSemicolon || /[;；\n]/.test(value)
    ? /\s+and\s+|[;；\n]+/i
    : /\s+and\s+|,|;/i;
  return value
    .split(delimiter)
    .map((author) => author.trim())
    .filter((author) => author.length > 0);
}

function isValidArxivIdentifier(value: string): boolean {
  return /^\d{4}\.\d{4,5}(?:v\d+)?$/i.test(value)
    || /^[a-z-]+(?:\.[a-z-]+)?\/\d{7}(?:v\d+)?$/i.test(value);
}

function normalizeSourceUrlFallbackId(value?: string): string | undefined {
  if (!value || !isHttpUrl(value)) {
    return undefined;
  }
  try {
    const parsed = new URL(value.trim());
    // R46-P2-4: Preserve URL fragments (#anchor) alongside pathname/search so distinct URL-only
    // citations on the same proceedings page never collide on `(manual, external_id)`.
    const host = parsed.hostname.toLowerCase();
    const port = parsed.port ? `:${parsed.port}` : '';
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return `url:${parsed.protocol.toLowerCase()}//${host}${port}${pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return `url:${value.trim().toLowerCase()}`;
  }
}

function parseTagTokens(value: string): string[] {
  return [...new Set(value
    .split(/,|;/)
    .map((tag) => tag.trim())
    .filter((tag) => tag.length > 0))];
}

function normalizeDoi(value?: string): string | undefined {
  if (!value) {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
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
      const normalizedFromUrl = pathDoi.replace(/^doi:\s*/i, '').trim().toLowerCase();
      return normalizedFromUrl.length > 0 ? normalizedFromUrl : undefined;
    } catch {
      const fallback = trimmed
        .toLowerCase()
        .replace(/^https?:\/\/(?:dx\.)?doi\.org\//, '')
        .replace(/[?#].*$/, '')
        .replace(/^doi:\s*/, '')
        .trim();
      return fallback.length > 0 ? fallback : undefined;
    }
  }
  const normalized = trimmed
    .toLowerCase()
    .replace(/^doi:\s*/, '')
    .trim();
  return normalized.length > 0 ? normalized : undefined;
}

function buildDoiResolverUrl(doi: string): string {
  return `https://doi.org/${encodeURI(doi).replace(/\?/g, '%3F').replace(/#/g, '%23')}`;
}

export function deriveSourceUrlFromIdentifiers(rawDoi?: string, rawArxivId?: string): string {
  const doi = normalizeDoi(rawDoi);
  if (doi) {
    return buildDoiResolverUrl(doi);
  }
  const arxivId = normalizeArxivId(rawArxivId);
  if (arxivId) {
    return `https://arxiv.org/abs/${arxivId}`;
  }
  return '';
}

function normalizeArxivId(value?: string): string | undefined {
  if (!value) {
    return undefined;
  }
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/arxiv\.org\/(?:abs|pdf)\//, '')
    .replace(/[?#].*$/, '')
    .replace(/^arxiv:/, '')
    .replace(/\.pdf$/, '')
    .trim()
    .replace(/v\d+$/, '');
  return normalized.length > 0 ? normalized : undefined;
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\/.+/i.test(value.trim());
}

type NormalizedManualImportEntry = {
  payload: ManualImportPayload;
  externalIdIsDerived: boolean;
  sourceUrlIsDerived: boolean;
};

function normalizeImportEntry(
  raw: Record<string, unknown>,
  fallbackExternalId: string,
  options?: {
    preferCanonicalIdentifierOverExternalId?: boolean;
    localExternalIdPrefix?: string;
  },
): NormalizedManualImportEntry | null {
  const title = toText(raw.title);
  if (!title) {
    return null;
  }

  const authors = (() => {
    if (Array.isArray(raw.authors)) {
      return raw.authors.filter((author): author is string => typeof author === 'string' && author.trim().length > 0);
    }
    const authorText = toText(raw.authors) ?? toText(raw.author);
    if (!authorText) {
      return [];
    }
    return parseAuthorsText(authorText);
  })();

  const year = (() => {
    if (typeof raw.year === 'number' && Number.isFinite(raw.year)) {
      return Math.floor(raw.year);
    }
    const yearText = toText(raw.year);
    if (!yearText) {
      return undefined;
    }
    const parsed = Number.parseInt(yearText, 10);
    return Number.isFinite(parsed) ? parsed : undefined;
  })();

  const doi = normalizeDoi(toText(raw.doi));
  const archivePrefix = (toText(raw.archiveprefix) ?? toText(raw.eprinttype) ?? '').toLowerCase();
  const explicitArxivCandidate = toText(raw.arxiv_id) ?? toText(raw.arxivId);
  const rawEprintCandidate =
    !explicitArxivCandidate && (archivePrefix === '' || archivePrefix === 'arxiv')
      ? toText(raw.eprint)
      : undefined;
  const normalizedEprint = rawEprintCandidate ? normalizeArxivId(rawEprintCandidate) : undefined;
  const arxivId =
    normalizeArxivId(explicitArxivCandidate)
    ?? (normalizedEprint && isValidArxivIdentifier(normalizedEprint) ? normalizedEprint : undefined);
  const rawSourceUrl = toText(raw.source_url) ?? toText(raw.url) ?? undefined;
  // R46-P2-3: Distinguish parser-generated DOI/arXiv resolver URLs from explicit URLs supplied by
  // the bibliography file so editing DOI/arXiv in the review table recomputes generated links.
  const sourceUrlIsDerived = raw.source_url_is_derived === true || !rawSourceUrl;
  const sourceUrl = rawSourceUrl;
  const sourceUrlFallbackId = normalizeSourceUrlFallbackId(sourceUrl);
  const abstractText = toText(raw.abstract) ?? toText(raw.abstractText);
  const tags = (() => {
    if (Array.isArray(raw.tags)) {
      return raw.tags.filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0);
    }
    return parseTagTokens(toText(raw.tags) ?? toText(raw.keywords) ?? '');
  })();

  const rawExternalId = toText(raw.external_id);
  const localPrefix = options?.localExternalIdPrefix ?? 'manual-bib';
  // R41-P2-2, R42-P2-2, R43-P2-2 & R44-P2-1: Prefer canonical DOI / arXiv ID / normalized URL
  // locator ahead of export-local BibTeX/RIS/CSV IDs or file row positions, and mark any derived
  // ID so editing the citation's DOI/arXiv/URL in the review table recomputes the source key.
  const preferCanonical = Boolean(options?.preferCanonicalIdentifierOverExternalId);
  const externalIdIsDerived = preferCanonical || !rawExternalId;
  const resolvedExternalId = preferCanonical
    ? (doi ?? arxivId ?? sourceUrlFallbackId ?? (rawExternalId ? `${localPrefix}-${rawExternalId}` : fallbackExternalId))
    : (rawExternalId ?? doi ?? arxivId ?? sourceUrlFallbackId ?? fallbackExternalId);

  return {
    externalIdIsDerived,
    sourceUrlIsDerived,
    payload: {
      provider: 'manual',
      external_id: resolvedExternalId,
      title,
      abstract: abstractText,
      authors,
      year,
      doi,
      arxiv_id: arxivId,
      source_url: sourceUrl ?? '',
      tags,
    },
  };
}

function parseManualJsonEntries(text: string): NormalizedManualImportEntry[] {
  const parsed = JSON.parse(text) as unknown;
  const root = Array.isArray(parsed) ? parsed : asRecord(parsed)?.items;
  if (!Array.isArray(root)) {
    return [];
  }

  return root
    .map((item) => asRecord(item))
    .filter((item): item is Record<string, unknown> => item !== null)
    .map((item, index) => normalizeImportEntry(item, `manual-json-${index + 1}`))
    .filter((item): item is NormalizedManualImportEntry => item !== null);
}

function parseCsvRecords(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      row.push(field.trim());
      field = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && text[i + 1] === '\n') {
        i += 1;
      }
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) {
    rows.push(row);
  }
  return rows;
}

function parseManualCsvEntries(text: string): NormalizedManualImportEntry[] {
  const records = parseCsvRecords(text);
  if (records.length < 2) {
    return [];
  }

  const headers = records[0]!.map((header) => header.trim().toLowerCase());
  return records
    .slice(1)
    .map((values, index) => {
      const row: Record<string, unknown> = {};
      headers.forEach((header, headerIndex) => {
        row[header] = values[headerIndex];
      });
      return normalizeImportEntry(row, `manual-csv-${index + 1}`, {
        preferCanonicalIdentifierOverExternalId: true,
        localExternalIdPrefix: 'manual-csv',
      });
    })
    .filter((item): item is NormalizedManualImportEntry => item !== null);
}

function parseManualBibEntries(text: string): NormalizedManualImportEntry[] {
  const entries = [...text.matchAll(/@[\w-]+\s*\{\s*([^,]+),([\s\S]*?)\n\}/g)];
  return entries
    .map((entry, index) => {
      const body = entry[2] ?? '';
      const fields: Record<string, unknown> = {};
      for (const field of body.matchAll(/(\w+)\s*=\s*[{"]([\s\S]*?)[}"],?/g)) {
        const key = (field[1] ?? '').toLowerCase();
        const value = (field[2] ?? '').replace(/\s+/g, ' ').trim();
        if (key) {
          fields[key] = value;
        }
      }

      return normalizeImportEntry(
        {
          ...fields,
          title: fields.title,
          authors: fields.author,
          year: fields.year,
          doi: fields.doi,
          eprint: fields.eprint,
          archiveprefix: fields.archiveprefix,
          eprinttype: fields.eprinttype,
          url: fields.url,
          abstract: fields.abstract,
          keywords: fields.keywords,
        },
        `manual-bib-${entry[1] ?? index + 1}`,
        {
          preferCanonicalIdentifierOverExternalId: true,
          localExternalIdPrefix: 'manual-bib',
        },
      );
    })
    .filter((item): item is NormalizedManualImportEntry => item !== null);
}

function toDraftRow(
  item: ManualImportPayload,
  index: number,
  externalIdIsDerived = false,
  sourceUrlIsDerived = false,
): ManualDraftRow {
  const cleanedAuthors = (item.authors ?? [])
    .map((author) => author.trim())
    .filter((author) => author.length > 0);
  // R42-P2-5: Preserve parsed author arrays (e.g., RIS "Doe, Jane") verbatim until edited and
  // join comma-containing names with "; " so validation & dedup never split a single author.
  const hasCommaAuthor = cleanedAuthors.some((author) => /[,，]/.test(author));
  return {
    id: `manual-row-${Date.now()}-${index + 1}-${Math.random().toString(36).slice(2, 8)}`,
    include: true,
    provider: item.provider,
    external_id: item.external_id,
    external_id_is_derived: externalIdIsDerived,
    title: item.title,
    abstract: item.abstract ?? '',
    authors_text: cleanedAuthors.join(hasCommaAuthor ? '; ' : ', '),
    preserved_authors: cleanedAuthors.length > 0 ? cleanedAuthors : undefined,
    authors_use_semicolon: hasCommaAuthor,
    year_text: typeof item.year === 'number' ? String(item.year) : '',
    doi: item.doi ?? '',
    arxiv_id: item.arxiv_id ?? '',
    source_url: item.source_url,
    source_url_is_derived: sourceUrlIsDerived,
    tags_text: (item.tags ?? []).join(', '),
  };
}

export function convertImportItemsToDraftRows(items: ManualImportPayload[]): ManualDraftRow[] {
  return items.map((item, index) => toDraftRow(item, index, false, !item.source_url.trim()));
}

export function convertParsedImportItemsToDraftRows(
  items: unknown[],
  format?: 'bibtex' | 'ris' | 'json' | 'csv',
): ManualDraftRow[] {
  const formatPrefix = format ?? 'import';
  const hasExportLocalIds = format === 'bibtex' || format === 'ris' || format === 'csv';
  const localPrefix = format === 'bibtex' ? 'manual-bib' : `manual-${formatPrefix}`;
  const normalized = items
    .map((item) => asRecord(item))
    .filter((item): item is Record<string, unknown> => item !== null)
    .map((item, index) =>
      normalizeImportEntry(
        item,
        `${localPrefix}-${index + 1}`,
        {
          preferCanonicalIdentifierOverExternalId: hasExportLocalIds,
          localExternalIdPrefix: localPrefix,
        },
      ),
    )
    .filter((item): item is NormalizedManualImportEntry => item !== null);
  return normalized.map((entry, index) =>
    toDraftRow(entry.payload, index, entry.externalIdIsDerived, entry.sourceUrlIsDerived),
  );
}

export function parseManualUploadToDraftRows(fileName: string, text: string): ManualDraftRow[] {
  const lowerName = fileName.toLowerCase();
  const entries = (() => {
    if (lowerName.endsWith('.json')) {
      return parseManualJsonEntries(text);
    }
    if (lowerName.endsWith('.csv')) {
      return parseManualCsvEntries(text);
    }
    return parseManualBibEntries(text);
  })();

  return entries.map((entry, index) =>
    toDraftRow(entry.payload, index, entry.externalIdIsDerived, entry.sourceUrlIsDerived),
  );
}

export function validateManualDraftRow(row: ManualDraftRow): ManualRowValidation {
  const errors: string[] = [];
  const title = row.title.trim();
  const authors =
    row.preserved_authors && row.preserved_authors.length > 0
      ? row.preserved_authors.map((author) => author.trim()).filter((author) => author.length > 0)
      : parseAuthorsText(row.authors_text, Boolean(row.authors_use_semicolon));

  const yearText = row.year_text.trim();
  const parsedYear = Number.parseInt(yearText, 10);
  const year = Number.isFinite(parsedYear) ? parsedYear : Number.NaN;

  let doi = normalizeDoi(row.doi);
  let arxivId = normalizeArxivId(row.arxiv_id);
  let sourceUrl = row.source_url.trim();

  // R46-P2-3: Recompute parser-derived resolver links from the final edited DOI/arXiv ID so
  // correcting a citation identifier never submits a stale URL for the previous identifier.
  if (row.source_url_is_derived) {
    sourceUrl = doi
      ? buildDoiResolverUrl(doi)
      : arxivId
        ? `https://arxiv.org/abs/${arxivId}`
        : '';
  } else {
    if (!sourceUrl && doi) {
      sourceUrl = buildDoiResolverUrl(doi);
    }
    if (!sourceUrl && arxivId) {
      sourceUrl = `https://arxiv.org/abs/${arxivId}`;
    }

    if (sourceUrl && !isHttpUrl(sourceUrl)) {
      if (doi) {
        sourceUrl = buildDoiResolverUrl(doi);
      } else if (arxivId) {
        sourceUrl = `https://arxiv.org/abs/${arxivId}`;
      }
    }
  }

  if (!title) {
    errors.push('标题不能为空。');
  }
  if (authors.length === 0) {
    errors.push('至少需要 1 位作者。');
  }
  if (!yearText || !Number.isFinite(year) || year < 1900 || year > 2100) {
    errors.push('年份需为 1900-2100 的整数。');
  }

  const hasLocator = Boolean(doi || arxivId || sourceUrl);
  if (!hasLocator) {
    errors.push('需要 DOI / arXiv ID / 来源链接 其中之一。');
  }

  if (!doi && !arxivId && (!sourceUrl || !isHttpUrl(sourceUrl))) {
    errors.push('当无 DOI/arXiv ID 时，来源链接必须是 http(s) URL。');
  }

  if (sourceUrl && !isHttpUrl(sourceUrl)) {
    errors.push('来源链接必须是合法的 http(s) URL。');
  }

  const isValid = errors.length === 0;
  const trimmedRowExternalId = row.external_id.trim();
  const isDerivedExternalId =
    Boolean(row.external_id_is_derived)
    || !trimmedRowExternalId
    || /^manual-(?:bib|ris|csv|json|import|row)-/i.test(trimmedRowExternalId)
    || /^url:/i.test(trimmedRowExternalId);
  const canonicalFallbackId = doi ?? arxivId ?? normalizeSourceUrlFallbackId(sourceUrl);
  const normalized = isValid
    ? {
      provider: row.provider,
      external_id: isDerivedExternalId
        ? (canonicalFallbackId || trimmedRowExternalId || row.id)
        : trimmedRowExternalId,
      title,
      ...(row.abstract.trim() ? { abstract: row.abstract.trim() } : {}),
      authors,
      year,
      ...(doi ? { doi } : {}),
      ...(arxivId ? { arxiv_id: arxivId } : {}),
      source_url: sourceUrl,
      tags: parseTagTokens(row.tags_text),
    }
    : undefined;

  return {
    row_id: row.id,
    is_valid: isValid,
    errors,
    normalized,
  };
}

export function validateManualDraftRows(rows: ManualDraftRow[]): ManualRowValidation[] {
  return rows.map((row) => validateManualDraftRow(row));
}

export function applyBatchTags(rows: ManualDraftRow[], tagText: string, onlyIncluded = true): ManualDraftRow[] {
  const tagsToAdd = parseTagTokens(tagText);
  if (tagsToAdd.length === 0) {
    return rows;
  }

  return rows.map((row) => {
    if (onlyIncluded && !row.include) {
      return row;
    }
    const merged = [...new Set([...parseTagTokens(row.tags_text), ...tagsToAdd])];
    return {
      ...row,
      tags_text: merged.join(', '),
    };
  });
}
