import test from 'node:test';
import { createAdvancingTopicSelectionCheckpointControlFixture } from './test-fixtures/topic-selection-v1c-checkpoint-control.fixture.js';
import { n7QuestionReviewV2OwnerFixture } from './test-fixtures/n7-question-review-v2.fixture.js';
import { TopicSelectionV1cCodexContextService } from './topic-selection-v1c-codex-context-service.js';
import { InMemoryTopicSelectionRecheckRiskMemoryRepository } from '../repositories/in-memory-topic-selection-recheck-risk-memory-repository.js';
import { n7BoundPromotionInputHash } from './n7-question-review-binding.js';
import assert from 'node:assert/strict';

import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import { TOPIC_SELECTION_RISK_FINDING_CONTRACT_VERSION } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type {
  TopicSelectionPackageTraceBoundaryCheckRecord,
  TopicSelectionTopicPackageReadinessAssessmentRecord,
  TopicSelectionTopicPackageRecord,
  TopicSelectionV1bToV1cInputBundleRecord,
  TopicSelectionV1bTopicPackageCreationResult,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-topic-package-contracts';
import type {
  TopicSelectionV1bTopicPackageAuthorityPersistence,
  TopicSelectionV1bTopicPackagePersistence,
  TopicSelectionV1bTopicPackageRepository,
} from '../repositories/topic-selection-v1b-topic-package.repository.js';
import { InMemoryTopicSelectionV1cPromotionInputRepository } from '../repositories/in-memory-topic-selection-v1c-promotion-input-repository.js';
import { AppError } from '../errors/app-error.js';
import {
  TopicSelectionV1cPromotionInputService,
} from './topic-selection-v1c-promotion-input-service.js';
import {
  sha256Text,
  stableStringify,
} from './literature-content-processing-utils.js';

const NOW = '2026-05-15T00:00:00.000Z';

function ref(refType: string, refId: string, versionId: string | null = null): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: 'title_card_001',
    version_id: versionId,
  };
}

function makeIdFactory() {
  const counts = new Map<string, number>();
  return (prefix: string) => {
    const next = (counts.get(prefix) ?? 0) + 1;
    counts.set(prefix, next);
    return `${prefix}_${String(next).padStart(3, '0')}`;
  };
}

function makeEvidenceRef() {
  return {
    topic_question_evidence_ref_id: 'topic_question_evidence_ref_001',
    workspace_id: null,
    title_card_id: 'title_card_001',
    topic_question_id: 'topic_question_001',
    topic_question_contract_id: 'topic_question_contract_001',
    evidence_ref: ref('evidence_unit', 'evidence_unit_001'),
    evidence_role: 'support' as const,
    mapped_question_part: 'main_question',
    rationale: 'supports the package',
    source_locator_snapshot: {},
    created_at: NOW,
  };
}

function expectedBundleHash(bundle: Pick<
TopicSelectionV1bToV1cInputBundleRecord,
'package_trace_boundary_check_ref'
| 'topic_package_ref'
| 'package_version'
| 'package_readiness_assessment_ref'
| 'value_disposition_decision_ref'
>): string {
  return sha256Text(stableStringify({
    check_ref: bundle.package_trace_boundary_check_ref,
    package_ref: bundle.topic_package_ref,
    package_version: bundle.package_version,
    readiness_ref: bundle.package_readiness_assessment_ref,
    value_disposition_decision_ref: bundle.value_disposition_decision_ref,
  }));
}

