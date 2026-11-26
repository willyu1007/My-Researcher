import crypto from 'node:crypto';
import type {
  LiteratureAbstractProfileRecord,
  LiteratureFulltextDocumentRecord,
  LiteratureFulltextParagraphRecord,
  LiteratureRecord,
  LiteratureRepository,
  LiteratureSourceRecord,
} from '../repositories/literature-repository.js';
import { normalizeWhitespace, sha256Text, stableStringify } from './literature-content-processing-utils.js';

type AbstractCandidate = {
  text: string;
  source: 'collection_metadata' | 'parsed_fulltext' | 'user_entered' | 'trusted_external_metadata';
  sourceRef: Record<string, unknown>;
  confidence: number;
};

export class LiteratureAbstractReadinessService {
  constructor(private readonly repository: LiteratureRepository) {}

  private canonicalSourceRefForFingerprint(sourceRef: Record<string, unknown> | null | undefined): Record<string, unknown> {
    if (!sourceRef || typeof sourceRef !== 'object' || Array.isArray(sourceRef)) {
      return {};
    }
    const keys = [
      'ref_type',
      'source_id',
      'provider',
      'source_item_id',
      'source_url',
      'field',
      'literature_id',
      'document_id',
      'source_asset_id',
      'source_asset_registration_seq',
      'source_asset_checksum',
      'section_id',
      'normalized_text_checksum',
    ] as const;
    const out: Record<string, unknown> = {};
    for (const key of keys) {
      if (sourceRef[key] !== undefined && sourceRef[key] !== null) {
        out[key] = sourceRef[key];
      }
    }
    return out;
  }

  /**
   * R21-P1-1: Compute the deterministic live input fingerprint for the winning abstract candidate
   * so downstream evidence compilation and freshness checks reject unverified legacy profiles
   * (inputFingerprint = null) and profiles whose live source has drifted.
   */
  async computeLiveInputFingerprint(
    literature: LiteratureRecord,
    sources: LiteratureSourceRecord[],
    resolvedCandidate?: AbstractCandidate | null,
  ): Promise<string | null> {
    const candidate = resolvedCandidate !== undefined
      ? resolvedCandidate
      : await this.chooseCandidate(literature, sources);
    if (!candidate) {
      return null;
    }
    return sha256Text(stableStringify({
      v: 1,
      literature_id: literature.id,
      abstract_source: candidate.source,
      abstract_text: candidate.text,
      source_ref: this.canonicalSourceRefForFingerprint(candidate.sourceRef),
    }));
  }

  async resolveAndPersist(
    literature: LiteratureRecord,
    sources: LiteratureSourceRecord[],
  ): Promise<LiteratureAbstractProfileRecord> {
    const existing = await this.repository.findAbstractProfileByLiteratureId(literature.id);
    const candidate = await this.chooseCandidate(literature, sources);
    const inputFingerprint = await this.computeLiveInputFingerprint(literature, sources, candidate);
    const now = new Date().toISOString();
    const nextChecksum = candidate ? sha256Text(candidate.text) : null;
    const nextSource = candidate ? candidate.source : null;
    const nextSourceRef = candidate ? candidate.sourceRef : {};
    const semanticContentChanged =
      !existing
      || (existing.abstractSource ?? null) !== nextSource
      || (existing.checksum ?? null) !== nextChecksum
      || stableStringify(this.canonicalSourceRefForFingerprint(existing.sourceRef))
        !== stableStringify(this.canonicalSourceRefForFingerprint(nextSourceRef));
    // Preserve existing contentChangedAt (including null for fingerprint-only backfill of an
    // unchanged legacy profile) and only advance contentChangedAt when semantic content changes.
    const nextContentChangedAt = semanticContentChanged
      ? now
      : (existing?.contentChangedAt ?? null);

    const record: LiteratureAbstractProfileRecord = candidate
      ? {
          id: existing?.id ?? crypto.randomUUID(),
          literatureId: literature.id,
          abstractText: candidate.text,
          abstractSource: candidate.source,
          sourceRef: candidate.sourceRef,
          checksum: nextChecksum,
          inputFingerprint,
          contentChangedAt: nextContentChangedAt,
          language: this.detectLanguage(candidate.text),
          confidence: candidate.confidence,
          reasonCodes: [],
          generated: false,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        }
      : {
          id: existing?.id ?? crypto.randomUUID(),
          literatureId: literature.id,
          abstractText: null,
          abstractSource: null,
          sourceRef: {},
          checksum: null,
          inputFingerprint: null,
          contentChangedAt: nextContentChangedAt,
          language: null,
          confidence: 0,
          reasonCodes: ['MISSING_TRUSTED_ABSTRACT'],
          generated: false,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        };

    return (await this.repository.upsertAbstractProfile(record)).record;
  }

