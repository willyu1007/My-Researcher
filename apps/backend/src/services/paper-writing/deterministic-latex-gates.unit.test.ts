import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  PAPER_WRITING_PROJECT_CONTEXT_SCHEMA_VERSION,
  PAPER_WRITING_VENUE_PRESETS,
  type WritingProjectContext,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';
import {
  analyzePageBudgetFromPdfText,
  parseLatexLogForErrorsAndOverfull,
  runDeterministicSubmissionGates,
  scanTextForBlindLeaks,
} from './deterministic-latex-gates.js';
import { FilePaperWritingWorkspaceRepository } from './workspace-repository.js';

test('parseLatexLogForErrorsAndOverfull flags fatal errors and Overfull hbox above threshold', () => {
  const sampleLog = [
    'Overfull \\hbox (0.45pt too wide) in paragraph at lines 42--48',
    'Overfull \\hbox (12.8pt too wide) in paragraph at lines 99--105',
    '! Undefined control sequence.',
    'l.114 \\badmacro{x}',
  ].join('\n');

  const strict = parseLatexLogForErrorsAndOverfull(sampleLog, 0);
  assert.equal(strict.compile_errors.length, 1);
  assert.match(strict.compile_errors[0] ?? '', /Undefined control sequence/);
  assert.equal(strict.overfull_hbox_warnings.length, 2);

  const tolerant = parseLatexLogForErrorsAndOverfull(sampleLog, 1.0);
  assert.equal(tolerant.overfull_hbox_warnings.length, 1);
  assert.equal(tolerant.overfull_hbox_warnings[0]?.line, 99);
});

test('analyzePageBudgetFromPdfText enforces strict 9.00 body pages + pure Page 10 REFERENCES for SIGIR', () => {
  const sigir = PAPER_WRITING_VENUE_PRESETS.sigir;

  // Clean 9 body pages + pure references on page 10 (including acmart review-mode headers & line numbers)
  const cleanPages = Array.from({ length: 9 }, (_, i) => `Body text on page ${i + 1}. More prose.`);
  cleanPages.push(
    'SIGIR Submission, 2026, Blind Review\n1045\n1046\n1047\nAnon.\nREFERENCES\n[1] Smith et al. 2025.',
  );
  const clean = analyzePageBudgetFromPdfText(cleanPages, sigir);
  assert.equal(clean.body_page_count, 9);
  assert.equal(clean.references_start_page, 10);
  assert.equal(clean.page_budget_ok, true);

  // Spillover: body paragraph spills onto top of page 10 before REFERENCES -> 10 body pages -> FAIL
  const spillPages = Array.from({ length: 9 }, (_, i) => `Body text on page ${i + 1}.`);
  spillPages.push(
    'This conclusion sentence spilled onto page ten and exceeds the strict nine-page SIGIR body limit.\nREFERENCES\n[1] Smith et al.',
  );
  const spill = analyzePageBudgetFromPdfText(spillPages, sigir);
  assert.equal(spill.body_page_count, 10);
  assert.equal(spill.references_start_page, 10);
  assert.equal(spill.page_budget_ok, false);
});

test('scanTextForBlindLeaks catches forbidden author terms and host home paths', () => {
  const text = [
    '% Author: JaneDoe',
    'Data loaded from /Users/researcher/private/data.csv',
    'Clean anonymous line.',
  ].join('\n');
  const hits = scanTextForBlindLeaks(text, 'main.tex', ['janedoe'], true);
  assert.equal(hits.length, 2);
  assert.equal(hits[0]?.line, 1);
  assert.equal(hits[1]?.line, 2);
});