function makePackage(overrides: Partial<TopicSelectionTopicPackageRecord> = {}): TopicSelectionTopicPackageRecord {
  const riskFindingRef = ref(
    'artifact_ref',
    'risk_finding_001',
    TOPIC_SELECTION_RISK_FINDING_CONTRACT_VERSION,
  );
  return {
    topic_package_id: 'topic_package_001',
    workspace_id: 'workspace_001',
    title_card_id: 'title_card_001',
    research_record_id: 'topic_research_record_001',
    topic_question_id: 'topic_question_001',
    topic_question_contract_id: 'topic_question_contract_001',
    topic_value_assessment_id: 'topic_value_assessment_001',
    value_reasoning_memo_id: 'value_reasoning_memo_001',
    value_disposition_decision_id: 'value_disposition_decision_001',
    research_slice_id: 'research_slice_001',
    research_slice_version: 'v1',
    package_version: 'v1',
    package_readiness_status: 'ready_for_promotion_review',
    topic_package_ref: ref('topic_package', 'topic_package_001', 'v1'),
    topic_value_assessment_ref: ref('topic_value_assessment', 'topic_value_assessment_001'),
    value_reasoning_memo_ref: ref('value_reasoning_memo', 'value_reasoning_memo_001'),
    value_disposition_decision_ref: ref('value_disposition_decision', 'value_disposition_decision_001'),
    topic_question_ref: ref('topic_question', 'topic_question_001'),
    topic_question_contract_ref: ref('topic_question_contract', 'topic_question_contract_001'),
    answerability_plan_ref: ref('topic_question_answerability_plan', 'answerability_plan_001'),
    research_slice_ref: ref('research_slice', 'research_slice_001', 'v1'),
    validated_need_refs: [ref('validated_need', 'validated_need_001')],
    evidence_refs: [makeEvidenceRef()],
    selected_evidence_refs: [ref('evidence_unit', 'evidence_unit_001')],
    accepted_risk_refs: [ref('accepted_risk', 'accepted_risk_001')],
    blocker_refs: [],
    memory_suggestion_refs: [ref('memory_suggestion', 'memory_suggestion_001')],
    recheck_request_refs: [ref('recheck_request', 'recheck_request_001')],
    title_candidates: ['Trace ready package'],
    research_background: 'background',
    contribution_summary: 'contribution',
    candidate_methods: ['method'],
    evaluation_plan: 'evaluation',
    key_risks: ['risk'],
    non_goals: ['non-goal'],
    selected_literature_evidence_ids: ['evidence_unit_001'],
    package_payload: {},
    trace_boundary_check_id: 'package_trace_boundary_check_001',
    readiness_assessment_id: 'package_readiness_assessment_001',
    v1c_input_bundle_id: 'v1b_to_v1c_input_bundle_001',
    trace_snapshot_id: 'trace_snapshot_001',
    input_snapshot_id: 'input_snapshot_001',
    workflow_run_id: 'workflow_run_001',
    gate_result_id: 'gate_result_001',
    transition_attempt_id: 'transition_attempt_001',
    artifact_refs: [riskFindingRef, ref('artifact_ref', 'artifact_ref_001')],
    risk_finding_refs: [riskFindingRef],
    created_by: 'system',
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  };
}

function makeTraceCheck(
  overrides: Partial<TopicSelectionPackageTraceBoundaryCheckRecord> = {},
): TopicSelectionPackageTraceBoundaryCheckRecord {
  const pkg = makePackage();
  return {
    package_trace_boundary_check_id: 'package_trace_boundary_check_001',
    workspace_id: 'workspace_001',
    title_card_id: 'title_card_001',
    topic_package_id: pkg.topic_package_id,
    value_disposition_decision_id: pkg.value_disposition_decision_id,
    topic_value_assessment_id: pkg.topic_value_assessment_id,
    topic_question_contract_id: pkg.topic_question_contract_id,
    research_slice_id: pkg.research_slice_id,
    check_status: 'passed',
    package_ref: pkg.topic_package_ref,
    topic_value_assessment_ref: pkg.topic_value_assessment_ref,
    value_reasoning_memo_ref: pkg.value_reasoning_memo_ref,
    value_disposition_decision_ref: pkg.value_disposition_decision_ref,
    topic_question_ref: pkg.topic_question_ref,
    topic_question_contract_ref: pkg.topic_question_contract_ref,
    answerability_plan_ref: pkg.answerability_plan_ref,
    research_slice_ref: pkg.research_slice_ref,
    validated_need_refs: pkg.validated_need_refs,
    evidence_refs: pkg.selected_evidence_refs,
    accepted_risk_refs: pkg.accepted_risk_refs,
    blocker_refs: pkg.blocker_refs,
    recheck_request_refs: pkg.recheck_request_refs,
    missing_ref_codes: [],
    new_ref_codes: [],
    boundary_conflict_codes: [],
    carry_forward_codes: [],
    trace_issues: [],
    boundary_issues: [],
    narrative_consistency: {},
    input_snapshot_id: 'input_snapshot_001',
    workflow_run_id: 'workflow_run_001',
    gate_result_id: 'gate_result_001',
    transition_attempt_id: 'transition_attempt_001',
    artifact_refs: pkg.artifact_refs,
    created_at: NOW,
    ...overrides,
  };
}

