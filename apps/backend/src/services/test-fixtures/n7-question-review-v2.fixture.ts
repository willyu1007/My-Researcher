import type { N7QuestionReviewBindingV2, TopicSelectionTopicQuestionReviewPayloadV2, TopicSelectionResearchCheckpointRecord } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-research-checkpoint-contracts';
import { sha256Text, stableStringify } from '../literature-content-processing-utils.js';
import { bindN7QuestionReview } from '../n7-question-review-binding.js';
import { InMemoryTopicSelectionControlPlaneRepository } from '../../repositories/in-memory-topic-selection-control-plane-repository.js';
import { InMemoryTopicSelectionResearchCheckpointRepository } from '../../repositories/in-memory-topic-selection-research-checkpoint-repository.js';
import { TopicSelectionControlPlaneService } from '../topic-selection-control-plane-service.js';
import { TopicSelectionResearchCheckpointService } from '../topic-selection-research-checkpoint-service.js';
import type { N7NativeDeferredSource, N7DeferredCategory, N7DeferredAction } from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';
import type { PaperImplementationIntakeSnapshot } from '@prisma/client';
import { toIntakeSnapshot } from '../../repositories/prisma/prisma-paper-implementation-repository.js';
import { hashImplementationIntakeSnapshot } from '../paper-implementation-intake-bootstrap-service.js';

/** Controlled consumer carrier. Native issuance/Human decisions are qualified separately with the actual owner. */
export function n7ActionReviewSourceFixture<T extends N7NativeDeferredSource>(source: T,
  requirements: Partial<Record<'open_dependencies' | 'known_gaps' | 'dependency_risks',
    { category: N7DeferredCategory; action: N7DeferredAction } | Array<{ category: N7DeferredCategory; action: N7DeferredAction }>>>) {
  const f = n7QuestionReviewV2Fixture('action_review_required');
  const ref = { ...f.ref, ref_id: source.contract.ref_id, version_id: source.contract.version_id };
  const deferred = { open_dependencies: source.deferred.open_dependencies, known_gaps: source.deferred.known_gaps,
    dependency_risks: source.deferred.dependency_risks };
  const review: TopicSelectionTopicQuestionReviewPayloadV2 = { ...f.review,
    deferred_item_reviews: (['open_dependencies', 'known_gaps', 'dependency_risks'] as const).flatMap(source_field =>
      deferred[source_field].map((exact_text, source_index) => {
        const rule = requirements[source_field];
        const binding = Array.isArray(rule) ? rule[source_index] : rule;
        const item = { source_field, source_index, exact_text, rationale: 'Controlled explicit Human classification.' };
        return binding ? { ...item, disposition: 'deferred_spec' as const,
          bindings: [{ ...binding, completion_evidence_description: 'Exact action-specific completion evidence.' }] }
          : { ...item, disposition: 'research_unknown' as const };
      })),
  };
  const payload = { ...f.frozen.payload.packet_payload, topic_question_contract_ref: ref,
    answerability_plan: { ...f.plan, ...deferred, topic_question_contract_id: ref.ref_id }, deferred_source: deferred };
  const confirmed_snapshot_hash = sha256Text(stableStringify(payload));
  const question_review = bindN7QuestionReview({ title_card_id: ref.title_card_id, checkpoint_id: 'consumer-checkpoint',
    contract_ref: ref, confirmed_snapshot_hash, policy_version_id: payload.policy_version_id,
    decision_id: 'consumer-decision', decision_checkpoint_id: 'consumer-checkpoint', decision_title_card_id: ref.title_card_id,
    actor_type: 'human', actor_id: 'controlled-reviewer', decision: 'advance',
    decision_authority_ref: { ref_type: 'research_checkpoint_decision', ref_id: 'consumer-decision', title_card_id: ref.title_card_id },
    review_payload: review, packet_payload: payload });
  return { ...source, schema_version: 'n7_native_deferred_source@v2' as const, confirmed_snapshot_hash, question_review };
}

