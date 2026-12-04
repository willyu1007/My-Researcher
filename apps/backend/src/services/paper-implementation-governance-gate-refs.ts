import type {
  HumanConfirmationRecord,
  PaperImplementationHumanConfirmationScope,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-human-confirmation-contracts';
import type {
  TraceGateResult,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-trace-contracts';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';

import { AppError } from '../errors/app-error.js';
import { normalizedPaperImplementationRefType } from './paper-implementation-runtime-utils.js';
import type {
  PaperImplementationHumanConfirmationRepository,
} from '../repositories/paper-implementation-human-confirmation.repository.js';
import type {
  PaperImplementationTraceRepository,
} from '../repositories/paper-implementation-trace.repository.js';

/**
 * Shared governance-gate validators (S1-W5).
 *
 * A HumanConfirmationRecord is a single-use authorization bound to explicit
 * targets: gates must verify the record exists, is active, carries the
 * expected scope, has not been consumed yet, and that its target_refs cover
 * the object being authorized. Consumption happens once per record, before
 * the authoritative write (consume-before-write).
 */

function normalizedRefType(refType: string): string {
  return normalizedPaperImplementationRefType(refType);
}

function refCovered(
  targetRefs: TopicSelectionFunctionalRef[],
  ref: TopicSelectionFunctionalRef,
): boolean {
  const wantedType = normalizedRefType(ref.ref_type);
  return targetRefs.some((candidate) =>
    normalizedRefType(candidate.ref_type) === wantedType && candidate.ref_id === ref.ref_id);
}

function asRefArray(
  refs: TopicSelectionFunctionalRef | TopicSelectionFunctionalRef[],
): TopicSelectionFunctionalRef[] {
  return Array.isArray(refs) ? refs : [refs];
}

/**
 * Validates that `confirmationRecordId` resolves to an active, unconsumed
 * HumanConfirmationRecord of `expectedScope` whose target_refs cover every
 * ref in `targetRefs` (ref_type is compared normalized, ref_id exactly).
 */
export async function requireActiveHumanConfirmation(
  confirmationRepository: PaperImplementationHumanConfirmationRepository,
  implementationProjectId: string,
  confirmationRecordId: string,
  expectedScope: PaperImplementationHumanConfirmationScope,
  gateLabel: string,
  targetRefs: TopicSelectionFunctionalRef | TopicSelectionFunctionalRef[],
): Promise<HumanConfirmationRecord> {
  const record = await confirmationRepository.findHumanConfirmationRecordById(
    implementationProjectId,
    confirmationRecordId,
  );
  if (!record) {
    throw new AppError(
      409,
      'GATE_CONSTRAINT_FAILED',
      `${gateLabel} confirmation_ref must resolve to an existing HumanConfirmationRecord.`,
      { confirmation_record_id: confirmationRecordId },
    );
  }
  if (record.status !== 'active') {
    throw new AppError(
      409,
      'GATE_CONSTRAINT_FAILED',
      `${gateLabel} human confirmation must be active.`,
      { confirmation_record_id: record.confirmation_record_id, status: record.status },
    );
  }
  if (record.confirmation_scope !== expectedScope) {
    throw new AppError(
      409,
      'GATE_CONSTRAINT_FAILED',
      `${gateLabel} human confirmation must carry scope ${expectedScope}.`,
      { confirmation_record_id: record.confirmation_record_id, scope: record.confirmation_scope },
    );
  }
  if (record.consumed_at) {
    throw new AppError(
      409,
      'GATE_CONSTRAINT_FAILED',
      `${gateLabel} human confirmation has already been consumed and cannot authorize another decision.`,
      {
        confirmation_record_id: record.confirmation_record_id,
        consumed_at: record.consumed_at,
        consumed_by_ref: record.consumed_by_ref ?? null,
      },
    );
  }
  const uncovered = asRefArray(targetRefs).find((ref) => !refCovered(record.target_refs, ref));
  if (uncovered) {
    throw new AppError(
      409,
      'GATE_CONSTRAINT_FAILED',
      `${gateLabel} human confirmation target_refs must cover the authorized object ${uncovered.ref_type}:${uncovered.ref_id}.`,
      {
        confirmation_record_id: record.confirmation_record_id,
        missing_target_ref: { ref_type: uncovered.ref_type, ref_id: uncovered.ref_id },
        record_target_refs: record.target_refs,
      },
    );
  }
  return record;
}

/**
 * Re-validates the confirmation and atomically marks it consumed by
 * `consumedByRef`. Call this after all other gate validations have passed and
 * immediately BEFORE the authoritative write (consume-before-write): if the
 * write then fails, the confirmation is burnt — an acceptable, human-visible
 * loss (a new record can be issued) — whereas consuming after the write could
 * leave a persisted authoritative object whose operation reports 409 when a
 * concurrent consumer wins the race. A racing second consumer fails here with
 * 409 VERSION_CONFLICT before it can write.
 */
export async function consumeHumanConfirmation(
  confirmationRepository: PaperImplementationHumanConfirmationRepository,
  implementationProjectId: string,
  confirmationRecordId: string,
  expectedScope: PaperImplementationHumanConfirmationScope,
  gateLabel: string,
  targetRefs: TopicSelectionFunctionalRef | TopicSelectionFunctionalRef[],
  consumedByRef: TopicSelectionFunctionalRef,
  consumedAt: string,
): Promise<HumanConfirmationRecord> {
  await requireActiveHumanConfirmation(
    confirmationRepository,
    implementationProjectId,
    confirmationRecordId,
    expectedScope,
    gateLabel,
    targetRefs,
  );
  return confirmationRepository.consumeHumanConfirmationRecord(
    implementationProjectId,
    confirmationRecordId,
    {
      consumed_at: consumedAt,
      consumed_by_ref: consumedByRef,
    },
  );
}

/**
 * Validates that `gateResultId` resolves to a persisted TraceGateResult that
 * passed and targets `expectedTraceManifestId`.
 */
export async function requirePassedTraceGateResult(
  traceRepository: PaperImplementationTraceRepository,
  implementationProjectId: string,
  gateResultId: string,
  expectedTraceManifestId: string | null,
  gateLabel: string,
): Promise<TraceGateResult> {
  const gateResult = await traceRepository.findTraceGateResultById(
    implementationProjectId,
    gateResultId,
  );
  if (!gateResult) {
    throw new AppError(
      409,
      'GATE_CONSTRAINT_FAILED',
      `${gateLabel} gate result must resolve to a persisted TraceGateResult.`,
      { gate_result_id: gateResultId },
    );
  }
  if (gateResult.gate_status !== 'passed') {
    throw new AppError(
      409,
      'GATE_CONSTRAINT_FAILED',
      `${gateLabel} requires a passed gate result.`,
      { gate_result_id: gateResult.gate_result_id, gate_status: gateResult.gate_status },
    );
  }
  if (expectedTraceManifestId && gateResult.trace_manifest_id !== expectedTraceManifestId) {
    throw new AppError(
      409,
      'GATE_CONSTRAINT_FAILED',
      `${gateLabel} gate result must target the expected trace manifest.`,
      {
        gate_result_id: gateResult.gate_result_id,
        gate_trace_manifest_id: gateResult.trace_manifest_id,
        expected_trace_manifest_id: expectedTraceManifestId,
      },
    );
  }
  return gateResult;
}

export interface RiskyResultReviewTarget {
  validation_cycle_id: string;
  result_interpretation_packet_id: string;
  packet_content_hash: string;
  closure_id: string;
  closure_snapshot_hash: string;
  interpretation_gate_status: string;
  scientific_disposition: string | null;
}

/**
 * Option A risky-result predicate: any closed packet whose interpretation gate
 * passed_with_risk or whose closed cycle has negative or inconclusive scientific
 * disposition requires bound Human confirmation before ready dossier admission.
 */
export function isRiskyResultReviewTarget(input: {
  interpretation_gate_status: string;
  scientific_disposition: string | null | undefined;
}): boolean {
  return input.interpretation_gate_status === 'passed_with_risk'
    || input.scientific_disposition === 'negative'
    || input.scientific_disposition === 'inconclusive';
}

export function humanConfirmationTargetsDossier(
  record: HumanConfirmationRecord,
  dossierId: string,
  titleCardId?: string | null,
): boolean {
  return record.target_refs.some((candidate) => (
    normalizedRefType(candidate.ref_type) === 'implementationdossier'
    && candidate.ref_id === dossierId
    && (candidate.title_card_id == null || !titleCardId || candidate.title_card_id === titleCardId)
  ));
}

export function humanConfirmationConsumedByDossier(
  record: HumanConfirmationRecord,
  dossierId: string,
  titleCardId?: string | null,
): boolean {
  const consumedBy = record.consumed_by_ref;
  return Boolean(
    record.consumed_at
    && consumedBy
    && normalizedRefType(consumedBy.ref_type) === 'implementationdossier'
    && consumedBy.ref_id === dossierId
    && (consumedBy.title_card_id == null || !titleCardId || consumedBy.title_card_id === titleCardId),
  );
}

/**
 * Verifies that a HumanConfirmationRecord's reviewed_sources cover every risky
 * packet's exact content hash and every risky cycle closure's exact snapshot hash.
 */
export function humanConfirmationCoversRiskyResultSources(
  record: HumanConfirmationRecord,
  riskyTargets: readonly RiskyResultReviewTarget[],
  titleCardId?: string | null,
): { covered: boolean; missing_packet_ids: string[]; missing_closure_ids: string[] } {
  const hasReviewedSource = (
    allowedRefTypes: readonly string[],
    refId: string,
    expectedHash: string,
  ): boolean => record.reviewed_sources.some(({ source_ref, source_hash }) => (
    allowedRefTypes.includes(normalizedRefType(source_ref.ref_type))
    && source_ref.ref_id === refId
    && (source_ref.title_card_id == null || !titleCardId || source_ref.title_card_id === titleCardId)
    && source_hash === expectedHash
  ));

  const missingPacketIds: string[] = [];
  const missingClosureIds: string[] = [];
  const seenPackets = new Set<string>();
  const seenClosures = new Set<string>();

  for (const target of riskyTargets) {
    if (!seenPackets.has(target.result_interpretation_packet_id)) {
      seenPackets.add(target.result_interpretation_packet_id);
      if (!hasReviewedSource(
        ['resultinterpretationpacket'],
        target.result_interpretation_packet_id,
        target.packet_content_hash,
      )) {
        missingPacketIds.push(target.result_interpretation_packet_id);
      }
    }
    if (!seenClosures.has(target.closure_id)) {
      seenClosures.add(target.closure_id);
      if (!hasReviewedSource(
        ['validationcycleclosure', 'validationcycleclosurev2'],
        target.closure_id,
        target.closure_snapshot_hash,
      )) {
        missingClosureIds.push(target.closure_id);
      }
    }
  }

  return {
    covered: missingPacketIds.length === 0 && missingClosureIds.length === 0,
    missing_packet_ids: missingPacketIds,
    missing_closure_ids: missingClosureIds,
  };
}
