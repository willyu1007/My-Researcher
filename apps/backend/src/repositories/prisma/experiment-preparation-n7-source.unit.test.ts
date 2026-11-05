import assert from 'node:assert/strict';
import test from 'node:test';
import { sha256Text, stableStringify } from '../../services/literature-content-processing-utils.js';
import { resolvePreparationN7Source } from './experiment-preparation-n7-source.js';
import { createN7DeferredCatalogue } from '../../services/n7-deferred-obligation-service.js';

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
