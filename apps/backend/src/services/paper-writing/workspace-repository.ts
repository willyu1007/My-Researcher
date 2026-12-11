/**
 * Swappable Paper Writing workspace repository interface & Phase 1–2 file-backed implementation
 * (T-160 Phase 1).
 *
 * Orchestration services depend strictly on `PaperWritingWorkspaceRepository` so Phase 3 can
 * drop in a Prisma-backed implementation without rewriting review-panel or gating logic.
 */

import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  ClaimEvidenceEntry,
  HumanEscalationPacket,
  MultiRoundReviewRoundRecord,
  WritingProjectContext,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';
import type { CompiledWritingKnowledgeBundle } from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-knowledge-contracts';

const SAFE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;

function assertSafeIdentifier(value: string, label: string): string {
  if (!SAFE_ID_PATTERN.test(value)) {
    throw new Error(`Invalid ${label}: "${value}" must match ${SAFE_ID_PATTERN.source}`);
  }
  return value;
}

function formatRoundFolder(roundIndex: number): string {
  if (!Number.isInteger(roundIndex) || roundIndex < 1) {
    throw new Error(`Invalid roundIndex: ${roundIndex}`);
  }
  return `r${String(roundIndex).padStart(2, '0')}`;
}

async function atomicWriteJson(targetPath: string, payload: unknown): Promise<void> {
  await mkdir(path.dirname(targetPath), { recursive: true });
  const tempPath = `${targetPath}.tmp.${process.pid}.${randomUUID()}`;
  const serialized = `${JSON.stringify(payload, null, 2)}\n`;
  await writeFile(tempPath, serialized, 'utf8');
  await rename(tempPath, targetPath);
}