function makeReadiness(
  overrides: Partial<TopicSelectionTopicPackageReadinessAssessmentRecord> = {},
): TopicSelectionTopicPackageReadinessAssessmentRecord {
  const pkg = makePackage();
  return {
    package_readiness_assessment_id: 'package_readiness_assessment_001',
    workspace_id: 'workspace_001',
    title_card_id: 'title_card_001',
    topic_package_id: pkg.topic_package_id,
    value_disposition_decision_id: pkg.value_disposition_decision_id,
    package_trace_boundary_check_id: 'package_trace_boundary_check_001',
    package_version: 'v1',
    package_readiness_status: 'ready_for_promotion_review',
    blockers: [],
    warnings: [],
    required_actions: [],
    accepted_risk_refs: pkg.accepted_risk_refs,
    blocker_refs: pkg.blocker_refs,
    recheck_request_refs: pkg.recheck_request_refs,
    input_snapshot_id: 'input_snapshot_001',
    workflow_run_id: 'workflow_run_001',
    gate_result_id: 'gate_result_001',
    transition_attempt_id: 'transition_attempt_001',
    artifact_refs: pkg.artifact_refs,
    assessed_by: 'system',
    created_at: NOW,
    ...overrides,
  };
}

function makeBundle(
  overrides: Partial<TopicSelectionV1bToV1cInputBundleRecord> = {},
): TopicSelectionV1bToV1cInputBundleRecord {
  const pkg = makePackage();
  const bundle: TopicSelectionV1bToV1cInputBundleRecord = {
    v1b_to_v1c_input_bundle_id: 'v1b_to_v1c_input_bundle_001',
    workspace_id: 'workspace_001',
    title_card_id: 'title_card_001',
    topic_package_id: pkg.topic_package_id,
    package_version: 'v1',
    package_readiness_status: 'ready_for_promotion_review',
    bundle_status: 'ready_for_promotion_review',
    topic_package_ref: pkg.topic_package_ref,
    package_trace_boundary_check_ref: ref('package_trace_boundary_check', 'package_trace_boundary_check_001'),
    package_readiness_assessment_ref: ref('topic_package_readiness_assessment', 'package_readiness_assessment_001'),
    topic_value_assessment_ref: pkg.topic_value_assessment_ref,
    value_reasoning_memo_ref: pkg.value_reasoning_memo_ref,
    value_disposition_decision_ref: pkg.value_disposition_decision_ref,
    topic_question_ref: pkg.topic_question_ref,
    topic_question_contract_ref: pkg.topic_question_contract_ref,
    answerability_plan_ref: pkg.answerability_plan_ref,
    research_slice_ref: pkg.research_slice_ref,
    validated_need_refs: pkg.validated_need_refs,
    evidence_refs: pkg.evidence_refs,
    accepted_risk_refs: pkg.accepted_risk_refs,
    blocker_refs: pkg.blocker_refs,
    memory_suggestion_refs: pkg.memory_suggestion_refs,
    recheck_request_refs: pkg.recheck_request_refs,
    readiness_check_refs: [
      ref('package_trace_boundary_check', 'package_trace_boundary_check_001'),
      ref('topic_package_readiness_assessment', 'package_readiness_assessment_001'),
    ],
    package_snapshot: pkg,
    package_draft_input_snapshot: {
      value_disposition_decision_ref: pkg.value_disposition_decision_ref,
      topic_value_assessment_ref: pkg.topic_value_assessment_ref,
      value_reasoning_memo_ref: pkg.value_reasoning_memo_ref,
      topic_question_ref: pkg.topic_question_ref,
      topic_question_contract_ref: pkg.topic_question_contract_ref,
      answerability_plan_ref: pkg.answerability_plan_ref,
      research_slice_ref: pkg.research_slice_ref,
      validated_need_refs: pkg.validated_need_refs,
      evidence_refs: pkg.evidence_refs,
      accepted_risk_refs: pkg.accepted_risk_refs,
      memory_suggestion_refs: pkg.memory_suggestion_refs,
      recheck_request_refs: pkg.recheck_request_refs,
      boundary_refs: [],
      assumption_refs: [],
      falsification_conditions: [],
      topic_value_assessment: {} as never,
      value_reasoning_memo: {} as never,
      value_disposition_decision: {} as never,
      question_contract: {} as never,
      answerability_plan: {} as never,
      research_slice_snapshot: {},
    },
    bundle_hash: '',
    input_snapshot_id: 'input_snapshot_001',
    workflow_run_id: 'workflow_run_001',
    gate_result_id: 'gate_result_001',
    transition_attempt_id: 'transition_attempt_001',
    artifact_refs: pkg.artifact_refs,
    created_at: NOW,
    ...overrides,
  };
  return {
    ...bundle,
    bundle_hash: overrides.bundle_hash ?? expectedBundleHash(bundle),
  };
}

