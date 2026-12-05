import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient, type PaperImplementationScientificInterpretationInvocationReceipt as Row } from '@prisma/client';
import { hashExperimentPreparation } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import type { PaperImplementationRuntimeArtifactEnvelope, PaperImplementationRuntimeAdmissionRecord, RunPaperImplementationResultAnalysisRuntimeRequest } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import { sha256Text, stableStringify } from '../../services/literature-content-processing-utils.js';
import type { ScientificInterpretationInvocationRepository, ScientificInterpretationInvocationReceipt as Receipt, ScientificInterpretationInvocationSubject as Subject } from '../scientific-interpretation-invocation.repository.js';
import type { LlmSingleRequestSnapshot } from '../../services/llm-gateway.js';
import type { ResultAnalysisScientificInvocationSnapshot, RoleInvocationOutcome, PaperImplementationResultAnalysisRuntimeResult } from '../../services/paper-implementation-result-analysis-runtime-service.js';
import { invocationConflict } from '../scientific-interpretation-invocation.repository.js';
import { mapPreparationReceipt } from './prisma-experiment-preparation-repository.js';

const PURPOSE = 'scientific-closure-interpretation@v1';
const LEASE_MS = 120_000;
const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const hash = (value: unknown) => hashExperimentPreparation(json(value));
function decode<T>(value: Prisma.JsonValue | null, expected: string | null): T | null {
  if (value === null && expected === null) return null;
  if (value === null || !expected || hash(value) !== expected) throw invocationConflict('SCIENTIFIC_INVOCATION_INTEGRITY_CONFLICT');
  return value as T;
}
function map(row: Row): Receipt {
  if (sha256Text(stableStringify(row.inputJson)) !== row.inputHash) throw invocationConflict('SCIENTIFIC_INVOCATION_INPUT_CONFLICT');
  const snapshot = decode<ResultAnalysisScientificInvocationSnapshot>(row.snapshotJson, row.snapshotHash);
  if (snapshot && (snapshot.runtime_base.runId !== row.runtimeRunId
    || snapshot.runtime_base.implementationProjectId !== row.implementationProjectId
    || snapshot.request.target_ref.ref_id !== row.validationCycleId)) throw invocationConflict('SCIENTIFIC_INVOCATION_SCOPE_CONFLICT');
  if (row.requestJson !== null && row.requestHash !== hash({ input_hash: row.inputHash, snapshot_hash: row.snapshotHash, effective_request: row.requestJson })) {
    throw invocationConflict('SCIENTIFIC_INVOCATION_INTEGRITY_CONFLICT');
  }
  decode<PaperImplementationRuntimeArtifactEnvelope>(row.rolePlanJson, row.rolePlanHash);
  decode<PaperImplementationRuntimeArtifactEnvelope>(row.finalPlanJson, row.finalPlanHash);
  return { id: row.id, implementation_project_id: row.implementationProjectId, validation_cycle_id: row.validationCycleId,
    preparation_id: row.preparationId, watermark_hash: row.watermarkHash, execution_sequence: row.executionSequence,
    input_hash: row.inputHash, command_input: row.inputJson as unknown as RunPaperImplementationResultAnalysisRuntimeRequest,
    runtime_run_id: row.runtimeRunId, accepted_at: row.acceptedAt.toISOString(),
    lease_owner: row.leaseOwner, lease_version: row.leaseVersion, lease_expires_at: row.leaseExpiresAt?.toISOString() ?? null,
    dispatched_at: row.dispatchedAt?.toISOString() ?? null,
    snapshot, invocation: decode<RoleInvocationOutcome>(row.invocationJson, row.invocationHash),
    result: decode<PaperImplementationResultAnalysisRuntimeResult>(row.resultJson, row.resultHash), last_error_code: row.lastErrorCode };
}
function whereSubject(subject: Subject): Prisma.PaperImplementationScientificInterpretationInvocationReceiptWhereInput {
  return { implementationProjectId: subject.implementation_project_id, validationCycleId: subject.validation_cycle_id,
    watermarkHash: subject.watermark_hash, purpose: PURPOSE,
    ...(subject.new_execution ? { businessIdempotencyKey: `retry:${subject.new_execution.business_idempotency_key}`,
      previousReceiptId: subject.new_execution.previous_receipt_id } : { executionSequence: 1 }) };
}
function fence(receipt: Receipt) {
  return { id: receipt.id, leaseOwner: receipt.lease_owner, leaseVersion: receipt.lease_version, resultHash: null };
}

