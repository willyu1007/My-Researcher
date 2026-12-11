/**
 * Cross-model heterogeneous multi-round review panel service (T-160 Phase 1).
 *
 * Runs cold-read / delta-scoped specialist reviewers in parallel under strict `read-only`
 * sandboxes across distinct model families (`claude`, `codex`, `gemini`, or `mocked` for CI),
 * supports explicit fallback degradation when one CLI family hits auth/quota limits (preserving
 * full failure + fallback traces), and orchestrates factual author triage (`read-only`) and
 * scoped manuscript revision (`workspace-write`).
 */

import {
  authorTriageOutputSchema,
  panelistReviewOutputSchema,
  writerRevisionOutputSchema,
  type AuthorTriageOutput,
  type DeterministicSubmissionGateReport,
  type FindingDisposition,
  type HeterogeneousRunnerOutcome,
  type PanelistReviewOutput,
  type PaperWritingReasoningEffort,
  type PaperWritingReviewerRole,
  type PaperWritingRoleSlot,
  type PaperWritingRunnerFamily,
  type ReviewFinding,
  type WriterRevisionOutput,
  type WritingProjectContext,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';
import type { CompiledWritingKnowledgeBundle } from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-knowledge-contracts';
import type { HeterogeneousRunnerRegistry } from './heterogeneous-cli-runner.js';
import { renderKnowledgePromptDigest } from './knowledge-query-service.js';

export interface RoleRunnerAssignment {
  role_slot: PaperWritingRoleSlot;
  primary_family: PaperWritingRunnerFamily;
  fallback_family: PaperWritingRunnerFamily | null;
  model_id?: string;
  fallback_model_id?: string;
  reasoning_effort: PaperWritingReasoningEffort;
  timeout_ms?: number;
}

export interface HeterogeneousPanelLineup {
  panelists: readonly RoleRunnerAssignment[];
  author_triage: RoleRunnerAssignment;
  manuscript_writer: RoleRunnerAssignment;
  min_successful_panelists: number;
}

export function createDefaultHeterogeneousPanelLineup(): HeterogeneousPanelLineup {
  return {
    panelists: [
      {
        role_slot: 'theory_math_referee',
        primary_family: 'claude',
        fallback_family: 'codex',
        reasoning_effort: 'high',
      },
      {
        role_slot: 'code_table_auditor',
        primary_family: 'codex',
        fallback_family: 'claude',
        reasoning_effort: 'high',
      },
      {
        role_slot: 'venue_area_chair',
        primary_family: 'gemini',
        fallback_family: 'claude',
        reasoning_effort: 'high',
      },
      {
        role_slot: 'layout_blind_inspector',
        primary_family: 'claude',
        fallback_family: 'codex',
        reasoning_effort: 'medium',
      },
    ],
    author_triage: {
      role_slot: 'author_triage',
      primary_family: 'codex',
      fallback_family: 'claude',
      reasoning_effort: 'high',
    },
    manuscript_writer: {
      role_slot: 'manuscript_writer',
      primary_family: 'codex',
      fallback_family: 'claude',
      reasoning_effort: 'high',
    },
    min_successful_panelists: 2,
  };
}

export function createMockedPanelLineup(): HeterogeneousPanelLineup {
  const mockedSlot = (
    roleSlot: PaperWritingRoleSlot,
    effort: PaperWritingReasoningEffort = 'high',
  ): RoleRunnerAssignment => ({
    role_slot: roleSlot,
    primary_family: 'mocked',
    fallback_family: null,
    reasoning_effort: effort,
  });

  return {
    panelists: [
      mockedSlot('theory_math_referee'),
      mockedSlot('code_table_auditor'),
      mockedSlot('venue_area_chair'),
      mockedSlot('layout_blind_inspector', 'medium'),
    ],
    author_triage: mockedSlot('author_triage'),
    manuscript_writer: mockedSlot('manuscript_writer'),
    min_successful_panelists: 2,
  };
}

const ROLE_CHARTERS: Readonly<Record<PaperWritingReviewerRole, string>> = {
  theory_math_referee:
    'Audit theorem statements, proofs, hypotheses, symbol definitions, edge cases, and logical boundaries between worst-case impossibility theorems and empirical observations.',
  code_table_auditor:
    'Audit experimental scripts, raw result artifacts, statistical tests, and manuscript tables/figures to detect any numeric mismatch, protocol wording overclaim, or cache/reproducibility defect.',
  venue_area_chair:
    'Evaluate overall top-conference novelty, significance, scope calibration, reviewer challenge readiness, and whether the manuscript meets the target venue bar.',
  layout_blind_inspector:
    'Inspect deterministic compilation/page-budget/Overfull/double-blind gate reports and rendered manuscript page PNGs for typography, readability, caption/figure alignment, and anonymity leaks.',
};

export interface PanelRoundPromptContext {
  project: WritingProjectContext;
  round_index: number;
  pre_review_gate_report: DeterministicSubmissionGateReport;
  prior_off_limits_ids: readonly string[];
  prior_fixed_pending_verification_ids: readonly string[];
  prior_delta_summary: string | null;
  knowledge_bundle?: CompiledWritingKnowledgeBundle | null;
}

export function buildPanelistPrompt(
  role: PaperWritingReviewerRole,
  runnerFamily: PaperWritingRunnerFamily,
  ctx: PanelRoundPromptContext,
): string {
  const isDeltaRound = ctx.round_index > 1;
  const ledgerSummary =
    ctx.project.claim_evidence_ledger.length === 0
      ? 'No pre-populated claim-evidence entries.'
      : ctx.project.claim_evidence_ledger
          .slice(0, 30)
          .map(
            (entry) =>
              `- [${entry.claim_id}] (${entry.manuscript_locator}): ${entry.claim_text} | refs=${entry.evidence_refs.length}, numeric_checks=${entry.numeric_assertions.length}`,
          )
          .join('\n');

  const gateSummary = JSON.stringify(
    {
      compile_ok: ctx.pre_review_gate_report.compile_ok,
      compile_errors: ctx.pre_review_gate_report.compile_errors.slice(0, 5),
      overfull_hbox_count: ctx.pre_review_gate_report.overfull_hbox_count,
      body_page_count: ctx.pre_review_gate_report.body_page_count,
      body_page_limit: ctx.project.venue_profile.body_page_limit,
      references_start_page: ctx.pre_review_gate_report.references_start_page,
      page_budget_ok: ctx.pre_review_gate_report.page_budget_ok,
      blind_hygiene_ok: ctx.pre_review_gate_report.blind_hygiene_ok,
      blind_leak_hits_count: ctx.pre_review_gate_report.blind_leak_hits.length,
      repro_check_status: ctx.pre_review_gate_report.repro_check_status,
    },
    null,
    2,
  );

  return [
    `You are acting as the "${role}" on a heterogeneous CS conference review panel.`,
    `Paper title: ${ctx.project.title}`,
    `Target venue: ${ctx.project.venue_profile.display_name} (${ctx.project.venue_profile.venue_id}), strict body page limit: ${ctx.project.venue_profile.body_page_limit}, double_blind=${ctx.project.venue_profile.double_blind}.`,
    `Your charter: ${ROLE_CHARTERS[role]}`,
    '',
    `Workspace root: ${ctx.project.workspace_root}`,
    `Main manuscript entry: ${ctx.project.manuscript_entry_tex}`,
    ctx.project.proof_note_tex ? `Companion proof note: ${ctx.project.proof_note_tex}` : null,
    ctx.project.supplement_root ? `Supplement root: ${ctx.project.supplement_root}` : null,
    '',
    `Review Round: ${ctx.round_index} of ${ctx.project.max_rounds} (${isDeltaRound ? 'DELTA-SCOPED RE-REVIEW' : 'INITIAL COLD-READ'}).`,
    isDeltaRound
      ? [
          `Prior round delta summary: ${ctx.prior_delta_summary ?? 'None provided.'}`,
          `Fixed findings to verify in this delta round: ${JSON.stringify(ctx.prior_fixed_pending_verification_ids)}`,
          `OFF-LIMITS closed/rejected finding IDs (DO NOT REOPEN unless strictly invalidated by new evidence): ${JSON.stringify(ctx.prior_off_limits_ids)}`,
          'Scope your audit strictly to verifying the prior fixes and checking for regressions in the updated text/artifacts. Do NOT invent new stylistic nitpicks.',
        ].join('\n')
      : 'Perform a rigorous, evidence-grounded cold read of the manuscript and supporting artifacts.',
    '',
    'Claim-to-Evidence Ledger:',
    ledgerSummary,
    ctx.knowledge_bundle ? '' : null,
    ctx.knowledge_bundle ? renderKnowledgePromptDigest(ctx.knowledge_bundle) : null,
    '',
    'Pre-Review Deterministic Gate Report:',
    gateSummary,
    '',
    'STRICT REPORTING RULES:',
    `1. Set reviewer_role="${role}" and runner_family="${runnerFamily}".`,
    `2. Prefix every finding_id with "R${ctx.round_index}-${role.toUpperCase().slice(0, 6)}-" followed by a unique sequence number (e.g., R${ctx.round_index}-THEORY-01).`,
    '3. Every P0 or P1 finding MUST cite concrete falsifiable_evidence (exact file/line, script output, theorem step, or gate report item). Ungrounded P0/P1 findings are invalid.',
    '4. Set requires_human_scope_decision=true ONLY if resolving the issue requires a major scope change or running a heavy new external experiment outside manuscript revision.',
    '5. Echo checked_off_limits_ids with the off-limits IDs you respected.',
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function buildAuthorTriagePrompt(options: {
  project: WritingProjectContext;
  round_index: number;
  findings: readonly ReviewFinding[];
  pre_review_gate_report: DeterministicSubmissionGateReport;
  knowledge_bundle?: CompiledWritingKnowledgeBundle | null;
}): string {
  return [
    'You are the Author Factual Triage Coordinator (read-only verification phase).',
    `Project: ${options.project.title} (${options.project.venue_profile.display_name}), Round ${options.round_index}/${options.project.max_rounds}.`,
    'Your responsibility is to independently verify EVERY reviewer finding against the real manuscript source, proof note, code, raw data, and deterministic gate report.',
    '',
    'STRICT TRIAGE RULES:',
    '1. Provide EXACTLY ONE disposition for every finding_id in the input list (1-to-1 coverage; no missing IDs, no extra IDs).',
    '2. Own verified_severity yourself — a reviewer P0/P1 label does NOT bind you if the claim is false, impossible, or out-of-scope.',
    '3. Every disposition MUST include non-empty factual_verification and at least one concrete evidence_ref (locator + summary).',
    '4. Use "rejected_with_evidence" with off_limits_after_close=true for false positives or out-of-scope demands.',
    '5. Use "deferred_human_scope" if a verified P0/P1 genuinely requires human PI scope approval or a heavy new external GPU experiment.',
    '6. Use "accepted_fix" or "scoped_clarify" for verified real defects that can be fixed in the manuscript/supplement.',
    options.knowledge_bundle ? '' : null,
    options.knowledge_bundle ? renderKnowledgePromptDigest(options.knowledge_bundle) : null,
    '',
    'Deterministic Gate Summary:',
    JSON.stringify({
      all_gates_passed: options.pre_review_gate_report.all_gates_passed,
      compile_ok: options.pre_review_gate_report.compile_ok,
      overfull_hbox_count: options.pre_review_gate_report.overfull_hbox_count,
      page_budget_ok: options.pre_review_gate_report.page_budget_ok,
      blind_hygiene_ok: options.pre_review_gate_report.blind_hygiene_ok,
      repro_check_status: options.pre_review_gate_report.repro_check_status,
    }),
    '',
    'Findings to triage:',
    JSON.stringify(options.findings, null, 2),
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function buildManuscriptWriterPrompt(options: {
  project: WritingProjectContext;
  round_index: number;
  findings: readonly ReviewFinding[];
  dispositions: readonly FindingDisposition[];
  pre_review_gate_report: DeterministicSubmissionGateReport;
  knowledge_bundle?: CompiledWritingKnowledgeBundle | null;
}): string {
  const actionable = options.dispositions.filter(
    (d) => d.disposition === 'accepted_fix' || d.disposition === 'scoped_clarify',
  );
  const findingMap = new Map(options.findings.map((f) => [f.finding_id, f]));
  const actionableDetails = actionable.map((disposition) => ({
    disposition,
    finding: findingMap.get(disposition.finding_id) ?? null,
  }));

  return [
    'You are the Manuscript Writer & LaTeX Typesetter (workspace-write scoped strictly to the manuscript workspace).',
    `Project: ${options.project.title} (${options.project.venue_profile.display_name}), Round ${options.round_index}/${options.project.max_rounds}.`,
    `Main LaTeX file: ${options.project.manuscript_entry_tex}`,
    `Strict body page limit: ${options.project.venue_profile.body_page_limit}, Overfull limit: ${options.project.venue_profile.overfull_pt_limit}pt, Double-blind: ${options.project.venue_profile.double_blind}.`,
    '',
    'STRICT EDITING RULES:',
    '1. Apply ONLY the verified actionable fixes below and repair any failing deterministic gates (compile errors, Overfull hbox, page overflow, double-blind leaks).',
    '2. NEVER fabricate or alter empirical numbers relative to raw experiment outputs or the claim-evidence ledger.',
    '3. Keep edits tight and surgical so the manuscript stays strictly within the venue page budget and maintains zero Overfull hbox warnings.',
    '4. Do NOT touch rejected or deferred findings.',
    options.knowledge_bundle ? '' : null,
    options.knowledge_bundle ? renderKnowledgePromptDigest(options.knowledge_bundle) : null,
    '',
    'Pre-Review Deterministic Gate Issues:',
    JSON.stringify(
      {
        compile_errors: options.pre_review_gate_report.compile_errors,
        overfull_hbox_warnings: options.pre_review_gate_report.overfull_hbox_warnings,
        page_budget_detail: options.pre_review_gate_report.page_budget_detail,
        blind_leak_hits: options.pre_review_gate_report.blind_leak_hits,
        repro_check_status: options.pre_review_gate_report.repro_check_status,
        repro_check_detail: options.pre_review_gate_report.repro_check_detail,
      },
      null,
      2,
    ),
    '',
    'Verified Actionable Findings & Dispositions to Apply:',
    JSON.stringify(actionableDetails, null, 2),
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export interface PanelExecutionResult {
  outcomes: HeterogeneousRunnerOutcome[];
  outputs: PanelistReviewOutput[];
  panel_available: boolean;
}

export class MultiRoundReviewPanelService {
  private readonly registry: HeterogeneousRunnerRegistry;
  private readonly lineup: HeterogeneousPanelLineup;

  constructor(
    registry: HeterogeneousRunnerRegistry,
    lineup: HeterogeneousPanelLineup = createDefaultHeterogeneousPanelLineup(),
  ) {
    this.registry = registry;
    this.lineup = lineup;
  }

  private async invokeWithFallback(options: {
    assignment: RoleRunnerAssignment;
    sandbox_mode: 'read-only' | 'workspace-write';
    workspace_root: string;
    buildPrompt: (family: PaperWritingRunnerFamily) => string;
    output_schema: Record<string, unknown>;
    attached_images?: readonly string[];
    save_trace: (artifactName: string, payload: unknown) => Promise<string>;
  }): Promise<{ outcomes: HeterogeneousRunnerOutcome[]; winning: HeterogeneousRunnerOutcome | null }> {
    const outcomes: HeterogeneousRunnerOutcome[] = [];
    const primaryAdapter = this.registry.get(options.assignment.primary_family);

    if (primaryAdapter) {
      const primaryOutcome = await primaryAdapter.invoke({
        role_slot: options.assignment.role_slot,
        sandbox_mode: options.sandbox_mode,
        workspace_root: options.workspace_root,
        prompt: options.buildPrompt(primaryAdapter.family),
        output_schema: options.output_schema,
        model_id: options.assignment.model_id,
        reasoning_effort: options.assignment.reasoning_effort,
        attached_images: options.attached_images,
        timeout_ms: options.assignment.timeout_ms,
        save_trace: options.save_trace,
      });
      outcomes.push(primaryOutcome);
      if (primaryOutcome.status === 'succeeded') {
        return { outcomes, winning: primaryOutcome };
      }
    }

    if (
      options.assignment.fallback_family &&
      options.assignment.fallback_family !== options.assignment.primary_family
    ) {
      const fallbackAdapter = this.registry.get(options.assignment.fallback_family);
      if (fallbackAdapter) {
        const fallbackOutcome = await fallbackAdapter.invoke({
          role_slot: options.assignment.role_slot,
          sandbox_mode: options.sandbox_mode,
          workspace_root: options.workspace_root,
          prompt: options.buildPrompt(fallbackAdapter.family),
          output_schema: options.output_schema,
          model_id: options.assignment.fallback_model_id,
          reasoning_effort: options.assignment.reasoning_effort,
          attached_images: options.attached_images,
          timeout_ms: options.assignment.timeout_ms,
          save_trace: (name, payload) => options.save_trace(`${name}_fallback`, payload),
        });
        outcomes.push(fallbackOutcome);
        if (fallbackOutcome.status === 'succeeded') {
          return { outcomes, winning: fallbackOutcome };
        }
      }
    }

    return { outcomes, winning: null };
  }

  async runReviewPanel(
    ctx: PanelRoundPromptContext,
    saveTrace: (artifactName: string, payload: unknown) => Promise<string>,
  ): Promise<PanelExecutionResult> {
    const slotResults = await Promise.all(
      this.lineup.panelists.map(async (assignment) => {
        const role = assignment.role_slot as PaperWritingReviewerRole;
        const images =
          role === 'layout_blind_inspector'
            ? ctx.pre_review_gate_report.rendered_page_pngs
            : undefined;
        return this.invokeWithFallback({
          assignment,
          sandbox_mode: 'read-only',
          workspace_root: ctx.project.workspace_root,
          buildPrompt: (family) => buildPanelistPrompt(role, family, ctx),
          output_schema: panelistReviewOutputSchema,
          attached_images: images,
          save_trace: saveTrace,
        });
      }),
    );

    const outcomes: HeterogeneousRunnerOutcome[] = [];
    const outputs: PanelistReviewOutput[] = [];

    for (const slot of slotResults) {
      outcomes.push(...slot.outcomes);
      if (slot.winning && slot.winning.status === 'succeeded') {
        outputs.push(slot.winning.structured_output as PanelistReviewOutput);
      }
    }

    return {
      outcomes,
      outputs,
      panel_available: outputs.length >= this.lineup.min_successful_panelists,
    };
  }

  async runAuthorTriage(options: {
    project: WritingProjectContext;
    round_index: number;
    findings: readonly ReviewFinding[];
    pre_review_gate_report: DeterministicSubmissionGateReport;
    knowledge_bundle?: CompiledWritingKnowledgeBundle | null;
    saveTrace: (artifactName: string, payload: unknown) => Promise<string>;
  }): Promise<{ outcome: HeterogeneousRunnerOutcome | null; output: AuthorTriageOutput | null }> {
    const result = await this.invokeWithFallback({
      assignment: this.lineup.author_triage,
      sandbox_mode: 'read-only',
      workspace_root: options.project.workspace_root,
      buildPrompt: () => buildAuthorTriagePrompt(options),
      output_schema: authorTriageOutputSchema,
      save_trace: options.saveTrace,
    });
    const finalOutcome = result.winning ?? result.outcomes[result.outcomes.length - 1] ?? null;
    if (result.winning && result.winning.status === 'succeeded') {
      return {
        outcome: result.winning,
        output: result.winning.structured_output as AuthorTriageOutput,
      };
    }
    return { outcome: finalOutcome, output: null };
  }

  async runManuscriptRevision(options: {
    project: WritingProjectContext;
    round_index: number;
    findings: readonly ReviewFinding[];
    dispositions: readonly FindingDisposition[];
    pre_review_gate_report: DeterministicSubmissionGateReport;
    knowledge_bundle?: CompiledWritingKnowledgeBundle | null;
    saveTrace: (artifactName: string, payload: unknown) => Promise<string>;
  }): Promise<{ outcome: HeterogeneousRunnerOutcome | null; output: WriterRevisionOutput | null }> {
    const result = await this.invokeWithFallback({
      assignment: this.lineup.manuscript_writer,
      sandbox_mode: 'workspace-write',
      workspace_root: options.project.workspace_root,
      buildPrompt: () => buildManuscriptWriterPrompt(options),
      output_schema: writerRevisionOutputSchema,
      save_trace: options.saveTrace,
    });
    const finalOutcome = result.winning ?? result.outcomes[result.outcomes.length - 1] ?? null;
    if (result.winning && result.winning.status === 'succeeded') {
      return {
        outcome: result.winning,
        output: result.winning.structured_output as WriterRevisionOutput,
      };
    }
    return { outcome: finalOutcome, output: null };
  }
}
