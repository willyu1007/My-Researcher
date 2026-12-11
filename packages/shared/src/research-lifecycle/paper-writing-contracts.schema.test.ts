import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import {
  PAPER_WRITING_ESCALATION_PACKET_SCHEMA_VERSION,
  PAPER_WRITING_PROJECT_CONTEXT_SCHEMA_VERSION,
  PAPER_WRITING_REVIEW_PACKET_SCHEMA_VERSION,
  PAPER_WRITING_VENUE_PRESETS,
  authorTriageOutputSchema,
  deterministicSubmissionGateReportSchema,
  heterogeneousRunnerOutcomeSchema,
  humanEscalationPacketSchema,
  multiRoundReviewRoundRecordSchema,
  panelistReviewOutputSchema,
  writingProjectContextSchema,
  type AuthorTriageOutput,
  type DeterministicSubmissionGateReport,
  type HeterogeneousRunnerOutcome,
  type HumanEscalationPacket,
  type MultiRoundReviewRoundRecord,
  type PanelistReviewOutput,
  type WritingProjectContext,
} from './paper-writing-contracts.js';
import { evaluateDebateRoundConvergence, sha256Prefixed } from './research-debate-convergence-primitives.js';

async function validatesBody(schema: Record<string, unknown>, body: unknown): Promise<boolean> {
  const app = Fastify({
    ajv: {
      customOptions: {
        allErrors: true,
        removeAdditional: false,
      },
    },
  });
  app.post('/validate', { schema: { body: schema } }, async () => ({ ok: true }));
  try {
    const result = await app.inject({
      method: 'POST',
      url: '/validate',
      payload: body as Record<string, unknown>,
    });
    return result.statusCode === 200;
  } finally {
    await app.close();
  }
}

function makeCleanGateReport(): DeterministicSubmissionGateReport {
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
    page_budget_detail: 'Body uses 9/9 pages; pure references start on page 10.',
    rendered_page_pngs: ['/tmp/paper/page-01.png'],
    blind_leak_hits: [],
    blind_hygiene_ok: true,
    repro_check_status: 'passed',
    repro_check_detail: 'Clean /tmp reproduction exited 0.',
    all_gates_passed: true,
  };
}

test('WritingProjectContext schema accepts valid SIGIR CS LaTeX context and rejects unknown properties', async () => {
  const validContext: WritingProjectContext = {
    schema_version: PAPER_WRITING_PROJECT_CONTEXT_SCHEMA_VERSION,
    project_id: 'sigir-paper1-fixture',
    title: 'Order-Preserving Qualification Fusion Boundaries',
    source_mode: 'local_import',
    venue_profile: PAPER_WRITING_VENUE_PRESETS.sigir,
    workspace_root: '/tmp/paper1-fixture',
    manuscript_entry_tex: 'manuscript/paper1_sigir.tex',
    proof_note_tex: 'supplement/theorem31_proof_note.tex',
    supplement_root: 'supplement',
    claim_evidence_ledger: [
      {
        claim_id: 'C-01',
        manuscript_locator: 'manuscript/paper1_sigir.tex:120-128',
        claim_text: 'Uncapped additive fusion preserves 0/24 exact prefixes.',
        evidence_refs: [
          {
            ref_kind: 'data_artifact',
            locator: 'supplement/results/clef_summary.json',
            summary: 'Exact prefix match count = 0/24 across 3 frozen encoders.',
            sha256: sha256Prefixed('clef-summary'),
          },
        ],
        numeric_assertions: [
          {
            label: 'CLEF uncapped exact match',
            manuscript_value: '0/24',
            source_value: '0/24',
            source_locator: 'supplement/results/clef_summary.json#L14',
            verified: true,
          },
        ],
      },
    ],
    forbidden_identity_terms: ['yurui', 'willyu1007', '/Users/yurui'],
    repro_command: 'python3 scripts/verify_tables.py',
    repro_timeout_ms: 120000,
    max_rounds: 4,
    created_at: '2026-12-11T10:00:00.000Z',
  };

  assert.equal(await validatesBody(writingProjectContextSchema, validContext), true);
  assert.equal(
    await validatesBody(writingProjectContextSchema, { ...validContext, extra_field: true }),
    false,
  );
  assert.equal(
    await validatesBody(writingProjectContextSchema, { ...validContext, max_rounds: 9 }),
    false,
  );
});

