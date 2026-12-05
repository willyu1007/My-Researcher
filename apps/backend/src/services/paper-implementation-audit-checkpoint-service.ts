import { randomUUID } from 'node:crypto';
import {
  CP1_DATA_VOCAB_CANONICAL_CHECK_CODES,
  type AuditCheckpointCheckEntry,
  type AuditCheckpointMachineVerdict,
  type AuditCheckpointRecord,
  type AuditCheckpointSubjectArtifact,
  type Cp1DataVocabCanonicalCheckCode,
  type CreateAuditCheckpointRecordRequest,
  type CreateAuditCheckpointRecordResponse,
  type ListAuditCheckpointRecordsQuery,
  type SignOffAuditCheckpointRequest,
  type SignOffAuditCheckpointResponse,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-audit-checkpoint-contracts';
import type { ExperimentPreparationIntent } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';

import { AppError } from '../errors/app-error.js';
import type { PaperImplementationAuditCheckpointRepository } from '../repositories/paper-implementation-audit-checkpoint.repository.js';
import type { PaperImplementationRepository } from '../repositories/paper-implementation.repository.js';
import type { PaperImplementationValidationRepository } from '../repositories/paper-implementation-validation.repository.js';
import type { PaperImplementationResultClaimDossierRepository } from '../repositories/paper-implementation-result-claim-dossier.repository.js';
import type { ExperimentPreparationRepository } from '../repositories/experiment-preparation.repository.js';
import type { PaperImplementationExperimentSpineV2Repository } from '../repositories/experiment-spine-v2.repository.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';
import { preparationTemplateBindings, preparationTemplateHash } from './experiment-preparation-template.js';
import { readScientificWritingDelivery } from './paper-implementation-writing-delivery-service.js';

export interface Cp1ExpectedInputManifest {
  expected_manifest_digest: string;
  required_component_digests: Record<string, string>;
  required_check_codes: readonly Cp1DataVocabCanonicalCheckCode[];
}

export type Cp1AuditGateEvaluation =
  | { allowed: true; reason_code: null; latest_checkpoint: AuditCheckpointRecord | null }
  | {
      allowed: false;
      reason_code:
        | 'CP1_DATA_VOCAB_AUDIT_BLOCKED'
        | 'CP1_DATA_VOCAB_SIGNOFF_REQUIRED'
        | 'CP1_DATA_VOCAB_AUDIT_REQUIRED';
      message: string;
      latest_checkpoint: AuditCheckpointRecord | null;
    };

function normalizeSha256(value: string): string {
  const trimmed = value.trim().toLowerCase();
  return trimmed.startsWith('sha256:') ? trimmed : `sha256:${trimmed}`;
}

function asChecksumManifestAggregate(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const agg = (value as Record<string, unknown>).aggregate_checksum;
  return typeof agg === 'string' && /^[0-9a-f]{64}$/iu.test(agg)
    ? normalizeSha256(agg)
    : null;
}

/**
 * Derives the exact expected CP-1 subject manifest digest, component checksums,
 * and template-mandatory non-inapplicable check codes directly from the accepted
 * preparation's `preparationTemplateBindings(intent)`.
 */
export function computeExpectedCp1InputManifest(
  intent: ExperimentPreparationIntent,
): Cp1ExpectedInputManifest {
  const bindings = preparationTemplateBindings(intent);
  if (
    intent.template_id === 'paper1-clef-tar-order-preservation@v1'
    || intent.template_id === 'paper1-clef-tar-order-preservation@v2'
  ) {
    const corpusDigest = normalizeSha256(String(bindings.CORPUS_DIGEST));
    const vocabDigest = normalizeSha256(String(bindings.VOCAB_DIGEST));
    const requiredComponentDigests = {
      corpus_manifest: corpusDigest,
      vocab_manifest: vocabDigest,
    };
    return {
      expected_manifest_digest: `sha256:${sha256Text(stableStringify({
        template_id: intent.template_id,
        ...requiredComponentDigests,
      }))}`,
      required_component_digests: requiredComponentDigests,
      required_check_codes: CP1_DATA_VOCAB_CANONICAL_CHECK_CODES,
    };
  }
  if (intent.template_id === 'hf-ag-news-lora@v1') {
    const trainDigest = asChecksumManifestAggregate(bindings.AG_NEWS_TRAIN_CHECKSUM_MANIFEST);
    const evalDigest = asChecksumManifestAggregate(bindings.AG_NEWS_TEST_CHECKSUM_MANIFEST);
    if (!trainDigest || !evalDigest) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Preparation intent is missing AG News checksum manifests.',
        { reason_code: 'CP1_PREPARATION_INPUT_CHECKSUMS_MISSING' },
      );
    }
    const requiredComponentDigests = {
      training_manifest: trainDigest,
      evaluation_manifest: evalDigest,
    };
    return {
      expected_manifest_digest: `sha256:${sha256Text(stableStringify({
        template_id: intent.template_id,
        ...requiredComponentDigests,
      }))}`,
      required_component_digests: requiredComponentDigests,
      required_check_codes: [
        'label_leakage_hygiene',
        'dataset_digest_integrity',
        'split_protocol_alignment',
      ],
    };
  }
  const fixtureDigest = asChecksumManifestAggregate(bindings.FIXTURE_CHECKSUM_MANIFEST);
  if (!fixtureDigest) {
    throw new AppError(
      409,
      'GATE_CONSTRAINT_FAILED',
      'Diagnostic preparation intent is missing fixture checksum manifest.',
      { reason_code: 'CP1_PREPARATION_INPUT_CHECKSUMS_MISSING' },
    );
  }
  const requiredComponentDigests = {
    fixture_manifest: fixtureDigest,
  };
  return {
    expected_manifest_digest: `sha256:${sha256Text(stableStringify({
      template_id: intent.template_id,
      ...requiredComponentDigests,
    }))}`,
    required_component_digests: requiredComponentDigests,
    required_check_codes: ['dataset_digest_integrity'],
  };
}

