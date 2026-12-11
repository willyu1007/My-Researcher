import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  PAPER_WRITING_PROJECT_CONTEXT_SCHEMA_VERSION,
  PAPER_WRITING_VENUE_PRESETS,
  type AuthorTriageOutput,
  type DeterministicSubmissionGateReport,
  type PanelistReviewOutput,
  type PaperWritingReviewerRole,
  type PaperWritingRunnerFamily,
  type ReviewFinding,
  type WriterRevisionOutput,
  type WritingProjectContext,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';
import {
  HeterogeneousRunnerRegistry,
  MockedHeterogeneousRunnerAdapter,
  type HeterogeneousRunnerAdapter,
  type HeterogeneousRunnerInvocation,
  type RunnerPreflightReport,
} from './heterogeneous-cli-runner.js';
import {
  createMockedPanelLineup,
  MultiRoundReviewPanelService,
  type HeterogeneousPanelLineup,
} from './multi-round-review-panel-service.js';
import { PaperWritingOrchestratorService } from './paper-writing-orchestrator-service.js';
import { FilePaperWritingWorkspaceRepository } from './workspace-repository.js';

function makePassingGateReport(texPath: string): DeterministicSubmissionGateReport {
  return {
    checked_at: '2026-12-11T11:00:00.000Z',
    manuscript_tex_path: texPath,
    compiled_pdf_path: texPath.replace(/\.tex$/, '.pdf'),
    compile_ok: true,
    compile_errors: [],
    overfull_hbox_count: 0,
    overfull_hbox_warnings: [],
    total_page_count: 10,
    body_page_count: 9,
    references_start_page: 10,
    page_budget_ok: true,
    page_budget_detail: '9/9 body pages + pure page 10 references.',
    rendered_page_pngs: ['/tmp/page-01.png'],
    blind_leak_hits: [],
    blind_hygiene_ok: true,
    repro_check_status: 'passed',
    repro_check_detail: 'Clean /tmp repro passed.',
    all_gates_passed: true,
  };
}

function makeFinding(
  id: string,
  role: PaperWritingReviewerRole,
  family: PaperWritingRunnerFamily,
  overrides: Partial<ReviewFinding> = {},
): ReviewFinding {
  return {
    finding_id: id,
    reviewer_role: role,
    runner_family: family,
    severity: 'P1',
    category: 'protocol_scope',
    title: `Finding ${id}`,
    locator: 'main.tex:10-15',
    claim_or_issue: 'Claim requires tighter scoping.',
    reviewer_challenge: 'Does the code support the full-corpus wording?',
    falsifiable_evidence: [
      {
        ref_kind: 'manuscript_line',
        locator: 'main.tex:10-15',
        summary: 'Quoted claim in Section 3.',
        sha256: null,
      },
    ],
    suggested_fix: 'Clarify protocol scope.',
    requires_human_scope_decision: false,
    ...overrides,
  };
}

async function createTempProject(tmpDir: string, maxRounds = 4): Promise<{
  repo: FilePaperWritingWorkspaceRepository;
  project: WritingProjectContext;
}> {
  const workspaceDir = path.join(tmpDir, 'workspace');
  await mkdir(workspaceDir, { recursive: true });
  await writeFile(
    path.join(workspaceDir, 'main.tex'),
    '\\documentclass{article}\\begin{document}Initial draft.\\end{document}\n',
    'utf8',
  );
  const repo = new FilePaperWritingWorkspaceRepository(path.join(tmpDir, 'storage'));
  const project: WritingProjectContext = {
    schema_version: PAPER_WRITING_PROJECT_CONTEXT_SCHEMA_VERSION,
    project_id: 'paper-writing-int-test',
    title: 'Multi-Round Convergence Integration Fixture',
    source_mode: 'local_import',
    venue_profile: PAPER_WRITING_VENUE_PRESETS.sigir,
    workspace_root: workspaceDir,
    manuscript_entry_tex: 'main.tex',
    proof_note_tex: null,
    supplement_root: null,
    claim_evidence_ledger: [],
    forbidden_identity_terms: ['secretauthor'],
    repro_command: null,
    repro_timeout_ms: 30_000,
    max_rounds: maxRounds,
    created_at: '2026-12-11T11:00:00.000Z',
  };
  await repo.createProject(project);
  return { repo, project };
}