test('PanelistReviewOutput, AuthorTriageOutput, HeterogeneousRunnerOutcome, GateReport, RoundRecord, and Escalation schemas validate strictly', async () => {
  const panelOutput: PanelistReviewOutput = {
    reviewer_role: 'code_table_auditor',
    runner_family: 'codex',
    model_id: 'gpt-6.2-sol',
    overall_verdict: 'borderline',
    summary: 'One protocol scope wording mismatch in Section 3.3.',
    findings: [
      {
        finding_id: 'R1-CODE-01',
        reviewer_role: 'code_table_auditor',
        runner_family: 'codex',
        severity: 'P1',
        category: 'protocol_scope',
        title: 'TREC candidate pool uses judged document keys',
        locator: 'supplement/run_trec_covid_28b.py:120-129',
        claim_or_issue: 'Text calls BM25 qrel-blind while indexing qrels[qid].keys().',
        reviewer_challenge: 'Can BM25 build the same candidate pool without judgment membership?',
        falsifiable_evidence: [
          {
            ref_kind: 'code_line',
            locator: 'supplement/run_trec_covid_28b.py:120-129',
            summary: 'Index built over judged document keys per topic.',
            sha256: null,
          },
        ],
        suggested_fix: 'State judged-pool candidate membership explicitly in Section 3.3.',
        requires_human_scope_decision: false,
      },
    ],
    checked_off_limits_ids: [],
  };

  const triageOutput: AuthorTriageOutput = {
    round_index: 1,
    dispositions: [
      {
        finding_id: 'R1-CODE-01',
        verified_severity: 'P1',
        disposition: 'scoped_clarify',
        factual_verification: 'Confirmed lines 120-129 restrict candidate set to judged keys.',
        evidence_refs: [
          {
            ref_kind: 'code_line',
            locator: 'supplement/run_trec_covid_28b.py:120-129',
            summary: 'Confirmed judged candidate pool construction.',
            sha256: null,
          },
        ],
        edit_summary: 'Rewrote Section 3.3 to state per-topic judged-pool BM25 protocol.',
        off_limits_after_close: true,
      },
    ],
    delta_summary: 'Clarified Section 3.3 judged-pool protocol.',
    requires_manuscript_edit: true,
  };

  const successOutcome: HeterogeneousRunnerOutcome = {
    status: 'succeeded',
    runner_family: 'codex',
    runner_version: '0.174.0',
    model_id: 'gpt-6.2-sol',
    role_slot: 'code_table_auditor',
    sandbox_mode: 'read-only',
    reasoning_effort: 'high',
    structured_output: panelOutput,
    raw_message: JSON.stringify(panelOutput),
    usage: {
      input_tokens: 1200,
      output_tokens: 450,
      cached_input_tokens: 300,
      duration_ms: 4200,
    },
    trace_artifact_ref: 'rounds/r01/traces/code_table_auditor.json',
    stderr_tail: '',
  };

  const failureOutcome: HeterogeneousRunnerOutcome = {
    status: 'failed',
    runner_family: 'gemini',
    runner_version: '0.70.0',
    model_id: 'gemini-3-pro',
    role_slot: 'venue_area_chair',
    sandbox_mode: 'read-only',
    reasoning_effort: 'high',
    error_code: 'CLI_AUTH_OR_QUOTA_ERROR',
    error_message: 'Quota exceeded for gemini CLI session.',
    usage: {
      input_tokens: null,
      output_tokens: null,
      cached_input_tokens: null,
      duration_ms: 850,
    },
    trace_artifact_ref: 'rounds/r01/traces/venue_area_chair.json',
    stderr_tail: 'RESOURCE_EXHAUSTED',
  };

  const gateReport = makeCleanGateReport();
  const evaluation = evaluateDebateRoundConvergence({
    round_index: 1,
    max_rounds: 4,
    delta_base_hash: sha256Prefixed('base-manuscript'),
    prior_off_limits_ids: [],
    panelist_outputs: [panelOutput],
    dispositions: triageOutput.dispositions,
    effective_gate_report: gateReport,
  });

  const roundRecord: MultiRoundReviewRoundRecord = {
    schema_version: PAPER_WRITING_REVIEW_PACKET_SCHEMA_VERSION,
    project_id: 'sigir-paper1-fixture',
    round_index: 1,
    started_at: '2026-12-11T10:00:00.000Z',
    completed_at: '2026-12-11T10:05:00.000Z',
    delta_base_hash: sha256Prefixed('base-manuscript'),
    prior_off_limits_ids: [],
    pre_review_gate_report: gateReport,
    panelist_outcomes: [successOutcome, failureOutcome],
    panelist_outputs: [panelOutput],
    author_triage_outcome: {
      ...successOutcome,
      role_slot: 'author_triage',
      structured_output: triageOutput,
      raw_message: JSON.stringify(triageOutput),
    },
    dispositions: triageOutput.dispositions,
    writer_revision_outcome: null,
    post_edit_gate_report: gateReport,
    evaluation,
  };

  const escalationPacket: HumanEscalationPacket = {
    schema_version: PAPER_WRITING_ESCALATION_PACKET_SCHEMA_VERSION,
    project_id: 'sigir-paper1-fixture',
    escalated_at: '2026-12-11T10:30:00.000Z',
    escalated_at_round: 4,
    max_rounds: 4,
    reason: 'round_cap_with_open_p0_p1',
    summary: 'One P1 finding remains after round 4 cap.',
    open_p0_p1_findings: panelOutput.findings,
    human_scope_findings: [],
    gate_failures: [],
    runner_failures: [],
    recommended_options: ['Scope claim to judged pool', 'Run full-corpus BM25 baseline'],
  };

  assert.equal(await validatesBody(panelistReviewOutputSchema, panelOutput), true);
  assert.equal(await validatesBody(authorTriageOutputSchema, triageOutput), true);
  assert.equal(await validatesBody(heterogeneousRunnerOutcomeSchema, successOutcome), true);
  assert.equal(await validatesBody(heterogeneousRunnerOutcomeSchema, failureOutcome), true);
  assert.equal(await validatesBody(deterministicSubmissionGateReportSchema, gateReport), true);
  assert.equal(await validatesBody(multiRoundReviewRoundRecordSchema, roundRecord), true);
  assert.equal(await validatesBody(humanEscalationPacketSchema, escalationPacket), true);

  // Reject malformed runner outcome missing required status branch fields
  assert.equal(
    await validatesBody(heterogeneousRunnerOutcomeSchema, {
      ...failureOutcome,
      error_code: undefined,
    }),
    false,
  );
});
