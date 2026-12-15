import { randomUUID } from 'node:crypto';
import { Ajv } from 'ajv';
import { Prisma, type PrismaClient, type PaperImplementationExperimentPreparationReceipt as ReceiptRow } from '@prisma/client';
import {
  experimentPreparationPreviewSchema, hashExperimentPreparation, PAPER2_REPLAY_TEMPLATE, type ExperimentPreparationIntent,
  type ExperimentPreparationPreview, type ExperimentPreparationReceipt,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import { validationCycleFrameSchema, type ValidationCycleFrame } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-validation-contracts';
import {
  paperImplementationRuntimeArtifactEnvelopeSchema, paperImplementationRuntimeAdmissionRecordSchema,
  paperImplementationExperimentPlanningArtifactSchema, type PaperImplementationRuntimeArtifactEnvelope,
  type PaperImplementationRuntimeAdmissionRecord, type PaperImplementationExperimentPlanningArtifact,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import { resolvePreparationN7Source } from './experiment-preparation-n7-source.js';
import { assertN7ReviewActionAvailable, assertN7ReviewForNewAction, type N7QuestionContractPolicy } from '../../services/n7-question-review-binding.js';
import { replaySourceDesign } from '../../services/paper2-preparation-replay.js';
import { AppError } from '../../errors/app-error.js';
import { assertAdmittedPassedFinal } from '../../services/paper-implementation-runtime-artifact-consumption.js';
import { PREPARATION_RETRYABLE_REASONS, type ExperimentPreparationRepository, type PreparationCompletion, type PreparationContext } from '../experiment-preparation.repository.js';

type Client = PrismaClient | Prisma.TransactionClient;
const ajv = new Ajv({ strict: false, allErrors: true });
const frameValidator = ajv.compile<ValidationCycleFrame>(validationCycleFrameSchema);
const artifactValidator = ajv.compile<PaperImplementationRuntimeArtifactEnvelope>(paperImplementationRuntimeArtifactEnvelopeSchema);
const admissionValidator = ajv.compile<PaperImplementationRuntimeAdmissionRecord>(paperImplementationRuntimeAdmissionRecordSchema);
const planValidator = ajv.compile<PaperImplementationExperimentPlanningArtifact>(paperImplementationExperimentPlanningArtifactSchema);
const previewValidator = ajv.compile<ExperimentPreparationPreview>(experimentPreparationPreviewSchema);
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/gu, '');
export function preparationConflict(reason: string): AppError {
  return new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Experiment preparation is blocked.', { reason_code: reason });
}

/** Shared by preview, acceptance and the admission transaction; no network or LLM operations. */
export async function readPreparationContext(client: Client, projectId: string, cycleId: string,
  intent: ExperimentPreparationIntent, options?: { requireN7Source: boolean; allowPendingN7Action?: boolean },
  completedReplayRevision?: string | null): Promise<PreparationContext & {
    n7Source?: ReturnType<typeof resolvePreparationN7Source>;
  }> {
  const [project, cycle, closed] = await Promise.all([
    client.paperImplementationProject.findUnique({ where: { id: projectId } }),
    client.paperImplementationValidationCycle.findFirst({ where: { id: cycleId, implementationProjectId: projectId } }),
    client.paperImplementationValidationCycleClosureV2.findUnique({ where: { validationCycleId: cycleId } }),
  ]);
  if (!project || project.lifecycleStatus !== 'active' || !cycle || !['admitted', 'running'].includes(cycle.cycleStatus) || closed) {
    throw preparationConflict('PREPARATION_SCOPE_NOT_ADMITTED');
  }
  const frame: unknown = cycle.validationFrame;
  if (!frameValidator(frame)) throw preparationConflict('PREPARATION_SOURCE_INVALID');
  const ids = intent.assertion_refs.map((ref) => ref.ref_id);
  if (new Set(ids).size !== ids.length || intent.assertion_refs.some((ref) =>
    !['assertion', 'motiveassertion'].includes(normalize(ref.ref_type))
    || !frame.assertions_under_test.some((target) => target.ref_id === ref.ref_id
      && ['assertion', 'motiveassertion'].includes(normalize(target.ref_type))
      && (target.version_id == null || target.version_id === ref.version_id)))) {
    throw preparationConflict('PREPARATION_ASSERTION_SCOPE_CONFLICT');
  }
  const assertions = await client.paperImplementationMotiveAssertion.findMany({
    where: { implementationProjectId: projectId, id: { in: ids } }, orderBy: { id: 'asc' },
  });
  if (assertions.length !== ids.length || assertions.some((row) =>
    ['invalidated', 'rejected', 'superseded'].includes(row.status)
    || intent.assertion_refs.some((ref) => ref.ref_id === row.id && ref.version_id != null && ref.version_id !== row.coreMotiveVersionId))) {
    throw preparationConflict('PREPARATION_ASSERTION_SCOPE_CONFLICT');
  }
  const source = intent.source;
  let design;
  let sourceBody: unknown;
  let warnings: string[] = [];
  if (source.kind === 'preparation_replay') {
    if (intent.template_id !== PAPER2_REPLAY_TEMPLATE) throw preparationConflict('PREPARATION_REPLAY_SOURCE_CONFLICT');
    const row = await client.paperImplementationExperimentPreparationReceipt.findFirst({
      where: { id: source.preparation_id, implementationProjectId: projectId,
        validationCycleId: cycleId, branchKey: intent.branch_key },
      include: { revision: { select: { branch: { select: {
        currentRevisionId: true, headRevisionId: true, retiredAt: true,
      } } } } },
    });
    if (!row) throw preparationConflict('PREPARATION_REPLAY_SOURCE_CONFLICT');
    const parent = mapPreparationReceipt(row);
    design = replaySourceDesign(intent, parent, row.revision?.branch ?? null, completedReplayRevision);
    sourceBody = { source, parent_revision: parent.completed_revision_id, design };
  } else if (source.kind === 'human_authored') {
    design = source.design; sourceBody = source;
  } else {
    const row = await client.paperImplementationRuntimeArtifact.findFirst({ where: {
      id: source.runtime_artifact_id, implementationProjectId: projectId,
    } });
    const artifact: unknown = row?.envelope;
    if (!artifactValidator(artifact) || artifact.workflow_type !== 'experiment_design') throw preparationConflict('PREPARATION_DESIGN_NOT_ADMITTED');
    const admissionRows = await client.paperImplementationRuntimeAdmissionRecord.findMany({ where: {
      implementationProjectId: projectId, runtimeArtifactId: source.runtime_artifact_id, admissionScope: 'final',
    }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    const records: PaperImplementationRuntimeAdmissionRecord[] = admissionRows.flatMap((entry) => {
      const value: unknown = entry.recordPayload; return admissionValidator(value) ? [value] : [];
    });
    const admitted = assertAdmittedPassedFinal({ artifact, expectedHash: source.artifact_hash, admissionRecords: records, consumer: 'experiment-preparation' });
    const plan: unknown = artifact.artifact_payload;
    if (!planValidator(plan) || plan.blockers.length > 0 || plan.critique_decision?.decision === 'block_execution') throw preparationConflict('PREPARATION_DESIGN_BLOCKED');
    const candidate = plan.work_order_draft_candidates.find((item) => item.candidate_id === source.candidate_id);
    if (!candidate || candidate.work_order_draft_request.validation_cycle_id !== cycleId
      || ids.some((id) => !(candidate.work_order_draft_request.assertion_refs ?? []).some((ref) => ref.ref_id === id))) {
      throw preparationConflict('PREPARATION_CANDIDATE_SCOPE_CONFLICT');
    }
    const critiques = await client.paperImplementationRuntimeArtifact.findMany({ where: {
      implementationProjectId: projectId, workflowType: 'experiment_critique', artifactScope: 'final',
      targetRefId: { in: [cycleId, candidate.work_order_draft_request.work_order_id] },
    }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    const critique = critiques[0]?.envelope;
    if (critique !== undefined) {
      if (!artifactValidator(critique) || !planValidator(critique.artifact_payload)
        || critique.artifact_payload.critique_decision?.decision !== 'approve_for_work_order_draft'
        || critique.artifact_payload.critique_findings.some((item) => item.blocks_work_order)) {
        throw preparationConflict('PREPARATION_CRITIQUE_BLOCKED');
      }
    }
    design = { title: cycle.validationQuestion, objective: candidate.plan_summary, scientific_intent: candidate.plan_summary };
    sourceBody = { artifact: artifact.artifact_payload, admission: admitted.admission_identity_hash, critique: critique ?? null };
    warnings = [...plan.warnings, ...plan.role_warning_codes, `Design runtime provenance: ${artifact.execution_mode}/${artifact.run_mode}; runtime admission does not replace Human acceptance.`];
  }
  const intake = await client.paperImplementationIntakeSnapshot.findUnique({ where: { implementationProjectId: projectId } });
  if (!intake && options?.requireN7Source) throw preparationConflict('PREPARATION_N7_SOURCE_INVALID');
  let n7Source;
  if (intake) {
    if (intake.id !== project.intakeSnapshotId || intake.titleCardId !== project.titleCardId
      || intake.paperProjectBridgeId !== project.paperProjectBridgeId || intake.bridgePayloadHash !== project.bridgePayloadHash
      || project.freshnessStatus !== 'fresh' || project.sourceStatus !== 'active') {
      throw preparationConflict('PREPARATION_N7_SOURCE_INVALID');
    }
    const [promotion, checkpoint] = await Promise.all([
      client.topicSelectionPromotionInputSnapshot.findUnique({ where: { id: intake.promotionInputSnapshotId } }),
      client.topicSelectionResearchCheckpoint.findUnique({ where: { currentCheckpointKey: `${intake.titleCardId}:question_contract` } }),
    ]);
    const [decision, frozen] = checkpoint ? await Promise.all([
      client.topicSelectionResearchCheckpointDecision.findUnique({ where: { researchCheckpointId: checkpoint.id } }),
      client.topicSelectionInputSnapshot.findUnique({ where: { id: checkpoint.inputSnapshotId }, select: { payload: true } }),
    ]) : [null, null];
    n7Source = resolvePreparationN7Source(intake, promotion, checkpoint, decision, frozen);
    if (!options?.allowPendingN7Action) {
      assertN7ReviewActionAvailable(n7Source);
    }
  }
  const source_hash = hashExperimentPreparation({ project: projectId, cycle: cycleId,
    ...(n7Source ? { n7_source: n7Source } : {}),
    frame, context: cycle.context, criteria: cycle.criteria, policy: cycle.policyVersionId,
    assertions: assertions.map((row) => ({ id: row.id, version: row.coreMotiveVersionId, text: row.assertionText,
      type: row.assertionType, status: row.status, requirements: row.validationRequirements, falsification: row.falsification })), source: sourceBody });
  return { design, source_hash, limitations: warnings, n7Source };
}

export function mapPreparationReceipt(row: ReceiptRow): ExperimentPreparationReceipt {
  // The JSON is written by this repository; verify its own canonical identities on every read.
  const preview: unknown = row.previewJson;
  if (!previewValidator(preview)) throw preparationConflict('PREPARATION_RECEIPT_INTEGRITY_CONFLICT');
  const { preview_hash, ...body } = preview;
  if (preview_hash !== hashExperimentPreparation(body)
    || preview.source_hash !== row.sourceHash || preview.implementation_project_id !== row.implementationProjectId
    || preview.validation_cycle_id !== row.validationCycleId || preview.intent.branch_key !== row.branchKey
    || row.commandHash !== preparationCommandHash(preview, row.businessIdempotencyKey, row.confirmationRecordId)) {
    throw preparationConflict('PREPARATION_RECEIPT_INTEGRITY_CONFLICT');
  }
  return { preparation_id: row.id, implementation_project_id: row.implementationProjectId,
    validation_cycle_id: row.validationCycleId, branch_key: row.branchKey, business_idempotency_key: row.businessIdempotencyKey,
    command_hash: row.commandHash, confirmation_record_id: row.confirmationRecordId, preview,
    completed_branch_id: row.completedBranchId, completed_revision_id: row.completedRevisionId,
    lease_owner: row.leaseOwner, lease_version: row.leaseVersion, lease_expires_at: row.leaseExpiresAt?.toISOString() ?? null,
    last_error_code: row.lastErrorCode, accepted_at: row.acceptedAt.toISOString() };
}
function preparationCommandHash(preview: ExperimentPreparationPreview, key: string, confirmationId: string) {
  return hashExperimentPreparation({ preview_hash: preview.preview_hash, key, confirmation_record_id: confirmationId });
}

export async function assertPreparationAcceptedSource(
  client: Client,
  receipt: ExperimentPreparationReceipt,
  options?: { requireN7Source: boolean; allowPendingN7Action?: boolean },
) {
    const context = await readPreparationContext(client, receipt.implementation_project_id, receipt.validation_cycle_id,
      receipt.preview.intent, options, receipt.completed_revision_id);
    const row = await client.paperImplementationHumanConfirmationRecord.findUnique({ where: { id: receipt.confirmation_record_id } });
    const consumedBy = row?.consumedByRef;
    if (context.source_hash !== receipt.preview.source_hash || !row || row.status !== 'active' || !row.consumedAt
      || !consumedBy || typeof consumedBy !== 'object' || Array.isArray(consumedBy)
      || consumedBy.ref_id !== receipt.preparation_id || consumedBy.ref_type !== 'experiment_preparation') throw preparationConflict('PREPARATION_SOURCE_DRIFT');
    return context.n7Source;
}

export class PrismaExperimentPreparationRepository implements ExperimentPreparationRepository {
  constructor(private readonly prisma: PrismaClient,
    private readonly options: { questionContractPolicy?: N7QuestionContractPolicy } = {}) {}
  readContext(project: string, cycle: string, intent: ExperimentPreparationIntent) {
    return this.prisma.$transaction((tx) => readPreparationContext(tx, project, cycle, intent),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  async assertAcceptedSource(
    receipt: ExperimentPreparationReceipt,
    options?: { requireN7Source: boolean; allowPendingN7Action?: boolean },
  ) {
    await this.prisma.$transaction((tx) => assertPreparationAcceptedSource(tx, receipt, options),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }
  readAcceptedN7Source(
    receipt: ExperimentPreparationReceipt,
    options?: { allowPendingN7Action?: boolean },
  ) {
    return this.prisma.$transaction(
      (tx) => assertPreparationAcceptedSource(tx, receipt, {
        requireN7Source: true,
        allowPendingN7Action: options?.allowPendingN7Action,
      }),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  async find(id: string) {
    const row = await this.prisma.paperImplementationExperimentPreparationReceipt.findUnique({ where: { id } });
    return row ? mapPreparationReceipt(row) : null;
  }
  async findByBusinessKey(project: string, cycle: string, branch: string, key: string) {
    const row = await this.prisma.paperImplementationExperimentPreparationReceipt.findUnique({ where: {
      implementationProjectId_validationCycleId_branchKey_businessIdempotencyKey: {
        implementationProjectId: project, validationCycleId: cycle, branchKey: branch, businessIdempotencyKey: key,
      } } });
    return row ? mapPreparationReceipt(row) : null;
  }
  async accept(preview: ExperimentPreparationPreview, key: string, confirmationId: string, retry = 0): Promise<ExperimentPreparationReceipt> {
    const hash = preparationCommandHash(preview, key, confirmationId);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.paperImplementationExperimentPreparationReceipt.findFirst({ where: {
          implementationProjectId: preview.implementation_project_id, validationCycleId: preview.validation_cycle_id,
          branchKey: preview.intent.branch_key, businessIdempotencyKey: key,
        } });
        if (existing) {
          if (existing.commandHash !== hash) throw preparationConflict('PREPARATION_IDEMPOTENCY_CONFLICT');
          return mapPreparationReceipt(existing);
        }
        const context = await readPreparationContext(tx, preview.implementation_project_id, preview.validation_cycle_id, preview.intent);
        assertN7ReviewForNewAction(context.n7Source ?? {}, this.options.questionContractPolicy);
        if (context.source_hash !== preview.source_hash) throw preparationConflict('PREPARATION_SOURCE_DRIFT');
        const confirmation = await tx.paperImplementationHumanConfirmationRecord.findFirst({ where: {
          id: confirmationId, implementationProjectId: preview.implementation_project_id, status: 'active', consumedAt: null,
          confirmationScope: 'work_order_admission', confirmedByActorType: 'human',
        } });
        const targets = confirmation?.targetRefs;
        const reviewed = confirmation?.reviewedSources;
        const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
        const targetCovered = (type: string, id: string) => Array.isArray(targets) && targets.some((ref) =>
          isObject(ref) && typeof ref.ref_type === 'string' && normalize(ref.ref_type) === normalize(type) && ref.ref_id === id);
        const hashCovered = (type: string, id: string, value: string) => Array.isArray(reviewed) && reviewed.some((item) =>
          isObject(item) && item.source_hash === value && isObject(item.source_ref)
          && typeof item.source_ref.ref_type === 'string' && normalize(item.source_ref.ref_type) === normalize(type) && item.source_ref.ref_id === id);
        if (!confirmation || !targetCovered('validation_cycle', preview.validation_cycle_id)
          || !targetCovered('experiment_preparation_preview', preview.preview_hash)
          || !hashCovered('experiment_preparation_preview', preview.preview_hash, preview.preview_hash)
          || !hashCovered('experiment_preparation_source', preview.validation_cycle_id, preview.source_hash)) throw preparationConflict('PREPARATION_CONFIRMATION_MISMATCH');
        const id = `pi_preparation_${randomUUID()}`;
        const now = new Date();
        const consumed = await tx.paperImplementationHumanConfirmationRecord.updateMany({ where: {
          id: confirmationId, status: 'active', consumedAt: null,
        }, data: { consumedAt: now, consumedByRef: { ref_type: 'experiment_preparation', ref_id: id }, updatedAt: now } });
        if (consumed.count !== 1) throw preparationConflict('PREPARATION_CONFIRMATION_CONSUMED');
        const row = await tx.paperImplementationExperimentPreparationReceipt.create({ data: {
          id, implementationProjectId: preview.implementation_project_id, validationCycleId: preview.validation_cycle_id,
          branchKey: preview.intent.branch_key, businessIdempotencyKey: key, commandHash: hash, confirmationRecordId: confirmationId,
          previewJson: JSON.parse(JSON.stringify(preview)) as Prisma.InputJsonValue, sourceHash: preview.source_hash, acceptedAt: now,
        } });
        return mapPreparationReceipt(row);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2034', 'P2002'].includes(error.code) && retry < 2) return this.accept(preview, key, confirmationId, retry + 1);
      throw error;
    }
  }
  async claim(id: string, owner: string, now: string) {
    const date = new Date(now);
    const updated = await this.prisma.paperImplementationExperimentPreparationReceipt.updateMany({ where: {
      id, completedRevisionId: null, OR: [{ leaseOwner: null }, { leaseExpiresAt: { lte: date } }],
    }, data: { leaseOwner: owner, leaseVersion: { increment: 1 }, leaseExpiresAt: new Date(date.getTime() + 120000), lastErrorCode: null } });
    if (updated.count !== 1) throw preparationConflict('PREPARATION_LEASE_CONFLICT');
    const receipt = await this.find(id);
    if (!receipt) throw preparationConflict('PREPARATION_NOT_FOUND');
    return receipt;
  }
  async assertLease(input: PreparationCompletion, now: string) {
    const count = await this.prisma.paperImplementationExperimentPreparationReceipt.updateMany({ where: {
      id: input.preparation_id, leaseOwner: input.lease_owner, leaseVersion: input.lease_version,
      leaseExpiresAt: { gt: new Date(now) }, completedRevisionId: null,
    }, data: { leaseExpiresAt: new Date(Date.parse(now) + 120000) } });
    if (count.count !== 1) throw preparationConflict('PREPARATION_LEASE_CONFLICT');
  }
  async release(input: PreparationCompletion, reason: string | null) {
    await this.prisma.paperImplementationExperimentPreparationReceipt.updateMany({ where: {
      id: input.preparation_id, leaseOwner: input.lease_owner, leaseVersion: input.lease_version, completedRevisionId: null,
    }, data: { leaseOwner: null, leaseExpiresAt: null, lastErrorCode: reason } });
  }
  async listPending(limit: number) {
    return (await this.prisma.paperImplementationExperimentPreparationReceipt.findMany({
      where: { completedRevisionId: null, AND: [
        { OR: [{ leaseOwner: null }, { leaseExpiresAt: { lte: new Date() } }] },
        { OR: [{ lastErrorCode: null }, { lastErrorCode: { in: [...PREPARATION_RETRYABLE_REASONS] } }] },
      ] }, orderBy: { acceptedAt: 'asc' }, take: limit,
    })).map(mapPreparationReceipt);
  }
}