class StubTopicPackageRepository implements TopicSelectionV1bTopicPackageRepository {
  readonly packages = new Map<string, TopicSelectionTopicPackageRecord>();
  readonly checks = new Map<string, TopicSelectionPackageTraceBoundaryCheckRecord>();
  readonly readiness = new Map<string, TopicSelectionTopicPackageReadinessAssessmentRecord>();
  readonly bundles = new Map<string, TopicSelectionV1bToV1cInputBundleRecord>();
  latestBundleByPackageId = new Map<string, string>();

  constructor(input: {
    pkg?: TopicSelectionTopicPackageRecord;
    check?: TopicSelectionPackageTraceBoundaryCheckRecord;
    readiness?: TopicSelectionTopicPackageReadinessAssessmentRecord;
    bundle?: TopicSelectionV1bToV1cInputBundleRecord;
  } = {}) {
    const pkg = input.pkg ?? makePackage();
    const check = input.check ?? makeTraceCheck();
    const readiness = input.readiness ?? makeReadiness();
    const bundle = input.bundle ?? makeBundle();
    this.packages.set(pkg.topic_package_id, pkg);
    this.checks.set(check.package_trace_boundary_check_id, check);
    this.readiness.set(readiness.package_readiness_assessment_id, readiness);
    this.bundles.set(bundle.v1b_to_v1c_input_bundle_id, bundle);
    this.latestBundleByPackageId.set(bundle.topic_package_id, bundle.v1b_to_v1c_input_bundle_id);
  }

  async createDraftPackage(
    _persistence: TopicSelectionV1bTopicPackagePersistence,
  ): Promise<TopicSelectionV1bTopicPackageCreationResult> {
    throw new Error('not implemented in test stub');
  }

  async createDraftPackageAuthority(
    _persistence: TopicSelectionV1bTopicPackageAuthorityPersistence,
  ): Promise<TopicSelectionV1bTopicPackageCreationResult> {
    throw new Error('not implemented in test stub');
  }

  async findPackageById(topicPackageId: string): Promise<TopicSelectionTopicPackageRecord | null> {
    return this.packages.get(topicPackageId) ?? null;
  }

  async listPackagesByTitleCardId(
    titleCardId: string,
  ): Promise<TopicSelectionTopicPackageRecord[]> {
    return [...this.packages.values()].filter((pkg) => pkg.title_card_id === titleCardId);
  }

  async findPackageByValueDispositionDecisionId(
    _valueDispositionDecisionId: string,
  ): Promise<TopicSelectionTopicPackageRecord | null> {
    return null;
  }

  async findTraceBoundaryCheckById(
    traceBoundaryCheckId: string,
  ): Promise<TopicSelectionPackageTraceBoundaryCheckRecord | null> {
    return this.checks.get(traceBoundaryCheckId) ?? null;
  }

  async findReadinessAssessmentById(
    readinessAssessmentId: string,
  ): Promise<TopicSelectionTopicPackageReadinessAssessmentRecord | null> {
    return this.readiness.get(readinessAssessmentId) ?? null;
  }

  async findV1cInputBundleById(
    v1bToV1cInputBundleId: string,
  ): Promise<TopicSelectionV1bToV1cInputBundleRecord | null> {
    return this.bundles.get(v1bToV1cInputBundleId) ?? null;
  }

  async findV1cInputBundleByPackageId(
    topicPackageId: string,
  ): Promise<TopicSelectionV1bToV1cInputBundleRecord | null> {
    const id = this.latestBundleByPackageId.get(topicPackageId);
    return id ? this.bundles.get(id) ?? null : null;
  }
}

function makeSubject(input: ConstructorParameters<typeof StubTopicPackageRepository>[0] = {},
  checkpointControl: ConstructorParameters<typeof TopicSelectionV1cPromotionInputService>[0]['checkpointControl'] = createAdvancingTopicSelectionCheckpointControlFixture()) {
  const topicPackageRepository = new StubTopicPackageRepository(input);
  const repository = new InMemoryTopicSelectionV1cPromotionInputRepository();
  const service = new TopicSelectionV1cPromotionInputService({
    repository,
    topicPackageRepository,
    checkpointControl,
    // Isolated consumer fixture; native admission is qualified by the real harness/HTTP chain.
    valueAdmissionOwner: async input => { assert.ok(input.topic_value_assessment_ref.ref_id); },
    idFactory: makeIdFactory(),
    now: () => NOW,
  });
  return { service, repository, topicPackageRepository };
}

