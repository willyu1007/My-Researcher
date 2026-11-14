import assert from 'node:assert/strict';
import test from 'node:test';

import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type {
  TopicSelectionTopicQuestionAnswerabilityPlanRecord,
  TopicSelectionTopicQuestionContractRecord,
  TopicSelectionTopicQuestionEvidenceRefRecord,
  TopicSelectionTopicQuestionFalsificationConditionRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-topic-question-contracts';
import type {
  TopicSelectionAssessTopicValueRunRecord,
  TopicSelectionTopicValueAssessmentInputSnapshotRecord,
  TopicSelectionTopicValueAssessmentRecord,
  TopicSelectionTopicValueEvidenceRefRecord,
  TopicSelectionValueDispositionDecisionRecord,
  TopicSelectionValueReasoningMemoRecord,
  TopicSelectionV1bPackageDraftInput,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-value-assessment-contracts';

import { AppError } from '../errors/app-error.js';
import { InMemoryTopicSelectionV1bTopicPackageRepository } from '../repositories/in-memory-topic-selection-v1b-topic-package-repository.js';
import type {
  TopicSelectionTopicValueAssessmentPersistence,
  TopicSelectionValueDispositionDecisionPersistence,
  TopicSelectionV1bValueAssessmentRepository,
} from '../repositories/topic-selection-v1b-value-assessment.repository.js';
import { TopicSelectionV1bTopicPackageService } from './topic-selection-v1b-topic-package-service.js';

const NOW = '2026-05-14T10:00:00.000Z';
const TITLE_CARD_ID = 'title_card_t058';

function ref(refType: string, refId: string, versionId: string | null = null): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: TITLE_CARD_ID,
    version_id: versionId,
  };
}

function makeIdFactory() {
  const counters = new Map<string, number>();
  return (prefix: string) => {
    const next = (counters.get(prefix) ?? 0) + 1;
    counters.set(prefix, next);
    return `${prefix}_${next}`;
  };
}

class StubValueAssessmentRepository implements TopicSelectionV1bValueAssessmentRepository {
  async listDispositionDecisionsByTitleCardId(): Promise<TopicSelectionValueDispositionDecisionRecord[]> {
    return [];
  }

  readonly decisions = new Map<string, TopicSelectionValueDispositionDecisionRecord>();

  constructor(decisions: TopicSelectionValueDispositionDecisionRecord[]) {
    for (const decision of decisions) {
      this.decisions.set(decision.value_disposition_decision_id, decision);
    }
  }

  async createAssessmentRun(): Promise<TopicSelectionAssessTopicValueRunRecord> {
    throw new Error('not implemented');
  }

  async findAssessmentRunById(): Promise<TopicSelectionAssessTopicValueRunRecord | null> {
    throw new Error('not implemented');
  }

  async createAssessmentWithMemo(): Promise<TopicSelectionTopicValueAssessmentPersistence> {
    throw new Error('not implemented');
  }

  async findAssessmentById(): Promise<TopicSelectionTopicValueAssessmentRecord | null> {
    throw new Error('not implemented');
  }

  async listAssessmentsByTitleCardId(): Promise<TopicSelectionTopicValueAssessmentRecord[]> {
    return [];
  }

  async findInputSnapshotById(): Promise<TopicSelectionTopicValueAssessmentInputSnapshotRecord | null> {
    throw new Error('not implemented');
  }

  async findReasoningMemoById(): Promise<TopicSelectionValueReasoningMemoRecord | null> {
    throw new Error('not implemented');
  }

  async listEvidenceRefsByAssessmentId(): Promise<TopicSelectionTopicValueEvidenceRefRecord[]> {
    throw new Error('not implemented');
  }

  async createDispositionDecision(
    persistence: TopicSelectionValueDispositionDecisionPersistence,
  ): Promise<TopicSelectionValueDispositionDecisionRecord> {
    this.decisions.set(
      persistence.decision.value_disposition_decision_id,
      persistence.decision,
    );
    return persistence.decision;
  }

  async findDispositionDecisionById(
    decisionId: string,
  ): Promise<TopicSelectionValueDispositionDecisionRecord | null> {
    return this.decisions.get(decisionId) ?? null;
  }