/** Controlled persisted-carrier fixture, not a production v2 writer or scientific confirmation. */
export function n7QuestionReviewV2Fixture(releaseStatus: 'pairing_pending' | 'action_review_required' = 'pairing_pending',
  options: { pendingActionObligations?: boolean } = {}) {
  const pending = options.pendingActionObligations ?? true;
  const ref = { ref_type: 'topic_question_contract', ref_id: 'question', title_card_id: 'title', version_id: 'v2' };
  const planRef = { ref_type: 'topic_question_answerability_plan', ref_id: 'plan', title_card_id: 'title' };
  const contract = { topic_question_contract_id: 'question', title_card_id: 'title', version: 'v2', topic_question_id: 'q',
    main_question: 'When does a legal witness interface change binding errors?', question_type: 'analysis' as const,
    contribution_hypothesis: 'analysis' as const, evaluation_route: 'One bounded comparison.', target_setting: 'Two-hop text',
    target_community: 'Retrieval research', allowed_refinements: ['Within the same semantic domain'],
    stop_reopen_conditions: ['Stop the superiority claim if strong SEQ absorbs it.'], accepted_risk_refs: [],
    expected_claim: 'A conditional relationship may hold.', fallback_claim: 'A bounded characterization.',
    max_claim_strength: 'One semantic domain', claim_ceiling: 'Bounded protocol', prohibited_claims: ['Universal superiority'] };
  const plan = { topic_question_answerability_plan_id: 'plan', topic_question_contract_id: 'question',
    title_card_id: 'title', topic_question_id: 'q', open_dependencies: pending ? ['Lock the model revision.'] : [],
    known_gaps: ['Effect direction remains unknown.'], dependency_risks: pending ? ['Verify the semantic materials.'] : [] };
  const review: TopicSelectionTopicQuestionReviewPayloadV2 = {
    review_kind: 'question_contract', review_version: 'topic-selection-question-review@v2',
    relation_testability_reviewed: true, proxy_operationalized: true, confounds_reviewed: true,
    falsification_reviewed: true, claim_ceiling_reviewed: true, objections_reviewed: true,
    deferred_obligations_reviewed: true, review_notes: releaseStatus === 'pairing_pending'
      ? ['Review intent only; execution remains blocked.'] : ['Controlled exact review; action-specific evidence remains due.'],
    deferred_item_reviews: [
      ...plan.open_dependencies.map((exact_text, source_index) => ({ source_field: 'open_dependencies' as const, source_index, exact_text,
        disposition: 'deferred_spec' as const, rationale: 'Fix before queueing.', bindings: [
          { category: 'D1' as const, action: 'queue_execution' as const, completion_evidence_description: 'Exact model revision and execution bundle.' }] })),
      { source_field: 'known_gaps', source_index: 0, exact_text: plan.known_gaps[0]!, disposition: 'research_unknown',
        rationale: 'This is an outcome of the research.' },
      ...plan.dependency_risks.map((exact_text, source_index) => ({ source_field: 'dependency_risks' as const, source_index, exact_text,
        disposition: 'deferred_spec' as const, rationale: 'Verify the same material before measurement.', bindings: [
          { category: 'D2' as const, action: 'offline_measurement' as const, completion_evidence_description: 'Material hash and semantic invariant report.' }] })),
    ],
  };
  const { topic_question_contract_id: _id, title_card_id: _title, version: _version, topic_question_id: _question,
    expected_claim, fallback_claim, max_claim_strength, claim_ceiling, prohibited_claims, ...semanticBasis } = contract;
  const payload = { schema_version: 'topic-selection-question-contract-packet@v2', policy_version_id: 'topic-selection-question-contract@v2',
    review_version: 'topic-selection-question-review@v2', support_scope: 'phase8_a', review_release_status: releaseStatus,
    topic_question_contract_ref: ref, semantic_basis: semanticBasis,
    claim_boundary: { expected_claim, fallback_claim, max_claim_strength, claim_ceiling, prohibited_claims },
    policy_issue_codes: [], answerability_plan: plan,
    deferred_source: { open_dependencies: plan.open_dependencies, known_gaps: plan.known_gaps, dependency_risks: plan.dependency_risks },
    evaluation_design: { open_dependencies: plan.open_dependencies, known_gaps: plan.known_gaps } };
  const confirmedHash = sha256Text(stableStringify(payload));
  const decisionRef = { ref_type: 'research_checkpoint_decision', ref_id: 'decision', title_card_id: 'title' };
  const packet = { policy_version_id: payload.policy_version_id, source_refs: [planRef], packet_payload: payload };
  const checkpoint = { id: 'checkpoint', titleCardId: 'title', checkpointKind: 'question_contract',
    currentCheckpointKey: 'title:question_contract', provenanceClass: 'native', policyVersionId: payload.policy_version_id,
    targetRefType: ref.ref_type, targetRefId: ref.ref_id, targetVersionId: ref.version_id, status: 'decided',
    targetSnapshotHash: confirmedHash, packetHash: sha256Text(stableStringify(packet)),
    requiredActionRefs: [], allowedActions: ['advance', 'hold'], decisionAuthorityRef: decisionRef };
  const decision = { id: 'decision', researchCheckpointId: 'checkpoint', titleCardId: 'title', checkpointKind: 'question_contract',
    actorType: 'human', actorId: 'researcher', decision: 'advance', confirmedSnapshotHash: confirmedHash,
    requiredActionRefs: [], reviewPayload: review };
  const binding: N7QuestionReviewBindingV2 = bindN7QuestionReview({ title_card_id: 'title', checkpoint_id: checkpoint.id,
    contract_ref: ref, confirmed_snapshot_hash: confirmedHash, policy_version_id: checkpoint.policyVersionId,
    decision_id: decision.id, decision_checkpoint_id: decision.researchCheckpointId, decision_title_card_id: decision.titleCardId,
    actor_type: decision.actorType, actor_id: decision.actorId, decision: decision.decision,
    decision_authority_ref: decisionRef, review_payload: review, packet_payload: payload });
  const draft = { question_contract: contract, answerability_plan: plan };
  const promotion = { titleCardId: 'title', topicPackageId: 'package', packageVersion: 'v1', closureStatus: 'blocked',
    bundleHash: 'b'.repeat(64), packageSnapshotHash: 'c'.repeat(64),
    packageDraftInputSnapshotHash: sha256Text(stableStringify(draft)), packageDraftInputSnapshot: draft,
    topicQuestionContractRef: ref, answerabilityPlanRef: planRef,
    readinessCheckRefs: [], riskFindingRefs: [],
    sourceBundleSnapshot: { risk_finding_refs: [], artifact_refs: [] }, artifactRefs: [],
    sourceBundleRef: { ref_type: 'v1b_to_v1c_input_bundle', ref_id: 'bundle', title_card_id: 'title' },
    topicPackageRef: { ref_type: 'topic_package', ref_id: 'package', title_card_id: 'title', version_id: 'v1' },
    checkDetails: [{ check_key: 'n7_question_review', status: 'blocking', message: 'Pairing pending.',
      refs: [binding.checkpoint_ref, binding.decision_ref], required_actions: ['N7_V2_PAIRING_PENDING'], n7_question_review: binding }],
    promotionInputSnapshotHash: '' };
  promotion.promotionInputSnapshotHash = sha256Text(stableStringify({
    bundle_hash: promotion.bundleHash, closure_status: promotion.closureStatus,
    package_draft_input_snapshot_hash: promotion.packageDraftInputSnapshotHash, package_snapshot_hash: promotion.packageSnapshotHash,
    readiness_check_refs: promotion.readinessCheckRefs, risk_finding_refs: promotion.riskFindingRefs,
    source_bundle_ref: promotion.sourceBundleRef, topic_package_ref: promotion.topicPackageRef,
    n7_question_review_hash: sha256Text(stableStringify(binding)),
  }));
  const intake = {
    id: 'intake', implementationProjectId: 'project', workspaceId: 'workspace', titleCardId: 'title',
    paperProjectBridgeId: 'bridge', paperProjectBridgeRef: { ref_type: 'paper_project_bridge', ref_id: 'bridge' }, bridgePayloadHash: 'bridge-hash',
    promotionDecisionId: 'promotion-decision', promotionDecisionRef: { ref_type: 'promotion_decision', ref_id: 'promotion-decision' },
    promotionCommitmentProfileId: 'commitment', promotionCommitmentProfileRef: { ref_type: 'promotion_commitment_profile', ref_id: 'commitment' },
    promotionInputSnapshotId: 'promotion', promotionInputSnapshotRef: { ref_type: 'promotion_input_snapshot', ref_id: 'promotion' },
    topicPackageId: 'package', packageVersion: 'v1', sourceStatus: 'active',
    promotionInputSnapshotHash: promotion.promotionInputSnapshotHash, sourceRefs: [ref], earlyCheckObligations: ['Freeze confirmation before first access.'],
    snapshotHashes: {}, acceptedRiskRefs: [], conditionRefs: [], workingCopyPayload: {}, workingCopyPayloadHash: 'working-copy-hash',
    sourceHandoff: {}, targetPaperProjectRef: null, intakeSnapshotHash: '', policyVersionId: 'policy', createdBy: 'system', createdAt: new Date('2026-11-16T00:00:00Z'),
  } satisfies PaperImplementationIntakeSnapshot;
  intake.intakeSnapshotHash = hashImplementationIntakeSnapshot(toIntakeSnapshot(intake));
  return { ref, plan, review, binding, checkpoint, decision, frozen: { payload: packet }, promotion, intake };
}

