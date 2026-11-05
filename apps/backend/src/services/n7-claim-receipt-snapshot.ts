import { Ajv } from 'ajv';
import {
  claimCandidateSchema, type ClaimCandidate,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import { AppError } from '../errors/app-error.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';

const validate = new Ajv({ strict: false }).compile<ClaimCandidate>(claimCandidateSchema);

/** Pins a historical owner result. The reference never authorizes a new action. */
export function pinN7ClaimReceiptSnapshot(candidate: ClaimCandidate): ClaimCandidate {
  const { obligation_receipt_ref: _ref, ...body } = candidate;
  const snapshot = { ...body, policy_version_id: body.policy_version_id ?? null,
    claim_trace_packet_ref: body.claim_trace_packet_ref ?? null, claim_trace_packet_id: body.claim_trace_packet_id ?? null };
  return { ...snapshot, obligation_receipt_ref: {
    ref_type: 'n7_claim_obligation_receipt', ref_id: candidate.claim_candidate_id,
    title_card_id: candidate.trace_manifest_ref.title_card_id ?? null,
    version_id: sha256Text(stableStringify(snapshot)),
  } };
}

/** Only newly stored snapshots are checked; legacy Claims are never backfilled. */
export function assertN7ClaimReceiptSnapshot(value: unknown): asserts value is ClaimCandidate {
  if (!validate(value)) throw invalidSnapshot();
  const receipts = value.obligation_receipts;
  if (receipts?.length !== 1 || !value.obligation_receipt_ref
    || receipts.some((receipt) => receipt.category !== 'D7' || receipt.action !== 'claim_expansion'
      || receipt.owner !== 'claim_boundary' || receipt.status !== 'accepted' || !receipt.source
      || receipt.target_ref.ref_type !== 'claim_candidate' || receipt.target_ref.ref_id !== value.claim_candidate_id
      || !receipt.target_ref.version_id || receipt.checked_at !== value.created_at)
    || stableStringify(value.obligation_receipt_ref)
      !== stableStringify(pinN7ClaimReceiptSnapshot(value).obligation_receipt_ref)) throw invalidSnapshot();
}

function invalidSnapshot() {
  return new AppError(409, 'GATE_CONSTRAINT_FAILED', 'The stored N7 claim receipt snapshot is invalid or drifted.',
    { reason_code: 'N7_RECEIPT_SNAPSHOT_INVALID' });
}
