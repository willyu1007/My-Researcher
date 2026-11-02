import test from 'node:test';
import assert from 'node:assert/strict';

import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type {
  TopicSelectionPromotionBridgeHandoff,
  TopicSelectionPromotionCondition,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-human-promotion-decision-contracts';
import type {
  TopicSelectionPaperProjectBridgeRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-paper-project-bridge-contracts';
import type {
  CreatePaperProjectRequest,
  CreatePaperProjectResponse,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-project-contracts';

import { AppError } from '../errors/app-error.js';
import { InMemoryTopicSelectionV1cPaperProjectBridgeRepository } from '../repositories/in-memory-topic-selection-v1c-paper-project-bridge-repository.js';
import {
  TopicSelectionV1cPaperProjectBridgeService,
} from './topic-selection-v1c-paper-project-bridge-service.js';
import { createAdvancingTopicSelectionCheckpointControlFixture } from './test-fixtures/topic-selection-v1c-checkpoint-control.fixture.js';
import { InMemoryResearchLifecycleRepository } from '../repositories/in-memory-research-lifecycle-repository.js';
import { ResearchLifecycleService } from './research-lifecycle-service.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';

test('intake refuses reconstruction retry after the actual gateway partially creates a PaperProject', async () => {
  class InterruptedPaperRepository extends InMemoryResearchLifecycleRepository {
    interrupt = true;
    override async upsertArtifactBundle(...args: Parameters<InMemoryResearchLifecycleRepository['upsertArtifactBundle']>) {
      if (this.interrupt) { this.interrupt = false; throw new Error('interrupted after project creation'); }
      return super.upsertArtifactBundle(...args);
    }
  }
  const papers = new InterruptedPaperRepository();
  const repository = new InMemoryTopicSelectionV1cPaperProjectBridgeRepository();
  const artifacts = new InMemoryTopicSelectionControlPlaneRepository();
  const service = () => new TopicSelectionV1cPaperProjectBridgeService({ repository,
    humanPromotionDecisionService: new StubHumanPromotionDecisionService(makeSourceHandoff()),
    checkpointControl: createAdvancingTopicSelectionCheckpointControlFixture(),
    controlPlane: new TopicSelectionControlPlaneService(artifacts),
    paperProjectGateway: new ResearchLifecycleService(papers) });
  const { paper_project_bridge: bridge } = await service().createPaperProjectBridge({ promotion_decision_id: 'promotion_decision_001' });
  const input = { paper_project_bridge_id: bridge.paper_project_bridge_id, bridge_payload_hash: bridge.bridge_payload_hash };
  await assert.rejects(service().createPaperProjectIntakeFromBridge(input), /interrupted after project creation/);
  assert.equal((await papers.listPaperIds()).length, 1);
  await assert.rejects(service().createPaperProjectIntakeFromBridge(input), /running or interrupted/);
  assert.equal((await papers.listPaperIds()).length, 1, 'A partial create must not spawn a second project on retry.');
});

test('intake recovers an attached project when the attachment response is lost', async () => {
  class LostReplyRepository extends InMemoryTopicSelectionV1cPaperProjectBridgeRepository {
    override async attachPaperProjectRefs(...args: Parameters<InMemoryTopicSelectionV1cPaperProjectBridgeRepository['attachPaperProjectRefs']>): Promise<TopicSelectionPaperProjectBridgeRecord> {
      await super.attachPaperProjectRefs(...args);
      throw new Error('attachment response lost');
    }
  }
  const repository = new LostReplyRepository();
  const artifacts = new InMemoryTopicSelectionControlPlaneRepository();
  const paperProjectGateway = new RecordingPaperProjectGateway();
  const service = () => new TopicSelectionV1cPaperProjectBridgeService({ repository, paperProjectGateway,
    humanPromotionDecisionService: new StubHumanPromotionDecisionService(makeSourceHandoff()),
    checkpointControl: createAdvancingTopicSelectionCheckpointControlFixture(), controlPlane: new TopicSelectionControlPlaneService(artifacts) });
  const { paper_project_bridge: bridge } = await service().createPaperProjectBridge({ promotion_decision_id: 'promotion_decision_001' });
  const input = { paper_project_bridge_id: bridge.paper_project_bridge_id, bridge_payload_hash: bridge.bridge_payload_hash };
  const first = await service().createPaperProjectIntakeFromBridge(input);
  const replay = await service().createPaperProjectIntakeFromBridge(input);
  assert.equal(first.paper_project_id, replay.paper_project_id);
  assert.equal(paperProjectGateway.createCalls.length, 1);
  assert.deepEqual(paperProjectGateway.deleteCalls, []);
  assert.ok(paperProjectGateway.hasPaperProject(first.paper_project_id));
});

test('concurrent intake services reserve one project creation across a shared store', { timeout: 5000 }, async () => {
  let enter: () => void = () => assert.fail('Missing entry signal');
  let resume: () => void = () => assert.fail('Missing release signal');
  const entered = new Promise<void>(resolve => { enter = resolve; });
  const release = new Promise<void>(resolve => { resume = resolve; });
  class WaitingGateway extends RecordingPaperProjectGateway {
    override async createPaperProject(input: CreatePaperProjectRequest) {
      enter();
      await release;
      return super.createPaperProject(input);
    }
  }
  const repository = new InMemoryTopicSelectionV1cPaperProjectBridgeRepository();
  const artifacts = new InMemoryTopicSelectionControlPlaneRepository();
  const paperProjectGateway = new WaitingGateway();
  const service = () => new TopicSelectionV1cPaperProjectBridgeService({ repository, paperProjectGateway,
    humanPromotionDecisionService: new StubHumanPromotionDecisionService(makeSourceHandoff()),
    checkpointControl: createAdvancingTopicSelectionCheckpointControlFixture(), controlPlane: new TopicSelectionControlPlaneService(artifacts) });
  const { paper_project_bridge: bridge } = await service().createPaperProjectBridge({ promotion_decision_id: 'promotion_decision_001' });
  const input = { paper_project_bridge_id: bridge.paper_project_bridge_id, bridge_payload_hash: bridge.bridge_payload_hash };
  const first = service().createPaperProjectIntakeFromBridge(input);
  try {
    await Promise.race([entered, first.then(() => assert.fail('Gateway did not pause'))]);
    await assert.rejects(service().createPaperProjectIntakeFromBridge(input), /running or interrupted/);
    await assert.rejects(service().createPaperProjectIntakeFromBridge({ ...input, title: 'changed during submission' }), /different input/);
  } finally { resume(); }
  const created = await first;
  assert.equal((await service().createPaperProjectIntakeFromBridge(input)).paper_project_id, created.paper_project_id);
  assert.equal(paperProjectGateway.createCalls.length, 1);
});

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

function makeCondition(): TopicSelectionPromotionCondition {
  const action = {
    action_code: 'clarify_contribution_claim',
    severity: 'warning' as const,
    loopback_target: 'package' as const,
    refs: [ref('topic_package', 'topic_package_001')],
    reason: 'Clarify contribution claim before outline lock.',
  };
  return {
    condition_id: 'promotion_condition_001',
    condition_code: 'clarify_contribution_claim',
    owner: {
      actor_type: 'human',
      actor_id: 'reviewer_001',
    },
    required_action: action,
    refs: action.refs,
    early_check_obligations: ['Re-check contribution claim before outline lock.'],
    verification_note: 'Condition is reviewer-visible.',
  };
}

function makeSourceHandoff(
  overrides: Partial<TopicSelectionPromotionBridgeHandoff> = {},
): TopicSelectionPromotionBridgeHandoff {
  const decisionRef = ref('promotion_decision', 'promotion_decision_001', 'promotion_input_snapshot_hash_001');
  const humanRef = ref('human_promotion_decision', 'human_promotion_decision_001', 'promotion_input_snapshot_hash_001');
  const humanConfirmedRef = ref('human_confirmed_decision', 'human_confirmed_decision_001');
  const commitmentRef = ref('promotion_commitment_profile', 'promotion_commitment_profile_001', 'promotion_input_snapshot_hash_001');
  const gateRef = ref('promotion_gate_check', 'promotion_gate_check_001');
  const inputRef = ref('promotion_input_snapshot', 'promotion_input_snapshot_001', 'promotion_input_snapshot_hash_001');
  const evidenceRef = ref('evidence_unit', 'evidence_unit_001');
  const acceptedRiskRef = ref('accepted_risk', 'accepted_risk_001');
  const condition = makeCondition();
  const snapshotHashes = {
    bundle_hash: 'bundle_hash_001',
    package_snapshot_hash: 'package_snapshot_hash_001',
    package_draft_input_snapshot_hash: 'package_draft_input_snapshot_hash_001',
    promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
  };
  const humanDecision = {
    human_promotion_decision_id: 'human_promotion_decision_001',
    human_confirmed_decision_id: 'human_confirmed_decision_001',
    human_promotion_decision_key: 'human_promotion_decision_key_001',
    workspace_id: 'workspace_001',
    title_card_id: 'title_card_001',
    promotion_gate_check_id: 'promotion_gate_check_001',
    promotion_gate_check_ref: gateRef,
    promotion_input_snapshot_id: 'promotion_input_snapshot_001',
    promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
    decision: 'promote_with_conditions' as const,
    decision_class: 'promote' as const,
    actor: {
      actor_type: 'human' as const,
      actor_id: 'reviewer_001',
    },
    decision_timestamp: NOW,
    confirmed_snapshot_hash: 'promotion_input_snapshot_hash_001',
    rationale: 'Ready to promote with one condition.',
    conditions: [condition],
    required_actions: [],
    loopback_target: null,
    loopback_refs: [],
    accepted_risk_refs: [acceptedRiskRef],
    allowed_refinements: [
      {
        refinement_code: 'wording_only',
        scope: 'title_and_abstract_claim_wording',
        refs: [ref('topic_package', 'topic_package_001')],
      },
    ],
    stop_conditions: [],
    reopen_conditions: [],
    source_refs: [
      gateRef,
      inputRef,
      ref('topic_package', 'topic_package_001', 'v1'),
      ref('topic_value_assessment', 'topic_value_assessment_001'),
      ref('topic_question', 'topic_question_001'),
      ref('research_slice', 'research_slice_001'),
      ref('validated_need', 'validated_need_001'),
      ref('topic_selection_blocker', 'blocker_001'),
      ref('memory_suggestion', 'memory_suggestion_001'),
      ref('recheck_request', 'recheck_request_001'),
    ],
    artifact_refs: [ref('artifact_ref', 'artifact_ref_human_001')],
    created_at: NOW,
  };
  const promotionDecision = {
    promotion_decision_id: 'promotion_decision_001',
    promotion_decision_status: 'current' as const,
    current_promotion_input_snapshot_key: 'promotion_input_snapshot_001',
    human_promotion_decision_id: humanDecision.human_promotion_decision_id,
    human_confirmed_decision_id: humanDecision.human_confirmed_decision_id,
    workspace_id: 'workspace_001',
    title_card_id: 'title_card_001',
    promotion_gate_check_id: 'promotion_gate_check_001',
    promotion_input_snapshot_id: 'promotion_input_snapshot_001',
    promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
    gate_disposition: 'ready_for_human_decision' as const,
    decision: 'promote_with_conditions' as const,
    decision_class: 'promote' as const,
    bridge_eligible: true,
    promotion_commitment_profile_id: 'promotion_commitment_profile_001',
    loopback_target: null,
    required_actions: [],
    accepted_risk_refs: [acceptedRiskRef],
    conditions: [condition],
    source_refs: humanDecision.source_refs,
    snapshot_hashes: snapshotHashes,
    artifact_refs: [ref('artifact_ref', 'artifact_ref_decision_001')],
    created_at: NOW,
  };
  const commitment = {
    promotion_commitment_profile_id: 'promotion_commitment_profile_001',
    promotion_decision_id: 'promotion_decision_001',
    human_promotion_decision_id: humanDecision.human_promotion_decision_id,
    human_confirmed_decision_id: humanDecision.human_confirmed_decision_id,
    workspace_id: 'workspace_001',
    title_card_id: 'title_card_001',
    promotion_gate_check_id: 'promotion_gate_check_001',
    promotion_input_snapshot_id: 'promotion_input_snapshot_001',
    promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
    topic_package_id: 'topic_package_001',
    package_version: 'v1',
    scope: {
      contribution_summary: 'A focused contribution summary.',
      evaluation_plan: 'A bounded evaluation plan.',
      source_snapshot_excerpt: {
        title: 'Working paper title',
        problem_statement: 'A concise problem statement.',
        contribution_summary: 'A focused contribution summary.',
        evaluation_plan: 'A bounded evaluation plan.',
        selected_evidence_refs: [
          {
            evidence_ref: evidenceRef,
          },
        ],
      },
    },
    claim_ceiling: 'Correlation and mechanism claims only.',
    prohibited_claims: ['Do not claim causal proof.'],
    accepted_risk_refs: [acceptedRiskRef],
    conditions: [condition],
    allowed_refinements: humanDecision.allowed_refinements,
    early_check_obligations: ['Re-check contribution claim before outline lock.'],
    stop_conditions: [],
    reopen_conditions: [],
    source_refs: humanDecision.source_refs,
    snapshot_hashes: snapshotHashes,
    artifact_refs: [ref('artifact_ref', 'artifact_ref_commitment_001')],
    created_at: NOW,
  };
  return {
    promotion_decision_id: 'promotion_decision_001',
    promotion_decision_ref: decisionRef,
    human_promotion_decision_ref: humanRef,
    human_confirmed_decision_ref: humanConfirmedRef,
    promotion_commitment_profile_ref: commitmentRef,
    promotion_gate_check_ref: gateRef,
    promotion_input_snapshot_id: 'promotion_input_snapshot_001',
    promotion_input_snapshot_ref: inputRef,
    promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
    topic_package_id: 'topic_package_001',
    package_version: 'v1',
    decision: 'promote_with_conditions',
    promotion_decision_status: 'current',
    conditions: [condition],
    accepted_risk_refs: [acceptedRiskRef],
    allowed_refinements: humanDecision.allowed_refinements,
    early_check_obligations: commitment.early_check_obligations,
    stop_conditions: [],
    reopen_conditions: [],
    source_refs: humanDecision.source_refs,
    snapshot_hashes: snapshotHashes,
    artifact_refs: [ref('artifact_ref', 'artifact_ref_handoff_001')],
    human_promotion_decision: humanDecision,
    promotion_decision: promotionDecision,
    promotion_commitment_profile: commitment,
    ...overrides,
  };
}

class StubHumanPromotionDecisionService {
  constructor(private readonly handoff: TopicSelectionPromotionBridgeHandoff) {}

  async getPromotionBridgeHandoff(
    promotionDecisionId: string,
  ): Promise<TopicSelectionPromotionBridgeHandoff> {
    if (promotionDecisionId !== this.handoff.promotion_decision_id) {
      throw new AppError(404, 'NOT_FOUND', `PromotionDecision ${promotionDecisionId} not found.`);
    }
    return this.handoff;
  }
}

class RecordingPaperProjectGateway {
  readonly createCalls: CreatePaperProjectRequest[] = [];
  readonly deleteCalls: string[] = [];
  private readonly papers = new Map<string, CreatePaperProjectResponse>();

  async createPaperProject(input: CreatePaperProjectRequest): Promise<CreatePaperProjectResponse> {
    this.createCalls.push(input);
    const paperId = `paper_project_${String(this.createCalls.length).padStart(3, '0')}`;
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

function makeSubject(sourceHandoff: TopicSelectionPromotionBridgeHandoff = makeSourceHandoff()) {
  const repository = new InMemoryTopicSelectionV1cPaperProjectBridgeRepository();
  const paperProjectGateway = new RecordingPaperProjectGateway();
  const service = new TopicSelectionV1cPaperProjectBridgeService({
    repository,
    controlPlane: new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository()),
    humanPromotionDecisionService: new StubHumanPromotionDecisionService(sourceHandoff),
    checkpointControl: createAdvancingTopicSelectionCheckpointControlFixture(),
    paperProjectGateway,
    idFactory: makeIdFactory(),
    now: () => NOW,
  });
  return {
    paperProjectGateway,
    repository,
    service,
  };
}

test('paper project intake consumes active bridge once and preserves carried evidence and obligations', async () => {
  const { service, repository, paperProjectGateway } = makeSubject();
  const bridgeResult = await service.createPaperProjectBridge({
    promotion_decision_id: 'promotion_decision_001',
  });

  const intake = await service.createPaperProjectIntakeFromBridge({
    paper_project_bridge_id: bridgeResult.paper_project_bridge.paper_project_bridge_id,
    bridge_payload_hash: bridgeResult.paper_project_bridge.bridge_payload_hash,
    workspace_id: 'workspace_001',
    title: 'Paper title from explicit intake request',
    research_direction: 'RAG',
    created_by: 'human',
  });

  assert.equal(intake.paper_project_created, true);
  assert.equal(intake.paper_project_id, 'paper_project_001');
  assert.equal(intake.paper_project_ref.ref_type, 'paper_project');
  assert.equal(intake.paper_project_ref.ref_id, 'paper_project_001');
  assert.equal(intake.paper_project_ref.version_id, bridgeResult.paper_project_bridge.bridge_payload_hash);
  assert.equal(intake.paper_project_intake_ref.ref_type, 'paper_project_intake');
  assert.equal(intake.paper_project_intake_ref.version_id, bridgeResult.paper_project_bridge.bridge_payload_hash);
  assert.deepEqual(intake.carried_literature_evidence_ids, ['evidence_unit_001']);
  assert.deepEqual(intake.carried_accepted_risk_refs, [ref('accepted_risk', 'accepted_risk_001')]);
  assert.equal(
    intake.carried_condition_refs.some((conditionRef) =>
      conditionRef.ref_type === 'topic_package' && conditionRef.ref_id === 'topic_package_001'),
    true,
  );
  assert.equal(paperProjectGateway.createCalls.length, 1);
  assert.equal(paperProjectGateway.createCalls[0]?.title, 'Paper title from explicit intake request');
  assert.equal(paperProjectGateway.createCalls[0]?.research_direction, 'RAG');
  assert.equal(paperProjectGateway.createCalls[0]?.created_by, 'human');
  assert.deepEqual(paperProjectGateway.createCalls[0]?.initial_context.literature_evidence_ids, [
    'evidence_unit_001',
  ]);

  const stored = await repository.findBridgeById(bridgeResult.paper_project_bridge.paper_project_bridge_id);
  assert.deepEqual(stored?.paper_project_intake_ref, intake.paper_project_intake_ref);
  assert.deepEqual(stored?.target_paper_project_ref, intake.paper_project_ref);
  assert.equal(stored?.bridge_payload_hash, bridgeResult.paper_project_bridge.bridge_payload_hash);
  assert.equal(stored?.working_copy_payload_hash, bridgeResult.paper_project_bridge.working_copy_payload_hash);
  assert.equal(stored?.promotion_input_snapshot_hash, bridgeResult.paper_project_bridge.promotion_input_snapshot_hash);

  const duplicate = await service.createPaperProjectIntakeFromBridge({
    paper_project_bridge_id: bridgeResult.paper_project_bridge.paper_project_bridge_id,
    bridge_payload_hash: bridgeResult.paper_project_bridge.bridge_payload_hash,
    title: 'Ignored duplicate intake title',
    research_direction: 'ignored',
    created_by: 'hybrid',
  });

  assert.equal(duplicate.paper_project_created, false);
  assert.equal(duplicate.paper_project_id, intake.paper_project_id);
  assert.deepEqual(duplicate.paper_project_ref, intake.paper_project_ref);
  assert.deepEqual(duplicate.paper_project_intake_ref, intake.paper_project_intake_ref);
  assert.equal(paperProjectGateway.createCalls.length, 1);

  await assert.rejects(
    () => service.createPaperProjectIntakeFromBridge({
      paper_project_bridge_id: bridgeResult.paper_project_bridge.paper_project_bridge_id,
      bridge_payload_hash: 'stale_after_intake_hash',
      title: 'Stale duplicate must not be accepted',
      created_by: 'hybrid',
    }),
    (error) => error instanceof AppError && error.errorCode === 'VERSION_CONFLICT',
  );
  assert.equal(paperProjectGateway.createCalls.length, 1);
});