/** Seed read-only compatibility history in memory; the production v2 writer is never called. */
export async function n7QuestionReviewV2OwnerFixture(releaseStatus: 'pairing_pending' | 'action_review_required' = 'pairing_pending') {
  const f = n7QuestionReviewV2Fixture(releaseStatus);
  const checkpoints = new InMemoryTopicSelectionResearchCheckpointRepository();
  const plane = new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository());
  const snapshot = await plane.compileInputSnapshot({ input_snapshot_id: 'v2-fixture-snapshot', title_card_id: 'title',
    target_ref: f.ref, policy_version: f.checkpoint.policyVersionId, source_refs: f.frozen.payload.source_refs,
    payload: f.frozen.payload, created_by: 'system' });
  const now = '2026-11-14T00:00:00.000Z';
  const record: TopicSelectionResearchCheckpointRecord = {
    research_checkpoint_id: f.checkpoint.id, checkpoint_key: f.checkpoint.packetHash, current_checkpoint_key: 'title:question_contract',
    title_card_id: 'title', checkpoint_kind: 'question_contract', contract_version: 'v1', provenance_class: 'native',
    policy_version_id: f.checkpoint.policyVersionId, target_ref: f.ref, target_snapshot_hash: f.checkpoint.targetSnapshotHash,
    packet_hash: f.checkpoint.packetHash, input_snapshot_id: snapshot.input_snapshot_id,
    source_refs: f.frozen.payload.source_refs, allowed_actions: ['advance', 'hold'], required_action_refs: [],
    decision_authority_ref: null, status: 'pending', supersedes_checkpoint_id: null, superseded_by_checkpoint_id: null,
    created_at: now, updated_at: now, decided_at: null, superseded_at: null,
  };
  await checkpoints.replaceCurrentCheckpoint(record);
  const actor = { actor_type: 'human' as const, actor_id: 'researcher' };
  const control = new TopicSelectionResearchCheckpointService(checkpoints, plane, releaseStatus === 'action_review_required'
    ? { questionContractPolicy: 'topic-selection-question-contract@v2', idFactory: prefix =>
      prefix === 'research_checkpoint_decision' ? 'decision' : `fixture-${prefix}` } : {});
  if (releaseStatus === 'action_review_required') {
    await control.recordDecision(record.research_checkpoint_id, { decision_key: 'v2-qualification-fixture', decision: 'advance',
      actor, confirmed_snapshot_hash: record.target_snapshot_hash,
      rationale: 'Controlled compatibility source; downstream evidence remains due.', review_payload: f.review });
    return { ...f, checkpoints, control, plane };
  }
  await checkpoints.createDecision({ checkpoint: { ...record, status: 'decided', decision_authority_ref: f.binding.decision_ref },
    decision: { research_checkpoint_decision_id: f.decision.id, decision_key: 'v2-imported-fixture', research_checkpoint_id: record.research_checkpoint_id,
      human_confirmed_decision_id: 'human-fixture', title_card_id: 'title', checkpoint_kind: 'question_contract',
      decision_kind: 'topic_question_confirmation', decision: 'advance', actor,
      confirmed_snapshot_hash: record.target_snapshot_hash, rationale: 'Controlled imported review history.', review_payload: f.review,
      required_action_refs: [], loopback_refs: [], created_at: now },
    human_confirmed_decision: { human_confirmed_decision_id: 'human-fixture', title_card_id: 'title',
      target_ref: { ref_type: 'research_checkpoint', ref_id: record.research_checkpoint_id, title_card_id: 'title' },
      decision_type: 'confirm', actor, artifact_refs: [], resulting_authority_refs: [f.binding.decision_ref], created_at: now } });
  return { ...f, checkpoints, control, plane };
}
