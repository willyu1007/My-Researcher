import crypto from 'node:crypto';
import {
  assertPathNotN7Protected,
  N7ProtectedAccessError,
} from '@paper-engineering-assistant/shared/research-lifecycle/n7-protected-access-guard';
import { LITERATURE_KEY_CONTENT_CATEGORY_KEYS } from '@paper-engineering-assistant/shared/research-lifecycle/literature-contracts';
import type {
  DryRunImportLiteratureKeyContentDossierResponse,
  GetLiteratureContentProcessingResponse,
  ImportLiteratureKeyContentDossierRequest,
  ImportLiteratureKeyContentDossierResponse,
  LiteratureContentProcessingActionReasonCode,
  LiteratureContentProcessingActionSet,
  LiteratureContentProcessingRunDTO,
  LiteratureContentProcessingRunStepDTO,
  LiteratureContentProcessingStageCode,
  LiteratureContentProcessingStageStatus,
  LiteratureContentProcessingStageStatusMap,
  LiteratureContentProcessingTriggerSource,
  LiteratureContentProcessingStateDTO,
  LiteratureKeyContentCategoryKey,
  LiteratureKeyContentCurationBundleResponse,
  LiteratureKeyContentDossierPayload,
  LiteratureKeyContentReadyMethod,
  LiteratureKeyContentSourceRef,
  ListLiteratureContentProcessingRunsResponse,
  RightsClass,
  TopicScopeStatus,
} from '@paper-engineering-assistant/shared/research-lifecycle/literature-contracts';
import { AppError } from '../errors/app-error.js';
import type {
  LiteraturePipelineDedupStatus,
  LiteraturePipelineRunRecord,
  LiteraturePipelineRunStepRecord,
  LiteraturePipelineStageStateRecord,
  LiteraturePipelineStateRecord,
  LiteratureFulltextAnchorRecord,
  LiteratureFulltextDocumentRecord,
  LiteratureFulltextParagraphRecord,
  LiteratureFulltextSectionRecord,
  LiteratureRecord,
  LiteratureRepository,
  LiteratureSourceRecord,
} from '../repositories/literature-repository.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';
import {
  fulltextDocumentMatchesAuthoritativeAsset,
  LiteratureFlowArtifactRuntime,
} from './literature-flow/literature-flow-artifact-runtime.js';
import type { LiteratureContentProcessingSettingsService } from './literature-content-processing-settings-service.js';
import { LiteratureAbstractReadinessService } from './literature-abstract-readiness-service.js';
import { LiteratureCitationNormalizationService } from './literature-citation-normalization-service.js';
import type { BackendLlmGateway } from './llm-gateway.js';
import { LiteratureEvidenceActivationService } from './literature-evidence-activation-service.js';
import { OverviewStatusResolver, type OverviewStatusResolverInput } from './overview-status-resolver.js';
import {
  PipelineOrchestrator,
  type KeyContentDispatchGuard,
  type StageExecutionContext,
  type StageExecutionResult,
} from './pipeline-orchestrator.js';

const PIPELINE_STAGE_CODES: LiteratureContentProcessingStageCode[] = [
  'CITATION_NORMALIZED',
  'ABSTRACT_READY',
  'FULLTEXT_PREPROCESSED',
  'KEY_CONTENT_READY',
  'CHUNKED',
  'EMBEDDED',
  'INDEXED',
];

const DEFAULT_EXECUTABLE_STAGES: LiteratureContentProcessingStageCode[] = [...PIPELINE_STAGE_CODES];

const DEEP_PIPELINE_STAGES: LiteratureContentProcessingStageCode[] = [
  'FULLTEXT_PREPROCESSED',
  'KEY_CONTENT_READY',
  'CHUNKED',
  'EMBEDDED',
  'INDEXED',
];

const PIPELINE_ACTION_REASON_MESSAGES: Record<LiteratureContentProcessingActionReasonCode, string> = {
  READY: '可以执行。',
  EXCLUDED_BY_SCOPE: '当前文献已被排除，不可执行该动作。',
  RIGHTS_RESTRICTED: 'RESTRICTED 文献禁止全文预处理与嵌入/索引。',
  USER_AUTH_DISABLED: 'USER_AUTH 文献需开启全局开关后才可执行。',
  PREREQUISITE_NOT_READY: '前置阶段尚未就绪。',
  STAGE_ALREADY_READY: '目标阶段已完成。',
  RUN_IN_FLIGHT: '相关阶段正在执行，请稍后重试。',
};

const PIPELINE_STAGE_ORDER = new Map(PIPELINE_STAGE_CODES.map((code, index) => [code, index]));

type PipelineSignalState = {
  citationComplete: boolean;
  abstractReady: boolean;
  keyContentReady: boolean;
};

type ExtendedPipelineSignalState = PipelineSignalState & {
  fulltextPreprocessed: boolean;
  chunked: boolean;
  embedded: boolean;
  indexed: boolean;
};

type KeyContentCurationFulltextBundle = {
  document: LiteratureFulltextDocumentRecord;
  sections: LiteratureFulltextSectionRecord[];
  paragraphs: LiteratureFulltextParagraphRecord[];
  anchors: LiteratureFulltextAnchorRecord[];
};

type KeyContentCurationValidationContext = {
  documentChecksum: string;
  abstractProfileId: string | null;
  sectionIds: Set<string>;
  paragraphIds: Set<string>;
  anchorIds: Set<string>;
  anchorLabels: Map<string, string>;
};

type RepairedKeyContentSourceRef = {
  ref: LiteratureKeyContentSourceRef;
  repaired: boolean;
  strategy: string | null;
};

export class LiteratureFlowService {
  private readonly overviewStatusResolver = new OverviewStatusResolver();
  private readonly pipelineOrchestrator: PipelineOrchestrator;
  private readonly artifactRuntime: LiteratureFlowArtifactRuntime;
  private readonly citationNormalizationService: LiteratureCitationNormalizationService;
  private readonly abstractReadinessService: LiteratureAbstractReadinessService;
  private readonly inRunPreprocessedCache = new Map<
    string,
    {
      assetId: string;
      registrationSeq: string | null;
      checksum: string | null;
      preprocessed: Awaited<ReturnType<LiteratureFlowArtifactRuntime['ensureFulltextPreprocessed']>>;
    }
  >();

  constructor(
    private readonly repository: LiteratureRepository,
    private readonly settingsService?: LiteratureContentProcessingSettingsService,
    llmGateway?: BackendLlmGateway,
    private readonly evidenceActivationService = new LiteratureEvidenceActivationService(repository),
  ) {
    this.citationNormalizationService = new LiteratureCitationNormalizationService(repository);
    this.abstractReadinessService = new LiteratureAbstractReadinessService(repository);
    this.artifactRuntime = new LiteratureFlowArtifactRuntime(repository, {
      refreshPipelineState: async (literatureId) => this.refreshPipelineState(literatureId),
      settingsService: this.settingsService,
      llmGateway,
    });
    this.pipelineOrchestrator = new PipelineOrchestrator(repository, {
      executeStage: async (context) => this.executeStage(context),
      onRunCompleted: async ({ literatureId, runId }) => {
        this.inRunPreprocessedCache.delete(`${runId}:${literatureId}`);
        await this.refreshPipelineState(literatureId);
      },
    });
  }

  // T-130 W-01: startup orphan recovery — closes in-flight pipeline runs left behind by a
  // previous process so the single-flight guard cannot permanently block a literature record.
  async recoverOrphanedPipelineRuns(): Promise<{ recoveredRunIds: string[] }> {
    return this.pipelineOrchestrator.recoverOrphanedRuns();
  }

  async recordCollectionUpserted(input: {
    literatureId: string;
    dedupStatus?: LiteraturePipelineDedupStatus;
  }): Promise<LiteratureContentProcessingStateDTO> {
    const state = await this.refreshPipelineState(input.literatureId, input.dedupStatus ?? 'unknown');
    const stageStates = await this.repository.listPipelineStageStatesByLiteratureId(input.literatureId);
    return this.toPipelineStateDTO(state, stageStates);
  }

  async refreshContentProcessingState(literatureId: string): Promise<LiteratureContentProcessingStateDTO> {
    const state = await this.refreshPipelineState(literatureId);
    const stageStates = await this.repository.listPipelineStageStatesByLiteratureId(literatureId);
    return this.toPipelineStateDTO(state, stageStates);
  }

  async markStagesStale(input: {
    literatureId: string;
    stages: LiteratureContentProcessingStageCode[];
    reasonCode: string;
    reasonMessage: string;
  }): Promise<void> {
    await this.ensurePipelineScaffold(input.literatureId);
    const uniqueStages = this.sortStageCodes([...new Set(input.stages)]);
    const existingStages = await this.repository.listPipelineStageStatesByLiteratureId(input.literatureId);
    const stageByCode = new Map(existingStages.map((stage) => [stage.stageCode, stage]));
    const now = new Date().toISOString();
    for (const stageCode of uniqueStages) {
      const existing = stageByCode.get(stageCode);
      if (!existing || (existing.status !== 'SUCCEEDED' && existing.status !== 'STALE')) {
        continue;
      }
      await this.repository.upsertPipelineStageState({
        ...existing,
        status: 'STALE',
        detail: {
          ...existing.detail,
          reason_code: input.reasonCode,
          reason_message: input.reasonMessage,
          stale_at: now,
        },
        updatedAt: now,
      });
    }
    // R15-P2-4: Refresh pipeline state after marking stages stale (notably when a replaced PDF
    // invalidates a parsed_fulltext abstract profile) so abstractReady reflects live freshness.
    await this.refreshPipelineState(input.literatureId);
  }

  async triggerContentProcessingRun(
    literatureId: string,
    requestedStages?: LiteratureContentProcessingStageCode[],
    triggerSource: LiteratureContentProcessingTriggerSource = 'CONTENT_PROCESSING_ACTION',
    options?: {
      embeddingDispatchGuard?: {
        expectedChunkChecksum: string | null;
        maxEmbeddingBatches: number;
        enforceSingleAttempt?: boolean;
      };
      keyContentDispatchGuard?: KeyContentDispatchGuard;
      beforeSchedule?: (run: LiteratureContentProcessingRunDTO) => Promise<void>;
    },
  ): Promise<LiteratureContentProcessingRunDTO> {
    const requestedSet = new Set(
      requestedStages?.length ? requestedStages : DEFAULT_EXECUTABLE_STAGES,
    );
    // R31-P2-4: Preflight the authoritative fulltext asset with the shared N7 guard BEFORE
    // creating any pipeline scaffold or run rows so an N7-protected PDF fails synchronously
    // with 403 N7_PROTECTED_PATH_ACCESS_DENIED and zero DB mutations (retaining worker checks too).
    if (requestedSet.has('FULLTEXT_PREPROCESSED')) {
      const preflightAsset = await this.artifactRuntime.selectAuthoritativeRawFulltextAsset(literatureId);
      if (preflightAsset.ok && preflightAsset.asset.localPath) {
        try {
          await assertPathNotN7Protected(preflightAsset.asset.localPath);
        } catch (error) {
          if (error instanceof N7ProtectedAccessError) {
            throw new AppError(403, 'N7_PROTECTED_PATH_ACCESS_DENIED', error.message, error.details);
          }
          throw error;
        }
      }
    }
    await this.ensurePipelineScaffold(literatureId);
    // R28-P2-4: When an interactive re-extraction / content-processing action requests
    // FULLTEXT_PREPROCESSED without ABSTRACT_READY on a record whose abstract readiness is
    // missing or stale (e.g. legacy rows cleared by the fingerprint migration), automatically
    // include ABSTRACT_READY so eligible PDFs and trusted metadata recover cleanly in one pass.
    if (
      triggerSource !== 'BACKFILL'
      && requestedSet.has('FULLTEXT_PREPROCESSED')
      && !requestedSet.has('ABSTRACT_READY')
    ) {
      const abstractUsable = await this.isStageUsable(literatureId, 'ABSTRACT_READY');
      if (!abstractUsable) {
        requestedSet.add('ABSTRACT_READY');
      }
    }
    const stages = this.sortStageCodes([...requestedSet]);
    const run = await this.pipelineOrchestrator.enqueueRun({
      literatureId,
      triggerSource,
      requestedStages: stages,
      ...(options?.embeddingDispatchGuard
        ? { embeddingDispatchGuard: options.embeddingDispatchGuard }
        : {}),
      ...(options?.keyContentDispatchGuard
        ? { keyContentDispatchGuard: options.keyContentDispatchGuard }
        : {}),
      ...(options?.beforeSchedule
        ? {
            beforeSchedule: async (admittedRun) =>
              options.beforeSchedule!(this.toPipelineRunDTO(admittedRun)),
          }
        : {}),
    });
    return this.toPipelineRunDTO(run);
  }

  async getContentProcessing(literatureId: string): Promise<GetLiteratureContentProcessingResponse> {
    const literature = await this.assertLiteratureExists(literatureId);
    // T-158 Phase 3: pure read-only synthesis when scaffold rows do not yet exist (zero DB writes).
    const existingState = await this.repository.findPipelineStateByLiteratureId(literatureId);
    const persistedStages = await this.repository.listPipelineStageStatesByLiteratureId(literatureId);
    const state = existingState ?? (await this.computeVirtualPipelineState(literature, persistedStages));
    const stageStates = this.materializeVirtualStageStates(literatureId, persistedStages);

    const authoritativeAsset = await this.artifactRuntime.selectAuthoritativeRawFulltextAsset(literatureId);
    const rightsGate = this.checkDeepStageRights(
      literature.rightsClass,
      authoritativeAsset.ok ? authoritativeAsset.asset.rightsClass : null,
    );

    return {
      literature_id: literatureId,
      state: this.toPipelineStateDTO(state, stageStates),
      stage_states: this.sortStageStates(stageStates).map((stage) => ({
        stage_code: stage.stageCode,
        status: stage.status,
        last_run_id: stage.lastRunId,
        detail: stage.detail,
        updated_at: stage.updatedAt,
      })),
      deep_stage_rights: {
        allowed: rightsGate.ok,
        reason_code: rightsGate.ok ? 'READY' : rightsGate.reasonCode,
        reason_message: rightsGate.ok
          ? '允许执行有界全文预处理。'
          : rightsGate.reasonMessage,
        user_auth_enabled: this.isUserAuthContentProcessingEnabled(),
      },
      has_authoritative_fulltext_asset: authoritativeAsset.ok,
    };
  }

