import assert from 'node:assert/strict';
import test from 'node:test';
import type { N7DeferredMapping, N7DeferredMappingEntry } from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';
import { createN7DeferredCatalogue, reviewN7DeferredMapping } from './n7-deferred-obligation-service.js';
import { n7QuestionReviewV2Fixture } from './test-fixtures/n7-question-review-v2.fixture.js';
import { resolvePreparationN7Source } from '../repositories/prisma/experiment-preparation-n7-source.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';

const source = { contract: { ref_id: 'question', version_id: 'v2' }, confirmed_snapshot_hash: 'frozen',
  promotion_snapshot_hash: 'promotion', answerability_plan_id: 'plan',
  deferred: { open_dependencies: ['same text', 'same text'], known_gaps: ['same text'],
    dependency_risks: [], early_check_obligations: [] } };
const target = { ref_type: 'n7_access_partition', ref_id: 'batch' };
const evidence = [{ path: '/review.json', sha256: 'a'.repeat(64) }];

for (const releaseStatus of ['pairing_pending', 'action_review_required'] as const) {
test(`v2 catalogue binds the original review and prevents downstream intent downgrades (${releaseStatus})`, () => {
  const f = n7QuestionReviewV2Fixture(releaseStatus);
  const native = resolvePreparationN7Source(f.intake, f.promotion, f.checkpoint, f.decision, f.frozen);
  const catalogue = createN7DeferredCatalogue(native);
  assert.equal(catalogue.schema_version, 'n7_deferred_catalogue@v2');
  assert.deepEqual(catalogue.question_review, f.binding);
  const erased: N7DeferredMapping = { schema_version: 'n7_deferred_mapping@v1', catalogue_hash: catalogue.catalogue_hash,
    entries: catalogue.items.map(item => ({ item_id: item.item_id, disposition: 'research_unknown', rationale: 'Downgrade all duties.' })) };
  assert.equal(reviewN7DeferredMapping(catalogue, erased, 'offline_measurement', target, 'release').reason_code,
    'N7_DEFERRED_INTENT_CHANGED');
  assert.throws(() => createN7DeferredCatalogue({ ...native, question_review: undefined }), /unavailable/u);
  const complete: N7DeferredMapping = { ...erased, entries: catalogue.items.map<N7DeferredMappingEntry>(item => {
    const intent = f.binding.review_payload.deferred_item_reviews.find(entry =>
      entry.source_field === item.source_field && entry.source_index === item.source_index);
    if (intent?.disposition === 'research_unknown') return { item_id: item.item_id, disposition: 'research_unknown', rationale: intent.rationale };
    return { item_id: item.item_id, disposition: 'deferred_spec', rationale: 'Preserve the original requirement.',
      bindings: (intent?.disposition === 'deferred_spec' ? intent.bindings : [{ category: 'D5' as const, action: 'confirmation_data' as const }])
        .map(binding => ({ category: binding.category, action: binding.action,
          target_ref: binding.action === 'offline_measurement' ? target : { ref_type: 'future_action', ref_id: binding.action },
          required_evidence: evidence })) };
  }) };
  assert.equal(reviewN7DeferredMapping(catalogue, complete, 'offline_measurement', target, 'preview').status,
    releaseStatus === 'pairing_pending' ? 'pending' : 'complete');
  const blocked = reviewN7DeferredMapping(catalogue, complete, 'offline_measurement', target, 'release');
  assert.equal(blocked.status, releaseStatus === 'pairing_pending' ? 'blocked' : 'complete');
  assert.equal(blocked.reason_code, releaseStatus === 'pairing_pending' ? 'N7_V2_PAIRING_PENDING' : 'N7_DEFERRED_MAPPING_COMPLETE');
  assert.equal(blocked.due_obligations.length, 1);
  assert.equal(blocked.due_obligations[0]?.category, 'D2');
  const changed = structuredClone(catalogue); changed.question_review!.review_payload.review_notes.push('Changed source.');
  assert.equal(reviewN7DeferredMapping(changed, complete, 'offline_measurement', target, 'release').reason_code,
    'N7_DEFERRED_MAPPING_SOURCE_DRIFT');
  Object.assign(changed.question_review!, { release_status: 'unknown-release' });
  const { catalogue_hash: _old, ...body } = changed;
  changed.catalogue_hash = sha256Text(stableStringify(body));
  assert.equal(reviewN7DeferredMapping(changed, undefined, 'offline_measurement', target, 'release').reason_code,
    'N7_DEFERRED_SOURCE_INVALID');
});
}

