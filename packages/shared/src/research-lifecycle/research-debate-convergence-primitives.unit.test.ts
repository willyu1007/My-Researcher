import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  DeterministicSubmissionGateReport,
  FindingDisposition,
  PanelistReviewOutput,
  ReviewFinding,
} from './paper-writing-contracts.js';
import {
  evaluateDebateRoundConvergence,
  sha256Prefixed,
  stableCanonicalJson,
  validateDispositionCoverage,
  validateReviewFindingBatch,
} from './research-debate-convergence-primitives.js';

function makeGateReport(overrides: Partial<DeterministicSubmissionGateReport> = {}): DeterministicSubmissionGateReport {
  return {
    checked_at: '2026-12-11T10:00:00.000Z',
    manuscript_tex_path: '/tmp/paper/main.tex',
    compiled_pdf_path: '/tmp/paper/main.pdf',
    compile_ok: true,
    compile_errors: [],
    overfull_hbox_count: 0,
    overfull_hbox_warnings: [],
    total_page_count: 10,
    body_page_count: 9,
    references_start_page: 10,
    page_budget_ok: true,
    page_budget_detail: '9/9 body pages + pure references on page 10.',
    rendered_page_pngs: ['/tmp/paper/p1.png'],
    blind_leak_hits: [],
    blind_hygiene_ok: true,
    repro_check_status: 'passed',
    repro_check_detail: 'Clean /tmp run exited 0.',
    all_gates_passed: true,
    ...overrides,
  };
}

function makeFinding(overrides: Partial<ReviewFinding> = {}): ReviewFinding {
  return {
    finding_id: 'R1-THEORY-01',
    reviewer_role: 'theory_math_referee',
    runner_family: 'claude',
    severity: 'P1',
    category: 'theory_math',
    title: 'Proposition 2.6 symbol definition missing',
    locator: 'main.tex:210-220',
    claim_or_issue: 'Symbols b and Gamma used before inline reminder.',
    reviewer_challenge: 'Where are b and Gamma defined in Section 2?',
    falsifiable_evidence: [
      {
        ref_kind: 'manuscript_line',
        locator: 'main.tex:210-220',
        summary: 'Proposition 2.6 references b and Gamma without restatement.',
        sha256: null,
      },
    ],
    suggested_fix: 'Define b and Gamma inline right above Proposition 2.6.',
    requires_human_scope_decision: false,
    ...overrides,
  };
}

function makeDisposition(overrides: Partial<FindingDisposition> = {}): FindingDisposition {
  return {
    finding_id: 'R1-THEORY-01',
    verified_severity: 'P1',
    disposition: 'accepted_fix',
    factual_verification: 'Verified main.tex:210-220 uses Gamma without inline recall.',
    evidence_refs: [
      {
        ref_kind: 'manuscript_line',
        locator: 'main.tex:210-220',
        summary: 'Checked Proposition 2.6 tex source.',
        sha256: null,
      },
    ],
    edit_summary: 'Added inline symbol reminder before Proposition 2.6.',
    off_limits_after_close: true,
    ...overrides,
  };
}

function makePanelist(findings: ReviewFinding[]): PanelistReviewOutput {
  return {
    reviewer_role: 'theory_math_referee',
    runner_family: 'claude',
    model_id: 'claude-opus-4',
    overall_verdict: findings.length > 0 ? 'borderline' : 'weak_accept',
    summary: findings.length > 0 ? 'Found actionable defects.' : 'No verified blockers remain.',
    findings,
    checked_off_limits_ids: [],
  };
}

test('stableCanonicalJson and sha256Prefixed are key-order invariant', () => {
  const a = { b: 2, a: 1, nested: { z: true, y: undefined, x: 'ok' } };
  const b = { nested: { x: 'ok', z: true }, a: 1, b: 2 };
  assert.equal(stableCanonicalJson(a), stableCanonicalJson(b));
  assert.equal(sha256Prefixed(a), sha256Prefixed(b));
  assert.match(sha256Prefixed(a), /^sha256:[a-f0-9]{64}$/);
});