  isReady(profile: LiteratureAbstractProfileRecord): boolean {
    return Boolean((profile.abstractText ?? '').trim()) && !profile.generated && profile.reasonCodes.length === 0;
  }

  /**
   * R15-P2-4 & R21-P1-1: Verify that a persisted abstract profile is structurally ready, carries
   * a verified non-null inputFingerprint matching the live active source, and (when derived from
   * `parsed_fulltext`) still matches the active authoritative raw_fulltext PDF asset generation.
   */
  async isProfileFreshForActiveSources(
    literatureId: string,
    profile: LiteratureAbstractProfileRecord,
  ): Promise<boolean> {
    if (!this.isReady(profile)) {
      return false;
    }
    if (!profile.inputFingerprint || profile.inputFingerprint.trim().length === 0) {
      return false;
    }
    const [literature, sources] = await Promise.all([
      this.repository.findLiteratureById(literatureId),
      this.repository.listSourcesByLiteratureId(literatureId),
    ]);
    if (!literature) {
      return false;
    }
    const liveFingerprint = await this.computeLiveInputFingerprint(literature, sources);
    if (!liveFingerprint || liveFingerprint !== profile.inputFingerprint) {
      return false;
    }
    if (profile.abstractSource !== 'parsed_fulltext') {
      return true;
    }

    const rawFulltextAssets = (await this.repository.listContentAssetsByLiteratureId(literatureId))
      .filter((asset) => asset.assetKind === 'raw_fulltext');
    if (rawFulltextAssets.length === 0) {
      return false;
    }
    const sequenced = rawFulltextAssets
      .filter((asset) => asset.registrationSeq != null)
      .sort((left, right) => {
        const diff = BigInt(right.registrationSeq!) - BigInt(left.registrationSeq!);
        return diff > 0n ? 1 : diff < 0n ? -1 : 0;
      });
    if (sequenced.length === 0 && rawFulltextAssets.length > 1) {
      return false;
    }
    const authoritativeAsset = sequenced[0] ?? rawFulltextAssets[0]!;
    const sourceRef = profile.sourceRef ?? {};
    const refDocId = typeof sourceRef.document_id === 'string' ? sourceRef.document_id : null;
    const refAssetId = typeof sourceRef.source_asset_id === 'string' ? sourceRef.source_asset_id : null;
    if (refAssetId && refAssetId !== authoritativeAsset.id) {
      return false;
    }
    if (
      typeof sourceRef.source_asset_registration_seq === 'string'
      && sourceRef.source_asset_registration_seq !== (authoritativeAsset.registrationSeq ?? null)
    ) {
      return false;
    }
    if (
      typeof sourceRef.source_asset_checksum === 'string'
      && sourceRef.source_asset_checksum !== authoritativeAsset.checksum
    ) {
      return false;
    }

    const documents = await this.repository.listFulltextDocumentsByLiteratureId(literatureId);
    const matchingDoc = documents.find((doc) => {
      if (refDocId && doc.id !== refDocId) return false;
      if (doc.sourceAssetId !== authoritativeAsset.id) return false;
      const genDiag = Array.isArray(doc.diagnostics)
        ? doc.diagnostics.find((entry) => entry && entry.code === 'SOURCE_ASSET_GENERATION')
        : undefined;
      if (genDiag) {
        const docSeq = typeof genDiag.registration_seq === 'string' ? genDiag.registration_seq : null;
        const assetSeq = authoritativeAsset.registrationSeq ?? null;
        const docChecksum = typeof genDiag.checksum === 'string' ? genDiag.checksum : null;
        if (docSeq !== assetSeq || docChecksum !== authoritativeAsset.checksum) {
          return false;
        }
      } else {
        const docUpdatedMs = Date.parse(doc.updatedAt);
        const assetUpdatedMs = Date.parse(authoritativeAsset.updatedAt);
        if (Number.isFinite(docUpdatedMs) && Number.isFinite(assetUpdatedMs) && docUpdatedMs < assetUpdatedMs) {
          return false;
        }
      }
      if (
        typeof sourceRef.normalized_text_checksum === 'string'
        && doc.normalizedTextChecksum
        && sourceRef.normalized_text_checksum !== doc.normalizedTextChecksum
      ) {
        return false;
      }
      return true;
    });

    return Boolean(matchingDoc);
  }