  async getKeyContentCurationBundle(literatureId: string): Promise<LiteratureKeyContentCurationBundleResponse> {
    const literature = await this.assertLiteratureExists(literatureId);
    await this.assertKeyContentCurationPrerequisites(literatureId);
    const bundle = await this.loadLatestReadyFulltextBundle(literatureId);
    if (!bundle) {
      throw new AppError(409, 'INVALID_PAYLOAD', 'FULLTEXT_PREPROCESSED artifact is required before exporting a key-content curation bundle.');
    }
    const abstractProfile = await this.repository.findAbstractProfileByLiteratureId(literatureId);

    return {
      literature_id: literature.id,
      title: literature.title,
      authors: literature.authors,
      year: literature.year,
      abstract: literature.abstractText,
      abstract_profile: abstractProfile
        ? {
            id: abstractProfile.id,
            checksum: abstractProfile.checksum,
            confidence: abstractProfile.confidence,
            generated: abstractProfile.generated,
          }
        : null,
      document: {
        id: bundle.document.id,
        source_asset_id: bundle.document.sourceAssetId,
        normalized_text_checksum: bundle.document.normalizedTextChecksum,
        publication_revision: this.computeFulltextPublicationRevision(bundle),
        parser_name: bundle.document.parserName,
        parser_version: bundle.document.parserVersion,
        status: bundle.document.status,
        diagnostics: bundle.document.diagnostics,
      },
      sections: bundle.sections
        .sort((left, right) => left.orderIndex - right.orderIndex)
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
      paragraphs: bundle.paragraphs
        .sort((left, right) => left.orderIndex - right.orderIndex)
        .map((paragraph) => ({
          paragraph_id: paragraph.paragraphId,
          section_id: paragraph.sectionId,
          order_index: paragraph.orderIndex,
          text: paragraph.text,
          start_offset: paragraph.startOffset,
          end_offset: paragraph.endOffset,
          page_number: paragraph.pageNumber,
          checksum: paragraph.checksum,
          confidence: paragraph.confidence,
        })),
      anchors: bundle.anchors.map((anchor) => ({
        anchor_id: anchor.anchorId,
        anchor_type: anchor.anchorType,
        label: anchor.label,
        text: anchor.text,
        page_number: anchor.pageNumber,
        bbox: anchor.bbox,
        target_refs: anchor.targetRefs,
        checksum: anchor.checksum,
      })),
      source_refs: this.buildCurationSourceRefs(abstractProfile, bundle),
      export_policy: {
        accepted_curation_sources: ['codex_curated', 'manual_curated'],
        required_schema_version: 'key_content.v1',
        required_extraction_profile: 'paper_semantic_dossier.v1',
        require_resolvable_source_refs: true,
      },
    };
  }

