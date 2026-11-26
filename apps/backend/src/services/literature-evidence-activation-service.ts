import crypto from 'node:crypto';
import type {
  LiteratureEvidenceActivationStatus,
  LiteratureQualityAssessmentDTO,
  LiteratureQualityStatus,
} from '@paper-engineering-assistant/shared/research-lifecycle/literature-contracts';
import type {
  LiteratureContentAssetRecord,
  LiteraturePipelineStageStateRecord,
  LiteraturePipelineStateRecord,
  LiteratureQualityAssessmentRecord,
  LiteratureRepository,
  TopicLiteratureScopeRecord,
} from '../repositories/literature-repository.js';
import { selectAuthoritativeRawFulltextAssetFromList } from './literature-flow/literature-flow-artifact-runtime.js';

export const LITERATURE_IMPORT_THRESHOLD = 55;
export const LITERATURE_ACTIVATION_THRESHOLD = 75;
export const LITERATURE_ACTIVE_QUALITY_STATUS: LiteratureQualityStatus = 'high_confidence';
export const LITERATURE_TOPIC_ACTIVE_STATUS: LiteratureEvidenceActivationStatus = 'active';
export const LITERATURE_AUTOMATIC_PROCESSING_ACTIVATION_STATUSES = new Set<LiteratureEvidenceActivationStatus>([
  'eligible',
  'active',
]);

export function isLiteratureActiveQualityStatus(status: string | null | undefined): status is LiteratureQualityStatus {
  return status === LITERATURE_ACTIVE_QUALITY_STATUS;
}

export function isLiteratureTopicActiveStatus(
  status: string | null | undefined,
): status is LiteratureEvidenceActivationStatus {
  return status === LITERATURE_TOPIC_ACTIVE_STATUS;
}

export function isLiteratureAutomaticProcessingActivationStatus(
  status: string | null | undefined,
): status is LiteratureEvidenceActivationStatus {
  return LITERATURE_AUTOMATIC_PROCESSING_ACTIVATION_STATUSES.has(status as LiteratureEvidenceActivationStatus);
}

export type EvidenceActivationClassification =
  | {
      importable: false;
      qualityStatus: LiteratureQualityStatus;
      activationStatus: 'excluded';
      reason: string;
    }
  | {
      importable: true;
      qualityStatus: LiteratureQualityStatus;
      activationStatus: 'needs_review' | 'eligible';
      reason: string;
    };

export class LiteratureEvidenceActivationService {
  constructor(private readonly repository: LiteratureRepository) {}

  classifyAutoPullScore(score: number): EvidenceActivationClassification {
    if (score < LITERATURE_IMPORT_THRESHOLD) {
      return {
        importable: false,
        qualityStatus: 'low_confidence',
        activationStatus: 'excluded',
        reason: 'AUTO_PULL_SCORE_LT_IMPORT_THRESHOLD',
      };
    }
    if (score < LITERATURE_ACTIVATION_THRESHOLD) {
      return {
        importable: true,
        qualityStatus: 'medium_confidence',
        activationStatus: 'needs_review',
        reason: 'AUTO_PULL_SCORE_LT_ACTIVATION_THRESHOLD',
      };
    }
    return {
      importable: true,
      qualityStatus: 'high_confidence',
      activationStatus: 'eligible',
      reason: 'AUTO_PULL_SCORE_GTE_ACTIVATION_THRESHOLD',
    };
  }

  toQualityAssessmentDTO(record: LiteratureQualityAssessmentRecord): LiteratureQualityAssessmentDTO {
    return {
      literature_id: record.literatureId,
      quality_status: record.qualityStatus,
      quality_score: record.qualityScore,
      quality_components: record.qualityComponents,
      blocker_codes: record.blockerCodes,
      source: record.source,
      assessed_at: record.assessedAt,
      updated_at: record.updatedAt,
    };
  }