  /**
   * R47-P2-3: Narrowly scoped provenance verification for pre-migration legacy abstracts marked
   * `STALE` with `LEGACY_ABSTRACT_FINGERPRINT_UNVERIFIED` during frozen Evidence Board handoff.
   * Never weakens readiness for new evidence; verifies live source winner identity + checksum,
   * persisted change timestamps against `originCutoffAt`, and frozen unit source binding.
   */
  async verifyUnchangedLegacyProfileForFrozenHandoff(
    literatureId: string,
    profile: LiteratureAbstractProfileRecord,
    originCutoffAt: string,
    unitSourceRef?: { ref_type?: string; ref_id?: string } | null,
  ): Promise<boolean> {
    if (!this.isReady(profile)) {
      return false;
    }
    if (profile.inputFingerprint != null && profile.inputFingerprint.trim().length > 0) {
      return false;
    }
    const allowedSources = new Set([
      'collection_metadata',
      'trusted_external_metadata',
      'parsed_fulltext',
      'user_entered',
    ]);
    if (!profile.abstractSource || !allowedSources.has(profile.abstractSource)) {
      return false;
    }
    const cutoffMs = Date.parse(originCutoffAt);
    if (!Number.isFinite(cutoffMs)) {
      return false;
    }
    if (profile.contentChangedAt != null) {
      const changedMs = Date.parse(profile.contentChangedAt);
      if (!Number.isFinite(changedMs) || changedMs > cutoffMs) {
        return false;
      }
    }

    const [literature, sources] = await Promise.all([
      this.repository.findLiteratureById(literatureId),
      this.repository.listSourcesByLiteratureId(literatureId),
    ]);
    if (!literature) {
      return false;
    }

    const liveWinner = await this.chooseCandidate(literature, sources);
    if (!liveWinner) {
      return false;
    }
    const liveChecksum = sha256Text(liveWinner.text);
    if (
      liveWinner.source !== profile.abstractSource
      || !profile.checksum
      || liveChecksum !== profile.checksum
    ) {
      return false;
    }
    const profileRef = profile.sourceRef ?? {};
    const canonicalLiveRef = this.canonicalSourceRefForFingerprint(liveWinner.sourceRef);
    const canonicalProfileRef = this.canonicalSourceRefForFingerprint(profileRef);
    if (profile.abstractSource === 'parsed_fulltext') {
      // R48-P2-2: Pre-migration `parsed_fulltext` abstract profiles did not record
      // `source_asset_registration_seq` or `source_asset_checksum` (added after migration backfill).
      // Compare the fields legacy profiles actually recorded here, while still requiring exact
      // matches for those two fields if present and validating live asset/doc/cutoffs below.
      const legacyParsedKeys = [
        'ref_type',
        'document_id',
        'source_asset_id',
        'section_id',
        'normalized_text_checksum',
      ] as const;
      for (const key of legacyParsedKeys) {
        if (canonicalLiveRef[key] !== canonicalProfileRef[key]) {
          return false;
        }
      }
      if (
        canonicalProfileRef.source_asset_registration_seq !== undefined
        && canonicalLiveRef.source_asset_registration_seq !== canonicalProfileRef.source_asset_registration_seq
      ) {
        return false;
      }
      if (
        canonicalProfileRef.source_asset_checksum !== undefined
        && canonicalLiveRef.source_asset_checksum !== canonicalProfileRef.source_asset_checksum
      ) {
        return false;
      }
    } else if (stableStringify(canonicalLiveRef) !== stableStringify(canonicalProfileRef)) {
      return false;
    }
    if (
      profile.abstractSource === 'collection_metadata'
      || profile.abstractSource === 'trusted_external_metadata'
    ) {
      const boundSourceId =
        typeof profileRef.source_id === 'string' ? profileRef.source_id : null;
      const boundSource = boundSourceId
        ? sources.find((src) => src.id === boundSourceId) ?? null
        : null;
      if (!boundSource) {
        return false;
      }
      const fetchedMs = Date.parse(boundSource.fetchedAt);
      if (!Number.isFinite(fetchedMs) || fetchedMs > cutoffMs) {
        return false;
      }
      if (
        unitSourceRef?.ref_type === 'literature_source'
        && unitSourceRef.ref_id
        && unitSourceRef.ref_id !== boundSource.id
        && unitSourceRef.ref_id !== boundSource.sourceUrl
      ) {
        return false;
      }
      return true;
    }

    if (profile.abstractSource === 'user_entered') {
      const litUpdatedMs = Date.parse(literature.updatedAt);
      if (!Number.isFinite(litUpdatedMs) || litUpdatedMs > cutoffMs) {
        return false;
      }
      if (
        unitSourceRef?.ref_type === 'literature_record'
        && unitSourceRef.ref_id
        && unitSourceRef.ref_id !== literature.id
      ) {
        return false;
      }
      return true;
    }

    // parsed_fulltext
    const rawFulltextAssets = (await this.repository.listContentAssetsByLiteratureId(literatureId))
      .filter((asset) => asset.assetKind === 'raw_fulltext');
    if (rawFulltextAssets.length === 0) {
      return false;
    }
    const sequenced = rawFulltextAssets
      .filter((asset) => asset.registrationSeq != null)
      .sort((left, right) => {
        const diff = BigInt(right.registrationSeq!) - BigInt(left.registrationSeq!);
        return diff > 0n ? 1 : diff < 0n ? -1 : 0;
      });
    if (sequenced.length === 0 && rawFulltextAssets.length > 1) {
      return false;
    }
    const authoritativeAsset = sequenced[0] ?? rawFulltextAssets[0]!;
    const assetUpdatedMs = Date.parse(authoritativeAsset.updatedAt);
    if (!Number.isFinite(assetUpdatedMs) || assetUpdatedMs > cutoffMs) {
      return false;
    }
    const refAssetId =
      typeof profileRef.source_asset_id === 'string' ? profileRef.source_asset_id : null;
    if (refAssetId && refAssetId !== authoritativeAsset.id) {
      return false;
    }
    const refDocId = typeof profileRef.document_id === 'string' ? profileRef.document_id : null;
    const documents = await this.repository.listFulltextDocumentsByLiteratureId(literatureId);
    const matchingDoc = documents.find(
      (doc) =>
        doc.sourceAssetId === authoritativeAsset.id
        && (!refDocId || doc.id === refDocId)
        && (doc.status === 'READY' || doc.status === 'PARTIAL_READY'),
    );
    if (!matchingDoc) {
      return false;
    }
    const docUpdatedMs = Date.parse(matchingDoc.updatedAt);
    if (!Number.isFinite(docUpdatedMs) || docUpdatedMs > cutoffMs) {
      return false;
    }
    if (
      unitSourceRef?.ref_type === 'fulltext_section'
      && unitSourceRef.ref_id
      && typeof profileRef.section_id === 'string'
      && unitSourceRef.ref_id !== profileRef.section_id
    ) {
      return false;
    }
    return true;
  }

