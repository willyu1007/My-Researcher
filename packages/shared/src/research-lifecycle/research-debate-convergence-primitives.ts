/**
 * Pure shared debate-disposition & multi-round convergence primitives (T-160 Phase 1).
 *
 * Modeled directly on the repository's existing debate invariants:
 * - `paper-implementation-trace-debate-semantics.ts`: exact 1-to-1 finding-to-disposition
 *   coverage and non-empty evidence references for every disposition;
 * - `topic-selection-bounded-debate-core-service.ts` / `T-150`: append-only linked rounds,
 *   deterministic `loop_transcript_hash`, and `off_limits` carry-over across delta rounds.
 *
 * Zero runtime/IO side effects: suitable for shared use by backend orchestrators,
 * admission evaluators, and deterministic tests without touching existing M-001 services.
 */

import { createHash } from 'node:crypto';
import type {
  DebateEvidenceRef,
  DebateFindingSeverity,
  DebateRoundConvergenceEvaluation,
  DeterministicSubmissionGateReport,
  FindingDisposition,
  HumanEscalationReason,
  MultiRoundConvergenceDecision,
  PanelistReviewOutput,
  ReviewFinding,
} from './paper-writing-contracts.js';

export function stableCanonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableCanonicalJson(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entryValue]) => entryValue !== undefined)
    .sort(([leftKey], [rightKey]) => leftKey.localeCompare(rightKey));
  return `{${entries
    .map(([key, entryValue]) => `${JSON.stringify(key)}:${stableCanonicalJson(entryValue)}`)
    .join(',')}}`;
}

export function sha256Prefixed(value: unknown): string {
  const payload = typeof value === 'string' ? value : stableCanonicalJson(value);
  const digest = createHash('sha256').update(payload, 'utf8').digest('hex');
  return `sha256:${digest}`;
}

export function isBlockingSeverity(severity: DebateFindingSeverity): boolean {
  return severity === 'P0' || severity === 'P1';
}

export function isEvidenceRefNonEmpty(ref: DebateEvidenceRef | null | undefined): boolean {
  if (!ref) return false;
  return ref.locator.trim().length > 0 && ref.summary.trim().length > 0;
}

export interface FindingBatchValidationResult {
  valid: boolean;
  errors: string[];
  duplicate_finding_ids: string[];
  reopened_off_limits_ids: string[];
  ungrounded_p0_p1_ids: string[];
}