test('validateReviewFindingBatch detects duplicate IDs, reopened off-limits IDs, and ungrounded P0/P1 findings', () => {
  const f1 = makeFinding({ finding_id: 'F-DUP' });
  const f2 = makeFinding({ finding_id: 'F-DUP' });
  const f3 = makeFinding({ finding_id: 'F-CLOSED' });
  const f4 = makeFinding({ finding_id: 'F-UNGROUNDED', severity: 'P0', falsifiable_evidence: [] });

  const result = validateReviewFindingBatch([f1, f2, f3, f4], ['F-CLOSED']);
  assert.equal(result.valid, false);
  assert.deepEqual(result.duplicate_finding_ids, ['F-DUP']);
  assert.deepEqual(result.reopened_off_limits_ids, ['F-CLOSED']);
  assert.deepEqual(result.ungrounded_p0_p1_ids, ['F-UNGROUNDED']);
});

test('validateDispositionCoverage enforces exact 1-to-1 coverage and non-empty evidence refs', () => {
  const f1 = makeFinding({ finding_id: 'F-1' });
  const f2 = makeFinding({ finding_id: 'F-2' });

  // Missing F-2, orphan F-99, ungrounded F-1
  const bad = validateDispositionCoverage(
    [f1, f2],
    [
      makeDisposition({ finding_id: 'F-1', evidence_refs: [] }),
      makeDisposition({ finding_id: 'F-99' }),
    ],
  );
  assert.equal(bad.valid, false);
  assert.deepEqual(bad.missing_finding_ids, ['F-2']);
  assert.deepEqual(bad.orphan_finding_ids, ['F-99']);
  assert.deepEqual(bad.ungrounded_disposition_ids, ['F-1']);

  // Zero findings with orphan disposition is rejected
  const orphanOnly = validateDispositionCoverage([], [makeDisposition({ finding_id: 'F-1' })]);
  assert.equal(orphanOnly.valid, false);
  assert.deepEqual(orphanOnly.orphan_finding_ids, ['F-1']);

  // Exact 1-to-1 with evidence passes
  const good = validateDispositionCoverage(
    [f1, f2],
    [makeDisposition({ finding_id: 'F-1' }), makeDisposition({ finding_id: 'F-2' })],
  );
  assert.equal(good.valid, true);
  assert.deepEqual(good.errors, []);
});

test('evaluateDebateRoundConvergence continues delta round on verified P1 before cap, graduates closed IDs to off-limits, and converges once clean', () => {
  const baseHash = sha256Prefixed('round-1-draft');
  const fP1 = makeFinding({ finding_id: 'R1-P1', severity: 'P1' });
  const fFalsePos = makeFinding({ finding_id: 'R1-FP', severity: 'P1' });

  const round1 = evaluateDebateRoundConvergence({
    round_index: 1,
    max_rounds: 4,
    delta_base_hash: baseHash,
    prior_off_limits_ids: [],
    panelist_outputs: [makePanelist([fP1, fFalsePos])],
    dispositions: [
      makeDisposition({ finding_id: 'R1-P1', verified_severity: 'P1', disposition: 'accepted_fix' }),
      makeDisposition({
        finding_id: 'R1-FP',
        verified_severity: 'P3',
        disposition: 'rejected_with_evidence',
        edit_summary: null,
        off_limits_after_close: true,
      }),
    ],
    effective_gate_report: makeGateReport(),
  });

  assert.equal(round1.decision, 'continue_delta_round');
  assert.equal(round1.escalation_reason, null);
  assert.equal(round1.open_p0_p1_count, 1);
  assert.deepEqual(round1.rejected_finding_ids, ['R1-FP']);
  assert.deepEqual(round1.next_off_limits_finding_ids, ['R1-FP']);
  assert.deepEqual(round1.fixed_pending_delta_verification_ids, ['R1-P1']);

  // Round 2 delta audit raises only one P2 nit -> no reflex re-review, converges immediately!
  const fNit = makeFinding({ finding_id: 'R2-NIT', severity: 'P2' });
  const round2 = evaluateDebateRoundConvergence({
    round_index: 2,
    max_rounds: 4,
    delta_base_hash: sha256Prefixed('round-2-draft'),
    prior_off_limits_ids: round1.next_off_limits_finding_ids,
    prior_fixed_pending_verification_ids: round1.fixed_pending_delta_verification_ids,
    panelist_outputs: [makePanelist([fNit])],
    dispositions: [
      makeDisposition({
        finding_id: 'R2-NIT',
        verified_severity: 'P2',
        disposition: 'accepted_fix',
      }),
    ],
    effective_gate_report: makeGateReport(),
  });

  assert.equal(round2.decision, 'converged');
  assert.equal(round2.open_p0_p1_count, 0);
  // Prior fixed R1-P1 graduated into off-limits alongside R1-FP and R2-NIT
  assert.deepEqual(round2.next_off_limits_finding_ids, ['R1-FP', 'R1-P1', 'R2-NIT']);
});

