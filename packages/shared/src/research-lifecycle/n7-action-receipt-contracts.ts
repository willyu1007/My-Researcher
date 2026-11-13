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
  native_catalogue_hash?: string;
  native_obligation_ids?: string[];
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
  dependencies: { native_catalogue_hash: ['native_obligation_ids'], native_obligation_ids: ['native_catalogue_hash'] },
  required: ['obligation_id', 'checked_at', 'next_action', 'source', 'category', 'owner', 'action', 'target_ref', 'status', 'reason_code', 'evidence_refs'],
  properties: {
    native_catalogue_hash: { type: 'string', minLength: 1 },
    native_obligation_ids: { type: 'array', items: { type: 'string', minLength: 1 } },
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

export interface N7ManagedObligationReceipt {
  native_catalogue_hash?: string;
  native_obligation_ids?: string[];
  obligation_id: string | null;
  policy: 'n7-confirmation-adoption@v1' | 'n7-offline-measurement@v1' | 'n7-confirmation-release@v1';
  category: 'D2' | 'D3' | 'D4' | 'D5' | 'D6';
  source: N7ReceiptSource | null;
  owner: 'managed_offline_measurement' | 'managed_confirmation_access';
  action: 'offline_measurement' | 'confirmation_data' | 'confirmation_result' | 'confirmation_result_adoption';
  mode: 'preview' | 'release';
  partition_id: string;
  protocol_id: string;
  protocol_hash: string;
  preparation_source_hash: string | null;
  checked_at: string;
  evidence_sha256: string | null;
  next_action: string | null;
  status: 'accepted' | 'pending' | 'blocked';
  reason_code: string;
}

const text = { type: 'string', minLength: 1 } as const;
const nullableText = { anyOf: [text, { type: 'null' }] } as const;
export const n7ManagedObligationReceiptSchema = {
  type: 'object', additionalProperties: false,
  dependencies: { native_catalogue_hash: ['native_obligation_ids'], native_obligation_ids: ['native_catalogue_hash'] },
  required: ['obligation_id', 'policy', 'category', 'source', 'owner', 'action', 'mode', 'partition_id',
    'protocol_id', 'protocol_hash', 'preparation_source_hash', 'checked_at', 'evidence_sha256', 'next_action', 'status', 'reason_code'],
  properties: {
    native_catalogue_hash: text, native_obligation_ids: { type: 'array', items: text },
    obligation_id: nullableText,
    policy: { enum: ['n7-confirmation-adoption@v1', 'n7-offline-measurement@v1', 'n7-confirmation-release@v1'] },
    category: { enum: ['D2', 'D3', 'D4', 'D5', 'D6'] }, source: { anyOf: [n7ReceiptSourceSchema, { type: 'null' }] },
    owner: { enum: ['managed_offline_measurement', 'managed_confirmation_access'] },
    action: { enum: ['offline_measurement', 'confirmation_data', 'confirmation_result', 'confirmation_result_adoption'] },
    mode: { enum: ['preview', 'release'] }, partition_id: text, protocol_id: text, protocol_hash: text,
    preparation_source_hash: nullableText, checked_at: text, evidence_sha256: nullableText, next_action: nullableText,
    status: { enum: ['accepted', 'pending', 'blocked'] }, reason_code: text,
  },
} as const;

export interface N7ManagedReceiptSnapshot {
  schema_version: 'n7_managed_receipt_snapshot@v1';
  preparation_id: string;
  targets: Array<{ path: string; sha256: string }>;
  receipts: N7ManagedObligationReceipt[];
  receipt_ref: TopicSelectionFunctionalRef;
}

export const n7ManagedReceiptSnapshotSchema = {
  type: 'object', additionalProperties: false, required: ['schema_version', 'preparation_id', 'targets', 'receipts', 'receipt_ref'],
  properties: {
    schema_version: { const: 'n7_managed_receipt_snapshot@v1' }, preparation_id: text,
    targets: { type: 'array', minItems: 1, items: {
      type: 'object', additionalProperties: false, required: ['path', 'sha256'],
      properties: { path: text, sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' } },
    } },
    receipts: { type: 'array', minItems: 1, items: n7ManagedObligationReceiptSchema },
    receipt_ref: topicSelectionFunctionalRefSchema,
  },
} as const;

export interface N7QueueReceiptSnapshot {
  schema_version: 'n7_queue_receipt_snapshot@v1';
  run_id: string;
  run_manifest_hash: string;
  business_idempotency_key: string;
  receipts: N7ActionObligationReceipt[];
  receipt_ref: TopicSelectionFunctionalRef;
}

export const n7QueueReceiptSnapshotSchema = {
  type: 'object', additionalProperties: false,
  required: ['schema_version', 'run_id', 'run_manifest_hash', 'business_idempotency_key', 'receipts', 'receipt_ref'],
  properties: {
    schema_version: { const: 'n7_queue_receipt_snapshot@v1' }, run_id: text, run_manifest_hash: text,
    business_idempotency_key: text, receipts: { type: 'array', minItems: 2, maxItems: 2, items: n7ActionObligationReceiptSchema },
    receipt_ref: topicSelectionFunctionalRefSchema,
  },
} as const;
