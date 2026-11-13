import { topicSelectionFunctionalRefSchema, type TopicSelectionFunctionalRef } from './topic-selection-control-plane-contracts.js';
import { n7ReceiptSourceSchema, type N7ReceiptSource } from './n7-receipt-source-contracts.js';

export const N7_NATIVE_DEFERRED_FIELDS = ['open_dependencies', 'known_gaps', 'dependency_risks', 'early_check_obligations'] as const;
export type N7NativeDeferredField = typeof N7_NATIVE_DEFERRED_FIELDS[number];
export interface N7NativeDeferredSource extends N7ReceiptSource {
  promotion_snapshot_hash: string;
  answerability_plan_id: string;
  deferred: Record<N7NativeDeferredField, string[]>;
}
export interface N7QueueNativeSource extends N7NativeDeferredSource {
  preparation_id: string;
  preparation_source_hash: string;
}
export interface N7QueueDeferredReview {
  mapping: N7DeferredMapping;
  confirmation_record_id: string;
}
export interface N7QueueNativeSnapshot {
  source: N7QueueNativeSource;
  review: N7QueueDeferredReview;
  authorization_ref: TopicSelectionFunctionalRef;
  reviewed_hash: string;
}

// Fixed consumer duties remain mandatory regardless of the Human's text classification.
export const N7_DEFERRED_ACTION_POLICIES = {
  queue_execution: { owner: 'execution_intake', deadline: 'before_queue_execution', categories: ['D1', 'D2', 'D3', 'D4'] },
  offline_measurement: { owner: 'managed_offline_measurement', deadline: 'before_offline_measurement', categories: ['D2', 'D3', 'D4'] },
  confirmation_data: { owner: 'managed_confirmation_access', deadline: 'before_confirmation_data_access', categories: ['D2', 'D3', 'D5', 'D6'] },
  confirmation_result: { owner: 'managed_confirmation_access', deadline: 'before_confirmation_result_access', categories: ['D3', 'D5', 'D6'] },
  confirmation_result_adoption: { owner: 'managed_confirmation_access', deadline: 'before_confirmation_result_adoption', categories: ['D3', 'D5', 'D6'] },
  claim_expansion: { owner: 'claim_boundary', deadline: 'before_claim_expansion', categories: ['D7'] },
} as const;
export type N7DeferredAction = keyof typeof N7_DEFERRED_ACTION_POLICIES;
export type N7DeferredCategory = typeof N7_DEFERRED_ACTION_POLICIES[N7DeferredAction]['categories'][number];

export interface N7DeferredCatalogue {
  schema_version: 'n7_deferred_catalogue@v1';
  source: N7ReceiptSource;
  promotion_snapshot_hash: string;
  answerability_plan_id: string;
  items: Array<{ item_id: string; source_field: N7NativeDeferredField; source_index: number; text: string }>;
  catalogue_hash: string;
}
interface N7DeferredBindingScope {
  category: N7DeferredCategory;
  action: N7DeferredAction;
  target_ref: TopicSelectionFunctionalRef;
}
export type N7DeferredBinding = N7DeferredBindingScope & (
  | { required_evidence: Array<{ path: string; sha256: string }>; required_evidence_refs?: never }
  | { required_evidence_refs: TopicSelectionFunctionalRef[]; required_evidence?: never }
);
export type N7DeferredMappingEntry = { item_id: string; rationale: string } & (
  { disposition: 'deferred_spec'; bindings: N7DeferredBinding[] }
  | { disposition: 'research_unknown' | 'unresolved' }
);
export interface N7DeferredMapping {
  schema_version: 'n7_deferred_mapping@v1';
  catalogue_hash: string;
  entries: N7DeferredMappingEntry[];
}
export interface N7DeferredMappingReview {
  catalogue_hash: string;
  status: 'complete' | 'pending' | 'blocked';
  reason_code: string;
  unresolved_item_ids: string[];
  due_obligations: Array<N7DeferredBinding & { item_id: string; obligation_id: string; owner: string; deadline: string }>;
}

const text = { type: 'string', minLength: 1, pattern: '\\S' } as const;
export const n7NativeDeferredSourceSchema = {
  type: 'object', required: ['contract', 'confirmed_snapshot_hash', 'promotion_snapshot_hash', 'answerability_plan_id', 'deferred'],
  properties: {
    ...n7ReceiptSourceSchema.properties, promotion_snapshot_hash: text, answerability_plan_id: text,
    deferred: { type: 'object', additionalProperties: false, required: [...N7_NATIVE_DEFERRED_FIELDS],
      properties: Object.fromEntries(N7_NATIVE_DEFERRED_FIELDS.map((field) => [field, { type: 'array', items: text }])) },
  },
} as const;
const bindingSchema = {
  type: 'object', additionalProperties: false, required: ['category', 'action', 'target_ref'],
  oneOf: [{ type: 'object', required: ['required_evidence'] }, { type: 'object', required: ['required_evidence_refs'] }],
  properties: {
    category: { enum: ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'] },
    action: { enum: Object.keys(N7_DEFERRED_ACTION_POLICIES) }, target_ref: topicSelectionFunctionalRefSchema,
    required_evidence: { type: 'array', minItems: 1, items: {
      type: 'object', additionalProperties: false, required: ['path', 'sha256'],
      properties: { path: text, sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' } },
    } },
    required_evidence_refs: { type: 'array', minItems: 1, items: topicSelectionFunctionalRefSchema },
  },
} as const;
const entryProperties = { item_id: text, rationale: text } as const;
export const n7DeferredMappingSchema = {
  type: 'object', additionalProperties: false, required: ['schema_version', 'catalogue_hash', 'entries'],
  properties: {
    schema_version: { const: 'n7_deferred_mapping@v1' }, catalogue_hash: text,
    entries: { type: 'array', items: {
      type: 'object', additionalProperties: false, required: ['item_id', 'rationale', 'disposition'],
      properties: { ...entryProperties, disposition: { enum: ['deferred_spec', 'research_unknown', 'unresolved'] },
        bindings: { type: 'array', minItems: 1, items: bindingSchema } },
      oneOf: [
        { type: 'object', properties: { disposition: { const: 'deferred_spec' } }, required: ['bindings'] },
        { type: 'object', properties: { disposition: { enum: ['research_unknown', 'unresolved'] } }, not: { type: 'object', required: ['bindings'] } },
      ],
    } },
  },
} as const;

export const n7QueueNativeSourceSchema = {
  ...n7NativeDeferredSourceSchema,
  required: [...n7NativeDeferredSourceSchema.required, 'preparation_id', 'preparation_source_hash'],
  properties: { ...n7NativeDeferredSourceSchema.properties, preparation_id: text, preparation_source_hash: text },
} as const;
export const n7QueueDeferredReviewSchema = {
  type: 'object', additionalProperties: false, required: ['mapping', 'confirmation_record_id'],
  properties: { mapping: n7DeferredMappingSchema, confirmation_record_id: text },
} as const;
export const n7QueueNativeSnapshotSchema = {
  type: 'object', additionalProperties: false, required: ['source', 'review', 'authorization_ref', 'reviewed_hash'],
  properties: { source: n7QueueNativeSourceSchema, review: n7QueueDeferredReviewSchema,
    authorization_ref: topicSelectionFunctionalRefSchema, reviewed_hash: text },
} as const;