/**
 * Shared Option A CP-1 evaluation used by intake preflight (`inspectStart`, `start`)
 * and commit-time execution fences.
 */
export function evaluateCp1AuditGate(
  latestCp1: AuditCheckpointRecord | null,
  options: {
    preparationId: string | null;
    requireCp1DataVocabAudit?: boolean;
  },
): Cp1AuditGateEvaluation {
  if (latestCp1) {
    if (latestCp1.machine_verdict === 'blocked') {
      return {
        allowed: false,
        reason_code: 'CP1_DATA_VOCAB_AUDIT_BLOCKED',
        message: `CP-1 data/vocab audit ${latestCp1.audit_checkpoint_id} is blocked for preparation ${options.preparationId}.`,
        latest_checkpoint: latestCp1,
      };
    }
    if (!latestCp1.confirmation_record_id) {
      return {
        allowed: false,
        reason_code: 'CP1_DATA_VOCAB_SIGNOFF_REQUIRED',
        message: `CP-1 data/vocab audit ${latestCp1.audit_checkpoint_id} awaits strict-human sign-off for preparation ${options.preparationId}.`,
        latest_checkpoint: latestCp1,
      };
    }
    return { allowed: true, reason_code: null, latest_checkpoint: latestCp1 };
  }
  if (options.requireCp1DataVocabAudit) {
    return {
      allowed: false,
      reason_code: 'CP1_DATA_VOCAB_AUDIT_REQUIRED',
      message: options.preparationId
        ? `Signed-off CP-1 data/vocab audit is required for preparation ${options.preparationId}.`
        : 'Signed-off CP-1 data/vocab audit requires a preparation-bound run.',
      latest_checkpoint: null,
    };
  }
  return { allowed: true, reason_code: null, latest_checkpoint: null };
}

function computeMachineVerdict(checks: readonly AuditCheckpointCheckEntry[]): AuditCheckpointMachineVerdict {
  if (checks.some((check) => check.status === 'failed' && check.blocking)) {
    return 'blocked';
  }
  if (checks.some((check) => check.status === 'failed' && !check.blocking)) {
    return 'passed_with_warnings';
  }
  return 'passed';
}

function normalizeArtifacts(
  artifacts: readonly AuditCheckpointSubjectArtifact[],
): AuditCheckpointSubjectArtifact[] {
  return artifacts.map((artifact) => ({
    artifact_role: artifact.artifact_role,
    artifact_ref_or_path: artifact.artifact_ref_or_path.trim(),
    sha256_digest: normalizeSha256(artifact.sha256_digest),
    ...(artifact.description !== undefined ? { description: artifact.description?.trim() || null } : {}),
  }));
}

