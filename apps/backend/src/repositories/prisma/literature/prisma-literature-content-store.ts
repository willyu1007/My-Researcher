import crypto from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import {
  computeFulltextPublicationRevision,
  fulltextDocumentMatchesAuthoritativeAsset,
  selectAuthoritativeRawFulltextAssetFromList,
} from '../../../services/literature-flow/literature-flow-artifact-runtime.js';
import type {
  LiteratureAbstractProfileRecord,
  LiteratureCitationProfileRecord,
  LiteratureContentAssetRecord,
  LiteratureFulltextAnchorRecord,
  LiteratureFulltextDocumentRecord,
  LiteratureFulltextExtractionBundle,
  LiteratureFulltextParagraphRecord,
  LiteratureFulltextSectionRecord,
  LiteraturePipelineArtifactRecord,
  UpsertFulltextExtractionBundleOptions,
} from '../../literature-repository.js';
import {
  toAbstractProfileRecord,
  toCitationProfileRecord,
  toContentAssetRecord,
  toFulltextAnchorRecord,
  toFulltextDocumentRecord,
  toFulltextParagraphRecord,
  toFulltextSectionRecord,
  toPipelineArtifactRecord,
} from './prisma-literature-record-mappers.js';

export class PrismaLiteratureContentStore {
  constructor(private readonly prisma: PrismaClient) {}

  async upsertCitationProfile(
    record: LiteratureCitationProfileRecord,
  ): Promise<{ record: LiteratureCitationProfileRecord; created: boolean }> {
    const existing = await this.prisma.literatureCitationProfile.findUnique({
      where: { literatureId: record.literatureId },
    });

    if (existing) {
      const updated = await this.prisma.literatureCitationProfile.update({
        where: { id: existing.id },
        data: {
          normalizedDoi: record.normalizedDoi,
          normalizedArxivId: record.normalizedArxivId,
          normalizedTitle: record.normalizedTitle,
          normalizedAuthors: record.normalizedAuthors,
          parsedYear: record.parsedYear,
          normalizedSourceUrl: record.normalizedSourceUrl,
          titleAuthorsYearHash: record.titleAuthorsYearHash,
          citationComplete: record.citationComplete,
          incompleteReasonCodes: record.incompleteReasonCodes,
          sourceRefs: record.sourceRefs as Prisma.InputJsonValue,
          inputChecksum: record.inputChecksum,
          confidence: record.confidence,
          updatedAt: new Date(record.updatedAt),
        },
      });
      return { record: toCitationProfileRecord(updated), created: false };
    }

    const created = await this.prisma.literatureCitationProfile.create({
      data: {
        id: record.id,
        literatureId: record.literatureId,
        normalizedDoi: record.normalizedDoi,
        normalizedArxivId: record.normalizedArxivId,
        normalizedTitle: record.normalizedTitle,
        normalizedAuthors: record.normalizedAuthors,
        parsedYear: record.parsedYear,
        normalizedSourceUrl: record.normalizedSourceUrl,
        titleAuthorsYearHash: record.titleAuthorsYearHash,
        citationComplete: record.citationComplete,
        incompleteReasonCodes: record.incompleteReasonCodes,
        sourceRefs: record.sourceRefs as Prisma.InputJsonValue,
        inputChecksum: record.inputChecksum,
        confidence: record.confidence,
        createdAt: new Date(record.createdAt),
        updatedAt: new Date(record.updatedAt),
      },
    });
    return { record: toCitationProfileRecord(created), created: true };
  }

  async findCitationProfileByLiteratureId(literatureId: string): Promise<LiteratureCitationProfileRecord | null> {
    const row = await this.prisma.literatureCitationProfile.findUnique({ where: { literatureId } });
    return row ? toCitationProfileRecord(row) : null;
  }