test('promotion freezes the v2 review separately from the unchanged upstream draft and blocks handoff', async () => {
  const f = await n7QuestionReviewV2OwnerFixture();
  const base = makeBundle();
  const source = makeBundle({ title_card_id: 'title', topic_question_contract_ref: f.ref,
    answerability_plan_ref: f.promotion.answerabilityPlanRef,
    package_draft_input_snapshot: { ...base.package_draft_input_snapshot,
      topic_question_contract_ref: f.ref, answerability_plan_ref: f.promotion.answerabilityPlanRef,
      question_contract: { ...base.package_draft_input_snapshot.question_contract, ...f.promotion.packageDraftInputSnapshot.question_contract },
      answerability_plan: { ...base.package_draft_input_snapshot.answerability_plan, ...f.plan } } });
  const control = f.control;
  const { service } = makeSubject({ bundle: source }, control);
  const snapshot = await service.createPromotionInputSnapshot({ v1b_to_v1c_input_bundle_id: source.v1b_to_v1c_input_bundle_id });
  assert.deepEqual(snapshot.check_details.find(item => item.check_key === 'n7_question_review')?.n7_question_review, f.binding);
  assert.equal(snapshot.package_draft_input_snapshot_hash, sha256Text(stableStringify(source.package_draft_input_snapshot)));
  assert.deepEqual(snapshot.source_bundle_snapshot, source);
  assert.equal(snapshot.closure_status, 'blocked');
  await assert.rejects(service.getPromotionInputHandoff(snapshot.promotion_input_snapshot_id), /not ready/u);
  snapshot.closure_status = 'ready_for_gate';
  snapshot.promotion_input_snapshot_hash = n7BoundPromotionInputHash({ bundle_hash: snapshot.bundle_hash, closure_status: snapshot.closure_status,
    package_draft_input_snapshot_hash: snapshot.package_draft_input_snapshot_hash, package_snapshot_hash: snapshot.package_snapshot_hash,
    readiness_check_refs: snapshot.readiness_check_refs, risk_finding_refs: snapshot.risk_finding_refs,
    source_bundle_ref: snapshot.source_bundle_ref, topic_package_ref: snapshot.topic_package_ref, check_details: snapshot.check_details });
  await assert.rejects(service.getPromotionInputHandoff(snapshot.promotion_input_snapshot_id),
    { details: { reason_code: 'N7_V2_PAIRING_PENDING' } });
  let evidenceReads = 0;
  const compiler = new TopicSelectionV1cCodexContextService({ controlPlane: f.plane,
    acceptedRisks: new InMemoryTopicSelectionRecheckRiskMemoryRepository(),
    researchEvidence: { async resolve() { evidenceReads++; throw new Error('Unexpected external evidence access.'); } } });
  await assert.rejects(compiler.promotion({ ...snapshot, closure_status: 'ready_for_gate', snapshot,
    snapshot_hashes: { bundle_hash: snapshot.bundle_hash, package_snapshot_hash: snapshot.package_snapshot_hash,
      package_draft_input_snapshot_hash: snapshot.package_draft_input_snapshot_hash,
      promotion_input_snapshot_hash: snapshot.promotion_input_snapshot_hash } }),
  { details: { reason_code: 'N7_V2_PAIRING_PENDING' } });
  assert.equal(evidenceReads, 0);
  snapshot.check_details = snapshot.check_details.filter(item => item.check_key !== 'n7_question_review');
  snapshot.promotion_input_snapshot_hash = n7BoundPromotionInputHash({ bundle_hash: snapshot.bundle_hash, closure_status: snapshot.closure_status,
    package_draft_input_snapshot_hash: snapshot.package_draft_input_snapshot_hash, package_snapshot_hash: snapshot.package_snapshot_hash,
    readiness_check_refs: snapshot.readiness_check_refs, risk_finding_refs: snapshot.risk_finding_refs,
    source_bundle_ref: snapshot.source_bundle_ref, topic_package_ref: snapshot.topic_package_ref, check_details: snapshot.check_details });
  await assert.rejects(service.getPromotionInputHandoff(snapshot.promotion_input_snapshot_id), /identity has drifted/u);
  const drifted = makeSubject({ bundle: source }, { getQuestionReviewBinding: control.getQuestionReviewBinding.bind(control),
    async getPacket(id) { return { ...await control.getPacket(id), target_snapshot_hash: 'f'.repeat(64) }; } });
  await assert.rejects(drifted.service.createPromotionInputSnapshot({ v1b_to_v1c_input_bundle_id: source.v1b_to_v1c_input_bundle_id }), /drifted/u);
  assert.equal(await drifted.repository.findSnapshotByBundleId(source.v1b_to_v1c_input_bundle_id), null);
});