test('runDeterministicSubmissionGates compiles clean CS LaTeX manuscript and rejects injected defects (syntax, overfull, page overflow, blind leak, repro failure)', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'paper-writing-gates-test-'));
  try {
    const workspaceDir = path.join(tmpDir, 'workspace');
    const artifactDir = path.join(tmpDir, 'artifacts');
    const repo = new FilePaperWritingWorkspaceRepository(path.join(tmpDir, 'repo'));

    const projectContext: WritingProjectContext = {
      schema_version: PAPER_WRITING_PROJECT_CONTEXT_SCHEMA_VERSION,
      project_id: 'gate-test-paper',
      title: 'Deterministic Gate Test Paper',
      source_mode: 'local_import',
      venue_profile: { ...PAPER_WRITING_VENUE_PRESETS.custom, body_page_limit: 1, overfull_pt_limit: 0 },
      workspace_root: workspaceDir,
      manuscript_entry_tex: 'main.tex',
      proof_note_tex: null,
      supplement_root: null,
      claim_evidence_ledger: [],
      forbidden_identity_terms: ['SecretAuthorName'],
      repro_command: 'python3 -c "print(1 + 1)"',
      repro_timeout_ms: 30_000,
      max_rounds: 4,
      created_at: '2026-12-11T10:00:00.000Z',
    };
    await repo.createProject(projectContext);
    const loaded = await repo.loadProject('gate-test-paper');
    assert.equal(loaded?.project_id, 'gate-test-paper');

    // 1. Clean 1-page manuscript + pure page 2 References + passing repro -> ALL GATES PASS
    await writeFile(
      path.join(tmpDir, 'workspace-init.txt'),
      'init',
      'utf8',
    );
    await import('node:fs/promises').then((fs) => fs.mkdir(workspaceDir, { recursive: true }));
    const cleanTex = [
      '\\documentclass{article}',
      '\\begin{document}',
      '\\section{Introduction}',
      'This is a clean anonymous single-page English manuscript body.',
      '\\clearpage',
      '\\section*{REFERENCES}',
      '[1] Anonymous Baseline Reference (2026).',
      '\\end{document}',
      '',
    ].join('\n');
    await writeFile(path.join(workspaceDir, 'main.tex'), cleanTex, 'utf8');

    const cleanReport = await runDeterministicSubmissionGates({
      workspaceRoot: workspaceDir,
      manuscriptEntryTex: 'main.tex',
      venueProfile: projectContext.venue_profile,
      artifactDir: path.join(artifactDir, 'clean'),
      forbiddenIdentityTerms: projectContext.forbidden_identity_terms,
      reproCommand: projectContext.repro_command,
      renderPages: true,
    });
    assert.equal(cleanReport.compile_ok, true, cleanReport.compile_errors.join('; '));
    assert.equal(cleanReport.overfull_hbox_count, 0);
    assert.equal(cleanReport.body_page_count, 1, cleanReport.page_budget_detail);
    assert.equal(cleanReport.references_start_page, 2);
    assert.equal(cleanReport.page_budget_ok, true);
    assert.equal(cleanReport.blind_hygiene_ok, true);
    assert.equal(cleanReport.repro_check_status, 'passed');
    assert.equal(cleanReport.rendered_page_pngs.length, 2);
    assert.equal(cleanReport.all_gates_passed, true);

    // 2. Inject Overfull hbox + page overflow + blind leak + failing repro -> ALL CAUGHT
    const badTex = [
      '\\documentclass{article}',
      '\\begin{document}',
      '% SecretAuthorName leaked in comment',
      '\\noindent\\makebox[20cm]{This box intentionally overflows the text width.}',
      '\\clearpage',
      'This extra body paragraph overflows the one-page body limit onto page two.',
      '\\clearpage',
      '\\section*{REFERENCES}',
      '[1] Ref.',
      '\\end{document}',
      '',
    ].join('\n');
    await writeFile(path.join(workspaceDir, 'main.tex'), badTex, 'utf8');

    const badReport = await runDeterministicSubmissionGates({
      workspaceRoot: workspaceDir,
      manuscriptEntryTex: 'main.tex',
      venueProfile: projectContext.venue_profile,
      artifactDir: path.join(artifactDir, 'bad'),
      forbiddenIdentityTerms: projectContext.forbidden_identity_terms,
      reproCommand: 'python3 -c "import sys; sys.exit(2)"',
      renderPages: false,
    });
    assert.equal(badReport.compile_ok, true);
    assert.ok(badReport.overfull_hbox_count >= 1, 'Expected Overfull hbox detection');
    assert.equal(badReport.body_page_count, 2);
    assert.equal(badReport.page_budget_ok, false);
    assert.equal(badReport.blind_hygiene_ok, false);
    assert.ok(badReport.blind_leak_hits.length >= 1);
    assert.equal(badReport.repro_check_status, 'failed');
    assert.equal(badReport.all_gates_passed, false);

    // 3. Inject LaTeX syntax error -> compile_ok = false
    await writeFile(
      path.join(workspaceDir, 'main.tex'),
      '\\documentclass{article}\\begin{document}\\totallyUndefinedMacroHere\\end{document}\n',
      'utf8',
    );
    const brokenReport = await runDeterministicSubmissionGates({
      workspaceRoot: workspaceDir,
      manuscriptEntryTex: 'main.tex',
      venueProfile: projectContext.venue_profile,
      artifactDir: path.join(artifactDir, 'broken'),
      forbiddenIdentityTerms: [],
      renderPages: false,
    });
    assert.equal(brokenReport.compile_ok, false);
    assert.ok(brokenReport.compile_errors.length >= 1);
    assert.equal(brokenReport.all_gates_passed, false);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