test('native catalogue preserves occurrences and frozen identity without changing the source', () => {
  const original = structuredClone(source);
  const catalogue = createN7DeferredCatalogue(source);
  assert.deepEqual(source, original);
  assert.deepEqual(catalogue, createN7DeferredCatalogue(structuredClone(source)));
  assert.deepEqual(catalogue.items.map(({ source_field, source_index, text }) => [source_field, source_index, text]),
    [['open_dependencies', 0, 'same text'], ['open_dependencies', 1, 'same text'], ['known_gaps', 0, 'same text']]);
  assert.equal(new Set(catalogue.items.map(({ item_id }) => item_id)).size, 3);
  assert.notEqual(createN7DeferredCatalogue({ ...source, confirmed_snapshot_hash: 'new-freeze' }).catalogue_hash, catalogue.catalogue_hash);
  assert.throws(() => createN7DeferredCatalogue({ ...source, deferred: undefined }), /unavailable/);
});

test('mapping review distinguishes unresolved coverage from stale, duplicate and wrong-scope mappings', () => {
  const catalogue = createN7DeferredCatalogue(source);
  const plan: N7DeferredMapping = { schema_version: 'n7_deferred_mapping@v1', catalogue_hash: catalogue.catalogue_hash,
    entries: catalogue.items.map((item) => ({ item_id: item.item_id, disposition: 'unresolved', rationale: 'Needs researcher classification.' })) };
  const review = (value: unknown, mode: 'preview' | 'release' = 'release') =>
    reviewN7DeferredMapping(catalogue, value, 'offline_measurement', target, mode);
  assert.equal(review(undefined, 'preview').status, 'pending');
  assert.equal(review(undefined).status, 'blocked');
  assert.equal(review(plan, 'preview').status, 'pending');
  assert.equal(review(plan).status, 'blocked');
  assert.equal(review({ ...plan, catalogue_hash: 'another-freeze' }).reason_code, 'N7_DEFERRED_MAPPING_SOURCE_DRIFT');
  assert.equal(review({ ...plan, entries: [plan.entries[0], plan.entries[0]] }).reason_code, 'N7_DEFERRED_MAPPING_DUPLICATE_ITEM');
  assert.equal(review({ ...plan, entries: [{ ...plan.entries[0], item_id: 'foreign' }] }).reason_code, 'N7_DEFERRED_MAPPING_FOREIGN_ITEM');
  const complete: N7DeferredMapping = { ...plan, entries: catalogue.items.map((item) => ({ item_id: item.item_id,
    disposition: 'deferred_spec', rationale: 'Reviewed as a batch prerequisite.', bindings: [{ category: 'D2',
      action: 'offline_measurement', target_ref: target, required_evidence: evidence }] })) };
  const accepted = review(complete);
  assert.equal(accepted.status, 'complete');
  assert.equal(accepted.due_obligations.length, 3);
  assert.ok(accepted.due_obligations.every((item) => item.owner === 'managed_offline_measurement'
    && item.deadline === 'before_offline_measurement'));
  assert.equal(review({ ...complete, entries: complete.entries.slice(0, 1) }, 'preview').status, 'pending');
  const first = complete.entries[0]!;
  assert.equal(first.disposition, 'deferred_spec');
  if (first.disposition !== 'deferred_spec') throw new Error('Expected a deferred binding.');
  assert.equal(review({ ...complete, entries: [{ ...first, bindings: [{ ...first.bindings[0], category: 'D7' }] }] })
    .reason_code, 'N7_DEFERRED_MAPPING_ACTION_MISMATCH');
  assert.equal(review({ ...complete, entries: [{ ...first, bindings: [{ ...first.bindings[0], target_ref: { ...target, ref_id: 'other' } }] }] })
    .reason_code, 'N7_DEFERRED_MAPPING_SCOPE_DRIFT');
});

test('a reviewed future execution obligation and a research unknown do not become current measurement duties', () => {
  const catalogue = createN7DeferredCatalogue({ ...source, deferred: { ...source.deferred, open_dependencies: ['Choose a final model'] } });
  const mapping: N7DeferredMapping = { schema_version: 'n7_deferred_mapping@v1', catalogue_hash: catalogue.catalogue_hash,
    entries: catalogue.items.map((item, index) => index === 0 ? { item_id: item.item_id, disposition: 'deferred_spec',
      rationale: 'Final model selection is due at execution.', bindings: [{ category: 'D1', action: 'queue_execution',
        target_ref: { ref_type: 'experiment_run', ref_id: 'future-run' }, required_evidence: evidence }] }
      : { item_id: item.item_id, disposition: 'research_unknown', rationale: 'This is an unresolved scientific outcome.' }) };
  const review = reviewN7DeferredMapping(catalogue, mapping, 'offline_measurement', target, 'release');
  assert.equal(review.status, 'complete');
  assert.deepEqual(review.due_obligations, []);
});
