import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { PrismaClient } from '@prisma/client';
import {
  PAPER_WRITING_ESCALATION_PACKET_SCHEMA_VERSION,
  PAPER_WRITING_PROJECT_CONTEXT_SCHEMA_VERSION,
  PAPER_WRITING_REVIEW_PACKET_SCHEMA_VERSION,
  PAPER_WRITING_VENUE_PRESETS,
  type DeterministicSubmissionGateReport,
  type HumanEscalationPacket,
  type MultiRoundReviewRoundRecord,
  type WritingProjectContext,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';
import {
  PAPER_WRITING_KNOWLEDGE_BUNDLE_SCHEMA_VERSION,
  type CompiledWritingKnowledgeBundle,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-knowledge-contracts';
import {
  evaluateDebateRoundConvergence,
  sha256Prefixed,
} from '@paper-engineering-assistant/shared/research-lifecycle/research-debate-convergence-primitives';
import {
  FilePaperWritingWorkspaceRepository,
  type PaperWritingWorkspaceRepository,
} from '../../services/paper-writing/workspace-repository.js';
import { PrismaPaperWritingWorkspaceRepository } from './prisma-paper-writing-workspace-repository.js';

async function assertRepositoryContract(
  repo: PaperWritingWorkspaceRepository,
  projectId: string,
): Promise<void> {
  const context: WritingProjectContext = {
    schema_version: PAPER_WRITING_PROJECT_CONTEXT_SCHEMA_VERSION,
    project_id: projectId,
    title: 'Repository Contract Verification Paper',
    source_mode: 'my_researcher_upstream',
    venue_profile: PAPER_WRITING_VENUE_PRESETS.sigir,
    workspace_root: '/tmp/repo-contract-ws',
    manuscript_entry_tex: 'main.tex',
    proof_note_tex: null,
    supplement_root: null,
    claim_evidence_ledger: [],
    forbidden_identity_terms: ['secretauthor'],
    repro_command: null,
    repro_timeout_ms: 120_000,
    max_rounds: 4,
    created_at: '2026-12-11T15:00:00.000Z',
  };

  await repo.createProject(context);
  const loaded = await repo.loadProject(projectId);
  assert.equal(loaded?.project_id, projectId);
  assert.equal(loaded?.title, context.title);

  const list = await repo.listProjects();
  assert.ok(list.some((item) => item.project_id === projectId));

  const bundle: CompiledWritingKnowledgeBundle = {
    schema_version: PAPER_WRITING_KNOWLEDGE_BUNDLE_SCHEMA_VERSION,
    project_id: projectId,
    source_mode: 'my_researcher_upstream',
    compiled_at: '2026-12-11T15:01:00.000Z',
    upstream_anchors: {
      workspace_id: null,
      title_card_id: null,
      literature_topic_id: null,
      paper_project_id: null,
      implementation_project_id: null,
      topic_package_id: null,
      dossier_id: null,
      dossier_hash: null,
      writing_entry_packet_id: null,
      scientific_delivery_content_hash: null,
    },
    claim_ceiling: 'moderate',
    global_forbidden_overclaims: ['Do not overclaim'],
    literature_catalog: [],
    fulltext_excerpts: [],
    compiled_bibtex: '',
    motivation_and_problem: [],
    prior_risks_and_conflicts: [],
    admitted_claims: [],
    rejected_claim_summaries: [],
    sealed_numeric_rows: [],
    negative_results_and_limitations: [],
    audit_checkpoints: [],
    bundle_hash: sha256Prefixed(`bundle:${projectId}`),
  };
  await repo.saveKnowledgeBundle(bundle);
  const loadedBundle = await repo.loadKnowledgeBundle(projectId);
  assert.equal(loadedBundle?.bundle_hash, bundle.bundle_hash);

  await repo.saveTraceArtifact(projectId, 1, 'code_table_auditor_codex', {
    runner_family: 'codex',
    status: 'succeeded',
    events_count: 12,
  });
  const loadedTrace = (await repo.loadTraceArtifact(
    projectId,
    1,
    'code_table_auditor_codex',
  )) as Record<string, unknown> | null;
  assert.equal(loadedTrace?.runner_family, 'codex');

  const gate: DeterministicSubmissionGateReport = {
    checked_at: '2026-12-11T15:02:00.000Z',
    manuscript_tex_path: '/tmp/repo-contract-ws/main.tex',
    compiled_pdf_path: '/tmp/repo-contract-ws/main.pdf',
    compile_ok: true,
    compile_errors: [],
    overfull_hbox_count: 0,
    overfull_hbox_warnings: [],
    total_page_count: 10,
    body_page_count: 9,
    references_start_page: 10,
    page_budget_ok: true,
    page_budget_detail: 'OK',
    rendered_page_pngs: [],
    blind_leak_hits: [],
    blind_hygiene_ok: true,
    repro_check_status: 'skipped',
    repro_check_detail: 'skipped',
    all_gates_passed: true,
  };
  const evaluation = evaluateDebateRoundConvergence({
    round_index: 1,
    max_rounds: 4,
    delta_base_hash: sha256Prefixed('base'),
    prior_off_limits_ids: [],
    panelist_outputs: [],
    dispositions: [],
    effective_gate_report: gate,
  });

  const round: MultiRoundReviewRoundRecord = {
    schema_version: PAPER_WRITING_REVIEW_PACKET_SCHEMA_VERSION,
    project_id: projectId,
    round_index: 1,
    started_at: '2026-12-11T15:02:00.000Z',
    completed_at: '2026-12-11T15:03:00.000Z',
    delta_base_hash: sha256Prefixed('base'),
    prior_off_limits_ids: [],
    pre_review_gate_report: gate,
    panelist_outcomes: [],
    panelist_outputs: [],
    author_triage_outcome: null,
    dispositions: [],
    writer_revision_outcome: null,
    post_edit_gate_report: null,
    evaluation,
  };
  await repo.saveRoundRecord(round);
  const rounds = await repo.listRoundRecords(projectId);
  assert.equal(rounds.length, 1);
  assert.equal(rounds[0]?.evaluation.loop_transcript_hash, evaluation.loop_transcript_hash);

  const escalation: HumanEscalationPacket = {
    schema_version: PAPER_WRITING_ESCALATION_PACKET_SCHEMA_VERSION,
    project_id: projectId,
    escalated_at: '2026-12-11T15:04:00.000Z',
    escalated_at_round: 4,
    max_rounds: 4,
    reason: 'round_cap_with_open_p0_p1',
    summary: 'Escalated at round 4.',
    open_p0_p1_findings: [],
    human_scope_findings: [],
    gate_failures: [],
    runner_failures: [],
    recommended_options: ['Review residual P1 manually'],
  };
  await repo.recordEscalation(escalation);
  const unresolvedState = await repo.loadEscalationState(projectId);
  assert.equal(unresolvedState?.packet.reason, 'round_cap_with_open_p0_p1');
  assert.equal(unresolvedState?.resolved_at, null);

  const resolvedState = await repo.resolveEscalation(projectId, {
    resolution_action: 'approve_scope_narrowing',
    resolution_note: 'Scoped Section 3.3 to judged pool.',
  });
  assert.ok(resolvedState.resolved_at);
  assert.equal(resolvedState.resolution_action, 'approve_scope_narrowing');
}

test('FilePaperWritingWorkspaceRepository satisfies full Phase 3A repository contract including trace lookup and escalation resolution', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'pw-file-repo-contract-'));
  try {
    const repo = new FilePaperWritingWorkspaceRepository(tmpDir);
    await assertRepositoryContract(repo, 'file-contract-proj');
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

const livePrismaUrl = process.env.PAPER_WRITING_PRISMA_TEST_DATABASE_URL;
test(
  'PrismaPaperWritingWorkspaceRepository persists and recovers all 5 normalized tables against PostgreSQL',
  { skip: !livePrismaUrl },
  async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'pw-prisma-repo-artifacts-'));
    const prisma = new PrismaClient({
      datasources: { db: { url: livePrismaUrl } },
    });
    const projectId = `prisma-contract-${Date.now()}`;
    try {
      const repo = new PrismaPaperWritingWorkspaceRepository(prisma, tmpDir);
      await assertRepositoryContract(repo, projectId);
    } finally {
      await prisma.paperWritingProject.deleteMany({ where: { projectId } }).catch(() => {});
      await prisma.$disconnect();
      await rm(tmpDir, { recursive: true, force: true });
    }
  },
);