  async patchDispositionDecisionOutputTopicPackage(
    decisionId: string,
    outputTopicPackageId: string,
  ): Promise<TopicSelectionValueDispositionDecisionRecord> {
    const decision = this.decisions.get(decisionId);
    if (!decision) {
      throw new Error(`ValueDispositionDecision ${decisionId} not found.`);
    }
    const next = {
      ...decision,
      output_topic_package_id: outputTopicPackageId,
    };
    this.decisions.set(decisionId, next);
    return next;
  }
}

function makeAssessment(): TopicSelectionTopicValueAssessmentRecord {
  return {
    topic_value_assessment_id: 'topic_value_assessment_1',
    workspace_id: null,
    title_card_id: TITLE_CARD_ID,
    topic_question_id: 'topic_question_1',
    topic_question_contract_id: 'topic_question_contract_1',
    research_record_id: 'topic_research_record_value_1',
    source_research_slice_id: 'research_slice_1',
    source_research_slice_version: 'v1',
    assess_topic_value_run_id: 'assess_topic_value_run_1',
    topic_value_input_snapshot_id: 'topic_value_input_snapshot_1',
    value_reasoning_memo_id: 'value_reasoning_memo_1',
    active_disposition_decision_id: 'value_disposition_decision_1',
    readiness_status: 'ready',
    freshness_status: 'current',
    strongest_claim_if_success: 'The workflow improves trace completeness in offline replay.',
    fallback_claim_if_success: 'The workflow exposes trace gaps earlier than manual planning.',
    hard_gates: [
      {
        gate_key: 'value_signal',
        verdict: 'pass',
        severity: 'info',
        overridable_with_risk: false,
        rationale: 'Value signal is positive.',
        refs: [ref('evidence_unit', 'support_1')],
      },
      {
        gate_key: 'non_solved_sanity',
        verdict: 'pass',
        severity: 'info',
        overridable_with_risk: false,
        rationale: 'No solved baseline found.',
        refs: [ref('evidence_unit', 'baseline_1')],
      },
      {
        gate_key: 'answerability_sanity',
        verdict: 'pass',
        severity: 'info',
        overridable_with_risk: false,
        rationale: 'Answerability plan is concrete.',
        refs: [ref('evidence_unit', 'support_1')],
      },
      {
        gate_key: 'feasibility_sanity',
        verdict: 'pass',
        severity: 'info',
        overridable_with_risk: false,
        rationale: 'Feasible with local replay.',
        refs: [ref('evidence_unit', 'support_1')],
      },
      {
        gate_key: 'evidence_sanity',
        verdict: 'pass',
        severity: 'info',
        overridable_with_risk: false,
        rationale: 'Evidence refs are inherited.',
        refs: [ref('evidence_unit', 'support_1')],
      },
      {
        gate_key: 'claim_ceiling_fit',
        verdict: 'pass',
        severity: 'info',
        overridable_with_risk: false,
        rationale: 'Claim stays within ceiling.',
        refs: [ref('evidence_unit', 'support_1')],
      },
    ],
    dimension_scores: [
      'significance',
      'originality',
      'answerability',
      'feasibility',
      'claim_ceiling_fit',
      'reviewer_risk',
      'effort_to_value_fit',
      'strategic_fit',
      'negative_memory_check',
    ].map((dimension) => ({
      dimension_key: dimension as TopicSelectionTopicValueAssessmentRecord['dimension_scores'][number]['dimension_key'],
      score: 80,
      rationale: `${dimension} is sufficient.`,
      evidence_refs: [ref('evidence_unit', 'support_1')],
      uncertainty: 'medium',
    })),
    risk_penalty: {},
    reviewer_objections: ['Trace completeness may not transfer to live review.'],
    ceiling_case: 'Reviewer-aligned planning feasibility.',
    base_case: 'Earlier trace gap detection.',
    floor_case: 'Clearer audit artifacts.',
    legacy_verdict: 'refine',
    total_score: 82,
    value_summary: 'The question is valuable enough for a draft package.',
    confidence: 0.82,
    accepted_risk_refs: [ref('accepted_risk', 'risk_1')],
    blocker_refs: [],
    risk_notes: ['Evidence freshness can drift.'],
    trace_snapshot_id: 'trace_snapshot_value_1',
    workflow_run_id: 'workflow_run_value_1',
    gate_result_id: 'gate_result_value_1',
    transition_attempt_id: 'transition_value_1',
    artifact_refs: [],
    created_at: NOW,
    updated_at: NOW,
  };
}