async function readJsonIfExists<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await readFile(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

export interface PaperWritingEscalationState {
  packet: HumanEscalationPacket;
  resolved_at: string | null;
  resolution_action: string | null;
  resolution_note: string | null;
}

export interface ResolvePaperWritingEscalationInput {
  resolution_action: string;
  resolution_note: string;
  resolved_at?: string;
}

export interface PaperWritingWorkspaceRepository {
  createProject(
    context: WritingProjectContext,
    options?: { paperWorkspaceId?: string | null },
  ): Promise<WritingProjectContext>;
  loadProject(projectId: string): Promise<WritingProjectContext | null>;
  listProjects(filter?: { paperWorkspaceId?: string }): Promise<WritingProjectContext[]>;
  saveKnowledgeBundle(bundle: CompiledWritingKnowledgeBundle): Promise<string>;
  loadKnowledgeBundle(projectId: string): Promise<CompiledWritingKnowledgeBundle | null>;
  getRoundDirectory(projectId: string, roundIndex: number): string;
  saveTraceArtifact(
    projectId: string,
    roundIndex: number,
    artifactName: string,
    payload: unknown,
  ): Promise<string>;
  loadTraceArtifact(
    projectId: string,
    roundIndex: number,
    artifactName: string,
  ): Promise<unknown | null>;
  appendLedgerSnapshot(
    projectId: string,
    roundIndex: number,
    entries: readonly ClaimEvidenceEntry[],
  ): Promise<string>;
  saveRoundRecord(record: MultiRoundReviewRoundRecord): Promise<string>;
  listRoundRecords(projectId: string): Promise<MultiRoundReviewRoundRecord[]>;
  recordEscalation(packet: HumanEscalationPacket): Promise<string>;
  loadEscalation(projectId: string): Promise<HumanEscalationPacket | null>;
  loadEscalationState(projectId: string): Promise<PaperWritingEscalationState | null>;
  resolveEscalation(
    projectId: string,
    input: ResolvePaperWritingEscalationInput,
  ): Promise<PaperWritingEscalationState>;
}

export class FilePaperWritingWorkspaceRepository implements PaperWritingWorkspaceRepository {
  private readonly storageRoot: string;

  constructor(storageRoot: string) {
    this.storageRoot = path.resolve(storageRoot);
  }

  private projectDir(projectId: string): string {
    return path.join(this.storageRoot, assertSafeIdentifier(projectId, 'project_id'));
  }

  getRoundDirectory(projectId: string, roundIndex: number): string {
    return path.join(this.projectDir(projectId), 'rounds', formatRoundFolder(roundIndex));
  }

  async createProject(
    context: WritingProjectContext,
    options?: { paperWorkspaceId?: string | null },
  ): Promise<WritingProjectContext> {
    assertSafeIdentifier(context.project_id, 'project_id');
    const dir = this.projectDir(context.project_id);
    await mkdir(path.join(dir, 'rounds'), { recursive: true });
    await atomicWriteJson(path.join(dir, 'project-context.json'), context);
    if (options?.paperWorkspaceId) {
      await atomicWriteJson(path.join(dir, 'project-meta.json'), {
        paper_workspace_id: options.paperWorkspaceId,
      });
    }
    return context;
  }

  async loadProject(projectId: string): Promise<WritingProjectContext | null> {
    return readJsonIfExists<WritingProjectContext>(
      path.join(this.projectDir(projectId), 'project-context.json'),
    );
  }

  async listProjects(filter?: { paperWorkspaceId?: string }): Promise<WritingProjectContext[]> {
    let entries;
    try {
      entries = await readdir(this.storageRoot, { withFileTypes: true });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
        return [];
      }
      throw error;
    }

    const projects: WritingProjectContext[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !SAFE_ID_PATTERN.test(entry.name)) {
        continue;
      }
      if (filter?.paperWorkspaceId) {
        const meta = await readJsonIfExists<{ paper_workspace_id?: string | null }>(
          path.join(this.projectDir(entry.name), 'project-meta.json'),
        );
        if (meta?.paper_workspace_id !== filter.paperWorkspaceId) {
          continue;
        }
      }
      const loaded = await this.loadProject(entry.name);
      if (loaded) {
        projects.push(loaded);
      }
    }
    return projects.sort((left, right) => left.project_id.localeCompare(right.project_id));
  }

  async saveKnowledgeBundle(bundle: CompiledWritingKnowledgeBundle): Promise<string> {
    assertSafeIdentifier(bundle.project_id, 'project_id');
    const bundlePath = path.join(this.projectDir(bundle.project_id), 'knowledge-bundle.json');
    await atomicWriteJson(bundlePath, bundle);
    return path.relative(this.projectDir(bundle.project_id), bundlePath).replaceAll('\\', '/');
  }

  async loadKnowledgeBundle(projectId: string): Promise<CompiledWritingKnowledgeBundle | null> {
    return readJsonIfExists<CompiledWritingKnowledgeBundle>(
      path.join(this.projectDir(projectId), 'knowledge-bundle.json'),
    );
  }

  async saveTraceArtifact(
    projectId: string,
    roundIndex: number,
    artifactName: string,
    payload: unknown,
  ): Promise<string> {
    const safeName = assertSafeIdentifier(artifactName, 'artifact_name');
    const roundDir = this.getRoundDirectory(projectId, roundIndex);
    const tracePath = path.join(roundDir, 'traces', `${safeName}.json`);
    await atomicWriteJson(tracePath, payload);
    return path.relative(this.projectDir(projectId), tracePath).replaceAll('\\', '/');
  }

  async loadTraceArtifact(
    projectId: string,
    roundIndex: number,
    artifactName: string,
  ): Promise<unknown | null> {
    const safeName = assertSafeIdentifier(artifactName, 'artifact_name');
    const roundDir = this.getRoundDirectory(projectId, roundIndex);
    return readJsonIfExists<unknown>(path.join(roundDir, 'traces', `${safeName}.json`));
  }

  async appendLedgerSnapshot(
    projectId: string,
    roundIndex: number,
    entries: readonly ClaimEvidenceEntry[],
  ): Promise<string> {
    const roundDir = this.getRoundDirectory(projectId, roundIndex);
    const ledgerPath = path.join(roundDir, 'ledger-snapshot.json');
    await atomicWriteJson(ledgerPath, {
      project_id: projectId,
      round_index: roundIndex,
      captured_at: new Date().toISOString(),
      entries,
    });
    return path.relative(this.projectDir(projectId), ledgerPath).replaceAll('\\', '/');
  }

  async saveRoundRecord(record: MultiRoundReviewRoundRecord): Promise<string> {
    const roundDir = this.getRoundDirectory(record.project_id, record.round_index);
    const recordPath = path.join(roundDir, 'round-record.json');
    await atomicWriteJson(recordPath, record);
    return path.relative(this.projectDir(record.project_id), recordPath).replaceAll('\\', '/');
  }

  async listRoundRecords(projectId: string): Promise<MultiRoundReviewRoundRecord[]> {
    const roundsDir = path.join(this.projectDir(projectId), 'rounds');
    let entries;
    try {
      entries = await readdir(roundsDir, { withFileTypes: true });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
        return [];
      }
      throw error;
    }

    const records: MultiRoundReviewRoundRecord[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const loaded = await readJsonIfExists<MultiRoundReviewRoundRecord>(
        path.join(roundsDir, entry.name, 'round-record.json'),
      );
      if (loaded) {
        records.push(loaded);
      }
    }
    return records.sort((left, right) => left.round_index - right.round_index);
  }

  async recordEscalation(packet: HumanEscalationPacket): Promise<string> {
    const escalationPath = path.join(this.projectDir(packet.project_id), 'escalation-packet.json');
    await atomicWriteJson(escalationPath, packet);
    const statePath = path.join(this.projectDir(packet.project_id), 'escalation-state.json');
    await atomicWriteJson(statePath, {
      packet,
      resolved_at: null,
      resolution_action: null,
      resolution_note: null,
    } satisfies PaperWritingEscalationState);
    return path.relative(this.projectDir(packet.project_id), escalationPath).replaceAll('\\', '/');
  }

  async loadEscalation(projectId: string): Promise<HumanEscalationPacket | null> {
    return readJsonIfExists<HumanEscalationPacket>(
      path.join(this.projectDir(projectId), 'escalation-packet.json'),
    );
  }

  async loadEscalationState(projectId: string): Promise<PaperWritingEscalationState | null> {
    const state = await readJsonIfExists<PaperWritingEscalationState>(
      path.join(this.projectDir(projectId), 'escalation-state.json'),
    );
    if (state) return state;
    const packet = await this.loadEscalation(projectId);
    if (!packet) return null;
    return {
      packet,
      resolved_at: null,
      resolution_action: null,
      resolution_note: null,
    };
  }

  async resolveEscalation(
    projectId: string,
    input: ResolvePaperWritingEscalationInput,
  ): Promise<PaperWritingEscalationState> {
    const existing = await this.loadEscalationState(projectId);
    if (!existing) {
      throw new Error(`No active escalation found for project: ${projectId}`);
    }
    const updated: PaperWritingEscalationState = {
      packet: existing.packet,
      resolved_at: input.resolved_at ?? new Date().toISOString(),
      resolution_action: input.resolution_action,
      resolution_note: input.resolution_note,
    };
    const statePath = path.join(this.projectDir(projectId), 'escalation-state.json');
    await atomicWriteJson(statePath, updated);
    return updated;
  }
}