test('evaluateDebateRoundConvergence hard-stops and escalates at round 4 cap with open P0/P1, on human scope findings, or on gate blockage', () => {
  const fP0 = makeFinding({ finding_id: 'R4-P0', severity: 'P0' });
  const atCap = evaluateDebateRoundConvergence({
    round_index: 4,
    max_rounds: 4,
    delta_base_hash: sha256Prefixed('r4'),
    prior_off_limits_ids: [],
    panelist_outputs: [makePanelist([fP0])],
    dispositions: [
      makeDisposition({ finding_id: 'R4-P0', verified_severity: 'P0', disposition: 'accepted_fix' }),
    ],
    effective_gate_report: makeGateReport(),
  });
  assert.equal(atCap.decision, 'escalate_to_human');
  assert.equal(atCap.escalation_reason, 'round_cap_with_open_p0_p1');

  // Human scope decision triggers immediate escalation even in Round 1
  const fScope = makeFinding({
    finding_id: 'R1-SCOPE',
    severity: 'P1',
    requires_human_scope_decision: true,
  });
  const scopeEsc = evaluateDebateRoundConvergence({
    round_index: 1,
    max_rounds: 4,
    delta_base_hash: sha256Prefixed('r1-scope'),
    prior_off_limits_ids: [],
    panelist_outputs: [makePanelist([fScope])],
    dispositions: [
      makeDisposition({
        finding_id: 'R1-SCOPE',
        verified_severity: 'P1',
        disposition: 'deferred_human_scope',
        edit_summary: null,
      }),
    ],
    effective_gate_report: makeGateReport(),
  });
  assert.equal(scopeEsc.decision, 'escalate_to_human');
  assert.equal(scopeEsc.escalation_reason, 'human_scope_decision_required');

  // Failed deterministic gate prevents premature convergence
  const gateBlockedR1 = evaluateDebateRoundConvergence({
    round_index: 1,
    max_rounds: 4,
    delta_base_hash: sha256Prefixed('r1-gate'),
    prior_off_limits_ids: [],
    panelist_outputs: [makePanelist([])],
    dispositions: [],
    effective_gate_report: makeGateReport({ blind_hygiene_ok: false, all_gates_passed: false }),
  });
  assert.equal(gateBlockedR1.decision, 'continue_delta_round');

  const gateBlockedR4 = evaluateDebateRoundConvergence({
    round_index: 4,
    max_rounds: 4,
    delta_base_hash: sha256Prefixed('r4-gate'),
    prior_off_limits_ids: [],
    panelist_outputs: [makePanelist([])],
    dispositions: [],
    effective_gate_report: makeGateReport({ blind_hygiene_ok: false, all_gates_passed: false }),
  });
  assert.equal(gateBlockedR4.decision, 'escalate_to_human');
  assert.equal(gateBlockedR4.escalation_reason, 'deterministic_gate_blocked');
});
