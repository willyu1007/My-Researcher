import assert from 'node:assert/strict';
import test from 'node:test';
import { sha256Text, stableStringify } from '../../services/literature-content-processing-utils.js';
import { resolvePreparationN7Source } from './experiment-preparation-n7-source.js';
import { createN7DeferredCatalogue } from '../../services/n7-deferred-obligation-service.js';
import { n7QuestionReviewV2Fixture } from '../../services/test-fixtures/n7-question-review-v2.fixture.js';
import { assertN7ReviewActionAvailable } from '../../services/n7-question-review-binding.js';
import { questionReviewHashV2 } from '../../services/topic-selection-question-review-v2.js';
import { verifyHostedPreparationSource } from '../../services/experiment-preparation-service.js';

test('v2 qualification preparation preserves the full source through queue preparation verification', async () => {
  const f = n7QuestionReviewV2Fixture('action_review_required');
  const source = resolvePreparationN7Source(f.intake, f.promotion, f.checkpoint, f.decision, f.frozen);
  assert.doesNotThrow(() => assertN7ReviewActionAvailable(source));
  const receipt = { completed_branch_id: 'branch', completed_revision_id: 'revision', confirmation_record_id: 'approval',
    branch_key: 'main', preview: { preview_hash: 'preview', source_hash: 'source' } };
  const verified = await verifyHostedPreparationSource({ branchId: 'branch', revisionId: 'revision', binding: {
    schema_version: 'preparation_binding@v1', preparation_id: 'preparation', confirmation_record_id: 'approval',
    preview_hash: 'preview', source_hash: 'source', resolved_materials_hash: 'a'.repeat(64),
  } }, async () => receipt, async () => { assertN7ReviewActionAvailable(source); return source; }, async () => 'revision');
  assert.notEqual(typeof verified, 'boolean');
  if (typeof verified === 'boolean') throw new Error('Expected the complete native source.');
  assert.deepEqual(verified.question_review, f.binding);
  assert.equal(verified.schema_version, 'n7_native_deferred_source@v2');
  assert.equal(verified.preparation_id, 'preparation');
  const incomplete = structuredClone(source);
  assert.ok(incomplete.question_review);
  incomplete.question_review.review_payload.deferred_obligations_reviewed = false;
  incomplete.question_review.review_hash = questionReviewHashV2(incomplete.confirmed_snapshot_hash, incomplete.question_review.review_payload);
  assert.throws(() => assertN7ReviewActionAvailable(incomplete), { details: { reason_code: 'N7_QUESTION_REVIEW_BINDING_INVALID' } });
});

test('v2 preparation source retains the promotion-pinned Human identity and exact deferred intents', () => {
  const f = n7QuestionReviewV2Fixture();
  const source = resolvePreparationN7Source(f.intake, f.promotion, f.checkpoint, f.decision, f.frozen);
  assert.equal(source.schema_version, 'n7_native_deferred_source@v2');
  assert.deepEqual(source.question_review, f.binding);
  assert.throws(() => assertN7ReviewActionAvailable(source), { details: { reason_code: 'N7_V2_PAIRING_PENDING' } });
});

test('the hosted preparation source gate refuses pairing-pending review before further execution checks', async () => {
  const f = n7QuestionReviewV2Fixture();
  const source = resolvePreparationN7Source(f.intake, f.promotion, f.checkpoint, f.decision, f.frozen);
  const receipt = { completed_branch_id: 'branch', completed_revision_id: 'revision', confirmation_record_id: 'approval',
    branch_key: 'main', preview: { preview_hash: 'preview', source_hash: 'source' } };
  let revisionReads = 0;
  const accepted = await verifyHostedPreparationSource({ branchId: 'branch', revisionId: 'revision', binding: {
    schema_version: 'preparation_binding@v1', preparation_id: 'preparation', confirmation_record_id: 'approval',
    preview_hash: 'preview', source_hash: 'source', resolved_materials_hash: 'a'.repeat(64),
  } }, async () => receipt, async () => { assertN7ReviewActionAvailable(source); return source; },
  async () => { revisionReads++; return 'revision'; });
  assert.equal(accepted, false);
  assert.equal(revisionReads, 0);
});

for (const releaseStatus of ['pairing_pending', 'action_review_required'] as const) {
test(`v2 preparation refuses missing pins, policy/decision/scope drift and retrofitted promotion reviews (${releaseStatus})`, () => {
  const cases: Array<[string, (f: ReturnType<typeof n7QuestionReviewV2Fixture>) => void]> = [
    ['missing pin', f => { f.promotion.checkDetails = []; }],
    ['legacy downgrade', f => { f.checkpoint.policyVersionId = 'workflow-v1'; }],
    ['unknown policy', f => { f.checkpoint.policyVersionId = 'topic-selection-question-contract@v999'; }],
    ['wrong contract version', f => { f.checkpoint.targetVersionId = 'v3'; }],
    ['wrong decision', f => { f.decision.id = 'different-decision'; }],
    ['missing Human', f => { f.decision.actorType = 'system'; }],
    ['wrong scope', f => { f.binding.contract_ref.title_card_id = 'another-title'; }],
    ['unreviewed obligation', f => { f.decision.reviewPayload.deferred_obligations_reviewed = false; }],
    ['changed risk', f => { f.promotion.packageDraftInputSnapshot.answerability_plan.dependency_risks = ['Changed risk.'];
      f.promotion.packageDraftInputSnapshotHash = sha256Text(stableStringify(f.promotion.packageDraftInputSnapshot)); }],
    ['retrofitted review', f => { f.decision.reviewPayload.review_notes = ['Changed Human review.'];
      f.binding.review_payload.review_notes = ['Changed Human review.'];
      f.binding.review_hash = questionReviewHashV2(f.binding.confirmed_snapshot_hash, f.binding.review_payload); }],
  ];
  for (const [name, mutate] of cases) {
    const f = n7QuestionReviewV2Fixture(releaseStatus); mutate(f);
    assert.throws(() => resolvePreparationN7Source(f.intake, f.promotion, f.checkpoint, f.decision, f.frozen),
      { details: { reason_code: 'PREPARATION_N7_SOURCE_INVALID' } }, name);
  }
});
}