export class PrismaScientificInterpretationInvocationRepository implements ScientificInterpretationInvocationRepository {
  constructor(private readonly prisma: PrismaClient, private readonly now: () => Date = () => new Date()) {}
  async find(subject: Subject) {
    if (!await this.hasPreparationBinding(subject.implementation_project_id, subject.validation_cycle_id)) return null;
    const row = await this.prisma.paperImplementationScientificInterpretationInvocationReceipt.findFirst({ where: whereSubject(subject) });
    return row ? map(row) : null;
  }
  async listByCycle(projectId: string, cycleId: string) {
    if (!await this.hasPreparationBinding(projectId, cycleId)) return [];
    return (await this.prisma.paperImplementationScientificInterpretationInvocationReceipt.findMany({
      where: { implementationProjectId: projectId, validationCycleId: cycleId }, orderBy: [{ acceptedAt: 'asc' }, { id: 'asc' }],
    })).map(map);
  }
  async listCycleArtifactWatermarks(projectId: string, cycleId: string) {
    if (!await this.hasPreparationBinding(projectId, cycleId)) return [];
    const rows = await this.prisma.paperImplementationScientificInterpretationInvocationReceipt.findMany({
      where: {
        implementationProjectId: projectId,
        validationCycleId: cycleId,
        finalArtifactId: { not: null },
      },
      orderBy: [{ acceptedAt: 'asc' }, { id: 'asc' }],
      select: {
        finalArtifactId: true,
        watermarkHash: true,
      },
    });
    return rows
      .filter((row): row is { finalArtifactId: string; watermarkHash: string } => typeof row.finalArtifactId === 'string')
      .map((row) => ({
        final_artifact_id: row.finalArtifactId,
        watermark_hash: row.watermarkHash,
      }));
  }
  async listPreparationIds(projectId: string, cycleId: string) {
    if (!await this.hasPreparationBinding(projectId, cycleId)) return [];
    const rows = await this.prisma.paperImplementationExperimentPreparationReceipt.findMany({ where: {
      implementationProjectId: projectId, validationCycleId: cycleId, completedRevisionId: { not: null },
    }, include: { revision: { include: { branch: true } } }, orderBy: { id: 'asc' } });
    return rows.flatMap((row) => {
      const receipt = mapPreparationReceipt(row);
      if (row.revision?.branch.currentRevisionId !== receipt.completed_revision_id) return [];
      const snapshot = row.revision.workOrderSnapshotJson;
      const binding = snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? snapshot.preparation_binding : null;
      if (!binding || typeof binding !== 'object' || Array.isArray(binding) || binding.preparation_id !== row.id
        || binding.preview_hash !== receipt.preview.preview_hash || binding.source_hash !== receipt.preview.source_hash) {
        throw invocationConflict('SCIENTIFIC_INVOCATION_PREPARATION_BINDING_CONFLICT');
      }
      return [row.id];
    });
  }
  async accept(subject: Subject, preparationIds: string[], input: RunPaperImplementationResultAnalysisRuntimeRequest, inputHash: string, retry = 0): Promise<Receipt> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.paperImplementationScientificInterpretationInvocationReceipt.findFirst({ where: whereSubject(subject) });
        if (existing) {
          if (existing.inputHash !== inputHash) throw invocationConflict('SCIENTIFIC_INVOCATION_INPUT_CONFLICT');
          return map(existing);
        }
        if (!preparationIds.length) throw invocationConflict('SCIENTIFIC_INVOCATION_PREPARATION_REQUIRED');
        let sequence = 1;
        if (subject.new_execution) {
          const previous = await tx.paperImplementationScientificInterpretationInvocationReceipt.findFirst({ where: {
            id: subject.new_execution.previous_receipt_id, implementationProjectId: subject.implementation_project_id,
            validationCycleId: subject.validation_cycle_id, watermarkHash: subject.watermark_hash, purpose: PURPOSE,
          } });
          if (!previous || (!previous.resultHash && !previous.dispatchedAt && !previous.lastErrorCode)
            || (previous.leaseOwner && previous.leaseExpiresAt && previous.leaseExpiresAt > this.now())) {
            throw invocationConflict('SCIENTIFIC_INVOCATION_RETRY_NOT_READY');
          }
          sequence = previous.executionSequence + 1;
        }
        const id = `pi_scientific_invocation_${randomUUID()}`;
        const commandKey = subject.new_execution ? `retry:${subject.new_execution.business_idempotency_key}`
          : `initial:${hash({ project: subject.implementation_project_id, cycle: subject.validation_cycle_id, watermark: subject.watermark_hash, purpose: PURPOSE })}`;
        return map(await tx.paperImplementationScientificInterpretationInvocationReceipt.create({ data: {
          id, implementationProjectId: subject.implementation_project_id, validationCycleId: subject.validation_cycle_id,
          preparationId: preparationIds[0]!, watermarkHash: subject.watermark_hash, purpose: PURPOSE,
          executionSequence: sequence, businessIdempotencyKey: commandKey, previousReceiptId: subject.new_execution?.previous_receipt_id,
          inputHash, inputJson: json(input), runtimeRunId: `${id}.runtime`, acceptedAt: this.now(),
        } }));
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code) && retry < 3) {
        return this.accept(subject, preparationIds, input, inputHash, retry + 1);
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw invocationConflict('SCIENTIFIC_INVOCATION_COMMAND_CONFLICT');
      }
      throw error;
    }
  }
  async claim(id: string, owner: string) {
    const now = this.now();
    const result = await this.prisma.paperImplementationScientificInterpretationInvocationReceipt.updateMany({ where: {
      id, resultHash: null, AND: [{ OR: [{ dispatchedAt: null }, { invocationHash: { not: null } }] },
        { OR: [{ leaseOwner: null }, { leaseExpiresAt: { lte: now } }] }],
    }, data: { leaseOwner: owner, leaseVersion: { increment: 1 }, leaseExpiresAt: new Date(now.getTime() + LEASE_MS), lastErrorCode: null } });
    const row = await this.prisma.paperImplementationScientificInterpretationInvocationReceipt.findUniqueOrThrow({ where: { id } });
    if (!result.count) throw invocationConflict(row.dispatchedAt && !row.invocationHash
      && (!row.leaseOwner || !row.leaseExpiresAt || row.leaseExpiresAt <= now)
      ? 'SCIENTIFIC_INTERPRETATION_AMBIGUOUS_EXTERNAL_EFFECT' : 'SCIENTIFIC_INVOCATION_LEASE_CONFLICT', id);
    return map(row);
  }
  async saveSnapshot(receipt: Receipt, snapshot: ResultAnalysisScientificInvocationSnapshot) {
    await this.update(receipt, { snapshotJson: json(snapshot), snapshotHash: hash(snapshot) }, { dispatchedAt: null,
      leaseExpiresAt: { gt: this.now() }, snapshotHash: null });
  }
  async dispatch(receipt: Receipt, request: LlmSingleRequestSnapshot) {
    await this.update(receipt, { dispatchedAt: this.now(), requestJson: json(request),
      requestHash: hash({ input_hash: receipt.input_hash, snapshot_hash: hash(receipt.snapshot), effective_request: request }) },
    { dispatchedAt: null, snapshotHash: { not: null }, leaseExpiresAt: { gt: this.now() } });
  }
  async saveInvocation(receipt: Receipt, invocation: RoleInvocationOutcome) {
    await this.update(receipt, { invocationJson: json(invocation), invocationHash: hash(invocation) }, { invocationHash: null });
  }
  async planArtifact(receipt: Receipt, artifact: PaperImplementationRuntimeArtifactEnvelope) {
    const row = await this.prisma.paperImplementationScientificInterpretationInvocationReceipt.findUniqueOrThrow({ where: { id: receipt.id } });
    map(row);
    const role = artifact.artifact_scope === 'role';
    const existing = decode<PaperImplementationRuntimeArtifactEnvelope>(role ? row.rolePlanJson : row.finalPlanJson, role ? row.rolePlanHash : row.finalPlanHash);
    if (existing) return existing;
    await this.update(receipt, role ? { rolePlanJson: json(artifact), rolePlanHash: hash(artifact) }
      : { finalPlanJson: json(artifact), finalPlanHash: hash(artifact) });
    return artifact;
  }
  async markArtifact(receipt: Receipt, artifact: PaperImplementationRuntimeArtifactEnvelope, admission: PaperImplementationRuntimeAdmissionRecord) {
    await this.update(receipt, artifact.artifact_scope === 'role'
      ? { roleArtifactId: artifact.runtime_artifact_id, roleAdmissionId: admission.admission_record_id }
      : { finalArtifactId: artifact.runtime_artifact_id, finalAdmissionId: admission.admission_record_id });
  }
  async complete(receipt: Receipt, result: PaperImplementationResultAnalysisRuntimeResult) {
    if (result.run_id !== receipt.runtime_run_id) throw invocationConflict('SCIENTIFIC_INVOCATION_SCOPE_CONFLICT');
    await this.update(receipt, { resultJson: json(result), resultHash: hash(result), leaseOwner: null, leaseExpiresAt: null });
  }
  async release(receipt: Receipt, reason: string | null) {
    await this.prisma.paperImplementationScientificInterpretationInvocationReceipt.updateMany({ where: fence(receipt),
      data: { leaseOwner: null, leaseExpiresAt: null, lastErrorCode: reason } });
  }
  private async update(receipt: Receipt, data: Prisma.PaperImplementationScientificInterpretationInvocationReceiptUncheckedUpdateManyInput,
    extra: Prisma.PaperImplementationScientificInterpretationInvocationReceiptWhereInput = {}) {
    const result = await this.prisma.paperImplementationScientificInterpretationInvocationReceipt.updateMany({ where: { ...fence(receipt), ...extra }, data });
    if (!result.count) throw invocationConflict('SCIENTIFIC_INVOCATION_FENCE_CONFLICT');
  }

  private async hasPreparationBinding(projectId: string, cycleId: string) {
    // Legacy projects do not touch new receipt tables, including while the paired
    // deployment is disabled and its additive migrations have not reached a target.
    return !!await this.prisma.paperImplementationExperimentWorkOrderRevisionV2.findFirst({ where: {
      branch: { implementationProjectId: projectId, validationCycleId: cycleId },
      workOrderSnapshotJson: { path: ['preparation_binding'], not: Prisma.AnyNull },
    }, select: { id: true } });
  }
}
