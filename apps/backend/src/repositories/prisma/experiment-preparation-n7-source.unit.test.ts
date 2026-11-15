import type { PrismaClient } from '@prisma/client';
import { PrismaExperimentPreparationRepository } from './prisma-experiment-preparation-repository.js';
import { preparationIntent } from '../../test-support/experiment-preparation-fixture.js';
import { preparationTemplateHash, preparationSemanticPlan } from '../../services/experiment-preparation-template.js';
import { hashExperimentPreparation } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { sha256Text, stableStringify } from '../../services/literature-content-processing-utils.js';
import { resolvePreparationN7Source } from './experiment-preparation-n7-source.js';
import { createN7DeferredCatalogue } from '../../services/n7-deferred-obligation-service.js';
import { n7QuestionReviewV2Fixture } from '../../services/test-fixtures/n7-question-review-v2.fixture.js';
import { assertN7ReviewActionAvailable } from '../../services/n7-question-review-binding.js';
import { questionReviewHashV2 } from '../../services/topic-selection-question-review-v2.js';
import { verifyHostedPreparationSource } from '../../services/experiment-preparation-service.js';
import { toIntakeSnapshot } from './prisma-paper-implementation-repository.js';
import { hashImplementationIntakeSnapshot } from '../../services/paper-implementation-intake-bootstrap-service.js';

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