function normalizeChecks(
  checks: readonly AuditCheckpointCheckEntry[],
): AuditCheckpointCheckEntry[] {
  return checks.map((check) => ({
    check_code: check.check_code.trim(),
    status: check.status,
    blocking: check.blocking,
    summary: check.summary.trim(),
    ...(check.evidence_digests !== undefined
      ? { evidence_digests: check.evidence_digests.map(normalizeSha256) }
      : {}),
    ...(check.finding_count !== undefined ? { finding_count: check.finding_count } : {}),
  }));
}

export interface PaperImplementationAuditCheckpointServiceOptions {
  projectRepository: Pick<PaperImplementationRepository, 'findProjectById'>;
  auditCheckpointRepository: PaperImplementationAuditCheckpointRepository;
  validationRepository?: Pick<PaperImplementationValidationRepository, 'findValidationCycleById'>;
  preparationRepository?: Pick<ExperimentPreparationRepository, 'find'>;
  experimentSpineRepository?: Pick<PaperImplementationExperimentSpineV2Repository, 'findRevisionBundle'>;
  resultClaimDossierRepository?: Pick<PaperImplementationResultClaimDossierRepository, 'findWritingEntryPacketById'>;
  now?: () => string;
  idFactory?: () => string;
}

export class PaperImplementationAuditCheckpointService {
  private readonly projectRepository: PaperImplementationAuditCheckpointServiceOptions['projectRepository'];
  private readonly auditCheckpointRepository: PaperImplementationAuditCheckpointRepository;
  private readonly validationRepository: PaperImplementationAuditCheckpointServiceOptions['validationRepository'];
  private readonly preparationRepository: PaperImplementationAuditCheckpointServiceOptions['preparationRepository'];
  private readonly experimentSpineRepository: PaperImplementationAuditCheckpointServiceOptions['experimentSpineRepository'];
  private readonly resultClaimDossierRepository: PaperImplementationAuditCheckpointServiceOptions['resultClaimDossierRepository'];
  private readonly now: () => string;
  private readonly idFactory: () => string;

  constructor(options: PaperImplementationAuditCheckpointServiceOptions) {
    this.projectRepository = options.projectRepository;
    this.auditCheckpointRepository = options.auditCheckpointRepository;
    this.validationRepository = options.validationRepository;
    this.preparationRepository = options.preparationRepository;
    this.experimentSpineRepository = options.experimentSpineRepository;
    this.resultClaimDossierRepository = options.resultClaimDossierRepository;
    this.now = options.now ?? (() => new Date().toISOString());
    this.idFactory = options.idFactory ?? (() => `audit_cp_${randomUUID()}`);
  }

