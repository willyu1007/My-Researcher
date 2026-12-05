import { Ajv } from 'ajv';
import { n7QueueReceiptSnapshotSchema, type N7ReceiptSource, type N7QueueReceiptSnapshot,
  type N7ActionObligationReceipt } from '@paper-engineering-assistant/shared/research-lifecycle/n7-action-receipt-contracts';
import type { TopicSelectionFunctionalRef } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import { serverHashExperimentFoundationExecutionAttemptEventV2 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import {
  ExperimentFoundationExecutionV2ConstraintError,
  type ExperimentFoundationExecutionAttemptV2Record,
  type ExperimentFoundationExecutionV2Repository,
  type ExperimentFoundationExecutionV2StartOutcome,
  type ExperimentFoundationRealProviderExecutionV2Prerequisite,
} from '../repositories/experiment-foundation-execution-v2.repository.js';
import { AppError } from '../errors/app-error.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';
import { n7QueueNativeSourceSchema, type N7QueueNativeSource, type N7QueueNativeSnapshot } from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';
import type { ExperimentFoundationExecutionAuthorizationV2 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-authorization-v2-contracts';
import { createN7DeferredCatalogue, reviewN7DeferredMapping } from './n7-deferred-obligation-service.js';

type Outcome = ExperimentFoundationExecutionV2StartOutcome<ExperimentFoundationRealProviderExecutionV2Prerequisite>;
type QueueFacts = Pick<Outcome, 'prerequisite' | 'payloads' | 'attempts'>;
const validate = new Ajv({ strict: false }).compile<N7QueueReceiptSnapshot>(n7QueueReceiptSnapshotSchema);
const validateSource = new Ajv({ strict: false }).compile<N7QueueNativeSource>(n7QueueNativeSourceSchema);

export function readN7QueueNativeSource(value: unknown): N7QueueNativeSource {
  if (!validateSource(value)) throw new AppError(422, 'GATE_CONSTRAINT_FAILED', 'Frozen queue preparation source is missing.',
    { reason_code: 'N7_DEFERRED_SOURCE_INVALID' });
  const base = { contract: value.contract, confirmed_snapshot_hash: value.confirmed_snapshot_hash,
    promotion_snapshot_hash: value.promotion_snapshot_hash, answerability_plan_id: value.answerability_plan_id,
    deferred: value.deferred, preparation_id: value.preparation_id, preparation_source_hash: value.preparation_source_hash };
  return structuredClone(value.schema_version === 'n7_native_deferred_source@v2'
    ? { ...base, schema_version: value.schema_version, question_review: value.question_review } : base);
}

export function n7QueueAuthorizationRef(authorization: ExperimentFoundationExecutionAuthorizationV2) {
  return { ref_type: 'execution_authorization', ref_id: authorization.authorization_id,
    version_id: sha256Text(stableStringify(authorization)) };
}

/** Human freezes this exact request; reservation success remains the queue transaction's responsibility. */
export function hashN7QueueReview(run: QueueFacts['prerequisite']['run'], businessKey: string,
  native: Omit<N7QueueNativeSnapshot, 'reviewed_hash'>): string {
  return sha256Text(stableStringify({ schema_version: 'n7_queue_review@v1', run_id: run.run_id,
    run_manifest_hash: run.run_manifest_hash, business_idempotency_key: businessKey,
    catalogue_hash: createN7DeferredCatalogue(native.source).catalogue_hash,
    preparation_id: native.source.preparation_id, preparation_source_hash: native.source.preparation_source_hash,
    mapping: native.review.mapping, authorization_ref: native.authorization_ref }));
}

/** This snapshot is committed only together with the attempts and budget reservations. */
export function createN7QueueReceiptSnapshot(facts: QueueFacts, source: N7ReceiptSource,
  businessKey: string, checkedAt: string, native?: N7QueueNativeSnapshot): N7QueueReceiptSnapshot {
  const run = facts.prerequisite.run;
  const catalogue = native ? createN7DeferredCatalogue(native.source) : null;
  const mapped = catalogue && native ? reviewN7DeferredMapping(catalogue, native.review.mapping, 'queue_execution',
    { ref_type: 'experiment_run', ref_id: run.run_id, version_id: run.run_manifest_hash }, 'release') : null;
  if (native && (mapped?.status !== 'complete' || hashN7QueueReview(run, businessKey, native) !== native.reviewed_hash
    || stableStringify(source) !== stableStringify(catalogue!.source))) throw invalidSnapshot();
  const common = { checked_at: checkedAt, next_action: null, source, owner: 'execution_intake' as const,
    action: 'queue_execution' as const, target_ref: { ref_type: 'experiment_run', ref_id: run.run_id,
      version_id: run.run_manifest_hash }, status: 'accepted' as const };
  const id = (category: string) => `n7:queue_execution:${encodeURIComponent(run.run_id)}:${category}`;
  const receipts: N7ActionObligationReceipt[] = [{
    ...common, obligation_id: id('D1'), category: 'D1', reason_code: 'N7_D1_EXECUTION_TUPLE_VERIFIED',
    evidence_refs: [{ ref_type: 'work_order_revision', ref_id: run.external_pi_work_order_revision_id,
      version_id: run.external_pi_work_order_revision_hash },
    ...facts.payloads.map((payload) => ({ ref_type: 'provider_payload', ref_id: payload.id, version_id: payload.payload_hash }))],
  }, {
    ...common, obligation_id: id('D3'), category: 'D3', reason_code: 'N7_D3_QUEUE_RESERVATIONS_VERIFIED',
    evidence_refs: facts.attempts.map((attempt) => ({ ref_type: 'execution_attempt', ref_id: attempt.id,
      version_id: attempt.workflow_request_hash })),
  }];
  if (native && catalogue && mapped) {
    for (const category of ['D2', 'D4'] as const) {
      if (mapped.due_obligations.some((item) => item.category === category)) receipts.push({
        ...common, obligation_id: id(category), category, reason_code: 'N7_NATIVE_QUEUE_EVIDENCE_VERIFIED', evidence_refs: [],
      });
    }
    for (const receipt of receipts) {
      receipt.native_catalogue_hash = catalogue.catalogue_hash;
      const due = mapped.due_obligations.filter((item) => item.category === receipt.category);
      receipt.native_obligation_ids = due.map((item) => item.obligation_id);
      receipt.evidence_refs.push(...due.flatMap((item) => item.required_evidence_refs ?? []),
        { ref_type: 'human_confirmation_record', ref_id: native.review.confirmation_record_id, version_id: native.reviewed_hash });
    }
  }
  return pin({ schema_version: 'n7_queue_receipt_snapshot@v1', run_id: run.run_id,
    run_manifest_hash: run.run_manifest_hash, business_idempotency_key: businessKey, receipts,
    ...(native ? { native_review: native } : {}) });
}

function pin(body: Omit<N7QueueReceiptSnapshot, 'receipt_ref'>): N7QueueReceiptSnapshot {
  return { ...body, receipt_ref: { ref_type: 'n7_queue_obligation_receipt', ref_id: body.run_id,
    version_id: sha256Text(stableStringify(body)) } };
}

/** Read the original event-bound acceptance; never resolve a new source or re-reserve a budget. */
export function readN7QueueReceiptSnapshot(outcome: Outcome, businessKey: string): N7QueueReceiptSnapshot | null {
  const anchors = outcome.events.filter((event) => Object.hasOwn(event.event_snapshot, 'n7_queue_receipt'));
  if (!anchors.length) return null;
  if (anchors.length !== 1) throw invalidSnapshot();
  const event = anchors[0]!;
  const snapshot: unknown = event.event_snapshot.n7_queue_receipt;
  if (!validate(snapshot)) throw invalidSnapshot();
  const source = snapshot.receipts[0]?.source;
  if (!source || event.event_type !== 'created' || event.event_sequence !== 1
    || !outcome.attempts.some((attempt) => attempt.id === event.execution_attempt_id)
    || outcome.attempts.some((attempt) => attempt.workflow_business_key !== businessKey)) throw invalidSnapshot();
  const expected = createN7QueueReceiptSnapshot(outcome, source, businessKey, event.occurred_at, snapshot.native_review);
  const { receipt_ref, ...body } = snapshot;
  const normalized = (receipts: N7ActionObligationReceipt[]) => receipts.map((receipt) => ({ ...receipt,
    evidence_refs: [...receipt.evidence_refs].sort((a, b) => stableStringify(a).localeCompare(stableStringify(b))) }));
  const eventHash = serverHashExperimentFoundationExecutionAttemptEventV2({
    execution_attempt_id: event.execution_attempt_id, event_sequence: event.event_sequence, event_type: event.event_type,
    prior_state: event.prior_state, next_state: event.next_state, provider_command_id: event.provider_command_id,
    payload_hash: event.payload_hash, external_job_ref: event.external_job_ref, external_job_ref_hash: event.external_job_ref_hash,
    event_snapshot: event.event_snapshot, occurred_at: event.occurred_at,
  });
  if (snapshot.run_id !== expected.run_id || snapshot.run_manifest_hash !== expected.run_manifest_hash
    || snapshot.business_idempotency_key !== businessKey
    || stableStringify(normalized(snapshot.receipts)) !== stableStringify(normalized(expected.receipts))
    || stableStringify(receipt_ref) !== stableStringify(pin(body).receipt_ref) || event.event_hash !== eventHash) {
    throw invalidSnapshot();
  }
  return structuredClone(snapshot);
}

function invalidSnapshot() {
  return new AppError(409, 'GATE_CONSTRAINT_FAILED', 'The stored N7 queue receipt snapshot is invalid or drifted.',
    { reason_code: 'N7_RECEIPT_SNAPSHOT_INVALID' });
}

export interface VerifiedN7QueueObligationReceiptSummary {
  business_idempotency_key: string;
  receipt_ref: TopicSelectionFunctionalRef;
  obligation_count: number;
  categories: Array<'D1' | 'D2' | 'D3' | 'D4' | 'D7'>;
  confirmed_by_record_id: string | null;
}

export type RunN7QueueReceiptReader = Pick<
  ExperimentFoundationExecutionV2Repository,
  'listRunAttempts' | 'findRealProviderExecutionStart'
>;

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * Verifies and resolves stored `n7_queue_obligation_receipt` snapshots across each distinct
 * contributing real-provider launch (`workflow_business_key`) for a Run. Preserves multiple
 * verified receipts when cells on the same Run were launched/retried under distinct business keys,
 * and fails closed if any stored snapshot fails hash/content verification.
 */
export async function resolveVerifiedRunN7QueueReceipts(
  runId: string,
  executionRepo: RunN7QueueReceiptReader,
  options: { contributingAttemptIds?: readonly string[] } = {},
): Promise<VerifiedN7QueueObligationReceiptSummary[]> {
  const attempts = await executionRepo.listRunAttempts(runId);
  const realAttempts = attempts.filter((attempt) => attempt.execution_mode === 'real_provider');
  if (realAttempts.length === 0) return [];

  let contributingAttempts: ExperimentFoundationExecutionAttemptV2Record[];
  if (options.contributingAttemptIds) {
    const allowedIds = new Set(options.contributingAttemptIds);
    contributingAttempts = realAttempts.filter((attempt) => allowedIds.has(attempt.id));
  } else {
    const latestByCellId = new Map<string, ExperimentFoundationExecutionAttemptV2Record>();
    for (const attempt of realAttempts) {
      const existing = latestByCellId.get(attempt.run_cell_id);
      if (
        !existing
        || attempt.attempt_sequence > existing.attempt_sequence
        || (attempt.attempt_sequence === existing.attempt_sequence
          && compareText(attempt.id, existing.id) > 0)
      ) {
        latestByCellId.set(attempt.run_cell_id, attempt);
      }
    }
    contributingAttempts = [...latestByCellId.values()];
  }

  const businessKeys = [...new Set(
    contributingAttempts
      .map((attempt) => attempt.workflow_business_key)
      .filter((key): key is string => typeof key === 'string' && key.trim().length > 0),
  )].sort(compareText);

  const verified: VerifiedN7QueueObligationReceiptSummary[] = [];
  for (const businessKey of businessKeys) {
    let outcome: Outcome | null;
    try {
      outcome = await executionRepo.findRealProviderExecutionStart(runId, businessKey);
    } catch (error) {
      if (error instanceof ExperimentFoundationExecutionV2ConstraintError) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          `Cannot reconstruct contributing real-provider launch "${businessKey}" to verify its N7 queue obligation receipt: ${error.message}`,
          {
            reason_code: 'N7_RECEIPT_SNAPSHOT_INVALID',
            source_reason_code: error.reasonCode,
            run_id: runId,
            business_idempotency_key: businessKey,
          },
        );
      }
      throw error;
    }
    if (!outcome) continue;
    const snapshot = readN7QueueReceiptSnapshot(outcome, businessKey);
    if (!snapshot) continue;
    const categories = [...new Set(snapshot.receipts.map((item) => item.category))].sort(
      compareText,
    ) as Array<'D1' | 'D2' | 'D3' | 'D4' | 'D7'>;
    verified.push({
      business_idempotency_key: snapshot.business_idempotency_key,
      receipt_ref: structuredClone(snapshot.receipt_ref),
      obligation_count: snapshot.receipts.length,
      categories,
      confirmed_by_record_id: snapshot.native_review?.review.confirmation_record_id ?? null,
    });
  }

  return verified;
}
