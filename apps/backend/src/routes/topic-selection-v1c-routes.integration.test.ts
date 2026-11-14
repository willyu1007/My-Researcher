import { TopicSelectionCodexCliRunnerService } from '../services/topic-selection-codex-cli-runner-service.js';
import { TopicSelectionAgentOrchestratorService } from '../services/topic-selection-agent-orchestrator-service.js';
import { createDefaultTopicSelectionModelProfileRegistry, TopicSelectionModelProfileRegistryService } from '../services/topic-selection-model-profile-registry-service.js';
import { TopicSelectionV1cN6FeedbackNormalizationRuntimeService } from '../services/topic-selection-v1c-n6-feedback-normalization-runtime-service.js';
import { TOPIC_SELECTION_RISK_FINDING_CONTRACT_VERSION } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type { TopicSelectionPromotionConditionCandidate } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-promotion-gate-contracts';
import { promotionDebateRoleOutputs } from '../services/test-fixtures/topic-selection-v1c-promotion-debate.fixture.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify, { type FastifyInstance } from 'fastify';

import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type {
  TopicSelectionPackageTraceBoundaryCheckRecord,
  TopicSelectionTopicPackageReadinessAssessmentRecord,
  TopicSelectionTopicPackageRecord,
  TopicSelectionV1bToV1cInputBundleRecord,
  TopicSelectionV1bTopicPackageCreationResult,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-topic-package-contracts';
import type {
  TopicSelectionTopicQuestionEvidenceRefRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-topic-question-contracts';
import type {
  CreatePaperProjectRequest,
  CreatePaperProjectResponse,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-project-contracts';

import { TopicSelectionV1cController } from '../controllers/topic-selection-v1c-controller.js';
import { InMemoryTopicSelectionOfflineEvaluationReplayRepository } from '../repositories/in-memory-topic-selection-offline-evaluation-replay-repository.js';
import { InMemoryTopicSelectionV1cDownstreamFeedbackRecheckRepository } from '../repositories/in-memory-topic-selection-v1c-downstream-feedback-recheck-repository.js';
import { InMemoryTopicSelectionV1cHumanPromotionDecisionRepository } from '../repositories/in-memory-topic-selection-v1c-human-promotion-decision-repository.js';
import { InMemoryTopicSelectionV1cPaperProjectBridgeRepository } from '../repositories/in-memory-topic-selection-v1c-paper-project-bridge-repository.js';
import { InMemoryTopicSelectionV1cPromotionGateRepository } from '../repositories/in-memory-topic-selection-v1c-promotion-gate-repository.js';
import { InMemoryTopicSelectionV1cPromotionInputRepository } from '../repositories/in-memory-topic-selection-v1c-promotion-input-repository.js';
import type {
  TopicSelectionV1bTopicPackageAuthorityPersistence,
  TopicSelectionV1bTopicPackagePersistence,
  TopicSelectionV1bTopicPackageRepository,
} from '../repositories/topic-selection-v1b-topic-package.repository.js';
import { TopicSelectionOfflineEvaluationReplayService } from '../services/topic-selection-offline-evaluation-replay-service.js';
import { sha256Text, stableStringify } from '../services/literature-content-processing-utils.js';
import type { TopicSelectionDownstreamRecheckSink } from '../services/topic-selection-v1c-downstream-feedback-recheck-service.js';
import { TopicSelectionV1cDownstreamFeedbackRecheckService } from '../services/topic-selection-v1c-downstream-feedback-recheck-service.js';
import { TopicSelectionV1cHumanPromotionDecisionService } from '../services/topic-selection-v1c-human-promotion-decision-service.js';
import { TopicSelectionV1cPaperProjectBridgeService } from '../services/topic-selection-v1c-paper-project-bridge-service.js';
import { TopicSelectionV1cPromotionGateService } from '../services/topic-selection-v1c-promotion-gate-service.js';
import { TopicSelectionControlPlaneService } from '../services/topic-selection-control-plane-service.js';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { InMemoryTopicSelectionResearchCheckpointRepository } from '../repositories/in-memory-topic-selection-research-checkpoint-repository.js';
import { TopicSelectionV1cN2BoundedDebateRuntimeService } from '../services/topic-selection-v1c-n2-bounded-debate-runtime-service.js';
import { TopicSelectionV1cN2BoundedDebateAdmissionService } from '../services/topic-selection-v1c-n2-bounded-debate-admission-service.js';
import { TopicSelectionV1cN2BoundedDebateCoordinatorService } from '../services/topic-selection-v1c-n2-bounded-debate-coordinator-service.js';
import { TopicSelectionV1cN4DelegatedPromotionDecisionRuntimeService } from '../services/topic-selection-v1c-n4-delegated-promotion-decision-runtime-service.js';
import { TopicSelectionV1cN4DelegatedPromotionDecisionAdmissionService } from '../services/topic-selection-v1c-n4-delegated-promotion-decision-admission-service.js';
import { TopicSelectionV1cN4DelegatedPromotionDecisionService } from '../services/topic-selection-v1c-n4-delegated-promotion-decision-service.js';
import { TopicSelectionV1cPromotionInputService } from '../services/topic-selection-v1c-promotion-input-service.js';
import { registerTopicSelectionV1cRoutes } from './topic-selection-v1c-routes.js';
import { TopicSelectionResearchCheckpointService } from '../services/topic-selection-research-checkpoint-service.js';
import { createAdvancingTopicSelectionCheckpointControlFixture } from '../services/test-fixtures/topic-selection-v1c-checkpoint-control.fixture.js';

const NOW = '2026-05-16T00:00:00.000Z';

function uniqueId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

function ref(
  refType: string,
  refId: string,
  titleCardId = 'title_card_v1c_route',
  versionId: string | null = null,
): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: titleCardId,
    version_id: versionId,
  };
}

function assertStatus(response: { statusCode: number; body: string }, expected: number): void {
  if (response.statusCode !== expected) {
    assert.fail(`Expected HTTP ${expected}, received ${response.statusCode}: ${response.body}`);
  }
}

class SeededTopicPackageRepository implements TopicSelectionV1bTopicPackageRepository {
  constructor(
    readonly topicPackage: TopicSelectionTopicPackageRecord,
    readonly traceBoundaryCheck: TopicSelectionPackageTraceBoundaryCheckRecord,
    readonly readinessAssessment: TopicSelectionTopicPackageReadinessAssessmentRecord,
    readonly v1cInputBundle: TopicSelectionV1bToV1cInputBundleRecord,
  ) {}

  async createDraftPackage(
    _persistence: TopicSelectionV1bTopicPackagePersistence,
  ): Promise<TopicSelectionV1bTopicPackageCreationResult> {
    throw new Error('SeededTopicPackageRepository does not support creating draft packages.');
  }

  async createDraftPackageAuthority(
    _persistence: TopicSelectionV1bTopicPackageAuthorityPersistence,
  ): Promise<TopicSelectionV1bTopicPackageCreationResult> {
    throw new Error('SeededTopicPackageRepository does not support creating draft packages.');
  }

  async findPackageById(topicPackageId: string): Promise<TopicSelectionTopicPackageRecord | null> {
    return topicPackageId === this.topicPackage.topic_package_id ? this.topicPackage : null;
  }

  async listPackagesByTitleCardId(
    titleCardId: string,
  ): Promise<TopicSelectionTopicPackageRecord[]> {
    return this.topicPackage.title_card_id === titleCardId ? [this.topicPackage] : [];
  }

  async findPackageByValueDispositionDecisionId(
    valueDispositionDecisionId: string,
  ): Promise<TopicSelectionTopicPackageRecord | null> {
    return valueDispositionDecisionId === this.topicPackage.value_disposition_decision_id
      ? this.topicPackage
      : null;
  }

  async findTraceBoundaryCheckById(
    traceBoundaryCheckId: string,
  ): Promise<TopicSelectionPackageTraceBoundaryCheckRecord | null> {
    return traceBoundaryCheckId === this.traceBoundaryCheck.package_trace_boundary_check_id
      ? this.traceBoundaryCheck
      : null;
  }

  async findReadinessAssessmentById(
    readinessAssessmentId: string,
  ): Promise<TopicSelectionTopicPackageReadinessAssessmentRecord | null> {
    return readinessAssessmentId === this.readinessAssessment.package_readiness_assessment_id
      ? this.readinessAssessment
      : null;
  }

  async findV1cInputBundleById(
    v1bToV1cInputBundleId: string,
  ): Promise<TopicSelectionV1bToV1cInputBundleRecord | null> {
    return v1bToV1cInputBundleId === this.v1cInputBundle.v1b_to_v1c_input_bundle_id
      ? this.v1cInputBundle
      : null;
  }

  async findV1cInputBundleByPackageId(
    topicPackageId: string,
  ): Promise<TopicSelectionV1bToV1cInputBundleRecord | null> {
    return topicPackageId === this.topicPackage.topic_package_id ? this.v1cInputBundle : null;
  }
}

class NullRecheckSink implements TopicSelectionDownstreamRecheckSink {
  async recordDownstreamFeedback() {
    return {
      event: null,
      impact: null,
      queue_item: null,
    };
  }
}

class RecordingPaperProjectGateway {
  readonly createCalls: CreatePaperProjectRequest[] = [];
  readonly deleteCalls: string[] = [];
  private readonly papers = new Map<string, CreatePaperProjectResponse>();

  async createPaperProject(input: CreatePaperProjectRequest): Promise<CreatePaperProjectResponse> {
    this.createCalls.push(input);
    const paperId = `paper_project_route_${this.createCalls.length}`;
    const response: CreatePaperProjectResponse = {
      paper_id: paperId,
      status: 'active',
      paper_active_sp_full: null,
      paper_active_sp_partial: null,
      created_at: NOW,
    };
    this.papers.set(paperId, response);
    return response;
  }

  async deletePaperProject(paperId: string): Promise<void> {
    this.deleteCalls.push(paperId);
    this.papers.delete(paperId);
  }

  hasPaperProject(paperId: string): boolean {
    return this.papers.has(paperId);
  }
}

function makeSeededTopicPackageRepository(suffix: string, withRisk = false): SeededTopicPackageRepository {
  const titleCardId = `title_card_${suffix}`;
  const topicPackageId = `topic_package_${suffix}`;
  const packageVersion = 'v1';
  const traceBoundaryCheckId = `package_trace_boundary_check_${suffix}`;
  const readinessAssessmentId = `package_readiness_assessment_${suffix}`;
  const v1cInputBundleId = `v1b_to_v1c_input_bundle_${suffix}`;
  const topicPackageRef = ref('topic_package', topicPackageId, titleCardId, packageVersion);
  const traceBoundaryCheckRef = ref('package_trace_boundary_check', traceBoundaryCheckId, titleCardId, packageVersion);
  const readinessAssessmentRef = ref('topic_package_readiness_assessment', readinessAssessmentId, titleCardId, packageVersion);
  const topicValueAssessmentRef = ref('topic_value_assessment', `topic_value_assessment_${suffix}`, titleCardId);
  const valueReasoningMemoRef = ref('value_reasoning_memo', `value_reasoning_memo_${suffix}`, titleCardId);
  const valueDispositionDecisionRef = ref('value_disposition_decision', `value_disposition_decision_${suffix}`, titleCardId);
  const topicQuestionRef = ref('topic_question', `topic_question_${suffix}`, titleCardId);
  const topicQuestionContractRef = ref('topic_question_contract', `topic_question_contract_${suffix}`, titleCardId);
  const answerabilityPlanRef = ref('topic_question_answerability_plan', `answerability_plan_${suffix}`, titleCardId);
  const researchSliceRef = ref('research_slice', `research_slice_${suffix}`, titleCardId, packageVersion);
  const validatedNeedRefs = [ref('validated_need', `validated_need_${suffix}`, titleCardId)];
  const evidenceFunctionalRef = ref('evidence_unit', `evidence_unit_${suffix}`, titleCardId);
  const evidenceRefs: TopicSelectionTopicQuestionEvidenceRefRecord[] = [
    {
      topic_question_evidence_ref_id: `topic_question_evidence_ref_${suffix}`,
      workspace_id: null,
      title_card_id: titleCardId,
      topic_question_id: topicQuestionRef.ref_id,
      topic_question_contract_id: topicQuestionContractRef.ref_id,
      evidence_ref: evidenceFunctionalRef,
      evidence_role: 'support',
      mapped_question_part: 'main_question',
      rationale: 'Supports the reviewer-facing topic promotion claim.',
      source_locator_snapshot: {},
      created_at: NOW,
    },
  ];
  const topicPackage: TopicSelectionTopicPackageRecord = {
    topic_package_id: topicPackageId,
    workspace_id: null,
    title_card_id: titleCardId,
    research_record_id: `research_record_${suffix}`,
    topic_question_id: topicQuestionRef.ref_id,
    topic_question_contract_id: topicQuestionContractRef.ref_id,
    topic_value_assessment_id: topicValueAssessmentRef.ref_id,
    value_reasoning_memo_id: valueReasoningMemoRef.ref_id,
    value_disposition_decision_id: valueDispositionDecisionRef.ref_id,
    research_slice_id: researchSliceRef.ref_id,
    research_slice_version: packageVersion,
    package_version: packageVersion,
    package_readiness_status: 'ready_for_promotion_review',
    topic_package_ref: topicPackageRef,
    topic_value_assessment_ref: topicValueAssessmentRef,
    value_reasoning_memo_ref: valueReasoningMemoRef,
    value_disposition_decision_ref: valueDispositionDecisionRef,
    topic_question_ref: topicQuestionRef,
    topic_question_contract_ref: topicQuestionContractRef,
    answerability_plan_ref: answerabilityPlanRef,
    research_slice_ref: researchSliceRef,
    validated_need_refs: validatedNeedRefs,
    evidence_refs: evidenceRefs,
    selected_evidence_refs: [evidenceFunctionalRef],
    accepted_risk_refs: withRisk ? [ref('accepted_risk', `accepted_risk_${suffix}`, titleCardId)] : [],
    blocker_refs: [],
    memory_suggestion_refs: [],
    recheck_request_refs: [],
    title_candidates: ['Reviewer-aligned topic promotion bridge'],
    research_background: 'Reviewer-facing topic promotion needs traceable claims and evidence.',
    contribution_summary: 'A focused contribution summary for paper engineering workflows.',
    candidate_methods: ['offline replay', 'manual review'],
    evaluation_plan: 'Evaluate trace completeness and reviewer alignment on frozen cases.',
    key_risks: ['Evidence freshness drift.'],
    non_goals: ['Do not claim production deployment superiority.'],
    selected_literature_evidence_ids: ['LIT-v1c-route'],
    package_payload: {
      claim_ceiling: 'Can claim reviewer-aligned planning feasibility, not production superiority.',
      prohibited_claims: ['production deployment superiority'],
      contribution_summary: 'A focused contribution summary for paper engineering workflows.',
      evaluation_plan: 'Evaluate trace completeness and reviewer alignment on frozen cases.',
    },
    trace_boundary_check_id: traceBoundaryCheckId,
    readiness_assessment_id: readinessAssessmentId,
    v1c_input_bundle_id: v1cInputBundleId,
    trace_snapshot_id: `trace_snapshot_${suffix}`,
    input_snapshot_id: `input_snapshot_${suffix}`,
    workflow_run_id: `workflow_run_${suffix}`,
    gate_result_id: `readiness_gate_result_${suffix}`,
    transition_attempt_id: `chain_transition_attempt_${suffix}`,
    artifact_refs: [ref('artifact_ref', `artifact_ref_package_${suffix}`, titleCardId)],
    created_by: 'system',
    created_at: NOW,
    updated_at: NOW,
  };
  const traceBoundaryCheck: TopicSelectionPackageTraceBoundaryCheckRecord = {
    package_trace_boundary_check_id: traceBoundaryCheckId,
    workspace_id: null,
    title_card_id: titleCardId,
    topic_package_id: topicPackageId,
    value_disposition_decision_id: valueDispositionDecisionRef.ref_id,
    topic_value_assessment_id: topicValueAssessmentRef.ref_id,
    topic_question_contract_id: topicQuestionContractRef.ref_id,
    research_slice_id: researchSliceRef.ref_id,
    check_status: 'passed',
    package_ref: topicPackageRef,
    topic_value_assessment_ref: topicValueAssessmentRef,
    value_reasoning_memo_ref: valueReasoningMemoRef,
    value_disposition_decision_ref: valueDispositionDecisionRef,
    topic_question_ref: topicQuestionRef,
    topic_question_contract_ref: topicQuestionContractRef,
    answerability_plan_ref: answerabilityPlanRef,
    research_slice_ref: researchSliceRef,
    validated_need_refs: validatedNeedRefs,
    evidence_refs: [evidenceFunctionalRef],
    accepted_risk_refs: withRisk ? [ref('accepted_risk', `accepted_risk_${suffix}`, titleCardId)] : [],
    blocker_refs: [],
    recheck_request_refs: [],
    missing_ref_codes: [],
    new_ref_codes: [],
    boundary_conflict_codes: [],
    carry_forward_codes: [],
    trace_issues: [],
    boundary_issues: [],
    narrative_consistency: {},
    input_snapshot_id: `input_snapshot_trace_${suffix}`,
    workflow_run_id: `workflow_run_trace_${suffix}`,
    gate_result_id: `readiness_gate_result_trace_${suffix}`,
    transition_attempt_id: `chain_transition_attempt_trace_${suffix}`,
    artifact_refs: [ref('artifact_ref', `artifact_ref_trace_${suffix}`, titleCardId)],
    created_at: NOW,
  };
  const readinessAssessment: TopicSelectionTopicPackageReadinessAssessmentRecord = {
    package_readiness_assessment_id: readinessAssessmentId,
    workspace_id: null,
    title_card_id: titleCardId,
    topic_package_id: topicPackageId,
    value_disposition_decision_id: valueDispositionDecisionRef.ref_id,
    package_trace_boundary_check_id: traceBoundaryCheckId,
    package_version: packageVersion,
    package_readiness_status: 'ready_for_promotion_review',
    blockers: [],
    warnings: [],
    required_actions: [],
    accepted_risk_refs: withRisk ? [ref('accepted_risk', `accepted_risk_${suffix}`, titleCardId)] : [],
    blocker_refs: [],
    recheck_request_refs: [],
    input_snapshot_id: `input_snapshot_readiness_${suffix}`,
    workflow_run_id: `workflow_run_readiness_${suffix}`,
    gate_result_id: `readiness_gate_result_readiness_${suffix}`,
    transition_attempt_id: `chain_transition_attempt_readiness_${suffix}`,
    artifact_refs: [ref('artifact_ref', `artifact_ref_readiness_${suffix}`, titleCardId)],
    assessed_by: 'system',
    created_at: NOW,
  };
  const bundleHash = sha256Text(stableStringify({
    check_ref: traceBoundaryCheckRef,
    package_ref: topicPackageRef,
    package_version: packageVersion,
    readiness_ref: readinessAssessmentRef,
    value_disposition_decision_ref: valueDispositionDecisionRef,
  }));
  const v1cInputBundle: TopicSelectionV1bToV1cInputBundleRecord = {
    v1b_to_v1c_input_bundle_id: v1cInputBundleId,
    workspace_id: null,
    title_card_id: titleCardId,
    topic_package_id: topicPackageId,
    package_version: packageVersion,
    package_readiness_status: 'ready_for_promotion_review',
    bundle_status: 'ready_for_promotion_review',
    topic_package_ref: topicPackageRef,
    package_trace_boundary_check_ref: traceBoundaryCheckRef,
    package_readiness_assessment_ref: readinessAssessmentRef,
    topic_value_assessment_ref: topicValueAssessmentRef,
    value_reasoning_memo_ref: valueReasoningMemoRef,
    value_disposition_decision_ref: valueDispositionDecisionRef,
    topic_question_ref: topicQuestionRef,
    topic_question_contract_ref: topicQuestionContractRef,
    answerability_plan_ref: answerabilityPlanRef,
    research_slice_ref: researchSliceRef,
    validated_need_refs: validatedNeedRefs,
    evidence_refs: evidenceRefs,
    accepted_risk_refs: withRisk ? [ref('accepted_risk', `accepted_risk_${suffix}`, titleCardId)] : [],
    blocker_refs: [],
    memory_suggestion_refs: [],
    recheck_request_refs: [],
    readiness_check_refs: [traceBoundaryCheckRef, readinessAssessmentRef],
    package_snapshot: topicPackage,
    package_draft_input_snapshot: {
      question_contract: {
        claim_ceiling: 'Can claim reviewer-aligned planning feasibility, not production superiority.',
      },
      evaluation_plan: 'Evaluate trace completeness and reviewer alignment on frozen cases.',
    } as never,
    bundle_hash: bundleHash,
    input_snapshot_id: `input_snapshot_bundle_${suffix}`,
    workflow_run_id: `workflow_run_bundle_${suffix}`,
    gate_result_id: `readiness_gate_result_bundle_${suffix}`,
    transition_attempt_id: `chain_transition_attempt_bundle_${suffix}`,
    artifact_refs: [ref('artifact_ref', `artifact_ref_bundle_${suffix}`, titleCardId)],
    created_at: NOW,
  };
  return new SeededTopicPackageRepository(
    topicPackage,
    traceBoundaryCheck,
    readinessAssessment,
    v1cInputBundle,
  );
}

type V1cRouteHarness = {
  app: FastifyInstance;
  offlineReplayService: TopicSelectionOfflineEvaluationReplayService;
  paperProjectGateway: RecordingPaperProjectGateway;
  promotionInputService: TopicSelectionV1cPromotionInputService;
  humanPromotionRepository: InMemoryTopicSelectionV1cHumanPromotionDecisionRepository;
};

async function makeV1cRouteHarness(
  topicPackageRepository: TopicSelectionV1bTopicPackageRepository,
  checkpointControl: Pick<
    TopicSelectionResearchCheckpointService,
    'adaptExistingStageDecision' | 'assertCompleteCheckpointChain' | 'getPacket' | 'materializePromotionCheckpoint' | 'getQuestionReviewBinding'
  > = createAdvancingTopicSelectionCheckpointControlFixture(),
  codexCliRunner?: TopicSelectionCodexCliRunnerService,
): Promise<V1cRouteHarness> {
  const app = Fastify({ logger: false });
  app.setErrorHandler((error, _request, reply) => {
    if (typeof error === 'object' && error !== null && 'validation' in error) {
      reply.status(400).send({
        error: {
          code: 'INVALID_PAYLOAD',
          message: error instanceof Error ? error.message : 'Request payload failed schema validation.',
        },
      });
      return;
    }
    reply.status(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      },
    });
  });
  const controlPlane = new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository());
  const profiles = createDefaultTopicSelectionModelProfileRegistry();
  const modelProfileRegistry = new TopicSelectionModelProfileRegistryService({ registry: profiles });
  const cliOptions = codexCliRunner ? { modelProfileRegistry,
    agentOrchestrator: new TopicSelectionAgentOrchestratorService({ controlPlane, modelProfileRegistry, codexCliRunner, codexCliModelId: 'gpt-6-astra' }) } : undefined;
  const promotionInputService = new TopicSelectionV1cPromotionInputService({
    repository: new InMemoryTopicSelectionV1cPromotionInputRepository(),
    topicPackageRepository,
    checkpointControl,
    // Isolated consumer fixture; native admission is qualified by the real harness/HTTP chain.
    valueAdmissionOwner: async input => { assert.ok(input.question_contract); },
    now: () => NOW,
  });
  const promotionGateService = new TopicSelectionV1cPromotionGateService({
    repository: new InMemoryTopicSelectionV1cPromotionGateRepository(),
    promotionInputService,
    now: () => NOW,
  });
  const humanPromotionRepository = new InMemoryTopicSelectionV1cHumanPromotionDecisionRepository();
  const humanPromotionDecisionService = new TopicSelectionV1cHumanPromotionDecisionService({
    repository: humanPromotionRepository,
    promotionGateService,
    checkpointControl,
    now: () => NOW,
  });
  const paperProjectGateway = new RecordingPaperProjectGateway();
  const paperProjectBridgeService = new TopicSelectionV1cPaperProjectBridgeService({
    controlPlane,
    repository: new InMemoryTopicSelectionV1cPaperProjectBridgeRepository(),
    humanPromotionDecisionService,
    paperProjectGateway,
    checkpointControl,
    now: () => NOW,
  });
  const downstreamFeedbackRecheckService = new TopicSelectionV1cDownstreamFeedbackRecheckService({
    controlPlane, feedbackRuntime: new TopicSelectionV1cN6FeedbackNormalizationRuntimeService(controlPlane, cliOptions),
    repository: new InMemoryTopicSelectionV1cDownstreamFeedbackRecheckRepository(),
    paperProjectBridgeService,
    recheckRiskMemoryService: new NullRecheckSink(),
    now: () => NOW,
  });
  const offlineReplayService = new TopicSelectionOfflineEvaluationReplayService(
    new InMemoryTopicSelectionOfflineEvaluationReplayRepository(),
    { now: () => NOW },
  );
  const n2BoundedDebateRuntime = new TopicSelectionV1cN2BoundedDebateRuntimeService(
    new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository(), { now: () => NOW }),
  );
  const n2BoundedDebateCoordinator = new TopicSelectionV1cN2BoundedDebateCoordinatorService({
    runtime: n2BoundedDebateRuntime,
    admission: new TopicSelectionV1cN2BoundedDebateAdmissionService(n2BoundedDebateRuntime),
    gateService: promotionGateService,
    promotionInputService,
  });
  const n4DelegatedRuntime = new TopicSelectionV1cN4DelegatedPromotionDecisionRuntimeService(
    controlPlane, { ...cliOptions, resolveResearchContext: async handoff => ({ gate_check: handoff.gate_check }) },
  );
  const n4DelegatedPromotionDecisionService = new TopicSelectionV1cN4DelegatedPromotionDecisionService({
    controlPlane,
    runtime: n4DelegatedRuntime,
    admission: new TopicSelectionV1cN4DelegatedPromotionDecisionAdmissionService(n4DelegatedRuntime),
    gateService: promotionGateService,
    humanPromotionDecisionService,
  });
  const controller = new TopicSelectionV1cController(
    promotionInputService,
    promotionGateService,
    humanPromotionDecisionService,
    paperProjectBridgeService,
    downstreamFeedbackRecheckService,
    offlineReplayService,
    n2BoundedDebateCoordinator,
    n4DelegatedPromotionDecisionService,
  );
  await registerTopicSelectionV1cRoutes(app, controller);
  return { app, offlineReplayService, paperProjectGateway, promotionInputService, humanPromotionRepository };
}