  private async chooseCandidate(
    literature: LiteratureRecord,
    sources: LiteratureSourceRecord[],
  ): Promise<AbstractCandidate | null> {
    return this.findCollectionMetadataAbstract(sources)
      ?? await this.findParsedFulltextAbstract(literature.id)
      ?? this.findUserEnteredAbstract(literature, sources)
      ?? this.findTrustedExternalAbstract(sources);
  }

  private findCollectionMetadataAbstract(sources: LiteratureSourceRecord[]): AbstractCandidate | null {
    for (const source of sources) {
      const text = this.readString(source.rawPayload.abstract);
      if (text) {
        return {
          text,
          source: 'collection_metadata',
          sourceRef: this.buildSourceRef(source, 'rawPayload.abstract'),
          confidence: 0.95,
        };
      }
    }
    return null;
  }

  private async findParsedFulltextAbstract(literatureId: string): Promise<AbstractCandidate | null> {
    const rawFulltextAssets = (await this.repository.listContentAssetsByLiteratureId(literatureId))
      .filter((asset) => asset.assetKind === 'raw_fulltext');
    let authoritativeAsset = rawFulltextAssets[0] ?? null;
    if (rawFulltextAssets.length > 0) {
      const sequenced = rawFulltextAssets
        .filter((asset) => asset.registrationSeq != null)
        .sort((left, right) => {
          const diff = BigInt(right.registrationSeq!) - BigInt(left.registrationSeq!);
          return diff > 0n ? 1 : diff < 0n ? -1 : 0;
        });
      if (sequenced.length === 0 && rawFulltextAssets.length > 1) {
        return null;
      }
      authoritativeAsset = sequenced[0] ?? rawFulltextAssets[0];
    }

    const documents = await this.repository.listFulltextDocumentsByLiteratureId(literatureId);
    // R7-P2-2: Require the parsed document to match BOTH the authoritative asset ID and its
    // current generation (registrationSeq + checksum), so replacing a PDF at the same path
    // never reuses an abstract extracted from the superseded PDF generation.
    const eligibleDocuments = authoritativeAsset
      ? documents.filter((doc) => {
          if (doc.sourceAssetId !== authoritativeAsset.id) {
            return false;
          }
          const genDiag = Array.isArray(doc.diagnostics)
            ? doc.diagnostics.find((entry) => entry && entry.code === 'SOURCE_ASSET_GENERATION')
            : undefined;
          if (genDiag) {
            const docSeq = typeof genDiag.registration_seq === 'string' ? genDiag.registration_seq : null;
            const assetSeq = authoritativeAsset.registrationSeq ?? null;
            const docChecksum = typeof genDiag.checksum === 'string' ? genDiag.checksum : null;
            return docSeq === assetSeq && docChecksum === authoritativeAsset.checksum;
          }
          const docUpdatedMs = Date.parse(doc.updatedAt);
          const assetUpdatedMs = Date.parse(authoritativeAsset.updatedAt);
          if (Number.isFinite(docUpdatedMs) && Number.isFinite(assetUpdatedMs)) {
            return docUpdatedMs >= assetUpdatedMs;
          }
          return true;
        })
      : documents;
    for (const document of eligibleDocuments) {
      const candidate = await this.extractAbstractFromDocument(document, authoritativeAsset);
      if (candidate) {
        return candidate;
      }
    }
    return null;
  }

