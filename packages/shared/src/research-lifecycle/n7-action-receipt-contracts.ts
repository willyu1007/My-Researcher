import {
  topicSelectionFunctionalRefSchema, type TopicSelectionFunctionalRef,
} from './topic-selection-control-plane-contracts.js';

export interface N7ReceiptSource {
  contract: { ref_id: string; version_id: string };
  confirmed_snapshot_hash: string;
}

/** Compare owner-issued receipts to the frozen question; matching does not authorize another action. */
export function matchesN7ReceiptSource(actual: N7ReceiptSource | null | undefined, expected: N7ReceiptSource): boolean {
  return actual?.contract.ref_id === expected.contract.ref_id
    && actual.contract.version_id === expected.contract.version_id
    && actual.confirmed_snapshot_hash === expected.confirmed_snapshot_hash;
}

export const n7ReceiptSourceSchema = {
  type: 'object', additionalProperties: false,
  required: ['contract', 'confirmed_snapshot_hash'],
  properties: {
    contract: {
      type: 'object', additionalProperties: false, required: ['ref_id', 'version_id'],
      properties: { ref_id: { type: 'string', minLength: 1 }, version_id: { type: 'string', minLength: 1 } },
    },
    confirmed_snapshot_hash: { type: 'string', minLength: 1 },
  },
} as const;

export interface N7ActionObligationReceipt {
  obligation_id: string;
  checked_at: string;
  next_action: string | null;
  source: N7ReceiptSource | null;
  category: 'D1' | 'D3' | 'D7';
  owner: 'execution_intake' | 'claim_boundary';
  action: 'queue_execution' | 'claim_expansion';
  target_ref: TopicSelectionFunctionalRef;
  status: 'accepted' | 'blocked';
  reason_code: string;
  evidence_refs: TopicSelectionFunctionalRef[];
}

export const n7ActionObligationReceiptSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['obligation_id', 'checked_at', 'next_action', 'source', 'category', 'owner', 'action', 'target_ref', 'status', 'reason_code', 'evidence_refs'],
  properties: {
    obligation_id: { type: 'string', minLength: 1 },
    checked_at: { type: 'string', minLength: 1 },
    next_action: { type: ['string', 'null'] },
    source: { anyOf: [n7ReceiptSourceSchema, { type: 'null' }] },
    category: { enum: ['D1', 'D3', 'D7'] },
    owner: { enum: ['execution_intake', 'claim_boundary'] },
    action: { enum: ['queue_execution', 'claim_expansion'] },
    target_ref: topicSelectionFunctionalRefSchema,
    status: { enum: ['accepted', 'blocked'] },
    reason_code: { type: 'string', minLength: 1 },
    evidence_refs: { type: 'array', items: topicSelectionFunctionalRefSchema },
  },
} as const;