async function seedAdvancingResearchCheckpoints(
  checkpointControl: TopicSelectionResearchCheckpointService,
  repository: SeededTopicPackageRepository,
): Promise<void> {
  const titleCardId = repository.topicPackage.title_card_id;
  const evidence = await checkpointControl.materializeCheckpoint({
    title_card_id: titleCardId,
    checkpoint_kind: 'evidence_landscape',
    target_ref: ref('evidence_map', `evidence_map_${titleCardId}`, titleCardId, 'v1'),
    target_snapshot_hash: 'a'.repeat(64),
    allowed_actions: ['advance', 'loopback'],
  });
  await checkpointControl.recordDecision(evidence.research_checkpoint_id, {
    decision_key: `route_evidence_decision_${titleCardId}`,
    decision: 'advance',
    actor: { actor_type: 'human', actor_id: 'route-reviewer' },
    confirmed_snapshot_hash: evidence.target_snapshot_hash,
    rationale: 'Reviewed current neighboring and disconfirming evidence.',
    review_payload: {
      review_kind: 'evidence_landscape',
      nearest_work_reviewed: true,
      disconfirming_evidence_reviewed: true,
      source_quality_reviewed: true,
      limitations: [],
    },
  });
  const gap = await checkpointControl.materializeCheckpoint({
    title_card_id: titleCardId,
    checkpoint_kind: 'gap_selection',
    target_ref: ref('need_candidate_arena', `need_candidate_arena_${titleCardId}`, titleCardId, 'v1'),
    target_snapshot_hash: 'b'.repeat(64),
    source_refs: [evidence.target_ref],
    allowed_actions: ['advance', 'loopback'],
  });
  await checkpointControl.adaptExistingStageDecision(gap.research_checkpoint_id, {
    decision_authority_ref: ref('human_confirmed_decision', `gap_decision_${titleCardId}`, titleCardId),
    confirmed_snapshot_hash: gap.target_snapshot_hash,
  });
  const question = await checkpointControl.materializeCheckpoint({
    title_card_id: titleCardId,
    checkpoint_kind: 'question_contract',
    target_ref: repository.topicPackage.topic_question_contract_ref,
    target_snapshot_hash: 'c'.repeat(64),
    source_refs: [gap.target_ref],
    allowed_actions: ['advance', 'loopback'],
  });
  await checkpointControl.recordDecision(question.research_checkpoint_id, {
    decision_key: `route_question_decision_${titleCardId}`,
    decision: 'advance',
    actor: { actor_type: 'human', actor_id: 'route-reviewer' },
    confirmed_snapshot_hash: question.target_snapshot_hash,
    rationale: 'Reviewed mechanism, proxy, confounds, falsification, and claim ceiling.',
    review_payload: {
      review_kind: 'question_contract',
      mechanism_identifiable: true,
      proxy_operationalized: true,
      confounds_reviewed: true,
      falsification_reviewed: true,
      claim_ceiling_reviewed: true,
      objections_reviewed: true,
      review_notes: [],
    },
  });
}