function makeMemo(): TopicSelectionValueReasoningMemoRecord {
  return {
    value_reasoning_memo_id: 'value_reasoning_memo_1',
    workspace_id: null,
    title_card_id: TITLE_CARD_ID,
    topic_value_assessment_id: 'topic_value_assessment_1',
    topic_question_contract_id: 'topic_question_contract_1',
    recommendation: 'advance_to_package',
    value_thesis: 'A trace-ready workflow can make reviewer-facing evidence gaps visible before commitment.',
    significance: 'Reviewer-aligned evidence workflows are a recurring paper-engineering bottleneck.',
    originality: 'The package emphasizes trace completeness rather than prose generation.',
    claim_leverage: 'Claims remain bounded to offline replay feasibility.',
    reviewer_risks: ['Reviewers may require stronger live workflow evidence.'],
    effort_to_value: 'The work fits the available local corpus and replay budget.',
    strategic_fit: 'The package aligns with local-first paper engineering.',
    negative_memory_check: 'No negative memory blocks this draft.',
    evidence_backed_rationale: 'All claims cite inherited evidence refs.',
    top_objections: ['Offline replay may not generalize.'],
    uncertainty: 'Medium uncertainty from evidence freshness.',
    disposition_bridge: 'Advance only to draft package, not promotion.',
    requires_critic_review: false,
    critic_triggers: [],
    cited_refs: [ref('evidence_unit', 'support_1')],
    created_by_workflow_run_id: 'workflow_run_value_1',
    artifact_refs: [],
    created_at: NOW,
  };
}

function makeQuestionContract(
  overrides: Partial<TopicSelectionTopicQuestionContractRecord> = {},
): TopicSelectionTopicQuestionContractRecord {
  return {
    topic_question_contract_id: 'topic_question_contract_1',
    workspace_id: null,
    title_card_id: TITLE_CARD_ID,
    topic_question_id: 'topic_question_1',
    version: 'v1',
    answerability_plan_id: 'answerability_plan_1',
    source_research_slice_id: 'research_slice_1',
    source_research_slice_version: 'v1',
    source_candidate_id: 'topic_question_candidate_1',
    selection_decision_id: 'topic_question_selection_1',
    input_snapshot_ref: ref('input_snapshot', 'question_input_1'),
    contract_hash: 'contract_hash_1',
    main_question: 'Can a local-first assistant improve trace completeness for reviewer-aligned evidence planning?',
    question_type: 'system',
    contribution_hypothesis: 'system',
    target_setting: 'Offline paper-engineering workflows.',
    target_community: 'LLM systems researchers',
    expected_claim: 'The workflow improves trace completeness in offline replay.',
    fallback_claim: 'The workflow exposes trace gaps earlier than manual planning.',
    max_claim_strength: 'Offline replay feasibility and trace completeness.',
    evaluation_route: 'Replay frozen evidence snapshots.',
    claim_ceiling: 'Can claim reviewer-aligned planning feasibility, not production superiority.',
    prohibited_claims: ['production superiority'],
    required_evidence_categories: ['support', 'baseline', 'challenge'],
    allowed_refinements: ['narrow metric scope'],
    stop_reopen_conditions: ['new baseline solves the workflow'],
    accepted_risk_refs: [ref('accepted_risk', 'risk_1')],
    risk_notes: ['Evidence freshness can drift.'],
    status: 'active',
    created_by_workflow_run_id: 'workflow_run_question_1',
    artifact_refs: [],
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  };
}

function makeAnswerabilityPlan(): TopicSelectionTopicQuestionAnswerabilityPlanRecord {
  return {
    topic_question_answerability_plan_id: 'answerability_plan_1',
    workspace_id: null,
    title_card_id: TITLE_CARD_ID,
    topic_question_id: 'topic_question_1',
    topic_question_contract_id: 'topic_question_contract_1',
    answerability_verdict: 'answerable',
    datasets_or_resources: ['frozen evidence snapshots'],
    metrics: ['trace completeness'],
    baselines: ['manual spreadsheet planning'],
    ablations_or_comparisons: ['with and without trace boundary checks'],
    evaluation_setting: 'Offline replay.',
    dependency_risks: ['Snapshot coverage can drift.'],
    open_dependencies: [],
    known_gaps: ['Need later live workflow validation.'],
    required_evidence_refs: [ref('evidence_unit', 'support_1')],
    created_at: NOW,
  };
}