  private async extractAbstractFromDocument(
    document: LiteratureFulltextDocumentRecord,
    authoritativeAsset?: { registrationSeq?: string | null; checksum?: string | null } | null,
  ): Promise<AbstractCandidate | null> {
    const sections = await this.repository.listFulltextSectionsByDocumentId(document.id);
    const abstractSection = sections.find((section) => /\babstract\b/i.test(section.title.trim()));
    if (!abstractSection) {
      return null;
    }
    const paragraphs = (await this.repository.listFulltextParagraphsByDocumentId(document.id))
      .filter((paragraph) => paragraph.sectionId === abstractSection.sectionId);
    const text = this.joinParagraphs(paragraphs);
    if (!text) {
      return null;
    }
    return {
      text,
      source: 'parsed_fulltext',
      sourceRef: {
        ref_type: 'fulltext_section',
        document_id: document.id,
        source_asset_id: document.sourceAssetId,
        ...(authoritativeAsset?.registrationSeq != null
          ? { source_asset_registration_seq: authoritativeAsset.registrationSeq }
          : {}),
        ...(authoritativeAsset?.checksum
          ? { source_asset_checksum: authoritativeAsset.checksum }
          : {}),
        section_id: abstractSection.sectionId,
        normalized_text_checksum: document.normalizedTextChecksum,
      },
      confidence: 0.9,
    };
  }

