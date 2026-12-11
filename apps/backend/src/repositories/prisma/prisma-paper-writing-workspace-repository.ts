/**
 * Prisma-backed PaperWritingWorkspaceRepository (T-160 Phase 3A).
 *
 * Persists structured projects, compiled upstream knowledge bundles, multi-round review
 * records, runner trace artifacts, and human PI escalations in PostgreSQL while keeping
 * large compiled PDFs and rendered page PNGs on local artifact disk (`artifactRoot`).
 */

import { Prisma, type PrismaClient } from '@prisma/client';
import path from 'node:path';
import type {
  ClaimEvidenceEntry,
  HumanEscalationPacket,
  MultiRoundReviewRoundRecord,
  WritingProjectContext,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';
import type { CompiledWritingKnowledgeBundle } from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-knowledge-contracts';
import type {
  PaperWritingEscalationState,
  PaperWritingWorkspaceRepository,
  ResolvePaperWritingEscalationInput,
} from '../../services/paper-writing/workspace-repository.js';

const SAFE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;

function assertSafeIdentifier(value: string, label: string): string {
  if (!SAFE_ID_PATTERN.test(value)) {
    throw new Error(`Invalid ${label}: "${value}" must match ${SAFE_ID_PATTERN.source}`);
  }
  return value;
}

function toJsonValue(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export class PrismaPaperWritingWorkspaceRepository implements PaperWritingWorkspaceRepository {
  private readonly artifactRoot: string;

  constructor(
    private readonly prisma: PrismaClient,
    artifactRoot: string,
  ) {
    this.artifactRoot = path.resolve(artifactRoot);
  }

  getRoundDirectory(projectId: string, roundIndex: number): string {
    const safeProject = assertSafeIdentifier(projectId, 'project_id');
    if (!Number.isInteger(roundIndex) || roundIndex < 1) {
      throw new Error(`Invalid roundIndex: ${roundIndex}`);
    }
    return path.join(this.artifactRoot, safeProject, 'rounds', `r${String(roundIndex).padStart(2, '0')}`);
  }

  async createProject(
    context: WritingProjectContext,
    options?: { paperWorkspaceId?: string | null },
  ): Promise<WritingProjectContext> {
    assertSafeIdentifier(context.project_id, 'project_id');
    const now = new Date();
    const createdAt = Number.isNaN(Date.parse(context.created_at))
      ? now
      : new Date(context.created_at);

    await this.prisma.paperWritingProject.upsert({
      where: { projectId: context.project_id },
      create: {
        projectId: context.project_id,
        paperWorkspaceId: options?.paperWorkspaceId ?? null,
        title: context.title,
        sourceMode: context.source_mode,
        venueId: context.venue_profile.venue_id,
        venueProfileJson: toJsonValue(context.venue_profile),
        workspaceRoot: context.workspace_root,
        manuscriptEntryTex: context.manuscript_entry_tex,
        proofNoteTex: context.proof_note_tex,
        supplementRoot: context.supplement_root,
        claimEvidenceLedgerJson: toJsonValue(context.claim_evidence_ledger),
        forbiddenIdentityTerms: toJsonValue(context.forbidden_identity_terms),
        reproCommand: context.repro_command,
        reproTimeoutMs: context.repro_timeout_ms,
        maxRounds: context.max_rounds,
        contextJson: toJsonValue(context),
        createdAt,
        updatedAt: now,
      },
      update: {
        ...(options?.paperWorkspaceId !== undefined
          ? { paperWorkspaceId: options.paperWorkspaceId }
          : {}),
        title: context.title,
        sourceMode: context.source_mode,
        venueId: context.venue_profile.venue_id,
        venueProfileJson: toJsonValue(context.venue_profile),
        workspaceRoot: context.workspace_root,
        manuscriptEntryTex: context.manuscript_entry_tex,
        proofNoteTex: context.proof_note_tex,
        supplementRoot: context.supplement_root,
        claimEvidenceLedgerJson: toJsonValue(context.claim_evidence_ledger),
        forbiddenIdentityTerms: toJsonValue(context.forbidden_identity_terms),
        reproCommand: context.repro_command,
        reproTimeoutMs: context.repro_timeout_ms,
        maxRounds: context.max_rounds,
        contextJson: toJsonValue(context),
        updatedAt: now,
      },
    });
    return context;
  }

  async loadProject(projectId: string): Promise<WritingProjectContext | null> {
    const row = await this.prisma.paperWritingProject.findUnique({
      where: { projectId },
    });
    if (!row) return null;
    return row.contextJson as unknown as WritingProjectContext;
  }

  async listProjects(filter?: { paperWorkspaceId?: string }): Promise<WritingProjectContext[]> {
    const rows = await this.prisma.paperWritingProject.findMany({
      where: filter?.paperWorkspaceId
        ? { paperWorkspaceId: filter.paperWorkspaceId }
        : undefined,
      orderBy: [{ updatedAt: 'desc' }, { projectId: 'asc' }],
    });
    return rows.map((row) => row.contextJson as unknown as WritingProjectContext);
  }

  async saveKnowledgeBundle(bundle: CompiledWritingKnowledgeBundle): Promise<string> {
    assertSafeIdentifier(bundle.project_id, 'project_id');
    const now = new Date();
    const compiledAt = Number.isNaN(Date.parse(bundle.compiled_at))
      ? now
      : new Date(bundle.compiled_at);

    await this.prisma.paperWritingKnowledgeBundle.upsert({
      where: { projectId: bundle.project_id },
      create: {
        projectId: bundle.project_id,
        sourceMode: bundle.source_mode,
        bundleHash: bundle.bundle_hash,
        claimCeiling: bundle.claim_ceiling,
        compiledBibtex: bundle.compiled_bibtex,
        bundleJson: toJsonValue(bundle),
        compiledAt,
        updatedAt: now,
      },
      update: {
        sourceMode: bundle.source_mode,
        bundleHash: bundle.bundle_hash,
        claimCeiling: bundle.claim_ceiling,
        compiledBibtex: bundle.compiled_bibtex,
        bundleJson: toJsonValue(bundle),
        compiledAt,
        updatedAt: now,
      },
    });
    return `prisma://paper_writing_knowledge_bundle/${bundle.project_id}`;
  }

  async loadKnowledgeBundle(projectId: string): Promise<CompiledWritingKnowledgeBundle | null> {
    const row = await this.prisma.paperWritingKnowledgeBundle.findUnique({
      where: { projectId },
    });
    if (!row) return null;
    return row.bundleJson as unknown as CompiledWritingKnowledgeBundle;
  }

  async saveTraceArtifact(
    projectId: string,
    roundIndex: number,
    artifactName: string,
    payload: unknown,
  ): Promise<string> {
    const safeProject = assertSafeIdentifier(projectId, 'project_id');
    const safeName = assertSafeIdentifier(artifactName, 'artifact_name');
    const payloadRec =
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
    const runnerFamily =
      typeof payloadRec?.runner_family === 'string' ? payloadRec.runner_family : null;
    const status = typeof payloadRec?.status === 'string' ? payloadRec.status : null;
    const id = `${safeProject}:r${String(roundIndex).padStart(2, '0')}:${safeName}`;

    await this.prisma.paperWritingTraceArtifact.upsert({
      where: {
        projectId_roundIndex_artifactName: {
          projectId: safeProject,
          roundIndex,
          artifactName: safeName,
        },
      },
      create: {
        id,
        projectId: safeProject,
        roundIndex,
        artifactName: safeName,
        runnerFamily,
        status,
        payloadJson: toJsonValue(payload),
        createdAt: new Date(),
      },
      update: {
        runnerFamily,
        status,
        payloadJson: toJsonValue(payload),
      },
    });
    return `rounds/r${String(roundIndex).padStart(2, '0')}/traces/${safeName}.json`;
  }

  async loadTraceArtifact(
    projectId: string,
    roundIndex: number,
    artifactName: string,
  ): Promise<unknown | null> {
    const row = await this.prisma.paperWritingTraceArtifact.findUnique({
      where: {
        projectId_roundIndex_artifactName: {
          projectId,
          roundIndex,
          artifactName,
        },
      },
    });
    return row ? row.payloadJson : null;
  }

  async appendLedgerSnapshot(
    projectId: string,
    roundIndex: number,
    entries: readonly ClaimEvidenceEntry[],
  ): Promise<string> {
    // Store as a named trace artifact before the round completes so pre-round snapshots survive failures.
    await this.saveTraceArtifact(projectId, roundIndex, 'ledger-snapshot', {
      project_id: projectId,
      round_index: roundIndex,
      captured_at: new Date().toISOString(),
      entries,
    });
    return `rounds/r${String(roundIndex).padStart(2, '0')}/ledger-snapshot.json`;
  }

  async saveRoundRecord(record: MultiRoundReviewRoundRecord): Promise<string> {
    const safeProject = assertSafeIdentifier(record.project_id, 'project_id');
    const id = `${safeProject}:r${String(record.round_index).padStart(2, '0')}`;
    const effectiveGate = record.post_edit_gate_report ?? record.pre_review_gate_report;
    const startedAt = Number.isNaN(Date.parse(record.started_at))
      ? new Date()
      : new Date(record.started_at);
    const completedAt = Number.isNaN(Date.parse(record.completed_at))
      ? new Date()
      : new Date(record.completed_at);

    await this.prisma.paperWritingReviewRound.upsert({
      where: {
        projectId_roundIndex: {
          projectId: safeProject,
          roundIndex: record.round_index,
        },
      },
      create: {
        id,
        projectId: safeProject,
        roundIndex: record.round_index,
        decision: record.evaluation.decision,
        openP0P1Count: record.evaluation.open_p0_p1_count,
        allGatesPassed: effectiveGate.all_gates_passed,
        deltaBaseHash: record.delta_base_hash,
        loopTranscriptHash: record.evaluation.loop_transcript_hash,
        roundRecordJson: toJsonValue(record),
        startedAt,
        completedAt,
      },
      update: {
        decision: record.evaluation.decision,
        openP0P1Count: record.evaluation.open_p0_p1_count,
        allGatesPassed: effectiveGate.all_gates_passed,
        deltaBaseHash: record.delta_base_hash,
        loopTranscriptHash: record.evaluation.loop_transcript_hash,
        roundRecordJson: toJsonValue(record),
        startedAt,
        completedAt,
      },
    });
    return `rounds/r${String(record.round_index).padStart(2, '0')}/round-record.json`;
  }

  async listRoundRecords(projectId: string): Promise<MultiRoundReviewRoundRecord[]> {
    const rows = await this.prisma.paperWritingReviewRound.findMany({
      where: { projectId },
      orderBy: { roundIndex: 'asc' },
    });
    return rows.map((row) => row.roundRecordJson as unknown as MultiRoundReviewRoundRecord);
  }

  async recordEscalation(packet: HumanEscalationPacket): Promise<string> {
    assertSafeIdentifier(packet.project_id, 'project_id');
    const now = new Date();
    const escalatedAt = Number.isNaN(Date.parse(packet.escalated_at))
      ? now
      : new Date(packet.escalated_at);

    await this.prisma.paperWritingEscalation.upsert({
      where: { projectId: packet.project_id },
      create: {
        projectId: packet.project_id,
        escalatedAtRound: packet.escalated_at_round,
        reason: packet.reason,
        packetJson: toJsonValue(packet),
        escalatedAt,
        resolvedAt: null,
        resolutionAction: null,
        resolutionNote: null,
        updatedAt: now,
      },
      update: {
        escalatedAtRound: packet.escalated_at_round,
        reason: packet.reason,
        packetJson: toJsonValue(packet),
        escalatedAt,
        resolvedAt: null,
        resolutionAction: null,
        resolutionNote: null,
        updatedAt: now,
      },
    });
    return `prisma://paper_writing_escalation/${packet.project_id}`;
  }

  async loadEscalation(projectId: string): Promise<HumanEscalationPacket | null> {
    const state = await this.loadEscalationState(projectId);
    return state ? state.packet : null;
  }

  async loadEscalationState(projectId: string): Promise<PaperWritingEscalationState | null> {
    const row = await this.prisma.paperWritingEscalation.findUnique({
      where: { projectId },
    });
    if (!row) return null;
    return {
      packet: row.packetJson as unknown as HumanEscalationPacket,
      resolved_at: row.resolvedAt ? row.resolvedAt.toISOString() : null,
      resolution_action: row.resolutionAction,
      resolution_note: row.resolutionNote,
    };
  }

  async resolveEscalation(
    projectId: string,
    input: ResolvePaperWritingEscalationInput,
  ): Promise<PaperWritingEscalationState> {
    const existing = await this.prisma.paperWritingEscalation.findUnique({
      where: { projectId },
    });
    if (!existing) {
      throw new Error(`No active escalation found for project: ${projectId}`);
    }
    const resolvedAt = input.resolved_at ? new Date(input.resolved_at) : new Date();
    const updated = await this.prisma.paperWritingEscalation.update({
      where: { projectId },
      data: {
        resolvedAt,
        resolutionAction: input.resolution_action,
        resolutionNote: input.resolution_note,
        updatedAt: new Date(),
      },
    });
    return {
      packet: updated.packetJson as unknown as HumanEscalationPacket,
      resolved_at: updated.resolvedAt ? updated.resolvedAt.toISOString() : null,
      resolution_action: updated.resolutionAction,
      resolution_note: updated.resolutionNote,
    };
  }
}