function makeEvidenceRef(): TopicSelectionTopicQuestionEvidenceRefRecord {
  return {
    topic_question_evidence_ref_id: 'topic_question_evidence_ref_1',
    workspace_id: null,
    title_card_id: TITLE_CARD_ID,
    topic_question_id: 'topic_question_1',
    topic_question_contract_id: 'topic_question_contract_1',
    evidence_ref: ref('evidence_unit', 'support_1'),
    evidence_role: 'support',
    mapped_question_part: 'trace completeness',
    rationale: 'Supports the package claim.',
    source_locator_snapshot: {},
    created_at: NOW,
  };
}

function makeFalsificationCondition(): TopicSelectionTopicQuestionFalsificationConditionRecord {
  return {
    topic_question_falsification_condition_id: 'falsification_condition_1',
    workspace_id: null,
    title_card_id: TITLE_CARD_ID,
    topic_question_contract_id: 'topic_question_contract_1',
    condition_type: 'solved_by_baseline',
    severity: 'hard',
    statement: 'A manual baseline already reaches complete trace coverage.',
    trigger_evidence_refs: [ref('evidence_unit', 'baseline_1')],
    trigger_source_refs: [ref('search_run', 'search_run_1')],
    related_contract_fields: ['evaluation_route'],
    expected_action: 'drop',
    check_timing: 'before_promotion',
    confidence: 'medium',
    status: 'active',
    created_at: NOW,
  };
}

function makePackageDraftInput(
  overrides: Partial<TopicSelectionV1bPackageDraftInput> = {},
): TopicSelectionV1bPackageDraftInput {
  const assessment = makeAssessment();
  const memo = makeMemo();
  const questionContract = makeQuestionContract();
  const answerabilityPlan = makeAnswerabilityPlan();
  const decisionWithoutPackage: Omit<TopicSelectionValueDispositionDecisionRecord, 'package_draft_input'> = {
    value_disposition_decision_id: 'value_disposition_decision_1',
    workspace_id: null,
    title_card_id: TITLE_CARD_ID,
    topic_value_assessment_id: assessment.topic_value_assessment_id,
    topic_question_contract_id: questionContract.topic_question_contract_id,
    value_reasoning_memo_id: memo.value_reasoning_memo_id,
    decision: 'advance_to_package',
    decided_by: 'system',
    decision_rationale: 'Value gates passed.',
    required_actions: [],
    loopback_target_ref: null,
    blocking_contexts: [],
    accepted_risk_refs: [ref('accepted_risk', 'risk_1')],
    blocker_refs: [],
    output_topic_package_id: null,
    status: 'active',
    is_current: true,
    input_snapshot_id: 'input_snapshot_decision_1',
    workflow_run_id: 'workflow_run_decision_1',
    gate_result_id: 'gate_result_decision_1',
    transition_attempt_id: 'transition_decision_1',
    artifact_refs: [],
    created_at: NOW,
  };
  return {
    topic_value_assessment_ref: ref('topic_value_assessment', assessment.topic_value_assessment_id),
    value_reasoning_memo_ref: ref('value_reasoning_memo', memo.value_reasoning_memo_id),
    value_disposition_decision_ref: ref('value_disposition_decision', decisionWithoutPackage.value_disposition_decision_id),
    topic_question_ref: ref('topic_question', 'topic_question_1'),
    topic_question_contract_ref: ref('topic_question_contract', questionContract.topic_question_contract_id, 'v1'),
    answerability_plan_ref: ref('topic_question_answerability_plan', answerabilityPlan.topic_question_answerability_plan_id),
    research_slice_ref: ref('research_slice', 'research_slice_1', 'v1'),
    validated_need_refs: [ref('validated_need', 'validated_need_1')],
    evidence_refs: [makeEvidenceRef()],
    boundary_refs: [],
    assumption_refs: [],
    falsification_conditions: [makeFalsificationCondition()],
    accepted_risk_refs: [ref('accepted_risk', 'risk_1')],
    memory_suggestion_refs: [ref('memory_suggestion', 'memory_1')],
    recheck_request_refs: [ref('recheck_request', 'recheck_1')],
    topic_value_assessment: assessment,
    value_reasoning_memo: memo,
    value_disposition_decision: decisionWithoutPackage,
    question_contract: questionContract,
    answerability_plan: answerabilityPlan,
    research_slice_snapshot: {
      research_slice_id: 'research_slice_1',
      slice_statement: 'Develop and evaluate a local-first assistant for reviewer-aligned evidence planning.',
      evaluation_path: 'Offline replay plus reviewer rubric scoring.',
      non_goals: ['production deployment'],
    },
    ...overrides,
  };
}

