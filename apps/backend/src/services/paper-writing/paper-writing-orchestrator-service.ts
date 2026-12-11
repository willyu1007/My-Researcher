/**
 * Autonomous multi-round CS LaTeX paper writing & heterogeneous review orchestrator
 * (T-160 Phase 1).
 *
 * Loops autonomously across bounded rounds (up to `project.max_rounds`, default 4):
 *   Pre-Review Deterministic Gates -> Parallel Heterogeneous Read-Only Review Panel
 *   -> Author Factual Triage -> Scoped Manuscript Revision -> Post-Edit Deterministic Gates
 *   -> Shared Pure Convergence Evaluator -> Persist Round Record
 *
 * Minimal human intervention: stops automatically on `converged`, or halts cleanly and persists
 * a concise `HumanEscalationPacket` when human scope approval is required, deterministic gates
 * stay blocked at round cap, runner quorum is lost, or verified P0/P1 defects survive round cap.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  PAPER_WRITING_ESCALATION_PACKET_SCHEMA_VERSION,
  PAPER_WRITING_REVIEW_PACKET_SCHEMA_VERSION,
  type DeterministicSubmissionGateReport,
  type FindingDisposition,
  type HeterogeneousRunnerOutcome,
  type HumanEscalationPacket,
  type MultiRoundReviewRoundRecord,
  type ReviewFinding,
  type WritingProjectContext,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';
import {
  evaluateDebateRoundConvergence,
  sha256Prefixed,
} from '@paper-engineering-assistant/shared/research-lifecycle/research-debate-convergence-primitives';
import {
  runDeterministicSubmissionGates,
  type RunDeterministicSubmissionGatesOptions,
} from './deterministic-latex-gates.js';
import type { MultiRoundReviewPanelService } from './multi-round-review-panel-service.js';
import type { PaperWritingWorkspaceRepository } from './workspace-repository.js';

export type DeterministicGateRunner = (
  options: RunDeterministicSubmissionGatesOptions,
) => Promise<DeterministicSubmissionGateReport>;

export interface RunMultiRoundCycleOptions {
  /** When true, runs deterministic gates + read-only panel + triage without invoking workspace-write edits. */
  reviewOnly?: boolean;
  /** Cap rounds for this invocation (still bounded by project.max_rounds). */
  maxRoundsOverride?: number;
  /** Skip pdftoppm rasterization for fast dry runs if desired (default: true, render PNGs). */
  renderPages?: boolean;
}

export interface MultiRoundCycleResult {
  project_id: string;
  final_status: 'converged' | 'escalated_to_human';
  rounds_executed: number;
  rounds: MultiRoundReviewRoundRecord[];
  escalation_packet: HumanEscalationPacket | null;
}