  private findUserEnteredAbstract(
    literature: LiteratureRecord,
    sources: LiteratureSourceRecord[],
  ): AbstractCandidate | null {
    const text = this.readString(literature.abstractText);
    if (!text) {
      return null;
    }
    const inputChecksum = sha256Text(stableStringify({
      literature_id: literature.id,
      abstract_text: text,
      source_checksums: sources.map((source) => sha256Text(stableStringify(source.rawPayload))),
    }));
    return {
      text,
      source: 'user_entered',
      sourceRef: {
        ref_type: 'literature_record',
        literature_id: literature.id,
        field: 'abstractText',
        input_checksum: inputChecksum,
      },
      confidence: 0.9,
    };
  }

  private findTrustedExternalAbstract(sources: LiteratureSourceRecord[]): AbstractCandidate | null {
    for (const source of sources) {
      if (!['crossref', 'arxiv', 'zotero'].includes(source.provider)) {
        continue;
      }
      const text = this.readString(source.rawPayload.abstractNote)
        ?? this.readString(source.rawPayload.summary)
        ?? this.readString(source.rawPayload.description);
      if (text) {
        return {
          text,
          source: 'trusted_external_metadata',
          sourceRef: this.buildSourceRef(source, 'rawPayload.abstractNote|summary|description'),
          confidence: 0.85,
        };
      }
    }
    return null;
  }

  private joinParagraphs(paragraphs: LiteratureFulltextParagraphRecord[]): string | null {
    const text = paragraphs
      .map((paragraph) => paragraph.text.trim())
      .filter((value) => value.length > 0)
      .join('\n\n')
      .trim();
    return text || null;
  }

  private readString(value: unknown): string | null {
    return typeof value === 'string' && normalizeWhitespace(value).length > 0
      ? normalizeWhitespace(value)
      : null;
  }

  private detectLanguage(value: string): string {
    if (/[\u3400-\u9fff]/.test(value)) {
      return 'zh';
    }
    if (/[A-Za-z]/.test(value)) {
      return 'en';
    }
    return 'unknown';
  }

  private buildSourceRef(source: LiteratureSourceRecord, field: string): Record<string, unknown> {
    return {
      ref_type: 'literature_source',
      source_id: source.id,
      provider: source.provider,
      source_item_id: source.sourceItemId,
      source_url: source.sourceUrl,
      field,
      fetched_at: source.fetchedAt,
    };
  }
}