test('superseded bundle persists superseded snapshot and rejects handoff', async () => {
  const source = makeBundle({
    bundle_status: 'superseded',
  });
  const replacement = makeBundle({
    v1b_to_v1c_input_bundle_id: 'v1b_to_v1c_input_bundle_002',
    bundle_hash: 'bundle_hash_002',
  });
  const { service, topicPackageRepository } = makeSubject({ bundle: source });
  topicPackageRepository.bundles.set(replacement.v1b_to_v1c_input_bundle_id, replacement);
  topicPackageRepository.latestBundleByPackageId.set(source.topic_package_id, replacement.v1b_to_v1c_input_bundle_id);

  const snapshot = await service.createPromotionInputSnapshot({
    v1b_to_v1c_input_bundle_id: source.v1b_to_v1c_input_bundle_id,
  });

  assert.equal(snapshot.closure_status, 'superseded');
  assert.equal(snapshot.replacement_bundle_ref?.ref_id, replacement.v1b_to_v1c_input_bundle_id);
  await assert.rejects(
    () => service.getPromotionInputHandoff(snapshot.promotion_input_snapshot_id),
    (error) => error instanceof AppError && /not ready for gate handoff/.test(error.message),
  );
});

test('exact v2 qualification review reaches promotion while keeping its full Human pin', async () => {
  const f = await n7QuestionReviewV2OwnerFixture('action_review_required');
  const base = makeBundle();
  const pkg = makePackage({ title_card_id: 'title', topic_question_contract_id: f.ref.ref_id,
    topic_question_contract_ref: f.ref, answerability_plan_ref: f.promotion.answerabilityPlanRef });
  const source = makeBundle({ title_card_id: 'title', topic_question_contract_ref: f.ref,
    package_snapshot: pkg,
    answerability_plan_ref: f.promotion.answerabilityPlanRef,
    package_draft_input_snapshot: { ...base.package_draft_input_snapshot,
      topic_question_contract_ref: f.ref, answerability_plan_ref: f.promotion.answerabilityPlanRef,
      question_contract: { ...base.package_draft_input_snapshot.question_contract, ...f.promotion.packageDraftInputSnapshot.question_contract },
      answerability_plan: { ...base.package_draft_input_snapshot.answerability_plan, ...f.plan } } });
  const { service } = makeSubject({ bundle: source, pkg, check: makeTraceCheck({ topic_question_contract_id: f.ref.ref_id,
    topic_question_contract_ref: f.ref, answerability_plan_ref: f.promotion.answerabilityPlanRef }) }, f.control);
  const snapshot = await service.createPromotionInputSnapshot({ v1b_to_v1c_input_bundle_id: source.v1b_to_v1c_input_bundle_id });
  assert.equal(snapshot.closure_status, 'ready_for_gate', JSON.stringify(snapshot.check_details));
  const binding = snapshot.check_details.find(item => item.check_key === 'n7_question_review')?.n7_question_review;
  assert.deepEqual(binding, f.binding);
  assert.equal((await service.getPromotionInputHandoff(snapshot.promotion_input_snapshot_id)).promotion_input_snapshot_id,
    snapshot.promotion_input_snapshot_id);
  assert.deepEqual(snapshot.source_bundle_snapshot, source);
});

test('current v2 review cannot hide frozen-envelope policy drift behind a recomputed hash', async () => {
  const f = await n7QuestionReviewV2OwnerFixture();
  assert.deepEqual(await f.control.getQuestionReviewBinding('title', f.ref), f.binding);
  const current = await f.checkpoints.findCurrentCheckpoint('title', 'question_contract');
  assert.ok(current);
  const envelope = await f.plane.getInputSnapshot(current.input_snapshot_id);
  assert.ok(envelope);
  envelope.payload.policy_version_id = 'workflow-v1';
  current.packet_hash = sha256Text(stableStringify(envelope.payload));
  await assert.rejects(f.control.getQuestionReviewBinding('title', f.ref), /frozen envelope/u);
});