  async upsertAbstractProfile(
    record: LiteratureAbstractProfileRecord,
  ): Promise<{ record: LiteratureAbstractProfileRecord; created: boolean }> {
    const existing = await this.prisma.literatureAbstractProfile.findUnique({
      where: { literatureId: record.literatureId },
    });

    if (existing) {
      const updated = await this.prisma.literatureAbstractProfile.update({
        where: { id: existing.id },
        data: {
          abstractText: record.abstractText,
          abstractSource: record.abstractSource,
          sourceRef: record.sourceRef as Prisma.InputJsonValue,
          checksum: record.checksum,
          inputFingerprint: record.inputFingerprint ?? null,
          contentChangedAt: record.contentChangedAt ? new Date(record.contentChangedAt) : null,
          language: record.language,
          confidence: record.confidence,
          reasonCodes: record.reasonCodes,
          generated: record.generated,
          updatedAt: new Date(record.updatedAt),
        },
      });
      return { record: toAbstractProfileRecord(updated), created: false };
    }

    const created = await this.prisma.literatureAbstractProfile.create({
      data: {
        id: record.id,
        literatureId: record.literatureId,
        abstractText: record.abstractText,
        abstractSource: record.abstractSource,
        sourceRef: record.sourceRef as Prisma.InputJsonValue,
        checksum: record.checksum,
        inputFingerprint: record.inputFingerprint ?? null,
        contentChangedAt: record.contentChangedAt ? new Date(record.contentChangedAt) : null,
        language: record.language,
        confidence: record.confidence,
        reasonCodes: record.reasonCodes,
        generated: record.generated,
        createdAt: new Date(record.createdAt),
        updatedAt: new Date(record.updatedAt),
      },
    });
    return { record: toAbstractProfileRecord(created), created: true };
  }

  async findAbstractProfileByLiteratureId(literatureId: string): Promise<LiteratureAbstractProfileRecord | null> {
    const row = await this.prisma.literatureAbstractProfile.findUnique({ where: { literatureId } });
    return row ? toAbstractProfileRecord(row) : null;
  }

  private async allocateRegistrationSeq(tx: Prisma.TransactionClient): Promise<bigint> {
    const rows = await tx.$queryRaw<Array<{ seq: string }>>`
      SELECT nextval('"LiteratureContentAsset_registrationSeq_seq"')::text AS seq
    `;
    const seq = rows[0]?.seq;
    if (!seq) {
      throw new Error('Failed to allocate LiteratureContentAsset.registrationSeq');
    }
    return BigInt(seq);
  }