function makeDecision(
  packageInput: TopicSelectionV1bPackageDraftInput,
  overrides: Partial<TopicSelectionValueDispositionDecisionRecord> = {},
): TopicSelectionValueDispositionDecisionRecord {
  return {
    ...packageInput.value_disposition_decision,
    package_draft_input: packageInput,
    ...overrides,
  };
}

function makeSubject(decision: TopicSelectionValueDispositionDecisionRecord) {
  const valueRepository = new StubValueAssessmentRepository([decision]);
  const packageRepository = new InMemoryTopicSelectionV1bTopicPackageRepository(valueRepository);
  const service = new TopicSelectionV1bTopicPackageService({
    repository: packageRepository,
    valueAssessmentRepository: valueRepository,
    // Isolated consumer fixture; native admission is qualified by the real harness/HTTP chain.
    valueAdmissionOwner: async input => { assert.ok(input.topic_value_assessment_ref.ref_id); },
    idFactory: makeIdFactory(),
    now: () => NOW,
  });
  return { service, valueRepository, packageRepository };
}

test('a replacement package for the same assessment supersedes the prior package and bundle', async () => {
  const firstInput = makePackageDraftInput();
  const firstDecision = makeDecision(firstInput);
  const { service, valueRepository, packageRepository } = makeSubject(firstDecision);
  const first = await service.createDraftPackage({
    value_disposition_decision_id: firstDecision.value_disposition_decision_id,
  });

  const secondDecisionId = 'value_disposition_decision_2';
  const secondInput = makePackageDraftInput();
  secondInput.value_disposition_decision_ref = ref('value_disposition_decision', secondDecisionId);
  secondInput.value_disposition_decision = {
    ...secondInput.value_disposition_decision,
    value_disposition_decision_id: secondDecisionId,
  };
  const secondDecision = makeDecision(secondInput);
  valueRepository.decisions.set(secondDecisionId, secondDecision);

  const second = await service.createDraftPackage({
    value_disposition_decision_id: secondDecisionId,
  });
  const priorPackage = await service.getDraftPackage(first.topic_package.topic_package_id);
  const priorBundle = await packageRepository.findV1cInputBundleByPackageId(
    first.topic_package.topic_package_id,
  );

  assert.equal(priorPackage.package_readiness_status, 'superseded');
  assert.equal(priorBundle?.bundle_status, 'superseded');
  assert.equal(second.topic_package.package_readiness_status, 'ready_for_promotion_review');
  await assert.rejects(
    () => service.publishV1cInputBundle({
      topic_package_id: first.topic_package.topic_package_id,
    }),
    (error) => error instanceof AppError && /Only ready package drafts/.test(error.message),
  );
});

test('boundary conflicts create revision-needed package without v1c bundle', async () => {
  const base = makePackageDraftInput();
  const conflictedContract = makeQuestionContract({
    expected_claim: 'Supports production deployment.',
    prohibited_claims: ['production deployment'],
  });
  const packageInput = makePackageDraftInput({
    question_contract: conflictedContract,
  });
  packageInput.topic_value_assessment = {
    ...base.topic_value_assessment,
    strongest_claim_if_success: 'Supports production deployment.',
  };
  const decision = makeDecision(packageInput);
  const { service } = makeSubject(decision);

  const result = await service.createDraftPackage({
    value_disposition_decision_id: decision.value_disposition_decision_id,
  });

  assert.equal(result.topic_package.package_readiness_status, 'needs_revision');
  assert.equal(result.package_trace_boundary_check.check_status, 'needs_revision');
  assert.equal(result.v1c_input_bundle, null);
  await assert.rejects(
    () => service.publishV1cInputBundle({
      topic_package_id: result.topic_package.topic_package_id,
    }),
    (error) => error instanceof AppError && /Only ready package drafts/.test(error.message),
  );
});