test('preparation requires the confirmed N7 source and hashes its frozen deferred obligations', () => {
  const ref = { ref_type: 'topic_question_contract', ref_id: 'question', title_card_id: 'title', version_id: 'v1' };
  const plan = {
    topic_question_answerability_plan_id: 'plan', topic_question_contract_id: 'question',
    title_card_id: 'title', topic_question_id: 'q', open_dependencies: ['Freeze confirmatory protocol'],
    known_gaps: ['Model revision unresolved'], dependency_risks: [],
  };
  const draft = { question_contract: { topic_question_contract_id: 'question', title_card_id: 'title', version: 'v1', topic_question_id: 'q' }, answerability_plan: plan };
  const hash = sha256Text(stableStringify(draft));
  const intake = { titleCardId: 'title', topicPackageId: 'package', packageVersion: 'v1', sourceStatus: 'active',
    promotionInputSnapshotHash: 'promotion-hash', sourceRefs: [ref], earlyCheckObligations: ['Review exact materials'] };
  const promotion = { titleCardId: 'title', topicPackageId: 'package', packageVersion: 'v1',
    promotionInputSnapshotHash: 'promotion-hash', packageDraftInputSnapshotHash: hash, packageDraftInputSnapshot: draft,
    topicQuestionContractRef: ref,
    answerabilityPlanRef: { ref_type: 'topic_question_answerability_plan', ref_id: 'plan', title_card_id: 'title' } };
  const packet = { source_refs: [promotion.answerabilityPlanRef], packet_payload: { evaluation_design: {
    open_dependencies: plan.open_dependencies, known_gaps: plan.known_gaps,
  } } };
  const frozen = { payload: packet };
  const confirmedHash = sha256Text(stableStringify(packet.packet_payload));
  const checkpoint = { titleCardId: 'title', checkpointKind: 'question_contract', targetRefType: 'topic_question_contract',
    targetRefId: 'question', targetVersionId: 'v1', status: 'decided', targetSnapshotHash: confirmedHash, packetHash: sha256Text(stableStringify(packet)), requiredActionRefs: [] };
  const decision = { decision: 'advance', confirmedSnapshotHash: confirmedHash };
  const accepted = resolvePreparationN7Source(intake, promotion, checkpoint, decision, frozen);
  assert.equal(accepted.contract.version_id, 'v1');
  assert.equal(accepted.confirmed_snapshot_hash, confirmedHash);
  const v2Packet = { ...packet, policy_version_id: 'topic-selection-question-contract@v2',
    packet_payload: { ...packet.packet_payload, policy_version_id: 'topic-selection-question-contract@v2' } };
  const v2Hash = sha256Text(stableStringify(v2Packet.packet_payload));
  assert.throws(() => resolvePreparationN7Source(intake, promotion, { ...checkpoint,
    policyVersionId: 'topic-selection-question-contract@v2', targetSnapshotHash: v2Hash,
    packetHash: sha256Text(stableStringify(v2Packet)) },
  { ...decision, confirmedSnapshotHash: v2Hash }, { payload: v2Packet }), /N7 source/u,
  'A v2 source cannot silently omit its promotion-pinned Human review.');
  assert.deepEqual(accepted.deferred.open_dependencies, ['Freeze confirmatory protocol']);
  const originalSource = structuredClone(accepted);
  const originalHash = sha256Text(stableStringify(accepted));
  const catalogue = createN7DeferredCatalogue(accepted);
  assert.deepEqual(catalogue.items.map(({ text }) => text),
    ['Freeze confirmatory protocol', 'Model revision unresolved', 'Review exact materials']);
  assert.deepEqual(accepted, originalSource);
  assert.equal(sha256Text(stableStringify(accepted)), originalHash, 'Derived identity must not rewrite preparation source hashes.');
  const updated = { ...draft, answerability_plan: { ...plan, open_dependencies: ['Verify holdout isolation'] } };
  const rejects = (action: () => unknown) => assert.throws(action, { errorCode: 'GATE_CONSTRAINT_FAILED', details: { reason_code: 'PREPARATION_N7_SOURCE_INVALID' } });
  rejects(() => resolvePreparationN7Source(intake, {
    ...promotion, packageDraftInputSnapshot: updated, packageDraftInputSnapshotHash: sha256Text(stableStringify(updated)),
  }, checkpoint, decision, frozen));
  rejects(() => resolvePreparationN7Source(intake, promotion, checkpoint, decision, null));
  rejects(() => resolvePreparationN7Source(intake, null, checkpoint, decision, frozen));
  rejects(() => resolvePreparationN7Source(intake, promotion, { ...checkpoint, targetVersionId: 'v2' }, decision, frozen));
  rejects(() => resolvePreparationN7Source(intake, promotion, checkpoint, { ...decision, confirmedSnapshotHash: 'old' }, frozen));
  rejects(() => resolvePreparationN7Source(intake, { ...promotion, packageDraftInputSnapshot: updated }, checkpoint, decision, frozen));
  const incomplete = { ...draft, answerability_plan: { ...plan, known_gaps: undefined } };
  rejects(() => resolvePreparationN7Source(intake, { ...promotion, packageDraftInputSnapshot: incomplete,
    packageDraftInputSnapshotHash: sha256Text(stableStringify(incomplete)) }, checkpoint, decision, frozen));
});