  async upsertContentAsset(
    record: LiteratureContentAssetRecord,
    options?: {
      advanceRegistrationSeq?: boolean;
      expectedGeneration?: { registrationSeq: string | null; checksum: string };
    },
  ): Promise<{ record: LiteratureContentAssetRecord; created: boolean; rejectedStaleGeneration?: boolean }> {
    return this.prisma.$transaction(async (tx) => {
      // R9-P2-1: Serialize PDF registration/reattachment and worker writes per literatureId
      // inside PostgreSQL so a concurrent reattach cannot interleave between generation check and write.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(2147481101::int4, hashtext(${record.literatureId})::int4)`;
      const existing = await tx.literatureContentAsset.findUnique({
        where: {
          literatureId_localPath: {
            literatureId: record.literatureId,
            localPath: record.localPath,
          },
        },
      });

      // R8-P2-1 & R36-P1-2: Worker status updates pass expectedGeneration; if a newer PDF
      // registration replaced this asset (at the same OR a different path) while the worker was
      // in flight, refuse the stale write without clobbering checksum, byteSize, metadata, or status.
      if (options?.expectedGeneration) {
        const allAssets = await tx.literatureContentAsset.findMany({
          where: { literatureId: record.literatureId },
          orderBy: [
            { registrationSeq: { sort: 'desc', nulls: 'last' } },
            { createdAt: 'desc' },
            { id: 'desc' },
          ],
        });
        const live = selectAuthoritativeRawFulltextAssetFromList(
          allAssets.map((row) => toContentAssetRecord(row)),
        );
        const currentSeq = existing?.registrationSeq != null ? existing.registrationSeq.toString() : null;
        if (
          !existing
          || !live.ok
          || live.asset.id !== existing.id
          || currentSeq !== options.expectedGeneration.registrationSeq
          || existing.checksum !== options.expectedGeneration.checksum
        ) {
          return {
            record: existing ? toContentAssetRecord(existing) : record,
            created: false,
            rejectedStaleGeneration: true,
          };
        }
        const expectedBigIntSeq =
          options.expectedGeneration.registrationSeq != null
            ? BigInt(options.expectedGeneration.registrationSeq)
            : null;
        const countRes = await tx.literatureContentAsset.updateMany({
          where: {
            id: existing.id,
            registrationSeq: expectedBigIntSeq,
            checksum: options.expectedGeneration.checksum,
          },
          data: {
            status: record.status,
            updatedAt: new Date(record.updatedAt),
          },
        });
        if (countRes.count === 0) {
          const refreshed = await tx.literatureContentAsset.findUnique({ where: { id: existing.id } });
          return {
            record: refreshed ? toContentAssetRecord(refreshed) : toContentAssetRecord(existing),
            created: false,
            rejectedStaleGeneration: true,
          };
        }
        const updatedWorker = await tx.literatureContentAsset.findUniqueOrThrow({ where: { id: existing.id } });
        return { record: toContentAssetRecord(updatedWorker), created: false };
      }

      if (existing) {
        // R7-P2-3: Advance registrationSeq unconditionally on explicit attachment/reattachment
        // (options.advanceRegistrationSeq) as well as content replacement, while worker status
        // updates omit options and stay on the existing generation.
        const shouldAdvanceSeq =
          options?.advanceRegistrationSeq === true
          || (
            record.status === 'registered'
            && (
              record.checksum !== existing.checksum
              || record.byteSize !== existing.byteSize
              || record.sourceKind !== existing.sourceKind
              || existing.registrationSeq === null
            )
          );
        const nextRegistrationSeq = shouldAdvanceSeq
          ? await this.allocateRegistrationSeq(tx)
          : existing.registrationSeq;
        const updated = await tx.literatureContentAsset.update({
          where: { id: existing.id },
          data: {
            assetKind: record.assetKind,
            sourceKind: record.sourceKind,
            checksum: record.checksum,
            mimeType: record.mimeType,
            byteSize: record.byteSize,
            rightsClass: record.rightsClass,
            status: record.status,
            metadata: record.metadata as Prisma.InputJsonValue,
            registrationSeq: nextRegistrationSeq,
            updatedAt: new Date(record.updatedAt),
          },
        });
        return { record: toContentAssetRecord(updated), created: false };
      }

      const registrationSeq = record.registrationSeq
        ? BigInt(record.registrationSeq)
        : await this.allocateRegistrationSeq(tx);
      const created = await tx.literatureContentAsset.create({
        data: {
          id: record.id,
          literatureId: record.literatureId,
          assetKind: record.assetKind,
          sourceKind: record.sourceKind,
          localPath: record.localPath,
          checksum: record.checksum,
          mimeType: record.mimeType,
          byteSize: record.byteSize,
          rightsClass: record.rightsClass,
          status: record.status,
          metadata: record.metadata as Prisma.InputJsonValue,
          registrationSeq,
          createdAt: new Date(record.createdAt),
          updatedAt: new Date(record.updatedAt),
        },
      });
      return { record: toContentAssetRecord(created), created: true };
    });
  }

  async listContentAssetsByLiteratureId(literatureId: string): Promise<LiteratureContentAssetRecord[]> {
    const rows = await this.prisma.literatureContentAsset.findMany({
      where: { literatureId },
      orderBy: [
        { registrationSeq: { sort: 'desc', nulls: 'last' } },
        { createdAt: 'desc' },
        { id: 'desc' },
      ],
    });
    return rows.map((row) => toContentAssetRecord(row));
  }

