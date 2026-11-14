import { Ajv } from 'ajv';
import {
  N7_NATIVE_DEFERRED_FIELDS, N7_DEFERRED_ACTION_POLICIES, n7NativeDeferredSourceSchema, n7DeferredMappingSchema,
  type N7NativeDeferredSource, type N7DeferredCatalogue, type N7DeferredMapping, type N7DeferredMappingReview,
  type N7DeferredAction,
} from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';
import type { TopicSelectionFunctionalRef } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import { AppError } from '../errors/app-error.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';
import { validateN7QuestionReviewBinding } from './n7-question-review-binding.js';

const ajv = new Ajv({ strict: false });
const validSource = ajv.compile<N7NativeDeferredSource>(n7NativeDeferredSourceSchema);
const validMapping = ajv.compile<N7DeferredMapping>(n7DeferredMappingSchema);

/** A derived catalogue: preserve every occurrence and exact text, without classifying it. */
export function createN7DeferredCatalogue(value: unknown): N7DeferredCatalogue {
  if (!validSource(value)) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Frozen native N7 items are unavailable.',
    { reason_code: 'N7_DEFERRED_SOURCE_INVALID' });
  const questionReview = value.schema_version === 'n7_native_deferred_source@v2'
    ? validateN7QuestionReviewBinding(value.question_review, { contract_ref: value.contract,
      confirmed_snapshot_hash: value.confirmed_snapshot_hash, deferred: value.deferred }) : null;
  const identity = { source: { contract: { ...value.contract }, confirmed_snapshot_hash: value.confirmed_snapshot_hash },
    promotion_snapshot_hash: value.promotion_snapshot_hash, answerability_plan_id: value.answerability_plan_id,
    ...(questionReview ? { question_review: questionReview } : {}) };
  const items = N7_NATIVE_DEFERRED_FIELDS.flatMap((source_field) => value.deferred[source_field].map((text, source_index) => ({
    item_id: `n7-item:${sha256Text(stableStringify({ ...identity, source_field, source_index, text }))}`,
    source_field, source_index, text,
  })));
  const schemaVersion: N7DeferredCatalogue['schema_version'] = questionReview ? 'n7_deferred_catalogue@v2' : 'n7_deferred_catalogue@v1';
  const body = { schema_version: schemaVersion, ...identity, items };
  return { ...body, catalogue_hash: sha256Text(stableStringify(body)) };
}

function refIdentity(ref: TopicSelectionFunctionalRef) {
  return { ref_type: ref.ref_type, ref_id: ref.ref_id, version_id: ref.version_id ?? null, title_card_id: ref.title_card_id ?? null };
}

