import { assertN7ReviewForNewAction, type N7QuestionContractPolicy } from './n7-question-review-binding.js';
import { matchesN7ReceiptSource, type N7ActionObligationReceipt, type N7ReceiptSource } from '@paper-engineering-assistant/shared/research-lifecycle/n7-action-receipt-contracts';
import type { N7DeferredCatalogue } from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';
import { reviewN7DeferredMapping } from './n7-deferred-obligation-service.js';
import { assertN7ExploratoryClaimUse } from './n7-scientific-adoption.js';
import { serverHashExperimentV2SemanticContent } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import { readScientificWritingDelivery, type PaperImplementationWritingDeliveryService } from './paper-implementation-writing-delivery-service.js';
import crypto from 'node:crypto';

import {
  CLOSED_INTERPRETATION_PACKET_REQUIRED_REASON_CODE,
  RESULT_INTERPRETATION_PACKET_MATERIALIZATION_CLOSED_REASON_CODE,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import {
  PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID,
  PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID,
  type PaperImplementationRuntimeArtifactEnvelope,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import type {
  ImplementationProject,
  RecordImplementationFeedbackEventRequest,
  RecordImplementationFeedbackEventResponse,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-contracts';
import type {
  ClaimCandidate,
  ClosedValidationCycleSnapshotRef,
  CreateClaimCandidateRequest,
  CreateImplementationDossierRequest,
  CreateResultInterpretationPacketRequest,
  CreateWritingEntryPacketRequest,
  ImplementationDossier,
  ImplementationDossierSourceBundle,
  PaperImplementationWritingEntryPacket,
  RecordResultClaimFeedbackEventRequest,
  RecordResultClaimFeedbackEventResponse,
  ResultInterpretationPacket,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import type {
  ClaimTracePacket,
  TraceManifest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-trace-contracts';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type {
  ExperimentV2ReasonCode,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-v2-contracts';

import { AppError } from '../errors/app-error.js';
import { normalizedPaperImplementationRefType } from './paper-implementation-runtime-utils.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';
import { assertN7ClaimReceiptSnapshot, pinN7ClaimReceiptSnapshot } from './n7-claim-receipt-snapshot.js';
import type { PaperImplementationRepository } from '../repositories/paper-implementation.repository.js';
import type {
  PaperImplementationResultClaimDossierRepository,
} from '../repositories/paper-implementation-result-claim-dossier.repository.js';
import type { PaperImplementationTraceRepository } from '../repositories/paper-implementation-trace.repository.js';
import type { PaperImplementationValidationRepository } from '../repositories/paper-implementation-validation.repository.js';
import type {
  PaperImplementationEvidenceV2ClaimSupportReader,
} from '../repositories/paper-implementation-evidence-v2.repository.js';
import type {
  PaperImplementationHumanConfirmationRepository,
} from '../repositories/paper-implementation-human-confirmation.repository.js';
import type {
  PaperImplementationStoredValidationCycleClosureV2,
} from '../repositories/paper-implementation-validation-cycle-closure-v2.repository.js';
import {
  consumeHumanConfirmation,
  humanConfirmationConsumedByDossier,
  humanConfirmationCoversRiskyResultSources,
  humanConfirmationTargetsDossier,
  isRiskyResultReviewTarget,
  requireActiveHumanConfirmation,
  requirePassedTraceGateResult,
  type RiskyResultReviewTarget,
} from './paper-implementation-governance-gate-refs.js';
import type {
  HumanConfirmationRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-human-confirmation-contracts';
import type {
  ClosedInterpretationPacketView,
  PaperImplementationClosedInterpretationPacketViewReader,
} from './paper-implementation-result-packet-v2-materializer.js';
import type {
  PaperImplementationRuntimeAdmissionService,
} from './paper-implementation-runtime-admission-service.js';

type IdFactory = (prefix: string) => string;

export type PaperImplementationResultClaimDossierFeedbackRecorder = {
  recordFeedbackEvent(
    implementationProjectId: string,
    request: RecordImplementationFeedbackEventRequest,
  ): Promise<RecordImplementationFeedbackEventResponse>;
};

export type PaperImplementationClosedCycleSnapshotReader = {
  findStoredClosureByCycle(
    validationCycleId: string,
  ): Promise<PaperImplementationStoredValidationCycleClosureV2 | null>;
};

export type PaperImplementationP1RuntimeAdmissionReader = Pick<
  PaperImplementationRuntimeAdmissionService,
  'findRuntimeArtifact' | 'listRuntimeArtifacts' | 'listAdmissionRecords'
>;

export type PaperImplementationResultClaimDossierServiceOptions = {
  projectRepository: PaperImplementationRepository;
  resultClaimRepository: PaperImplementationResultClaimDossierRepository;
  traceRepository: PaperImplementationTraceRepository;
  validationRepository: PaperImplementationValidationRepository;
  evidenceV2Reader: PaperImplementationEvidenceV2ClaimSupportReader;
  confirmationRepository: PaperImplementationHumanConfirmationRepository;
  feedbackRecorder: PaperImplementationResultClaimDossierFeedbackRecorder;
  closedCycleSnapshotReader: PaperImplementationClosedCycleSnapshotReader;
  closedPacketViewReader: PaperImplementationClosedInterpretationPacketViewReader;
  runtimeAdmission?: PaperImplementationP1RuntimeAdmissionReader | null;
  writingDelivery?: PaperImplementationWritingDeliveryService | null;
  readN7ReceiptSource?: (implementationProjectId: string) => Promise<N7ReceiptSource>;
  readN7DeferredCatalogue?: (implementationProjectId: string) => Promise<N7DeferredCatalogue>;
  questionContractPolicy?: N7QuestionContractPolicy;
  idFactory?: IdFactory;
  now?: () => string;
};

// T-124 G4.6 run-012 fix: exported so the Domain Gate assembly can mirror this
// exact evidence discipline when mapping the adjudicator's semantic support
// selection into the CreateClaimCandidateRequest evidence position (single
// source — the gate's own check below stays untouched, defence in depth).
export const CLAIM_SUPPORT_EVIDENCE_REF_TYPES = new Set([
  'runevidenceunit',
  'citationcandidate',
  'literatureevidence',
  'literatureevidenceunit',
  'sourceevidence',
  'sourceevidenceunit',
  'citableevidence',
  'citableevidenceunit',
  'citablesourceevidence',
  'citablesourceevidenceunit',
]);
const HIGH_RISK_OVERCLAIM_TERMS = [
  'broad',
  'broadly',
  'general',
  'generalize',
  'generalizes',
  'generalization',
  'universal',
  'universally',
  'all tasks',
  'all datasets',
  'all domains',
  'every task',
  'every dataset',
  'any task',
  'any dataset',
  'reliable',
  'reliability',
  'robust',
  'robustness',
  'always',
  'superior',
  'superiority',
  'best',
  'outperform',
  'outperforms',
  'state of the art',
  'sota',
] as const;
const LEGACY_RECORD_NOT_ELIGIBLE_REASON_CODE: ExperimentV2ReasonCode =
  'LEGACY_RECORD_NOT_ELIGIBLE';
const HIGH_RISK_OVERCLAIM_STATEMENT_PATTERNS = [
  /\b(universal|universally|always)\b/u,
  /\b(generalize|generalizes|generalized|generalization)\b/u,
  /\b(all|every|any) (task|tasks|dataset|datasets|domain|domains|setting|settings)\b/u,
  /\b(broadly|generally|globally) (improve|improves|outperform|outperforms|generalize|generalizes|reliable|superior)\b/u,
  /\b(reliable|robust) (across|for all|in all|on all)\b/u,
  /\b(superior|superiority|best|state of the art|sota)\b/u,
  /\boutperform(s)? (all|every|any|across)\b/u,
] as const;
// T-124 G5 FIX-A item 11: single source of the memo/summary/interpretation ref
// types that may never stand in as evidence. This is the UNION of the former
// dossier-private and harness-private copies (whichever was stricter wins — the
// harness copy's extra entries are folded in); the harness now imports this set
// instead of keeping a divergent copy.
export const MEMO_OR_SUMMARY_REF_TYPES = new Set([
  'resultinterpretationpacket',
  'resultinterpretation',
  'llmrationale',
  'llmsummary',
  'boardsummary',
  'rationalememo',
  'memo',
  'displaysummary',
  'internalinterpretation',
  'summary',
]);

/** Single canonical expansion predicate shared across claim creation and dossier consequentiality checks. */
export function isClaimCandidateExpansion(input: {
  claim_statement: string;
  boundary: Pick<
    CreateClaimCandidateRequest['boundary'],
    'n7_deferred_mapping' | 'scope_change' | 'scope_extension_evidence_refs'
  >;
}): boolean {
  const normalizedStatement = input.claim_statement.toLowerCase().replace(/\s+/g, ' ').trim();
  return input.boundary.n7_deferred_mapping !== undefined
    || input.boundary.scope_change === 'expanded'
    || (input.boundary.scope_extension_evidence_refs?.length ?? 0) > 0
    || /\b(generalizes? across|applies beyond|transfers? across)\b|(?:泛化|推广)到/u.test(normalizedStatement);
}

function canonicalP1Refs(refs: readonly TopicSelectionFunctionalRef[] | undefined): Array<{
  ref_type: string;
  ref_id: string;
  title_card_id: string | null;
  version_id: string | null;
}> {
  const byKey = new Map<string, {
    ref_type: string;
    ref_id: string;
    title_card_id: string | null;
    version_id: string | null;
  }>();
  for (const ref of refs ?? []) {
    const normalized = {
      ref_type: normalizedPaperImplementationRefType(ref.ref_type),
      ref_id: ref.ref_id,
      title_card_id: ref.title_card_id ?? null,
      version_id: ref.version_id ?? null,
    };
    const key = `${normalized.ref_type}:${normalized.ref_id}:${normalized.title_card_id ?? ''}:${normalized.version_id ?? ''}`;
    if (!byKey.has(key)) {
      byKey.set(key, normalized);
    }
  }
  return [...byKey.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([, value]) => value);
}

function canonicalStringList(values: readonly string[] | undefined): string[] {
  return [...(values ?? [])].map((item) => item.trim());
}

/**
 * Canonical content projection for P1 claim-boundary review binding.
 * Excludes dynamic confirmation/actor/provenance headers so a Human may review a P1 debate
 * artifact and then attach their confirmation ref without breaking content binding, while
 * pinning every semantic/scope/evidence/boundary field against post-debate tampering.
 */
export function canonicalClaimRequestForP1Binding(
  request: CreateClaimCandidateRequest,
): Record<string, unknown> {
  return {
    claim_candidate_id: request.claim_candidate_id,
    claim_type: request.claim_type,
    claim_statement: request.claim_statement.trim(),
    claim_strength: request.claim_strength,
    result_interpretation_packet_ids: [...new Set(request.result_interpretation_packet_ids)].sort(),
    support_refs: canonicalP1Refs(request.support_refs),
    challenge_refs: canonicalP1Refs(request.challenge_refs),
    scope: {
      population_scope: request.scope.population_scope.trim(),
      method_scope: request.scope.method_scope.trim(),
      dataset_scope: request.scope.dataset_scope.trim(),
      metric_scope: request.scope.metric_scope.trim(),
      negative_scope_notes: canonicalStringList(request.scope.negative_scope_notes),
      excluded_scope_notes: canonicalStringList(request.scope.excluded_scope_notes),
    },
    boundary: {
      evidence_use: request.boundary.evidence_use ?? 'exploratory',
      scope_change: request.boundary.scope_change ?? null,
      scope_extension_evidence_refs: canonicalP1Refs(request.boundary.scope_extension_evidence_refs),
      n7_deferred_mapping: request.boundary.n7_deferred_mapping ?? null,
      boundary_gate_result_id: request.boundary.boundary_gate_result_id ?? null,
      rationale: request.boundary.rationale.trim(),
      forbidden_overclaims: canonicalStringList(request.boundary.forbidden_overclaims),
      hidden_counter_evidence_refs: canonicalP1Refs(request.boundary.hidden_counter_evidence_refs),
      required_followup_refs: canonicalP1Refs(request.boundary.required_followup_refs),
    },
    trace_manifest_id: request.trace_manifest_id,
    claim_trace_packet_id: request.claim_trace_packet_id ?? null,
  };
}

/** Deterministic payload hash a Human signs in `reviewed_sources` (`p1_runtime_review_override`) to waive P1 debate on a consequential claim. */
export function hashClaimBoundaryP1OverridePayload(
  request: CreateClaimCandidateRequest,
  packets: readonly Pick<ResultInterpretationPacket, 'result_interpretation_packet_id' | 'packet_content_hash'>[],
): string {
  const sortedPackets = [...packets]
    .sort((left, right) => left.result_interpretation_packet_id.localeCompare(right.result_interpretation_packet_id))
    .map((packet) => ({
      result_interpretation_packet_id: packet.result_interpretation_packet_id,
      packet_content_hash: packet.packet_content_hash ?? null,
    }));
  return sha256Text(stableStringify({
    schema_version: 'p1_claim_boundary_override@v1',
    claim: canonicalClaimRequestForP1Binding(request),
    packets: sortedPackets,
  }));
}

/**
 * Canonical content projection for P1 dossier-readiness audit binding.
 * Excludes dynamic confirmation/projection-policy/actor/provenance headers while pinning
 * every disposition, closed-cycle ref, accounting ledger, claim disposition, ceiling, and readiness note.
 */
export function canonicalDossierRequestForP1Binding(
  request: CreateImplementationDossierRequest,
): Record<string, unknown> {
  const closedCycles = [...request.closed_validation_cycle_snapshot_refs]
    .sort((left, right) => left.validation_cycle_id.localeCompare(right.validation_cycle_id))
    .map((ref) => ({
      validation_cycle_id: ref.validation_cycle_id,
      closure_id: ref.closure_id,
      closure_snapshot_hash: ref.closure_snapshot_hash,
    }));
  return {
    dossier_id: request.dossier_id,
    dossier_version: request.dossier_version ?? 1,
    dossier_status: request.dossier_status,
    result_interpretation_packet_ids: [...new Set(request.result_interpretation_packet_ids)].sort(),
    claim_candidate_ids: [...new Set(request.claim_candidate_ids)].sort(),
    claim_trace_packet_ids: [...new Set(request.claim_trace_packet_ids)].sort(),
    closed_validation_cycle_snapshot_refs: closedCycles,
    experiment_section: {
      failed_run_refs: canonicalP1Refs(request.experiment_section.failed_run_refs),
      inconclusive_run_refs: canonicalP1Refs(request.experiment_section.inconclusive_run_refs),
      negative_result_refs: canonicalP1Refs(request.experiment_section.negative_result_refs),
      excluded_stale_or_invalidated_evidence_refs: canonicalP1Refs(
        request.experiment_section.excluded_stale_or_invalidated_evidence_refs,
      ),
      experiment_limitations: canonicalStringList(request.experiment_section.experiment_limitations),
    },
    claim_section: {
      admitted_claim_refs: canonicalP1Refs(request.claim_section.admitted_claim_refs),
      rejected_claim_refs: canonicalP1Refs(request.claim_section.rejected_claim_refs),
      forbidden_overclaims: canonicalStringList(request.claim_section.forbidden_overclaims),
      claim_ceiling: request.claim_section.claim_ceiling,
    },
    readiness: {
      readiness_gate_result_id: request.readiness.readiness_gate_result_id ?? null,
      blocker_refs: canonicalP1Refs(request.readiness.blocker_refs),
      warning_refs: canonicalP1Refs(request.readiness.warning_refs),
      readiness_notes: canonicalStringList(request.readiness.readiness_notes),
    },
    trace_manifest_id: request.trace_manifest_id,
    reopen_condition: request.reopen_condition ?? null,
    abandon_reason: request.abandon_reason ?? null,
  };
}

/** Canonical bare 64-hex content digest of a persisted ClaimCandidate used to bind P1 dossier audits and overrides to exact claim wording, scope, strength, and boundary. */
export function hashPersistedClaimCandidateForP1Binding(
  claim: ClaimCandidate,
): string {
  return sha256Text(stableStringify({
    schema_version: 'p1_claim_candidate_content@v1',
    claim_candidate_id: claim.claim_candidate_id,
    implementation_project_id: claim.implementation_project_id,
    claim_type: claim.claim_type,
    claim_statement: claim.claim_statement.trim(),
    claim_strength: claim.claim_strength,
    claim_status: claim.claim_status,
    boundary_gate_status: claim.boundary_gate_status,
    result_interpretation_packet_refs: canonicalP1Refs(claim.result_interpretation_packet_refs),
    support_refs: canonicalP1Refs(claim.support_refs),
    challenge_refs: canonicalP1Refs(claim.challenge_refs),
    scope: {
      population_scope: claim.scope.population_scope.trim(),
      method_scope: claim.scope.method_scope.trim(),
      dataset_scope: claim.scope.dataset_scope.trim(),
      metric_scope: claim.scope.metric_scope.trim(),
      negative_scope_notes: canonicalStringList(claim.scope.negative_scope_notes),
      excluded_scope_notes: canonicalStringList(claim.scope.excluded_scope_notes),
    },
    boundary: {
      evidence_use: claim.boundary.evidence_use ?? 'exploratory',
      scope_change: claim.boundary.scope_change ?? null,
      scope_extension_evidence_refs: canonicalP1Refs(claim.boundary.scope_extension_evidence_refs),
      n7_deferred_mapping: claim.boundary.n7_deferred_mapping ?? null,
      boundary_gate_result_id: claim.boundary.boundary_gate_result_id ?? null,
      rationale: claim.boundary.rationale.trim(),
      forbidden_overclaims: canonicalStringList(claim.boundary.forbidden_overclaims),
      hidden_counter_evidence_refs: canonicalP1Refs(claim.boundary.hidden_counter_evidence_refs),
      required_followup_refs: canonicalP1Refs(claim.boundary.required_followup_refs),
    },
    trace_manifest_id: claim.trace_manifest_id,
    claim_trace_packet_id: claim.claim_trace_packet_id ?? null,
  }));
}

/** Deterministic payload hash a Human signs in `reviewed_sources` (`p1_runtime_review_override`) to waive P1 audit on a consequential ready dossier. */
export function hashDossierReadinessP1OverridePayload(
  request: CreateImplementationDossierRequest,
  packetViews: readonly ClosedInterpretationPacketView[],
  claims: readonly ClaimCandidate[],
): string {
  const sortedPackets = [...packetViews]
    .sort((left, right) =>
      left.packet.result_interpretation_packet_id.localeCompare(right.packet.result_interpretation_packet_id),
    )
    .map((view) => ({
      result_interpretation_packet_id: view.packet.result_interpretation_packet_id,
      packet_content_hash: view.packet.packet_content_hash,
      closure_id: view.closure.closure_id,
      closure_snapshot_hash: view.closure.closure_snapshot_hash,
    }));
  const sortedClaims = [...claims]
    .sort((left, right) => left.claim_candidate_id.localeCompare(right.claim_candidate_id))
    .map((claim) => ({
      claim_candidate_id: claim.claim_candidate_id,
      claim_content_hash: hashPersistedClaimCandidateForP1Binding(claim),
    }));
  return sha256Text(stableStringify({
    schema_version: 'p1_dossier_readiness_override@v1',
    dossier: canonicalDossierRequestForP1Binding(request),
    packets: sortedPackets,
    claims: sortedClaims,
  }));
}

/** Fresh D7 review freezes the complete scientific request, even with no due items. */
export function hashClaimExpansionReview(
  request: CreateClaimCandidateRequest, packets: ResultInterpretationPacket[],
): string {
  const { human_confirmation_ref: _confirmation, ...boundary } = request.boundary;
  const {
    created_by: _creator,
    policy_version_id: _policy,
    p1_review_artifact_ref: _p1Ref,
    p1_review_artifact_hash: _p1Hash,
    ...reviewedRequest
  } = request;
  // Historical receipts retain their stored hash; they never call this new-action helper.
  return sha256Text(stableStringify({
    review_contract: 'n7_claim_expansion_review@v2',
    request: { ...reviewedRequest, boundary },
    packet_hashes: packets.map(packet => packet.packet_content_hash),
  }));
}

export class PaperImplementationResultClaimDossierService {
  private readonly projectRepository: PaperImplementationRepository;
  private readonly resultClaimRepository: PaperImplementationResultClaimDossierRepository;
  private readonly traceRepository: PaperImplementationTraceRepository;
  private readonly evidenceV2Reader: PaperImplementationEvidenceV2ClaimSupportReader;
  private readonly confirmationRepository: PaperImplementationHumanConfirmationRepository;
  private readonly feedbackRecorder: PaperImplementationResultClaimDossierFeedbackRecorder;
  private readonly closedCycleSnapshotReader: PaperImplementationClosedCycleSnapshotReader;
  private readonly closedPacketViewReader: PaperImplementationClosedInterpretationPacketViewReader;
  private readonly runtimeAdmission: PaperImplementationP1RuntimeAdmissionReader | null;
  private readonly writingDelivery: PaperImplementationWritingDeliveryService | null;
  private readonly questionContractPolicy: N7QuestionContractPolicy | undefined;
  private readonly readN7ReceiptSource: PaperImplementationResultClaimDossierServiceOptions['readN7ReceiptSource'];
  private readonly readN7DeferredCatalogue: PaperImplementationResultClaimDossierServiceOptions['readN7DeferredCatalogue'];
  private readonly idFactory: IdFactory;
  private readonly now: () => string;

  constructor(options: PaperImplementationResultClaimDossierServiceOptions) {
    this.projectRepository = options.projectRepository;
    this.resultClaimRepository = options.resultClaimRepository;
    this.traceRepository = options.traceRepository;
    this.evidenceV2Reader = options.evidenceV2Reader;
    this.confirmationRepository = options.confirmationRepository;
    this.feedbackRecorder = options.feedbackRecorder;
    this.closedCycleSnapshotReader = options.closedCycleSnapshotReader;
    this.closedPacketViewReader = options.closedPacketViewReader;
    this.runtimeAdmission = options.runtimeAdmission ?? null;
    this.writingDelivery = options.writingDelivery ?? null;
    this.readN7ReceiptSource = options.readN7ReceiptSource;
    this.questionContractPolicy = options.questionContractPolicy;
    this.readN7DeferredCatalogue = options.readN7DeferredCatalogue;
    this.idFactory = options.idFactory ?? ((prefix) => `${prefix}_${crypto.randomUUID()}`);
    this.now = options.now ?? (() => new Date().toISOString());
  }

  async createResultInterpretationPacket(
    _implementationProjectId: string,
    _request: CreateResultInterpretationPacketRequest,
  ): Promise<ResultInterpretationPacket> {
    throw new AppError(
      409,
      'GATE_CONSTRAINT_FAILED',
      'Direct ResultInterpretationPacket materialization is closed; ValidationCycleClosed@v1 is the sole materialization trigger.',
      { reason_code: RESULT_INTERPRETATION_PACKET_MATERIALIZATION_CLOSED_REASON_CODE },
    );
  }

  async listResultInterpretationPackets(
    implementationProjectId: string,
  ): Promise<ResultInterpretationPacket[]> {
    await this.requireActiveProject(implementationProjectId);
    return this.resultClaimRepository.listResultInterpretationPackets(implementationProjectId);
  }

  async getResultInterpretationPacket(
    implementationProjectId: string,
    resultInterpretationPacketId: string,
  ): Promise<ResultInterpretationPacket> {
    await this.requireActiveProject(implementationProjectId);
    return this.requireResultPacket(implementationProjectId, resultInterpretationPacketId);
  }

  async createClaimCandidate(
    implementationProjectId: string,
    request: CreateClaimCandidateRequest,
  ): Promise<ClaimCandidate> {
    const expansion = isClaimCandidateExpansion(request);
    try {
      return await this.writeClaimCandidate(implementationProjectId, request, expansion);
    } catch (error) {
      if (!expansion || !(error instanceof AppError)) throw error;
      const receipt: N7ActionObligationReceipt = {
        obligation_id: `n7:claim_expansion:${encodeURIComponent(request.claim_candidate_id)}:D7`,
        checked_at: this.now(), next_action: 'recheck_expanded_claim_scope_and_evidence',
        source: null,
        category: 'D7', owner: 'claim_boundary', action: 'claim_expansion', status: 'blocked',
        target_ref: { ref_type: 'claim_candidate', ref_id: request.claim_candidate_id },
        reason_code: typeof error.details?.reason_code === 'string'
          ? error.details.reason_code : 'N7_D7_EXPANSION_UNVERIFIED',
        evidence_refs: [],
      };
      throw new AppError(error.statusCode, error.errorCode, error.message,
        { ...error.details, obligation_receipts: [receipt] });
    }
  }

  private async writeClaimCandidate(
    implementationProjectId: string, request: CreateClaimCandidateRequest, expansion: boolean,
  ): Promise<ClaimCandidate> {
    assertN7ExploratoryClaimUse(request.boundary);
    const project = await this.requireActiveProject(implementationProjectId);
    if (expansion) {
      const evidence = [...request.support_refs.filter(ref => this.normalizedRefType(ref.ref_type) === 'runevidenceunit'),
        ...(request.boundary.scope_extension_evidence_refs ?? [])];
      const human = request.boundary.human_confirmation_ref;
      if (evidence.some(ref => ref.title_card_id != null && ref.title_card_id !== project.title_card_id)
        || (human && (this.normalizedRefType(human.ref_type) !== 'humanconfirmationrecord'
          || (human.title_card_id != null && human.title_card_id !== project.title_card_id)))) {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'D7 evidence and Human references must name their actual project-scoped authority.',
          { reason_code: 'N7_D7_EXPANSION_UNVERIFIED' });
      }
    }
    const catalogue = expansion ? await this.readN7DeferredCatalogue?.(implementationProjectId) : null;
    if (expansion) assertN7ReviewForNewAction(catalogue ?? {}, this.questionContractPolicy);
    const n7Source = catalogue?.source ?? (expansion ? await this.readN7ReceiptSource?.(implementationProjectId) : null);
    if (request.boundary.n7_deferred_mapping && !catalogue) throw new AppError(409, 'GATE_CONSTRAINT_FAILED',
      'Native claim obligations require an authenticated catalogue.', { reason_code: 'N7_DEFERRED_SOURCE_UNAVAILABLE' });
    const native = catalogue ? reviewN7DeferredMapping(catalogue, request.boundary.n7_deferred_mapping, 'claim_expansion',
      this.ref('claim_candidate', request.claim_candidate_id, project.title_card_id), 'release') : null;
    if (native && native.status !== 'complete') throw new AppError(409, 'GATE_CONSTRAINT_FAILED',
      'Native claim obligations are unresolved or drifted.', { reason_code: native.reason_code, deferred_mapping_review: native });
    const manifest = await this.requireCompleteTraceManifest(
      project.implementation_project_id,
      request.trace_manifest_id,
      'claim_candidate',
      request.claim_candidate_id,
      'ClaimCandidate',
    );
    const resultPacketViews = await Promise.all(
      request.result_interpretation_packet_ids.map((id) =>
        this.requireClosedResultPacketView(project.implementation_project_id, id)),
    );
    const resultPackets = resultPacketViews.map((view) => view.packet);
    await this.assertClaimSupport(project.implementation_project_id, request, resultPackets);
    const extension = new Set((request.boundary.scope_extension_evidence_refs ?? []).map((ref) => this.refKey(ref)));
    const support = new Set(request.support_refs.map((ref) => this.refKey(ref)));
    for (const obligation of native?.due_obligations ?? []) {
      const evidence = obligation.required_evidence_refs;
      if (!evidence?.length || evidence.some((ref) => this.normalizedRefType(ref.ref_type) !== 'runevidenceunit'
        || (ref.title_card_id != null && ref.title_card_id !== project.title_card_id)
        || !this.hasText(ref.version_id) || !support.has(this.refKey(ref)) || !extension.has(this.refKey(ref)))) {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Native D7 evidence must be exact verified extension support.',
          { reason_code: 'N7_DEFERRED_EVIDENCE_UNVERIFIED', obligation_id: obligation.obligation_id });
      }
    }
    this.assertClaimBoundary(request, resultPackets);
    await this.assertClaimConfirmation(project, request, expansion, resultPackets);
    const isConsequentialClaim = request.claim_strength === 'strong' || expansion;
    if (isConsequentialClaim && this.runtimeAdmission) {
      await this.assertClaimP1RuntimeReviewGate(project, request, resultPackets);
    }
    const claimTracePacket = request.claim_trace_packet_id
      ? await this.requireClaimTracePacket(project.implementation_project_id, request.claim_trace_packet_id)
      : null;
    if (claimTracePacket) {
      this.assertClaimTracePacketTargetsCandidate(claimTracePacket, request.claim_candidate_id);
      if (expansion && (claimTracePacket.trace_manifest_id !== request.trace_manifest_id
        || claimTracePacket.claim_statement.trim() !== request.claim_statement.trim()
        || claimTracePacket.scope.task_scope !== request.scope.population_scope
        || claimTracePacket.scope.method_scope !== request.scope.method_scope
        || claimTracePacket.scope.dataset_scope !== request.scope.dataset_scope
        || claimTracePacket.scope.evaluation_scope !== request.scope.metric_scope)) {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'D7 expanded claim trace does not match the reviewed wording and scope.');
      }
    }
    const humanConfirmationRequired = request.claim_strength === 'strong' || expansion;
    const boundaryGateStatus = request.claim_strength === 'strong'
      ? 'allow_strong_with_confirmation'
      : request.claim_strength === 'moderate'
        ? 'allow_moderate'
        : 'allow_tentative';
    const createdAt = this.now();
    const candidate: ClaimCandidate = {
      claim_candidate_id: request.claim_candidate_id,
      implementation_project_id: project.implementation_project_id,
      claim_type: request.claim_type,
      claim_statement: request.claim_statement.trim(),
      claim_strength: request.claim_strength,
      claim_status: claimTracePacket ? 'supported' : 'support_pending_trace',
      boundary_gate_status: boundaryGateStatus,
      result_interpretation_packet_refs: resultPackets.map((packet) =>
        this.ref(
          'result_interpretation_packet',
          packet.result_interpretation_packet_id,
          project.title_card_id,
          packet.packet_content_hash ?? null,
        )),
      support_refs: this.dedupeRefs(request.support_refs),
      challenge_refs: this.dedupeRefs(request.challenge_refs ?? []),
      scope: request.scope,
      boundary: request.boundary,
      trace_manifest_ref: this.traceManifestRef(project, manifest),
      trace_manifest_id: manifest.trace_manifest_id,
      claim_trace_packet_ref: claimTracePacket
        ? this.ref('claim_trace_packet', claimTracePacket.claim_trace_packet_id, project.title_card_id)
        : null,
      claim_trace_packet_id: claimTracePacket?.claim_trace_packet_id ?? null,
      human_confirmation_required: humanConfirmationRequired,
      forbidden_overclaim_count: this.forbiddenOverclaimsFor(request, resultPackets).length,
      policy_version_id: request.policy_version_id ?? project.policy_version_id ?? null,
      created_by: request.created_by ?? 'system',
      created_at: createdAt,
    };
    if (expansion && n7Source) candidate.obligation_receipts = [{
      ...(catalogue?.items.length ? { native_catalogue_hash: catalogue.catalogue_hash,
        native_obligation_ids: native!.due_obligations.map(({ obligation_id }) => obligation_id) } : {}),
      obligation_id: `n7:claim_expansion:${encodeURIComponent(request.claim_candidate_id)}:D7`,
      checked_at: createdAt, next_action: null,
      source: n7Source,
      category: 'D7', owner: 'claim_boundary', action: 'claim_expansion', status: 'accepted',
      reason_code: 'N7_D7_SCOPE_AND_EVIDENCE_VERIFIED',
      target_ref: this.ref('claim_candidate', request.claim_candidate_id, project.title_card_id,
        hashClaimExpansionReview(request, resultPackets)),
      evidence_refs: [
        ...candidate.result_interpretation_packet_refs,
        ...(request.boundary.scope_extension_evidence_refs ?? []),
        ...(request.boundary.human_confirmation_ref ? [request.boundary.human_confirmation_ref] : []),
      ],
    }];
    const storedCandidate = candidate.obligation_receipts ? pinN7ClaimReceiptSnapshot(candidate) : candidate;
    if (candidate.obligation_receipts) assertN7ClaimReceiptSnapshot(storedCandidate);
    // Consume-before-write: the confirmation is single-use and burnt right
    // before the authoritative write so a racing duplicate fails here first.
    if (catalogue ? (await this.readN7DeferredCatalogue!(implementationProjectId)).catalogue_hash !== catalogue.catalogue_hash
      : n7Source && !matchesN7ReceiptSource(await this.readN7ReceiptSource?.(implementationProjectId), n7Source)) {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'N7 source changed before claim write.',
        { reason_code: 'N7_SOURCE_DRIFT' });
    }
    await this.consumeClaimConfirmation(project, request, createdAt, expansion);
    return this.resultClaimRepository.createClaimCandidate(storedCandidate);
  }

  async listClaimCandidates(implementationProjectId: string): Promise<ClaimCandidate[]> {
    await this.requireActiveProject(implementationProjectId);
    return this.resultClaimRepository.listClaimCandidates(implementationProjectId);
  }

  async getClaimCandidate(
    implementationProjectId: string,
    claimCandidateId: string,
  ): Promise<ClaimCandidate> {
    await this.requireActiveProject(implementationProjectId);
    return this.requireClaimCandidate(implementationProjectId, claimCandidateId);
  }

  async createImplementationDossier(
    implementationProjectId: string,
    request: CreateImplementationDossierRequest,
  ): Promise<ImplementationDossier> {
    const project = await this.requireActiveProject(implementationProjectId);
    const manifest = await this.requireTraceManifest(
      project.implementation_project_id,
      request.trace_manifest_id,
    );
    if (request.dossier_status === 'ready_for_writing') {
      this.assertCompleteManifestTarget(
        manifest,
        'implementation_dossier',
        request.dossier_id,
        'ImplementationDossier',
      );
    }
    const resultPacketViews = await Promise.all(
      request.result_interpretation_packet_ids.map((id) =>
        this.requireClosedResultPacketView(project.implementation_project_id, id)),
    );
    const resultPackets = resultPacketViews.map((view) => view.packet);
    const claimCandidates = await Promise.all(
      request.claim_candidate_ids.map((id) =>
        this.requireClaimCandidate(project.implementation_project_id, id)),
    );
    const admittedIds = new Set(request.claim_section.admitted_claim_refs.map((ref) => ref.ref_id));
    for (const claim of claimCandidates) {
      if (admittedIds.has(claim.claim_candidate_id)) assertN7ExploratoryClaimUse(claim.boundary);
    }
    const claimTracePackets = await Promise.all(
      request.claim_trace_packet_ids.map((id) =>
        this.requireClaimTracePacket(project.implementation_project_id, id)),
    );
    this.assertDossierClaimPacketLineage(resultPackets, claimCandidates);
    this.assertDossierGate(request, resultPackets, claimCandidates, claimTracePackets);
    this.assertDossierClosedPacketAccounting(request, resultPacketViews);
    // Resolve only the declared readiness authorities: the keyed gate result
    // and the explicit immutable v2 Cycle-closure snapshots.
    await this.assertReadinessGateResult(project.implementation_project_id, request);
    await this.assertClosedCycleSnapshotRefs(project.implementation_project_id, request);
    const riskyConfirmation = await this.assertDossierRiskyResultConfirmation(
      project,
      request,
      resultPacketViews,
    );
    const hasConsequentialAdmittedClaim = claimCandidates.some(
      (claim) =>
        admittedIds.has(claim.claim_candidate_id)
        && (claim.claim_strength === 'strong' || isClaimCandidateExpansion(claim)),
    );
    const isConsequentialDossier = request.dossier_status === 'ready_for_writing' && (
      this.riskyTargetsFromPacketViews(resultPacketViews).length > 0
      || hasConsequentialAdmittedClaim
      || request.closed_validation_cycle_snapshot_refs.length > 1
      || request.experiment_section.failed_run_refs.length > 0
      || request.experiment_section.inconclusive_run_refs.length > 0
    );
    const p1OverrideConfirmation = isConsequentialDossier && this.runtimeAdmission
      ? await this.assertDossierP1RuntimeReviewGate(
        project,
        request,
        resultPacketViews,
        claimCandidates,
        riskyConfirmation,
      )
      : null;
    const confirmationToConsume = riskyConfirmation ?? p1OverrideConfirmation;
    const createdAt = this.now();
    const resolvedReadiness = confirmationToConsume
      ? {
          ...request.readiness,
          human_confirmation_ref: this.ref(
            'human_confirmation_record',
            confirmationToConsume.confirmation_record_id,
            project.title_card_id,
          ),
        }
      : request.readiness;
    const source = this.buildDossierSource(
      project,
      resultPackets,
      claimCandidates,
      claimTracePackets,
      manifest,
      request.closed_validation_cycle_snapshot_refs,
    );
    const dossierHash = this.hashStable({
      dossier_id: request.dossier_id,
      dossier_version: request.dossier_version ?? 1,
      source,
      experiment_section: request.experiment_section,
      claim_section: request.claim_section,
      readiness: resolvedReadiness,
      trace_manifest_id: manifest.trace_manifest_id,
      projection_policy_version_id: request.projection_policy_version_id ?? null,
    });
    const dossier: ImplementationDossier = {
      dossier_id: request.dossier_id,
      implementation_project_id: project.implementation_project_id,
      dossier_version: request.dossier_version ?? 1,
      dossier_status: request.dossier_status,
      dossier_trace_status: manifest.trace_status === 'complete'
        ? 'complete'
        : manifest.trace_status === 'partial'
          ? 'partial'
          : 'blocked',
      source,
      experiment_section: request.experiment_section,
      claim_section: request.claim_section,
      readiness: resolvedReadiness,
      trace_manifest_ref: this.traceManifestRef(project, manifest),
      trace_manifest_id: manifest.trace_manifest_id,
      failed_run_count: request.experiment_section.failed_run_refs.length,
      forbidden_overclaim_count: request.claim_section.forbidden_overclaims.length,
      readiness_gate_result_id: resolvedReadiness.readiness_gate_result_id ?? null,
      projection_policy_version_id: request.projection_policy_version_id ?? project.policy_version_id ?? null,
      dossier_hash: `sha256:${dossierHash}`,
      reopen_condition: request.reopen_condition ?? null,
      abandon_reason: request.abandon_reason ?? null,
      policy_version_id: request.policy_version_id ?? project.policy_version_id ?? null,
      created_by: request.created_by ?? 'system',
      created_at: createdAt,
    };
    if (confirmationToConsume) {
      const target = this.dossierConfirmationTarget(project, request.dossier_id);
      await consumeHumanConfirmation(
        this.confirmationRepository,
        project.implementation_project_id,
        confirmationToConsume.confirmation_record_id,
        'dossier_export',
        riskyConfirmation
          ? 'Risky-result Ready ImplementationDossier'
          : 'Consequential Ready ImplementationDossier P1 review override',
        target,
        target,
        createdAt,
      );
    }
    return this.resultClaimRepository.createImplementationDossier(dossier);
  }

  async listImplementationDossiers(
    implementationProjectId: string,
  ): Promise<ImplementationDossier[]> {
    await this.requireActiveProject(implementationProjectId);
    return this.resultClaimRepository.listImplementationDossiers(implementationProjectId);
  }

  async getImplementationDossier(
    implementationProjectId: string,
    dossierId: string,
  ): Promise<ImplementationDossier> {
    await this.requireActiveProject(implementationProjectId);
    return this.requireDossier(implementationProjectId, dossierId);
  }

  async createWritingEntryPacket(
    implementationProjectId: string,
    dossierId: string,
    request: CreateWritingEntryPacketRequest,
  ): Promise<PaperImplementationWritingEntryPacket> {
    // Command identity depends on the requested frozen dossier and normalized input, never the live head.
    const dossier = await this.requireDossier(implementationProjectId, dossierId);
    const commandHash = request.scientific_delivery ? serverHashExperimentV2SemanticContent({
      record_kind: 'PaperImplementationScientificWritingCommand', schema_version: 'v1', hash_profile: 'pi-scientific-writing-json@v1',
      content: { implementation_project_id: implementationProjectId, dossier_id: dossierId, dossier_version: dossier.dossier_version,
        dossier_hash: dossier.dossier_hash, scientific_delivery: request.scientific_delivery,
        projection_policy_version_id: request.projection_policy_version_id ?? null, writing_target_ref: request.writing_target_ref ?? null,
        projection_payload: request.packet_payload ?? {}, created_by: request.created_by ?? 'system' },
    }) : null;
    const packetId = commandHash ? `writing_entry_packet_${commandHash.slice(7)}` : this.idFactory('writing_entry_packet');
    if (commandHash) {
      const existing = await this.resultClaimRepository.findWritingEntryPacketById(implementationProjectId, packetId);
      if (existing) { readScientificWritingDelivery(existing); return existing; }
    }
    const project = await this.requireActiveProject(implementationProjectId);
    if (dossier.dossier_status !== 'ready_for_writing') {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'WritingEntryPacket can only be projected from a ready_for_writing ImplementationDossier.',
      );
    }
    if (!this.hasText(dossier.readiness_gate_result_id)) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'WritingEntryPacket requires a dossier readiness gate result.',
      );
    }
    await this.assertReadyDossierRiskyExportProof(project, dossier);
    for (const claimRef of dossier.claim_section.admitted_claim_refs) {
      const claim = await this.requireClaimCandidate(project.implementation_project_id, claimRef.ref_id);
      assertN7ExploratoryClaimUse(claim.boundary);
    }
    const requestedPolicy = request.projection_policy_version_id ?? null;
    const dossierPolicy = dossier.projection_policy_version_id ?? project.policy_version_id ?? null;
    if (requestedPolicy && dossierPolicy && requestedPolicy !== dossierPolicy) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'WritingEntryPacket projection policy must match the ready dossier projection policy.',
      );
    }
    const projectionPolicyVersionId = requestedPolicy ?? dossierPolicy;
    if (!this.hasText(projectionPolicyVersionId)) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'WritingEntryPacket requires a projection policy version id.',
      );
    }
    const createdAt = this.now();
    const packet: PaperImplementationWritingEntryPacket = {
      writing_entry_packet_id: packetId,
      implementation_project_id: project.implementation_project_id,
      dossier_id: dossier.dossier_id,
      dossier_version: dossier.dossier_version,
      dossier_hash: dossier.dossier_hash,
      dossier_status: dossier.dossier_status,
      readiness_gate_result_id: dossier.readiness_gate_result_id,
      trace_manifest_ref: dossier.trace_manifest_ref,
      trace_manifest_id: dossier.trace_manifest_id,
      projection_policy_version_id: projectionPolicyVersionId,
      packet_status: 'current',
      writing_target_ref: request.writing_target_ref ?? null,
      packet_payload: {
        n7_confirmation_qualification: 'not_established',
        dossier_ref: this.ref('implementation_dossier', dossier.dossier_id, project.title_card_id, dossier.dossier_hash),
        admitted_claim_refs: dossier.claim_section.admitted_claim_refs,
        claim_trace_packet_refs: dossier.source.claim_trace_packet_refs,
        forbidden_overclaims: dossier.claim_section.forbidden_overclaims,
        failed_run_refs: dossier.experiment_section.failed_run_refs,
        projection_payload: request.packet_payload ?? {},
      },
      created_by: request.created_by ?? 'system',
      created_at: createdAt,
    };
    if (!request.scientific_delivery) return this.resultClaimRepository.createWritingEntryPacket(packet);
    if (!this.writingDelivery) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Scientific writing delivery requires the durable scientific composition.');
    packet.packet_payload.scientific_delivery = await this.writingDelivery.assemble(packetId, dossier, request.scientific_delivery.validation_cycle_id);
    const stored = await this.resultClaimRepository.materializeWritingEntryPacket(packet);
    if (readScientificWritingDelivery(stored).content_hash !== readScientificWritingDelivery(packet).content_hash) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Writing delivery identity already has different immutable content.');
    }
    return stored;
  }

  async getWritingEntryPacket(projectId: string, packetId: string): Promise<PaperImplementationWritingEntryPacket> {
    const packet = await this.resultClaimRepository.findWritingEntryPacketById(projectId, packetId);
    if (!packet) throw new AppError(404, 'NOT_FOUND', `WritingEntryPacket ${packetId} not found in this project.`);
    return packet;
  }

  async listWritingEntryPackets(
    implementationProjectId: string,
  ): Promise<PaperImplementationWritingEntryPacket[]> {
    await this.requireActiveProject(implementationProjectId);
    return this.resultClaimRepository.listWritingEntryPackets(implementationProjectId);
  }

  async recordResultClaimFeedbackEvent(
    implementationProjectId: string,
    request: RecordResultClaimFeedbackEventRequest,
  ): Promise<RecordResultClaimFeedbackEventResponse> {
    await this.requireActiveProject(implementationProjectId);
    const result = await this.feedbackRecorder.recordFeedbackEvent(implementationProjectId, {
      feedback_type: request.feedback_trigger,
      severity: request.severity,
      summary: request.summary,
      source_object_refs: request.source_object_refs ?? [],
      evidence_refs: request.evidence_refs ?? [],
      run_refs: request.run_refs ?? [],
      recommended_upstream_action: 'recheck_topic_selection',
      required_action: request.required_action ?? 'Review PaperImplementation result/claim feedback and recheck upstream topic-selection authority.',
      artifact_refs: request.artifact_refs ?? [],
      feedback_payload: {
        result_claim_feedback_trigger: request.feedback_trigger,
        feedback_payload: request.feedback_payload ?? {},
      },
      policy_version_id: request.policy_version_id ?? null,
      created_by: request.created_by ?? 'system',
    });
    return {
      ...result,
      feedback_trigger: request.feedback_trigger,
    };
  }

  private async requireActiveProject(implementationProjectId: string): Promise<ImplementationProject> {
    const project = await this.projectRepository.findProjectById(implementationProjectId);
    if (!project) {
      throw new AppError(404, 'NOT_FOUND', `ImplementationProject ${implementationProjectId} not found.`);
    }
    if (project.lifecycle_status !== 'active') {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'PaperImplementation result claim dossier requires an active ImplementationProject.');
    }
    return project;
  }

  private async requireTraceManifest(
    implementationProjectId: string,
    traceManifestId: string,
  ): Promise<TraceManifest> {
    const manifest = await this.traceRepository.findTraceManifestById(implementationProjectId, traceManifestId);
    if (!manifest) {
      throw new AppError(404, 'NOT_FOUND', `TraceManifest ${traceManifestId} not found.`);
    }
    return manifest;
  }

  private async requireCompleteTraceManifest(
    implementationProjectId: string,
    traceManifestId: string,
    targetRefType: string,
    targetRefId: string,
    label: string,
  ): Promise<TraceManifest> {
    const manifest = await this.requireTraceManifest(implementationProjectId, traceManifestId);
    this.assertCompleteManifestTarget(manifest, targetRefType, targetRefId, label);
    return manifest;
  }

  private assertCompleteManifestTarget(
    manifest: TraceManifest,
    targetRefType: string,
    targetRefId: string,
    label: string,
  ): void {
    if (manifest.trace_status !== 'complete') {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', `${label} requires a complete TraceManifest.`);
    }
    if (
      this.normalizedRefType(manifest.target_ref.ref_type) !== this.normalizedRefType(targetRefType)
      || manifest.target_ref.ref_id !== targetRefId
    ) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        `TraceManifest ${manifest.trace_manifest_id} does not target ${targetRefType}:${targetRefId}.`,
      );
    }
  }

  private async assertClaimSupport(
    implementationProjectId: string,
    request: CreateClaimCandidateRequest,
    resultPackets: ResultInterpretationPacket[],
  ): Promise<void> {
    const memoRef = request.support_refs.find((ref) =>
      MEMO_OR_SUMMARY_REF_TYPES.has(this.normalizedRefType(ref.ref_type)));
    if (memoRef) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        `ClaimCandidate support cannot use memo, summary, or interpretation refs as evidence: ${memoRef.ref_type}:${memoRef.ref_id}.`,
      );
    }
    const unsupportedRef = request.support_refs.find((ref) =>
      !CLAIM_SUPPORT_EVIDENCE_REF_TYPES.has(this.normalizedRefType(ref.ref_type)));
    if (unsupportedRef) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'ClaimCandidate support must point to run evidence, citation candidates, or explicit citable/source evidence units.',
        {
          ref_type: unsupportedRef.ref_type,
          ref_id: unsupportedRef.ref_id,
        },
      );
    }
    // QR-4: claim consumers are closed-cycle-only under D-16/D-17. A v2 REU
    // becomes claim-usable only after its ValidationCycle has a v2 closure row.
    // Historical legacy rows are rejection-classification data, never a read
    // fallback or an alternate evidence authority.
    await this.assertRunEvidenceSupportRefsResolve(implementationProjectId, request.support_refs);
    this.assertClaimRunEvidenceBoundToPackets(request.support_refs, resultPackets);
    if (request.claim_strength === 'strong' && !request.boundary.human_confirmation_ref) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Strong ClaimCandidate requires explicit human confirmation.',
      );
    }
  }

  private assertClaimRunEvidenceBoundToPackets(
    supportRefs: TopicSelectionFunctionalRef[],
    resultPackets: ResultInterpretationPacket[],
  ): void {
    const packetEvidenceKeys = new Set(
      resultPackets.flatMap((packet) => packet.source.run_evidence_refs).map((ref) => this.refKey(ref)),
    );
    const unbound = supportRefs.find((ref) => (
      this.normalizedRefType(ref.ref_type) === 'runevidenceunit'
      && !packetEvidenceKeys.has(this.refKey(ref))
    ));
    if (unbound) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'ClaimCandidate run evidence support must be exactly bound to an included closed Packet.',
        { ref_type: unbound.ref_type, ref_id: unbound.ref_id, version_id: unbound.version_id ?? null },
      );
    }
  }

  /**
   * Every run_evidence_unit support ref must resolve to exact project-scoped v2
   * evidence whose ValidationCycle has a v2 closure. When version_id is
   * supplied it is treated as the expected immutable REU content_hash.
   * Other evidence classes (citation / source evidence) are out of this
   * repository's scope and are not existence-checked here.
   */
  private async assertRunEvidenceSupportRefsResolve(
    implementationProjectId: string,
    supportRefs: TopicSelectionFunctionalRef[],
  ): Promise<void> {
    const runEvidenceSupportRefs = supportRefs.filter((ref) =>
      this.normalizedRefType(ref.ref_type) === 'runevidenceunit');
    if (runEvidenceSupportRefs.length === 0) {
      return;
    }
    const uniqueRefs = [...new Map(runEvidenceSupportRefs.map((ref) => [
      `${ref.ref_id}\0${ref.version_id ?? ''}`,
      ref,
    ])).values()];
    for (const ref of uniqueRefs) {
      const resolution = await this.evidenceV2Reader.resolveClaimSupportRunEvidenceUnit({
        implementation_project_id: implementationProjectId,
        run_evidence_unit_id: ref.ref_id,
        expected_content_hash: ref.version_id ?? null,
      });
      if (resolution.status === 'v2_closed') {
        continue;
      }
      if (resolution.status === 'legacy_record_not_eligible') {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'Historical legacy RunEvidenceUnit records are not eligible for claim support after the v2 cutover.',
          {
            reason_code: LEGACY_RECORD_NOT_ELIGIBLE_REASON_CODE,
            ref_type: ref.ref_type,
            ref_id: ref.ref_id,
          },
        );
      }
      if (resolution.status === 'v2_open') {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'ClaimCandidate run_evidence_unit support requires a v2 ValidationCycle closure.',
          {
            ref_type: ref.ref_type,
            ref_id: ref.ref_id,
            validation_cycle_id: resolution.run_evidence_unit.validation_cycle_id,
          },
        );
      }
      if (resolution.status === 'v2_content_hash_mismatch') {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'ClaimCandidate run_evidence_unit support content hash does not match the v2 authority.',
          {
            ref_type: ref.ref_type,
            ref_id: ref.ref_id,
            expected_content_hash: ref.version_id,
            actual_content_hash: resolution.run_evidence_unit.content_hash,
          },
        );
      }
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'ClaimCandidate run_evidence_unit support refs must resolve to v2 RunEvidenceUnit objects in this project.',
        { ref_type: ref.ref_type, ref_id: ref.ref_id },
      );
    }
  }

  private claimConfirmationTarget(
    project: ImplementationProject,
    request: CreateClaimCandidateRequest,
  ): TopicSelectionFunctionalRef {
    return this.ref('claim_candidate', request.claim_candidate_id, project.title_card_id);
  }

  private async assertClaimConfirmation(
    project: ImplementationProject,
    request: CreateClaimCandidateRequest,
    expansion: boolean,
    packets: ResultInterpretationPacket[],
  ): Promise<void> {
    if (!expansion && request.claim_strength !== 'strong') {
      return;
    }
    const confirmationRef = request.boundary.human_confirmation_ref;
    if (!confirmationRef) {
      if (expansion) throw new AppError(409, 'GATE_CONSTRAINT_FAILED',
        'D7 expanded claim requires exact human review and extension evidence.');
      return;
    }
    const record = await requireActiveHumanConfirmation(
      this.confirmationRepository,
      project.implementation_project_id,
      confirmationRef.ref_id,
      'strong_claim_acceptance',
      expansion ? 'D7 expanded ClaimCandidate' : 'Strong ClaimCandidate',
      this.claimConfirmationTarget(project, request),
    );
    if (expansion) {
      const expected = hashClaimExpansionReview(request, packets);
      const extensionEvidence = request.boundary.scope_extension_evidence_refs ?? [];
      const support = new Set(request.support_refs.map((ref) => this.refKey(ref)));
      const reviewedTarget = record.target_refs.some(ref => this.normalizedRefType(ref.ref_type) === 'claimcandidate'
        && ref.ref_id === request.claim_candidate_id && (ref.title_card_id == null || ref.title_card_id === project.title_card_id));
      if (!reviewedTarget || packets.length === 0 || packets.some((packet) => !this.hasText(packet.packet_content_hash))
        || extensionEvidence.length === 0 || !request.claim_trace_packet_id
        || extensionEvidence.some((ref) => this.normalizedRefType(ref.ref_type) !== 'runevidenceunit'
          || !this.hasText(ref.version_id) || !support.has(this.refKey(ref)))
        || !record.reviewed_sources.some(({ source_ref, source_hash }) =>
          source_ref.ref_type === 'n7_claim_expansion' && source_ref.ref_id === request.claim_candidate_id
          && (source_ref.title_card_id == null || source_ref.title_card_id === project.title_card_id)
          && source_hash === expected)) {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED',
          'D7 expanded claim lacks trace-bound extension evidence or its reviewed scope has drifted.',
          { reason_code: 'N7_D7_EXPANSION_UNVERIFIED' });
      }
    }
    // T-124 G5 FIX-A item 9: content binding. When the confirmation carries the
    // sha256 of the exact claim_statement the reviewer approved, it must equal
    // the sha256 of the claim being written — the reviewer authorized THAT
    // wording, not a later edit. Validated only when the record carries the hash
    // (backward compatible with records that predate the field).
    const reviewedHash = record.reviewed_claim_statement_hash;
    if (reviewedHash && reviewedHash.trim().length > 0) {
      const expected = sha256Text(request.claim_statement.trim());
      const provided = reviewedHash.trim().replace(/^sha256:/, '');
      if (provided !== expected) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'Strong ClaimCandidate human confirmation reviewed_claim_statement_hash does not match the claim_statement being written.',
          {
            confirmation_record_id: record.confirmation_record_id,
            expected_claim_statement_hash: expected,
            reviewed_claim_statement_hash: provided,
          },
        );
      }
    }
  }

  private async consumeClaimConfirmation(
    project: ImplementationProject,
    request: CreateClaimCandidateRequest,
    consumedAt: string,
    expansion: boolean,
  ): Promise<void> {
    if (!expansion && request.claim_strength !== 'strong') {
      return;
    }
    const confirmationRef = request.boundary.human_confirmation_ref;
    if (!confirmationRef) {
      return;
    }
    const target = this.claimConfirmationTarget(project, request);
    await consumeHumanConfirmation(
      this.confirmationRepository,
      project.implementation_project_id,
      confirmationRef.ref_id,
      'strong_claim_acceptance',
      expansion ? 'D7 expanded ClaimCandidate' : 'Strong ClaimCandidate',
      target,
      target,
      consumedAt,
    );
  }

  private async assertClaimP1RuntimeReviewGate(
    project: ImplementationProject,
    request: CreateClaimCandidateRequest,
    resultPackets: ResultInterpretationPacket[],
  ): Promise<void> {
    const expectedCanonicalHash = sha256Text(
      stableStringify(canonicalClaimRequestForP1Binding(request)),
    );
    const expectedOverrideHash = hashClaimBoundaryP1OverridePayload(request, resultPackets);
    const expectedPacketHashes = resultPackets.map((packet) => ({
      packetId: packet.result_interpretation_packet_id,
      packetHash: packet.packet_content_hash ?? null,
    }));

    const evaluation = await this.verifyP1RuntimeReviewOrExplicitRef({
      projectId: project.implementation_project_id,
      slotId: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID,
      explicitRef: request.p1_review_artifact_ref ?? null,
      explicitHash: request.p1_review_artifact_hash ?? null,
      expectedCanonicalHash,
      expectedPacketHashes,
      canonicalizeDomainGateRequest: (raw) =>
        canonicalClaimRequestForP1Binding(raw as unknown as CreateClaimCandidateRequest),
    });
    if (evaluation.satisfied) {
      return;
    }
    if (evaluation.explicitRefFailed) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Consequential ClaimCandidate P1 runtime review artifact is missing, fixture-backed, unadmitted, stale, or does not match the submitted claim payload.',
        {
          reason_code: evaluation.reasonCode,
          required_slot_id: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID,
          claim_candidate_id: request.claim_candidate_id,
          expected_override_source: {
            source_ref: { ref_type: 'p1_runtime_review_override', ref_id: request.claim_candidate_id },
            source_hash: expectedOverrideHash,
          },
        },
      );
    }

    const confirmationRef = request.boundary.human_confirmation_ref;
    if (confirmationRef && this.hasText(confirmationRef.ref_id)) {
      const record = await this.confirmationRepository.findHumanConfirmationRecordById(
        project.implementation_project_id,
        confirmationRef.ref_id,
      );
      if (
        record
        && record.confirmed_by_actor_type === 'human'
        && record.status === 'active'
        && !record.consumed_at
        && record.confirmation_scope === 'strong_claim_acceptance'
        && this.humanConfirmationCoversP1Override(
          record,
          request.claim_candidate_id,
          expectedOverrideHash,
          project.title_card_id,
        )
      ) {
        return;
      }
    }

    throw new AppError(
      409,
      'GATE_CONSTRAINT_FAILED',
      'Consequential ClaimCandidate (strong or scope-expanded) requires a content-bound non-fixture admitted claim_boundary_review.boundary_debate artifact or an explicit bound Human p1_runtime_review_override confirmation.',
      {
        reason_code: evaluation.reasonCode,
        required_slot_id: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID,
        claim_candidate_id: request.claim_candidate_id,
        expected_override_source: {
          source_ref: { ref_type: 'p1_runtime_review_override', ref_id: request.claim_candidate_id },
          source_hash: expectedOverrideHash,
        },
      },
    );
  }

  private async assertDossierP1RuntimeReviewGate(
    project: ImplementationProject,
    request: CreateImplementationDossierRequest,
    resultPacketViews: readonly ClosedInterpretationPacketView[],
    claimCandidates: readonly ClaimCandidate[],
    riskyConfirmation: HumanConfirmationRecord | null,
  ): Promise<HumanConfirmationRecord | null> {
    const expectedCanonicalHash = sha256Text(
      stableStringify(canonicalDossierRequestForP1Binding(request)),
    );
    const expectedOverrideHash = hashDossierReadinessP1OverridePayload(
      request,
      resultPacketViews,
      claimCandidates,
    );
    const expectedPacketHashes = resultPacketViews.map((view) => ({
      packetId: view.packet.result_interpretation_packet_id,
      packetHash: view.packet.packet_content_hash,
    }));
    const expectedClaimHashes = claimCandidates.map((claim) => ({
      claimId: claim.claim_candidate_id,
      claimHash: hashPersistedClaimCandidateForP1Binding(claim),
    }));

    const evaluation = await this.verifyP1RuntimeReviewOrExplicitRef({
      projectId: project.implementation_project_id,
      slotId: PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID,
      explicitRef: request.p1_review_artifact_ref ?? null,
      explicitHash: request.p1_review_artifact_hash ?? null,
      expectedCanonicalHash,
      expectedPacketHashes,
      expectedClaimHashes,
      canonicalizeDomainGateRequest: (raw) =>
        canonicalDossierRequestForP1Binding(raw as unknown as CreateImplementationDossierRequest),
    });
    if (evaluation.satisfied) {
      return null;
    }
    if (evaluation.explicitRefFailed) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Consequential Ready ImplementationDossier P1 runtime review artifact is missing, fixture-backed, unadmitted, stale, or does not match the submitted dossier payload.',
        {
          reason_code: evaluation.reasonCode,
          required_slot_id: PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID,
          dossier_id: request.dossier_id,
          expected_override_source: {
            source_ref: { ref_type: 'p1_runtime_review_override', ref_id: request.dossier_id },
            source_hash: expectedOverrideHash,
          },
        },
      );
    }

    if (riskyConfirmation) {
      if (
        riskyConfirmation.confirmed_by_actor_type === 'human'
        && this.humanConfirmationCoversP1Override(
          riskyConfirmation,
          request.dossier_id,
          expectedOverrideHash,
          project.title_card_id,
        )
      ) {
        return null;
      }
    } else if (
      request.readiness.human_confirmation_ref
      && this.hasText(request.readiness.human_confirmation_ref.ref_id)
    ) {
      const overrideRecord = await requireActiveHumanConfirmation(
        this.confirmationRepository,
        project.implementation_project_id,
        request.readiness.human_confirmation_ref.ref_id,
        'dossier_export',
        'Consequential Ready ImplementationDossier P1 review override',
        this.dossierConfirmationTarget(project, request.dossier_id),
      );
      if (
        overrideRecord.confirmed_by_actor_type === 'human'
        && humanConfirmationTargetsDossier(overrideRecord, request.dossier_id, project.title_card_id)
        && this.humanConfirmationCoversP1Override(
          overrideRecord,
          request.dossier_id,
          expectedOverrideHash,
          project.title_card_id,
        )
      ) {
        return overrideRecord;
      }
    }

    throw new AppError(
      409,
      'GATE_CONSTRAINT_FAILED',
      'Consequential Ready ImplementationDossier requires a content-bound non-fixture admitted dossier_readiness_prep.readiness_audit artifact or an explicit bound Human p1_runtime_review_override confirmation.',
      {
        reason_code: evaluation.reasonCode,
        required_slot_id: PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID,
        dossier_id: request.dossier_id,
        expected_override_source: {
          source_ref: { ref_type: 'p1_runtime_review_override', ref_id: request.dossier_id },
          source_hash: expectedOverrideHash,
        },
      },
    );
  }

  private async verifyP1RuntimeReviewOrExplicitRef(input: {
    projectId: string;
    slotId: typeof PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID
      | typeof PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID;
    explicitRef: TopicSelectionFunctionalRef | null;
    explicitHash: string | null;
    expectedCanonicalHash: string;
    expectedPacketHashes: Array<{ packetId: string; packetHash: string | null }>;
    expectedClaimHashes?: Array<{ claimId: string; claimHash: string }>;
    canonicalizeDomainGateRequest: (raw: Record<string, unknown>) => Record<string, unknown>;
  }): Promise<{
    satisfied: boolean;
    explicitRefFailed: boolean;
    reasonCode:
      | 'P1_RUNTIME_REVIEW_REQUIRED'
      | 'P1_RUNTIME_REVIEW_FIXTURE_NOT_ALLOWED'
      | 'P1_RUNTIME_REVIEW_CONTENT_MISMATCH'
      | 'P1_RUNTIME_REVIEW_STALE_OR_UNADMITTED';
  }> {
    const runtimeAdmission = this.runtimeAdmission!;
    const explicitHash = input.explicitHash?.trim() || null;
    const explicitRefVersion = input.explicitRef?.version_id?.trim() || null;
    if (explicitHash && explicitRefVersion && explicitHash !== explicitRefVersion) {
      return {
        satisfied: false,
        explicitRefFailed: true,
        reasonCode: 'P1_RUNTIME_REVIEW_STALE_OR_UNADMITTED',
      };
    }
    const pinnedHash = explicitHash || explicitRefVersion || null;

    if (input.explicitRef) {
      const artifact = await runtimeAdmission.findRuntimeArtifact(
        input.projectId,
        input.explicitRef.ref_id,
      );
      if (!artifact) {
        return {
          satisfied: false,
          explicitRefFailed: true,
          reasonCode: 'P1_RUNTIME_REVIEW_STALE_OR_UNADMITTED',
        };
      }
      const check = await this.evaluateP1RuntimeArtifact({
        projectId: input.projectId,
        artifact,
        slotId: input.slotId,
        pinnedHash,
        expectedCanonicalHash: input.expectedCanonicalHash,
        expectedPacketHashes: input.expectedPacketHashes,
        expectedClaimHashes: input.expectedClaimHashes,
        canonicalizeDomainGateRequest: input.canonicalizeDomainGateRequest,
      });
      return {
        satisfied: check.ok,
        explicitRefFailed: !check.ok,
        reasonCode: check.ok ? 'P1_RUNTIME_REVIEW_REQUIRED' : check.reasonCode,
      };
    }

    const candidates = await runtimeAdmission.listRuntimeArtifacts(input.projectId, {
      slot_id: input.slotId,
      artifact_scope: 'final',
    });
    let matchedFixtureOnly = false;
    let matchedContentMismatchForPin = false;
    for (const candidate of candidates) {
      const check = await this.evaluateP1RuntimeArtifact({
        projectId: input.projectId,
        artifact: candidate,
        slotId: input.slotId,
        pinnedHash,
        expectedCanonicalHash: input.expectedCanonicalHash,
        expectedPacketHashes: input.expectedPacketHashes,
        expectedClaimHashes: input.expectedClaimHashes,
        canonicalizeDomainGateRequest: input.canonicalizeDomainGateRequest,
      });
      if (check.ok) {
        return {
          satisfied: true,
          explicitRefFailed: false,
          reasonCode: 'P1_RUNTIME_REVIEW_REQUIRED',
        };
      }
      if (check.reasonCode === 'P1_RUNTIME_REVIEW_FIXTURE_NOT_ALLOWED') {
        matchedFixtureOnly = true;
      } else if (
        pinnedHash
        && candidate.final_artifact_hash === pinnedHash
        && check.reasonCode === 'P1_RUNTIME_REVIEW_CONTENT_MISMATCH'
      ) {
        matchedContentMismatchForPin = true;
      }
    }
    if (pinnedHash) {
      return {
        satisfied: false,
        explicitRefFailed: true,
        reasonCode: matchedFixtureOnly
          ? 'P1_RUNTIME_REVIEW_FIXTURE_NOT_ALLOWED'
          : matchedContentMismatchForPin
            ? 'P1_RUNTIME_REVIEW_CONTENT_MISMATCH'
            : 'P1_RUNTIME_REVIEW_STALE_OR_UNADMITTED',
      };
    }
    return {
      satisfied: false,
      explicitRefFailed: false,
      reasonCode: matchedFixtureOnly
        ? 'P1_RUNTIME_REVIEW_FIXTURE_NOT_ALLOWED'
        : 'P1_RUNTIME_REVIEW_REQUIRED',
    };
  }

  private async evaluateP1RuntimeArtifact(input: {
    projectId: string;
    artifact: PaperImplementationRuntimeArtifactEnvelope;
    slotId: typeof PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID
      | typeof PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID;
    pinnedHash: string | null;
    expectedCanonicalHash: string;
    expectedPacketHashes: Array<{ packetId: string; packetHash: string | null }>;
    expectedClaimHashes?: Array<{ claimId: string; claimHash: string }>;
    canonicalizeDomainGateRequest: (raw: Record<string, unknown>) => Record<string, unknown>;
  }): Promise<
    | { ok: true }
    | {
      ok: false;
      reasonCode:
        | 'P1_RUNTIME_REVIEW_FIXTURE_NOT_ALLOWED'
        | 'P1_RUNTIME_REVIEW_CONTENT_MISMATCH'
        | 'P1_RUNTIME_REVIEW_STALE_OR_UNADMITTED';
    }
  > {
    const { artifact } = input;
    if (
      artifact.slot_id !== input.slotId
      || artifact.artifact_scope !== 'final'
      || artifact.runtime_status !== 'passed'
      || !this.hasText(artifact.final_artifact_hash)
    ) {
      return { ok: false, reasonCode: 'P1_RUNTIME_REVIEW_STALE_OR_UNADMITTED' };
    }
    if (input.pinnedHash && artifact.final_artifact_hash !== input.pinnedHash) {
      return { ok: false, reasonCode: 'P1_RUNTIME_REVIEW_STALE_OR_UNADMITTED' };
    }
    const rawDomainGateRequest = artifact.artifact_payload?.domain_gate_request;
    if (
      !rawDomainGateRequest
      || typeof rawDomainGateRequest !== 'object'
      || Array.isArray(rawDomainGateRequest)
    ) {
      return { ok: false, reasonCode: 'P1_RUNTIME_REVIEW_CONTENT_MISMATCH' };
    }
    let artifactCanonicalHash: string;
    try {
      artifactCanonicalHash = sha256Text(
        stableStringify(
          input.canonicalizeDomainGateRequest(rawDomainGateRequest as Record<string, unknown>),
        ),
      );
    } catch {
      return { ok: false, reasonCode: 'P1_RUNTIME_REVIEW_CONTENT_MISMATCH' };
    }
    if (artifactCanonicalHash !== input.expectedCanonicalHash) {
      return { ok: false, reasonCode: 'P1_RUNTIME_REVIEW_CONTENT_MISMATCH' };
    }
    if (artifact.execution_mode === 'mocked_llm' || artifact.run_mode === 'mock') {
      return { ok: false, reasonCode: 'P1_RUNTIME_REVIEW_FIXTURE_NOT_ALLOWED' };
    }
    const admissions = await this.runtimeAdmission!.listAdmissionRecords(input.projectId, {
      runtime_artifact_id: artifact.runtime_artifact_id,
      admission_scope: 'final',
    });
    const admitted = admissions.find((record) => (
      record.admission_status === 'admitted'
      && record.issue_codes.length === 0
      && record.slot_id === artifact.slot_id
      && record.runtime_artifact_id === artifact.runtime_artifact_id
      && record.runtime_artifact_hash === artifact.artifact_identity_hash
      && record.observed_source_hash_bundle_hash === artifact.source_hash_bundle_hash
      && record.expected_source_hash_bundle_hash === artifact.source_hash_bundle_hash
      && record.admitted_artifact_hash !== null
      && record.admitted_artifact_hash === artifact.final_artifact_hash
      && record.expected_final_artifact_hash === artifact.final_artifact_hash
    ));
    if (!admitted) {
      return { ok: false, reasonCode: 'P1_RUNTIME_REVIEW_STALE_OR_UNADMITTED' };
    }
    for (const { packetId, packetHash } of input.expectedPacketHashes) {
      const normalizedPacketHash = packetHash ? packetHash.trim().replace(/^sha256:/, '') : null;
      const matchingEntries = artifact.source_refs
        .map((ref, index) => ({ ref, index }))
        .filter(({ ref }) => (
          this.normalizedRefType(ref.ref_type) === 'resultinterpretationpacket'
          && ref.ref_id === packetId
        ));
      if (matchingEntries.length === 0) {
        return { ok: false, reasonCode: 'P1_RUNTIME_REVIEW_STALE_OR_UNADMITTED' };
      }
      if (normalizedPacketHash) {
        const allAgree = matchingEntries.every(({ ref, index }) => {
          const refVersionHash = ref.version_id ? ref.version_id.trim().replace(/^sha256:/, '') : null;
          const sourceHash = artifact.source_hashes[index]
            ? artifact.source_hashes[index]!.trim().replace(/^sha256:/, '')
            : null;
          return (
            sourceHash === normalizedPacketHash
            && (refVersionHash === null || refVersionHash === normalizedPacketHash)
          );
        });
        if (!allAgree) {
          return { ok: false, reasonCode: 'P1_RUNTIME_REVIEW_STALE_OR_UNADMITTED' };
        }
      }
    }
    for (const { claimId, claimHash } of input.expectedClaimHashes ?? []) {
      const normalizedClaimHash = claimHash.trim().replace(/^sha256:/, '');
      const matchingEntries = artifact.source_refs
        .map((ref, index) => ({ ref, index }))
        .filter(({ ref }) => (
          this.normalizedRefType(ref.ref_type) === 'claimcandidate'
          && ref.ref_id === claimId
        ));
      if (matchingEntries.length === 0) {
        return { ok: false, reasonCode: 'P1_RUNTIME_REVIEW_STALE_OR_UNADMITTED' };
      }
      const allAgree = matchingEntries.every(({ ref, index }) => {
        const refVersionHash = ref.version_id ? ref.version_id.trim().replace(/^sha256:/, '') : null;
        const sourceHash = artifact.source_hashes[index]
          ? artifact.source_hashes[index]!.trim().replace(/^sha256:/, '')
          : null;
        return (
          sourceHash === normalizedClaimHash
          && (refVersionHash === null || refVersionHash === normalizedClaimHash)
        );
      });
      if (!allAgree) {
        return { ok: false, reasonCode: 'P1_RUNTIME_REVIEW_STALE_OR_UNADMITTED' };
      }
    }
    return { ok: true };
  }

  private humanConfirmationCoversP1Override(
    record: HumanConfirmationRecord,
    targetId: string,
    expectedOverrideHash: string,
    titleCardId: string,
  ): boolean {
    return record.reviewed_sources.some(({ source_ref, source_hash }) => (
      this.normalizedRefType(source_ref.ref_type) === 'p1runtimereviewoverride'
      && source_ref.ref_id === targetId
      && (source_ref.title_card_id == null || source_ref.title_card_id === titleCardId)
      && source_hash === expectedOverrideHash
    ));
  }

  private async assertReadinessGateResult(
    implementationProjectId: string,
    request: CreateImplementationDossierRequest,
  ): Promise<void> {
    if (request.dossier_status !== 'ready_for_writing') {
      return;
    }
    const readinessGateResultId = request.readiness.readiness_gate_result_id;
    if (!this.hasText(readinessGateResultId)) {
      return;
    }
    await requirePassedTraceGateResult(
      this.traceRepository,
      implementationProjectId,
      readinessGateResultId,
      request.trace_manifest_id,
      'Ready ImplementationDossier readiness',
    );
  }

  private dossierConfirmationTarget(
    project: ImplementationProject,
    dossierId: string,
  ): TopicSelectionFunctionalRef {
    return this.ref('implementation_dossier', dossierId, project.title_card_id);
  }

  private riskyTargetsFromPacketViews(
    views: readonly ClosedInterpretationPacketView[],
  ): RiskyResultReviewTarget[] {
    return views
      .filter((view) => isRiskyResultReviewTarget({
        interpretation_gate_status: view.packet.interpretation_gate_status,
        scientific_disposition: view.closure.scientific_disposition,
      }))
      .map((view) => ({
        validation_cycle_id: view.packet.validation_cycle_id,
        result_interpretation_packet_id: view.packet.result_interpretation_packet_id,
        packet_content_hash: view.packet.packet_content_hash,
        closure_id: view.closure.closure_id,
        closure_snapshot_hash: view.closure.closure_snapshot_hash,
        interpretation_gate_status: view.packet.interpretation_gate_status,
        scientific_disposition: view.closure.scientific_disposition,
      }));
  }

  private async assertDossierRiskyResultConfirmation(
    project: ImplementationProject,
    request: CreateImplementationDossierRequest,
    views: readonly ClosedInterpretationPacketView[],
  ): Promise<HumanConfirmationRecord | null> {
    if (request.dossier_status !== 'ready_for_writing') {
      return null;
    }
    // P1 parity with fresh export: reject any negative/inconclusive closed cycle snapshot ref
    // that is not represented by a resolved closed ResultInterpretationPacket in this dossier.
    const coveredCycleIds = new Set(views.map((view) => view.packet.validation_cycle_id));
    for (const closureRef of request.closed_validation_cycle_snapshot_refs) {
      if (coveredCycleIds.has(closureRef.validation_cycle_id)) continue;
      const stored = await this.closedCycleSnapshotReader.findStoredClosureByCycle(
        closureRef.validation_cycle_id,
      );
      if (
        stored
        && (stored.closure.scientific_disposition === 'negative'
          || stored.closure.scientific_disposition === 'inconclusive')
      ) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'Ready ImplementationDossier cannot include a negative or inconclusive closed ValidationCycle snapshot without its closed ResultInterpretationPacket and bound dossier_export review.',
          {
            reason_code: 'RISKY_RESULT_HUMAN_CONFIRMATION_REQUIRED',
            dossier_id: request.dossier_id,
            validation_cycle_id: closureRef.validation_cycle_id,
            closure_id: stored.closure.closure_id,
          },
        );
      }
    }
    const riskyTargets = this.riskyTargetsFromPacketViews(views);
    if (riskyTargets.length === 0) {
      return null;
    }
    const confirmationRef = request.readiness.human_confirmation_ref;
    if (!confirmationRef || !this.hasText(confirmationRef.ref_id)) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Ready ImplementationDossier with risky, negative, or inconclusive results requires an active dossier_export HumanConfirmationRecord.',
        {
          reason_code: 'RISKY_RESULT_HUMAN_CONFIRMATION_REQUIRED',
          dossier_id: request.dossier_id,
          risky_packet_ids: riskyTargets.map((item) => item.result_interpretation_packet_id),
          risky_closure_ids: [...new Set(riskyTargets.map((item) => item.closure_id))],
        },
      );
    }
    const record = await requireActiveHumanConfirmation(
      this.confirmationRepository,
      project.implementation_project_id,
      confirmationRef.ref_id,
      'dossier_export',
      'Risky-result Ready ImplementationDossier',
      this.dossierConfirmationTarget(project, request.dossier_id),
    );
    if (record.confirmed_by_actor_type !== 'human') {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Risky-result Ready ImplementationDossier confirmation must be issued by a human actor.',
        {
          reason_code: 'RISKY_RESULT_HUMAN_CONFIRMATION_INVALID',
          confirmation_record_id: record.confirmation_record_id,
          confirmed_by_actor_type: record.confirmed_by_actor_type,
        },
      );
    }
    if (!humanConfirmationTargetsDossier(record, request.dossier_id, project.title_card_id)) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Risky-result Ready ImplementationDossier confirmation target_refs must match this dossier and title card.',
        {
          reason_code: 'RISKY_RESULT_HUMAN_CONFIRMATION_INVALID',
          confirmation_record_id: record.confirmation_record_id,
          dossier_id: request.dossier_id,
        },
      );
    }
    const coverage = humanConfirmationCoversRiskyResultSources(
      record,
      riskyTargets,
      project.title_card_id,
    );
    if (!coverage.covered) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Risky-result Ready ImplementationDossier confirmation reviewed_sources must cover every risky packet and closure hash.',
        {
          reason_code: 'RISKY_RESULT_HUMAN_CONFIRMATION_INVALID',
          confirmation_record_id: record.confirmation_record_id,
          missing_packet_ids: coverage.missing_packet_ids,
          missing_closure_ids: coverage.missing_closure_ids,
        },
      );
    }
    return record;
  }

  private async assertReadyDossierRiskyExportProof(
    project: ImplementationProject,
    dossier: ImplementationDossier,
  ): Promise<void> {
    if (dossier.source.result_interpretation_packet_refs.length === 0) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Fresh WritingEntryPacket export requires at least one frozen closed ResultInterpretationPacket.',
        {
          reason_code: 'RISKY_RESULT_SOURCE_UNRESOLVED',
          dossier_id: dossier.dossier_id,
        },
      );
    }
    const resolvedViews: ClosedInterpretationPacketView[] = [];
    for (const packetRef of dossier.source.result_interpretation_packet_refs) {
      const view = await this.closedPacketViewReader.findClosedInterpretationPacketView(
        project.implementation_project_id,
        packetRef.ref_id,
      );
      if (
        !view
        || !this.hasText(packetRef.version_id)
        || view.packet.packet_content_hash !== packetRef.version_id
        || view.packet.closure_id !== view.closure.closure_id
        || view.packet.closure_snapshot_hash !== view.closure.closure_snapshot_hash
      ) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'Fresh WritingEntryPacket export requires every frozen dossier ResultInterpretationPacket to carry a pinned hash resolving to its exact closed packet view.',
          {
            reason_code: 'RISKY_RESULT_SOURCE_UNRESOLVED',
            dossier_id: dossier.dossier_id,
            result_interpretation_packet_id: packetRef.ref_id,
            expected_packet_content_hash: packetRef.version_id ?? null,
          },
        );
      }
      resolvedViews.push(view);
    }
    const riskyTargets = this.riskyTargetsFromPacketViews(resolvedViews);
    const coveredClosureByCycle = new Map(
      resolvedViews.map((view) => [
        view.packet.validation_cycle_id,
        {
          closure_id: view.closure.closure_id,
          closure_snapshot_hash: view.closure.closure_snapshot_hash,
        },
      ]),
    );
    for (const closureRef of dossier.source.closed_validation_cycle_snapshot_refs ?? []) {
      const coveredClosure = coveredClosureByCycle.get(closureRef.validation_cycle_id);
      if (coveredClosure) {
        if (
          coveredClosure.closure_id !== closureRef.closure_id
          || coveredClosure.closure_snapshot_hash !== closureRef.closure_snapshot_hash
        ) {
          throw new AppError(
            409,
            'GATE_CONSTRAINT_FAILED',
            'Fresh WritingEntryPacket export requires every frozen closed ValidationCycle snapshot ref to match its resolved closed packet view closure.',
            {
              reason_code: 'RISKY_RESULT_SOURCE_UNRESOLVED',
              dossier_id: dossier.dossier_id,
              validation_cycle_id: closureRef.validation_cycle_id,
              closure_id: closureRef.closure_id,
            },
          );
        }
        continue;
      }
      const stored = await this.closedCycleSnapshotReader.findStoredClosureByCycle(
        closureRef.validation_cycle_id,
      );
      if (
        !stored
        || stored.implementation_project_id !== project.implementation_project_id
        || stored.closure.closure_id !== closureRef.closure_id
        || stored.closure.closure_snapshot_hash !== closureRef.closure_snapshot_hash
      ) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'Fresh WritingEntryPacket export requires every frozen closed ValidationCycle snapshot ref to resolve to its exact stored closure authority.',
          {
            reason_code: 'RISKY_RESULT_SOURCE_UNRESOLVED',
            dossier_id: dossier.dossier_id,
            validation_cycle_id: closureRef.validation_cycle_id,
            closure_id: closureRef.closure_id,
          },
        );
      }
      if (
        stored.closure.scientific_disposition === 'negative'
        || stored.closure.scientific_disposition === 'inconclusive'
      ) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'Fresh WritingEntryPacket export cannot proceed without resolved closed interpretation views for risky or negative cycles.',
          {
            reason_code: 'RISKY_RESULT_HUMAN_CONFIRMATION_REQUIRED',
            dossier_id: dossier.dossier_id,
            validation_cycle_id: closureRef.validation_cycle_id,
            closure_id: stored.closure.closure_id,
          },
        );
      }
    }
    if (riskyTargets.length === 0) {
      return;
    }
    const confirmationRef = dossier.readiness.human_confirmation_ref;
    if (!confirmationRef || !this.hasText(confirmationRef.ref_id)) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Fresh WritingEntryPacket export from a dossier with risky, negative, or inconclusive results requires a newly reviewed ready_for_writing dossier carrying a bound dossier_export HumanConfirmationRecord.',
        {
          reason_code: 'RISKY_RESULT_HUMAN_CONFIRMATION_REQUIRED',
          dossier_id: dossier.dossier_id,
          risky_packet_ids: riskyTargets.map((item) => item.result_interpretation_packet_id),
          risky_closure_ids: [...new Set(riskyTargets.map((item) => item.closure_id))],
        },
      );
    }
    const record = await this.confirmationRepository.findHumanConfirmationRecordById(
      project.implementation_project_id,
      confirmationRef.ref_id,
    );
    const coverage = record
      ? humanConfirmationCoversRiskyResultSources(record, riskyTargets, project.title_card_id)
      : { covered: false, missing_packet_ids: [], missing_closure_ids: [] };
    if (
      !record
      || record.status !== 'active'
      || record.confirmation_scope !== 'dossier_export'
      || record.confirmed_by_actor_type !== 'human'
      || !humanConfirmationTargetsDossier(record, dossier.dossier_id, project.title_card_id)
      || !humanConfirmationConsumedByDossier(record, dossier.dossier_id, project.title_card_id)
      || !coverage.covered
    ) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Fresh WritingEntryPacket export rejected because the dossier readiness HumanConfirmationRecord proof is invalid, inactive, or does not cover all risky sources.',
        {
          reason_code: 'RISKY_RESULT_HUMAN_CONFIRMATION_INVALID',
          dossier_id: dossier.dossier_id,
          confirmation_record_id: confirmationRef.ref_id,
          missing_packet_ids: coverage.missing_packet_ids,
          missing_closure_ids: coverage.missing_closure_ids,
        },
      );
    }
  }

  private assertClaimBoundary(
    request: CreateClaimCandidateRequest,
    resultPackets: ResultInterpretationPacket[],
  ): void {
    const strengthRank = { tentative: 0, moderate: 1, strong: 2 } as const;
    const ceilingViolation = resultPackets.find((packet) => (
      strengthRank[request.claim_strength]
        > strengthRank[packet.claim_implications.allowed_claim_ceiling]
    ));
    if (ceilingViolation) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Claim strength exceeds the accepted ResultAnalysis claim ceiling.',
        {
          result_interpretation_packet_id:
            ceilingViolation.result_interpretation_packet_id,
          allowed_claim_ceiling:
            ceilingViolation.claim_implications.allowed_claim_ceiling,
        },
      );
    }
    const forbidden = this.forbiddenOverclaimsFor(request, resultPackets);
    const normalizedStatement = this.normalizeText(request.claim_statement);
    const matched = forbidden.find((item) => {
      const normalized = this.normalizeText(item);
      return normalized.length > 0 && normalizedStatement.includes(normalized);
    });
    const highRiskMatched = matched ?? this.matchHighRiskOverclaim(normalizedStatement, forbidden);
    if (highRiskMatched) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'ClaimBoundaryGate blocks a claim statement that matches a forbidden overclaim.',
        { forbidden_overclaim: highRiskMatched },
      );
    }
  }

  private assertDossierGate(
    request: CreateImplementationDossierRequest,
    resultPackets: ResultInterpretationPacket[],
    claimCandidates: ClaimCandidate[],
    claimTracePackets: ClaimTracePacket[],
  ): void {
    if (request.dossier_status === 'parked_with_reopen_condition' && !this.hasText(request.reopen_condition)) {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Parked ImplementationDossier requires reopen_condition.');
    }
    if (request.dossier_status === 'abandoned_with_trace' && !this.hasText(request.abandon_reason)) {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Abandoned ImplementationDossier requires abandon_reason.');
    }
    if (request.dossier_status !== 'ready_for_writing') {
      return;
    }
    if (!this.hasText(request.readiness.readiness_gate_result_id)) {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Ready ImplementationDossier requires readiness_gate_result_id.');
    }
    if (request.readiness.blocker_refs.length > 0) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Ready ImplementationDossier cannot contain unresolved blocker_refs.',
      );
    }
    if (resultPackets.length === 0 || claimCandidates.length === 0) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Ready ImplementationDossier requires result packets and claim candidates.',
      );
    }
    this.assertReadyDossierClaimDisposition(request, claimCandidates);
    this.assertReadyDossierClaimCeiling(request, resultPackets, claimCandidates);
    this.assertReadyDossierOverclaimAccounting(request, resultPackets, claimCandidates);
    const tracePacketsById = new Map(claimTracePackets.map((packet) => [
      packet.claim_trace_packet_id,
      packet,
    ]));
    const invalidTracePacket = claimCandidates.find((candidate) => {
      if (!candidate.claim_trace_packet_id) return true;
      const packet = tracePacketsById.get(candidate.claim_trace_packet_id);
      return !packet
        || this.normalizedRefType(packet.claim_ref.ref_type) !== 'claimcandidate'
        || packet.claim_ref.ref_id !== candidate.claim_candidate_id;
    });
    if (invalidTracePacket) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Ready ImplementationDossier requires every included ClaimCandidate to have its exact ClaimTracePacket.',
      );
    }
  }

  private assertDossierClaimPacketLineage(
    resultPackets: ResultInterpretationPacket[],
    claimCandidates: ClaimCandidate[],
  ): void {
    const includedPacketHashes = new Map(resultPackets.map((packet) => [
      packet.result_interpretation_packet_id,
      packet.packet_content_hash ?? null,
    ]));
    const unboundCandidate = claimCandidates.find((candidate) => (
      candidate.result_interpretation_packet_refs.length === 0
      || candidate.result_interpretation_packet_refs.some((ref) => (
        this.normalizedRefType(ref.ref_type) !== 'resultinterpretationpacket'
        || !includedPacketHashes.has(ref.ref_id)
        || ref.version_id !== includedPacketHashes.get(ref.ref_id)
      ))
    ));
    if (unboundCandidate) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'ImplementationDossier ClaimCandidate lineage must be fully covered by its included closed Packets.',
        { claim_candidate_id: unboundCandidate.claim_candidate_id },
      );
    }
  }

  private assertReadyDossierClaimCeiling(
    request: CreateImplementationDossierRequest,
    resultPackets: ResultInterpretationPacket[],
    claimCandidates: ClaimCandidate[],
  ): void {
    const rank = { tentative: 0, moderate: 1, strong: 2 } as const;
    const packetViolation = resultPackets.find((packet) => (
      rank[request.claim_section.claim_ceiling]
      > rank[packet.claim_implications.allowed_claim_ceiling]
    ));
    if (packetViolation) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Ready ImplementationDossier claim ceiling exceeds an included closed Packet ceiling.',
        { result_interpretation_packet_id: packetViolation.result_interpretation_packet_id },
      );
    }
    const admittedIds = new Set(request.claim_section.admitted_claim_refs.map((ref) => ref.ref_id));
    const claimViolation = claimCandidates.find((candidate) => (
      admittedIds.has(candidate.claim_candidate_id)
      && rank[candidate.claim_strength] > rank[request.claim_section.claim_ceiling]
    ));
    if (claimViolation) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Ready ImplementationDossier claim ceiling is lower than an admitted ClaimCandidate strength.',
        { claim_candidate_id: claimViolation.claim_candidate_id },
      );
    }
  }

  private assertReadyDossierOverclaimAccounting(
    request: CreateImplementationDossierRequest,
    resultPackets: ResultInterpretationPacket[],
    claimCandidates: ClaimCandidate[],
  ): void {
    const observed = new Set(
      request.claim_section.forbidden_overclaims.map((item) => this.normalizeText(item)),
    );
    const required = [...new Set([
      ...resultPackets.flatMap((packet) => packet.claim_implications.forbidden_overclaims),
      ...claimCandidates.flatMap((candidate) => candidate.boundary.forbidden_overclaims),
    ].map((item) => this.normalizeText(item)).filter((item) => item.length > 0))];
    const missing = required.filter((item) => !observed.has(item));
    if (missing.length > 0) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Ready ImplementationDossier must preserve every Packet and ClaimCandidate forbidden overclaim.',
        { missing_forbidden_overclaims: missing },
      );
    }
  }

  private assertReadyDossierClaimDisposition(
    request: CreateImplementationDossierRequest,
    claimCandidates: ClaimCandidate[],
  ): void {
    if (request.claim_section.admitted_claim_refs.length === 0) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Ready ImplementationDossier requires at least one admitted claim ref.',
      );
    }
    const includedCandidateIds = new Set(claimCandidates.map((candidate) => candidate.claim_candidate_id));
    const admittedCandidateIds = this.assertClaimSectionRefsResolve(
      request.claim_section.admitted_claim_refs,
      includedCandidateIds,
      'admitted_claim_refs',
    );
    const rejectedCandidateIds = this.assertClaimSectionRefsResolve(
      request.claim_section.rejected_claim_refs,
      includedCandidateIds,
      'rejected_claim_refs',
    );
    const overlap = [...admittedCandidateIds].filter((id) => rejectedCandidateIds.has(id));
    if (overlap.length > 0) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Ready ImplementationDossier cannot admit and reject the same ClaimCandidate.',
        { claim_candidate_ids: overlap },
      );
    }
    const undisposed = [...includedCandidateIds].filter((id) =>
      !admittedCandidateIds.has(id) && !rejectedCandidateIds.has(id));
    if (undisposed.length > 0) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Ready ImplementationDossier must admit or reject every included ClaimCandidate.',
        { claim_candidate_ids: undisposed },
      );
    }
    const pendingAdmitted = claimCandidates.find((candidate) =>
      admittedCandidateIds.has(candidate.claim_candidate_id) && candidate.claim_status !== 'supported');
    if (pendingAdmitted) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Ready ImplementationDossier can only admit ClaimCandidate objects with supported trace-ready status.',
        {
          claim_candidate_id: pendingAdmitted.claim_candidate_id,
          claim_status: pendingAdmitted.claim_status,
        },
      );
    }
  }

  private assertClaimSectionRefsResolve(
    refs: TopicSelectionFunctionalRef[],
    includedCandidateIds: Set<string>,
    fieldName: string,
  ): Set<string> {
    const ids = new Set<string>();
    for (const ref of refs) {
      if (this.normalizedRefType(ref.ref_type) !== 'claimcandidate') {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          `Ready ImplementationDossier ${fieldName} must only contain ClaimCandidate refs.`,
          { ref_type: ref.ref_type, ref_id: ref.ref_id },
        );
      }
      if (!includedCandidateIds.has(ref.ref_id)) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          `Ready ImplementationDossier ${fieldName} must reference included ClaimCandidate objects.`,
          { claim_candidate_id: ref.ref_id },
        );
      }
      ids.add(ref.ref_id);
    }
    return ids;
  }

  private async requireResultPacket(
    implementationProjectId: string,
    resultInterpretationPacketId: string,
  ): Promise<ResultInterpretationPacket> {
    const packet = await this.resultClaimRepository.findResultInterpretationPacketById(
      implementationProjectId,
      resultInterpretationPacketId,
    );
    if (!packet) {
      throw new AppError(404, 'NOT_FOUND', `ResultInterpretationPacket ${resultInterpretationPacketId} not found.`);
    }
    return packet;
  }

  private async requireClosedResultPacketView(
    implementationProjectId: string,
    resultInterpretationPacketId: string,
  ): Promise<ClosedInterpretationPacketView> {
    const view = await this.closedPacketViewReader.findClosedInterpretationPacketView(
      implementationProjectId,
      resultInterpretationPacketId,
    );
    if (!view) {
      throw new AppError(
        404,
        'NOT_FOUND',
        `ResultInterpretationPacket ${resultInterpretationPacketId} not found.`,
      );
    }
    if (
      view.packet.closure_id !== view.closure.closure_id
      || view.packet.closure_snapshot_hash !== view.closure.closure_snapshot_hash
      || view.closure.accepted_proposal_id === null
      || view.closure.accepted_proposal_hash === null
      || view.accepted_proposal.validation_cycle_id !== view.packet.validation_cycle_id
      || view.accepted_proposal.claim_ceiling
        !== view.packet.claim_implications.allowed_claim_ceiling
    ) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'ResultInterpretationPacket does not resolve to an exact closed interpretation view.',
        { reason_code: CLOSED_INTERPRETATION_PACKET_REQUIRED_REASON_CODE },
      );
    }
    return view;
  }

  private assertDossierClosedPacketAccounting(
    request: CreateImplementationDossierRequest,
    views: ClosedInterpretationPacketView[],
  ): void {
    if (request.dossier_status !== 'ready_for_writing') return;
    const failedKeys = new Set(request.experiment_section.failed_run_refs.map((ref) => this.refKey(ref)));
    const inconclusiveKeys = new Set(
      request.experiment_section.inconclusive_run_refs.map((ref) => this.refKey(ref)),
    );
    const negativeKeys = new Set(
      request.experiment_section.negative_result_refs.map((ref) => this.refKey(ref)),
    );
    const staleKeys = new Set(
      request.experiment_section.excluded_stale_or_invalidated_evidence_refs
        .map((ref) => this.refKey(ref)),
    );
    const closureByCycle = new Map(request.closed_validation_cycle_snapshot_refs.map((ref) => [
      ref.validation_cycle_id,
      ref,
    ]));
    for (const view of views) {
      const closureRef = closureByCycle.get(view.packet.validation_cycle_id);
      if (
        !closureRef
        || closureRef.closure_id !== view.closure.closure_id
        || closureRef.closure_snapshot_hash !== view.closure.closure_snapshot_hash
      ) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'Ready ImplementationDossier must preserve every Packet exact Closure snapshot.',
        );
      }
      this.assertDossierRefCoverage(
        view.packet.source.failed_run_refs,
        failedKeys,
        'failed or cancelled evidence',
      );
      this.assertDossierRefCoverage(
        view.packet.source.inconclusive_run_refs,
        inconclusiveKeys,
        'inconclusive evidence',
      );
      this.assertDossierRefCoverage(
        view.packet.source.stale_or_invalidated_evidence_refs,
        staleKeys,
        'stale or invalidated evidence',
      );
      if (view.closure.scientific_disposition === 'negative') {
        const authority = view.closure.scientific_authority;
        if (!authority) {
          throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Negative Closure is missing scientific authority.');
        }
        const negativeRef = this.ref(
          'scientific_comparison_fact',
          authority.primary_comparison_fact_id,
          '',
          authority.primary_comparison_fact_hash,
        );
        if (!negativeKeys.has(this.refKey(negativeRef))) {
          throw new AppError(
            409,
            'GATE_CONSTRAINT_FAILED',
            'Ready ImplementationDossier must preserve the negative primary comparison fact.',
          );
        }
      }
    }
  }

  private assertDossierRefCoverage(
    requiredRefs: TopicSelectionFunctionalRef[],
    observedKeys: Set<string>,
    label: string,
  ): void {
    const missing = requiredRefs.filter((ref) => !observedKeys.has(this.refKey(ref)));
    if (missing.length > 0) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        `Ready ImplementationDossier must preserve all ${label}.`,
        { missing_refs: missing },
      );
    }
  }

  private async assertClosedCycleSnapshotRefs(
    implementationProjectId: string,
    request: CreateImplementationDossierRequest,
  ): Promise<void> {
    const refs = request.closed_validation_cycle_snapshot_refs;
    if (request.dossier_status === 'ready_for_writing' && refs.length === 0) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Ready ImplementationDossier requires at least one explicit closed ValidationCycle snapshot ref.',
      );
    }
    const cycleIds = new Set<string>();
    for (const ref of refs) {
      if (cycleIds.has(ref.validation_cycle_id)) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'ImplementationDossier closed ValidationCycle snapshot refs must be unique by validation_cycle_id.',
          { validation_cycle_id: ref.validation_cycle_id },
        );
      }
      cycleIds.add(ref.validation_cycle_id);
      const stored = await this.closedCycleSnapshotReader.findStoredClosureByCycle(
        ref.validation_cycle_id,
      );
      if (!stored) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'ImplementationDossier snapshot refs must resolve to closed ValidationCycle v2 authority.',
          { validation_cycle_id: ref.validation_cycle_id },
        );
      }
      if (stored.implementation_project_id !== implementationProjectId) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'ImplementationDossier closed ValidationCycle snapshot belongs to a different project.',
          { validation_cycle_id: ref.validation_cycle_id },
        );
      }
      if (stored.closure.closure_id !== ref.closure_id
        || stored.closure.closure_snapshot_hash !== ref.closure_snapshot_hash) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'ImplementationDossier closed ValidationCycle snapshot identity or hash does not match closure authority.',
          {
            validation_cycle_id: ref.validation_cycle_id,
            expected_closure_id: stored.closure.closure_id,
            expected_closure_snapshot_hash: stored.closure.closure_snapshot_hash,
          },
        );
      }
    }
  }

  private async requireClaimCandidate(
    implementationProjectId: string,
    claimCandidateId: string,
  ): Promise<ClaimCandidate> {
    const candidate = await this.resultClaimRepository.findClaimCandidateById(
      implementationProjectId,
      claimCandidateId,
    );
    if (!candidate) {
      throw new AppError(404, 'NOT_FOUND', `ClaimCandidate ${claimCandidateId} not found.`);
    }
    return candidate;
  }

  private async requireDossier(
    implementationProjectId: string,
    dossierId: string,
  ): Promise<ImplementationDossier> {
    const dossier = await this.resultClaimRepository.findImplementationDossierById(
      implementationProjectId,
      dossierId,
    );
    if (!dossier) {
      throw new AppError(404, 'NOT_FOUND', `ImplementationDossier ${dossierId} not found.`);
    }
    return dossier;
  }

  private async requireClaimTracePacket(
    implementationProjectId: string,
    claimTracePacketId: string,
  ): Promise<ClaimTracePacket> {
    const packets = await this.traceRepository.listClaimTracePackets(implementationProjectId);
    const packet = packets.find((item) => item.claim_trace_packet_id === claimTracePacketId);
    if (!packet) {
      throw new AppError(404, 'NOT_FOUND', `ClaimTracePacket ${claimTracePacketId} not found.`);
    }
    return packet;
  }

  private assertClaimTracePacketTargetsCandidate(
    packet: ClaimTracePacket,
    claimCandidateId: string,
  ): void {
    if (
      this.normalizedRefType(packet.claim_ref.ref_type) !== 'claimcandidate'
      || packet.claim_ref.ref_id !== claimCandidateId
    ) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'ClaimCandidate claim_trace_packet_id must point to a ClaimTracePacket for the same claim candidate.',
      );
    }
  }

  private buildDossierSource(
    project: ImplementationProject,
    resultPackets: ResultInterpretationPacket[],
    claimCandidates: ClaimCandidate[],
    claimTracePackets: ClaimTracePacket[],
    traceManifest: TraceManifest,
    closedCycleSnapshotRefs: ClosedValidationCycleSnapshotRef[],
  ): ImplementationDossierSourceBundle {
    return {
      result_interpretation_packet_refs: resultPackets.map((packet) =>
        this.ref(
          'result_interpretation_packet',
          packet.result_interpretation_packet_id,
          project.title_card_id,
          packet.packet_content_hash ?? null,
        )),
      claim_candidate_refs: claimCandidates.map((candidate) =>
        this.ref('claim_candidate', candidate.claim_candidate_id, project.title_card_id, candidate.trace_manifest_id)),
      claim_trace_packet_refs: claimTracePackets.map((packet) =>
        this.ref('claim_trace_packet', packet.claim_trace_packet_id, project.title_card_id, packet.trace_manifest_id)),
      run_evidence_refs: this.dedupeRefs(resultPackets.flatMap((packet) => packet.source.run_evidence_refs)),
      validation_cycle_refs: this.dedupeRefs(closedCycleSnapshotRefs.map((closedRef) =>
        this.ref('validation_cycle', closedRef.validation_cycle_id, project.title_card_id))),
      trace_manifest_refs: this.dedupeRefs([
        this.traceManifestRef(project, traceManifest),
        ...resultPackets.map((packet) => packet.trace_manifest_ref),
        ...claimCandidates.map((candidate) => candidate.trace_manifest_ref),
        ...claimTracePackets.map((packet) => packet.trace_manifest_ref),
      ]),
      closed_validation_cycle_snapshot_refs: structuredClone(closedCycleSnapshotRefs),
    };
  }

  private traceManifestRef(
    project: ImplementationProject,
    manifest: TraceManifest,
  ): TopicSelectionFunctionalRef {
    return this.ref('trace_manifest', manifest.trace_manifest_id, project.title_card_id);
  }

  private ref(
    refType: string,
    refId: string,
    titleCardId: string,
    versionId: string | null = null,
  ): TopicSelectionFunctionalRef {
    return {
      ref_type: refType,
      ref_id: refId,
      title_card_id: titleCardId,
      version_id: versionId,
    };
  }

  private forbiddenOverclaimsFor(
    request: CreateClaimCandidateRequest,
    resultPackets: ResultInterpretationPacket[],
  ): string[] {
    return [
      ...resultPackets.flatMap((packet) => packet.claim_implications.forbidden_overclaims),
      ...request.boundary.forbidden_overclaims,
    ];
  }

  private matchHighRiskOverclaim(normalizedStatement: string, forbidden: string[]): string | null {
    const statementHasHighRiskTerm = HIGH_RISK_OVERCLAIM_STATEMENT_PATTERNS.some((pattern) =>
      pattern.test(normalizedStatement));
    if (!statementHasHighRiskTerm) {
      return null;
    }
    return forbidden.find((item) => {
      const normalized = this.normalizeText(item);
      return HIGH_RISK_OVERCLAIM_TERMS.some((term) => normalized.includes(term));
    }) ?? null;
  }

  private dedupeRefs(refs: TopicSelectionFunctionalRef[]): TopicSelectionFunctionalRef[] {
    const seen = new Set<string>();
    const deduped: TopicSelectionFunctionalRef[] = [];
    for (const ref of refs) {
      const key = this.refKey(ref);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      deduped.push(ref);
    }
    return deduped;
  }

  private refKey(ref: TopicSelectionFunctionalRef): string {
    return `${this.normalizedRefType(ref.ref_type)}:${ref.ref_id}:${ref.version_id ?? ''}`;
  }

  private normalizedRefType(refType: string): string {
    // S2-C C4: converged from the looser [_-]-only strip onto the repo-wide
    // [^a-z0-9] semantics (single source in paper-implementation-runtime-utils).
    return normalizedPaperImplementationRefType(refType);
  }

  private normalizeText(value: string): string {
    return value.toLowerCase().replace(/\s+/g, ' ').trim();
  }

  private hashStable(value: unknown): string {
    return crypto
      .createHash('sha256')
      .update(JSON.stringify(this.sortForHash(value)))
      .digest('hex');
  }

  private sortForHash(value: unknown): unknown {
    if (Array.isArray(value)) {
      return value.map((item) => this.sortForHash(item));
    }
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([key, item]) => [key, this.sortForHash(item)]),
      );
    }
    return value;
  }

  private hasText(value: string | null | undefined): value is string {
    return typeof value === 'string' && value.trim().length > 0;
  }
}