  async listContentAssetsByLiteratureIds(literatureIds: string[]): Promise<LiteratureContentAssetRecord[]> {
    const uniqueIds = [...new Set(literatureIds.filter((id) => id.trim().length > 0))];
    if (uniqueIds.length === 0) {
      return [];
    }
    const rows = await this.prisma.literatureContentAsset.findMany({
      where: { literatureId: { in: uniqueIds } },
      orderBy: [
        { registrationSeq: { sort: 'desc', nulls: 'last' } },
        { createdAt: 'desc' },
        { id: 'desc' },
      ],
    });
    return rows.map((row) => toContentAssetRecord(row));
  }

  async listContentAssetsByChecksum(checksum: string): Promise<LiteratureContentAssetRecord[]> {
    const normalizedChecksum = checksum.trim();
    if (!normalizedChecksum) {
      return [];
    }
    const rows = await this.prisma.literatureContentAsset.findMany({
      where: { checksum: normalizedChecksum },
      orderBy: [
        { createdAt: 'asc' },
        { literatureId: 'asc' },
        { id: 'asc' },
      ],
    });
    return rows.map((row) => toContentAssetRecord(row));
  }

  async findContentAssetById(assetId: string): Promise<LiteratureContentAssetRecord | null> {
    const row = await this.prisma.literatureContentAsset.findUnique({ where: { id: assetId } });
    return row ? toContentAssetRecord(row) : null;
  }