test('preparation refuses changed or removed intake obligations before minting a new native source', () => {
  for (const earlyCheckObligations of [[], ['A substituted early check.']]) {
    const f = n7QuestionReviewV2Fixture('action_review_required');
    assert.throws(() => resolvePreparationN7Source({ ...f.intake, earlyCheckObligations },
      f.promotion, f.checkpoint, f.decision, f.frozen), { details: { reason_code: 'PREPARATION_N7_SOURCE_INVALID' } });
  }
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
  const intake = { ...n7QuestionReviewV2Fixture().intake, titleCardId: 'title', topicPackageId: 'package', packageVersion: 'v1', sourceStatus: 'active',
    promotionInputSnapshotHash: 'promotion-hash', sourceRefs: [ref], earlyCheckObligations: ['Review exact materials'] };
  intake.intakeSnapshotHash = hashImplementationIntakeSnapshot(toIntakeSnapshot(intake));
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

test('preparation cutover rejects fresh legacy approval but preserves exact consumed receipt recovery and refuses source drift', async () => {
  const v2 = n7QuestionReviewV2Fixture('action_review_required');
  const legacyPayload = { policy_version_id: 'topic-selection-question-contract@v1',
    evaluation_design: v2.frozen.payload.packet_payload.evaluation_design };
  const legacyEnvelope = { ...v2.frozen.payload, policy_version_id: 'topic-selection-question-contract@v1', packet_payload: legacyPayload };
  const legacyHash = sha256Text(stableStringify(legacyPayload));
  const legacy = { ...v2, promotion: { ...v2.promotion, checkDetails: [] }, frozen: { payload: legacyEnvelope },
    checkpoint: { ...v2.checkpoint, policyVersionId: 'topic-selection-question-contract@v1',
      targetSnapshotHash: legacyHash, packetHash: sha256Text(stableStringify(legacyEnvelope)) },
    decision: { ...v2.decision, reviewPayload: undefined, confirmedSnapshotHash: legacyHash } };
  let current: typeof legacy | typeof v2 = legacy;
  const intent = preparationIntent();
  const assertion = intent.assertion_refs[0]!;
  let consumed = false;
  let hasIntake = true;
  let writes = 0;
  let stored: Record<string, unknown> | null = null;
  const confirmation = { id: 'approval', status: 'active', consumedAt: null as Date | null,
    consumedByRef: null as { ref_type: string; ref_id: string } | null, targetRefs: [] as unknown[], reviewedSources: [] as unknown[] };
  let freshApproval: typeof confirmation | null = null;
  // Controlled database boundary; real context reconstruction, acceptance and recovery run unchanged.
  const db = {
    $transaction: async <T>(run: (client: PrismaClient) => Promise<T>) => run(db as unknown as PrismaClient),
    paperImplementationProject: { findUnique: async () => ({ lifecycleStatus: 'active', freshnessStatus: 'fresh', sourceStatus: 'active',
      intakeSnapshotId: 'intake', titleCardId: 'title', paperProjectBridgeId: 'bridge', bridgePayloadHash: 'bridge-hash' }) },
    paperImplementationValidationCycle: { findFirst: async () => ({ cycleStatus: 'admitted',
      validationFrame: { validation_question: 'A bounded comparison?', assumptions_under_test: ['Bounded materials only'], assertions_under_test: [assertion],
        decision_if_pass: 'Assess support', decision_if_fail: 'Assess counterevidence', decision_if_inconclusive: 'Keep uncertain',
        expected_information_gain: 'medium', why_this_cycle_now: 'Qualify exact source binding' },
      context: {}, criteria: {}, policyVersionId: 'cycle-v1' }) },
    paperImplementationValidationCycleClosureV2: { findUnique: async () => null },
    paperImplementationMotiveAssertion: { findMany: async () => [{ id: assertion.ref_id, coreMotiveVersionId: assertion.version_id,
      assertionText: 'Bounded test', assertionType: 'mechanism', status: 'active', validationRequirements: [], falsification: [] }] },
    paperImplementationIntakeSnapshot: { findUnique: async () => hasIntake ? ({ ...current.intake, id: 'intake',
      promotionInputSnapshotId: 'promotion', paperProjectBridgeId: 'bridge', bridgePayloadHash: 'bridge-hash' }) : null },
    topicSelectionPromotionInputSnapshot: { findUnique: async () => current.promotion },
    topicSelectionResearchCheckpoint: { findUnique: async () => current.checkpoint },
    topicSelectionResearchCheckpointDecision: { findUnique: async () => current.decision },
    topicSelectionInputSnapshot: { findUnique: async () => current.frozen },
    paperImplementationHumanConfirmationRecord: {
      findUnique: async ({ where }: { where: { id: string } }) => where.id === 'fresh-approval' ? freshApproval : confirmation,
      findFirst: async ({ where }: { where: { id: string } }) => where.id === 'fresh-approval'
        ? freshApproval : consumed ? null : confirmation,
      updateMany: async ({ where, data }: { where: { id: string }; data: { consumedAt: Date; consumedByRef: { ref_type: string; ref_id: string } } }) => {
        writes++;
        if (where.id === 'fresh-approval') Object.assign(freshApproval!, data);
        else { consumed = true; Object.assign(confirmation, data); }
        return { count: 1 };
      },
    },
    paperImplementationExperimentPreparationReceipt: {
      findFirst: async ({ where }: { where: { businessIdempotencyKey: string; branchKey: string } }) =>
        stored?.businessIdempotencyKey === where.businessIdempotencyKey && stored?.branchKey === where.branchKey ? stored : null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        writes++; stored = { ...data, completedBranchId: null, completedRevisionId: null, leaseOwner: null, leaseVersion: 0,
          leaseExpiresAt: null, lastErrorCode: null }; return stored;
      },
    },
  };
  const historical = new PrismaExperimentPreparationRepository(db as unknown as PrismaClient,
    { questionContractPolicy: 'topic-selection-question-contract@v1' });
  const context = await historical.readContext('project', 'cycle', intent);
  const body = { implementation_project_id: 'project', validation_cycle_id: 'cycle', intent,
    design: context.design, source_hash: context.source_hash, template_hash: preparationTemplateHash(), limitations: [],
    semantic_plan: preparationSemanticPlan(intent, context.design) };
  const preview = { ...body, preview_hash: hashExperimentPreparation(body) };
  confirmation.targetRefs = [{ ref_type: 'validation_cycle', ref_id: 'cycle' },
    { ref_type: 'experiment_preparation_preview', ref_id: preview.preview_hash }];
  confirmation.reviewedSources = [{ source_ref: { ref_type: 'experiment_preparation_preview', ref_id: preview.preview_hash }, source_hash: preview.preview_hash },
    { source_ref: { ref_type: 'experiment_preparation_source', ref_id: 'cycle' }, source_hash: preview.source_hash }];
  freshApproval = { ...confirmation, id: 'fresh-approval', consumedAt: null, consumedByRef: null };
  const receipt = await historical.accept(preview, 'original-key', 'approval');
  const before = writes;
  const currentRepository = new PrismaExperimentPreparationRepository(db as unknown as PrismaClient,
    { questionContractPolicy: 'topic-selection-question-contract@v2' });
  await assert.rejects(currentRepository.accept(preview, 'fresh-key', 'fresh-approval'),
    { details: { reason_code: 'N7_CURRENT_REVIEW_REQUIRED' } });
  assert.equal(writes, before, 'No new approval consumption or receipt is issued.');
  hasIntake = false;
  await assert.rejects(currentRepository.accept(preview, 'missing-intake', 'fresh-approval'),
    { details: { reason_code: 'N7_CURRENT_REVIEW_REQUIRED' } });
  hasIntake = true;
  assert.equal(writes, before);
  assert.deepEqual(await currentRepository.accept(preview, 'original-key', 'approval'), receipt);
  const recovered = await currentRepository.readAcceptedN7Source(receipt);
  assert.ok(recovered);
  assert.equal(recovered.confirmed_snapshot_hash, legacyHash);
  const changedBody = { ...body, intent: { ...intent, resources: { ...intent.resources, timeout_seconds: 900 } } };
  const changed = { ...changedBody, preview_hash: hashExperimentPreparation(changedBody) };
  await assert.rejects(currentRepository.accept(changed, 'original-key', 'approval'),
    { details: { reason_code: 'PREPARATION_IDEMPOTENCY_CONFLICT' } });
  current = v2;
  current = { ...v2, intake: { ...v2.intake, earlyCheckObligations: [] } };
  await assert.rejects(currentRepository.readContext('project', 'cycle', intent),
    { details: { reason_code: 'PREPARATION_N7_SOURCE_INVALID' } }, 'A changed intake cannot become a new preparation baseline.');
  assert.equal(writes, before);
  current = v2;
  await assert.rejects(currentRepository.readAcceptedN7Source(receipt), { details: { reason_code: 'PREPARATION_SOURCE_DRIFT' } },
    'A new v2 project approval cannot turn the original legacy preparation into a v2 action source.');
  assert.equal(writes, before);
  const v2Context = await currentRepository.readContext('project', 'cycle', intent);
  const v2Body = { ...body, source_hash: v2Context.source_hash };
  const v2Preview = { ...v2Body, preview_hash: hashExperimentPreparation(v2Body) };
  freshApproval.targetRefs = [{ ref_type: 'validation_cycle', ref_id: 'cycle' },
    { ref_type: 'experiment_preparation_preview', ref_id: v2Preview.preview_hash }];
  freshApproval.reviewedSources = [{ source_ref: { ref_type: 'experiment_preparation_preview', ref_id: v2Preview.preview_hash }, source_hash: v2Preview.preview_hash },
    { source_ref: { ref_type: 'experiment_preparation_source', ref_id: 'cycle' }, source_hash: v2Preview.source_hash }];
  const newReceipt = await currentRepository.accept(v2Preview, 'v2-key', 'fresh-approval');
  const newSource = await currentRepository.readAcceptedN7Source(newReceipt);
  assert.equal(newSource?.schema_version, 'n7_native_deferred_source@v2');
  assert.deepEqual(newSource?.question_review, v2.binding);
  assert.equal(writes, before + 2);
});