  async createAuditCheckpointRecord(
    implementationProjectId: string,
    request: CreateAuditCheckpointRecordRequest,
  ): Promise<CreateAuditCheckpointRecordResponse> {
    const project = await this.projectRepository.findProjectById(implementationProjectId);
    if (!project) {
      throw new AppError(404, 'NOT_FOUND', `ImplementationProject ${implementationProjectId} not found.`);
    }

    const checks = normalizeChecks(request.checks);
    const seenCodes = new Set<string>();
    for (const check of checks) {
      if (seenCodes.has(check.check_code)) {
        throw new AppError(
          400,
          'INVALID_PAYLOAD',
          `Duplicate check_code ${check.check_code} within one audit checkpoint record.`,
          { reason_code: 'AUDIT_CHECKPOINT_DUPLICATE_CHECK_CODE', check_code: check.check_code },
        );
      }
      seenCodes.add(check.check_code);
    }
    if (!checks.some((check) => check.status === 'passed' || check.status === 'failed')) {
      throw new AppError(
        400,
        'INVALID_PAYLOAD',
        'Audit checkpoint record requires at least one substantive passed or failed check.',
        { reason_code: 'AUDIT_CHECKPOINT_NO_SUBSTANTIVE_CHECKS' },
      );
    }

    const subjectArtifacts = normalizeArtifacts(request.subject_artifacts);
    const validationCycleId = request.validation_cycle_id?.trim() || null;
    const businessKey = request.business_idempotency_key.trim();
    const machineVerdict = computeMachineVerdict(checks);
    const auditorActorId = request.auditor_actor_id?.trim() || null;
    const auditorProfile = request.auditor_profile?.trim() || null;
    const summary = request.summary.trim();
    const normalizedResolvedMaterialsHash = request.resolved_materials_hash?.trim()
      ? normalizeSha256(request.resolved_materials_hash)
      : null;

    const computeRecordContentHash = (anchors: {
      preparation_id: string | null;
      preparation_preview_hash: string | null;
      preparation_source_hash: string | null;
      resolved_materials_hash: string | null;
      writing_entry_packet_id: string | null;
      writing_delivery_hash: string | null;
      primary_subject_digest: string;
    }) =>
      `sha256:${sha256Text(stableStringify({
        schema_version: 'PaperImplementationAuditCheckpointRecord@v1',
        implementation_project_id: implementationProjectId,
        checkpoint_kind: request.checkpoint_kind,
        validation_cycle_id: validationCycleId,
        preparation_id: anchors.preparation_id,
        preparation_preview_hash: anchors.preparation_preview_hash,
        preparation_source_hash: anchors.preparation_source_hash,
        resolved_materials_hash: anchors.resolved_materials_hash,
        writing_entry_packet_id: anchors.writing_entry_packet_id,
        writing_delivery_hash: anchors.writing_delivery_hash,
        primary_subject_digest: anchors.primary_subject_digest,
        auditor_actor_type: request.auditor_actor_type,
        auditor_actor_id: auditorActorId,
        auditor_profile: auditorProfile,
        subject_artifacts: subjectArtifacts,
        checks,
        machine_verdict: machineVerdict,
        summary,
      }))}`;

    // Check exact idempotency BEFORE mutable project/packet/template currency checks so
    // exact retries of already-committed checkpoints always return their immutable record.
    const existingByKey = await this.auditCheckpointRepository.findAuditCheckpointByBusinessKey(
      implementationProjectId,
      businessKey,
    );
    if (existingByKey) {
      const candidatePrimaryDigest =
        request.checkpoint_kind === 'data_vocab'
          ? existingByKey.primary_subject_digest
          : request.checkpoint_kind === 'theory_proof'
            ? (subjectArtifacts.find(
              (artifact) =>
                artifact.artifact_role === 'proof_manuscript'
                || artifact.artifact_role === 'formal_proof_script'
                || artifact.artifact_role === 'theorem_ledger',
            )?.sha256_digest ?? '')
            : (subjectArtifacts.find(
              (artifact) =>
                artifact.artifact_role === 'manuscript_source'
                || artifact.artifact_role === 'manuscript_pdf',
            )?.sha256_digest ?? '');
      const candidateAnchors = {
        preparation_id: request.checkpoint_kind === 'data_vocab' ? (request.preparation_id?.trim() || null) : null,
        preparation_preview_hash:
          request.checkpoint_kind === 'data_vocab' && request.preparation_preview_hash?.trim()
            ? normalizeSha256(request.preparation_preview_hash)
            : null,
        preparation_source_hash:
          request.checkpoint_kind === 'data_vocab' && request.preparation_source_hash?.trim()
            ? normalizeSha256(request.preparation_source_hash)
            : null,
        writing_entry_packet_id:
          request.checkpoint_kind === 'manuscript_cold_read'
            ? (request.writing_entry_packet_id?.trim() || null)
            : null,
        writing_delivery_hash:
          request.checkpoint_kind === 'manuscript_cold_read' && request.writing_delivery_hash?.trim()
            ? normalizeSha256(request.writing_delivery_hash)
            : null,
        primary_subject_digest: candidatePrimaryDigest,
      };
      const candidateHash = computeRecordContentHash({
        ...candidateAnchors,
        resolved_materials_hash: normalizedResolvedMaterialsHash,
      });
      const legacyNullMaterialsHash =
        request.checkpoint_kind !== 'data_vocab' && normalizedResolvedMaterialsHash !== null
          ? computeRecordContentHash({
              ...candidateAnchors,
              resolved_materials_hash: null,
            })
          : null;
      if (
        existingByKey.checkpoint_kind === request.checkpoint_kind
        && (
          existingByKey.record_content_hash === candidateHash
          || (legacyNullMaterialsHash !== null && existingByKey.record_content_hash === legacyNullMaterialsHash)
        )
      ) {
        return { checkpoint: existingByKey, replayed: true };
      }
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        `Audit checkpoint business_idempotency_key ${businessKey} was reused with a changed payload.`,
        {
          reason_code: 'AUDIT_CHECKPOINT_IDEMPOTENCY_CONFLICT',
          existing_audit_checkpoint_id: existingByKey.audit_checkpoint_id,
        },
      );
    }