  async upsertFulltextExtractionBundle(
    bundle: LiteratureFulltextExtractionBundle,
    options?: UpsertFulltextExtractionBundleOptions,
  ): Promise<LiteratureFulltextExtractionBundle> {
    const existing = await this.prisma.literatureFulltextDocument.findUnique({
      where: { sourceAssetId: bundle.document.sourceAssetId },
    });
    const documentId = existing?.id ?? bundle.document.id;

    await this.prisma.$transaction(async (tx) => {
      // R9-P2-1 & R36-P1-2: Hold the same per-literature advisory lock as upsertContentAsset,
      // verify against the authoritative raw_fulltext asset (not merely the sourceAssetId row),
      // and atomically commit bundle + ready asset + PREPROCESSED_TEXT artifact + stage state.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(2147481101::int4, hashtext(${bundle.document.literatureId})::int4)`;
      if (options?.expectedGeneration) {
        const allAssets = await tx.literatureContentAsset.findMany({
          where: { literatureId: bundle.document.literatureId },
          orderBy: [
            { registrationSeq: { sort: 'desc', nulls: 'last' } },
            { createdAt: 'desc' },
            { id: 'desc' },
          ],
        });
        const live = selectAuthoritativeRawFulltextAssetFromList(
          allAssets.map((row) => toContentAssetRecord(row)),
        );
        if (
          !live.ok
          || live.asset.id !== bundle.document.sourceAssetId
          || (live.asset.registrationSeq ?? null) !== options.expectedGeneration.registrationSeq
          || live.asset.checksum !== options.expectedGeneration.checksum
        ) {
          throw new Error('STALE_CONTENT_ASSET_GENERATION');
        }
      }
      await tx.literatureFulltextDocument.upsert({
        where: { sourceAssetId: bundle.document.sourceAssetId },
        create: {
          id: documentId,
          literatureId: bundle.document.literatureId,
          sourceAssetId: bundle.document.sourceAssetId,
          normalizedText: bundle.document.normalizedText,
          normalizedTextPath: bundle.document.normalizedTextPath,
          normalizedTextChecksum: bundle.document.normalizedTextChecksum,
          parserName: bundle.document.parserName,
          parserVersion: bundle.document.parserVersion,
          parserArtifactPath: bundle.document.parserArtifactPath,
          parserArtifactMimeType: bundle.document.parserArtifactMimeType,
          status: bundle.document.status,
          diagnostics: bundle.document.diagnostics as Prisma.InputJsonValue,
          createdAt: new Date(bundle.document.createdAt),
          updatedAt: new Date(bundle.document.updatedAt),
        },
        update: {
          normalizedText: bundle.document.normalizedText,
          normalizedTextPath: bundle.document.normalizedTextPath,
          normalizedTextChecksum: bundle.document.normalizedTextChecksum,
          parserName: bundle.document.parserName,
          parserVersion: bundle.document.parserVersion,
          parserArtifactPath: bundle.document.parserArtifactPath,
          parserArtifactMimeType: bundle.document.parserArtifactMimeType,
          status: bundle.document.status,
          diagnostics: bundle.document.diagnostics as Prisma.InputJsonValue,
          updatedAt: new Date(bundle.document.updatedAt),
        },
      });

      await tx.literatureFulltextAnchor.deleteMany({ where: { documentId } });
      await tx.literatureFulltextParagraph.deleteMany({ where: { documentId } });
      await tx.literatureFulltextSection.deleteMany({ where: { documentId } });

      if (bundle.sections.length > 0) {
        await tx.literatureFulltextSection.createMany({
          data: bundle.sections.map((section) => ({
            id: section.id,
            documentId,
            sectionId: section.sectionId,
            title: section.title,
            level: section.level,
            orderIndex: section.orderIndex,
            startOffset: section.startOffset,
            endOffset: section.endOffset,
            pageStart: section.pageStart,
            pageEnd: section.pageEnd,
            checksum: section.checksum,
            createdAt: new Date(section.createdAt),
            updatedAt: new Date(section.updatedAt),
          })),
        });
      }

      if (bundle.paragraphs.length > 0) {
        await tx.literatureFulltextParagraph.createMany({
          data: bundle.paragraphs.map((paragraph) => ({
            id: paragraph.id,
            documentId,
            paragraphId: paragraph.paragraphId,
            sectionId: paragraph.sectionId,
            orderIndex: paragraph.orderIndex,
            text: paragraph.text,
            startOffset: paragraph.startOffset,
            endOffset: paragraph.endOffset,
            pageNumber: paragraph.pageNumber,
            checksum: paragraph.checksum,
            confidence: paragraph.confidence,
            createdAt: new Date(paragraph.createdAt),
            updatedAt: new Date(paragraph.updatedAt),
          })),
        });
      }

      if (bundle.anchors.length > 0) {
        await tx.literatureFulltextAnchor.createMany({
          data: bundle.anchors.map((anchor) => ({
            id: anchor.id,
            documentId,
            anchorId: anchor.anchorId,
            anchorType: anchor.anchorType,
            label: anchor.label,
            text: anchor.text,
            pageNumber: anchor.pageNumber,
            bbox: anchor.bbox as Prisma.InputJsonValue,
            targetRefs: anchor.targetRefs as Prisma.InputJsonValue,
            metadata: anchor.metadata as Prisma.InputJsonValue,
            checksum: anchor.checksum,
            createdAt: new Date(anchor.createdAt),
            updatedAt: new Date(anchor.updatedAt),
          })),
        });
      }

      if (options?.markSourceAssetReadyAt) {
        await tx.literatureContentAsset.update({
          where: { id: bundle.document.sourceAssetId },
          data: {
            status: 'ready',
            updatedAt: new Date(options.markSourceAssetReadyAt),
          },
        });
      }

      if (options?.preprocessedArtifact) {
        const art = options.preprocessedArtifact;
        const existingArt = await tx.literaturePipelineArtifact.findUnique({
          where: {
            literatureId_stageCode_artifactType: {
              literatureId: art.literatureId,
              stageCode: art.stageCode,
              artifactType: art.artifactType,
            },
          },
        });
        if (existingArt) {
          await tx.literaturePipelineArtifact.update({
            where: { id: existingArt.id },
            data: {
              payload: art.payload as Prisma.InputJsonValue,
              payloadPath: art.payloadPath,
              checksum: art.checksum,
              updatedAt: new Date(art.updatedAt),
            },
          });
        } else {
          await tx.literaturePipelineArtifact.create({
            data: {
              id: art.id,
              literatureId: art.literatureId,
              stageCode: art.stageCode,
              artifactType: art.artifactType,
              payload: art.payload as Prisma.InputJsonValue,
              payloadPath: art.payloadPath,
              checksum: art.checksum,
              createdAt: new Date(art.createdAt),
              updatedAt: new Date(art.updatedAt),
            },
          });
        }
      }

      if (options?.stageState) {
        const stage = options.stageState;
        const existingStage = await tx.literaturePipelineStageState.findUnique({
          where: {
            literatureId_stageCode: {
              literatureId: stage.literatureId,
              stageCode: stage.stageCode,
            },
          },
        });
        if (existingStage) {
          await tx.literaturePipelineStageState.update({
            where: { id: existingStage.id },
            data: {
              status: stage.status,
              lastRunId: stage.lastRunId,
              detail: stage.detail as Prisma.InputJsonValue,
              updatedAt: new Date(stage.updatedAt),
            },
          });
        } else {
          await tx.literaturePipelineStageState.create({
            data: {
              id: stage.id,
              literatureId: stage.literatureId,
              stageCode: stage.stageCode,
              status: stage.status,
              lastRunId: stage.lastRunId,
              detail: stage.detail as Prisma.InputJsonValue,
              updatedAt: new Date(stage.updatedAt),
            },
          });
        }
      }
    });

    const document = await this.prisma.literatureFulltextDocument.findUniqueOrThrow({
      where: { sourceAssetId: bundle.document.sourceAssetId },
    });
    const [sections, paragraphs, anchors] = await Promise.all([
      this.prisma.literatureFulltextSection.findMany({ where: { documentId }, orderBy: { orderIndex: 'asc' } }),
      this.prisma.literatureFulltextParagraph.findMany({ where: { documentId }, orderBy: { orderIndex: 'asc' } }),
      this.prisma.literatureFulltextAnchor.findMany({ where: { documentId }, orderBy: { anchorId: 'asc' } }),
    ]);

    return {
      document: toFulltextDocumentRecord(document),
      sections: sections.map((row) => toFulltextSectionRecord(row)),
      paragraphs: paragraphs.map((row) => toFulltextParagraphRecord(row)),
      anchors: anchors.map((row) => toFulltextAnchorRecord(row)),
    };
  }

