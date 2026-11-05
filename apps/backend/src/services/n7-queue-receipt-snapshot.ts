import { Ajv } from 'ajv';
import { n7QueueReceiptSnapshotSchema, type N7ReceiptSource, type N7QueueReceiptSnapshot,
  type N7ActionObligationReceipt } from '@paper-engineering-assistant/shared/research-lifecycle/n7-action-receipt-contracts';
import { serverHashExperimentFoundationExecutionAttemptEventV2 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import type { ExperimentFoundationExecutionV2StartOutcome,
  ExperimentFoundationRealProviderExecutionV2Prerequisite } from '../repositories/experiment-foundation-execution-v2.repository.js';
import { AppError } from '../errors/app-error.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';

type Outcome = ExperimentFoundationExecutionV2StartOutcome<ExperimentFoundationRealProviderExecutionV2Prerequisite>;
type QueueFacts = Pick<Outcome, 'prerequisite' | 'payloads' | 'attempts'>;
const validate = new Ajv({ strict: false }).compile<N7QueueReceiptSnapshot>(n7QueueReceiptSnapshotSchema);

/** This snapshot is committed only together with the attempts and budget reservations. */
export function createN7QueueReceiptSnapshot(facts: QueueFacts, source: N7ReceiptSource,
  businessKey: string, checkedAt: string): N7QueueReceiptSnapshot {
  const run = facts.prerequisite.run;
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
  return pin({ schema_version: 'n7_queue_receipt_snapshot@v1', run_id: run.run_id,
    run_manifest_hash: run.run_manifest_hash, business_idempotency_key: businessKey, receipts });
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
  const expected = createN7QueueReceiptSnapshot(outcome, source, businessKey, event.occurred_at);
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
