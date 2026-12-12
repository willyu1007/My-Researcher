import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  N7ProtectedAccessError,
  readUnprotectedFile,
} from '@paper-engineering-assistant/shared/research-lifecycle/n7-protected-access-guard';
import { AppError } from '../../errors/app-error.js';
import type { RightsClass } from '@paper-engineering-assistant/shared/research-lifecycle/literature-contracts';
import type {
  LiteratureContentAssetRecord,
  LiteratureEmbeddingChunkRecord,
  LiteratureEmbeddingRetrievalVectorWrite,
  LiteratureEmbeddingVersionRecord,
  LiteratureFulltextAnchorRecord,
  LiteratureFulltextDocumentRecord,
  LiteratureFulltextParagraphRecord,
  LiteratureFulltextSectionRecord,
  LiteraturePipelineArtifactRecord,
  LiteraturePipelineStateRecord,
  LiteratureRecord,
  LiteratureRepository,
} from '../../repositories/literature-repository.js';
import type { LiteratureContentProcessingSettingsService } from '../literature-content-processing-settings-service.js';
import {
  isPdfContentAsset,
  sha256Text,
  splitEmbeddingInputBatches,
  stableStringify,
} from '../literature-content-processing-utils.js';
import { LiteratureKeyContentExtractionService } from '../literature-key-content-extraction-service.js';
import { configuredLiteratureEmbeddingProfile } from '../literature-llm-config.js';
import { BackendLlmGateway, type LlmCallTelemetry } from '../llm-gateway.js';
import { LiteratureContentProcessingFileStore } from './literature-content-processing-file-store.js';
import { LiteratureGrobidFulltextParser, type GrobidFulltextParseResult } from './literature-grobid-fulltext-parser.js';

type ChunkRecord = {
  chunk_id: string;
  index: number;
  chunk_type: string;
  text: string;
  start_offset: number;
  end_offset: number;
  source_refs: Record<string, unknown>[];
  metadata: Record<string, unknown>;
  content_checksum: string;
};

type EmbeddingRecord = {
  chunk_id: string;
  index: number;
  vector: number[];
};

type EmbeddingArtifactResult =
  | {
      ready: true;
      artifact: LiteraturePipelineArtifactRecord;
      reusedExisting: boolean;
    }
  | {
      ready: false;
      reasonCode: string;
      reasonMessage: string;
      diagnostics: Record<string, unknown>[];
    };

type FulltextPreprocessingResult =
  | {
      ready: true;
      id: string;
      artifactType: string;
      textLength: number;
      documentId: string;
      sourceAssetId: string;
      normalizedTextChecksum: string;
      sectionCount: number;
      paragraphCount: number;
      anchorCount: number;
      diagnostics: Record<string, unknown>[];
      stageStateCommitted?: boolean;
    }
  | {
      ready: false;
      reasonCode: string;
      reasonMessage: string;
      diagnostics: Record<string, unknown>[];
    };

type ParsedSection = Omit<LiteratureFulltextSectionRecord, 'id' | 'documentId' | 'createdAt' | 'updatedAt'>;
type ParsedParagraph = Omit<LiteratureFulltextParagraphRecord, 'id' | 'documentId' | 'createdAt' | 'updatedAt'>;
type ParsedAnchor = Omit<LiteratureFulltextAnchorRecord, 'id' | 'documentId' | 'createdAt' | 'updatedAt'>;

/**
 * Generates a deterministic RFC-4122-shaped UUID from a SHA-256 seed so identical
 * fulltext sections, paragraphs, and anchors preserve stable IDs across exact reprocesses.
 */