/** Structural mapping review only. The existing action owner still requires exact Human freeze and evidence. */
export function reviewN7DeferredMapping(catalogue: N7DeferredCatalogue, mapping: unknown, action: N7DeferredAction,
  target: TopicSelectionFunctionalRef, mode: 'preview' | 'release'): N7DeferredMappingReview {
  const due: N7DeferredMappingReview['due_obligations'] = [];
  const result = (status: N7DeferredMappingReview['status'], reason_code: string, unresolved_item_ids: string[] = []) => ({
    catalogue_hash: catalogue.catalogue_hash, status, reason_code, unresolved_item_ids, due_obligations: due,
  });
  const pending = (reason: string, ids: string[]) => result(mode === 'preview' ? 'pending' : 'blocked', reason, ids);
  if (!['n7_deferred_catalogue@v1', 'n7_deferred_catalogue@v2'].includes(catalogue.schema_version)
    || (catalogue.schema_version === 'n7_deferred_catalogue@v2') !== Boolean(catalogue.question_review)) {
    return result('blocked', 'N7_DEFERRED_SOURCE_INVALID');
  }
  if (catalogue.schema_version === 'n7_deferred_catalogue@v2') {
    const { catalogue_hash, ...body } = catalogue;
    if (sha256Text(stableStringify(body)) !== catalogue_hash) return result('blocked', 'N7_DEFERRED_MAPPING_SOURCE_DRIFT');
    const deferred: Record<'open_dependencies' | 'known_gaps' | 'dependency_risks', string[]> = {
      open_dependencies: [], known_gaps: [], dependency_risks: [],
    };
    for (const item of catalogue.items) {
      if (item.source_field === 'early_check_obligations') continue;
      if (item.source_index !== deferred[item.source_field].length) return result('blocked', 'N7_DEFERRED_SOURCE_INVALID');
      deferred[item.source_field].push(item.text);
    }
    try { validateN7QuestionReviewBinding(catalogue.question_review, { contract_ref: catalogue.source.contract,
      confirmed_snapshot_hash: catalogue.source.confirmed_snapshot_hash, deferred }); }
    catch (error) {
      if (!(error instanceof AppError)) throw error;
      return result('blocked', 'N7_DEFERRED_SOURCE_INVALID');
    }
  }
  const complete = () => catalogue.question_review?.release_status === 'pairing_pending'
    ? pending('N7_V2_PAIRING_PENDING', []) : result('complete', 'N7_DEFERRED_MAPPING_COMPLETE');
  if (mapping === undefined && !catalogue.items.length) return complete();
  if (mapping === undefined) return pending('N7_DEFERRED_MAPPING_REQUIRED', catalogue.items.map((item) => item.item_id));
  if (!validMapping(mapping)) return result('blocked', 'N7_DEFERRED_MAPPING_INVALID');
  if (mapping.catalogue_hash !== catalogue.catalogue_hash) return result('blocked', 'N7_DEFERRED_MAPPING_SOURCE_DRIFT');
  const itemsById = new Map(catalogue.items.map((item) => [item.item_id, item]));
  const mapped = new Set<string>();
  const unresolved: string[] = [];
  const originalIntents = new Map(catalogue.question_review?.review_payload.deferred_item_reviews.map(item =>
    [`${item.source_field}:${item.source_index}`, item]) ?? []);
  for (const entry of mapping.entries) {
    const item = itemsById.get(entry.item_id);
    if (!item) return result('blocked', 'N7_DEFERRED_MAPPING_FOREIGN_ITEM');
    if (mapped.has(entry.item_id)) return result('blocked', 'N7_DEFERRED_MAPPING_DUPLICATE_ITEM');
    mapped.add(entry.item_id);
    if (entry.disposition === 'unresolved') unresolved.push(entry.item_id);
    const intent = originalIntents.get(`${item.source_field}:${item.source_index}`);
    if (intent?.disposition === 'deferred_spec' && entry.disposition !== 'unresolved'
      && (entry.disposition !== 'deferred_spec' || intent.bindings.some(required =>
        !entry.bindings.some(binding => binding.category === required.category && binding.action === required.action)))) {
      return result('blocked', 'N7_DEFERRED_INTENT_CHANGED');
    }
    if (entry.disposition !== 'deferred_spec') continue;
    const bindingIds = new Set<string>();
    for (const binding of entry.bindings) {
      const policy = N7_DEFERRED_ACTION_POLICIES[binding.action];
      if (!(policy.categories as readonly string[]).includes(binding.category)) return result('blocked', 'N7_DEFERRED_MAPPING_ACTION_MISMATCH');
      const scope = refIdentity(binding.target_ref);
      const obligation_id = `n7-obligation:${sha256Text(stableStringify({ item_id: entry.item_id,
        category: binding.category, action: binding.action, scope }))}`;
      if (bindingIds.has(obligation_id)) return result('blocked', 'N7_DEFERRED_MAPPING_DUPLICATE_BINDING');
      bindingIds.add(obligation_id);
      if (binding.action !== action) continue;
      if (stableStringify(scope) !== stableStringify(refIdentity(target))) return result('blocked', 'N7_DEFERRED_MAPPING_SCOPE_DRIFT');
      due.push({ ...binding, item_id: entry.item_id, obligation_id, owner: policy.owner, deadline: policy.deadline });
    }
  }
  unresolved.push(...catalogue.items.filter((item) => !mapped.has(item.item_id)).map((item) => item.item_id));
  if (unresolved.length) return pending('N7_DEFERRED_MAPPING_INCOMPLETE', unresolved);
  return complete();
}