export function validateReviewFindingBatch(
  findings: readonly ReviewFinding[],
  priorOffLimitsIds: readonly string[],
): FindingBatchValidationResult {
  const errors: string[] = [];
  const duplicateIds = new Set<string>();
  const reopenedOffLimitsIds = new Set<string>();
  const ungroundedP0P1Ids = new Set<string>();
  const seenIds = new Set<string>();
  const offLimitsSet = new Set(priorOffLimitsIds);

  for (const finding of findings) {
    const id = finding.finding_id.trim();
    if (!id) {
      errors.push('ReviewFinding has an empty finding_id.');
      continue;
    }
    if (seenIds.has(id)) {
      duplicateIds.add(id);
      errors.push(`Duplicate finding_id in round batch: ${id}`);
    } else {
      seenIds.add(id);
    }

    if (offLimitsSet.has(id)) {
      reopenedOffLimitsIds.add(id);
      errors.push(`Finding ${id} is already in off_limits_finding_ids and cannot be reopened without new invalidating evidence.`);
    }

    const validEvidenceCount = finding.falsifiable_evidence.filter((ref) =>
      isEvidenceRefNonEmpty(ref),
    ).length;
    if (isBlockingSeverity(finding.severity) && validEvidenceCount === 0) {
      ungroundedP0P1Ids.add(id);
      errors.push(`Blocking finding ${id} (${finding.severity}) lacks falsifiable_evidence.`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    duplicate_finding_ids: Array.from(duplicateIds).sort(),
    reopened_off_limits_ids: Array.from(reopenedOffLimitsIds).sort(),
    ungrounded_p0_p1_ids: Array.from(ungroundedP0P1Ids).sort(),
  };
}

export interface DispositionCoverageValidationResult {
  valid: boolean;
  errors: string[];
  missing_finding_ids: string[];
  orphan_finding_ids: string[];
  duplicate_disposition_ids: string[];
  ungrounded_disposition_ids: string[];
}

/**
 * Enforces the shared 1-to-1 finding-to-disposition invariant:
 * - Zero findings => dispositions must be empty.
 * - Non-empty findings => every finding_id has exactly one disposition, no orphans,
 *   no duplicates, and every disposition cites at least one non-empty evidence_ref.
 */
export function validateDispositionCoverage(
  findings: readonly ReviewFinding[],
  dispositions: readonly FindingDisposition[],
): DispositionCoverageValidationResult {
  const errors: string[] = [];
  const missingIds: string[] = [];
  const orphanIds: string[] = [];
  const duplicateIds = new Set<string>();
  const ungroundedIds = new Set<string>();

  if (findings.length === 0) {
    if (dispositions.length > 0) {
      for (const item of dispositions) {
        orphanIds.push(item.finding_id);
      }
      errors.push(
        `Zero findings were raised, but ${dispositions.length} orphan disposition(s) were supplied.`,
      );
    }
    return {
      valid: errors.length === 0,
      errors,
      missing_finding_ids: [],
      orphan_finding_ids: orphanIds.sort(),
      duplicate_disposition_ids: [],
      ungrounded_disposition_ids: [],
    };
  }

  const findingIdSet = new Set(findings.map((finding) => finding.finding_id));
  const seenDispositionIds = new Set<string>();

  for (const disposition of dispositions) {
    const id = disposition.finding_id;
    if (!findingIdSet.has(id)) {
      orphanIds.push(id);
      errors.push(`Disposition references unknown finding_id: ${id}`);
      continue;
    }
    if (seenDispositionIds.has(id)) {
      duplicateIds.add(id);
      errors.push(`Duplicate disposition for finding_id: ${id}`);
    } else {
      seenDispositionIds.add(id);
    }

    const validRefs = disposition.evidence_refs.filter((ref) => isEvidenceRefNonEmpty(ref));
    if (validRefs.length === 0) {
      ungroundedIds.add(id);
      errors.push(
        `Disposition for ${id} (${disposition.disposition}) must cite at least one non-empty evidence_ref.`,
      );
    }
    if (!disposition.factual_verification.trim()) {
      ungroundedIds.add(id);
      errors.push(`Disposition for ${id} has empty factual_verification.`);
    }
  }

  for (const findingId of findingIdSet) {
    if (!seenDispositionIds.has(findingId)) {
      missingIds.push(findingId);
      errors.push(`Missing disposition for finding_id: ${findingId}`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    missing_finding_ids: missingIds.sort(),
    orphan_finding_ids: orphanIds.sort(),
    duplicate_disposition_ids: Array.from(duplicateIds).sort(),
    ungrounded_disposition_ids: Array.from(ungroundedIds).sort(),
  };
}

export interface EvaluateDebateRoundConvergenceInput {
  round_index: number;
  max_rounds: number;
  delta_base_hash: string;
  prior_off_limits_ids: readonly string[];
  prior_fixed_pending_verification_ids?: readonly string[];
  panelist_outputs: readonly PanelistReviewOutput[];
  dispositions: readonly FindingDisposition[];
  effective_gate_report: DeterministicSubmissionGateReport;
  panel_available?: boolean;
}

export function computeLoopTranscriptHash(payload: {
  round_index: number;
  delta_base_hash: string;
  prior_off_limits_ids: readonly string[];
  panelist_outputs: readonly PanelistReviewOutput[];
  dispositions: readonly FindingDisposition[];
  effective_gate_report: DeterministicSubmissionGateReport;
}): string {
  return sha256Prefixed({
    round_index: payload.round_index,
    delta_base_hash: payload.delta_base_hash,
    prior_off_limits_ids: [...payload.prior_off_limits_ids].sort(),
    panelist_outputs: payload.panelist_outputs,
    dispositions: payload.dispositions,
    gate_summary: {
      compile_ok: payload.effective_gate_report.compile_ok,
      overfull_hbox_count: payload.effective_gate_report.overfull_hbox_count,
      body_page_count: payload.effective_gate_report.body_page_count,
      page_budget_ok: payload.effective_gate_report.page_budget_ok,
      blind_hygiene_ok: payload.effective_gate_report.blind_hygiene_ok,
      repro_check_status: payload.effective_gate_report.repro_check_status,
      all_gates_passed: payload.effective_gate_report.all_gates_passed,
    },
  });
}

/**
 * Deterministic multi-round review convergence evaluator.
 *
 * Rules:
 * 1. Panelists' raw findings are validated for unique IDs, off-limits respect, and
 *    falsifiable evidence on P0/P1 findings.
 * 2. Author triage owns verified severity and must provide 1-to-1 evidence-backed
 *    dispositions for every finding.
 * 3. Any verified `deferred_human_scope` finding triggers immediate `escalate_to_human`.
 * 4. Any verified P0/P1 finding (`accepted_fix` or `scoped_clarify`) keeps the cycle open:
 *    - if `round_index < max_rounds`: `continue_delta_round` to verify fixes on the new diff;
 *    - if `round_index >= max_rounds`: hard-stop `escalate_to_human` (`round_cap_with_open_p0_p1`).
 * 5. When verified P0/P1 count == 0 and `effective_gate_report.all_gates_passed === true`:
 *    - **`converged`** (no reflex re-review for P2/P3 nits or rejected false positives).
 * 6. When verified P0/P1 count == 0 but deterministic gates still fail:
 *    - `continue_delta_round` if `round_index < max_rounds`, else `escalate_to_human` (`deterministic_gate_blocked`).
 */
export function evaluateDebateRoundConvergence(
  input: EvaluateDebateRoundConvergenceInput,
): DebateRoundConvergenceEvaluation {
  const allFindings = input.panelist_outputs.flatMap((output) => output.findings);
  const findingValidation = validateReviewFindingBatch(allFindings, input.prior_off_limits_ids);
  const dispositionValidation = validateDispositionCoverage(allFindings, input.dispositions);
  const validationErrors = [...findingValidation.errors, ...dispositionValidation.errors];

  const verifiedP0P1FixIds: string[] = [];
  const verifiedP2P3FixIds: string[] = [];
  const rejectedFindingIds: string[] = [];
  const humanScopeFindingIds: string[] = [];

  const findingById = new Map(allFindings.map((finding) => [finding.finding_id, finding]));

  for (const disposition of input.dispositions) {
    const finding = findingById.get(disposition.finding_id);
    if (!finding) continue;

    if (
      disposition.disposition === 'deferred_human_scope' ||
      (finding.requires_human_scope_decision &&
        disposition.disposition !== 'rejected_with_evidence')
    ) {
      humanScopeFindingIds.push(disposition.finding_id);
      continue;
    }

    if (disposition.disposition === 'rejected_with_evidence') {
      rejectedFindingIds.push(disposition.finding_id);
      continue;
    }

    if (isBlockingSeverity(disposition.verified_severity)) {
      verifiedP0P1FixIds.push(disposition.finding_id);
    } else {
      verifiedP2P3FixIds.push(disposition.finding_id);
    }
  }

  verifiedP0P1FixIds.sort();
  verifiedP2P3FixIds.sort();
  rejectedFindingIds.sort();
  humanScopeFindingIds.sort();

  // Findings fixed in the previous round graduate into off-limits once the current
  // delta round did not raise a verified P0/P1 regression on them.
  const nextOffLimits = new Set<string>(input.prior_off_limits_ids);
  for (const priorFixedId of input.prior_fixed_pending_verification_ids ?? []) {
    if (!verifiedP0P1FixIds.includes(priorFixedId)) {
      nextOffLimits.add(priorFixedId);
    }
  }
  for (const disposition of input.dispositions) {
    if (
      disposition.disposition === 'rejected_with_evidence' &&
      disposition.off_limits_after_close
    ) {
      nextOffLimits.add(disposition.finding_id);
    }
    if (
      !isBlockingSeverity(disposition.verified_severity) &&
      (disposition.disposition === 'accepted_fix' ||
        disposition.disposition === 'scoped_clarify') &&
      disposition.off_limits_after_close
    ) {
      nextOffLimits.add(disposition.finding_id);
    }
  }

  const openP0P1Count = verifiedP0P1FixIds.length + humanScopeFindingIds.length;
  const loopTranscriptHash = computeLoopTranscriptHash({
    round_index: input.round_index,
    delta_base_hash: input.delta_base_hash,
    prior_off_limits_ids: input.prior_off_limits_ids,
    panelist_outputs: input.panelist_outputs,
    dispositions: input.dispositions,
    effective_gate_report: input.effective_gate_report,
  });

  let decision: MultiRoundConvergenceDecision;
  let escalationReason: HumanEscalationReason | null = null;

  if (input.panel_available === false) {
    decision = 'escalate_to_human';
    escalationReason = 'runner_panel_unavailable';
  } else if (!dispositionValidation.valid) {
    decision = 'escalate_to_human';
    escalationReason = 'invalid_disposition_coverage';
  } else if (humanScopeFindingIds.length > 0) {
    decision = 'escalate_to_human';
    escalationReason = 'human_scope_decision_required';
  } else if (verifiedP0P1FixIds.length > 0) {
    if (input.round_index >= input.max_rounds) {
      decision = 'escalate_to_human';
      escalationReason = 'round_cap_with_open_p0_p1';
    } else {
      decision = 'continue_delta_round';
    }
  } else if (!input.effective_gate_report.all_gates_passed) {
    if (input.round_index >= input.max_rounds) {
      decision = 'escalate_to_human';
      escalationReason = 'deterministic_gate_blocked';
    } else {
      decision = 'continue_delta_round';
    }
  } else {
    decision = 'converged';
  }

  return {
    round_index: input.round_index,
    max_rounds: input.max_rounds,
    finding_batch_valid: findingValidation.valid,
    disposition_coverage_valid: dispositionValidation.valid,
    validation_errors: validationErrors,
    reopened_off_limits_ids: findingValidation.reopened_off_limits_ids,
    ungrounded_p0_p1_ids: findingValidation.ungrounded_p0_p1_ids,
    verified_p0_p1_fix_ids: verifiedP0P1FixIds,
    verified_p2_p3_fix_ids: verifiedP2P3FixIds,
    rejected_finding_ids: rejectedFindingIds,
    human_scope_finding_ids: humanScopeFindingIds,
    open_p0_p1_count: openP0P1Count,
    next_off_limits_finding_ids: Array.from(nextOffLimits).sort(),
    fixed_pending_delta_verification_ids: verifiedP0P1FixIds,
    decision,
    escalation_reason: escalationReason,
    loop_transcript_hash: loopTranscriptHash,
  };
}