test('PaperWritingOrchestratorService converges autonomously across 2 delta rounds with off-limits carry-over and minimal human stops', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'paper-writing-orch-conv-'));
  try {
    const { repo, project } = await createTempProject(tmpDir, 4);
    const seenPromptsByRound: Record<number, string[]> = { 1: [], 2: [] };
    let writerCalls = 0;

    const mocked = new MockedHeterogeneousRunnerAdapter(async (input) => {
      const roundMatch = input.prompt.match(/Review Round:\s*(\d+)|Round\s*(\d+)\//);
      const roundIndex = Number.parseInt(roundMatch?.[1] ?? roundMatch?.[2] ?? '1', 10);

      if (input.role_slot === 'author_triage') {
        assert.equal(input.sandbox_mode, 'read-only');
        if (roundIndex === 1) {
          const out: AuthorTriageOutput = {
            round_index: 1,
            dispositions: [
              {
                finding_id: 'R1-CODE-01',
                verified_severity: 'P1',
                disposition: 'accepted_fix',
                factual_verification: 'Confirmed Section 3.3 wording needs judged-pool precision.',
                evidence_refs: [
                  {
                    ref_kind: 'manuscript_line',
                    locator: 'main.tex:10-15',
                    summary: 'Verified wording gap.',
                    sha256: null,
                  },
                ],
                edit_summary: 'Tightened Section 3.3 wording to judged pool.',
                off_limits_after_close: true,
              },
              {
                finding_id: 'R1-THEORY-FP',
                verified_severity: 'P3',
                disposition: 'rejected_with_evidence',
                factual_verification: 'Theorem 2.3 already specifies bounded norm gamma_2 <= 1.',
                evidence_refs: [
                  {
                    ref_kind: 'theorem_step',
                    locator: 'main.tex:Eq.3',
                    summary: 'Norm constraint explicitly written.',
                    sha256: null,
                  },
                ],
                edit_summary: null,
                off_limits_after_close: true,
              },
            ],
            delta_summary: 'Accepted R1-CODE-01 fix; rejected R1-THEORY-FP false positive.',
            requires_manuscript_edit: true,
          };
          return { status: 'succeeded', structured_output: out };
        }
        const out: AuthorTriageOutput = {
          round_index: 2,
          dispositions: [
            {
              finding_id: 'R2-LAYO-NIT',
              verified_severity: 'P2',
              disposition: 'accepted_fix',
              factual_verification: 'Minor caption phrasing improvement.',
              evidence_refs: [
                {
                  ref_kind: 'manuscript_line',
                  locator: 'main.tex:40',
                  summary: 'Minor caption nit.',
                  sha256: null,
                },
              ],
              edit_summary: 'Polished Table 1 caption.',
              off_limits_after_close: true,
            },
          ],
          delta_summary: 'Only one P2 nit remained; polished cleanly.',
          requires_manuscript_edit: true,
        };
        return { status: 'succeeded', structured_output: out };
      }

      if (input.role_slot === 'manuscript_writer') {
        assert.equal(input.sandbox_mode, 'workspace-write');
        writerCalls += 1;
        await writeFile(
          path.join(project.workspace_root, 'main.tex'),
          `\\documentclass{article}\\begin{document}Revised draft round ${roundIndex}.\\end{document}\n`,
          'utf8',
        );
        const out: WriterRevisionOutput = {
          round_index: roundIndex,
          applied_finding_ids: roundIndex === 1 ? ['R1-CODE-01'] : ['R2-LAYO-NIT'],
          modified_files: ['main.tex'],
          revision_summary: `Applied verified fixes for round ${roundIndex}.`,
          notes_for_next_delta_review: ['Verify Section 3.3 judged-pool wording.'],
        };
        return { status: 'succeeded', structured_output: out };
      }

      assert.equal(input.sandbox_mode, 'read-only');
      seenPromptsByRound[roundIndex]?.push(input.prompt);

      const role = input.role_slot as PaperWritingReviewerRole;
      let findings: ReviewFinding[] = [];
      if (roundIndex === 1 && role === 'code_table_auditor') {
        findings = [makeFinding('R1-CODE-01', role, 'mocked')];
      } else if (roundIndex === 1 && role === 'theory_math_referee') {
        findings = [makeFinding('R1-THEORY-FP', role, 'mocked')];
      } else if (roundIndex === 2 && role === 'layout_blind_inspector') {
        // Verify off-limits ID from Round 1 was injected into Round 2 delta prompt
        assert.match(input.prompt, /R1-THEORY-FP/);
        assert.match(input.prompt, /R1-CODE-01/);
        findings = [makeFinding('R2-LAYO-NIT', role, 'mocked', { severity: 'P2' })];
      }

      const out: PanelistReviewOutput = {
        reviewer_role: role,
        runner_family: 'mocked',
        model_id: 'mocked-panelist',
        overall_verdict: findings.some((f) => f.severity === 'P1') ? 'borderline' : 'weak_accept',
        summary: `Round ${roundIndex} ${role} audit complete.`,
        findings,
        checked_off_limits_ids: roundIndex === 2 ? ['R1-THEORY-FP'] : [],
      };
      return { status: 'succeeded', structured_output: out };
    });

    const registry = new HeterogeneousRunnerRegistry([mocked]);
    const panelService = new MultiRoundReviewPanelService(registry, createMockedPanelLineup());
    const orchestrator = new PaperWritingOrchestratorService({
      repository: repo,
      panelService,
      gateRunner: async (opts) => makePassingGateReport(opts.manuscriptEntryTex),
    });

    const result = await orchestrator.runMultiRoundCycle(project.project_id);
    assert.equal(result.final_status, 'converged');
    assert.equal(result.rounds_executed, 2);
    assert.equal(result.escalation_packet, null);
    assert.equal(writerCalls, 2);
    assert.equal(result.rounds[0]?.evaluation.decision, 'continue_delta_round');
    assert.equal(result.rounds[1]?.evaluation.decision, 'converged');
    assert.deepEqual(result.rounds[1]?.evaluation.next_off_limits_finding_ids, [
      'R1-CODE-01',
      'R1-THEORY-FP',
      'R2-LAYO-NIT',
    ]);

    const persistedRounds = await repo.listRoundRecords(project.project_id);
    assert.equal(persistedRounds.length, 2);
    assert.equal(await repo.loadEscalation(project.project_id), null);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test('PaperWritingOrchestratorService hard-stops at round 4 cap and persists HumanEscalationPacket when P1 survives', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'paper-writing-orch-cap-'));
  try {
    const { repo, project } = await createTempProject(tmpDir, 4);

    const mocked = new MockedHeterogeneousRunnerAdapter(async (input) => {
      const roundMatch = input.prompt.match(/Review Round:\s*(\d+)|Round\s*(\d+)\//);
      const roundIndex = Number.parseInt(roundMatch?.[1] ?? roundMatch?.[2] ?? '1', 10);
      const fid = `R${roundIndex}-CODE-PERSIST`;

      if (input.role_slot === 'author_triage') {
        const out: AuthorTriageOutput = {
          round_index: roundIndex,
          dispositions: [
            {
              finding_id: fid,
              verified_severity: 'P1',
              disposition: 'accepted_fix',
              factual_verification: 'Still needs revision.',
              evidence_refs: [
                { ref_kind: 'code_line', locator: 'script.py:12', summary: 'Still mismatched.', sha256: null },
              ],
              edit_summary: 'Attempted revision.',
              off_limits_after_close: true,
            },
          ],
          delta_summary: `Round ${roundIndex} fix attempted.`,
          requires_manuscript_edit: true,
        };
        return { status: 'succeeded', structured_output: out };
      }

      if (input.role_slot === 'manuscript_writer') {
        const out: WriterRevisionOutput = {
          round_index: roundIndex,
          applied_finding_ids: [fid],
          modified_files: ['main.tex'],
          revision_summary: `Round ${roundIndex} edit.`,
          notes_for_next_delta_review: [],
        };
        return { status: 'succeeded', structured_output: out };
      }

      const role = input.role_slot as PaperWritingReviewerRole;
      const out: PanelistReviewOutput = {
        reviewer_role: role,
        runner_family: 'mocked',
        model_id: 'mocked-panelist',
        overall_verdict: 'weak_reject',
        summary: 'Persistent P1.',
        findings: role === 'code_table_auditor' ? [makeFinding(fid, role, 'mocked')] : [],
        checked_off_limits_ids: [],
      };
      return { status: 'succeeded', structured_output: out };
    });

    const orchestrator = new PaperWritingOrchestratorService({
      repository: repo,
      panelService: new MultiRoundReviewPanelService(
        new HeterogeneousRunnerRegistry([mocked]),
        createMockedPanelLineup(),
      ),
      gateRunner: async (opts) => makePassingGateReport(opts.manuscriptEntryTex),
    });

    const result = await orchestrator.runMultiRoundCycle(project.project_id);
    assert.equal(result.final_status, 'escalated_to_human');
    assert.equal(result.rounds_executed, 4);
    assert.equal(result.escalation_packet?.reason, 'round_cap_with_open_p0_p1');
    assert.equal(result.escalation_packet?.open_p0_p1_findings.length, 1);

    const savedEsc = await repo.loadEscalation(project.project_id);
    assert.equal(savedEsc?.reason, 'round_cap_with_open_p0_p1');
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test('MultiRoundReviewPanelService degrades gracefully from failing Gemini quota to fallback Claude while preserving both traces', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'paper-writing-orch-fallback-'));
  try {
    const { repo, project } = await createTempProject(tmpDir, 4);

    const makeStubAdapter = (
      family: 'codex' | 'claude' | 'gemini',
      failQuota: boolean,
    ): HeterogeneousRunnerAdapter => ({
      family,
      async checkPreflight(): Promise<RunnerPreflightReport> {
        return {
          runner_family: family,
          available: !failQuota,
          binary: family,
          version: '1.0.0',
          config_home: null,
          config_home_present: true,
          detail: 'stub',
        };
      },
      async invoke(input: HeterogeneousRunnerInvocation) {
        const traceRef = await input.save_trace(`${input.role_slot}_${family}`, { family, failQuota });
        if (failQuota) {
          return {
            status: 'failed',
            runner_family: family,
            runner_version: '1.0.0',
            model_id: `${family}-m`,
            role_slot: input.role_slot,
            sandbox_mode: input.sandbox_mode,
            reasoning_effort: input.reasoning_effort ?? 'high',
            error_code: 'CLI_AUTH_OR_QUOTA_ERROR',
            error_message: 'Quota exceeded',
            usage: { input_tokens: null, output_tokens: null, cached_input_tokens: null, duration_ms: 5 },
            trace_artifact_ref: traceRef,
            stderr_tail: '429 RESOURCE_EXHAUSTED',
          };
        }
        const out: PanelistReviewOutput = {
          reviewer_role: input.role_slot as PaperWritingReviewerRole,
          runner_family: family,
          model_id: `${family}-m`,
          overall_verdict: 'weak_accept',
          summary: `Clean audit by ${family}`,
          findings: [],
          checked_off_limits_ids: [],
        };
        return {
          status: 'succeeded',
          runner_family: family,
          runner_version: '1.0.0',
          model_id: `${family}-m`,
          role_slot: input.role_slot,
          sandbox_mode: input.sandbox_mode,
          reasoning_effort: input.reasoning_effort ?? 'high',
          structured_output: out,
          raw_message: JSON.stringify(out),
          usage: { input_tokens: 100, output_tokens: 50, cached_input_tokens: 0, duration_ms: 10 },
          trace_artifact_ref: traceRef,
          stderr_tail: '',
        };
      },
    });

    const lineup: HeterogeneousPanelLineup = {
      panelists: [
        { role_slot: 'theory_math_referee', primary_family: 'claude', fallback_family: 'codex', reasoning_effort: 'high' },
        { role_slot: 'code_table_auditor', primary_family: 'codex', fallback_family: 'claude', reasoning_effort: 'high' },
        { role_slot: 'venue_area_chair', primary_family: 'gemini', fallback_family: 'claude', reasoning_effort: 'high' },
      ],
      author_triage: { role_slot: 'author_triage', primary_family: 'codex', fallback_family: 'claude', reasoning_effort: 'high' },
      manuscript_writer: { role_slot: 'manuscript_writer', primary_family: 'codex', fallback_family: 'claude', reasoning_effort: 'high' },
      min_successful_panelists: 2,
    };

    const registry = new HeterogeneousRunnerRegistry([
      makeStubAdapter('codex', false),
      makeStubAdapter('claude', false),
      makeStubAdapter('gemini', true), // Gemini quota failure triggers fallback to Claude!
    ]);

    const orchestrator = new PaperWritingOrchestratorService({
      repository: repo,
      panelService: new MultiRoundReviewPanelService(registry, lineup),
      gateRunner: async (opts) => makePassingGateReport(opts.manuscriptEntryTex),
    });

    const result = await orchestrator.runMultiRoundCycle(project.project_id);
    assert.equal(result.final_status, 'converged');
    assert.equal(result.rounds_executed, 1);

    const outcomes = result.rounds[0]?.panelist_outcomes ?? [];
    // 3 primary attempts (1 failed gemini + 2 succeeded) + 1 fallback succeeded claude = 4 recorded outcomes
    assert.equal(outcomes.length, 4);
    assert.ok(
      outcomes.some(
        (o) =>
          o.role_slot === 'venue_area_chair' &&
          o.runner_family === 'gemini' &&
          o.status === 'failed' &&
          o.error_code === 'CLI_AUTH_OR_QUOTA_ERROR',
      ),
    );
    assert.ok(
      outcomes.some(
        (o) =>
          o.role_slot === 'venue_area_chair' &&
          o.runner_family === 'claude' &&
          o.status === 'succeeded',
      ),
    );
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
