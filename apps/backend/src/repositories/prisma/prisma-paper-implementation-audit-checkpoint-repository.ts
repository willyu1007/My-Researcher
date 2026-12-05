import {
  Prisma,
  type PaperImplementationAuditCheckpointRecord as AuditCheckpointRow,
  type PaperImplementationHumanConfirmationRecord as HumanConfirmationRow,
  type PrismaClient,
} from '@prisma/client';
import type {
  AuditCheckpointCheckEntry,
  AuditCheckpointRecord,
  AuditCheckpointSubjectArtifact,
  ListAuditCheckpointRecordsQuery,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-audit-checkpoint-contracts';
import type {
  HumanConfirmationRecord,
  HumanConfirmationReviewedSource,
  PaperImplementationHumanConfirmationScope,
  PaperImplementationHumanConfirmationStatus,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-human-confirmation-contracts';
import type {
  TopicSelectionActorType,
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';

import { AppError } from '../../errors/app-error.js';
import { validateAuditCheckpointHumanConfirmation } from '../in-memory-paper-implementation-audit-checkpoint-repository.js';

function isPrismaSerializationError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2034') return true;
    const metaCode = (error.meta as { code?: unknown } | undefined)?.code;
    if (error.code === 'P2010' && metaCode === '40001') return true;
  }
  if (typeof error === 'object' && error !== null && !(error instanceof AppError)) {
    const code = (error as { code?: unknown }).code;
    if (code === '40001') return true;
  }
  return false;
}
import type {
  BindAuditCheckpointSignOffInput,
  CreateAuditCheckpointRecordOptions,
  PaperImplementationAuditCheckpointRepository,
} from '../paper-implementation-audit-checkpoint.repository.js';

function asArray<T>(value: Prisma.JsonValue): T[] {
  return Array.isArray(value) ? (value as unknown as T[]) : [];
}

function asNullableRef(value: Prisma.JsonValue | null): TopicSelectionFunctionalRef | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as unknown as TopicSelectionFunctionalRef)
    : null;
}