test('FIND-028: HTTP Human edits grouped conditions; N4 rejects omitted findings without partial decision authority', async () => {
  const repository = makeSeededTopicPackageRepository(uniqueId('condition-groups'));
  const findings = Array.from({ length: 25 }, (_, index) => ref(
    'artifact_ref', `condition_risk_${index + 1}`, repository.topicPackage.title_card_id,
    TOPIC_SELECTION_RISK_FINDING_CONTRACT_VERSION,
  ));
  repository.v1cInputBundle.risk_finding_refs = findings;
  repository.topicPackage.risk_finding_refs = findings;
  repository.traceBoundaryCheck.risk_finding_refs = findings;
  repository.readinessAssessment.risk_finding_refs = findings;
  const checkpointControl = new TopicSelectionResearchCheckpointService(
    new InMemoryTopicSelectionResearchCheckpointRepository(),
    new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository(), { now: () => NOW }),
    // This grouped-condition fixture reconstructs a completed legacy chain.
    { now: () => NOW, questionContractPolicy: 'topic-selection-question-contract@v1' },
  );
  await seedAdvancingResearchCheckpoints(checkpointControl, repository);
  const { app, promotionInputService, humanPromotionRepository } = await makeV1cRouteHarness(repository, checkpointControl);
  try {
    const snapshotResponse = await app.inject({ method: 'POST', url: '/topic-selection/v1c/promotion-input-snapshots',
      payload: { v1b_to_v1c_input_bundle_id: repository.v1cInputBundle.v1b_to_v1c_input_bundle_id } });
    assertStatus(snapshotResponse, 201);
    const snapshotId = snapshotResponse.json().promotion_input_snapshot_id as string;
    const handoff = await promotionInputService.getPromotionInputHandoff(snapshotId);
    const outputs = promotionDebateRoleOutputs(handoff);
    const final = outputs['n2_bounded_micro_debate.synthesizer_final'];
    const groups: TopicSelectionPromotionConditionCandidate[] = Array.from({ length: 5 }, (_, index) => ({
      condition_id: `condition_${index + 1}`,
      condition_code: `verify_group_${index + 1}`,
      refs: findings.slice(index * 5, index * 5 + 5),
      required_action: {
        action_code: `verify_group_${index + 1}`, severity: 'warning', loopback_target: 'none',
        refs: findings.slice(index * 5, index * 5 + 5), reason: `Verify group ${index + 1} against the evidence boundary.`,
      },
      early_check_obligations: [`Before outline lock, verify the evidence for group ${index + 1}.`],
    }));
    final.condition_candidates = groups;
    final.n3_semantic_layer = { ...final.n3_semantic_layer as Record<string, unknown>,
      material_risk_acknowledgements: { status: 'addressed', risk_refs: findings } };
    const supportPayload = { promotion_input_snapshot_id: snapshotId, workflow_run_id: 'workflow_conditions',
      node_attempt_id: 'attempt_conditions', debate_role_outputs: outputs };
    const supportResponse = await app.inject({ method: 'POST', url: '/topic-selection/v1c/promotion-decision-support/bounded-debate', payload: supportPayload });
    assertStatus(supportResponse, 201);
    const support = supportResponse.json();
    assert.deepEqual(support.promotion_dossier.dossier_payload.condition_candidates, groups);
    assert.deepEqual(support.promotion_decision_support.llm_draft_payload.condition_candidates, groups);
    const gateResponse = await app.inject({ method: 'POST', url: '/topic-selection/v1c/promotion-gate-checks',
      payload: { promotion_decision_support_id: support.promotion_decision_support.promotion_decision_support_id } });
    assertStatus(gateResponse, 201);
    const gate = gateResponse.json().promotion_gate_check;
    assert.equal(gate.disposition, 'ready_for_human_decision');
    assert.equal(await humanPromotionRepository.findCurrentBundleByPromotionInputSnapshotId(snapshotId), null);
    const conditions = groups.map((group, index) => ({ ...group,
      owner: { actor_type: 'human' as const, actor_id: `human-owner-${index + 1}` },
      early_check_obligations: [`Human edit: run group ${index + 1} checks before the first experiment.`],
    }));
    const decisionPayload = { promotion_gate_check_id: gate.promotion_gate_check_id, decision: 'promote_with_conditions',
      human_actor: { actor_type: 'human', actor_id: 'route-reviewer' },
      rationale: 'Confirm the edited checks and exact risk mappings.',
      confirmed_snapshot_hash: gate.promotion_input_snapshot_hash, conditions };
    const incomplete = await app.inject({ method: 'POST', url: '/topic-selection/v1c/promotion-decisions',
      payload: { ...decisionPayload, conditions: conditions.slice(0, 4) } });
    assertStatus(incomplete, 422);
    assert.ok(incomplete.json().error.details.policy_issue_codes.includes('UNMAPPED_PASS_WITH_RISK_FINDING'));
    assert.equal(await humanPromotionRepository.findCurrentBundleByPromotionInputSnapshotId(snapshotId), null);
    const decisionResponse = await app.inject({ method: 'POST', url: '/topic-selection/v1c/promotion-decisions', payload: decisionPayload });
    assertStatus(decisionResponse, 201);
    const decision = decisionResponse.json();
    assert.deepEqual(decision.promotion_commitment_profile.conditions, conditions);
    const replay = await app.inject({ method: 'POST', url: '/topic-selection/v1c/promotion-decisions', payload: decisionPayload });
    assertStatus(replay, 201);
    assert.deepEqual(replay.json(), decision);
    const supportReplay = await app.inject({ method: 'POST', url: '/topic-selection/v1c/promotion-decision-support/bounded-debate', payload: supportPayload });
    assertStatus(supportReplay, 201);
    assert.deepEqual(supportReplay.json(), support);
  } finally {
    await app.close();
  }
});