    if (project.lifecycle_status !== 'active') {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        `Fresh audit checkpoint creation requires an active ImplementationProject (current status: ${project.lifecycle_status}).`,
        { reason_code: 'PROJECT_NOT_ACTIVE', lifecycle_status: project.lifecycle_status },
      );
    }

    if (request.checkpoint_kind !== 'data_vocab' && normalizedResolvedMaterialsHash !== null) {
      throw new AppError(
        400,
        'INVALID_PAYLOAD',
        'resolved_materials_hash is only supported for CP-1 data_vocab audit checkpoints.',
        { reason_code: 'RESOLVED_MATERIALS_HASH_CP1_ONLY' },
      );
    }

    if (validationCycleId && this.validationRepository) {
      const cycle = await this.validationRepository.findValidationCycleById(
        implementationProjectId,
        validationCycleId,
      );
      if (!cycle) {
        throw new AppError(
          404,
          'NOT_FOUND',
          `ValidationCycle ${validationCycleId} not found in project ${implementationProjectId}.`,
        );
      }
    }

    let preparationId: string | null = null;
    let preparationPreviewHash: string | null = null;
    let preparationSourceHash: string | null = null;
    let resolvedMaterialsHash: string | null = null;
    let writingEntryPacketId: string | null = null;
    let writingDeliveryHash: string | null = null;
    let primarySubjectDigest: string;
    let assertCp1BeforeInsert: ((priorCp1Desc: readonly AuditCheckpointRecord[]) => void) | undefined;

    if (request.checkpoint_kind === 'data_vocab') {
      if (
        !validationCycleId
        || !request.preparation_id?.trim()
        || !request.preparation_preview_hash?.trim()
        || !request.preparation_source_hash?.trim()
      ) {
        throw new AppError(
          400,
          'INVALID_PAYLOAD',
          'CP-1 data_vocab checkpoint requires validation_cycle_id, preparation_id, preparation_preview_hash, and preparation_source_hash.',
          { reason_code: 'CP1_ANCHOR_FIELDS_REQUIRED' },
        );
      }
      if (!this.preparationRepository) {
        throw new AppError(
          500,
          'INTERNAL_ERROR',
          'ExperimentPreparationRepository is not configured for CP-1 verification.',
        );
      }
      preparationId = request.preparation_id.trim();
      preparationPreviewHash = normalizeSha256(request.preparation_preview_hash);
      preparationSourceHash = normalizeSha256(request.preparation_source_hash);

      const receipt = await this.preparationRepository.find(preparationId);
      if (
        !receipt
        || receipt.implementation_project_id !== implementationProjectId
        || receipt.validation_cycle_id !== validationCycleId
      ) {
        throw new AppError(
          404,
          'NOT_FOUND',
          `ExperimentPreparationReceipt ${preparationId} not found in project ${implementationProjectId} cycle ${validationCycleId}.`,
        );
      }
      if (
        normalizeSha256(receipt.preview.preview_hash) !== preparationPreviewHash
        || normalizeSha256(receipt.preview.source_hash) !== preparationSourceHash
      ) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'CP-1 preparation preview_hash or source_hash does not match the accepted ExperimentPreparationReceipt.',
          { reason_code: 'PREPARATION_SOURCE_DRIFT' },
        );
      }
      if (normalizedResolvedMaterialsHash) {
        resolvedMaterialsHash = normalizedResolvedMaterialsHash;
        if (!receipt.completed_branch_id || !receipt.completed_revision_id || !this.experimentSpineRepository) {
          throw new AppError(
            409,
            'GATE_CONSTRAINT_FAILED',
            'Cannot verify resolved_materials_hash before preparation completes WorkOrder admission.',
            { reason_code: 'PREPARATION_MATERIALS_HASH_UNVERIFIABLE' },
          );
        }
        const bundle = await this.experimentSpineRepository.findRevisionBundle(
          receipt.completed_branch_id,
          receipt.completed_revision_id,
        );
        const binding = bundle?.revision.work_order_revision.work_order_schema_version === 'v2'
          ? bundle.revision.work_order_revision.preparation_binding
          : undefined;
        if (!binding?.resolved_materials_hash || normalizeSha256(binding.resolved_materials_hash) !== resolvedMaterialsHash) {
          throw new AppError(
            409,
            'GATE_CONSTRAINT_FAILED',
            'CP-1 resolved_materials_hash does not match the admitted WorkOrder preparation binding.',
            { reason_code: 'PREPARATION_MATERIALS_HASH_MISMATCH' },
          );
        }
      }

      // Reject template drift before deriving on-disk fixture/template checksums so
      // diagnostic audits never verify against bytes that changed after acceptance.
      if (preparationTemplateHash(receipt.preview.intent.template_id) !== receipt.preview.template_hash) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          `Preparation template ${receipt.preview.intent.template_id} drifted from the accepted template_hash.`,
          { reason_code: 'PREPARATION_SOURCE_DRIFT' },
        );
      }

      // Bind CP-1 subject manifest strictly to the preparation's actual corpus/vocab/dataset checksums.
      const expectedInput = computeExpectedCp1InputManifest(receipt.preview.intent);
      this.assertCp1SubjectArtifactsMatchInput(subjectArtifacts, expectedInput);
      primarySubjectDigest = expectedInput.expected_manifest_digest;

      // Require template-mandatory checks to be present and substantive (not `not_applicable`).
      const checksByCode = new Map(checks.map((c) => [c.check_code, c]));
      for (const requiredCode of expectedInput.required_check_codes) {
        const entry = checksByCode.get(requiredCode);
        if (!entry || entry.status === 'not_applicable') {
          throw new AppError(
            400,
            'INVALID_PAYLOAD',
            `CP-1 data_vocab checkpoint for template ${receipt.preview.intent.template_id} requires substantive check ${requiredCode}.`,
            {
              reason_code: 'CP1_REQUIRED_CHECK_MISSING_OR_INAPPLICABLE',
              check_code: requiredCode,
            },
          );
        }
      }

      // Executed atomically inside the repository's per-preparation lock/transaction so
      // concurrent CP-1 writes cannot lose an unresolved blocking check.
      assertCp1BeforeInsert = (priorCp1Desc) => {
        const unresolvedBlockingCodes = collectUnresolvedBlockingCheckCodes(
          priorCp1Desc.filter((item) => item.primary_subject_digest === primarySubjectDigest),
        );
        for (const blockedCode of unresolvedBlockingCodes) {
          const rechecked = checksByCode.get(blockedCode);
          if (
            !rechecked
            || rechecked.status === 'not_applicable'
            || (rechecked.status === 'failed' && !rechecked.blocking)
          ) {
            throw new AppError(
              409,
              'GATE_CONSTRAINT_FAILED',
              `CP-1 audit must explicitly recheck previously blocked check_code ${blockedCode} (cannot omit, mark not_applicable, or downgrade to non-blocking).`,
              {
                reason_code: 'CP1_UNRESOLVED_BLOCKER_RECHECK_REQUIRED',
                check_code: blockedCode,
              },
            );
          }
        }
      };
    } else if (request.checkpoint_kind === 'theory_proof') {
      const primaryProof = subjectArtifacts.find(
        (artifact) =>
          artifact.artifact_role === 'proof_manuscript'
          || artifact.artifact_role === 'formal_proof_script'
          || artifact.artifact_role === 'theorem_ledger',
      );
      if (!primaryProof) {
        throw new AppError(
          400,
          'INVALID_PAYLOAD',
          'CP-2 theory_proof checkpoint requires a primary proof artifact (proof_manuscript, formal_proof_script, or theorem_ledger).',
          { reason_code: 'CP2_PROOF_ARTIFACT_REQUIRED' },
        );
      }
      primarySubjectDigest = primaryProof.sha256_digest;
    } else {
      if (!request.writing_entry_packet_id?.trim() || !request.writing_delivery_hash?.trim()) {
        throw new AppError(
          400,
          'INVALID_PAYLOAD',
          'CP-4 manuscript_cold_read checkpoint requires writing_entry_packet_id and writing_delivery_hash.',
          { reason_code: 'CP4_ANCHOR_FIELDS_REQUIRED' },
        );
      }
      const primaryManuscript = subjectArtifacts.find(
        (artifact) =>
          artifact.artifact_role === 'manuscript_source'
          || artifact.artifact_role === 'manuscript_pdf',
      );
      if (!primaryManuscript) {
        throw new AppError(
          400,
          'INVALID_PAYLOAD',
          'CP-4 manuscript_cold_read checkpoint requires a primary manuscript artifact (manuscript_source or manuscript_pdf).',
          { reason_code: 'CP4_MANUSCRIPT_ARTIFACT_REQUIRED' },
        );
      }
      if (!this.resultClaimDossierRepository) {
        throw new AppError(
          500,
          'INTERNAL_ERROR',
          'PaperImplementationResultClaimDossierRepository is not configured for CP-4 verification.',
        );
      }
      writingEntryPacketId = request.writing_entry_packet_id.trim();
      writingDeliveryHash = normalizeSha256(request.writing_delivery_hash);
      const packet = await this.resultClaimDossierRepository.findWritingEntryPacketById(
        implementationProjectId,
        writingEntryPacketId,
      );
      if (!packet) {
        throw new AppError(
          404,
          'NOT_FOUND',
          `WritingEntryPacket ${writingEntryPacketId} not found in project ${implementationProjectId}.`,
        );
      }
      if (packet.packet_status !== 'current') {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          `WritingEntryPacket ${writingEntryPacketId} is ${packet.packet_status}; CP-4 audits must bind to a current packet.`,
          { reason_code: 'WRITING_ENTRY_PACKET_NOT_CURRENT', packet_status: packet.packet_status },
        );
      }
      const delivery = readScientificWritingDelivery(packet);
      if (normalizeSha256(delivery.content_hash) !== writingDeliveryHash) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'CP-4 writing_delivery_hash does not match the committed ScientificWritingDelivery content_hash.',
          {
            reason_code: 'WRITING_DELIVERY_HASH_MISMATCH',
            expected_writing_delivery_hash: delivery.content_hash,
            observed_writing_delivery_hash: writingDeliveryHash,
          },
        );
      }
      primarySubjectDigest = primaryManuscript.sha256_digest;
    }

    const recordContentHash = computeRecordContentHash({
      preparation_id: preparationId,
      preparation_preview_hash: preparationPreviewHash,
      preparation_source_hash: preparationSourceHash,
      resolved_materials_hash: resolvedMaterialsHash,
      writing_entry_packet_id: writingEntryPacketId,
      writing_delivery_hash: writingDeliveryHash,
      primary_subject_digest: primarySubjectDigest,
    });

    const now = this.now();
    const record: AuditCheckpointRecord = {
      audit_checkpoint_id: request.audit_checkpoint_id?.trim() || this.idFactory(),
      implementation_project_id: implementationProjectId,
      checkpoint_kind: request.checkpoint_kind,
      validation_cycle_id: validationCycleId,
      preparation_id: preparationId,
      preparation_preview_hash: preparationPreviewHash,
      preparation_source_hash: preparationSourceHash,
      resolved_materials_hash: resolvedMaterialsHash,
      writing_entry_packet_id: writingEntryPacketId,
      writing_delivery_hash: writingDeliveryHash,
      primary_subject_digest: primarySubjectDigest,
      business_idempotency_key: businessKey,
      auditor_actor_type: request.auditor_actor_type,
      auditor_actor_id: auditorActorId,
      auditor_profile: auditorProfile,
      subject_artifacts: subjectArtifacts,
      checks,
      machine_verdict: machineVerdict,
      summary,
      record_content_hash: recordContentHash,
      confirmation_record_id: null,
      signed_off_at: null,
      created_at: now,
      updated_at: now,
    };

    return this.auditCheckpointRepository.createAuditCheckpointRecord(record, {
      assertBeforeInsert: assertCp1BeforeInsert,
    });
  }

  async getAuditCheckpointRecord(
    implementationProjectId: string,
    auditCheckpointId: string,
  ): Promise<AuditCheckpointRecord> {
    const project = await this.projectRepository.findProjectById(implementationProjectId);
    if (!project) {
      throw new AppError(404, 'NOT_FOUND', `ImplementationProject ${implementationProjectId} not found.`);
    }
    const found = await this.auditCheckpointRepository.findAuditCheckpointRecordById(
      implementationProjectId,
      auditCheckpointId,
    );
    if (!found) {
      throw new AppError(
        404,
        'NOT_FOUND',
        `AuditCheckpointRecord ${auditCheckpointId} not found in project ${implementationProjectId}.`,
      );
    }
    return found;
  }

  async listAuditCheckpointRecords(
    implementationProjectId: string,
    filter: ListAuditCheckpointRecordsQuery = {},
  ): Promise<AuditCheckpointRecord[]> {
    const project = await this.projectRepository.findProjectById(implementationProjectId);
    if (!project) {
      throw new AppError(404, 'NOT_FOUND', `ImplementationProject ${implementationProjectId} not found.`);
    }
    return this.auditCheckpointRepository.listAuditCheckpointRecords(implementationProjectId, filter);
  }

  async signOffAuditCheckpoint(
    implementationProjectId: string,
    auditCheckpointId: string,
    request: SignOffAuditCheckpointRequest,
  ): Promise<SignOffAuditCheckpointResponse> {
    const project = await this.projectRepository.findProjectById(implementationProjectId);
    if (!project) {
      throw new AppError(404, 'NOT_FOUND', `ImplementationProject ${implementationProjectId} not found.`);
    }
    return this.auditCheckpointRepository.bindHumanConfirmationSignOff({
      implementation_project_id: implementationProjectId,
      audit_checkpoint_id: auditCheckpointId,
      confirmation_record_id: request.confirmation_record_id.trim(),
      expected_title_card_id: project.title_card_id,
      signed_off_at: this.now(),
    });
  }

  private assertCp1SubjectArtifactsMatchInput(
    subjectArtifacts: readonly AuditCheckpointSubjectArtifact[],
    expected: Cp1ExpectedInputManifest,
  ): void {
    const aggregateEntries = subjectArtifacts.filter(
      (artifact) => artifact.artifact_role === 'dataset_or_vocab_manifest',
    );
    const hasExactAggregate = aggregateEntries.length > 0 && aggregateEntries.every(
      (artifact) => artifact.sha256_digest === expected.expected_manifest_digest,
    );
    if (aggregateEntries.length > 0 && !hasExactAggregate) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'CP-1 dataset_or_vocab_manifest digest does not match the accepted preparation input checksums.',
        {
          reason_code: 'CP1_SUBJECT_MANIFEST_MISMATCH',
          expected_manifest_digest: expected.expected_manifest_digest,
        },
      );
    }

    const componentEntries = Object.entries(expected.required_component_digests);
    let matchedAllComponents = componentEntries.length > 0;
    for (const [componentRole, expectedDigest] of componentEntries) {
      const matchingByRole = subjectArtifacts.filter(
        (artifact) => artifact.artifact_role === componentRole,
      );
      if (matchingByRole.length > 0) {
        if (matchingByRole.some((artifact) => artifact.sha256_digest !== expectedDigest)) {
          throw new AppError(
            409,
            'GATE_CONSTRAINT_FAILED',
            `CP-1 ${componentRole} digest does not match the accepted preparation checksum.`,
            {
              reason_code: 'CP1_SUBJECT_MANIFEST_MISMATCH',
              artifact_role: componentRole,
              expected_digest: expectedDigest,
            },
          );
        }
      } else {
        matchedAllComponents = false;
      }
    }

    if (!hasExactAggregate && !matchedAllComponents) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'CP-1 subject_artifacts must bind either dataset_or_vocab_manifest (matching the server-derived preparation manifest digest) or every required preparation component manifest checksum.',
        {
          reason_code: 'CP1_SUBJECT_MANIFEST_MISMATCH',
          expected_manifest_digest: expected.expected_manifest_digest,
          required_component_digests: expected.required_component_digests,
        },
      );
    }
  }
}

function collectUnresolvedBlockingCheckCodes(
  recordsDesc: readonly AuditCheckpointRecord[],
): Set<string> {
  // Replay oldest -> newest so a later explicit `passed` clears an earlier blocking `failed`.
  const chronological = [...recordsDesc].reverse();
  const unresolved = new Set<string>();
  for (const record of chronological) {
    for (const check of record.checks) {
      if (check.status === 'failed' && check.blocking) {
        unresolved.add(check.check_code);
      } else if (check.status === 'passed') {
        unresolved.delete(check.check_code);
      }
    }
  }
  return unresolved;
}