function deterministicFulltextUuid(seed: string): string {
  const digest = crypto.createHash('sha256').update(seed).digest();
  digest[6] = (digest[6]! & 0x0f) | 0x50;
  digest[8] = (digest[8]! & 0x3f) | 0x80;
  const hex = digest.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Selects the authoritative raw_fulltext asset from a literature record's asset list using
 * monotonic registrationSeq ordering (failing closed when multiple legacy assets lack registrationSeq).
 */
export function selectAuthoritativeRawFulltextAssetFromList(
  assets: LiteratureContentAssetRecord[],
):
  | { ok: true; asset: LiteratureContentAssetRecord }
  | { ok: false; reasonCode: 'FULLTEXT_SOURCE_MISSING' | 'LEGACY_SOURCE_ORDER_UNVERIFIED'; reasonMessage: string } {
  const rawFulltextAssets = assets.filter((asset) => asset.assetKind === 'raw_fulltext');
  if (rawFulltextAssets.length === 0) {
    return {
      ok: false,
      reasonCode: 'FULLTEXT_SOURCE_MISSING',
      reasonMessage: 'A registered raw fulltext asset is required before FULLTEXT_PREPROCESSED can complete.',
    };
  }
  const sequencedAssets = rawFulltextAssets
    .filter((asset) => asset.registrationSeq != null)
    .sort((left, right) => {
      const diff = BigInt(right.registrationSeq!) - BigInt(left.registrationSeq!);
      return diff > 0n ? 1 : diff < 0n ? -1 : 0;
    });
  if (sequencedAssets.length === 0 && rawFulltextAssets.length > 1) {
    return {
      ok: false,
      reasonCode: 'LEGACY_SOURCE_ORDER_UNVERIFIED',
      reasonMessage:
        'Multiple legacy raw_fulltext assets lack registrationSeq; re-register the authoritative PDF before preprocessing.',
    };
  }
  return { ok: true, asset: sequencedAssets[0] ?? rawFulltextAssets[0]! };
}

/**
 * Verifies that a persisted LiteratureFulltextDocument was extracted from the exact
 * authoritative raw_fulltext asset generation (asset id, registrationSeq, and checksum).
 * Rejects legacy unverified documents and documents extracted from superseded PDFs.
 */
export function fulltextDocumentMatchesAuthoritativeAsset(
  document: Pick<LiteratureFulltextDocumentRecord, 'sourceAssetId' | 'diagnostics'>,
  asset: Pick<LiteratureContentAssetRecord, 'id' | 'registrationSeq' | 'checksum'>,
): boolean {
  if (document.sourceAssetId !== asset.id) {
    return false;
  }
  if (!Array.isArray(document.diagnostics)) {
    return false;
  }
  const genEntry = document.diagnostics.find(
    (entry): entry is Record<string, unknown> =>
      Boolean(entry && typeof entry === 'object' && (entry as Record<string, unknown>).code === 'SOURCE_ASSET_GENERATION'),
  );
  if (!genEntry) {
    return false;
  }
  const docAssetId = typeof genEntry.source_asset_id === 'string' ? genEntry.source_asset_id : null;
  const docRegSeq = typeof genEntry.registration_seq === 'string' ? genEntry.registration_seq : null;
  const docChecksum = typeof genEntry.checksum === 'string' ? genEntry.checksum : null;
  return (
    docAssetId === asset.id
    && docRegSeq === (asset.registrationSeq ?? null)
    && docChecksum === asset.checksum
  );
}

/**
 * R42-P1-1 & R43-P2-1: Deterministic immutable fulltext publication revision covering the document,
 * authoritative PDF asset generation, parser version, sections, paragraphs, and anchor coordinates.
 * Shared across LiteratureFlowService and LiteratureRepository implementations so revision checks
 * execute identically at bundle export, dry-run, and inside the locked dossier commit transaction.
 */
export function computeFulltextPublicationRevision(bundle: {
  document: LiteratureFulltextDocumentRecord;
  sections: LiteratureFulltextSectionRecord[];
  paragraphs: LiteratureFulltextParagraphRecord[];
  anchors: LiteratureFulltextAnchorRecord[];
}): string {
  const genEntry = Array.isArray(bundle.document.diagnostics)
    ? bundle.document.diagnostics.find(
        (entry): entry is Record<string, unknown> =>
          Boolean(
            entry
            && typeof entry === 'object'
            && (entry as Record<string, unknown>).code === 'SOURCE_ASSET_GENERATION',
          ),
      )
    : undefined;
  const canonical = {
    document_id: bundle.document.id,
    source_asset_id:
      typeof genEntry?.source_asset_id === 'string'
        ? genEntry.source_asset_id
        : bundle.document.sourceAssetId,
    source_registration_seq:
      typeof genEntry?.registration_seq === 'string' ? genEntry.registration_seq : null,
    source_asset_checksum: typeof genEntry?.checksum === 'string' ? genEntry.checksum : null,
    normalized_text_checksum: bundle.document.normalizedTextChecksum,
    parser_name: bundle.document.parserName,
    parser_version: bundle.document.parserVersion,
    updated_at: bundle.document.updatedAt,
    sections: [...bundle.sections]
      .sort((left, right) =>
        left.orderIndex - right.orderIndex || left.sectionId.localeCompare(right.sectionId),
      )
      .map((section) => ({
        section_id: section.sectionId,
        title: section.title,
        level: section.level,
        order_index: section.orderIndex,
        start_offset: section.startOffset,
        end_offset: section.endOffset,
        page_start: section.pageStart,
        page_end: section.pageEnd,
        checksum: section.checksum,
      })),
    paragraphs: [...bundle.paragraphs]
      .sort((left, right) =>
        left.orderIndex - right.orderIndex || left.paragraphId.localeCompare(right.paragraphId),
      )
      .map((paragraph) => ({
        paragraph_id: paragraph.paragraphId,
        section_id: paragraph.sectionId,
        order_index: paragraph.orderIndex,
        start_offset: paragraph.startOffset,
        end_offset: paragraph.endOffset,
        page_number: paragraph.pageNumber,
        checksum: paragraph.checksum,
      })),
    anchors: [...bundle.anchors]
      .sort((left, right) => left.anchorId.localeCompare(right.anchorId))
      .map((anchor) => ({
        anchor_id: anchor.anchorId,
        anchor_type: anchor.anchorType,
        label: anchor.label,
        text: anchor.text,
        page_number: anchor.pageNumber,
        bbox: anchor.bbox,
        target_refs: anchor.targetRefs,
        checksum: anchor.checksum,
      })),
  };
  return `ftpub_${sha256Text(stableStringify(canonical))}`;
}

export class LiteratureFlowArtifactRuntime {
  private readonly keyContentExtractionService: LiteratureKeyContentExtractionService;
  private readonly fileStore: LiteratureContentProcessingFileStore;
  private readonly grobidParser: LiteratureGrobidFulltextParser;

  constructor(
    private readonly repository: LiteratureRepository,
    private readonly options: {
      refreshPipelineState: (literatureId: string) => Promise<LiteraturePipelineStateRecord>;
      settingsService?: LiteratureContentProcessingSettingsService;
      llmGateway?: BackendLlmGateway;
    },
  ) {
    this.keyContentExtractionService = new LiteratureKeyContentExtractionService(
      repository,
      options.settingsService,
      options.llmGateway,
    );
    this.fileStore = new LiteratureContentProcessingFileStore(options.settingsService);
    // T-130 W-02 (D5): the repository powers the GROBID circuit breaker (shared source cooldown).
    this.grobidParser = new LiteratureGrobidFulltextParser(options.settingsService, repository);
  }

  async ensureKeyContentReady(
    literature: LiteratureRecord,
    options?: { maxProviderCalls?: number; enforceSingleAttempt?: boolean },
  ): Promise<{
    keyContentReady: true;
    readinessStatus: 'READY' | 'PARTIAL_READY';
    artifactId: string;
    checksum: string;
    displayDigest: string;
    diagnostics: Record<string, unknown>[];
    generated: true;
    source: 'llm_gateway_structured_output';
  } | {
    keyContentReady: false;
    reasonCode: string;
    reasonMessage: string;
    diagnostics: Record<string, unknown>[];
    generated: false;
    source: null;
  }> {
    const extraction = await this.keyContentExtractionService.extract(literature, options);
    if (!extraction.ready) {
      await this.options.refreshPipelineState(literature.id);
      return {
        keyContentReady: false,
        reasonCode: extraction.reasonCode,
        reasonMessage: extraction.reasonMessage,
        diagnostics: extraction.diagnostics,
        generated: false,
        source: null,
      };
    }

    const artifact = await this.upsertPipelineArtifact({
      literatureId: literature.id,
      stageCode: 'KEY_CONTENT_READY',
      artifactType: 'KEY_CONTENT_DOSSIER',
      payload: extraction.payload as unknown as Record<string, unknown>,
      checksum: extraction.checksum,
    });

    const existingDigest = (literature.keyContentDigest ?? '').trim();
    if (!existingDigest && extraction.displayDigest.trim()) {
      await this.repository.updateLiterature({
        ...literature,
        keyContentDigest: extraction.displayDigest.trim(),
        updatedAt: new Date().toISOString(),
      });
    }

    await this.options.refreshPipelineState(literature.id);
    return {
      keyContentReady: true,
      readinessStatus: extraction.readinessStatus,
      artifactId: artifact.id,
      checksum: extraction.checksum,
      displayDigest: extraction.displayDigest,
      diagnostics: extraction.diagnostics,
      generated: true,
      source: 'llm_gateway_structured_output',
    };
  }

  /**
   * Selects the authoritative raw_fulltext asset for a literature record using monotonic
   * registrationSeq ordering (failing closed when multiple legacy assets lack registrationSeq).
   */
  async selectAuthoritativeRawFulltextAsset(
    literatureId: string,
  ): Promise<
    | { ok: true; asset: LiteratureContentAssetRecord }
    | { ok: false; reasonCode: 'FULLTEXT_SOURCE_MISSING' | 'LEGACY_SOURCE_ORDER_UNVERIFIED'; reasonMessage: string }
  > {
    const assets = await this.repository.listContentAssetsByLiteratureId(literatureId);
    return selectAuthoritativeRawFulltextAssetFromList(assets);
  }

  async ensureFulltextPreprocessed(
    literature: LiteratureRecord,
    options?: {
      expectedAssetGeneration?: {
        assetId: string;
        registrationSeq: string | null;
        checksum: string;
      };
      rightsCheck?: (
        recordRightsClass: RightsClass,
        assetRightsClass: RightsClass,
      ) =>
        | { ok: true }
        | { ok: false; reasonCode: 'RIGHTS_RESTRICTED' | 'USER_AUTH_DISABLED'; reasonMessage: string };
      /** R36-P1-2: When set, atomically commits FULLTEXT_PREPROCESSED SUCCEEDED stage state in the same repository transaction as bundle + ready asset + PREPROCESSED_TEXT artifact. */
      stageRunId?: string;
    },
  ): Promise<FulltextPreprocessingResult> {
    const selected = await this.selectAuthoritativeRawFulltextAsset(literature.id);
    if (!selected.ok) {
      return {
        ready: false,
        reasonCode: selected.reasonCode,
        reasonMessage: selected.reasonMessage,
        diagnostics: [{ code: selected.reasonCode, severity: 'blocker' }],
      };
    }
    const sourceAsset = selected.asset;
    // R13-P1-1: Verify the selected PDF asset still matches the exact generation cleared by the
    // caller AND re-enforce effective rights on BOTH the literature record and this exact asset
    // BEFORE reading bytes from disk or transferring the PDF to GROBID.
    const expectedFromCaller = options?.expectedAssetGeneration;
    if (
      expectedFromCaller
      && (sourceAsset.id !== expectedFromCaller.assetId
        || (sourceAsset.registrationSeq ?? null) !== expectedFromCaller.registrationSeq
        || sourceAsset.checksum !== expectedFromCaller.checksum)
    ) {
      return {
        ready: false,
        reasonCode: 'FULLTEXT_SOURCE_SUPERSEDED',
        reasonMessage:
          'A newer raw fulltext asset was registered before preprocessing started; rerun FULLTEXT_PREPROCESSED for the active PDF.',
        diagnostics: [{
          code: 'FULLTEXT_SOURCE_SUPERSEDED',
          severity: 'warning',
          source_asset_id: sourceAsset.id,
          expected_asset_id: expectedFromCaller.assetId,
        }],
      };
    }
    const defaultRightsCheck = (
      recordRights: RightsClass,
      assetRights: RightsClass,
    ): { ok: true } | { ok: false; reasonCode: 'RIGHTS_RESTRICTED' | 'USER_AUTH_DISABLED'; reasonMessage: string } => {
      if (recordRights === 'RESTRICTED' || assetRights === 'RESTRICTED') {
        return {
          ok: false,
          reasonCode: 'RIGHTS_RESTRICTED',
          reasonMessage: '当前文献版权受限（RESTRICTED），不支持深度全文处理。',
        };
      }
      const raw = (process.env.LITERATURE_USER_AUTH_CONTENT_PROCESSING_ENABLED ?? 'false').trim().toLowerCase();
      const userAuthEnabled = raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
      if ((recordRights === 'USER_AUTH' || assetRights === 'USER_AUTH') && !userAuthEnabled) {
        return {
          ok: false,
          reasonCode: 'USER_AUTH_DISABLED',
          reasonMessage: 'USER_AUTH 文献深度内容处理默认关闭，需显式开启后端配置后执行。',
        };
      }
      return { ok: true };
    };
    const rightsGate = (options?.rightsCheck ?? defaultRightsCheck)(
      literature.rightsClass,
      sourceAsset.rightsClass,
    );
    if (!rightsGate.ok) {
      return {
        ready: false,
        reasonCode: rightsGate.reasonCode,
        reasonMessage: rightsGate.reasonMessage,
        diagnostics: [{
          code: rightsGate.reasonCode,
          severity: 'blocker',
          source_asset_id: sourceAsset.id,
          record_rights_class: literature.rightsClass,
          asset_rights_class: sourceAsset.rightsClass,
        }],
      };
    }

    const expectedGeneration = {
      registrationSeq: sourceAsset.registrationSeq ?? null,
      checksum: sourceAsset.checksum,
    };

    const effectiveRightsCheck = options?.rightsCheck ?? defaultRightsCheck;
    const verifyLiveAssetAndRights = async () => {
      const liveSelected = await this.selectAuthoritativeRawFulltextAsset(literature.id);
      if (!liveSelected.ok) {
        return {
          ok: false as const,
          reasonCode: liveSelected.reasonCode,
          reasonMessage: liveSelected.reasonMessage,
          diagnostics: [{ code: liveSelected.reasonCode, severity: 'blocker' }],
        };
      }
      const liveAsset = liveSelected.asset;
      const liveLiterature = (await this.repository.findLiteratureById(literature.id)) ?? literature;
      const liveRights = effectiveRightsCheck(liveLiterature.rightsClass, liveAsset.rightsClass);
      if (!liveRights.ok) {
        return {
          ok: false as const,
          reasonCode: liveRights.reasonCode,
          reasonMessage: liveRights.reasonMessage,
          diagnostics: [{
            code: liveRights.reasonCode,
            severity: 'blocker',
            source_asset_id: liveAsset.id,
            record_rights_class: liveLiterature.rightsClass,
            asset_rights_class: liveAsset.rightsClass,
          }],
        };
      }
      if (
        liveAsset.id !== sourceAsset.id
        || (liveAsset.registrationSeq ?? null) !== (sourceAsset.registrationSeq ?? null)
        || liveAsset.checksum !== sourceAsset.checksum
      ) {
        return {
          ok: false as const,
          reasonCode: 'FULLTEXT_SOURCE_SUPERSEDED',
          reasonMessage:
            'Authoritative raw fulltext asset generation changed before GROBID transfer; aborting stale send.',
          diagnostics: [{
            code: 'FULLTEXT_SOURCE_SUPERSEDED',
            severity: 'warning',
            source_asset_id: liveAsset.id,
            expected_asset_id: sourceAsset.id,
          }],
        };
      }
      return { ok: true as const };
    };

    if (this.isPdfAsset(sourceAsset.mimeType, sourceAsset.localPath)) {
      let parsed: GrobidFulltextParseResult;
      try {
        parsed = await this.grobidParser.parse(sourceAsset, {
          beforeSend: verifyLiveAssetAndRights,
        });
      } catch (error) {
        if (error instanceof N7ProtectedAccessError) {
          await this.repository.upsertContentAsset(
            {
              ...sourceAsset,
              status: 'failed',
              updatedAt: new Date().toISOString(),
            },
            { expectedGeneration },
          );
          return {
            ready: false,
            reasonCode: 'N7_PROTECTED_PATH_ACCESS_DENIED',
            reasonMessage: error.message,
            diagnostics: [{
              code: 'N7_PROTECTED_PATH_ACCESS_DENIED',
              severity: 'blocker',
              local_path: sourceAsset.localPath,
            }],
          };
        }
        await this.repository.upsertContentAsset(
          {
            ...sourceAsset,
            status: 'missing',
            updatedAt: new Date().toISOString(),
          },
          { expectedGeneration },
        );
        return {
          ready: false,
          reasonCode: 'FULLTEXT_SOURCE_MISSING',
          reasonMessage: `Registered fulltext asset is not readable: ${sourceAsset.localPath}`,
          diagnostics: [{
            code: 'FULLTEXT_SOURCE_MISSING',
            severity: 'blocker',
            local_path: sourceAsset.localPath,
          }],
        };
      }
      if (!parsed.ready) {
        await this.repository.upsertContentAsset(
          {
            ...sourceAsset,
            status: parsed.reasonCode === 'FULLTEXT_PARSER_UNAVAILABLE' ? 'registered' : 'failed',
            updatedAt: new Date().toISOString(),
          },
          { expectedGeneration },
        );
        return parsed;
      }
      return this.persistFulltextPreprocessingResult({
        literature,
        sourceAsset,
        normalizedText: parsed.normalizedText,
        parserName: parsed.parserName,
        parserVersion: parsed.parserVersion,
        sections: parsed.sections,
        paragraphs: parsed.paragraphs,
        anchors: parsed.anchors,
        diagnostics: parsed.diagnostics,
        parserArtifact: {
          text: parsed.teiXml,
          mimeType: 'application/xml',
          extension: 'tei.xml',
        },
        stageRunId: options?.stageRunId,
      });
    }

    if (!this.isTextLikeAsset(sourceAsset.mimeType, sourceAsset.localPath)) {
      await this.repository.upsertContentAsset(
        {
          ...sourceAsset,
          status: 'unsupported',
          updatedAt: new Date().toISOString(),
        },
        { expectedGeneration },
      );
      return {
        ready: false,
        reasonCode: 'FULLTEXT_PARSER_UNSUPPORTED',
        reasonMessage: `No v1 fulltext parser is available for ${sourceAsset.mimeType}.`,
        diagnostics: [{
          code: 'FULLTEXT_PARSER_UNSUPPORTED',
          severity: 'blocker',
          mime_type: sourceAsset.mimeType,
          local_path: sourceAsset.localPath,
        }],
      };
    }

    let rawBytes: Buffer;
    try {
      rawBytes = await readUnprotectedFile(sourceAsset.localPath);
    } catch (error) {
      if (error instanceof N7ProtectedAccessError) {
        await this.repository.upsertContentAsset(
          {
            ...sourceAsset,
            status: 'failed',
            updatedAt: new Date().toISOString(),
          },
          { expectedGeneration },
        );
        return {
          ready: false,
          reasonCode: 'N7_PROTECTED_PATH_ACCESS_DENIED',
          reasonMessage: error.message,
          diagnostics: [{
            code: 'N7_PROTECTED_PATH_ACCESS_DENIED',
            severity: 'blocker',
            local_path: sourceAsset.localPath,
          }],
        };
      }
      await this.repository.upsertContentAsset(
        {
          ...sourceAsset,
          status: 'missing',
          updatedAt: new Date().toISOString(),
        },
        { expectedGeneration },
      );
      return {
        ready: false,
        reasonCode: 'FULLTEXT_SOURCE_MISSING',
        reasonMessage: `Registered fulltext asset is not readable: ${sourceAsset.localPath}`,
        diagnostics: [{
          code: 'FULLTEXT_SOURCE_MISSING',
          severity: 'blocker',
          local_path: sourceAsset.localPath,
        }],
      };
    }

    // R9-P2-2: Verify SHA-256 of bytes actually read from disk against registered checksum.
    const actualChecksum = crypto.createHash('sha256').update(rawBytes).digest('hex');
    if (sourceAsset.checksum && actualChecksum !== sourceAsset.checksum) {
      await this.repository.upsertContentAsset(
        {
          ...sourceAsset,
          status: 'failed',
          updatedAt: new Date().toISOString(),
        },
        { expectedGeneration },
      );
      return {
        ready: false,
        reasonCode: 'FULLTEXT_SOURCE_CHECKSUM_MISMATCH',
        reasonMessage:
          'Attached fulltext file bytes changed on disk since registration; please reattach the file to register the updated generation.',
        diagnostics: [{
          code: 'FULLTEXT_SOURCE_CHECKSUM_MISMATCH',
          severity: 'blocker',
          source_asset_id: sourceAsset.id,
          expected_checksum: sourceAsset.checksum,
          actual_checksum: actualChecksum,
        }],
      };
    }
    const rawText = rawBytes.toString('utf8');

    const preprocessedText = this.normalizeFulltext(rawText);
    if (!preprocessedText) {
      return {
        ready: false,
        reasonCode: 'FULLTEXT_EMPTY',
        reasonMessage: 'Registered fulltext asset does not contain readable text.',
        diagnostics: [{
          code: 'FULLTEXT_EMPTY',
          severity: 'blocker',
          local_path: sourceAsset.localPath,
        }],
      };
    }

    const parserName = this.isMarkdownAsset(sourceAsset.mimeType, sourceAsset.localPath)
      ? 'markdown-v1'
      : 'plain-text-v1';
    const parsed = this.parseNormalizedText(preprocessedText);
    return this.persistFulltextPreprocessingResult({
      literature,
      sourceAsset,
      normalizedText: preprocessedText,
      parserName,
      parserVersion: '1',
      sections: parsed.sections,
      paragraphs: parsed.paragraphs,
      anchors: parsed.anchors,
      diagnostics: parsed.diagnostics,
      parserArtifact: null,
      stageRunId: options?.stageRunId,
    });
  }

  private async persistFulltextPreprocessingResult(input: {
    literature: LiteratureRecord;
    sourceAsset: LiteratureContentAssetRecord;
    normalizedText: string;
    parserName: string;
    parserVersion: string;
    sections: ParsedSection[];
    paragraphs: ParsedParagraph[];
    anchors: ParsedAnchor[];
    diagnostics: Record<string, unknown>[];
    parserArtifact: { text: string; mimeType: string; extension: string } | null;
    stageRunId?: string;
  }): Promise<FulltextPreprocessingResult> {
    const { literature, sourceAsset, normalizedText, parserName, parserVersion } = input;
    const now = new Date().toISOString();
    const existingDocument = await this.repository.findFulltextDocumentBySourceAssetId(sourceAsset.id);
    const documentId = existingDocument?.id ?? crypto.randomUUID();
    const normalizedTextChecksum = sha256Text(normalizedText);
    // R37-P2-1: Give every full-text publication attempt its own immutable, publication-scoped
    // filenames (keyed by each file's own content digest + unique publicationId) so a stale reparse
    // that fails generation checks can NEVER overwrite sidecar/manifest files referenced by the
    // committed document row.
    const publicationId = crypto.randomUUID().slice(0, 12);
    const normalizedTextFile = await this.fileStore.writeTextArtifact({
      root: 'normalized_text',
      literatureId: literature.id,
      fileName: `${sourceAsset.id}-${normalizedTextChecksum.slice(0, 12)}-${publicationId}.normalized.txt`,
      text: normalizedText,
    });
    const parserArtifactChecksum = input.parserArtifact
      ? sha256Text(input.parserArtifact.text)
      : null;
    const parserArtifactFile = input.parserArtifact && parserArtifactChecksum
      ? await this.fileStore.writeTextArtifact({
          root: 'artifacts_cache',
          literatureId: literature.id,
          fileName: `${sourceAsset.id}-${parserArtifactChecksum.slice(0, 12)}-${publicationId}.${input.parserArtifact.extension}`,
          text: input.parserArtifact.text,
        })
      : null;
    const diagnosticsWithGeneration: Array<Record<string, unknown>> = [
      ...input.diagnostics.filter((entry) => entry?.code !== 'SOURCE_ASSET_GENERATION'),
      {
        code: 'SOURCE_ASSET_GENERATION',
        source_asset_id: sourceAsset.id,
        registration_seq: sourceAsset.registrationSeq ?? null,
        checksum: sourceAsset.checksum,
      },
    ];
    const document: LiteratureFulltextDocumentRecord = {
      id: documentId,
      literatureId: literature.id,
      sourceAssetId: sourceAsset.id,
      normalizedText: null,
      normalizedTextPath: normalizedTextFile.path,
      normalizedTextChecksum,
      parserName,
      parserVersion,
      parserArtifactPath: parserArtifactFile?.path ?? null,
      parserArtifactMimeType: input.parserArtifact?.mimeType ?? null,
      status: 'READY',
      diagnostics: diagnosticsWithGeneration,
      createdAt: existingDocument?.createdAt ?? now,
      updatedAt: now,
    };

    const expectedGeneration = {
      registrationSeq: sourceAsset.registrationSeq ?? null,
      checksum: sourceAsset.checksum,
    };

    // R12-P1-2: Preserve existing section/paragraph/anchor IDs on exact reprocess (and assign
    // deterministic IDs to newly extracted entries) so frozen SearchRun fulltext_paragraph refs
    // never dangle when preprocessing is re-executed on an unchanged PDF.
    const [existingSections, existingParagraphs, existingAnchors] = existingDocument
      ? await Promise.all([
          this.repository.listFulltextSectionsByDocumentId(existingDocument.id),
          this.repository.listFulltextParagraphsByDocumentId(existingDocument.id),
          this.repository.listFulltextAnchorsByDocumentId(existingDocument.id),
        ])
      : [[], [], []];

    // R12-P1-2 & T-160: Preserve existing section/paragraph/anchor IDs on reprocess (including
    // when GROBID rotates random xml:id attributes or inserts teiHeader sec-abstract) via two-pass
    // allocation: exact (parserId, checksum) match first, then content-checksum fallback.
    const allocateStableIdentities = <
      TExisting extends { id: string; createdAt: string },
      TNext,
    >(
      namespace: string,
      existingRows: TExisting[],
      nextRows: TNext[],
      primaryKeyOfExisting: (row: TExisting) => string,
      fallbackKeyOfExisting: (row: TExisting) => string | null,
      primaryKeyOfNext: (row: TNext) => string,
      fallbackKeyOfNext: (row: TNext) => string | null,
    ): Array<{ id: string; createdAt: string }> => {
      const existingByPrimary = new Map<string, TExisting[]>();
      const existingByFallback = new Map<string, TExisting[]>();
      for (const row of existingRows) {
        const pk = primaryKeyOfExisting(row);
        const pkBucket = existingByPrimary.get(pk) ?? [];
        pkBucket.push(row);
        existingByPrimary.set(pk, pkBucket);

        const fk = fallbackKeyOfExisting(row);
        if (fk) {
          const fkBucket = existingByFallback.get(fk) ?? [];
          fkBucket.push(row);
          existingByFallback.set(fk, fkBucket);
        }
      }

      const assigned = new Array<{ id: string; createdAt: string } | null>(nextRows.length).fill(null);
      const usedIds = new Set<string>();

      // Pass 1: exact (parserId, checksum) matches take precedence so they are never stolen.
      for (let i = 0; i < nextRows.length; i += 1) {
        const pk = primaryKeyOfNext(nextRows[i]!);
        const bucket = existingByPrimary.get(pk);
        while (bucket && bucket.length > 0) {
          const match = bucket.shift()!;
          if (!usedIds.has(match.id)) {
            usedIds.add(match.id);
            assigned[i] = { id: match.id, createdAt: match.createdAt };
            break;
          }
        }
      }

      // Pass 2: fallback to exact content checksum (survives GROBID random xml:id rotation),
      // then deterministic UUID allocation for genuinely new rows.
      const keyOccurrences = new Map<string, number>();
      for (let i = 0; i < nextRows.length; i += 1) {
        if (assigned[i]) continue;
        const row = nextRows[i]!;
        const fk = fallbackKeyOfNext(row);
        if (fk) {
          const bucket = existingByFallback.get(fk);
          while (bucket && bucket.length > 0) {
            const match = bucket.shift()!;
            if (!usedIds.has(match.id)) {
              usedIds.add(match.id);
              assigned[i] = { id: match.id, createdAt: match.createdAt };
              break;
            }
          }
        }
        if (assigned[i]) continue;
        const seedKey = fk || primaryKeyOfNext(row);
        let occ = keyOccurrences.get(seedKey) ?? 0;
        let candidate = deterministicFulltextUuid(`${namespace}:${documentId}:${seedKey}:${occ}`);
        while (usedIds.has(candidate)) {
          occ += 1;
          candidate = deterministicFulltextUuid(`${namespace}:${documentId}:${seedKey}:${occ}`);
        }
        keyOccurrences.set(seedKey, occ + 1);
        usedIds.add(candidate);
        assigned[i] = { id: candidate, createdAt: now };
      }

      return assigned as Array<{ id: string; createdAt: string }>;
    };

    const sectionIdentities = allocateStableIdentities(
      'fulltext_section',
      existingSections,
      input.sections,
      (row) => `${row.sectionId}:${row.checksum}`,
      (row) => row.checksum || null,
      (row) => `${row.sectionId}:${row.checksum}`,
      (row) => row.checksum || null,
    );
    const paragraphIdentities = allocateStableIdentities(
      'fulltext_paragraph',
      existingParagraphs,
      input.paragraphs,
      (row) => `${row.paragraphId}:${row.checksum}`,
      (row) => row.checksum || null,
      (row) => `${row.paragraphId}:${row.checksum}`,
      (row) => row.checksum || null,
    );
    const anchorIdentities = allocateStableIdentities(
      'fulltext_anchor',
      existingAnchors,
      input.anchors,
      (row) => `${row.anchorId}:${row.checksum ?? ''}`,
      (row) => row.checksum || null,
      (row) => `${row.anchorId}:${row.checksum ?? ''}`,
      (row) => row.checksum || null,
    );

    const preparedSections = input.sections.map((section, index) => {
      const identity = sectionIdentities[index]!;
      return {
        ...section,
        id: identity.id,
        documentId,
        createdAt: identity.createdAt,
        updatedAt: now,
      };
    });
    const preparedParagraphs = input.paragraphs.map((paragraph, index) => {
      const identity = paragraphIdentities[index]!;
      return {
        ...paragraph,
        id: identity.id,
        documentId,
        createdAt: identity.createdAt,
        updatedAt: now,
      };
    });
    const preparedAnchors = input.anchors.map((anchor, index) => {
      const identity = anchorIdentities[index]!;
      return {
        ...anchor,
        id: identity.id,
        documentId,
        createdAt: identity.createdAt,
        updatedAt: now,
      };
    });

    const payload = {
      normalized_text_ref: {
        path: normalizedTextFile.path,
        checksum: normalizedTextChecksum,
        byte_size: normalizedTextFile.byteSize,
      },
      parser_artifact_ref: parserArtifactFile
        ? {
            path: parserArtifactFile.path,
            checksum: parserArtifactFile.checksum,
            mime_type: input.parserArtifact?.mimeType ?? null,
            byte_size: parserArtifactFile.byteSize,
          }
        : null,
      document_id: documentId,
      source_asset_id: sourceAsset.id,
      source_asset_checksum: sourceAsset.checksum,
      source_registration_seq: sourceAsset.registrationSeq ?? null,
      normalized_text_checksum: normalizedTextChecksum,
      parser_name: parserName,
      parser_version: parserVersion,
      sections: preparedSections.map((section) => ({
        section_id: section.sectionId,
        title: section.title,
        level: section.level,
        start_offset: section.startOffset,
        end_offset: section.endOffset,
        checksum: section.checksum,
      })),
      paragraphs: preparedParagraphs.map((paragraph) => ({
        paragraph_id: paragraph.paragraphId,
        section_id: paragraph.sectionId,
        text: paragraph.text,
        start_offset: paragraph.startOffset,
        end_offset: paragraph.endOffset,
        page_number: paragraph.pageNumber,
        checksum: paragraph.checksum,
      })),
      anchors: preparedAnchors.map((anchor) => ({
        anchor_id: anchor.anchorId,
        anchor_type: anchor.anchorType,
        label: anchor.label,
        text: anchor.text,
        page_number: anchor.pageNumber,
        bbox: anchor.bbox,
        checksum: anchor.checksum,
      })),
      diagnostics: input.diagnostics,
      generated_at: now,
    };
    const manifestChecksum = sha256Text(JSON.stringify(payload));
    const payloadFile = await this.fileStore.writeJsonArtifact({
      root: 'artifacts_cache',
      literatureId: literature.id,
      fileName: `${sourceAsset.id}-${manifestChecksum.slice(0, 12)}-${publicationId}.preprocessed-manifest.json`,
      payload,
    });
    const createdPublicationFiles = [
      normalizedTextFile.path,
      ...(parserArtifactFile ? [parserArtifactFile.path] : []),
      payloadFile.path,
    ];
    const cleanupAbortedPublicationFiles = async (): Promise<void> => {
      await Promise.allSettled(createdPublicationFiles.map((filePath) => fs.unlink(filePath)));
    };
    const existingArtifact = await this.repository.findPipelineArtifact(
      literature.id,
      'FULLTEXT_PREPROCESSED',
      'PREPROCESSED_TEXT',
    );
    const preprocessedArtifact: LiteraturePipelineArtifactRecord = {
      id: existingArtifact?.id ?? crypto.randomUUID(),
      literatureId: literature.id,
      stageCode: 'FULLTEXT_PREPROCESSED',
      artifactType: 'PREPROCESSED_TEXT',
      payload,
      payloadPath: payloadFile.path,
      checksum: normalizedTextChecksum,
      createdAt: existingArtifact?.createdAt ?? now,
      updatedAt: now,
    };
    const stageState = input.stageRunId
      ? {
          id: crypto.randomUUID(),
          literatureId: literature.id,
          stageCode: 'FULLTEXT_PREPROCESSED' as const,
          status: 'SUCCEEDED' as const,
          lastRunId: input.stageRunId,
          detail: {
            stage_code: 'FULLTEXT_PREPROCESSED',
            artifact_type: preprocessedArtifact.artifactType,
            text_length: normalizedText.length,
            document_id: documentId,
            source_asset_id: sourceAsset.id,
            normalized_text_checksum: normalizedTextChecksum,
            section_count: preparedSections.length,
            paragraph_count: preparedParagraphs.length,
            anchor_count: preparedAnchors.length,
            diagnostics: input.diagnostics,
          },
          updatedAt: now,
        }
      : undefined;

    // R36-P1-2: Verify authoritative PDF generation under the per-literature registration lock
    // and publish bundle + ready asset + PREPROCESSED_TEXT artifact + owned stage state in ONE
    // atomic repository transaction so a replacement PDF at any path prevents half-published state.
    let bundle;
    try {
      bundle = await this.repository.upsertFulltextExtractionBundle(
        {
          document,
          sections: preparedSections,
          paragraphs: preparedParagraphs,
          anchors: preparedAnchors,
        },
        {
          expectedGeneration,
          markSourceAssetReadyAt: now,
          preprocessedArtifact,
          ...(stageState ? { stageState } : {}),
        },
      );
    } catch (error) {
      await cleanupAbortedPublicationFiles();
      if (error instanceof Error && error.message === 'STALE_CONTENT_ASSET_GENERATION') {
        return {
          ready: false,
          reasonCode: 'FULLTEXT_SOURCE_SUPERSEDED',
          reasonMessage: 'A newer raw fulltext asset was registered while preprocessing was in flight.',
          diagnostics: [{
            code: 'FULLTEXT_SOURCE_SUPERSEDED',
            severity: 'warning',
            source_asset_id: sourceAsset.id,
          }],
        };
      }
      throw error;
    }

    return {
      ready: true,
      id: preprocessedArtifact.id,
      artifactType: preprocessedArtifact.artifactType,
      textLength: normalizedText.length,
      documentId: bundle.document.id,
      sourceAssetId: sourceAsset.id,
      normalizedTextChecksum,
      sectionCount: bundle.sections.length,
      paragraphCount: bundle.paragraphs.length,
      anchorCount: bundle.anchors.length,
      diagnostics: input.diagnostics,
      stageStateCommitted: Boolean(stageState),
    };
  }

  /**
   * R18-P1-2: Extract the exact PDF generation actually processed from upstream artifact payloads
   * or the persisted LiteratureFulltextDocument's SOURCE_ASSET_GENERATION diagnostic — NEVER
   * guessing from the currently active raw_fulltext asset at publication time.
   */
  async extractProcessedSourceGeneration(
    _literatureId: string,
    artifact: LiteraturePipelineArtifactRecord,
  ): Promise<{ assetId: string; registrationSeq: string | null; checksum: string } | null> {
    const payload = this.readRecord(artifact.payload) ?? {};
    const sourceArtifacts = this.readRecord(payload.source_artifacts) ?? {};

    const readString = (obj: Record<string, unknown>, key: string): string | null =>
      typeof obj[key] === 'string' && (obj[key] as string).trim().length > 0
        ? (obj[key] as string).trim()
        : null;

    const fromSourceArtifactsAssetId = readString(sourceArtifacts, 'source_asset_id');
    const fromSourceArtifactsChecksum = readString(sourceArtifacts, 'source_asset_checksum');
    const fromSourceArtifactsSeq = readString(sourceArtifacts, 'source_registration_seq');
    if (fromSourceArtifactsAssetId && fromSourceArtifactsChecksum) {
      return {
        assetId: fromSourceArtifactsAssetId,
        registrationSeq: fromSourceArtifactsSeq,
        checksum: fromSourceArtifactsChecksum,
      };
    }

    const fromPayloadAssetId = readString(payload, 'source_asset_id');
    const fromPayloadChecksum = readString(payload, 'source_asset_checksum');
    const fromPayloadSeq = readString(payload, 'source_registration_seq');
    if (fromPayloadAssetId && fromPayloadChecksum) {
      return {
        assetId: fromPayloadAssetId,
        registrationSeq: fromPayloadSeq,
        checksum: fromPayloadChecksum,
      };
    }

    // R21-P2-1: Never infer artifact provenance from a mutable LiteratureFulltextDocument row
    // (which may have been overwritten in place by a replacement PDF before a new PREPROCESSED_TEXT
    // artifact was published). Require generation provenance pinned on the artifact payload itself.
    return null;
  }

  async ensureChunked(
    literatureId: string,
    preprocessed: LiteraturePipelineArtifactRecord,
    verifiedKeyContentArtifact?: LiteraturePipelineArtifactRecord | null,
  ): Promise<LiteraturePipelineArtifactRecord> {
    const keyContent =
      verifiedKeyContentArtifact !== undefined
        ? verifiedKeyContentArtifact
        : await this.repository.findPipelineArtifact(literatureId, 'KEY_CONTENT_READY', 'KEY_CONTENT_DOSSIER');
    const chunks = await this.buildClassifiedChunks(literatureId, preprocessed, keyContent);
    const sourceGen = await this.extractProcessedSourceGeneration(literatureId, preprocessed);
    const preprocessedDocId =
      typeof preprocessed.payload.document_id === 'string' && preprocessed.payload.document_id.trim().length > 0
        ? preprocessed.payload.document_id.trim()
        : null;

    return this.upsertPipelineArtifact({
      literatureId,
      stageCode: 'CHUNKED',
      artifactType: 'CHUNKS',
      payload: {
        chunks,
        chunking_profile: 'section-aware-key-content-v2',
        previous_chunking_profile: 'flat-classified-v1',
        available_chunking_profiles: ['flat-classified-v1', 'section-aware-key-content-v2'],
        chunk_count: chunks.length,
        source_artifacts: {
          fulltext_artifact_id: preprocessed.id,
          fulltext_checksum: preprocessed.checksum,
          ...(preprocessedDocId ? { fulltext_document_id: preprocessedDocId } : {}),
          ...(sourceGen
            ? {
                source_asset_id: sourceGen.assetId,
                source_registration_seq: sourceGen.registrationSeq,
                source_asset_checksum: sourceGen.checksum,
              }
            : {}),
          key_content_artifact_type: 'KEY_CONTENT_DOSSIER',
          ...(keyContent
            ? {
                key_content_artifact_id: keyContent.id,
                key_content_checksum: keyContent.checksum,
                key_content_updated_at: keyContent.updatedAt,
              }
            : {}),
        },
      },
      checksum: this.sha256(JSON.stringify(chunks)),
    });
  }

  async ensureEmbedded(
    literatureId: string,
    chunkArtifact: LiteraturePipelineArtifactRecord,
    options?: {
      expectedChunkChecksum?: string | null;
      maxEmbeddingBatches?: number;
      enforceSingleAttempt?: boolean;
    },
  ): Promise<EmbeddingArtifactResult> {
    const chunks = this.readChunks(chunkArtifact);
    if (chunks.length === 0) {
      return {
        ready: false,
        reasonCode: 'CHUNKS_EMPTY',
        reasonMessage: 'CHUNKED artifact does not contain embeddable chunks.',
        diagnostics: [{ code: 'CHUNKS_EMPTY', severity: 'blocker' }],
      };
    }

    const chunkSourceGen = await this.extractProcessedSourceGeneration(literatureId, chunkArtifact);

    const reusableArtifact = await this.findReusableEmbeddingArtifact(literatureId, chunkArtifact, chunks);
    if (reusableArtifact) {
      return {
        ready: true,
        artifact: reusableArtifact,
        reusedExisting: true,
      };
    }

    // R24-P2-4: Enforce the reserved embedding batch cap against the exact chunks about to be
    // sent to the provider so concurrent rechunking between budget reservation and stage execution
    // can never dispatch more provider calls than reserved.
    if (options?.maxEmbeddingBatches !== undefined) {
      const actualBatches = Math.max(1, splitEmbeddingInputBatches(chunks.map((chunk) => chunk.text)).length);
      if (actualBatches > options.maxEmbeddingBatches) {
        return {
          ready: false,
          reasonCode: 'PROVIDER_CALL_BUDGET_EXCEEDED',
          reasonMessage: `Current CHUNKS artifact requires ${actualBatches} embedding batch call(s), exceeding the reserved dispatch cap (${options.maxEmbeddingBatches}).`,
          diagnostics: [
            {
              code: 'PROVIDER_CALL_BUDGET_EXCEEDED',
              severity: 'blocker',
              reserved_batches: options.maxEmbeddingBatches,
              actual_batches: actualBatches,
              expected_chunk_checksum: options.expectedChunkChecksum ?? null,
              actual_chunk_checksum: chunkArtifact.checksum ?? null,
            },
          ],
        };
      }
    }

    const embedded = await this.embedChunks(chunks, {
      enforceSingleAttempt: options?.enforceSingleAttempt === true,
    });
    if (!embedded.ready) {
      return embedded;
    }

    const artifact = await this.upsertPipelineArtifact({
      literatureId,
      stageCode: 'EMBEDDED',
      artifactType: 'EMBEDDINGS',
      payload: {
        provider: embedded.provider,
        profile_id: embedded.profileId,
        model: embedded.model,
        dimension: embedded.dimension,
        vectors: embedded.vectors,
        telemetry: this.toLlmTelemetryRecord(embedded.telemetry),
        reused_existing: false,
        source_artifacts: {
          chunk_artifact_id: chunkArtifact.id,
          chunk_artifact_checksum: chunkArtifact.checksum,
          chunk_count: chunks.length,
          chunk_content_checksums: chunks.map((chunk) => chunk.content_checksum),
          ...(chunkSourceGen
            ? {
                source_asset_id: chunkSourceGen.assetId,
                source_registration_seq: chunkSourceGen.registrationSeq,
                source_asset_checksum: chunkSourceGen.checksum,
              }
            : {}),
        },
      },
      checksum: this.sha256(JSON.stringify(embedded.vectors)),
    });
    return { ready: true, artifact, reusedExisting: false };
  }

  async ensureIndexed(
    literatureId: string,
    chunkArtifact: LiteraturePipelineArtifactRecord,
    embeddedArtifact: LiteraturePipelineArtifactRecord,
  ): Promise<LiteraturePipelineArtifactRecord> {
    const chunks = this.readChunks(chunkArtifact);
    const vectors = Array.isArray(embeddedArtifact.payload.vectors)
      ? embeddedArtifact.payload.vectors.length
      : 0;
    if (chunks.length === 0 || vectors !== chunks.length) {
      throw new Error(`Index smoke check failed: chunk/vector count mismatch (${chunks.length}/${vectors}).`);
    }

    const tokenToChunkIds = new Map<string, string[]>();
    for (const chunk of chunks) {
      const tokens = this.tokenize(chunk.text);
      for (const token of tokens) {
        const existing = tokenToChunkIds.get(token) ?? [];
        if (!existing.includes(chunk.chunk_id)) {
          tokenToChunkIds.set(token, [...existing, chunk.chunk_id]);
        }
      }
    }

    const tokenIndexObject = Object.fromEntries(tokenToChunkIds.entries());
    if (tokenToChunkIds.size === 0) {
      throw new Error('Index smoke check failed: token index is empty.');
    }

    return this.upsertPipelineArtifact({
      literatureId,
      stageCode: 'INDEXED',
      artifactType: 'LOCAL_INDEX',
      payload: {
        index_version: 'local-v1',
        token_count: tokenToChunkIds.size,
        chunk_count: chunks.length,
        vector_count: vectors,
        token_to_chunk_ids: tokenIndexObject,
      },
      checksum: this.sha256(JSON.stringify(tokenIndexObject)),
    });
  }

  private async findReusableEmbeddingArtifact(
    literatureId: string,
    chunkArtifact: LiteraturePipelineArtifactRecord,
    chunks: ChunkRecord[],
  ): Promise<LiteraturePipelineArtifactRecord | null> {
    const existing = await this.repository.findPipelineArtifact(literatureId, 'EMBEDDED', 'EMBEDDINGS');
    if (!existing || existing.checksum === null) {
      return null;
    }
    const sourceArtifacts = this.readRecord(existing.payload.source_artifacts);
    if (!sourceArtifacts || sourceArtifacts.chunk_artifact_checksum !== chunkArtifact.checksum) {
      return null;
    }

    const profile = await this.options.settingsService?.resolveActiveEmbeddingProfile();
    const configuredDefaultProfile = configuredLiteratureEmbeddingProfile('default');
    const expectedProfileId = profile?.profileId ?? configuredDefaultProfile.profile_id;
    const expectedProvider = profile?.provider ?? configuredDefaultProfile.provider;
    const expectedModel = profile?.model ?? configuredDefaultProfile.model;
    const expectedDimension = profile ? profile.dimensions : configuredDefaultProfile.dimensions;
    if (
      existing.payload.profile_id !== expectedProfileId
      || existing.payload.provider !== expectedProvider
      || existing.payload.model !== expectedModel
    ) {
      return null;
    }

    const vectors = this.readEmbeddings(existing);
    if (vectors.length !== chunks.length) {
      return null;
    }
    const chunkIdSet = new Set(chunks.map((chunk) => chunk.chunk_id));
    if (!vectors.every((vector) => chunkIdSet.has(vector.chunk_id) && vector.vector.length > 0)) {
      return null;
    }
    const dimension = vectors[0]?.vector.length ?? 0;
    if (expectedDimension !== null && dimension !== expectedDimension) {
      return null;
    }
    return existing;
  }

  async persistEmbeddingVersionSnapshot(input: {
    literatureId: string;
    chunkArtifact: LiteraturePipelineArtifactRecord;
    embeddedArtifact: LiteraturePipelineArtifactRecord;
  }): Promise<LiteratureEmbeddingVersionRecord> {
    if (!(await this.repository.findLiteratureById(input.literatureId))) {
      throw new AppError(404, 'NOT_FOUND', `Literature ${input.literatureId} not found.`);
    }

    const latestVersion = await this.repository.findLatestEmbeddingVersionByLiteratureId(input.literatureId);
    const now = new Date().toISOString();
    const chunks = this.readChunks(input.chunkArtifact);
    const vectors = this.readEmbeddings(input.embeddedArtifact);
    const vectorByChunkId = new Map(vectors.map((vector) => [vector.chunk_id, vector.vector]));
    const provider = typeof input.embeddedArtifact.payload.provider === 'string'
      ? input.embeddedArtifact.payload.provider
      : 'openai';
    const model = typeof input.embeddedArtifact.payload.model === 'string'
      ? input.embeddedArtifact.payload.model
      : 'unknown';
    const profileId = typeof input.embeddedArtifact.payload.profile_id === 'string'
      ? input.embeddedArtifact.payload.profile_id
      : null;
    const dimension = vectors[0]?.vector.length ?? 0;
    // R18-P1-2: Carry the exact processed PDF generation strictly from chunkArtifact (NEVER
    // reading the live authoritative asset to retroactively attribute stale vectors to a newer PDF)
    // and verify it under the per-literature registration lock before persisting!
    const processedSourceGen =
      (await this.extractProcessedSourceGeneration(input.literatureId, input.chunkArtifact))
      ?? (await this.extractProcessedSourceGeneration(input.literatureId, input.embeddedArtifact));
    if (!processedSourceGen) {
      // If a raw_fulltext asset exists on this literature yet the chunk artifact carries NO
      // processed PDF generation provenance, refuse to claim verified lineage.
      const existingRawAssets = (await this.repository.listContentAssetsByLiteratureId(input.literatureId))
        .filter((asset) => asset.assetKind === 'raw_fulltext');
      if (existingRawAssets.length > 0) {
        throw new Error('STALE_CONTENT_ASSET_GENERATION');
      }
    }

    const sourceArtifacts = this.readRecord(input.chunkArtifact.payload.source_artifacts) ?? {};
    const keyContentArtifactId = this.readString(sourceArtifacts.key_content_artifact_id);
    const keyContentChecksum = this.readString(sourceArtifacts.key_content_checksum);

    // R19-P2-3 & R41-P3-1: Include BOTH processedSourceGen AND dossier revision
    // (key_content_artifact_id / key_content_checksum) in existing-version lookup so reattaching
    // unchanged full text OR editing dossier notes (changing dossier checksum without changing
    // chunk vectors) creates a fresh version carrying the updated lineageJson while still reusing
    // the unchanged vectors from EMBEDDINGS.
    const existingMatchingVersion = await this.findExistingEmbeddingVersionForArtifacts({
      literatureId: input.literatureId,
      provider,
      model,
      profileId,
      dimension,
      chunkArtifactChecksum: input.chunkArtifact.checksum,
      embeddingArtifactChecksum: input.embeddedArtifact.checksum,
      processedSourceGen,
      keyContentArtifactId,
      keyContentChecksum,
    });

    const lineageJson: Record<string, unknown> = {
      lineage_verified: true,
      source_asset_id: processedSourceGen?.assetId ?? null,
      source_registration_seq: processedSourceGen?.registrationSeq ?? null,
      source_asset_checksum: processedSourceGen?.checksum ?? null,
      ...(keyContentArtifactId ? { key_content_artifact_id: keyContentArtifactId } : {}),
      ...(keyContentChecksum ? { key_content_checksum: keyContentChecksum } : {}),
      chunk_artifact_checksum: input.chunkArtifact.checksum,
      embedded_artifact_checksum: input.embeddedArtifact.checksum,
      recorded_at: now,
    };

    if (existingMatchingVersion) {
      if (processedSourceGen) {
        const live = await this.selectAuthoritativeRawFulltextAsset(input.literatureId);
        if (
          !live.ok
          || live.asset.id !== processedSourceGen.assetId
          || (live.asset.registrationSeq ?? null) !== processedSourceGen.registrationSeq
          || live.asset.checksum !== processedSourceGen.checksum
        ) {
          throw new Error('STALE_CONTENT_ASSET_GENERATION');
        }
      }
      await this.materializeNativeRetrievalVectorsForVersion({
        version: existingMatchingVersion,
        vectorByChunkId,
        now,
      });
      return existingMatchingVersion;
    }

    const version = await this.repository.createEmbeddingVersion(
      {
        id: crypto.randomUUID(),
        literatureId: input.literatureId,
        versionNo: (latestVersion?.versionNo ?? 0) + 1,
        status: 'READY',
        profileId,
        provider,
        model,
        dimension,
        chunkCount: chunks.length,
        vectorCount: vectors.length,
        tokenCount: 0,
        inputChecksum: this.sha256(`${input.chunkArtifact.checksum ?? ''}:${input.embeddedArtifact.checksum ?? ''}`),
        chunkArtifactChecksum: input.chunkArtifact.checksum,
        embeddingArtifactChecksum: input.embeddedArtifact.checksum,
        indexArtifactChecksum: null,
        indexPublicationRevisionId: null,
        lineageJson,
        indexedAt: null,
        activatedAt: null,
        createdAt: now,
        updatedAt: now,
      },
      processedSourceGen ? { expectedContentAssetGeneration: processedSourceGen } : undefined,
    );

    const embeddingChunks = chunks.map((chunk) => ({
      id: crypto.randomUUID(),
      embeddingVersionId: version.id,
      literatureId: input.literatureId,
      chunkId: chunk.chunk_id,
      chunkIndex: chunk.index,
      text: chunk.text,
      startOffset: chunk.start_offset,
      endOffset: chunk.end_offset,
      chunkType: chunk.chunk_type,
      sourceRefs: chunk.source_refs,
      metadata: chunk.metadata,
      contentChecksum: chunk.content_checksum,
      createdAt: now,
      updatedAt: now,
    }));
    await this.repository.createEmbeddingChunks(embeddingChunks);
    await this.materializeNativeRetrievalVectors({
      version,
      chunks: embeddingChunks,
      vectorByChunkId,
      now,
    });

    return version;
  }

  matchesSourceGenerationLineage(
    lineageJson: Record<string, unknown> | null | undefined,
    processedSourceGen: {
      assetId: string;
      registrationSeq: string | null;
      checksum: string;
    } | null,
  ): boolean {
    const lineage = this.readRecord(lineageJson);
    if (!lineage) {
      return false;
    }
    const lineageAssetId =
      typeof lineage.source_asset_id === 'string' && lineage.source_asset_id.trim().length > 0
        ? lineage.source_asset_id.trim()
        : null;
    const lineageSeq =
      typeof lineage.source_registration_seq === 'string' && lineage.source_registration_seq.trim().length > 0
        ? lineage.source_registration_seq.trim()
        : null;
    const lineageChecksum =
      typeof lineage.source_asset_checksum === 'string' && lineage.source_asset_checksum.trim().length > 0
        ? lineage.source_asset_checksum.trim()
        : null;
    if (!processedSourceGen) {
      return lineageAssetId === null && lineageSeq === null && lineageChecksum === null;
    }
    return (
      lineageAssetId === processedSourceGen.assetId
      && lineageSeq === processedSourceGen.registrationSeq
      && lineageChecksum === processedSourceGen.checksum
    );
  }

  matchesKeyContentLineage(
    lineageJson: Record<string, unknown> | null | undefined,
    expected: {
      keyContentArtifactId: string | null;
      keyContentChecksum: string | null;
    },
  ): boolean {
    const lineage = this.readRecord(lineageJson);
    if (!lineage) {
      return false;
    }
    const lineageArtifactId = this.readString(lineage.key_content_artifact_id);
    const lineageChecksum = this.readString(lineage.key_content_checksum);
    return (
      lineageArtifactId === expected.keyContentArtifactId
      && lineageChecksum === expected.keyContentChecksum
    );
  }

  private async findExistingEmbeddingVersionForArtifacts(input: {
    literatureId: string;
    provider: string;
    model: string;
    profileId: string | null;
    dimension: number;
    chunkArtifactChecksum: string | null;
    embeddingArtifactChecksum: string | null;
    processedSourceGen: {
      assetId: string;
      registrationSeq: string | null;
      checksum: string;
    } | null;
    keyContentArtifactId: string | null;
    keyContentChecksum: string | null;
  }): Promise<LiteratureEmbeddingVersionRecord | null> {
    const versions = await this.repository.listEmbeddingVersionsByLiteratureIds([input.literatureId]);
    return versions
      .filter((version) =>
        ['READY', 'INDEXED'].includes(version.status)
        // R17-P1-2: Never reuse a pre-migration legacy embedding version lacking immutable lineage.
        && Boolean(version.lineageJson)
        // R19-P2-3: Require exact processed source generation match so a reattached PDF with
        // unchanged text creates a fresh version for the new registrationSeq.
        && this.matchesSourceGenerationLineage(version.lineageJson, input.processedSourceGen)
        // R41-P3-1: Require exact dossier revision match so a notes-only curation edit that
        // changes the dossier checksum without altering chunk vectors publishes a fresh version
        // with the updated lineageJson.
        && this.matchesKeyContentLineage(version.lineageJson, {
          keyContentArtifactId: input.keyContentArtifactId,
          keyContentChecksum: input.keyContentChecksum,
        })
        && version.provider === input.provider
        && version.model === input.model
        && version.profileId === input.profileId
        && version.dimension === input.dimension
        && version.chunkArtifactChecksum === input.chunkArtifactChecksum
        && version.embeddingArtifactChecksum === input.embeddingArtifactChecksum,
      )
      .sort((left, right) => right.versionNo - left.versionNo)[0] ?? null;
  }

  async activateLatestReadyEmbeddingVersion(input: {
    literatureId: string;
    chunkArtifact: LiteraturePipelineArtifactRecord;
    embeddedArtifact: LiteraturePipelineArtifactRecord;
    indexedArtifact: LiteraturePipelineArtifactRecord;
  }): Promise<LiteratureEmbeddingVersionRecord> {
    const literature = await this.repository.findLiteratureById(input.literatureId);
    if (!literature) {
      throw new AppError(404, 'NOT_FOUND', `Literature ${input.literatureId} not found.`);
    }

    const processedSourceGen =
      (await this.extractProcessedSourceGeneration(input.literatureId, input.chunkArtifact))
      ?? (await this.extractProcessedSourceGeneration(input.literatureId, input.embeddedArtifact));
    const chunkSourceArtifacts = this.readRecord(input.chunkArtifact.payload.source_artifacts) ?? {};
    const expectedKeyContentArtifactId = this.readString(chunkSourceArtifacts.key_content_artifact_id);
    const expectedKeyContentChecksum = this.readString(chunkSourceArtifacts.key_content_checksum);

    const versions = await this.repository.listEmbeddingVersionsByLiteratureIds([input.literatureId]);
    const matchesCurrentArtifacts = (item: LiteratureEmbeddingVersionRecord) =>
      // R17-P1-2, R19-P2-3 & R41-P3-1: Require verified immutable publication lineage matching
      // artifact checksums, current processed PDF generation, AND current dossier revision.
      Boolean(item.lineageJson)
      && this.matchesSourceGenerationLineage(item.lineageJson, processedSourceGen)
      && this.matchesKeyContentLineage(item.lineageJson, {
        keyContentArtifactId: expectedKeyContentArtifactId,
        keyContentChecksum: expectedKeyContentChecksum,
      })
      && item.chunkArtifactChecksum === input.chunkArtifact.checksum
      && item.embeddingArtifactChecksum === input.embeddedArtifact.checksum;
    const readyVersion = versions
      .filter((item) =>
        item.status === 'READY'
        && matchesCurrentArtifacts(item),
      )
      .sort((left, right) => right.versionNo - left.versionNo)[0];
    const activeIndexedVersion = literature.activeEmbeddingVersionId
      ? versions.find((item) =>
          item.id === literature.activeEmbeddingVersionId
          && item.status === 'INDEXED'
          && matchesCurrentArtifacts(item),
        )
      : undefined;
    const version = readyVersion ?? activeIndexedVersion;
    if (!version) {
      throw new Error('A READY or active INDEXED embedding version with verified publication lineage matching the current CHUNKED and EMBEDDED artifacts is required before INDEXED can activate.');
    }

    await this.assertNativeRetrievalVectorActivationReady(version);

    // R18-P1-2: Recheck the processed PDF generation carried on the embedding version / chunk
    // artifact under the per-literature registration lock BEFORE activating the index.
    const versionLineage = this.readRecord(version.lineageJson) ?? {};
    const lineageSourceAssetId =
      typeof versionLineage.source_asset_id === 'string' && versionLineage.source_asset_id.trim().length > 0
        ? versionLineage.source_asset_id.trim()
        : null;
    const lineageSourceChecksum =
      typeof versionLineage.source_asset_checksum === 'string' && versionLineage.source_asset_checksum.trim().length > 0
        ? versionLineage.source_asset_checksum.trim()
        : null;
    const lineageSourceSeq =
      typeof versionLineage.source_registration_seq === 'string' && versionLineage.source_registration_seq.trim().length > 0
        ? versionLineage.source_registration_seq.trim()
        : null;
    const expectedGeneration =
      lineageSourceAssetId && lineageSourceChecksum
        ? {
            assetId: lineageSourceAssetId,
            registrationSeq: lineageSourceSeq,
            checksum: lineageSourceChecksum,
          }
        : await this.extractProcessedSourceGeneration(input.literatureId, input.chunkArtifact);

    const tokenEntries = [...this.readTokenToChunkIds(input.indexedArtifact).entries()];
    const now = new Date().toISOString();
    const indexPublicationRevisionId = crypto.randomUUID();
    const nextLineageJson: Record<string, unknown> = {
      ...(version.lineageJson ?? {}),
      lineage_verified: true,
      index_artifact_checksum: input.indexedArtifact.checksum,
      index_publication_revision_id: indexPublicationRevisionId,
      activated_at: now,
    };
    // T-130 W-09 (D9): token-index rows are write-only in production — retrieval re-tokenizes
    // live and nothing reads LiteratureEmbeddingTokenIndex. Stop writing (saves ~2.3M rows of
    // maintenance and transaction cost); tokenCount stays derived from the indexed artifact.
    // The table is schema-deprecated for one observation release before a separate drop.

    const updated = await this.repository.updateEmbeddingVersion(
      version.id,
      {
        status: 'INDEXED',
        tokenCount: tokenEntries.length,
        indexArtifactChecksum: input.indexedArtifact.checksum,
        indexPublicationRevisionId,
        lineageJson: nextLineageJson,
        indexedAt: now,
        activatedAt: now,
        updatedAt: now,
      },
      {
        ...(expectedGeneration ? { expectedContentAssetGeneration: expectedGeneration } : {}),
        activateOnLiterature: true,
      },
    );

    return updated;
  }

  private async materializeNativeRetrievalVectorsForVersion(input: {
    version: LiteratureEmbeddingVersionRecord;
    vectorByChunkId: Map<string, number[]>;
    now: string;
  }): Promise<void> {
    const chunks = await this.repository.listEmbeddingChunksByEmbeddingVersionId(input.version.id);
    await this.materializeNativeRetrievalVectors({
      version: input.version,
      chunks,
      vectorByChunkId: input.vectorByChunkId,
      now: input.now,
    });
  }

  private async materializeNativeRetrievalVectors(input: {
    version: LiteratureEmbeddingVersionRecord;
    chunks: LiteratureEmbeddingChunkRecord[];
    vectorByChunkId: Map<string, number[]>;
    now: string;
  }): Promise<void> {
    const writes = this.toNativeRetrievalVectorWrites(input);
    const writtenCount = await this.repository.writeEmbeddingRetrievalVectors(writes);
    if (writtenCount !== writes.length) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        `Native retrieval vector materialization wrote ${writtenCount}/${writes.length} chunks for embedding version ${input.version.id}.`,
        {
          embedding_version_id: input.version.id,
          expected_write_count: writes.length,
          written_count: writtenCount,
        },
      );
    }
  }

  private toNativeRetrievalVectorWrites(input: {
    version: LiteratureEmbeddingVersionRecord;
    chunks: LiteratureEmbeddingChunkRecord[];
    vectorByChunkId: Map<string, number[]>;
    now: string;
  }): LiteratureEmbeddingRetrievalVectorWrite[] {
    if (input.version.dimension <= 0) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        `Embedding version ${input.version.id} cannot materialize native retrieval vectors without a positive dimension.`,
        {
          embedding_version_id: input.version.id,
          observed_dimension: input.version.dimension,
        },
      );
    }
    return input.chunks.map((chunk) => {
      const vector = input.vectorByChunkId.get(chunk.chunkId);
      if (!vector) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          `Embedding chunk ${chunk.chunkId} cannot materialize a native retrieval vector: EMBEDDING_VECTOR_MISSING.`,
          {
            embedding_version_id: input.version.id,
            embedding_chunk_id: chunk.id,
            chunk_id: chunk.chunkId,
            issue_code: 'EMBEDDING_VECTOR_MISSING',
            expected_dimension: input.version.dimension,
            vector_payload_redacted: true,
          },
        );
      }
      const validation = normalizeEmbeddingVector(vector, input.version.dimension);
      if (validation.issueCode) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          `Embedding chunk ${chunk.chunkId} cannot materialize a native retrieval vector: ${validation.issueCode}.`,
          {
            embedding_version_id: input.version.id,
            embedding_chunk_id: chunk.id,
            chunk_id: chunk.chunkId,
            issue_code: validation.issueCode,
            observed_dimension: vector.length,
            expected_dimension: input.version.dimension,
            observed_norm: validation.observedNorm,
            vector_payload_redacted: true,
          },
        );
      }
      return {
        embeddingChunkId: chunk.id,
        normalizedVector: validation.normalizedVector,
        updatedAt: input.now,
      };
    });
  }

  private async assertNativeRetrievalVectorActivationReady(
    version: LiteratureEmbeddingVersionRecord,
  ): Promise<void> {
    const coverage = await this.repository.summarizeEmbeddingRetrievalVectorCoverage({
      embeddingVersionIds: [version.id],
    });
    if (
      version.chunkCount <= 0
      || coverage.chunkCount !== version.chunkCount
      || coverage.nativeVectorCount !== version.chunkCount
      || coverage.missingNativeVectorCount !== 0
    ) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        `Embedding version ${version.id} cannot activate until every chunk has a native retrieval vector.`,
        {
          embedding_version_id: version.id,
          expected_chunk_count: version.chunkCount,
          coverage,
        },
      );
    }
  }

  readTokenToChunkIds(indexedArtifact: LiteraturePipelineArtifactRecord): Map<string, string[]> {
    const payload = indexedArtifact.payload.token_to_chunk_ids;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return new Map();
    }
    return new Map(
      Object.entries(payload).flatMap(([token, rawChunkIds]) => {
        if (!Array.isArray(rawChunkIds)) {
          return [];
        }
        const chunkIds = rawChunkIds
          .map((value) => (typeof value === 'string' ? value : null))
          .filter((value): value is string => value !== null);
        return chunkIds.length > 0 ? [[token, [...new Set(chunkIds)]]] : [];
      }),
    );
  }

  private async upsertPipelineArtifact(input: {
    literatureId: string;
    stageCode: LiteraturePipelineArtifactRecord['stageCode'];
    artifactType: LiteraturePipelineArtifactRecord['artifactType'];
    payload: Record<string, unknown>;
    payloadPath?: string | null;
    checksum: string;
  }): Promise<LiteraturePipelineArtifactRecord> {
    const existing = await this.repository.findPipelineArtifact(input.literatureId, input.stageCode, input.artifactType);
    const now = new Date().toISOString();

    const upserted = await this.repository.upsertPipelineArtifact({
      id: existing?.id ?? crypto.randomUUID(),
      literatureId: input.literatureId,
      stageCode: input.stageCode,
      artifactType: input.artifactType,
      payload: input.payload,
      payloadPath: input.payloadPath ?? null,
      checksum: input.checksum,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });

    return upserted.record;
  }

  private isTextLikeAsset(mimeType: string, localPath: string): boolean {
    return this.isPlainTextAsset(mimeType, localPath) || this.isMarkdownAsset(mimeType, localPath);
  }

  private isPdfAsset(mimeType: string, localPath: string): boolean {
    return isPdfContentAsset(mimeType, localPath);
  }

  private isPlainTextAsset(mimeType: string, localPath: string): boolean {
    const lowerMime = mimeType.toLowerCase();
    const extension = path.extname(localPath).toLowerCase();
    return lowerMime === 'text/plain' || extension === '.txt';
  }

  private isMarkdownAsset(mimeType: string, localPath: string): boolean {
    const lowerMime = mimeType.toLowerCase();
    const extension = path.extname(localPath).toLowerCase();
    return lowerMime === 'text/markdown'
      || lowerMime === 'text/x-markdown'
      || extension === '.md'
      || extension === '.markdown';
  }

  private normalizeFulltext(value: string): string {
    return value
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  private parseNormalizedText(text: string): {
    sections: ParsedSection[];
    paragraphs: ParsedParagraph[];
    anchors: ParsedAnchor[];
    diagnostics: Record<string, unknown>[];
  } {
    const sections = this.extractSections(text);
    const paragraphs = this.extractParagraphs(text, sections);
    const anchors = this.extractMarkdownAnchors(text);
    const diagnostics: Record<string, unknown>[] = [
      {
        code: 'VISUAL_EXTRACTION_NOT_AVAILABLE',
        severity: 'info',
        message: 'v1 text/markdown parser does not extract figures, tables, formulas, OCR, or layout boxes.',
      },
    ];
    return {
      sections,
      paragraphs,
      anchors,
      diagnostics,
    };
  }

  private extractSections(text: string): ParsedSection[] {
    const headingRegex = /^(#{1,6})\s+(.+)$/gm;
    const headings = [...text.matchAll(headingRegex)]
      .map((match) => ({
        index: match.index ?? 0,
        marker: match[1] ?? '#',
        title: (match[2] ?? '').trim(),
      }))
      .filter((heading) => heading.title.length > 0);

    if (headings.length === 0) {
      return [{
        sectionId: 'section-0001',
        title: 'Full text',
        level: 1,
        orderIndex: 0,
        startOffset: 0,
        endOffset: text.length,
        pageStart: null,
        pageEnd: null,
        checksum: sha256Text(text),
      }];
    }

    const sections: ParsedSection[] = [];
    if (headings[0]!.index > 0 && text.slice(0, headings[0]!.index).trim().length > 0) {
      sections.push({
        sectionId: 'section-0001',
        title: 'Front matter',
        level: 1,
        orderIndex: 0,
        startOffset: 0,
        endOffset: headings[0]!.index,
        pageStart: null,
        pageEnd: null,
        checksum: sha256Text(text.slice(0, headings[0]!.index)),
      });
    }

    for (const [headingIndex, heading] of headings.entries()) {
      const startOffset = heading.index;
      const endOffset = headings[headingIndex + 1]?.index ?? text.length;
      const sectionIndex = sections.length;
      sections.push({
        sectionId: `section-${String(sectionIndex + 1).padStart(4, '0')}`,
        title: heading.title,
        level: heading.marker.length,
        orderIndex: sectionIndex,
        startOffset,
        endOffset,
        pageStart: null,
        pageEnd: null,
        checksum: sha256Text(text.slice(startOffset, endOffset)),
      });
    }

    return sections;
  }

  private extractParagraphs(text: string, sections: ParsedSection[]): ParsedParagraph[] {
    const paragraphs: ParsedParagraph[] = [];
    for (const section of sections) {
      const sectionStart = this.skipHeadingLine(text, section.startOffset, section.endOffset);
      const spans = this.extractParagraphSpans(text, sectionStart, section.endOffset);
      for (const span of spans) {
        const paragraphIndex = paragraphs.length;
        const paragraphText = text.slice(span.start, span.end);
        paragraphs.push({
          paragraphId: `para-${String(paragraphIndex + 1).padStart(4, '0')}`,
          sectionId: section.sectionId,
          orderIndex: paragraphIndex,
          text: paragraphText,
          startOffset: span.start,
          endOffset: span.end,
          pageNumber: null,
          checksum: sha256Text(paragraphText),
          confidence: 1,
        });
      }
    }
    return paragraphs;
  }

  private skipHeadingLine(text: string, startOffset: number, endOffset: number): number {
    const firstLineEnd = text.indexOf('\n', startOffset);
    const lineEnd = firstLineEnd === -1 || firstLineEnd > endOffset ? endOffset : firstLineEnd;
    const firstLine = text.slice(startOffset, lineEnd);
    if (/^#{1,6}\s+/.test(firstLine)) {
      return Math.min(endOffset, lineEnd + 1);
    }
    return startOffset;
  }

  private extractParagraphSpans(text: string, startOffset: number, endOffset: number): Array<{ start: number; end: number }> {
    const spans: Array<{ start: number; end: number }> = [];
    let cursor = startOffset;
    const blankLineRegex = /\n\s*\n/g;

    while (cursor < endOffset) {
      while (cursor < endOffset && /\s/.test(text[cursor] ?? '')) {
        cursor += 1;
      }
      if (cursor >= endOffset) {
        break;
      }

      blankLineRegex.lastIndex = cursor;
      const match = blankLineRegex.exec(text);
      const blockEnd = match && match.index < endOffset ? match.index : endOffset;
      let trimmedEnd = blockEnd;
      while (trimmedEnd > cursor && /\s/.test(text[trimmedEnd - 1] ?? '')) {
        trimmedEnd -= 1;
      }
      if (trimmedEnd > cursor) {
        spans.push({ start: cursor, end: trimmedEnd });
      }
      cursor = match && match.index < endOffset ? match.index + match[0].length : endOffset;
    }

    return spans;
  }

  private extractMarkdownAnchors(text: string): ParsedAnchor[] {
    const candidates = [
      ...this.extractMarkdownImageAnchors(text),
      ...this.extractMarkdownFormulaAnchors(text),
      ...this.extractMarkdownTableAnchors(text),
    ].sort((left, right) => {
      const leftStart = typeof left.metadata.start_offset === 'number' ? left.metadata.start_offset : 0;
      const rightStart = typeof right.metadata.start_offset === 'number' ? right.metadata.start_offset : 0;
      return leftStart - rightStart;
    });

    return candidates.map((anchor, index) => ({
      ...anchor,
      anchorId: `anchor-${String(index + 1).padStart(4, '0')}`,
    }));
  }

  private extractMarkdownImageAnchors(text: string): ParsedAnchor[] {
    const anchors: ParsedAnchor[] = [];
    const imageRegex = /!\[([^\]]*)\]\(([^)]+)\)/g;
    for (const match of text.matchAll(imageRegex)) {
      const startOffset = match.index ?? 0;
      const raw = match[0] ?? '';
      const label = (match[1] ?? '').trim() || null;
      const target = (match[2] ?? '').trim();
      anchors.push({
        anchorId: '',
        anchorType: 'figure',
        label,
        text: raw,
        pageNumber: null,
        bbox: null,
        targetRefs: target ? [{ ref_type: 'markdown_target', target }] : [],
        metadata: {
          syntax: 'markdown_image',
          start_offset: startOffset,
          end_offset: startOffset + raw.length,
        },
        checksum: sha256Text(raw),
      });
    }
    return anchors;
  }

  private extractMarkdownFormulaAnchors(text: string): ParsedAnchor[] {
    const anchors: ParsedAnchor[] = [];
    const formulaRegex = /\$\$([\s\S]+?)\$\$/g;
    for (const match of text.matchAll(formulaRegex)) {
      const startOffset = match.index ?? 0;
      const raw = match[0] ?? '';
      anchors.push({
        anchorId: '',
        anchorType: 'formula',
        label: null,
        text: (match[1] ?? '').trim() || raw,
        pageNumber: null,
        bbox: null,
        targetRefs: [],
        metadata: {
          syntax: 'markdown_block_math',
          start_offset: startOffset,
          end_offset: startOffset + raw.length,
        },
        checksum: sha256Text(raw),
      });
    }
    return anchors;
  }

  private extractMarkdownTableAnchors(text: string): ParsedAnchor[] {
    const anchors: ParsedAnchor[] = [];
    const lines = this.splitLinesWithOffsets(text);
    let index = 0;

    while (index < lines.length - 1) {
      const header = lines[index]!;
      const separator = lines[index + 1]!;
      if (!header.text.includes('|') || !this.isMarkdownTableSeparator(separator.text)) {
        index += 1;
        continue;
      }

      let endIndex = index + 2;
      while (endIndex < lines.length && lines[endIndex]!.text.includes('|') && lines[endIndex]!.text.trim().length > 0) {
        endIndex += 1;
      }

      const startOffset = header.startOffset;
      const endOffset = lines[endIndex - 1]!.endOffset;
      const raw = text.slice(startOffset, endOffset);
      anchors.push({
        anchorId: '',
        anchorType: 'table',
        label: null,
        text: raw,
        pageNumber: null,
        bbox: null,
        targetRefs: [],
        metadata: {
          syntax: 'markdown_table',
          start_offset: startOffset,
          end_offset: endOffset,
          row_count: endIndex - index - 1,
        },
        checksum: sha256Text(raw),
      });
      index = endIndex;
    }

    return anchors;
  }

  private splitLinesWithOffsets(text: string): Array<{ text: string; startOffset: number; endOffset: number }> {
    const lines: Array<{ text: string; startOffset: number; endOffset: number }> = [];
    let startOffset = 0;
    for (const line of text.split('\n')) {
      const endOffset = startOffset + line.length;
      lines.push({ text: line, startOffset, endOffset });
      startOffset = endOffset + 1;
    }
    return lines;
  }

  private isMarkdownTableSeparator(value: string): boolean {
    const trimmed = value.trim();
    return /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(trimmed);
  }

  private async buildClassifiedChunks(
    literatureId: string,
    preprocessed: LiteraturePipelineArtifactRecord,
    preloadedKeyContent?: LiteraturePipelineArtifactRecord | null,
  ): Promise<ChunkRecord[]> {
    const chunks: Omit<ChunkRecord, 'index'>[] = [];
    const abstractProfile = await this.repository.findAbstractProfileByLiteratureId(literatureId);
    if (abstractProfile?.abstractText?.trim()) {
      chunks.push(this.buildChunk({
        chunkType: 'abstract',
        text: abstractProfile.abstractText,
        startOffset: 0,
        endOffset: abstractProfile.abstractText.length,
        sourceRefs: [{
          ref_type: 'abstract',
          ref_id: abstractProfile.id,
          checksum: abstractProfile.checksum,
        }],
        metadata: {
          origin_stage: 'ABSTRACT_READY',
          abstract_source: abstractProfile.abstractSource,
        },
      }));
    }

    const sections = Array.isArray(preprocessed.payload.sections) ? preprocessed.payload.sections : [];
    const paragraphs = Array.isArray(preprocessed.payload.paragraphs) ? preprocessed.payload.paragraphs : [];
    const paragraphTextBySection = new Map<string, string[]>();
    for (const paragraph of paragraphs) {
      const row = this.readRecord(paragraph);
      if (!row) {
        continue;
      }
      const sectionId = this.readString(row.section_id);
      const text = this.readString(row.text);
      if (sectionId && text) {
        paragraphTextBySection.set(sectionId, [...(paragraphTextBySection.get(sectionId) ?? []), text]);
      }
    }
    for (const section of sections) {
      const row = this.readRecord(section);
      if (!row) {
        continue;
      }
      const startOffset = this.readNumber(row.start_offset, 0);
      const endOffset = this.readNumber(row.end_offset, startOffset);
      const sectionId = this.readString(row.section_id) ?? 'section';
      const sectionText = (paragraphTextBySection.get(sectionId) ?? []).join('\n\n').trim();
      if (!sectionText) {
        continue;
      }
      chunks.push(this.buildChunk({
        chunkType: 'fulltext_section',
        text: sectionText.slice(0, 4000),
        startOffset,
        endOffset,
        sourceRefs: [{
          ref_type: 'section',
          ref_id: sectionId,
          section_id: sectionId,
          checksum: this.readString(row.checksum),
          start_offset: startOffset,
          end_offset: endOffset,
        }],
        metadata: {
          origin_stage: 'FULLTEXT_PREPROCESSED',
          section_id: sectionId,
          title: this.readString(row.title),
        },
      }));
    }

    for (const paragraph of paragraphs) {
      const row = this.readRecord(paragraph);
      if (!row) {
        continue;
      }
      const paragraphText = this.readString(row.text);
      if (!paragraphText) {
        continue;
      }
      const paragraphId = this.readString(row.paragraph_id) ?? 'paragraph';
      const sectionId = this.readString(row.section_id) ?? null;
      const startOffset = this.readNumber(row.start_offset, 0);
      const endOffset = this.readNumber(row.end_offset, startOffset + paragraphText.length);
      chunks.push(this.buildChunk({
        chunkType: 'fulltext_paragraph',
        text: paragraphText,
        startOffset,
        endOffset,
        sourceRefs: [{
          ref_type: 'paragraph',
          ref_id: paragraphId,
          paragraph_id: paragraphId,
          section_id: sectionId,
          checksum: this.readString(row.checksum),
          start_offset: startOffset,
          end_offset: endOffset,
        }],
        metadata: {
          origin_stage: 'FULLTEXT_PREPROCESSED',
          paragraph_id: paragraphId,
          section_id: sectionId,
        },
      }));
    }

    const keyContent =
      preloadedKeyContent !== undefined
        ? preloadedKeyContent
        : await this.repository.findPipelineArtifact(literatureId, 'KEY_CONTENT_READY', 'KEY_CONTENT_DOSSIER');
    if (keyContent) {
      chunks.push(...this.buildDossierChunks(keyContent));
    }

    return this.dedupeAndIndexChunks(chunks);
  }

  private buildDossierChunks(artifact: LiteraturePipelineArtifactRecord): Omit<ChunkRecord, 'index'>[] {
    const categories = this.readRecord(artifact.payload.categories);
    if (!categories) {
      return [];
    }
    const chunks: Omit<ChunkRecord, 'index'>[] = [];
    for (const [category, rawItems] of Object.entries(categories)) {
      if (!Array.isArray(rawItems)) {
        continue;
      }
      for (const item of rawItems) {
        const row = this.readRecord(item);
        if (!row) {
          continue;
        }
        const statement = this.readString(row.statement);
        if (!statement) {
          continue;
        }
        const details = this.readString(row.details) ?? '';
        const text = [statement, details].filter((value) => value.trim().length > 0).join('\n');
        const sourceRefs = Array.isArray(row.source_refs)
          ? row.source_refs.filter((ref): ref is Record<string, unknown> => Boolean(ref) && typeof ref === 'object' && !Array.isArray(ref))
          : [];
        const chunkType = category === 'evidence_candidates' || category === 'claim_evidence_map'
          ? 'evidence'
          : category === 'figure_insights'
            ? 'figure'
            : category === 'table_insights'
              ? 'table'
              : 'semantic_dossier';
        chunks.push(this.buildChunk({
          chunkType,
          text,
          startOffset: 0,
          endOffset: text.length,
          sourceRefs,
          metadata: {
            origin_stage: 'KEY_CONTENT_READY',
            artifact_id: artifact.id,
            category,
            item_id: this.readString(row.id),
            evidence_strength: this.readString(row.evidence_strength),
            confidence: typeof row.confidence === 'number' ? row.confidence : null,
          },
        }));
      }
    }
    return chunks;
  }

  private buildChunk(input: {
    chunkType: string;
    text: string;
    startOffset: number;
    endOffset: number;
    sourceRefs: Record<string, unknown>[];
    metadata: Record<string, unknown>;
  }): Omit<ChunkRecord, 'index'> {
    const normalized = input.text.replace(/\s+/g, ' ').trim();
    const contentChecksum = sha256Text(normalized);
    const refKey = JSON.stringify(input.sourceRefs);
    return {
      chunk_id: `${input.chunkType}-${sha256Text(`${input.chunkType}:${refKey}:${contentChecksum}`).slice(0, 16)}`,
      chunk_type: input.chunkType,
      text: normalized,
      start_offset: input.startOffset,
      end_offset: input.endOffset,
      source_refs: input.sourceRefs,
      metadata: {
        ...input.metadata,
        chunking_profile: 'section-aware-key-content-v2',
      },
      content_checksum: contentChecksum,
    };
  }

  private dedupeAndIndexChunks(chunks: Array<Omit<ChunkRecord, 'index'>>): ChunkRecord[] {
    const byId = new Map<string, Omit<ChunkRecord, 'index'>>();
    for (const chunk of chunks) {
      if (chunk.text.length === 0) {
        continue;
      }
      byId.set(chunk.chunk_id, chunk);
    }
    return [...byId.values()]
      .sort((left, right) => {
        if (left.chunk_type !== right.chunk_type) {
          return left.chunk_type.localeCompare(right.chunk_type);
        }
        return left.chunk_id.localeCompare(right.chunk_id);
      })
      .map((chunk, index) => ({
        ...chunk,
        index,
      }));
  }

  private readChunks(chunkArtifact: LiteraturePipelineArtifactRecord): ChunkRecord[] {
    const payloadChunks = chunkArtifact.payload.chunks;
    if (!Array.isArray(payloadChunks)) {
      return [];
    }

    return payloadChunks
      .map((item, index) => {
        if (!item || typeof item !== 'object') {
          return null;
        }
        const row = item as Record<string, unknown>;
        const text = typeof row.text === 'string' ? row.text : '';
        if (!text) {
          return null;
        }
        const chunkId = typeof row.chunk_id === 'string' ? row.chunk_id : `chunk-${String(index + 1).padStart(4, '0')}`;
        const sourceRefs = Array.isArray(row.source_refs)
          ? row.source_refs.filter((ref): ref is Record<string, unknown> => Boolean(ref) && typeof ref === 'object' && !Array.isArray(ref))
          : [];
        const metadata = row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
          ? row.metadata as Record<string, unknown>
          : {};
        return {
          chunk_id: chunkId,
          index: typeof row.index === 'number' ? row.index : index,
          chunk_type: typeof row.chunk_type === 'string' ? row.chunk_type : 'fulltext_paragraph',
          text,
          start_offset: typeof row.start_offset === 'number' ? row.start_offset : 0,
          end_offset: typeof row.end_offset === 'number' ? row.end_offset : text.length,
          source_refs: sourceRefs,
          metadata,
          content_checksum: typeof row.content_checksum === 'string' ? row.content_checksum : sha256Text(text),
        } satisfies ChunkRecord;
      })
      .filter((row): row is ChunkRecord => row !== null);
  }

  private readEmbeddings(embeddedArtifact: LiteraturePipelineArtifactRecord): EmbeddingRecord[] {
    const payloadVectors = embeddedArtifact.payload.vectors;
    if (!Array.isArray(payloadVectors)) {
      return [];
    }
    return payloadVectors
      .map((item, index) => {
        if (!item || typeof item !== 'object') {
          return null;
        }
        const row = item as Record<string, unknown>;
        const rawVector = Array.isArray(row.vector)
          ? row.vector.map((value) => Number(value)).filter((value) => Number.isFinite(value))
          : [];
        const chunkId = typeof row.chunk_id === 'string' ? row.chunk_id : `chunk-${String(index + 1).padStart(4, '0')}`;
        const chunkIndex = typeof row.index === 'number' ? row.index : index;
        return {
          chunk_id: chunkId,
          index: chunkIndex,
          vector: rawVector,
        } satisfies EmbeddingRecord;
      })
      .filter((row): row is EmbeddingRecord => row !== null);
  }

  private async embedChunks(
    chunks: ChunkRecord[],
    options?: { enforceSingleAttempt?: boolean },
  ): Promise<{
    ready: true;
    provider: 'openai';
    profileId: string;
    model: string;
    dimension: number;
    vectors: EmbeddingRecord[];
    telemetry: LlmCallTelemetry;
  } | {
    ready: false;
    reasonCode: string;
    reasonMessage: string;
    diagnostics: Record<string, unknown>[];
  }> {
    const openAIConfig = await this.options.settingsService?.resolveOpenAIEmbeddingConfig();
    if (!openAIConfig) {
      return {
        ready: false,
        reasonCode: 'EMBEDDING_PROVIDER_MISSING',
        reasonMessage: 'OpenAI embedding settings are required before EMBEDDED can complete.',
        diagnostics: [{ code: 'EMBEDDING_PROVIDER_MISSING', severity: 'blocker' }],
      };
    }

    const openAIVectors = await this.embedChunksViaGateway(chunks, openAIConfig, options);
    return {
      ready: true,
      provider: 'openai',
      profileId: openAIConfig.profileId,
      model: openAIConfig.model,
      dimension: openAIVectors.vectors[0]?.vector.length ?? 0,
      vectors: openAIVectors.vectors,
      telemetry: openAIVectors.telemetry,
    };
  }

  private async embedChunksViaGateway(
    chunks: ChunkRecord[],
    config: { profileId?: string; model: string; dimensions: number | null },
    options?: { enforceSingleAttempt?: boolean },
  ): Promise<{ vectors: EmbeddingRecord[]; telemetry: LlmCallTelemetry }> {
    const gateway = this.options.llmGateway ?? new BackendLlmGateway({
      settingsService: this.options.settingsService,
    });
    // T-130 W-04 (L-08): batch the request so a long literature cannot exceed the provider's
    // per-request input/token caps and fail wholesale. Batches run sequentially; any batch
    // failure fails the EMBEDDED stage (stage atomicity — reruns are checksum-idempotent).
    const texts = chunks.map((chunk) => chunk.text);
    const batches = splitEmbeddingInputBatches(texts);
    const rawVectors: number[][] = new Array(chunks.length);
    const telemetries: LlmCallTelemetry[] = [];
    for (const batchIndexes of batches) {
      const response = await gateway.createEmbeddings({
        executionContext: {
          feature: 'literature_content_processing',
          operation: 'embed_chunks',
          metadata: {
            chunk_count: chunks.length,
            batch_count: batches.length,
            batch_size: batchIndexes.length,
          },
        },
        model: {
          providerId: 'openai',
          modelId: config.model,
          profileId: config.profileId,
        },
        input: batchIndexes.map((index: number) => texts[index]!),
        dimensions: config.dimensions,
        ...(options?.enforceSingleAttempt
          ? { policy: { maxRetries: 0, strictSingleHttpSend: true } }
          : {}),
      });
      for (let position = 0; position < batchIndexes.length; position += 1) {
        rawVectors[batchIndexes[position]!] = response.vectors[position]!;
      }
      telemetries.push(response.telemetry);
    }
    return {
      vectors: chunks.map((chunk, index) => ({
        chunk_id: chunk.chunk_id,
        index: chunk.index,
        vector: rawVectors[index]!,
      })),
      telemetry: this.aggregateEmbeddingTelemetry(telemetries),
    };
  }

  // T-130 W-04: fold per-batch telemetry into one record — counts/elapsed sum, nullable token
  // and cost fields sum with null-poisoning (any unknown batch makes the total unknown), model
  // identity from the first batch.
  private aggregateEmbeddingTelemetry(telemetries: LlmCallTelemetry[]): LlmCallTelemetry {
    if (telemetries.length === 1) {
      return telemetries[0]!;
    }
    const first = telemetries[0]!;
    const sumNullable = (values: Array<number | null>): number | null => (
      values.some((value) => value === null)
        ? null
        : values.reduce<number>((sum, value) => sum + (value as number), 0)
    );
    return {
      ...first,
      elapsed_ms: telemetries.reduce((sum, item) => sum + item.elapsed_ms, 0),
      request_count: telemetries.reduce((sum, item) => sum + item.request_count, 0),
      retry_count: telemetries.reduce((sum, item) => sum + item.retry_count, 0),
      timeout_count: telemetries.reduce((sum, item) => sum + item.timeout_count, 0),
      rate_limit_count: telemetries.reduce((sum, item) => sum + item.rate_limit_count, 0),
      input_tokens: sumNullable(telemetries.map((item) => item.input_tokens)),
      output_tokens: sumNullable(telemetries.map((item) => item.output_tokens)),
      embedding_input_tokens: sumNullable(telemetries.map((item) => item.embedding_input_tokens)),
      total_tokens: sumNullable(telemetries.map((item) => item.total_tokens)),
      cost_usd: sumNullable(telemetries.map((item) => item.cost_usd)),
      provider_side_cache_hit: null,
      provider_side_cache_read_tokens: sumNullable(telemetries.map((item) => item.provider_side_cache_read_tokens)),
      provider_side_cache_write_tokens: sumNullable(telemetries.map((item) => item.provider_side_cache_write_tokens)),
    };
  }

  private toLlmTelemetryRecord(telemetry: LlmCallTelemetry): Record<string, unknown> {
    return {
      provider_id: telemetry.provider_id,
      model_id: telemetry.model_id,
      profile_id: telemetry.profile_id,
      prompt_template_id: telemetry.prompt_template_id,
      prompt_template_version: telemetry.prompt_template_version,
      elapsed_ms: telemetry.elapsed_ms,
      request_count: telemetry.request_count,
      retry_count: telemetry.retry_count,
      timeout_count: telemetry.timeout_count,
      rate_limit_count: telemetry.rate_limit_count,
      input_tokens: telemetry.input_tokens,
      output_tokens: telemetry.output_tokens,
      embedding_input_tokens: telemetry.embedding_input_tokens,
      total_tokens: telemetry.total_tokens,
      cost_usd: telemetry.cost_usd,
    };
  }

  private tokenize(text: string): string[] {
    return [...new Set(
      (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
        .filter((token) => token.length > 1),
    )];
  }

  private readRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  }

  private readString(value: unknown): string | null {
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
  }

  private readNumber(value: unknown, fallback: number): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }

  private sha256(text: string): string {
    return crypto.createHash('sha256').update(text).digest('hex');
  }
}

function normalizeEmbeddingVector(vector: number[], targetDimension: number): {
  normalizedVector: number[];
  issueCode: string | null;
  observedNorm: number | null;
} {
  if (vector.length !== targetDimension) {
    return { normalizedVector: [], issueCode: 'WRONG_DIMENSION', observedNorm: null };
  }
  if (vector.some((value) => !Number.isFinite(value))) {
    return { normalizedVector: [], issueCode: 'NON_FINITE_VALUE', observedNorm: null };
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  if (norm === 0) {
    return { normalizedVector: [], issueCode: 'ZERO_NORM', observedNorm: 0 };
  }
  const normalizedVector = vector.map((value) => value / norm);
  const normalizedNorm = Math.sqrt(normalizedVector.reduce((sum, value) => sum + value * value, 0));
  if (Math.abs(normalizedNorm - 1) > 1e-5) {
    return { normalizedVector: [], issueCode: 'NORMALIZED_NORM_DRIFT', observedNorm: normalizedNorm };
  }
  return { normalizedVector, issueCode: null, observedNorm: norm };
}