export function buildHumanEscalationPacket(options: {
  project: WritingProjectContext;
  roundRecord: MultiRoundReviewRoundRecord;
}): HumanEscalationPacket {
  const { project, roundRecord } = options;
  const evaluation = roundRecord.evaluation;
  const reason = evaluation.escalation_reason ?? 'round_cap_with_open_p0_p1';

  const allFindings = roundRecord.panelist_outputs.flatMap((output) => output.findings);
  const findingById = new Map<string, ReviewFinding>(
    allFindings.map((finding) => [finding.finding_id, finding]),
  );

  const openP0P1Findings = evaluation.verified_p0_p1_fix_ids
    .map((id) => findingById.get(id))
    .filter((item): item is ReviewFinding => Boolean(item));
  const humanScopeFindings = evaluation.human_scope_finding_ids
    .map((id) => findingById.get(id))
    .filter((item): item is ReviewFinding => Boolean(item));

  const effectiveGate = roundRecord.post_edit_gate_report ?? roundRecord.pre_review_gate_report;
  const gateFailures: string[] = [];
  if (!effectiveGate.compile_ok) {
    gateFailures.push(`LaTeX compile failed (${effectiveGate.compile_errors.length} error(s)).`);
  }
  if (effectiveGate.overfull_hbox_count > 0) {
    gateFailures.push(`Overfull hbox warnings remaining: ${effectiveGate.overfull_hbox_count}.`);
  }
  if (!effectiveGate.page_budget_ok) {
    gateFailures.push(effectiveGate.page_budget_detail);
  }
  if (!effectiveGate.blind_hygiene_ok) {
    gateFailures.push(`Double-blind hygiene violations: ${effectiveGate.blind_leak_hits.length}.`);
  }
  if (effectiveGate.repro_check_status === 'failed') {
    gateFailures.push(effectiveGate.repro_check_detail);
  }

  const allOutcomes: HeterogeneousRunnerOutcome[] = [
    ...roundRecord.panelist_outcomes,
    ...(roundRecord.author_triage_outcome ? [roundRecord.author_triage_outcome] : []),
    ...(roundRecord.writer_revision_outcome ? [roundRecord.writer_revision_outcome] : []),
  ];
  const runnerFailures = allOutcomes
    .filter((outcome): outcome is Extract<HeterogeneousRunnerOutcome, { status: 'failed' }> => {
      return outcome.status === 'failed';
    })
    .map((failure) => ({
      role_slot: failure.role_slot,
      runner_family: failure.runner_family,
      error_code: failure.error_code,
      error_message: failure.error_message,
    }));

  const recommendedOptions: string[] = [];
  if (reason === 'human_scope_decision_required') {
    recommendedOptions.push(
      'Approve narrowing manuscript scope/claims to existing verified experimental domain.',
      'Pause writing review and hand back to experiment-foundation for targeted new experiments.',
    );
  } else if (reason === 'round_cap_with_open_p0_p1') {
    recommendedOptions.push(
      'Inspect residual P0/P1 findings and apply a manual surgical resolution.',
      'Re-open a fresh bounded review cycle after manual revision with settled items marked off-limits.',
    );
  } else if (reason === 'deterministic_gate_blocked') {
    recommendedOptions.push(
      'Resolve the remaining deterministic LaTeX/page-budget/double-blind/reproducibility failure and re-run gates.',
    );
  } else if (reason === 'runner_panel_unavailable') {
    recommendedOptions.push(
      'Check local CLI authentication/quota (`codex`, `claude`, `gemini`) and re-run preflight.',
    );
  } else {
    recommendedOptions.push(
      'Inspect author triage trace artifact and re-run round with complete 1-to-1 dispositions.',
    );
  }

  return {
    schema_version: PAPER_WRITING_ESCALATION_PACKET_SCHEMA_VERSION,
    project_id: project.project_id,
    escalated_at: new Date().toISOString(),
    escalated_at_round: roundRecord.round_index,
    max_rounds: evaluation.max_rounds,
    reason,
    summary: `Paper writing review cycle escalated at round ${roundRecord.round_index}/${evaluation.max_rounds}: ${reason} (open_p0_p1=${evaluation.open_p0_p1_count}, gate_failures=${gateFailures.length}, runner_failures=${runnerFailures.length}).`,
    open_p0_p1_findings: openP0P1Findings,
    human_scope_findings: humanScopeFindings,
    gate_failures: gateFailures,
    runner_failures: runnerFailures,
    recommended_options: recommendedOptions,
  };
}

export class PaperWritingOrchestratorService {
  private readonly repository: PaperWritingWorkspaceRepository;
  private readonly panelService: MultiRoundReviewPanelService;
  private readonly gateRunner: DeterministicGateRunner;

  constructor(options: {
    repository: PaperWritingWorkspaceRepository;
    panelService: MultiRoundReviewPanelService;
    gateRunner?: DeterministicGateRunner;
  }) {
    this.repository = options.repository;
    this.panelService = options.panelService;
    this.gateRunner = options.gateRunner ?? runDeterministicSubmissionGates;
  }

  private async computeManuscriptBaseHash(project: WritingProjectContext): Promise<string> {
    const texPath = path.isAbsolute(project.manuscript_entry_tex)
      ? project.manuscript_entry_tex
      : path.join(project.workspace_root, project.manuscript_entry_tex);
    const texContent = await readFile(texPath, 'utf8').catch(() => '');
    const proofContent = project.proof_note_tex
      ? await readFile(
          path.isAbsolute(project.proof_note_tex)
            ? project.proof_note_tex
            : path.join(project.workspace_root, project.proof_note_tex),
          'utf8',
        ).catch(() => '')
      : '';
    return sha256Prefixed({
      project_id: project.project_id,
      tex_sha256: sha256Prefixed(texContent),
      proof_sha256: sha256Prefixed(proofContent),
      ledger: project.claim_evidence_ledger,
    });
  }