function toJsonValue(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function toAuditCheckpointRecord(row: AuditCheckpointRow): AuditCheckpointRecord {
  return {
    audit_checkpoint_id: row.id,
    append_sequence: row.appendSequence,
    implementation_project_id: row.implementationProjectId,
    checkpoint_kind: row.checkpointKind as AuditCheckpointRecord['checkpoint_kind'],
    validation_cycle_id: row.validationCycleId ?? null,
    preparation_id: row.preparationId ?? null,
    preparation_preview_hash: row.preparationPreviewHash ?? null,
    preparation_source_hash: row.preparationSourceHash ?? null,
    resolved_materials_hash: row.resolvedMaterialsHash ?? null,
    writing_entry_packet_id: row.writingEntryPacketId ?? null,
    writing_delivery_hash: row.writingDeliveryHash ?? null,
    primary_subject_digest: row.primarySubjectDigest,
    business_idempotency_key: row.businessIdempotencyKey,
    auditor_actor_type: row.auditorActorType as TopicSelectionActorType,
    auditor_actor_id: row.auditorActorId ?? null,
    auditor_profile: row.auditorProfile ?? null,
    subject_artifacts: asArray<AuditCheckpointSubjectArtifact>(row.subjectArtifacts),
    checks: asArray<AuditCheckpointCheckEntry>(row.checks),
    machine_verdict: row.machineVerdict as AuditCheckpointRecord['machine_verdict'],
    summary: row.summary,
    record_content_hash: row.recordContentHash,
    confirmation_record_id: row.confirmationRecordId ?? null,
    signed_off_at: row.signedOffAt?.toISOString() ?? null,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

function toHumanConfirmationRecord(row: HumanConfirmationRow): HumanConfirmationRecord {
  return {
    confirmation_record_id: row.id,
    implementation_project_id: row.implementationProjectId,
    confirmation_scope: row.confirmationScope as PaperImplementationHumanConfirmationScope,
    target_refs: asArray<TopicSelectionFunctionalRef>(row.targetRefs),
    reviewed_sources: asArray<HumanConfirmationReviewedSource>(row.reviewedSources),
    transition_attempt_ref: asNullableRef(row.transitionAttemptRef),
    gate_result_refs: asArray<TopicSelectionFunctionalRef>(row.gateResultRefs),
    rationale: row.rationale,
    reviewed_claim_statement_hash: row.reviewedClaimStatementHash ?? null,
    confirmed_by_actor_type: row.confirmedByActorType as TopicSelectionActorType,
    confirmed_by_actor_id: row.confirmedByActorId ?? null,
    policy_version_id: row.policyVersionId ?? null,
    status: row.status as PaperImplementationHumanConfirmationStatus,
    status_reason: row.statusReason ?? null,
    consumed_at: row.consumedAt?.toISOString() ?? null,
    consumed_by_ref: asNullableRef(row.consumedByRef),
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt?.toISOString() ?? null,
  };
}

function isPrismaKnownError(
  error: unknown,
  code: string,
): error is Prisma.PrismaClientKnownRequestError {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

export class PrismaPaperImplementationAuditCheckpointRepository
implements PaperImplementationAuditCheckpointRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createAuditCheckpointRecord(
    record: AuditCheckpointRecord,
    options?: CreateAuditCheckpointRecordOptions,
  ): Promise<{ checkpoint: AuditCheckpointRecord; replayed: boolean }> {
    const createData = {
      id: record.audit_checkpoint_id,
      implementationProjectId: record.implementation_project_id,
      checkpointKind: record.checkpoint_kind,
      validationCycleId: record.validation_cycle_id,
      preparationId: record.preparation_id,
      preparationPreviewHash: record.preparation_preview_hash,
      preparationSourceHash: record.preparation_source_hash,
      resolvedMaterialsHash: record.resolved_materials_hash,
      writingEntryPacketId: record.writing_entry_packet_id,
      writingDeliveryHash: record.writing_delivery_hash,
      primarySubjectDigest: record.primary_subject_digest,
      businessIdempotencyKey: record.business_idempotency_key,
      auditorActorType: record.auditor_actor_type,
      auditorActorId: record.auditor_actor_id,
      auditorProfile: record.auditor_profile,
      subjectArtifacts: toJsonValue(record.subject_artifacts),
      checks: toJsonValue(record.checks),
      machineVerdict: record.machine_verdict,
      summary: record.summary,
      recordContentHash: record.record_content_hash,
      confirmationRecordId: record.confirmation_record_id,
      signedOffAt: record.signed_off_at ? new Date(record.signed_off_at) : null,
      createdAt: new Date(record.created_at),
      updatedAt: new Date(record.updated_at),
    };

    const maxRetries = 3;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          // For CP-1 data_vocab audits bound to a preparation, acquire a shared row-level
          // fence on the preparation receipt (also touched by `startRealProviderExecution`)
          // so concurrent CP-1 writes serialize their blocker recheck and concurrent execution
          // launches cannot miss a newly committed blocker.
          if (record.checkpoint_kind === 'data_vocab' && record.preparation_id) {
            const fenced = await tx.$executeRaw(Prisma.sql`
              UPDATE "PaperImplementationExperimentPreparationReceipt"
              SET "leaseVersion" = "leaseVersion"
              WHERE "id" = ${record.preparation_id}
                AND "implementationProjectId" = ${record.implementation_project_id}
                AND "validationCycleId" = ${record.validation_cycle_id}
            `);
            if (fenced !== 1) {
              throw new AppError(
                409,
                'GATE_CONSTRAINT_FAILED',
                'Audit checkpoint anchor reference does not exist in the specified project scope.',
                { reason_code: 'AUDIT_CHECKPOINT_ANCHOR_INVALID' },
              );
            }
          }

          const existing = await tx.paperImplementationAuditCheckpointRecord.findUnique({
            where: {
              implementationProjectId_businessIdempotencyKey: {
                implementationProjectId: record.implementation_project_id,
                businessIdempotencyKey: record.business_idempotency_key,
              },
            },
          });
          if (existing) {
            if (
              existing.recordContentHash === record.record_content_hash
              && existing.checkpointKind === record.checkpoint_kind
            ) {
              return { checkpoint: toAuditCheckpointRecord(existing), replayed: true };
            }
            throw new AppError(
              409,
              'VERSION_CONFLICT',
              `Audit checkpoint business_idempotency_key ${record.business_idempotency_key} was reused with a changed payload.`,
              {
                reason_code: 'AUDIT_CHECKPOINT_IDEMPOTENCY_CONFLICT',
                existing_audit_checkpoint_id: existing.id,
              },
            );
          }

          if (record.checkpoint_kind === 'data_vocab' && record.preparation_id && options?.assertBeforeInsert) {
            const priorRows = await tx.paperImplementationAuditCheckpointRecord.findMany({
              where: {
                implementationProjectId: record.implementation_project_id,
                checkpointKind: 'data_vocab',
                preparationId: record.preparation_id,
              },
              orderBy: [{ appendSequence: 'desc' }],
            });
            options.assertBeforeInsert(priorRows.map(toAuditCheckpointRecord));
          }

          const created = await tx.paperImplementationAuditCheckpointRecord.create({
            data: createData,
          });
          return { checkpoint: toAuditCheckpointRecord(created), replayed: false };
        }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
      } catch (error) {
        if (isPrismaSerializationError(error) && attempt < maxRetries) {
          continue;
        }
        if (isPrismaKnownError(error, 'P2002')) {
          const raced = await this.prisma.paperImplementationAuditCheckpointRecord.findUnique({
            where: {
              implementationProjectId_businessIdempotencyKey: {
                implementationProjectId: record.implementation_project_id,
                businessIdempotencyKey: record.business_idempotency_key,
              },
            },
          });
          if (raced) {
            if (
              raced.recordContentHash === record.record_content_hash
              && raced.checkpointKind === record.checkpoint_kind
            ) {
              return { checkpoint: toAuditCheckpointRecord(raced), replayed: true };
            }
            throw new AppError(
              409,
              'VERSION_CONFLICT',
              `Audit checkpoint business_idempotency_key ${record.business_idempotency_key} was reused with a changed payload.`,
              {
                reason_code: 'AUDIT_CHECKPOINT_IDEMPOTENCY_CONFLICT',
                existing_audit_checkpoint_id: raced.id,
              },
            );
          }
          throw new AppError(
            409,
            'VERSION_CONFLICT',
            `AuditCheckpointRecord ${record.audit_checkpoint_id} already exists.`,
            { reason_code: 'AUDIT_CHECKPOINT_ID_CONFLICT' },
          );
        }
        if (isPrismaKnownError(error, 'P2003')) {
          throw new AppError(
            409,
            'GATE_CONSTRAINT_FAILED',
            'Audit checkpoint anchor reference does not exist in the specified project scope.',
            { reason_code: 'AUDIT_CHECKPOINT_ANCHOR_INVALID' },
          );
        }
        throw error;
      }
    }
    throw new AppError(
      409,
      'VERSION_CONFLICT',
      'Audit checkpoint creation could not complete due to concurrent updates.',
      { reason_code: 'AUDIT_CHECKPOINT_CONCURRENT_CONFLICT' },
    );
  }

  async findAuditCheckpointByBusinessKey(
    implementationProjectId: string,
    businessIdempotencyKey: string,
  ): Promise<AuditCheckpointRecord | null> {
    const row = await this.prisma.paperImplementationAuditCheckpointRecord.findUnique({
      where: {
        implementationProjectId_businessIdempotencyKey: {
          implementationProjectId,
          businessIdempotencyKey,
        },
      },
    });
    return row ? toAuditCheckpointRecord(row) : null;
  }

  async findAuditCheckpointRecordById(
    implementationProjectId: string,
    auditCheckpointId: string,
  ): Promise<AuditCheckpointRecord | null> {
    const row = await this.prisma.paperImplementationAuditCheckpointRecord.findFirst({
      where: {
        id: auditCheckpointId,
        implementationProjectId,
      },
    });
    return row ? toAuditCheckpointRecord(row) : null;
  }

  async listAuditCheckpointRecords(
    implementationProjectId: string,
    filter: ListAuditCheckpointRecordsQuery = {},
  ): Promise<AuditCheckpointRecord[]> {
    const rows = await this.prisma.paperImplementationAuditCheckpointRecord.findMany({
      where: {
        implementationProjectId,
        ...(filter.checkpoint_kind ? { checkpointKind: filter.checkpoint_kind } : {}),
        ...(filter.validation_cycle_id ? { validationCycleId: filter.validation_cycle_id } : {}),
        ...(filter.preparation_id ? { preparationId: filter.preparation_id } : {}),
        ...(filter.writing_entry_packet_id ? { writingEntryPacketId: filter.writing_entry_packet_id } : {}),
      },
      orderBy: [{ appendSequence: 'desc' }],
    });
    return rows.map(toAuditCheckpointRecord);
  }

  async findLatestCp1AuditForPreparation(
    implementationProjectId: string,
    preparationId: string,
  ): Promise<AuditCheckpointRecord | null> {
    const row = await this.prisma.paperImplementationAuditCheckpointRecord.findFirst({
      where: {
        implementationProjectId,
        checkpointKind: 'data_vocab',
        preparationId,
      },
      orderBy: [{ appendSequence: 'desc' }],
    });
    return row ? toAuditCheckpointRecord(row) : null;
  }

  async bindHumanConfirmationSignOff(
    input: BindAuditCheckpointSignOffInput,
  ): Promise<{ checkpoint: AuditCheckpointRecord; replayed: boolean }> {
    const maxRetries = 3;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          // Lock the target checkpoint row first so concurrent sign-offs (identical or
          // competing) always observe the committed post-winner binding before validating
          // the confirmation record.
          await tx.$queryRaw(Prisma.sql`
            SELECT "id"
            FROM "PaperImplementationAuditCheckpointRecord"
            WHERE "id" = ${input.audit_checkpoint_id}
              AND "implementationProjectId" = ${input.implementation_project_id}
            FOR UPDATE
          `);
          const checkpointRow = await tx.paperImplementationAuditCheckpointRecord.findFirst({
            where: {
              id: input.audit_checkpoint_id,
              implementationProjectId: input.implementation_project_id,
            },
          });
          if (!checkpointRow) {
            throw new AppError(
              404,
              'NOT_FOUND',
              `AuditCheckpointRecord ${input.audit_checkpoint_id} not found in project ${input.implementation_project_id}.`,
            );
          }
          const checkpoint = toAuditCheckpointRecord(checkpointRow);
          if (checkpoint.confirmation_record_id) {
            if (checkpoint.confirmation_record_id === input.confirmation_record_id) {
              return { checkpoint, replayed: true };
            }
            throw new AppError(
              409,
              'VERSION_CONFLICT',
              `AuditCheckpointRecord ${checkpoint.audit_checkpoint_id} is already signed off by ${checkpoint.confirmation_record_id}.`,
              { reason_code: 'AUDIT_CHECKPOINT_ALREADY_SIGNED_OFF' },
            );
          }
          if (checkpoint.machine_verdict === 'blocked') {
            throw new AppError(
              409,
              'GATE_CONSTRAINT_FAILED',
              `Blocked AuditCheckpointRecord ${checkpoint.audit_checkpoint_id} cannot be signed off until blocking defects are fixed and re-audited.`,
              { reason_code: 'AUDIT_CHECKPOINT_BLOCKED' },
            );
          }

          const confirmationRow = await tx.paperImplementationHumanConfirmationRecord.findFirst({
            where: {
              id: input.confirmation_record_id,
              implementationProjectId: input.implementation_project_id,
            },
          });
          validateAuditCheckpointHumanConfirmation(
            checkpoint,
            confirmationRow ? toHumanConfirmationRecord(confirmationRow) : null,
            input.expected_title_card_id,
          );

          const signedOffDate = new Date(input.signed_off_at);
          const consumed = await tx.paperImplementationHumanConfirmationRecord.updateMany({
            where: {
              id: input.confirmation_record_id,
              implementationProjectId: input.implementation_project_id,
              status: 'active',
              consumedAt: null,
            },
            data: {
              consumedAt: signedOffDate,
              consumedByRef: toJsonValue({
                ref_type: 'audit_checkpoint',
                ref_id: checkpoint.audit_checkpoint_id,
                version_id: checkpoint.record_content_hash,
              }),
              updatedAt: signedOffDate,
            },
          });
          if (consumed.count !== 1) {
            const latest = await tx.paperImplementationAuditCheckpointRecord.findFirst({
              where: {
                id: input.audit_checkpoint_id,
                implementationProjectId: input.implementation_project_id,
              },
            });
            if (latest?.confirmationRecordId === input.confirmation_record_id) {
              return { checkpoint: toAuditCheckpointRecord(latest), replayed: true };
            }
            throw new AppError(
              409,
              'VERSION_CONFLICT',
              'Human confirmation was concurrently consumed or invalidated.',
              { reason_code: 'AUDIT_CHECKPOINT_CONFIRMATION_ALREADY_CONSUMED' },
            );
          }

          const bound = await tx.paperImplementationAuditCheckpointRecord.updateMany({
            where: {
              id: input.audit_checkpoint_id,
              implementationProjectId: input.implementation_project_id,
              confirmationRecordId: null,
            },
            data: {
              confirmationRecordId: input.confirmation_record_id,
              signedOffAt: signedOffDate,
              updatedAt: signedOffDate,
            },
          });
          if (bound.count !== 1) {
            // Re-read inside tx to distinguish exact replay from conflicting concurrent sign-off.
            const latest = await tx.paperImplementationAuditCheckpointRecord.findFirst({
              where: {
                id: input.audit_checkpoint_id,
                implementationProjectId: input.implementation_project_id,
              },
            });
            if (latest?.confirmationRecordId === input.confirmation_record_id) {
              return { checkpoint: toAuditCheckpointRecord(latest), replayed: true };
            }
            throw new AppError(
              409,
              'VERSION_CONFLICT',
              `AuditCheckpointRecord ${input.audit_checkpoint_id} was concurrently signed off.`,
              { reason_code: 'AUDIT_CHECKPOINT_ALREADY_SIGNED_OFF' },
            );
          }

          const updated = await tx.paperImplementationAuditCheckpointRecord.findUniqueOrThrow({
            where: { id: input.audit_checkpoint_id },
          });
          return { checkpoint: toAuditCheckpointRecord(updated), replayed: false };
        }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
      } catch (error) {
        if (isPrismaSerializationError(error) && attempt < maxRetries) {
          continue;
        }
        if (isPrismaKnownError(error, 'P2002')) {
          throw new AppError(
            409,
            'VERSION_CONFLICT',
            'Human confirmation is already bound to an audit checkpoint.',
            { reason_code: 'AUDIT_CHECKPOINT_CONFIRMATION_ALREADY_CONSUMED' },
          );
        }
        throw error;
      }
    }
    throw new AppError(
      409,
      'VERSION_CONFLICT',
      'Audit checkpoint sign-off conflicted under concurrent updates; please retry.',
    );
  }
}