  async upsertAutoPullAssessment(input: {
    literatureId: string;
    score: number;
    rankingScore: number;
    rankingMode: string;
    source: string;
  }): Promise<LiteratureQualityAssessmentRecord> {
    const classification = this.classifyAutoPullScore(input.score);
    const now = new Date().toISOString();
    const existing = await this.repository.findQualityAssessmentByLiteratureId(input.literatureId);
    const upserted = await this.repository.upsertQualityAssessment({
      id: existing?.id ?? crypto.randomUUID(),
      literatureId: input.literatureId,
      qualityStatus: classification.qualityStatus,
      qualityScore: input.score,
      qualityComponents: {
        auto_pull_quality_score: input.score,
        ranking_score: input.rankingScore,
        ranking_mode: input.rankingMode,
        import_threshold: LITERATURE_IMPORT_THRESHOLD,
        activation_threshold: LITERATURE_ACTIVATION_THRESHOLD,
        source: input.source,
      },
      blockerCodes: [],
      source: 'auto_pull',
      assessedAt: now,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
    return upserted.record;
  }

  // T-130 W-10 (D10): processing completion is NOT a quality endorsement. This no longer
  // manufactures high_confidence/100 — a missing assessment gets a needs_review row with an
  // explicit processing_complete marker, and existing rows (including low_confidence/excluded,
  // which the old code resurrected to high/100) are never upgraded. Quality statuses now come
  // only from auto_pull and human review; pre-D10 content_processing rows were grandfathered
  // by migration (qualityComponents.grandfathered_pseudo_score) and stay retrieval-active.
  async ensureIndexedAssessment(literatureId: string): Promise<LiteratureQualityAssessmentRecord> {
    const existing = await this.repository.findQualityAssessmentByLiteratureId(literatureId);
    if (existing) {
      return existing;
    }
    const now = new Date().toISOString();
    const upserted = await this.repository.upsertQualityAssessment({
      id: crypto.randomUUID(),
      literatureId,
      qualityStatus: 'needs_review',
      qualityScore: null,
      qualityComponents: {
        kind: 'processing_complete_marker',
        inferred_from: 'content_processing_indexed',
        indexed_ready: true,
        activation_threshold: LITERATURE_ACTIVATION_THRESHOLD,
      },
      blockerCodes: [],
      source: 'content_processing',
      assessedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    return upserted.record;
  }

  async upsertManualReviewAssessment(input: {
    literatureId: string;
    qualityScore?: number | null;
    reason: string;
  }): Promise<LiteratureQualityAssessmentRecord> {
    const now = new Date().toISOString();
    const existing = await this.repository.findQualityAssessmentByLiteratureId(input.literatureId);
    const upserted = await this.repository.upsertQualityAssessment({
      id: existing?.id ?? crypto.randomUUID(),
      literatureId: input.literatureId,
      qualityStatus: 'high_confidence',
      qualityScore: input.qualityScore ?? existing?.qualityScore ?? 100,
      qualityComponents: {
        ...(existing?.qualityComponents ?? {}),
        manual_review_reason: input.reason,
      },
      blockerCodes: [],
      source: 'manual_review',
      assessedAt: now,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
    return upserted.record;
  }

  defaultActivationForScopeStatus(scopeStatus: 'in_scope' | 'excluded'): {
    activationStatus: LiteratureEvidenceActivationStatus;
    reason: string;
  } {
    return scopeStatus === 'excluded'
      ? {
          activationStatus: 'excluded',
          reason: 'TOPIC_SCOPE_EXCLUDED',
        }
      : {
          activationStatus: 'eligible',
          reason: 'MANUAL_SCOPE_IN_SCOPE',
        };
  }

  async refreshAfterIndexed(literatureId: string): Promise<void> {
    await this.ensureIndexedAssessment(literatureId);
    const scopes = await this.repository.listTopicScopesByLiteratureId(literatureId);
    await Promise.all(scopes.map((scope) => this.refreshTopicActivation(scope)));
  }

  async refreshTopicActivation(scope: TopicLiteratureScopeRecord): Promise<TopicLiteratureScopeRecord> {
    const now = new Date().toISOString();
    if (scope.scopeStatus === 'excluded') {
      return this.repository.updateTopicScopeActivation(scope.topicId, scope.literatureId, {
        activationStatus: 'excluded',
        activationReason: 'TOPIC_SCOPE_EXCLUDED',
        activatedAt: null,
        updatedAt: now,
      });
    }
    if (scope.activationStatus !== 'eligible' && scope.activationStatus !== 'active') {
      return scope;
    }
    const ready = await this.isEvidenceReady(scope.literatureId);
    if (!ready.active) {
      return this.repository.updateTopicScopeActivation(scope.topicId, scope.literatureId, {
        activationStatus: 'eligible',
        activationReason: ready.reason,
        activatedAt: null,
        updatedAt: now,
      });
    }
    return this.repository.updateTopicScopeActivation(scope.topicId, scope.literatureId, {
      activationStatus: 'active',
      activationReason: 'EVIDENCE_READY',
      activatedAt: scope.activatedAt ?? now,
      updatedAt: now,
    });
  }

  async isEvidenceReady(literatureId: string): Promise<{ active: boolean; reason: string }> {
    const readiness = await this.resolveRetrievalReadiness([literatureId]);
    const entry = readiness.get(literatureId);
    return { active: entry?.ready ?? false, reason: entry?.reason ?? 'QUALITY_NOT_ACTIVE' };
  }

  // T-130 W-05 (D7): THE single source of truth for "retrieval-ready". ready = quality active +
  // key content ready + an activated embedding version; freshness = 'stale' when the INDEXED
  // stage state is STALE — every content-invalidation chain (citation/abstract/fulltext/dossier)
  // marks INDEXED stale, so it is the union signal for "upstream content changed, artifacts not
  // recomputed". Per D7, stale literature STAYS usable but the marker must travel with it
  // (retrieval warnings, sampling audit, provenance).
  async resolveRetrievalReadiness(literatureIds: string[]): Promise<Map<string, LiteratureRetrievalReadiness>> {
    const uniqueIds = [...new Set(literatureIds)];
    const readiness = new Map<string, LiteratureRetrievalReadiness>();
    if (uniqueIds.length === 0) {
      return readiness;
    }
    const [qualities, states, versions, stageStates, contentAssets] = await Promise.all([
      this.repository.listQualityAssessmentsByLiteratureIds(uniqueIds),
      this.repository.listPipelineStatesByLiteratureIds(uniqueIds),
      this.repository.listActiveEmbeddingVersionsByLiteratureIds(uniqueIds),
      this.repository.listPipelineStageStatesByLiteratureIds(uniqueIds),
      typeof this.repository.listContentAssetsByLiteratureIds === 'function'
        ? this.repository.listContentAssetsByLiteratureIds(uniqueIds)
        : Promise.resolve([]),
    ]);
    const qualityByLiterature = new Map(qualities.map((record) => [record.literatureId, record]));
    const stateByLiterature = new Map(states.map((record) => [record.literatureId, record]));
    const activeVersionByLiterature = new Map(
      versions
        .filter((version) => version.status === 'ACTIVE' || Boolean(version.activatedAt))
        .map((version) => [version.literatureId, version]),
    );
    const activeVersionIds = new Set(activeVersionByLiterature.keys());
    const stagesByLiterature = new Map<string, LiteraturePipelineStageStateRecord[]>();
    for (const stage of stageStates) {
      const rows = stagesByLiterature.get(stage.literatureId) ?? [];
      rows.push(stage);
      stagesByLiterature.set(stage.literatureId, rows);
    }
    const contentAssetsByLiterature = new Map<string, LiteratureContentAssetRecord[]>();
    for (const asset of contentAssets) {
      const rows = contentAssetsByLiterature.get(asset.literatureId) ?? [];
      rows.push(asset);
      contentAssetsByLiterature.set(asset.literatureId, rows);
    }

    for (const literatureId of uniqueIds) {
      let ready = true;
      let reason = 'EVIDENCE_READY';
      if (!this.isQualityActive(qualityByLiterature.get(literatureId) ?? null)) {
        ready = false;
        reason = 'QUALITY_NOT_ACTIVE';
      } else if (!this.isPipelineReady(stateByLiterature.get(literatureId) ?? null)) {
        ready = false;
        reason = 'KEY_CONTENT_NOT_READY';
      } else if (!activeVersionIds.has(literatureId)) {
        ready = false;
        reason = 'INDEX_NOT_ACTIVE';
      }
      const litStages = stagesByLiterature.get(literatureId) ?? [];
      const indexedStage = litStages.find((stage) => stage.stageCode === 'INDEXED') ?? null;
      const staleUpstreamStage = litStages.find(
        (stage) => stage.stageCode !== 'INDEXED' && stage.status === 'STALE',
      ) ?? null;
      const activeVersion = activeVersionByLiterature.get(literatureId) ?? null;

      // R40-P1-2: Keep retained active vectors marked 'stale' even when a subsequent INDEXED
      // rebuild attempt fails/blocks (overwriting INDEXED's STALE marker without replacing the
      // active embedding version) AND directly verify the active version's lineage against the
      // live authoritative raw_fulltext asset.
      let freshnessDetail: { reason_code: string; reason_message: string } | null = null;
      if (indexedStage && indexedStage.status === 'STALE') {
        freshnessDetail = {
          reason_code: typeof indexedStage.detail.reason_code === 'string'
            ? indexedStage.detail.reason_code
            : 'INDEX_STALE',
          reason_message: typeof indexedStage.detail.reason_message === 'string'
            ? indexedStage.detail.reason_message
            : 'Active index is stale and may not reflect latest content.',
        };
      } else if (
        activeVersion
        && (activeVersion.indexPublicationRevisionId === null || activeVersion.lineageJson === null)
      ) {
        freshnessDetail = {
          reason_code: 'LEGACY_LINEAGE_UNVERIFIED',
          reason_message: 'Active embedding version lacks immutable publication lineage and must be rebuilt.',
        };
      } else if (activeVersion) {
        const litAssets = contentAssetsByLiterature.get(literatureId) ?? [];
        const rawFulltextAssets = litAssets.filter((asset) => asset.assetKind === 'raw_fulltext');
        if (rawFulltextAssets.length > 0) {
          const authoritative = selectAuthoritativeRawFulltextAssetFromList(litAssets);
          if (!authoritative.ok) {
            freshnessDetail = {
              reason_code: authoritative.reasonCode,
              reason_message: authoritative.reasonMessage,
            };
          } else if (activeVersion.lineageJson && typeof activeVersion.lineageJson === 'object') {
            const lineage = activeVersion.lineageJson;
            const lineageAssetId =
              typeof lineage.source_asset_id === 'string' && lineage.source_asset_id.length > 0
                ? lineage.source_asset_id
                : null;
            const lineageRegSeq =
              typeof lineage.source_registration_seq === 'string' && lineage.source_registration_seq.length > 0
                ? lineage.source_registration_seq
                : null;
            const lineageChecksum =
              typeof lineage.source_asset_checksum === 'string' && lineage.source_asset_checksum.length > 0
                ? lineage.source_asset_checksum
                : null;
            const liveAsset = authoritative.asset;
            if (
              lineageAssetId !== liveAsset.id
              || lineageChecksum !== liveAsset.checksum
              || (lineageRegSeq ?? null) !== (liveAsset.registrationSeq ?? null)
            ) {
              freshnessDetail = {
                reason_code: 'FULLTEXT_SOURCE_SUPERSEDED',
                reason_message:
                  'Active embedding version was built from a previous raw fulltext asset generation and is stale until rebuilt.',
              };
            }
          }
        }
        if (
          !freshnessDetail
          && indexedStage
          && (indexedStage.status === 'BLOCKED' || indexedStage.status === 'FAILED')
        ) {
          freshnessDetail = {
            reason_code: typeof indexedStage.detail.reason_code === 'string'
              ? indexedStage.detail.reason_code
              : 'INDEX_REBUILD_FAILED',
            reason_message: typeof indexedStage.detail.reason_message === 'string'
              ? indexedStage.detail.reason_message
              : 'Latest index rebuild failed without replacing the retained active index; vectors may be stale.',
          };
        }
        if (!freshnessDetail && staleUpstreamStage) {
          freshnessDetail = {
            reason_code: typeof staleUpstreamStage.detail.reason_code === 'string'
              ? staleUpstreamStage.detail.reason_code
              : 'UPSTREAM_CONTENT_STALE',
            reason_message: typeof staleUpstreamStage.detail.reason_message === 'string'
              ? staleUpstreamStage.detail.reason_message
              : `Upstream stage ${staleUpstreamStage.stageCode} is stale; retained index must be rebuilt.`,
          };
        }
      }

      readiness.set(literatureId, {
        ready,
        reason,
        freshness: freshnessDetail ? 'stale' : 'fresh',
        freshness_detail: freshnessDetail,
      });
    }
    return readiness;
  }

  // Canonical EvidencePackets resolve their cited abstract/fulltext rows directly. They still
  // require reviewed source quality and key-content readiness, but an embedding index is a
  // retrieval concern and must not force provider work for direct, keyed evidence reads.
  async resolveDirectEvidenceReadiness(
    literatureIds: string[],
  ): Promise<Map<string, LiteratureRetrievalReadiness>> {
    const uniqueIds = [...new Set(literatureIds)];
    const readiness = new Map<string, LiteratureRetrievalReadiness>();
    if (uniqueIds.length === 0) return readiness;

    const [qualities, states, stageStates] = await Promise.all([
      this.repository.listQualityAssessmentsByLiteratureIds(uniqueIds),
      this.repository.listPipelineStatesByLiteratureIds(uniqueIds),
      this.repository.listPipelineStageStatesByLiteratureIds(uniqueIds),
    ]);
    const qualityByLiterature = new Map(qualities.map((record) => [record.literatureId, record]));
    const stateByLiterature = new Map(states.map((record) => [record.literatureId, record]));
    const staleSourceByLiterature = new Map(
      stageStates
        .filter((stage) => [
          'CITATION_NORMALIZED',
          'ABSTRACT_READY',
          'FULLTEXT_PREPROCESSED',
          'KEY_CONTENT_READY',
        ].includes(stage.stageCode) && stage.status === 'STALE')
        .map((stage) => [stage.literatureId, stage]),
    );

    for (const literatureId of uniqueIds) {
      let ready = true;
      let reason = 'DIRECT_EVIDENCE_READY';
      if (!this.isQualityActive(qualityByLiterature.get(literatureId) ?? null)) {
        ready = false;
        reason = 'QUALITY_NOT_ACTIVE';
      } else if (!this.isPipelineReady(stateByLiterature.get(literatureId) ?? null)) {
        ready = false;
        reason = 'KEY_CONTENT_NOT_READY';
      }
      const staleStage = staleSourceByLiterature.get(literatureId) ?? null;
      readiness.set(literatureId, {
        ready,
        reason,
        freshness: staleStage ? 'stale' : 'fresh',
        freshness_detail: staleStage
          ? {
            reason_code: typeof staleStage.detail.reason_code === 'string'
              ? staleStage.detail.reason_code
              : 'SOURCE_CONTENT_STALE',
            reason_message: typeof staleStage.detail.reason_message === 'string'
              ? staleStage.detail.reason_message
              : 'Canonical source content is stale and must be refreshed.',
          }
          : null,
      });
    }
    return readiness;
  }

  async resolveTopicEvidenceActiveLiteratureIds(topicId: string): Promise<Set<string>> {
    const scopes = await this.repository.listTopicScopesByTopicId(topicId);
    return new Set(
      scopes
        .filter((scope) => isLiteratureTopicActiveStatus(scope.activationStatus))
        .map((scope) => scope.literatureId),
    );
  }

  async resolveTopicAutomaticProcessingLiteratureIds(topicId: string): Promise<Set<string>> {
    const scopes = await this.repository.listTopicScopesByTopicId(topicId);
    return new Set(
      scopes
        .filter((scope) => isLiteratureAutomaticProcessingActivationStatus(scope.activationStatus))
        .map((scope) => scope.literatureId),
    );
  }

  async resolvePaperEvidenceCandidateLiteratureIds(paperId: string): Promise<Set<string>> {
    const links = await this.repository.listPaperLiteratureLinksByPaperId(paperId);
    const activeTopicPairs = await this.resolveTopicLiteraturePairs(
      links,
      isLiteratureTopicActiveStatus,
    );
    return new Set(
      links
        .filter((link) =>
          link.topicId
            ? activeTopicPairs.has(`${link.topicId}:${link.literatureId}`)
            : true)
        .map((link) => link.literatureId),
    );
  }

  async resolvePaperAutomaticProcessingLiteratureIds(paperId: string): Promise<Set<string>> {
    const links = await this.repository.listPaperLiteratureLinksByPaperId(paperId);
    const processableTopicPairs = await this.resolveTopicLiteraturePairs(
      links,
      isLiteratureAutomaticProcessingActivationStatus,
    );
    const globalLinkIds = links
      .filter((link) => !link.topicId)
      .map((link) => link.literatureId);
    const globalProcessableIds = await this.filterGlobalAutomaticProcessingLiteratureIds(globalLinkIds);
    return new Set(
      links
        .filter((link) =>
          link.topicId
            ? processableTopicPairs.has(`${link.topicId}:${link.literatureId}`)
            : globalProcessableIds.has(link.literatureId))
        .map((link) => link.literatureId),
    );
  }

  async filterGlobalAutomaticProcessingLiteratureIds(literatureIds: string[]): Promise<Set<string>> {
    const uniqueIds = [...new Set(literatureIds)];
    if (uniqueIds.length === 0) {
      return new Set();
    }
    const assessments = await this.repository.listQualityAssessmentsByLiteratureIds(uniqueIds);
    return new Set(
      assessments
        .filter((assessment) => isLiteratureActiveQualityStatus(assessment.qualityStatus))
        .map((assessment) => assessment.literatureId),
    );
  }

  // T-130 W-05: consumer of resolveRetrievalReadiness — kept for call-site compatibility.
  async filterEvidenceReadyLiteratureIds(literatureIds: string[]): Promise<Set<string>> {
    const readiness = await this.resolveRetrievalReadiness(literatureIds);
    return new Set([...readiness.entries()].filter(([, entry]) => entry.ready).map(([id]) => id));
  }

  private isQualityActive(record: LiteratureQualityAssessmentRecord | null): boolean {
    return isLiteratureActiveQualityStatus(record?.qualityStatus);
  }

  private isPipelineReady(record: LiteraturePipelineStateRecord | null): boolean {
    return Boolean(record?.keyContentReady);
  }

  private async resolveTopicLiteraturePairs(
    links: Array<{ topicId: string | null; literatureId: string }>,
    predicate: (status: string | null | undefined) => boolean,
  ): Promise<Set<string>> {
    const topicIds = [...new Set(links.flatMap((link) => (link.topicId ? [link.topicId] : [])))];
    const pairs = new Set<string>();
    for (const topicId of topicIds) {
      const scopes = await this.repository.listTopicScopesByTopicId(topicId);
      for (const scope of scopes) {
        if (predicate(scope.activationStatus)) {
          pairs.add(`${topicId}:${scope.literatureId}`);
        }
      }
    }
    return pairs;
  }
}

// T-130 W-05 (D7): single-source retrieval readiness with explicit freshness.
export type LiteratureRetrievalReadiness = {
  ready: boolean;
  reason: string;
  freshness: 'fresh' | 'stale';
  freshness_detail: { reason_code: string; reason_message: string } | null;
};