  /**
   * R43-P2-1: Atomically verify the active fulltext publication_revision and publish the curated
   * KEY_CONTENT_DOSSIER + KEY_CONTENT_READY SUCCEEDED stage + downstream STALE invalidation under
   * the same per-literature advisory lock as upsertContentAsset and upsertFulltextExtractionBundle.
   */
  async commitCuratedKeyContentDossierIfRevisionMatches(input: {
    literatureId: string;
    expectedPublicationRevision: string;
    artifactId: string;
    payload: Record<string, unknown>;
    checksum: string;
    stageStateId: string;
    stageDetail: Record<string, unknown>;
    downstreamStale: {
      stages: string[];
      reasonCode: string;
      reasonMessage: string;
    };
    displayDigestToFill?: string | null;
    now: string;
  }): Promise<
    | {
        committed: true;
        artifact: LiteraturePipelineArtifactRecord;
        changedChecksum: boolean;
      }
    | {
        committed: false;
        reason?: 'REVISION_MISMATCH' | 'KEY_CONTENT_RUN_IN_PROGRESS';
        activePublicationRevision: string | null;
        activeRunId?: string | null;
      }
  > {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(2147481101::int4, hashtext(${input.literatureId})::int4)`;
      const stageRows = await tx.literaturePipelineStageState.findMany({
        where: { literatureId: input.literatureId },
      });
      const abstractStatus = stageRows.find((s) => s.stageCode === 'ABSTRACT_READY')?.status ?? 'NOT_STARTED';
      const fulltextStatus = stageRows.find((s) => s.stageCode === 'FULLTEXT_PREPROCESSED')?.status ?? 'NOT_STARTED';
      const allAssets = await tx.literatureContentAsset.findMany({
        where: { literatureId: input.literatureId },
        orderBy: [
          { registrationSeq: { sort: 'desc', nulls: 'last' } },
          { createdAt: 'desc' },
          { id: 'desc' },
        ],
      });
      const selected = selectAuthoritativeRawFulltextAssetFromList(
        allAssets.map((row) => toContentAssetRecord(row)),
      );
      if (!selected.ok || abstractStatus !== 'SUCCEEDED' || fulltextStatus !== 'SUCCEEDED') {
        return { committed: false, activePublicationRevision: null };
      }
      const docRows = await tx.literatureFulltextDocument.findMany({
        where: { literatureId: input.literatureId },
        orderBy: { updatedAt: 'desc' },
      });
      const matchedDoc = docRows
        .map((row) => toFulltextDocumentRecord(row))
        .find(
          (doc) =>
            doc.status === 'READY'
            && fulltextDocumentMatchesAuthoritativeAsset(doc, selected.asset),
        );
      if (!matchedDoc) {
        return { committed: false, activePublicationRevision: null };
      }
      const [sectionRows, paragraphRows, anchorRows] = await Promise.all([
        tx.literatureFulltextSection.findMany({
          where: { documentId: matchedDoc.id },
          orderBy: { orderIndex: 'asc' },
        }),
        tx.literatureFulltextParagraph.findMany({
          where: { documentId: matchedDoc.id },
          orderBy: { orderIndex: 'asc' },
        }),
        tx.literatureFulltextAnchor.findMany({
          where: { documentId: matchedDoc.id },
          orderBy: { anchorId: 'asc' },
        }),
      ]);
      const activePublicationRevision = computeFulltextPublicationRevision({
        document: matchedDoc,
        sections: sectionRows.map((row) => toFulltextSectionRecord(row)),
        paragraphs: paragraphRows.map((row) => toFulltextParagraphRecord(row)),
        anchors: anchorRows.map((row) => toFulltextAnchorRecord(row)),
      });
      if (activePublicationRevision !== input.expectedPublicationRevision) {
        return { committed: false, activePublicationRevision };
      }

      const existingStage = stageRows.find((s) => s.stageCode === 'KEY_CONTENT_READY');
      // R48-P2-1: Reject curated imports while another run actively owns KEY_CONTENT_READY
      // (PENDING or RUNNING) before writing the artifact so an in-flight LLM extraction cannot
      // silently overwrite the researcher's curated dossier upon completion.
      if (
        existingStage
        && (existingStage.status === 'PENDING' || existingStage.status === 'RUNNING')
      ) {
        return {
          committed: false,
          reason: 'KEY_CONTENT_RUN_IN_PROGRESS',
          activePublicationRevision,
          activeRunId: existingStage.lastRunId ?? null,
        };
      }

      const nowDate = new Date(input.now);
      const existingArt = await tx.literaturePipelineArtifact.findUnique({
        where: {
          literatureId_stageCode_artifactType: {
            literatureId: input.literatureId,
            stageCode: 'KEY_CONTENT_READY',
            artifactType: 'KEY_CONTENT_DOSSIER',
          },
        },
      });
      const savedArt = existingArt
        ? await tx.literaturePipelineArtifact.update({
            where: { id: existingArt.id },
            data: {
              payload: input.payload as Prisma.InputJsonValue,
              payloadPath: null,
              checksum: input.checksum,
              updatedAt: nowDate,
            },
          })
        : await tx.literaturePipelineArtifact.create({
            data: {
              id: input.artifactId,
              literatureId: input.literatureId,
              stageCode: 'KEY_CONTENT_READY',
              artifactType: 'KEY_CONTENT_DOSSIER',
              payload: input.payload as Prisma.InputJsonValue,
              payloadPath: null,
              checksum: input.checksum,
              createdAt: nowDate,
              updatedAt: nowDate,
            },
          });

      const resolvedDetail: Record<string, unknown> = {
        ...input.stageDetail,
        artifact_id: savedArt.id,
      };
      if (existingStage) {
        await tx.literaturePipelineStageState.update({
          where: { id: existingStage.id },
          data: {
            status: 'SUCCEEDED',
            lastRunId: null,
            detail: resolvedDetail as Prisma.InputJsonValue,
            updatedAt: nowDate,
          },
        });
      } else {
        await tx.literaturePipelineStageState.create({
          data: {
            id: input.stageStateId || crypto.randomUUID(),
            literatureId: input.literatureId,
            stageCode: 'KEY_CONTENT_READY',
            status: 'SUCCEEDED',
            lastRunId: null,
            detail: resolvedDetail as Prisma.InputJsonValue,
            updatedAt: nowDate,
          },
        });
      }

      const changedChecksum = existingArt?.checksum !== input.checksum;
      if (changedChecksum) {
        for (const downstreamCode of input.downstreamStale.stages) {
          const downstreamStage = stageRows.find((s) => s.stageCode === downstreamCode);
          if (downstreamStage && (downstreamStage.status === 'SUCCEEDED' || downstreamStage.status === 'STALE')) {
            const prevDetail =
              downstreamStage.detail && typeof downstreamStage.detail === 'object' && !Array.isArray(downstreamStage.detail)
                ? (downstreamStage.detail as Record<string, unknown>)
                : {};
            await tx.literaturePipelineStageState.update({
              where: { id: downstreamStage.id },
              data: {
                status: 'STALE',
                detail: {
                  ...prevDetail,
                  reason_code: input.downstreamStale.reasonCode,
                  reason_message: input.downstreamStale.reasonMessage,
                } as Prisma.InputJsonValue,
                updatedAt: nowDate,
              },
            });
          }
        }
      }

      const trimmedDigest = (input.displayDigestToFill ?? '').trim();
      if (trimmedDigest) {
        const litRow = await tx.literatureRecord.findUnique({ where: { id: input.literatureId } });
        if (litRow && !(litRow.keyContentDigest ?? '').trim()) {
          await tx.literatureRecord.update({
            where: { id: input.literatureId },
            data: {
              keyContentDigest: trimmedDigest,
              updatedAt: nowDate,
            },
          });
        }
      }

      return {
        committed: true,
        artifact: toPipelineArtifactRecord(savedArt),
        changedChecksum,
      };
    });
  }

  async findFulltextDocumentBySourceAssetId(sourceAssetId: string): Promise<LiteratureFulltextDocumentRecord | null> {
    const row = await this.prisma.literatureFulltextDocument.findUnique({ where: { sourceAssetId } });
    return row ? toFulltextDocumentRecord(row) : null;
  }

  async listFulltextDocumentsByLiteratureId(literatureId: string): Promise<LiteratureFulltextDocumentRecord[]> {
    const rows = await this.prisma.literatureFulltextDocument.findMany({
      where: { literatureId },
      orderBy: { updatedAt: 'desc' },
    });
    return rows.map((row) => toFulltextDocumentRecord(row));
  }

  async listFulltextSectionsByDocumentId(documentId: string): Promise<LiteratureFulltextSectionRecord[]> {
    const rows = await this.prisma.literatureFulltextSection.findMany({
      where: { documentId },
      orderBy: { orderIndex: 'asc' },
    });
    return rows.map((row) => toFulltextSectionRecord(row));
  }

  async listFulltextParagraphsByDocumentId(documentId: string): Promise<LiteratureFulltextParagraphRecord[]> {
    const rows = await this.prisma.literatureFulltextParagraph.findMany({
      where: { documentId },
      orderBy: { orderIndex: 'asc' },
    });
    return rows.map((row) => toFulltextParagraphRecord(row));
  }

  async listFulltextAnchorsByDocumentId(documentId: string): Promise<LiteratureFulltextAnchorRecord[]> {
    const rows = await this.prisma.literatureFulltextAnchor.findMany({
      where: { documentId },
      orderBy: { anchorId: 'asc' },
    });
    return rows.map((row) => toFulltextAnchorRecord(row));
  }
}