  async runMultiRoundCycle(
    projectId: string,
    options: RunMultiRoundCycleOptions = {},
  ): Promise<MultiRoundCycleResult> {
    const project = await this.repository.loadProject(projectId);
    if (!project) {
      throw new Error(`Paper writing project not found: ${projectId}`);
    }

    const effectiveMaxRounds = Math.min(
      project.max_rounds,
      options.maxRoundsOverride ?? project.max_rounds,
    );
    const knowledgeBundle = await this.repository.loadKnowledgeBundle(projectId);
    const existingRounds = await this.repository.listRoundRecords(projectId);
    const lastRound = existingRounds[existingRounds.length - 1] ?? null;

    let priorOffLimitsIds: string[] = lastRound
      ? [...lastRound.evaluation.next_off_limits_finding_ids]
      : [];
    let priorFixedPendingIds: string[] = lastRound
      ? [...lastRound.evaluation.fixed_pending_delta_verification_ids]
      : [];
    let priorDeltaSummary: string | null = null;
    const startRoundIndex = lastRound ? lastRound.round_index + 1 : 1;

    const executedRounds: MultiRoundReviewRoundRecord[] = [];

    for (let roundIndex = startRoundIndex; roundIndex <= effectiveMaxRounds; roundIndex += 1) {
      const startedAt = new Date().toISOString();
      const roundDir = this.repository.getRoundDirectory(project.project_id, roundIndex);
      const deltaBaseHash = await this.computeManuscriptBaseHash(project);

      await this.repository.appendLedgerSnapshot(
        project.project_id,
        roundIndex,
        project.claim_evidence_ledger,
      );

      const preReviewGate = await this.gateRunner({
        workspaceRoot: project.workspace_root,
        manuscriptEntryTex: project.manuscript_entry_tex,
        venueProfile: project.venue_profile,
        artifactDir: path.join(roundDir, 'pre-review-gates'),
        forbiddenIdentityTerms: project.forbidden_identity_terms,
        supplementRoot: project.supplement_root,
        reproCommand: project.repro_command,
        reproTimeoutMs: project.repro_timeout_ms,
        renderPages: options.renderPages ?? true,
      });

      const saveTrace = (artifactName: string, payload: unknown) =>
        this.repository.saveTraceArtifact(project.project_id, roundIndex, artifactName, payload);

      const panelResult = await this.panelService.runReviewPanel(
        {
          project,
          round_index: roundIndex,
          pre_review_gate_report: preReviewGate,
          prior_off_limits_ids: priorOffLimitsIds,
          prior_fixed_pending_verification_ids: priorFixedPendingIds,
          prior_delta_summary: priorDeltaSummary,
          knowledge_bundle: knowledgeBundle,
        },
        saveTrace,
      );

      const allFindings = panelResult.outputs.flatMap((output) => output.findings);
      let authorTriageOutcome: HeterogeneousRunnerOutcome | null = null;
      let dispositions: FindingDisposition[] = [];
      let triageDeltaSummary: string | null = null;
      let requiresManuscriptEdit = !preReviewGate.all_gates_passed;

      if (panelResult.panel_available && allFindings.length > 0) {
        const triage = await this.panelService.runAuthorTriage({
          project,
          round_index: roundIndex,
          findings: allFindings,
          pre_review_gate_report: preReviewGate,
          knowledge_bundle: knowledgeBundle,
          saveTrace,
        });
        authorTriageOutcome = triage.outcome;
        if (triage.output) {
          dispositions = triage.output.dispositions;
          triageDeltaSummary = triage.output.delta_summary;
          const hasActionable = dispositions.some(
            (item) => item.disposition === 'accepted_fix' || item.disposition === 'scoped_clarify',
          );
          requiresManuscriptEdit =
            requiresManuscriptEdit || (triage.output.requires_manuscript_edit && hasActionable);
        }
      }

      let writerRevisionOutcome: HeterogeneousRunnerOutcome | null = null;
      let postEditGate: DeterministicSubmissionGateReport | null = null;

      if (panelResult.panel_available && requiresManuscriptEdit && !options.reviewOnly) {
        const writerResult = await this.panelService.runManuscriptRevision({
          project,
          round_index: roundIndex,
          findings: allFindings,
          dispositions,
          pre_review_gate_report: preReviewGate,
          knowledge_bundle: knowledgeBundle,
          saveTrace,
        });
        writerRevisionOutcome = writerResult.outcome;
        if (writerResult.output) {
          triageDeltaSummary = writerResult.output.revision_summary;
        }

        postEditGate = await this.gateRunner({
          workspaceRoot: project.workspace_root,
          manuscriptEntryTex: project.manuscript_entry_tex,
          venueProfile: project.venue_profile,
          artifactDir: path.join(roundDir, 'post-edit-gates'),
          forbiddenIdentityTerms: project.forbidden_identity_terms,
          supplementRoot: project.supplement_root,
          reproCommand: project.repro_command,
          reproTimeoutMs: project.repro_timeout_ms,
          renderPages: options.renderPages ?? true,
        });
      }

      const effectiveGate = postEditGate ?? preReviewGate;
      const evaluation = evaluateDebateRoundConvergence({
        round_index: roundIndex,
        max_rounds: effectiveMaxRounds,
        delta_base_hash: deltaBaseHash,
        prior_off_limits_ids: priorOffLimitsIds,
        prior_fixed_pending_verification_ids: priorFixedPendingIds,
        panelist_outputs: panelResult.outputs,
        dispositions,
        effective_gate_report: effectiveGate,
        panel_available: panelResult.panel_available,
      });

      const roundRecord: MultiRoundReviewRoundRecord = {
        schema_version: PAPER_WRITING_REVIEW_PACKET_SCHEMA_VERSION,
        project_id: project.project_id,
        round_index: roundIndex,
        started_at: startedAt,
        completed_at: new Date().toISOString(),
        delta_base_hash: deltaBaseHash,
        prior_off_limits_ids: [...priorOffLimitsIds],
        pre_review_gate_report: preReviewGate,
        panelist_outcomes: panelResult.outcomes,
        panelist_outputs: panelResult.outputs,
        author_triage_outcome: authorTriageOutcome,
        dispositions,
        writer_revision_outcome: writerRevisionOutcome,
        post_edit_gate_report: postEditGate,
        evaluation,
      };

      await this.repository.saveRoundRecord(roundRecord);
      executedRounds.push(roundRecord);

      if (evaluation.decision === 'converged') {
        return {
          project_id: project.project_id,
          final_status: 'converged',
          rounds_executed: executedRounds.length,
          rounds: executedRounds,
          escalation_packet: null,
        };
      }

      if (evaluation.decision === 'escalate_to_human') {
        const escalationPacket = buildHumanEscalationPacket({ project, roundRecord });
        await this.repository.recordEscalation(escalationPacket);
        return {
          project_id: project.project_id,
          final_status: 'escalated_to_human',
          rounds_executed: executedRounds.length,
          rounds: executedRounds,
          escalation_packet: escalationPacket,
        };
      }

      // Continue to delta-scoped roundIndex + 1
      priorOffLimitsIds = [...evaluation.next_off_limits_finding_ids];
      priorFixedPendingIds = [...evaluation.fixed_pending_delta_verification_ids];
      priorDeltaSummary = triageDeltaSummary;
    }

    const terminalRound = executedRounds[executedRounds.length - 1];
    if (!terminalRound) {
      throw new Error(
        `Project ${project.project_id} has already reached or exceeded max_rounds=${effectiveMaxRounds}.`,
      );
    }
    const escalationPacket = buildHumanEscalationPacket({ project, roundRecord: terminalRound });
    await this.repository.recordEscalation(escalationPacket);
    return {
      project_id: project.project_id,
      final_status: 'escalated_to_human',
      rounds_executed: executedRounds.length,
      rounds: executedRounds,
      escalation_packet: escalationPacket,
    };
  }
}
