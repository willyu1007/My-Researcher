import { Ajv } from 'ajv';
import {
  N7_NATIVE_DEFERRED_FIELDS, N7_DEFERRED_ACTION_POLICIES, n7NativeDeferredSourceSchema, n7DeferredMappingSchema,
  type N7NativeDeferredSource, type N7DeferredCatalogue, type N7DeferredMapping, type N7DeferredMappingReview,
  type N7DeferredAction,
} from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';
import type { TopicSelectionFunctionalRef } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import { AppError } from '../errors/app-error.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';

const ajv = new Ajv({ strict: false });
const validSource = ajv.compile<N7NativeDeferredSource>(n7NativeDeferredSourceSchema);
const validMapping = ajv.compile<N7DeferredMapping>(n7DeferredMappingSchema);

/** A derived catalogue: preserve every occurrence and exact text, without classifying it. */
export function createN7DeferredCatalogue(value: unknown): N7DeferredCatalogue {
  if (!validSource(value)) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Frozen native N7 items are unavailable.',
    { reason_code: 'N7_DEFERRED_SOURCE_INVALID' });
  const identity = { source: { contract: { ...value.contract }, confirmed_snapshot_hash: value.confirmed_snapshot_hash },
    promotion_snapshot_hash: value.promotion_snapshot_hash, answerability_plan_id: value.answerability_plan_id };
  const items = N7_NATIVE_DEFERRED_FIELDS.flatMap((source_field) => value.deferred[source_field].map((text, source_index) => ({
    item_id: `n7-item:${sha256Text(stableStringify({ ...identity, source_field, source_index, text }))}`,
    source_field, source_index, text,
  })));
  const body = { schema_version: 'n7_deferred_catalogue@v1' as const, ...identity, items };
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
  if (mapping === undefined && !catalogue.items.length) return result('complete', 'N7_DEFERRED_MAPPING_COMPLETE');
  if (mapping === undefined) return pending('N7_DEFERRED_MAPPING_REQUIRED', catalogue.items.map((item) => item.item_id));
  if (!validMapping(mapping)) return result('blocked', 'N7_DEFERRED_MAPPING_INVALID');
  if (mapping.catalogue_hash !== catalogue.catalogue_hash) return result('blocked', 'N7_DEFERRED_MAPPING_SOURCE_DRIFT');
  const ids = new Set(catalogue.items.map((item) => item.item_id));
  const mapped = new Set<string>();
  const unresolved: string[] = [];
  for (const entry of mapping.entries) {
    if (!ids.has(entry.item_id)) return result('blocked', 'N7_DEFERRED_MAPPING_FOREIGN_ITEM');
    if (mapped.has(entry.item_id)) return result('blocked', 'N7_DEFERRED_MAPPING_DUPLICATE_ITEM');
    mapped.add(entry.item_id);
    if (entry.disposition === 'unresolved') unresolved.push(entry.item_id);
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
  return result('complete', 'N7_DEFERRED_MAPPING_COMPLETE');
}