  async importKeyContentDossier(
    literatureId: string,
    request: ImportLiteratureKeyContentDossierRequest,
  ): Promise<ImportLiteratureKeyContentDossierResponse> {
    await this.ensurePipelineScaffold(literatureId);
    await this.assertKeyContentCurationPrerequisites(literatureId);
    const literature = await this.assertLiteratureExists(literatureId);
    const bundle = await this.loadLatestReadyFulltextBundle(literatureId);
    if (!bundle) {
      throw new AppError(409, 'INVALID_PAYLOAD', 'FULLTEXT_PREPROCESSED artifact is required before importing a key-content dossier.');
    }
    const publicationRevision = this.assertCuratedDossierPublicationMatches(bundle, request);
    const abstractProfile = await this.repository.findAbstractProfileByLiteratureId(literatureId);
    const validationContext = this.buildCurationValidationContext(bundle, abstractProfile?.id ?? null);
    const repairedDossier = this.repairCuratedDossierSourceRefs(request.dossier, validationContext);
    const validationIssues = this.validateCuratedDossier(repairedDossier.dossier, validationContext);
    if (validationIssues.length > 0) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'Imported key-content dossier failed validation.', {
        issues: validationIssues.slice(0, 50),
      });
    }

    const now = new Date().toISOString();
    const importedPayload = this.buildImportedDossierPayload(
      { ...request, dossier: repairedDossier.dossier },
      bundle.document,
      publicationRevision,
      now,
      repairedDossier.diagnostics,
    );
    const checksum = sha256Text(stableStringify(importedPayload));
    const readinessStatus = importedPayload.readiness_status;
    if (readinessStatus === 'FAILED') {
      throw new AppError(400, 'INVALID_PAYLOAD', 'Imported key-content dossier must not have FAILED readiness_status.');
    }
    // R42-P1-1: Re-verify the active fulltext publication revision right before persisting so a
    // concurrent PDF reattachment or reprocessing during validation cannot commit stale curation.
    const latestBundleBeforeCommit = await this.loadLatestReadyFulltextBundle(literatureId);
    if (
      !latestBundleBeforeCommit
      || this.computeFulltextPublicationRevision(latestBundleBeforeCommit) !== publicationRevision
    ) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        'Active FULLTEXT_PREPROCESSED publication changed before dossier commit; re-export the curation bundle and retry.',
        {
          reason_code: 'FULLTEXT_PUBLICATION_REVISION_MISMATCH',
          expected_publication_revision: request.expected_publication_revision,
          active_publication_revision: latestBundleBeforeCommit
            ? this.computeFulltextPublicationRevision(latestBundleBeforeCommit)
            : null,
        },
      );
    }
    const existingArtifact = await this.repository.findPipelineArtifact(literatureId, 'KEY_CONTENT_READY', 'KEY_CONTENT_DOSSIER');
    const artifact = await this.repository.upsertPipelineArtifact({
      id: existingArtifact?.id ?? crypto.randomUUID(),
      literatureId,
      stageCode: 'KEY_CONTENT_READY',
      artifactType: 'KEY_CONTENT_DOSSIER',
      payload: importedPayload as unknown as Record<string, unknown>,
      payloadPath: null,
      checksum,
      createdAt: existingArtifact?.createdAt ?? now,
      updatedAt: now,
    });

    const existingStages = await this.repository.listPipelineStageStatesByLiteratureId(literatureId);
    const existingKeyStage = existingStages.find((stage) => stage.stageCode === 'KEY_CONTENT_READY');
    const diagnostics = importedPayload.quality_report.extraction_diagnostics;
    await this.repository.upsertPipelineStageState({
      id: existingKeyStage?.id ?? crypto.randomUUID(),
      literatureId,
      stageCode: 'KEY_CONTENT_READY',
      status: 'SUCCEEDED',
      lastRunId: null,
      detail: {
        stage_code: 'KEY_CONTENT_READY',
        key_content_ready: true,
        readiness_status: readinessStatus,
        artifact_id: artifact.record.id,
        checksum,
        generated: true,
        source: request.curation_source,
        diagnostics,
      },
      updatedAt: now,
    });

    if (existingArtifact?.checksum !== checksum) {
      await this.markStagesStale({
        literatureId,
        stages: ['CHUNKED', 'EMBEDDED', 'INDEXED'],
        reasonCode: 'KEY_CONTENT_DOSSIER_IMPORTED',
        reasonMessage: 'A curated key-content dossier was imported.',
      });
    }

    const existingDigest = (literature.keyContentDigest ?? '').trim();
    if (!existingDigest && importedPayload.display_digest.trim()) {
      await this.repository.updateLiterature({
        ...literature,
        keyContentDigest: importedPayload.display_digest.trim(),
        updatedAt: now,
      });
    }

    const state = await this.refreshPipelineState(literatureId);
    const stageStates = await this.repository.listPipelineStageStatesByLiteratureId(literatureId);
    return {
      literature_id: literatureId,
      artifact_id: artifact.record.id,
      readiness_status: readinessStatus,
      checksum,
      display_digest: importedPayload.display_digest,
      source: request.curation_source,
      diagnostics,
      state: this.toPipelineStateDTO(state, stageStates),
    };
  }

  async dryRunImportKeyContentDossier(
    literatureId: string,
    request: ImportLiteratureKeyContentDossierRequest,
  ): Promise<DryRunImportLiteratureKeyContentDossierResponse> {
    await this.ensurePipelineScaffold(literatureId);
    await this.assertKeyContentCurationPrerequisites(literatureId);
    await this.assertLiteratureExists(literatureId);
    const bundle = await this.loadLatestReadyFulltextBundle(literatureId);
    if (!bundle) {
      throw new AppError(409, 'INVALID_PAYLOAD', 'FULLTEXT_PREPROCESSED artifact is required before importing a key-content dossier.');
    }
    const publicationRevision = this.assertCuratedDossierPublicationMatches(bundle, request);
    const abstractProfile = await this.repository.findAbstractProfileByLiteratureId(literatureId);
    const validationContext = this.buildCurationValidationContext(bundle, abstractProfile?.id ?? null);
    const repairedDossier = this.repairCuratedDossierSourceRefs(request.dossier, validationContext);
    const validationIssues = this.validateCuratedDossier(repairedDossier.dossier, validationContext);
    const importedAt = new Date().toISOString();
    const importedPayload = this.buildImportedDossierPayload(
      { ...request, dossier: repairedDossier.dossier },
      bundle.document,
      publicationRevision,
      importedAt,
      repairedDossier.diagnostics,
    );
    const checksum = validationIssues.length === 0
      ? sha256Text(stableStringify(importedPayload))
      : null;
    const existingArtifact = await this.repository.findPipelineArtifact(literatureId, 'KEY_CONTENT_READY', 'KEY_CONTENT_DOSSIER');
    return {
      literature_id: literatureId,
      valid: validationIssues.length === 0,
      readiness_status: repairedDossier.dossier.readiness_status,
      checksum,
      display_digest: repairedDossier.dossier.display_digest,
      source: request.curation_source,
      issues: validationIssues,
      diagnostics: importedPayload.quality_report.extraction_diagnostics,
      repaired_source_ref_count: repairedDossier.diagnostics.filter((item) =>
        item.code === 'KEY_CONTENT_SOURCE_REF_REPAIRED').length,
      would_mark_downstream_stale: Boolean(checksum && existingArtifact?.checksum !== checksum),
    };
  }

  async listContentProcessingRuns(literatureId: string, limit?: number): Promise<ListLiteratureContentProcessingRunsResponse> {
    await this.assertLiteratureExists(literatureId);
    const runs = await this.repository.listPipelineRunsByLiteratureId(literatureId, limit);
    return {
      literature_id: literatureId,
      items: await Promise.all(runs.map(async (run) => {
        const steps = await this.repository.listPipelineRunStepsByRunId(run.id);
        return this.toPipelineRunDTO(run, steps);
      })),
    };
  }

  async refreshPipelineStatesByLiteratureIds(
    literatureIds: string[],
    preloaded?: {
      literaturesById?: Map<string, LiteratureRecord>;
      stageStatesByLiterature?: Map<string, LiteraturePipelineStageStateRecord[]>;
      sourcesByLiterature?: Map<string, LiteratureSourceRecord[]>;
    },
  ): Promise<Map<string, LiteraturePipelineStateRecord>> {
    const uniqueIds = [...new Set(literatureIds)];
    if (uniqueIds.length === 0) {
      return new Map();
    }

    const existingStates = await this.repository.listPipelineStatesByLiteratureIds(uniqueIds);
    const stateByLiteratureId = new Map(existingStates.map((record) => [record.literatureId, record]));

    const missingLiteratureIds = uniqueIds.filter((literatureId) => !stateByLiteratureId.has(literatureId));
    if (missingLiteratureIds.length > 0) {
      // T-158 Phase 3 & R37-P2-3: read-only GET /literature/overview & /catalog synthesize missing
      // states in memory (zero DB writes) using batched bulk reads for literatures, stages, and sources.
      const uncachedLitIds = preloaded?.literaturesById
        ? missingLiteratureIds.filter((id) => !preloaded.literaturesById!.has(id))
        : missingLiteratureIds;
      const [fetchedLits, fetchedStages, fetchedSources] = await Promise.all([
        uncachedLitIds.length > 0
          ? this.repository.listLiteraturesByIds(uncachedLitIds)
          : Promise.resolve([]),
        preloaded?.stageStatesByLiterature
          ? Promise.resolve([])
          : this.repository.listPipelineStageStatesByLiteratureIds(missingLiteratureIds),
        preloaded?.sourcesByLiterature
          ? Promise.resolve([])
          : this.repository.listSourcesByLiteratureIds(missingLiteratureIds),
      ]);

      const literaturesById = new Map(preloaded?.literaturesById ?? []);
      for (const lit of fetchedLits) {
        literaturesById.set(lit.id, lit);
      }
      const stagesByLiterature = preloaded?.stageStatesByLiterature ?? (() => {
        const map = new Map<string, LiteraturePipelineStageStateRecord[]>();
        for (const stage of fetchedStages) {
          const rows = map.get(stage.literatureId) ?? [];
          rows.push(stage);
          map.set(stage.literatureId, rows);
        }
        return map;
      })();
      const sourcesByLiterature = preloaded?.sourcesByLiterature ?? (() => {
        const map = new Map<string, LiteratureSourceRecord[]>();
        for (const source of fetchedSources) {
          const rows = map.get(source.literatureId) ?? [];
          rows.push(source);
          map.set(source.literatureId, rows);
        }
        return map;
      })();

      const virtualStates = await Promise.all(
        missingLiteratureIds.map(async (literatureId) => {
          const literature = literaturesById.get(literatureId);
          if (!literature) {
            return null;
          }
          const stageStates = stagesByLiterature.get(literatureId) ?? [];
          const sources = sourcesByLiterature.get(literatureId) ?? [];
          return this.computeVirtualPipelineState(literature, stageStates, sources);
        }),
      );

      for (const record of virtualStates) {
        if (record) {
          stateByLiteratureId.set(record.literatureId, record);
        }
      }
    }

    return stateByLiteratureId;
  }

  private async computeVirtualPipelineState(
    literature: LiteratureRecord,
    stageStates: LiteraturePipelineStageStateRecord[],
    preloadedSources?: LiteratureSourceRecord[],
  ): Promise<LiteraturePipelineStateRecord> {
    const [sources, citationProfile, abstractProfile, keyContentArtifact] = await Promise.all([
      preloadedSources !== undefined
        ? Promise.resolve(preloadedSources)
        : this.repository.listSourcesByLiteratureId(literature.id),
      this.repository.findCitationProfileByLiteratureId(literature.id),
      this.repository.findAbstractProfileByLiteratureId(literature.id),
      this.repository.findPipelineArtifact(literature.id, 'KEY_CONTENT_READY', 'KEY_CONTENT_DOSSIER'),
    ]);
    const keyContentStageStatus =
      stageStates.find((stage) => stage.stageCode === 'KEY_CONTENT_READY')?.status ?? 'NOT_STARTED';
    const keyContentReady = Boolean(
      keyContentArtifact && this.isArtifactPresentStatus(keyContentStageStatus),
    );
    const abstractReady = abstractProfile
      ? await this.abstractReadinessService.isProfileFreshForActiveSources(literature.id, abstractProfile)
      : false;
    const signals = this.deriveSignals(
      literature,
      sources.map((source) => source.sourceUrl),
      {
        citationComplete: citationProfile?.citationComplete ?? false,
        abstractReady,
      },
    );
    return {
      id: `virtual_${literature.id}`,
      literatureId: literature.id,
      citationComplete: signals.citationComplete,
      abstractReady: signals.abstractReady,
      keyContentReady,
      dedupStatus: 'unknown',
      updatedAt: literature.updatedAt,
    };
  }

  private materializeVirtualStageStates(
    literatureId: string,
    persistedStages: LiteraturePipelineStageStateRecord[],
  ): LiteraturePipelineStageStateRecord[] {
    const stageMap = new Map(persistedStages.map((stage) => [stage.stageCode, stage]));
    const now = new Date().toISOString();
    const result: LiteraturePipelineStageStateRecord[] = [...persistedStages];
    for (const stageCode of PIPELINE_STAGE_CODES) {
      if (!stageMap.has(stageCode)) {
        result.push({
          id: `virtual_${literatureId}_${stageCode}`,
          literatureId,
          stageCode,
          status: 'NOT_STARTED',
          lastRunId: null,
          detail: {},
          updatedAt: now,
        });
      }
    }
    return result;
  }

  private async assertKeyContentCurationPrerequisites(literatureId: string): Promise<void> {
    // R11-P2-1: Refuse curation when ABSTRACT_READY or FULLTEXT_PREPROCESSED is STALE/unverified
    // (e.g., after migration invalidated legacy fulltext or after a new PDF was reattached).
    const stageStates = await this.repository.listPipelineStageStatesByLiteratureId(literatureId);
    const abstractStatus = stageStates.find((stage) => stage.stageCode === 'ABSTRACT_READY')?.status ?? 'NOT_STARTED';
    const fulltextStatus = stageStates.find((stage) => stage.stageCode === 'FULLTEXT_PREPROCESSED')?.status ?? 'NOT_STARTED';
    if (abstractStatus !== 'SUCCEEDED') {
      throw new AppError(409, 'INVALID_PAYLOAD', 'ABSTRACT_READY stage must be SUCCEEDED (not stale) before key-content curation.');
    }
    if (fulltextStatus !== 'SUCCEEDED') {
      throw new AppError(409, 'INVALID_PAYLOAD', 'FULLTEXT_PREPROCESSED stage must be SUCCEEDED (not stale) before key-content curation.');
    }
  }

  private async loadLatestReadyFulltextBundle(literatureId: string): Promise<KeyContentCurationFulltextBundle | null> {
    // R11-P2-1: Require the extracted document to match the authoritative current raw_fulltext
    // asset generation (asset id, registrationSeq, checksum) so legacy/superseded PDFs cannot be curated.
    const selected = await this.artifactRuntime.selectAuthoritativeRawFulltextAsset(literatureId);
    if (!selected.ok) {
      return null;
    }
    const documents = await this.repository.listFulltextDocumentsByLiteratureId(literatureId);
    const document = documents
      .filter(
        (item) =>
          item.status === 'READY'
          && fulltextDocumentMatchesAuthoritativeAsset(item, selected.asset),
      )
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
    if (!document) {
      return null;
    }
    const [sections, paragraphs, anchors] = await Promise.all([
      this.repository.listFulltextSectionsByDocumentId(document.id),
      this.repository.listFulltextParagraphsByDocumentId(document.id),
      this.repository.listFulltextAnchorsByDocumentId(document.id),
    ]);
    return { document, sections, paragraphs, anchors };
  }

  private buildCurationSourceRefs(
    abstractProfile: Awaited<ReturnType<LiteratureRepository['findAbstractProfileByLiteratureId']>>,
    bundle: KeyContentCurationFulltextBundle,
  ): Array<Record<string, unknown>> {
    const refs: Array<Record<string, unknown>> = [];
    if (abstractProfile) {
      refs.push({
        ref_type: 'abstract',
        ref_id: abstractProfile.id,
        checksum: abstractProfile.checksum,
      });
    }
    refs.push(...bundle.sections.map((section) => ({
      ref_type: 'section',
      ref_id: section.sectionId,
      title: section.title,
      checksum: section.checksum,
    })));
    refs.push(...bundle.paragraphs.map((paragraph) => ({
      ref_type: 'paragraph',
      ref_id: paragraph.paragraphId,
      section_id: paragraph.sectionId,
      checksum: paragraph.checksum,
    })));
    refs.push(...bundle.anchors.map((anchor) => ({
      ref_type: 'anchor',
      ref_id: anchor.anchorId,
      anchor_type: anchor.anchorType,
      label: anchor.label,
      checksum: anchor.checksum,
    })));
    return refs;
  }

  private buildCurationValidationContext(
    bundle: KeyContentCurationFulltextBundle,
    abstractProfileId: string | null,
  ): KeyContentCurationValidationContext {
    return {
      documentChecksum: bundle.document.normalizedTextChecksum,
      abstractProfileId,
      sectionIds: new Set(bundle.sections.map((section) => section.sectionId)),
      paragraphIds: new Set(bundle.paragraphs.map((paragraph) => paragraph.paragraphId)),
      anchorIds: new Set(bundle.anchors.map((anchor) => anchor.anchorId)),
      anchorLabels: new Map(
        bundle.anchors
          .map((anchor) => [this.normalizeSourceRefLabel(anchor.label), anchor.anchorId] as const)
          .filter(([label]) => label.length > 0),
      ),
    };
  }

  private repairCuratedDossierSourceRefs(
    dossier: LiteratureKeyContentDossierPayload,
    context: KeyContentCurationValidationContext,
  ): {
    dossier: LiteratureKeyContentDossierPayload;
    diagnostics: Record<string, unknown>[];
  } {
    const diagnostics: Record<string, unknown>[] = [];
    const categories = Object.fromEntries(LITERATURE_KEY_CONTENT_CATEGORY_KEYS.map((category) => {
      const rows = dossier.categories[category].map((row) => ({
        ...row,
        source_refs: row.source_refs.map((ref) => {
          const repaired = this.repairCuratedSourceRef(ref, context);
          if (repaired.repaired) {
            diagnostics.push({
              code: 'KEY_CONTENT_SOURCE_REF_REPAIRED',
              severity: 'info',
              message: 'Repaired curated key-content source_ref to the active fulltext source-ref inventory.',
              category,
              item_id: row.id,
              repair_strategy: repaired.strategy,
              from: {
                ref_type: ref.ref_type,
                ref_id: ref.ref_id,
              },
              to: {
                ref_type: repaired.ref.ref_type,
                ref_id: repaired.ref.ref_id,
              },
            });
          }
          return repaired.ref;
        }),
      }));
      return [category, rows];
    })) as LiteratureKeyContentDossierPayload['categories'];

    return {
      dossier: {
        ...dossier,
        categories,
      },
      diagnostics,
    };
  }

  private repairCuratedSourceRef(
    ref: LiteratureKeyContentSourceRef,
    context: KeyContentCurationValidationContext,
  ): RepairedKeyContentSourceRef {
    const typedIdCandidate = this.refIdFromTypedField(ref);
    if (typedIdCandidate) {
      const repaired = this.normalizeCuratedSourceRefCandidate(
        ref,
        typedIdCandidate.refType,
        typedIdCandidate.refId,
        context,
        `${typedIdCandidate.refType}_id_field`,
      );
      if (repaired) {
        return repaired;
      }
    }

    const prefixed = this.parseSourceRefPrefixedId(ref.ref_id);
    if (prefixed) {
      const repaired = this.normalizeCuratedSourceRefCandidate(
        ref,
        prefixed.refType,
        prefixed.refId,
        context,
        'prefixed_ref_id',
      );
      if (repaired) {
        return repaired;
      }
    }

    const exact = this.normalizeCuratedSourceRefCandidate(ref, ref.ref_type, ref.ref_id, context, 'exact');
    if (exact) {
      return exact;
    }

    if (ref.ref_type === 'anchor') {
      const anchorId = context.anchorLabels.get(this.normalizeSourceRefLabel(ref.ref_id));
      if (anchorId) {
        return {
          ref: {
            ...ref,
            ref_type: 'anchor',
            ref_id: anchorId,
            anchor_id: anchorId,
          },
          repaired: true,
          strategy: 'anchor_label',
        };
      }
    }

    if (ref.ref_type === 'abstract' && context.abstractProfileId && ref.ref_id === 'abstract') {
      return {
        ref: {
          ...ref,
          ref_type: 'abstract',
          ref_id: context.abstractProfileId,
        },
        repaired: true,
        strategy: 'abstract_alias',
      };
    }

    return { ref, repaired: false, strategy: null };
  }

  private normalizeCuratedSourceRefCandidate(
    original: LiteratureKeyContentSourceRef,
    refType: LiteratureKeyContentSourceRef['ref_type'],
    refId: string,
    context: KeyContentCurationValidationContext,
    strategy: string,
  ): RepairedKeyContentSourceRef | null {
    const normalizedId = refId.trim();
    if (!normalizedId) {
      return null;
    }

    const candidate: LiteratureKeyContentSourceRef = {
      ...original,
      ref_type: refType,
      ref_id: normalizedId,
    };
    if (refType === 'section') {
      candidate.section_id = normalizedId;
    } else if (refType === 'paragraph') {
      candidate.paragraph_id = normalizedId;
    } else if (refType === 'anchor') {
      candidate.anchor_id = normalizedId;
    }

    if (!this.isResolvableKeyContentSourceRef(candidate, context)) {
      return null;
    }

    return {
      ref: candidate,
      repaired: candidate.ref_type !== original.ref_type || candidate.ref_id !== original.ref_id,
      strategy,
    };
  }

  private refIdFromTypedField(
    ref: LiteratureKeyContentSourceRef,
  ): { refType: LiteratureKeyContentSourceRef['ref_type']; refId: string } | null {
    if (ref.paragraph_id?.trim()) {
      return { refType: 'paragraph', refId: ref.paragraph_id.trim() };
    }
    if (ref.section_id?.trim()) {
      return { refType: 'section', refId: ref.section_id.trim() };
    }
    if (ref.anchor_id?.trim()) {
      return { refType: 'anchor', refId: ref.anchor_id.trim() };
    }
    return null;
  }

  private parseSourceRefPrefixedId(
    value: string,
  ): { refType: LiteratureKeyContentSourceRef['ref_type']; refId: string } | null {
    const trimmed = value.trim();
    for (const refType of ['abstract', 'section', 'paragraph', 'anchor', 'manual'] satisfies Array<LiteratureKeyContentSourceRef['ref_type']>) {
      const prefix = `${refType}:`;
      if (trimmed.startsWith(prefix)) {
        const refId = trimmed.slice(prefix.length).split(':')[0]?.trim() ?? '';
        return refId ? { refType, refId } : null;
      }
    }
    return null;
  }

  private normalizeSourceRefLabel(value: string | null): string {
    return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  }

  private validateCuratedDossier(
    dossier: LiteratureKeyContentDossierPayload,
    context: KeyContentCurationValidationContext,
  ): string[] {
    const issues: string[] = [];
    if (dossier.schema_version !== 'key_content.v1') {
      issues.push('schema_version must be key_content.v1.');
    }
    if (dossier.extraction_profile !== 'paper_semantic_dossier.v1') {
      issues.push('extraction_profile must be paper_semantic_dossier.v1.');
    }
    if (dossier.readiness_status === 'FAILED') {
      issues.push('readiness_status must be READY or PARTIAL_READY.');
    }
    const inputChecksum = this.readString(dossier.input_refs.fulltext_checksum)
      ?? this.readString(dossier.input_refs.normalized_text_checksum);
    if (inputChecksum && inputChecksum !== context.documentChecksum) {
      issues.push('input_refs.fulltext_checksum does not match the active FULLTEXT_PREPROCESSED document.');
    }
    if (dossier.quality_report.blockers.length > 0) {
      issues.push('quality_report.blockers must be empty for import.');
    }

    for (const category of LITERATURE_KEY_CONTENT_CATEGORY_KEYS) {
      const rows = dossier.categories[category];
      if (!Array.isArray(rows)) {
        issues.push(`categories.${category} must be an array.`);
        continue;
      }
      for (const row of rows) {
        if (!row.statement.trim()) {
          issues.push(`categories.${category}.${row.id || '<missing-id>'} has an empty statement.`);
        }
        if (row.provenance !== 'model_generated' && row.provenance !== 'user_edited') {
          issues.push(
            `categories.${category}.${row.id || '<missing-id>'}.provenance must be item-level "model_generated" or "user_edited"; use request.curation_source for codex_curated/manual_curated.`,
          );
        }
        if (!Array.isArray(row.source_refs) || row.source_refs.length === 0) {
          issues.push(`categories.${category}.${row.id} must include at least one source_ref.`);
          continue;
        }
        for (const ref of row.source_refs) {
          if (!this.isResolvableKeyContentSourceRef(ref, context)) {
            issues.push(`categories.${category}.${row.id} has unresolved source_ref ${ref.ref_type}:${ref.ref_id}.`);
          }
        }
      }
    }
    for (const coreCategory of ['research_problem', 'contributions', 'key_findings'] satisfies LiteratureKeyContentCategoryKey[]) {
      if (dossier.categories[coreCategory].length === 0) {
        issues.push(`categories.${coreCategory} must not be empty.`);
      }
    }
    return [...new Set(issues)];
  }

  private isResolvableKeyContentSourceRef(
    ref: LiteratureKeyContentSourceRef,
    context: {
      abstractProfileId: string | null;
      sectionIds: Set<string>;
      paragraphIds: Set<string>;
      anchorIds: Set<string>;
    },
  ): boolean {
    if (ref.ref_type === 'abstract') {
      return Boolean(context.abstractProfileId && ref.ref_id === context.abstractProfileId);
    }
    if (ref.ref_type === 'section') {
      return context.sectionIds.has(ref.ref_id);
    }
    if (ref.ref_type === 'paragraph') {
      return context.paragraphIds.has(ref.ref_id);
    }
    if (ref.ref_type === 'anchor') {
      return context.anchorIds.has(ref.ref_id);
    }
    return ref.ref_type === 'manual' && ref.ref_id.trim().length > 0;
  }

  private computeFulltextPublicationRevision(bundle: KeyContentCurationFulltextBundle): string {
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

  private assertCuratedDossierPublicationMatches(
    bundle: KeyContentCurationFulltextBundle,
    request: ImportLiteratureKeyContentDossierRequest,
  ): string {
    const activeRevision = this.computeFulltextPublicationRevision(bundle);
    const expectedRevision = this.readString(request.expected_publication_revision);
    if (!expectedRevision || expectedRevision !== activeRevision) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        'Curated key-content dossier expected_publication_revision does not match the active FULLTEXT_PREPROCESSED publication; re-export the curation bundle before importing.',
        {
          reason_code: 'FULLTEXT_PUBLICATION_REVISION_MISMATCH',
          expected_publication_revision: expectedRevision,
          active_publication_revision: activeRevision,
        },
      );
    }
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
    const activeSourceAssetId =
      typeof genEntry?.source_asset_id === 'string'
        ? genEntry.source_asset_id
        : bundle.document.sourceAssetId;
    const activeRegSeq =
      typeof genEntry?.registration_seq === 'string' ? genEntry.registration_seq : null;
    const activeAssetChecksum =
      typeof genEntry?.checksum === 'string' ? genEntry.checksum : null;
    const inputRefs = this.readRecord(request.dossier.input_refs) ?? {};
    const submittedPubRev = this.readString(inputRefs.fulltext_publication_revision);
    const submittedDocId = this.readString(inputRefs.fulltext_document_id);
    const submittedAssetId = this.readString(inputRefs.source_asset_id);
    const submittedRegSeq = this.readString(inputRefs.source_registration_seq);
    const submittedAssetChecksum = this.readString(inputRefs.source_asset_checksum);
    if (
      (submittedPubRev && submittedPubRev !== activeRevision)
      || (submittedDocId && submittedDocId !== bundle.document.id)
      || (submittedAssetId && submittedAssetId !== activeSourceAssetId)
      || (submittedRegSeq && submittedRegSeq !== activeRegSeq)
      || (submittedAssetChecksum && submittedAssetChecksum !== activeAssetChecksum)
    ) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        'Submitted dossier input_refs provenance conflicts with the active FULLTEXT_PREPROCESSED publication; re-export the curation bundle before importing.',
        {
          reason_code: 'FULLTEXT_PUBLICATION_REVISION_MISMATCH',
          expected_publication_revision: expectedRevision,
          active_publication_revision: activeRevision,
        },
      );
    }
    return activeRevision;
  }

  private buildImportedDossierPayload(
    request: ImportLiteratureKeyContentDossierRequest,
    document: {
      id: string;
      sourceAssetId: string;
      normalizedTextChecksum: string;
      diagnostics?: Record<string, unknown>[];
    },
    publicationRevision: string,
    importedAt: string,
    repairDiagnostics: Record<string, unknown>[] = [],
  ): LiteratureKeyContentDossierPayload {
    const genEntry = Array.isArray(document.diagnostics)
      ? document.diagnostics.find(
          (entry): entry is Record<string, unknown> =>
            Boolean(entry && typeof entry === 'object' && (entry as Record<string, unknown>).code === 'SOURCE_ASSET_GENERATION'),
        )
      : undefined;
    const existingDiagnostics = request.dossier.quality_report.extraction_diagnostics.filter((item) => {
      const row = item && typeof item === 'object' && !Array.isArray(item) ? item as Record<string, unknown> : {};
      const code = this.readString(row.code);
      return code !== 'KEY_CONTENT_CURATED_IMPORT' && code !== 'KEY_CONTENT_LLM_TELEMETRY';
    });
    const diagnostics = [
      ...existingDiagnostics,
      ...repairDiagnostics,
      {
        code: 'KEY_CONTENT_CURATED_IMPORT',
        severity: 'info',
        message: `Imported curated key-content dossier from ${request.curation_source}.`,
        curation_source: request.curation_source,
        curator: request.curator ?? null,
        imported_at: importedAt,
      },
      {
        code: 'KEY_CONTENT_LLM_TELEMETRY',
        severity: 'info',
        message: 'LLM calls=0, retries=0, elapsed_ms=0.',
        request_count: 0,
        retry_count: 0,
        timeout_count: 0,
        rate_limit_count: 0,
        elapsed_ms_total: 0,
        prompt_templates: ['curated-import@none'],
      },
    ];
    return {
      ...request.dossier,
      input_refs: {
        ...request.dossier.input_refs,
        fulltext_document_id: document.id,
        fulltext_checksum: document.normalizedTextChecksum,
        fulltext_publication_revision: publicationRevision,
        source_asset_id:
          typeof genEntry?.source_asset_id === 'string' ? genEntry.source_asset_id : document.sourceAssetId,
        source_registration_seq:
          typeof genEntry?.registration_seq === 'string' ? genEntry.registration_seq : null,
        source_asset_checksum:
          typeof genEntry?.checksum === 'string' ? genEntry.checksum : null,
        curation_source: request.curation_source,
        curator: request.curator ?? null,
        imported_at: importedAt,
        external_model_calls: 0,
      },
      quality_report: {
        ...request.dossier.quality_report,
        extraction_diagnostics: diagnostics,
      },
    };
  }

  resolveOverviewStatus(input: OverviewStatusResolverInput) {
    return this.overviewStatusResolver.resolve(input);
  }

  buildPipelineStateDTO(
    stateRecord: LiteraturePipelineStateRecord,
    stageStates: LiteraturePipelineStageStateRecord[],
  ): LiteratureContentProcessingStateDTO {
    return this.toPipelineStateDTO(stateRecord, stageStates);
  }

  buildStageStatusMap(stageStates: LiteraturePipelineStageStateRecord[]): LiteratureContentProcessingStageStatusMap {
    const map = Object.fromEntries(
      PIPELINE_STAGE_CODES.map((stageCode) => [stageCode, 'NOT_STARTED' as LiteratureContentProcessingStageStatus]),
    ) as LiteratureContentProcessingStageStatusMap;

    for (const stageState of stageStates) {
      map[stageState.stageCode] = stageState.status;
    }

    return map;
  }

  buildOverviewPipelineActions(input: {
    topicScopeStatus: TopicScopeStatus | null;
    rightsClass: RightsClass;
    assetRightsClass?: RightsClass | null;
    pipelineState: LiteratureContentProcessingStateDTO;
    stageStatusMap: LiteratureContentProcessingStageStatusMap;
  }): LiteratureContentProcessingActionSet {
    const hasInFlight = (stageCodes: LiteratureContentProcessingStageCode[]) =>
      stageCodes.some((stageCode) => {
        const status = input.stageStatusMap[stageCode];
        return status === 'PENDING' || status === 'RUNNING';
      });

    const resolveRightsGate = ():
      | { ok: true }
      | { ok: false; reasonCode: Extract<LiteratureContentProcessingActionReasonCode, 'RIGHTS_RESTRICTED' | 'USER_AUTH_DISABLED'> } => {
      const gate = this.checkDeepStageRights(input.rightsClass, input.assetRightsClass ?? null);
      return gate.ok ? { ok: true } : { ok: false, reasonCode: gate.reasonCode };
    };

    const toAvailability = (
      actionCode: LiteratureContentProcessingActionSet['process_content']['action_code'],
      requestedStages: LiteratureContentProcessingStageCode[],
      options: {
        requiresScope?: boolean;
        requiresRightsGate?: boolean;
        prerequisite?: boolean;
        alreadyReady?: boolean;
        alwaysEnabled?: boolean;
      },
    ) => {
      if (options.alwaysEnabled) {
        return {
          ...this.buildActionAvailability(actionCode, requestedStages, 'READY'),
          reason_message: '存在失败、阻塞或过期阶段，可查看阶段原因。',
        };
      }

      if (options.requiresScope !== false && input.topicScopeStatus === 'excluded') {
        return this.buildActionAvailability(actionCode, requestedStages, 'EXCLUDED_BY_SCOPE');
      }

      if (hasInFlight(requestedStages)) {
        return this.buildActionAvailability(actionCode, requestedStages, 'RUN_IN_FLIGHT');
      }

      if (options.requiresRightsGate) {
        const rightsGate = resolveRightsGate();
        if (!rightsGate.ok) {
          return this.buildActionAvailability(actionCode, requestedStages, rightsGate.reasonCode);
        }
      }

      if (options.alreadyReady) {
        return this.buildActionAvailability(actionCode, requestedStages, 'STAGE_ALREADY_READY');
      }

      if (options.prerequisite === false) {
        return this.buildActionAvailability(actionCode, requestedStages, 'PREREQUISITE_NOT_READY');
      }

      return this.buildActionAvailability(actionCode, requestedStages, 'READY');
    };

    const processContentStages: LiteratureContentProcessingStageCode[] = [
      'CITATION_NORMALIZED',
      'ABSTRACT_READY',
      'FULLTEXT_PREPROCESSED',
      'KEY_CONTENT_READY',
    ];
    const processToRetrievableStages: LiteratureContentProcessingStageCode[] = [...PIPELINE_STAGE_CODES];
    const failedOrStaleStages = PIPELINE_STAGE_CODES.filter((stageCode) => {
      const status = input.stageStatusMap[stageCode];
      return status === 'FAILED' || status === 'BLOCKED' || status === 'STALE';
    });
    const hasReasonToView = PIPELINE_STAGE_CODES.some((stageCode) => {
      const status = input.stageStatusMap[stageCode];
      return status === 'FAILED' || status === 'BLOCKED' || status === 'STALE' || status === 'SKIPPED';
    });
    const allStagesSucceeded = (stageCodes: LiteratureContentProcessingStageCode[]) =>
      stageCodes.every((stageCode) => input.stageStatusMap[stageCode] === 'SUCCEEDED');

    return {
      process_content: toAvailability('process_content', processContentStages, {
        requiresRightsGate: true,
        alreadyReady: allStagesSucceeded(processContentStages),
      }),
      process_to_retrievable: toAvailability('process_to_retrievable', processToRetrievableStages, {
        requiresRightsGate: true,
        alreadyReady: allStagesSucceeded(processToRetrievableStages),
      }),
      rebuild_index: toAvailability('rebuild_index', ['INDEXED'], {
        prerequisite: input.pipelineState.embedded,
        alreadyReady: allStagesSucceeded(['INDEXED']),
      }),
      reextract: toAvailability(
        'reextract',
        input.pipelineState.abstract_ready && input.stageStatusMap.ABSTRACT_READY === 'SUCCEEDED'
          ? ['FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY']
          : ['ABSTRACT_READY', 'FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY'],
        {
          requiresRightsGate: true,
          alreadyReady: false,
        },
      ),
      retry_failed: toAvailability('retry_failed', failedOrStaleStages, {
        requiresRightsGate: failedOrStaleStages.some((stageCode) => DEEP_PIPELINE_STAGES.includes(stageCode)),
        prerequisite: failedOrStaleStages.length > 0,
        alreadyReady: failedOrStaleStages.length === 0,
      }),
      view_reason: toAvailability('view_reason', [], {
        requiresScope: false,
        alwaysEnabled: hasReasonToView,
        alreadyReady: !hasReasonToView,
      }),
    };
  }

  private async executeStage(context: StageExecutionContext): Promise<StageExecutionResult> {
    const literature = await this.repository.findLiteratureById(context.literatureId);
    if (!literature) {
      return this.failedResult('LITERATURE_NOT_FOUND', `Literature ${context.literatureId} not found.`);
    }

    const state = await this.refreshPipelineState(context.literatureId);

    if (context.stageCode === 'CITATION_NORMALIZED') {
      const sources = await this.repository.listSourcesByLiteratureId(context.literatureId);
      const profile = await this.citationNormalizationService.normalizeAndPersist(literature, sources);
      await this.refreshPipelineState(context.literatureId);
      const profileRef = {
        citation_profile_id: profile.id,
        normalized_doi: profile.normalizedDoi,
        normalized_arxiv_id: profile.normalizedArxivId,
        normalized_title: profile.normalizedTitle,
        normalized_authors: profile.normalizedAuthors,
        parsed_year: profile.parsedYear,
        normalized_source_url: profile.normalizedSourceUrl,
        title_authors_year_hash: profile.titleAuthorsYearHash,
        citation_complete: profile.citationComplete,
        incomplete_reason_codes: profile.incompleteReasonCodes,
        source_refs: profile.sourceRefs,
        input_checksum: profile.inputChecksum,
        confidence: profile.confidence,
      };
      return {
        status: 'SUCCEEDED',
        detail: {
          stage_code: context.stageCode,
          ...profileRef,
        },
        outputRef: profileRef,
      };
    }

    if (context.stageCode === 'ABSTRACT_READY') {
      const sources = await this.repository.listSourcesByLiteratureId(context.literatureId);
      let profile = await this.abstractReadinessService.resolveAndPersist(literature, sources);
      // R38-P2-4: Preserve actionable PDF integrity/access errors when the abstract fallback
      // fails so callers see e.g. FULLTEXT_SOURCE_CHECKSUM_MISMATCH instead of ABSTRACT_SOURCE_MISSING.
      let fallbackFulltextFailure: {
        reasonCode: string;
        reasonMessage: string;
        diagnostics?: Record<string, unknown>[];
      } | null = null;
      if (
        !this.abstractReadinessService.isReady(profile)
        && context.requestedStages.includes('FULLTEXT_PREPROCESSED')
      ) {
        const assetBefore = await this.artifactRuntime.selectAuthoritativeRawFulltextAsset(context.literatureId);
        const fallbackRightsGate = this.checkDeepStageRights(
          literature.rightsClass,
          assetBefore.ok ? assetBefore.asset.rightsClass : null,
        );
        if (!assetBefore.ok && assetBefore.reasonCode === 'LEGACY_SOURCE_ORDER_UNVERIFIED') {
          fallbackFulltextFailure = {
            reasonCode: assetBefore.reasonCode,
            reasonMessage: assetBefore.reasonMessage,
          };
        } else if (assetBefore.ok && fallbackRightsGate.ok) {
          const cacheKey = `${context.runId}:${context.literatureId}`;
          const preprocessed = await this.artifactRuntime.ensureFulltextPreprocessed(literature, {
            expectedAssetGeneration: {
              assetId: assetBefore.asset.id,
              registrationSeq: assetBefore.asset.registrationSeq ?? null,
              checksum: assetBefore.asset.checksum,
            },
            rightsCheck: (recordRights, assetRights) =>
              this.checkDeepStageRights(recordRights, assetRights),
          });
          const assetAfter = await this.artifactRuntime.selectAuthoritativeRawFulltextAsset(context.literatureId);
          // R6-P2-2: Bind the cached preprocessing result strictly to the authoritative asset's
          // (id, registrationSeq, checksum) generation so replacing the PDF invalidates the cache.
          if (
            preprocessed.ready
            && assetBefore.ok
            && assetAfter.ok
            && assetBefore.asset.id === assetAfter.asset.id
            && (assetBefore.asset.registrationSeq ?? null) === (assetAfter.asset.registrationSeq ?? null)
            && (assetBefore.asset.checksum ?? null) === (assetAfter.asset.checksum ?? null)
            && preprocessed.sourceAssetId === assetAfter.asset.id
          ) {
            this.inRunPreprocessedCache.set(cacheKey, {
              assetId: assetAfter.asset.id,
              registrationSeq: assetAfter.asset.registrationSeq ?? null,
              checksum: assetAfter.asset.checksum ?? null,
              preprocessed,
            });
            profile = await this.abstractReadinessService.resolveAndPersist(literature, sources);
          } else if (!preprocessed.ready) {
            if (preprocessed.reasonCode === 'N7_PROTECTED_PATH_ACCESS_DENIED') {
              return this.failedResult(preprocessed.reasonCode, preprocessed.reasonMessage);
            }
            if (
              preprocessed.reasonCode === 'FULLTEXT_SOURCE_CHECKSUM_MISMATCH'
              || preprocessed.reasonCode === 'FULLTEXT_SOURCE_SUPERSEDED'
              || preprocessed.reasonCode === 'LEGACY_SOURCE_ORDER_UNVERIFIED'
              || preprocessed.reasonCode === 'FULLTEXT_SOURCE_MISSING'
              || preprocessed.reasonCode === 'FULLTEXT_FILE_MISSING'
              || preprocessed.reasonCode === 'FULLTEXT_ASSET_UNREADABLE'
            ) {
              fallbackFulltextFailure = {
                reasonCode: preprocessed.reasonCode,
                reasonMessage: preprocessed.reasonMessage,
                diagnostics: preprocessed.diagnostics,
              };
            }
          }
        }
      }
      await this.refreshPipelineState(context.literatureId);
      const profileRef = {
        abstract_profile_id: profile.id,
        abstract_ready: this.abstractReadinessService.isReady(profile),
        generated: profile.generated,
        source: profile.abstractSource,
        source_ref: profile.sourceRef,
        checksum: profile.checksum,
        language: profile.language,
        confidence: profile.confidence,
        reason_codes: profile.reasonCodes,
      };
      if (!this.abstractReadinessService.isReady(profile)) {
        const reasonCode = fallbackFulltextFailure?.reasonCode ?? 'ABSTRACT_SOURCE_MISSING';
        const reasonMessage =
          fallbackFulltextFailure?.reasonMessage
          ?? 'A trusted abstract source is required before ABSTRACT_READY can complete.';
        return {
          status: 'BLOCKED',
          detail: {
            stage_code: context.stageCode,
            reason_code: reasonCode,
            reason_message: reasonMessage,
            ...(fallbackFulltextFailure?.diagnostics
              ? { fallback_diagnostics: fallbackFulltextFailure.diagnostics }
              : {}),
            ...profileRef,
          },
          outputRef: profileRef,
          errorCode: reasonCode,
          errorMessage: reasonMessage,
        };
      }
      return {
        status: 'SUCCEEDED',
        detail: {
          stage_code: context.stageCode,
          ...profileRef,
        },
        outputRef: profileRef,
      };
    }

    if (DEEP_PIPELINE_STAGES.includes(context.stageCode)) {
      const liveAsset = await this.artifactRuntime.selectAuthoritativeRawFulltextAsset(context.literatureId);
      const rightsGate = this.checkDeepStageRights(
        literature.rightsClass,
        liveAsset.ok ? liveAsset.asset.rightsClass : null,
      );
      if (!rightsGate.ok) {
        return this.blockedResult(context.stageCode, rightsGate.reasonCode, rightsGate.reasonMessage);
      }
    }

    if (context.stageCode === 'FULLTEXT_PREPROCESSED') {
      if (!state.abstractReady || !(await this.isStageUsable(context.literatureId, 'ABSTRACT_READY'))) {
        return this.blockedResult(context.stageCode, 'PREREQUISITE_NOT_READY', 'ABSTRACT_READY stage is required first.');
      }
      const cacheKey = `${context.runId}:${context.literatureId}`;
      const cachedEntry = this.inRunPreprocessedCache.get(cacheKey);
      this.inRunPreprocessedCache.delete(cacheKey);
      // R6-P2-2: Fence cached preprocessing against mid-run PDF replacement by checking live
      // authoritative raw_fulltext asset (id, registrationSeq, checksum) BEFORE reusing cache AND before publishing!
      const liveBefore = await this.artifactRuntime.selectAuthoritativeRawFulltextAsset(context.literatureId);
      if (liveBefore.ok) {
        const liveBeforeRights = this.checkDeepStageRights(
          literature.rightsClass,
          liveBefore.asset.rightsClass,
        );
        if (!liveBeforeRights.ok) {
          return this.blockedResult(
            context.stageCode,
            liveBeforeRights.reasonCode,
            liveBeforeRights.reasonMessage,
          );
        }
      }
      const cacheMatchesLive =
        cachedEntry != null
        && cachedEntry.preprocessed.ready
        && liveBefore.ok
        && cachedEntry.assetId === liveBefore.asset.id
        && cachedEntry.registrationSeq === (liveBefore.asset.registrationSeq ?? null)
        && cachedEntry.checksum === (liveBefore.asset.checksum ?? null);
      const preprocessed = cacheMatchesLive
        ? cachedEntry.preprocessed
        : await this.artifactRuntime.ensureFulltextPreprocessed(literature, {
            expectedAssetGeneration: liveBefore.ok
              ? {
                  assetId: liveBefore.asset.id,
                  registrationSeq: liveBefore.asset.registrationSeq ?? null,
                  checksum: liveBefore.asset.checksum,
                }
              : undefined,
            rightsCheck: (recordRights, assetRights) =>
              this.checkDeepStageRights(recordRights, assetRights),
            stageRunId: context.runId,
          });
      if (!preprocessed.ready) {
        return this.blockedResult(
          context.stageCode,
          preprocessed.reasonCode,
          preprocessed.reasonMessage,
          preprocessed.diagnostics,
        );
      }
      if (!preprocessed.stageStateCommitted) {
        const liveAfter = await this.artifactRuntime.selectAuthoritativeRawFulltextAsset(context.literatureId);
        if (
          !liveAfter.ok
          || preprocessed.sourceAssetId !== liveAfter.asset.id
          || (liveBefore.ok
            && (liveBefore.asset.id !== liveAfter.asset.id
              || (liveBefore.asset.registrationSeq ?? null) !== (liveAfter.asset.registrationSeq ?? null)
              || (liveBefore.asset.checksum ?? null) !== (liveAfter.asset.checksum ?? null)))
        ) {
          return this.blockedResult(
            context.stageCode,
            'FULLTEXT_SOURCE_SUPERSEDED',
            'A newer raw fulltext asset was registered during preprocessing; rerun FULLTEXT_PREPROCESSED for the active PDF.',
          );
        }
      }
      // R21-P1-1: Deterministically refresh LiteratureAbstractProfile & inputFingerprint against
      // the newly parsed fulltext (preserving Priority 1 collection_metadata untouched while
      // promoting parsed_fulltext over user_entered) so downstream KEY_CONTENT_READY / extraction
      // checks see an up-to-date live inputFingerprint.
      const latestSources = await this.repository.listSourcesByLiteratureId(context.literatureId);
      await this.abstractReadinessService.resolveAndPersist(literature, latestSources);
      await this.refreshPipelineState(context.literatureId);
      return {
        status: 'SUCCEEDED',
        ...(preprocessed.stageStateCommitted
          ? { stageStateAlreadyCommitted: true }
          : liveBefore.ok
            ? {
                expectedContentAssetGeneration: {
                  assetId: liveBefore.asset.id,
                  registrationSeq: liveBefore.asset.registrationSeq ?? null,
                  checksum: liveBefore.asset.checksum,
                },
              }
            : {}),
        detail: {
          stage_code: context.stageCode,
          artifact_type: preprocessed.artifactType,
          text_length: preprocessed.textLength,
          document_id: preprocessed.documentId,
          source_asset_id: preprocessed.sourceAssetId,
          normalized_text_checksum: preprocessed.normalizedTextChecksum,
          section_count: preprocessed.sectionCount,
          paragraph_count: preprocessed.paragraphCount,
          anchor_count: preprocessed.anchorCount,
          diagnostics: preprocessed.diagnostics,
        },
        outputRef: {
          artifact_id: preprocessed.id,
          artifact_type: preprocessed.artifactType,
          document_id: preprocessed.documentId,
          source_asset_id: preprocessed.sourceAssetId,
          normalized_text_checksum: preprocessed.normalizedTextChecksum,
        },
      };
    }

    if (context.stageCode === 'KEY_CONTENT_READY') {
      if (!state.abstractReady || !(await this.isStageUsable(context.literatureId, 'ABSTRACT_READY'))) {
        return this.blockedResult(context.stageCode, 'PREREQUISITE_NOT_READY', 'ABSTRACT_READY stage is required first.');
      }
      if (!(await this.isStageUsable(context.literatureId, 'FULLTEXT_PREPROCESSED'))) {
        return this.blockedResult(context.stageCode, 'PREREQUISITE_NOT_READY', 'FULLTEXT_PREPROCESSED stage is required first.');
      }
      const preprocessed = await this.repository.findPipelineArtifact(
        context.literatureId,
        'FULLTEXT_PREPROCESSED',
        'PREPROCESSED_TEXT',
      );
      if (!preprocessed) {
        return this.blockedResult(context.stageCode, 'PREREQUISITE_NOT_READY', 'FULLTEXT_PREPROCESSED artifact is required first.');
      }
      const preprocessedChecksum = preprocessed.checksum ?? this.readString(preprocessed.payload.normalized_text_checksum);
      if (!preprocessedChecksum) {
        return this.blockedResult(context.stageCode, 'PREREQUISITE_NOT_READY', 'FULLTEXT_PREPROCESSED checksum is required first.');
      }
      // R30-P2-2: Honor a backfill-pinned extraction method and provider-call cap so global
      // settings changes while a stage is queued cannot trigger unbudgeted llm_gateway calls.
      const preferredMethod =
        context.keyContentDispatchGuard?.pinnedMethod
        ?? (await this.resolvePreferredKeyContentMethod());
      if (preferredMethod !== 'llm_gateway') {
        const rawAssetsBeforeKeyContent = (
          await this.repository.listContentAssetsByLiteratureId(context.literatureId)
        ).filter((asset) => asset.assetKind === 'raw_fulltext');
        const preprocessedSourceGen = await this.artifactRuntime.extractProcessedSourceGeneration(
          context.literatureId,
          preprocessed,
        );
        const curatedResult = await this.reuseCuratedKeyContentIfCurrent(
          context.literatureId,
          preprocessed,
          preprocessedChecksum,
          preprocessedSourceGen,
          rawAssetsBeforeKeyContent.length > 0,
          preferredMethod,
        );
        if (curatedResult) {
          return curatedResult;
        }
        return this.blockedResult(
          context.stageCode,
          'KEY_CONTENT_CURATION_REQUIRED',
          `Preferred KEY_CONTENT_READY method is ${preferredMethod}; import a curated key-content dossier before continuing.`,
          [{
            code: 'KEY_CONTENT_CURATION_REQUIRED',
            severity: 'blocker',
            preferred_key_content_method: preferredMethod,
            curation_bundle_route: `/literature/${context.literatureId}/content-processing/key-content-curation-bundle`,
            dossier_import_route: `/literature/${context.literatureId}/content-processing/key-content-dossier`,
          }],
        );
      }
      const digestResult = await this.artifactRuntime.ensureKeyContentReady(
        literature,
        context.keyContentDispatchGuard
          ? {
              ...(context.keyContentDispatchGuard.maxProviderCalls !== undefined
                ? { maxProviderCalls: context.keyContentDispatchGuard.maxProviderCalls }
                : {}),
              ...(context.keyContentDispatchGuard.enforceSingleAttempt
                ? { enforceSingleAttempt: true }
                : {}),
            }
          : undefined,
      );
      if (!digestResult.keyContentReady) {
        return this.blockedResult(
          context.stageCode,
          digestResult.reasonCode,
          digestResult.reasonMessage,
          digestResult.diagnostics,
        );
      }
      return {
        status: 'SUCCEEDED',
        detail: {
          stage_code: context.stageCode,
          key_content_ready: digestResult.keyContentReady,
          readiness_status: digestResult.readinessStatus,
          artifact_id: digestResult.artifactId,
          checksum: digestResult.checksum,
          generated: digestResult.generated,
          source: digestResult.source,
          diagnostics: digestResult.diagnostics,
        },
        outputRef: {
          artifact_id: digestResult.artifactId,
          artifact_type: 'KEY_CONTENT_DOSSIER',
          key_content_ready: digestResult.keyContentReady,
          readiness_status: digestResult.readinessStatus,
          checksum: digestResult.checksum,
          generated: digestResult.generated,
          source: digestResult.source,
        },
      };
    }

    if (context.stageCode === 'CHUNKED') {
      if (!(await this.isStageUsable(context.literatureId, 'KEY_CONTENT_READY'))) {
        return this.blockedResult(context.stageCode, 'PREREQUISITE_NOT_READY', 'KEY_CONTENT_READY stage is required first.');
      }
      const preprocessed = await this.repository.findPipelineArtifact(
        context.literatureId,
        'FULLTEXT_PREPROCESSED',
        'PREPROCESSED_TEXT',
      );
      if (!preprocessed) {
        return this.blockedResult(context.stageCode, 'PREREQUISITE_NOT_READY', 'FULLTEXT_PREPROCESSED artifact is required first.');
      }
      const preprocessedSourceGen = await this.artifactRuntime.extractProcessedSourceGeneration(
        context.literatureId,
        preprocessed,
      );
      // R21-P2-1: Require PREPROCESSED_TEXT to carry explicit pinned provenance matching the active
      // raw fulltext asset before building chunks (never infer from a mutable document row).
      const rawAssetsBeforeChunk = (await this.repository.listContentAssetsByLiteratureId(context.literatureId))
        .filter((asset) => asset.assetKind === 'raw_fulltext');
      if (rawAssetsBeforeChunk.length > 0) {
        const liveAsset = await this.artifactRuntime.selectAuthoritativeRawFulltextAsset(context.literatureId);
        if (
          !preprocessedSourceGen
          || !liveAsset.ok
          || liveAsset.asset.id !== preprocessedSourceGen.assetId
          || (liveAsset.asset.registrationSeq ?? null) !== preprocessedSourceGen.registrationSeq
          || liveAsset.asset.checksum !== preprocessedSourceGen.checksum
        ) {
          return this.blockedResult(
            context.stageCode,
            'FULLTEXT_SOURCE_SUPERSEDED',
            'PREPROCESSED_TEXT artifact is missing verified provenance for the active raw fulltext asset; rerun FULLTEXT_PREPROCESSED first.',
          );
        }
      }
      // R40-P1-3: Verify KEY_CONTENT_DOSSIER matches the active FULLTEXT_PREPROCESSED publication
      // (and is not STALE after a PDF replacement) before publishing CHUNKS, and bind the verified
      // dossier revision into the resulting CHUNKS artifact so PDF A evidence can never be stamped
      // onto PDF B's chunks.
      const keyContentStages = await this.repository.listPipelineStageStatesByLiteratureId(context.literatureId);
      const keyContentStage = keyContentStages.find((stage) => stage.stageCode === 'KEY_CONTENT_READY') ?? null;
      const keyContentArtifact = await this.repository.findPipelineArtifact(
        context.literatureId,
        'KEY_CONTENT_READY',
        'KEY_CONTENT_DOSSIER',
      );
      if (!keyContentArtifact) {
        return this.blockedResult(
          context.stageCode,
          'PREREQUISITE_NOT_READY',
          'KEY_CONTENT_DOSSIER artifact is required before CHUNKED can run.',
        );
      }
      const dossierCheck = this.verifyKeyContentDossierMatchesPreprocessed(
        keyContentStage,
        keyContentArtifact,
        preprocessed,
        preprocessedSourceGen,
        rawAssetsBeforeChunk.length > 0,
      );
      if (!dossierCheck.ok) {
        return this.blockedResult(
          context.stageCode,
          dossierCheck.reasonCode,
          dossierCheck.reasonMessage,
        );
      }
      const dossierInputRefs = this.readRecord(keyContentArtifact.payload.input_refs) ?? {};
      const dossierPubRev = this.readString(dossierInputRefs.fulltext_publication_revision);
      if (dossierPubRev) {
        const liveBundleForChunk = await this.loadLatestReadyFulltextBundle(context.literatureId);
        if (
          !liveBundleForChunk
          || this.computeFulltextPublicationRevision(liveBundleForChunk) !== dossierPubRev
        ) {
          return this.blockedResult(
            context.stageCode,
            'KEY_CONTENT_STALE',
            'KEY_CONTENT_DOSSIER publication revision does not match the active FULLTEXT_PREPROCESSED publication; refresh KEY_CONTENT_READY before chunking.',
          );
        }
      }
      const chunkArtifact = await this.artifactRuntime.ensureChunked(
        context.literatureId,
        preprocessed,
        keyContentArtifact,
      );
      const chunkSourceGen = await this.artifactRuntime.extractProcessedSourceGeneration(
        context.literatureId,
        chunkArtifact,
      );
      const chunkCount = Array.isArray(chunkArtifact.payload.chunks)
        ? chunkArtifact.payload.chunks.length
        : 0;
      return {
        status: 'SUCCEEDED',
        ...(chunkSourceGen ? { expectedContentAssetGeneration: chunkSourceGen } : {}),
        detail: {
          stage_code: context.stageCode,
          chunk_count: chunkCount,
          key_content_artifact_id: keyContentArtifact.id,
          key_content_checksum: keyContentArtifact.checksum,
        },
        outputRef: {
          artifact_id: chunkArtifact.id,
          chunk_count: chunkCount,
          key_content_artifact_id: keyContentArtifact.id,
          key_content_checksum: keyContentArtifact.checksum,
        },
      };
    }

    if (context.stageCode === 'EMBEDDED') {
      if (!(await this.isStageUsable(context.literatureId, 'CHUNKED'))) {
        return this.blockedResult(context.stageCode, 'PREREQUISITE_NOT_READY', 'CHUNKED stage is required first.');
      }
      const chunkArtifact = await this.repository.findPipelineArtifact(context.literatureId, 'CHUNKED', 'CHUNKS');
      if (!chunkArtifact) {
        return this.blockedResult(context.stageCode, 'PREREQUISITE_NOT_READY', 'CHUNKED artifact is required first.');
      }
      // R19-P2-2: Verify the chunk artifact's processed PDF generation AND its effective rights
      // BEFORE dispatching chunk text to the embedding provider, while keeping the locked
      // publication fence below as defense-in-depth against mid-call PDF replacement.
      const chunkSourceGen = await this.artifactRuntime.extractProcessedSourceGeneration(
        context.literatureId,
        chunkArtifact,
      );
      const rawAssetsBeforeEmbed = (await this.repository.listContentAssetsByLiteratureId(context.literatureId))
        .filter((asset) => asset.assetKind === 'raw_fulltext');
      if (rawAssetsBeforeEmbed.length > 0) {
        const liveAsset = await this.artifactRuntime.selectAuthoritativeRawFulltextAsset(context.literatureId);
        if (
          !chunkSourceGen
          || !liveAsset.ok
          || liveAsset.asset.id !== chunkSourceGen.assetId
          || (liveAsset.asset.registrationSeq ?? null) !== chunkSourceGen.registrationSeq
          || liveAsset.asset.checksum !== chunkSourceGen.checksum
        ) {
          return this.blockedResult(
            context.stageCode,
            'FULLTEXT_SOURCE_SUPERSEDED',
            'Chunk artifact was generated from a superseded or unverified raw fulltext asset; rerun FULLTEXT_PREPROCESSED and CHUNKED for the active PDF before embedding.',
            [{ code: 'FULLTEXT_SOURCE_SUPERSEDED', severity: 'blocker', dispatched_provider_call: false }],
          );
        }
        const chunkAssetRightsGate = this.checkDeepStageRights(
          literature.rightsClass,
          liveAsset.asset.rightsClass,
        );
        if (!chunkAssetRightsGate.ok) {
          return this.blockedResult(
            context.stageCode,
            chunkAssetRightsGate.reasonCode,
            chunkAssetRightsGate.reasonMessage,
          );
        }
      }
      const embedded = await this.artifactRuntime.ensureEmbedded(
        context.literatureId,
        chunkArtifact,
        context.embeddingDispatchGuard,
      );
      if (!embedded.ready) {
        return this.blockedResult(
          context.stageCode,
          embedded.reasonCode,
          embedded.reasonMessage,
          embedded.diagnostics,
        );
      }
      const vectorCount = Array.isArray(embedded.artifact.payload.vectors)
        ? embedded.artifact.payload.vectors.length
        : 0;
      const embeddingTelemetry = this.readRecord(embedded.artifact.payload.telemetry);
      let embeddingVersion;
      try {
        embeddingVersion = await this.artifactRuntime.persistEmbeddingVersionSnapshot({
          literatureId: context.literatureId,
          chunkArtifact,
          embeddedArtifact: embedded.artifact,
        });
      } catch (err) {
        if (err instanceof Error && err.message === 'STALE_CONTENT_ASSET_GENERATION') {
          return this.blockedResult(
            context.stageCode,
            'FULLTEXT_SOURCE_SUPERSEDED',
            'A newer raw fulltext asset was registered while embedding was in flight; rerun FULLTEXT_PREPROCESSED for the active PDF.',
            [{ code: 'FULLTEXT_SOURCE_SUPERSEDED', severity: 'blocker', dispatched_provider_call: true }],
          );
        }
        throw err;
      }
      const processedGen = await this.artifactRuntime.extractProcessedSourceGeneration(
        context.literatureId,
        chunkArtifact,
      );
      return {
        status: 'SUCCEEDED',
        ...(processedGen ? { expectedContentAssetGeneration: processedGen } : {}),
        detail: {
          stage_code: context.stageCode,
          embedding_provider: embedded.artifact.payload.provider,
          vector_count: vectorCount,
          embedding_version_id: embeddingVersion.id,
          embedding_version_status: embeddingVersion.status,
          reused_existing: embedded.reusedExisting,
          activated: false,
          telemetry: embeddingTelemetry,
        },
        outputRef: {
          artifact_id: embedded.artifact.id,
          vector_count: vectorCount,
          embedding_provider: embedded.artifact.payload.provider,
          embedding_version_id: embeddingVersion.id,
          embedding_version_status: embeddingVersion.status,
          reused_existing: embedded.reusedExisting,
          activated: false,
          telemetry: embeddingTelemetry,
        },
      };
    }

    if (context.stageCode === 'INDEXED') {
      if (!(await this.isStageUsable(context.literatureId, 'EMBEDDED'))) {
        return this.blockedResult(context.stageCode, 'PREREQUISITE_NOT_READY', 'EMBEDDED stage is required first.');
      }
      const embedded = await this.repository.findPipelineArtifact(context.literatureId, 'EMBEDDED', 'EMBEDDINGS');
      const chunked = await this.repository.findPipelineArtifact(context.literatureId, 'CHUNKED', 'CHUNKS');
      if (!embedded || !chunked) {
        return this.blockedResult(context.stageCode, 'PREREQUISITE_NOT_READY', 'EMBEDDED and CHUNKED artifacts are required first.');
      }
      const indexed = await this.artifactRuntime.ensureIndexed(context.literatureId, chunked, embedded);
      const tokenCount = typeof indexed.payload.token_count === 'number' ? indexed.payload.token_count : 0;
      let embeddingVersion;
      try {
        embeddingVersion = await this.artifactRuntime.activateLatestReadyEmbeddingVersion({
          literatureId: context.literatureId,
          chunkArtifact: chunked,
          embeddedArtifact: embedded,
          indexedArtifact: indexed,
        });
      } catch (err) {
        if (err instanceof Error && err.message === 'STALE_CONTENT_ASSET_GENERATION') {
          return this.blockedResult(
            context.stageCode,
            'FULLTEXT_SOURCE_SUPERSEDED',
            'A newer raw fulltext asset was registered before index activation; rerun FULLTEXT_PREPROCESSED for the active PDF.',
          );
        }
        throw err;
      }
      const processedGen = await this.artifactRuntime.extractProcessedSourceGeneration(
        context.literatureId,
        chunked,
      );
      await this.evidenceActivationService.refreshAfterIndexed(context.literatureId);
      return {
        status: 'SUCCEEDED',
        ...(processedGen ? { expectedContentAssetGeneration: processedGen } : {}),
        detail: {
          stage_code: context.stageCode,
          token_count: tokenCount,
          embedding_version_id: embeddingVersion.id,
          activated: true,
        },
        outputRef: {
          artifact_id: indexed.id,
          token_count: tokenCount,
          embedding_version_id: embeddingVersion.id,
          activated: true,
        },
      };
    }

    return this.blockedResult(context.stageCode, 'PREREQUISITE_NOT_READY', 'Unsupported stage transition.');
  }

  private async ensurePipelineScaffold(
    literatureId: string,
    dedupStatus: LiteraturePipelineDedupStatus = 'unknown',
  ): Promise<void> {
    await this.assertLiteratureExists(literatureId);
    const existingState = await this.repository.findPipelineStateByLiteratureId(literatureId);
    const shouldRefreshState = !existingState || dedupStatus !== 'unknown';
    if (shouldRefreshState) {
      await this.refreshPipelineState(literatureId, dedupStatus);
    }

    const existingStages = await this.repository.listPipelineStageStatesByLiteratureId(literatureId);
    const stageMap = new Map(existingStages.map((stage) => [stage.stageCode, stage]));
    const now = new Date().toISOString();

    for (const stageCode of PIPELINE_STAGE_CODES) {
      const existing = stageMap.get(stageCode);
      if (existing) {
        continue;
      }
      await this.repository.upsertPipelineStageState({
        id: crypto.randomUUID(),
        literatureId,
        stageCode,
        status: 'NOT_STARTED',
        lastRunId: null,
        detail: {},
        updatedAt: now,
      });
    }
  }

  private async refreshPipelineState(
    literatureId: string,
    dedupStatusOverride?: LiteraturePipelineDedupStatus,
  ): Promise<LiteraturePipelineStateRecord> {
    const literature = await this.repository.findLiteratureById(literatureId);
    if (!literature) {
      throw new AppError(404, 'NOT_FOUND', `Literature ${literatureId} not found.`);
    }

    const [sources, citationProfile, abstractProfile, stageStates, keyContentArtifact] = await Promise.all([
      this.repository.listSourcesByLiteratureId(literatureId),
      this.repository.findCitationProfileByLiteratureId(literatureId),
      this.repository.findAbstractProfileByLiteratureId(literatureId),
      this.repository.listPipelineStageStatesByLiteratureId(literatureId),
      this.repository.findPipelineArtifact(literatureId, 'KEY_CONTENT_READY', 'KEY_CONTENT_DOSSIER'),
    ]);
    const keyContentStageStatus = stageStates.find((stage) => stage.stageCode === 'KEY_CONTENT_READY')?.status ?? 'NOT_STARTED';
    const keyContentReady = Boolean(keyContentArtifact && this.isArtifactPresentStatus(keyContentStageStatus));
    const abstractReady = abstractProfile
      ? await this.abstractReadinessService.isProfileFreshForActiveSources(literatureId, abstractProfile)
      : false;
    const signals = this.deriveSignals(literature, sources.map((source) => source.sourceUrl), {
      citationComplete: citationProfile?.citationComplete ?? false,
      abstractReady,
    });
    const existing = await this.repository.findPipelineStateByLiteratureId(literatureId);
    const now = new Date().toISOString();

    const upserted = await this.repository.upsertPipelineState({
      id: existing?.id ?? crypto.randomUUID(),
      literatureId,
      citationComplete: signals.citationComplete,
      abstractReady: signals.abstractReady,
      keyContentReady,
      dedupStatus: dedupStatusOverride ?? existing?.dedupStatus ?? 'unknown',
      updatedAt: now,
    });

    return upserted.record;
  }

  private deriveSignals(
    literature: LiteratureRecord,
    sourceUrls: string[],
    profileOverrides: { citationComplete?: boolean; abstractReady?: boolean } = {},
  ): PipelineSignalState {
    const hasAuthors = literature.authors.some((author) => author.trim().length > 0);
    const hasYear = typeof literature.year === 'number' && Number.isFinite(literature.year);
    const hasLocator = Boolean(
      (literature.doiNormalized ?? '').trim()
      || (literature.arxivId ?? '').trim()
      || sourceUrls.some((url) => url.trim().length > 0),
    );

    return {
      citationComplete: profileOverrides.citationComplete ?? (hasAuthors && hasYear && hasLocator),
      abstractReady: profileOverrides.abstractReady ?? Boolean((literature.abstractText ?? '').trim()),
      keyContentReady: false,
    };
  }

  private deriveExtendedSignals(
    baseState: LiteraturePipelineStateRecord,
    stageStatusMap: LiteratureContentProcessingStageStatusMap,
  ): ExtendedPipelineSignalState {
    return {
      citationComplete: baseState.citationComplete && this.isArtifactPresentStatus(stageStatusMap.CITATION_NORMALIZED),
      abstractReady: baseState.abstractReady && this.isArtifactPresentStatus(stageStatusMap.ABSTRACT_READY),
      keyContentReady: baseState.keyContentReady && this.isArtifactPresentStatus(stageStatusMap.KEY_CONTENT_READY),
      fulltextPreprocessed: this.isArtifactPresentStatus(stageStatusMap.FULLTEXT_PREPROCESSED),
      chunked: this.isArtifactPresentStatus(stageStatusMap.CHUNKED),
      embedded: this.isArtifactPresentStatus(stageStatusMap.EMBEDDED),
      indexed: this.isArtifactPresentStatus(stageStatusMap.INDEXED),
    };
  }

  private isArtifactPresentStatus(status: LiteratureContentProcessingStageStatus): boolean {
    return status === 'SUCCEEDED' || status === 'STALE';
  }

  /**
   * R18-P2-1: Inspect prerequisites strictly before `stageCode` and return the earliest stage
   * that is no longer usable (e.g., invalidated on upgrade by LEGACY_ABSTRACT_FINGERPRINT_UNVERIFIED
   * or LEGACY_LINEAGE_UNVERIFIED), so paused backfill jobs can automatically replan before dispatch.
   */
  async findFirstUnusablePrerequisiteStage(
    literatureId: string,
    stageCode: LiteratureContentProcessingStageCode,
  ): Promise<LiteratureContentProcessingStageCode | null> {
    const prerequisiteChainByStage: Record<
      LiteratureContentProcessingStageCode,
      readonly LiteratureContentProcessingStageCode[]
    > = {
      CITATION_NORMALIZED: [],
      ABSTRACT_READY: [],
      FULLTEXT_PREPROCESSED: ['ABSTRACT_READY'],
      KEY_CONTENT_READY: ['ABSTRACT_READY', 'FULLTEXT_PREPROCESSED'],
      CHUNKED: ['ABSTRACT_READY', 'FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY'],
      EMBEDDED: ['ABSTRACT_READY', 'FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY', 'CHUNKED'],
      INDEXED: ['ABSTRACT_READY', 'FULLTEXT_PREPROCESSED', 'KEY_CONTENT_READY', 'CHUNKED', 'EMBEDDED'],
    };
    const prerequisites = prerequisiteChainByStage[stageCode] ?? [];
    for (const prereq of prerequisites) {
      // eslint-disable-next-line no-await-in-loop
      if (!(await this.isStageUsable(literatureId, prereq))) {
        return prereq;
      }
    }
    return null;
  }

  private async isStageUsable(
    literatureId: string,
    stageCode: LiteratureContentProcessingStageCode,
  ): Promise<boolean> {
    const stageStates = await this.repository.listPipelineStageStatesByLiteratureId(literatureId);
    const stage = stageStates.find((item) => item.stageCode === stageCode);
    const status = stage?.status ?? 'NOT_STARTED';
    if (!this.isArtifactPresentStatus(status)) {
      return false;
    }
    // R16-P2-1: Legacy or invalidated STALE stages whose upstream lineage is unverified must never
    // satisfy downstream prerequisites (e.g., blocking an INDEXED-only rebuild from reactivating
    // unverified pre-migration embeddings and clearing retrieval freshness warnings).
    if (status === 'STALE') {
      const reasonCode =
        typeof stage?.detail?.reason_code === 'string'
          ? stage.detail.reason_code
          : typeof stage?.detail?.reasonCode === 'string'
            ? stage.detail.reasonCode
            : null;
      if (
        reasonCode === 'LEGACY_LINEAGE_UNVERIFIED'
        || reasonCode === 'LEGACY_SOURCE_ORDER_UNVERIFIED'
        || reasonCode === 'LEGACY_ABSTRACT_FINGERPRINT_UNVERIFIED'
        || reasonCode === 'RAW_FULLTEXT_PARSED_ABSTRACT_INVALIDATED'
      ) {
        return false;
      }
    }
    // R17-P1-2: Check the embedding's immutable publication lineage independently of mutable
    // stage.detail.reason_code so metadata edits (e.g. CITATION_METADATA_CHANGED) can never clear
    // LEGACY_LINEAGE_UNVERIFIED and let an INDEXED-only rebuild reactivate unverified legacy vectors.
    if (stageCode === 'EMBEDDED') {
      const [embeddedArtifact, chunkArtifact, versions, literature] = await Promise.all([
        this.repository.findPipelineArtifact(literatureId, 'EMBEDDED', 'EMBEDDINGS'),
        this.repository.findPipelineArtifact(literatureId, 'CHUNKED', 'CHUNKS'),
        this.repository.listEmbeddingVersionsByLiteratureIds([literatureId]),
        this.repository.findLiteratureById(literatureId),
      ]);
      if (!embeddedArtifact || !chunkArtifact) {
        return false;
      }
      const chunkSourceGen = await this.artifactRuntime.extractProcessedSourceGeneration(
        literatureId,
        chunkArtifact,
      );
      const chunkSourceArtifacts = this.readRecord(chunkArtifact.payload.source_artifacts) ?? {};
      const expectedKeyContentArtifactId = this.readString(chunkSourceArtifacts.key_content_artifact_id);
      const expectedKeyContentChecksum = this.readString(chunkSourceArtifacts.key_content_checksum);
      const hasVerifiedMatchingVersion = versions.some((version) =>
        Boolean(version.lineageJson)
        && this.artifactRuntime.matchesSourceGenerationLineage(version.lineageJson, chunkSourceGen)
        && this.artifactRuntime.matchesKeyContentLineage(version.lineageJson, {
          keyContentArtifactId: expectedKeyContentArtifactId,
          keyContentChecksum: expectedKeyContentChecksum,
        })
        && version.chunkArtifactChecksum === chunkArtifact.checksum
        && version.embeddingArtifactChecksum === embeddedArtifact.checksum
        && (
          version.status === 'READY'
          || (version.status === 'INDEXED' && version.id === literature?.activeEmbeddingVersionId)
        ),
      );
      if (!hasVerifiedMatchingVersion) {
        return false;
      }
    }
    if (stageCode === 'FULLTEXT_PREPROCESSED') {
      const authoritativeAsset = await this.artifactRuntime.selectAuthoritativeRawFulltextAsset(literatureId);
      if (!authoritativeAsset.ok && authoritativeAsset.reasonCode === 'LEGACY_SOURCE_ORDER_UNVERIFIED') {
        return false;
      }
      if (authoritativeAsset.ok) {
        const preprocessedArtifact = await this.repository.findPipelineArtifact(
          literatureId,
          'FULLTEXT_PREPROCESSED',
          'PREPROCESSED_TEXT',
        );
        if (!preprocessedArtifact) {
          return false;
        }
        const pinnedGen = await this.artifactRuntime.extractProcessedSourceGeneration(
          literatureId,
          preprocessedArtifact,
        );
        // R32-P2-1: Compare the PREPROCESSED_TEXT artifact's pinned generation against the live
        // authoritative raw_fulltext asset so a reattached PDF rewinds paused backfills instead of
        // treating stale fulltext as usable and failing later during CHUNKED.
        if (
          pinnedGen
          && (pinnedGen.assetId !== authoritativeAsset.asset.id
            || pinnedGen.checksum !== authoritativeAsset.asset.checksum
            || (pinnedGen.registrationSeq ?? null) !== (authoritativeAsset.asset.registrationSeq ?? null))
        ) {
          return false;
        }
        if (!pinnedGen && status === 'STALE') {
          return false;
        }
      }
    }
    // R15-P2-4: Never treat a STALE ABSTRACT_READY stage whose parsed_fulltext abstract was
    // invalidated by a PDF replacement as usable for downstream stages.
    if (stageCode === 'KEY_CONTENT_READY') {
      if (status === 'STALE') {
        return false;
      }
      const preprocessed = await this.repository.findPipelineArtifact(
        literatureId,
        'FULLTEXT_PREPROCESSED',
        'PREPROCESSED_TEXT',
      );
      const keyContentArtifact = await this.repository.findPipelineArtifact(
        literatureId,
        'KEY_CONTENT_READY',
        'KEY_CONTENT_DOSSIER',
      );
      if (preprocessed) {
        if (!keyContentArtifact) {
          return false;
        }
        const rawAssets = (await this.repository.listContentAssetsByLiteratureId(literatureId))
          .filter((asset) => asset.assetKind === 'raw_fulltext');
        const preprocessedSourceGen = await this.artifactRuntime.extractProcessedSourceGeneration(
          literatureId,
          preprocessed,
        );
        const dossierCheck = this.verifyKeyContentDossierMatchesPreprocessed(
          stage ?? null,
          keyContentArtifact,
          preprocessed,
          preprocessedSourceGen,
          rawAssets.length > 0,
        );
        if (!dossierCheck.ok) {
          return false;
        }
        const dossierInputRefs = this.readRecord(keyContentArtifact.payload.input_refs) ?? {};
        const dossierPubRev = this.readString(dossierInputRefs.fulltext_publication_revision);
        if (dossierPubRev) {
          const liveBundleForStage = await this.loadLatestReadyFulltextBundle(literatureId);
          if (
            !liveBundleForStage
            || this.computeFulltextPublicationRevision(liveBundleForStage) !== dossierPubRev
          ) {
            return false;
          }
        }
      }
    }
    if (stageCode === 'ABSTRACT_READY') {
      const abstractProfile = await this.repository.findAbstractProfileByLiteratureId(literatureId);
      if (
        abstractProfile
        && !(await this.abstractReadinessService.isProfileFreshForActiveSources(literatureId, abstractProfile))
      ) {
        return false;
      }
    }
    return true;
  }

  private verifyKeyContentDossierMatchesPreprocessed(
    keyContentStage: LiteraturePipelineStageStateRecord | null,
    keyContentArtifact: {
      id: string;
      checksum: string | null;
      payload: Record<string, unknown>;
    },
    preprocessed: {
      id: string;
      checksum: string | null;
      payload: Record<string, unknown>;
    },
    preprocessedSourceGen: {
      assetId: string;
      registrationSeq: string | null;
      checksum: string;
    } | null,
    hasRawFulltextAssets: boolean,
  ): { ok: true } | { ok: false; reasonCode: string; reasonMessage: string } {
    if (keyContentStage?.status === 'STALE') {
      return {
        ok: false,
        reasonCode: 'KEY_CONTENT_STALE',
        reasonMessage:
          'KEY_CONTENT_READY dossier is stale relative to the active fulltext publication; refresh KEY_CONTENT_READY before chunking.',
      };
    }
    const inputRefs = this.readRecord(keyContentArtifact.payload.input_refs) ?? {};
    const dossierFulltextChecksum =
      this.readString(inputRefs.fulltext_checksum)
      ?? this.readString(inputRefs.normalized_text_checksum);
    const preprocessedChecksum =
      preprocessed.checksum
      ?? this.readString(preprocessed.payload.normalized_text_checksum);
    if (preprocessedChecksum && dossierFulltextChecksum && dossierFulltextChecksum !== preprocessedChecksum) {
      return {
        ok: false,
        reasonCode: 'KEY_CONTENT_STALE',
        reasonMessage:
          'KEY_CONTENT_DOSSIER fulltext checksum does not match the active PREPROCESSED_TEXT publication; refresh KEY_CONTENT_READY before chunking.',
      };
    }
    const dossierDocId = this.readString(inputRefs.fulltext_document_id);
    const preprocessedDocId = this.readString(preprocessed.payload.document_id);
    if (dossierDocId && preprocessedDocId && dossierDocId !== preprocessedDocId) {
      return {
        ok: false,
        reasonCode: 'KEY_CONTENT_STALE',
        reasonMessage:
          'KEY_CONTENT_DOSSIER fulltext_document_id does not match the active FULLTEXT_PREPROCESSED document; refresh KEY_CONTENT_READY before chunking.',
      };
    }
    if (hasRawFulltextAssets && preprocessedSourceGen) {
      const dossierAssetId = this.readString(inputRefs.source_asset_id);
      const dossierAssetChecksum = this.readString(inputRefs.source_asset_checksum);
      const dossierRegSeq = this.readString(inputRefs.source_registration_seq);
      const expectedRegSeq = preprocessedSourceGen.registrationSeq ?? null;
      if (
        !dossierAssetId
        || dossierAssetId !== preprocessedSourceGen.assetId
        || (preprocessedSourceGen.checksum
          && (!dossierAssetChecksum || dossierAssetChecksum !== preprocessedSourceGen.checksum))
        || (dossierRegSeq ?? null) !== expectedRegSeq
      ) {
        return {
          ok: false,
          reasonCode: 'KEY_CONTENT_STALE',
          reasonMessage:
            'KEY_CONTENT_DOSSIER was derived from a superseded or unverified raw fulltext asset generation; refresh KEY_CONTENT_READY before chunking.',
        };
      }
    }
    return { ok: true };
  }

  private async assertLiteratureExists(literatureId: string): Promise<LiteratureRecord> {
    const literature = await this.repository.findLiteratureById(literatureId);
    if (!literature) {
      throw new AppError(404, 'NOT_FOUND', `Literature ${literatureId} not found.`);
    }
    return literature;
  }

  private sortStageStates(stageStates: LiteraturePipelineStageStateRecord[]): LiteraturePipelineStageStateRecord[] {
    return [...stageStates].sort((left, right) => {
      const leftOrder = PIPELINE_STAGE_ORDER.get(left.stageCode) ?? 999;
      const rightOrder = PIPELINE_STAGE_ORDER.get(right.stageCode) ?? 999;
      return leftOrder - rightOrder;
    });
  }

  private sortStageCodes(stageCodes: LiteratureContentProcessingStageCode[]): LiteratureContentProcessingStageCode[] {
    return [...stageCodes].sort((left, right) => {
      const leftOrder = PIPELINE_STAGE_ORDER.get(left) ?? 999;
      const rightOrder = PIPELINE_STAGE_ORDER.get(right) ?? 999;
      return leftOrder - rightOrder;
    });
  }

  private toPipelineStateDTO(
    record: LiteraturePipelineStateRecord,
    stageStates: LiteraturePipelineStageStateRecord[],
  ): LiteratureContentProcessingStateDTO {
    const stageStatusMap = this.buildStageStatusMap(stageStates);
    const extended = this.deriveExtendedSignals(record, stageStatusMap);

    return {
      literature_id: record.literatureId,
      citation_complete: extended.citationComplete,
      abstract_ready: extended.abstractReady,
      key_content_ready: extended.keyContentReady,
      fulltext_preprocessed: extended.fulltextPreprocessed,
      chunked: extended.chunked,
      embedded: extended.embedded,
      indexed: extended.indexed,
      dedup_status: record.dedupStatus,
      updated_at: record.updatedAt,
    };
  }

  private toPipelineRunStepDTO(record: LiteraturePipelineRunStepRecord): LiteratureContentProcessingRunStepDTO {
    return {
      step_id: record.id,
      stage_code: record.stageCode,
      status: record.status,
      input_ref: record.inputRef,
      output_ref: record.outputRef,
      error_code: record.errorCode,
      error_message: record.errorMessage,
      started_at: record.startedAt,
      finished_at: record.finishedAt,
    };
  }

  private toPipelineRunDTO(
    record: LiteraturePipelineRunRecord,
    steps?: LiteraturePipelineRunStepRecord[],
  ): LiteratureContentProcessingRunDTO {
    return {
      run_id: record.id,
      literature_id: record.literatureId,
      trigger_source: record.triggerSource,
      status: record.status,
      requested_stages: record.requestedStages,
      error_code: record.errorCode,
      error_message: record.errorMessage,
      created_at: record.createdAt,
      started_at: record.startedAt,
      finished_at: record.finishedAt,
      updated_at: record.updatedAt,
      ...(steps ? { steps: steps.map((step) => this.toPipelineRunStepDTO(step)) } : {}),
    };
  }

  private buildActionAvailability(
    actionCode: LiteratureContentProcessingActionSet['process_content']['action_code'],
    requestedStages: LiteratureContentProcessingStageCode[],
    reasonCode: LiteratureContentProcessingActionReasonCode,
  ): LiteratureContentProcessingActionSet['process_content'] {
    return {
      action_code: actionCode,
      enabled: reasonCode === 'READY',
      reason_code: reasonCode,
      reason_message: PIPELINE_ACTION_REASON_MESSAGES[reasonCode],
      requested_stages: requestedStages,
    };
  }

  isUserAuthContentProcessingEnabled(): boolean {
    const raw = (process.env.LITERATURE_USER_AUTH_CONTENT_PROCESSING_ENABLED ?? 'false').trim().toLowerCase();
    return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on';
  }

  private checkDeepStageRights(
    recordRightsClass: RightsClass,
    assetRightsClass?: RightsClass | null,
  ):
    | { ok: true }
    | { ok: false; reasonCode: 'RIGHTS_RESTRICTED' | 'USER_AUTH_DISABLED'; reasonMessage: string } {
    // R12-P1-1: Enforce effective rights policy across BOTH literature record and selected asset
    // (most restrictive wins: RESTRICTED > USER_AUTH when disabled > UNKNOWN/OA).
    if (recordRightsClass === 'RESTRICTED' || assetRightsClass === 'RESTRICTED') {
      return {
        ok: false,
        reasonCode: 'RIGHTS_RESTRICTED',
        reasonMessage: PIPELINE_ACTION_REASON_MESSAGES.RIGHTS_RESTRICTED,
      };
    }
    if (
      (recordRightsClass === 'USER_AUTH' || assetRightsClass === 'USER_AUTH')
      && !this.isUserAuthContentProcessingEnabled()
    ) {
      return {
        ok: false,
        reasonCode: 'USER_AUTH_DISABLED',
        reasonMessage: PIPELINE_ACTION_REASON_MESSAGES.USER_AUTH_DISABLED,
      };
    }
    return { ok: true };
  }

  private async resolvePreferredKeyContentMethod(): Promise<LiteratureKeyContentReadyMethod> {
    return this.settingsService?.resolvePreferredKeyContentMethod?.() ?? 'codex_curated';
  }

  private async reuseCuratedKeyContentIfCurrent(
    literatureId: string,
    preprocessed: {
      id: string;
      checksum: string | null;
      payload: Record<string, unknown>;
    },
    fulltextChecksum: string,
    preprocessedSourceGen: {
      assetId: string;
      registrationSeq: string | null;
      checksum: string;
    } | null,
    hasRawFulltextAssets: boolean,
    preferredMethod: LiteratureKeyContentReadyMethod,
  ): Promise<StageExecutionResult | null> {
    const artifact = await this.repository.findPipelineArtifact(literatureId, 'KEY_CONTENT_READY', 'KEY_CONTENT_DOSSIER');
    if (!artifact) {
      return null;
    }

    const payload = artifact.payload as unknown as Partial<LiteratureKeyContentDossierPayload>;
    const inputRefs = payload.input_refs && typeof payload.input_refs === 'object' && !Array.isArray(payload.input_refs)
      ? payload.input_refs as Record<string, unknown>
      : {};
    const artifactFulltextChecksum = this.readString(inputRefs.fulltext_checksum)
      ?? this.readString(inputRefs.normalized_text_checksum);
    const curationSource = this.readString(inputRefs.curation_source);
    if (artifactFulltextChecksum !== fulltextChecksum) {
      return null;
    }
    if (curationSource !== 'codex_curated' && curationSource !== 'manual_curated') {
      return null;
    }
    // R41-P2-3: Require the curated dossier to match the active PDF generation lineage
    // (source_asset_id, source_registration_seq, source_asset_checksum, fulltext_document_id)
    // so reattaching the same PDF (bumped registrationSeq, identical text checksum) triggers
    // KEY_CONTENT_CURATION_REQUIRED instead of falsely succeeding only to fail at CHUNKED.
    if (hasRawFulltextAssets && !preprocessedSourceGen) {
      return null;
    }
    const lineageCheck = this.verifyKeyContentDossierMatchesPreprocessed(
      null,
      artifact,
      preprocessed,
      preprocessedSourceGen,
      hasRawFulltextAssets,
    );
    if (!lineageCheck.ok) {
      return null;
    }
    const dossierPublicationRevision = this.readString(inputRefs.fulltext_publication_revision);
    if (dossierPublicationRevision) {
      const liveBundle = await this.loadLatestReadyFulltextBundle(literatureId);
      if (
        !liveBundle
        || this.computeFulltextPublicationRevision(liveBundle) !== dossierPublicationRevision
      ) {
        return null;
      }
    }

    const readinessStatus = payload.readiness_status === 'PARTIAL_READY' ? 'PARTIAL_READY' : 'READY';
    const diagnostics = Array.isArray(payload.quality_report?.extraction_diagnostics)
      ? payload.quality_report.extraction_diagnostics
      : [];
    return {
      status: 'SUCCEEDED',
      detail: {
        stage_code: 'KEY_CONTENT_READY',
        key_content_ready: true,
        readiness_status: readinessStatus,
        artifact_id: artifact.id,
        checksum: artifact.checksum,
        generated: false,
        source: curationSource,
        preferred_key_content_method: preferredMethod,
        diagnostics,
      },
      outputRef: {
        artifact_id: artifact.id,
        artifact_type: 'KEY_CONTENT_DOSSIER',
        key_content_ready: true,
        readiness_status: readinessStatus,
        checksum: artifact.checksum,
        generated: false,
        source: curationSource,
      },
    };
  }

  private failedResult(errorCode: string, errorMessage: string): StageExecutionResult {
    return {
      status: 'FAILED',
      detail: {
        error_code: errorCode,
        error_message: errorMessage,
      },
      inputRef: {},
      outputRef: {},
      errorCode,
      errorMessage,
    };
  }

  private blockedResult(
    stageCode: LiteratureContentProcessingStageCode,
    reasonCode: string,
    reasonMessage: string,
    diagnostics: Record<string, unknown>[] = [],
  ): StageExecutionResult {
    return {
      status: 'BLOCKED',
      detail: {
        stage_code: stageCode,
        reason_code: reasonCode,
        reason_message: reasonMessage,
        ...(diagnostics.length > 0 ? { diagnostics } : {}),
      },
      inputRef: {},
      outputRef: {},
      errorCode: reasonCode,
      errorMessage: reasonMessage,
    };
  }

  private readString(value: unknown): string | null {
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
  }

  private readRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  }
}

export { PIPELINE_STAGE_CODES, DEFAULT_EXECUTABLE_STAGES };
