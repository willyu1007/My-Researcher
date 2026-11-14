import test from 'node:test';
import assert from 'node:assert/strict';

import type {
  TopicSelectionPromotionBridgeHandoff,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-human-promotion-decision-contracts';
import type {
  CreatePaperProjectRequest,
  CreatePaperProjectResponse,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-project-contracts';

import { AppError } from '../errors/app-error.js';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { InMemoryTopicSelectionResearchCheckpointRepository } from '../repositories/in-memory-topic-selection-research-checkpoint-repository.js';
import { InMemoryTopicSelectionV1cPaperProjectBridgeRepository } from '../repositories/in-memory-topic-selection-v1c-paper-project-bridge-repository.js';
import type {
  TopicSelectionV1cPaperProjectBridgePersistence,
} from '../repositories/topic-selection-v1c-paper-project-bridge.repository.js';
import {
  createTopicSelectionV1cAcceptanceIdFactory,
  createTopicSelectionV1cPromotionBridgeHandoffFixture,
  TOPIC_SELECTION_V1C_ACCEPTANCE_TIMESTAMP,
  topicSelectionV1cAcceptanceRef,
} from './topic-selection-v1c-acceptance-scenario-fixtures.js';
import {
  TopicSelectionV1cPaperProjectBridgeService,
  type TopicSelectionPaperProjectIntakeGateway,
} from './topic-selection-v1c-paper-project-bridge-service.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import { TopicSelectionResearchCheckpointService } from './topic-selection-research-checkpoint-service.js';
import { createAdvancingTopicSelectionCheckpointControlFixture } from './test-fixtures/topic-selection-v1c-checkpoint-control.fixture.js';

class RecordingPaperProjectBridgeRepository extends InMemoryTopicSelectionV1cPaperProjectBridgeRepository {
  readonly writes: TopicSelectionV1cPaperProjectBridgePersistence[] = [];

  override async createBridge(
    persistence: TopicSelectionV1cPaperProjectBridgePersistence,
  ) {
    this.writes.push(persistence);
    return super.createBridge(persistence);
  }
}

class MutablePromotionBridgeHandoffProvider {
  constructor(public handoff: TopicSelectionPromotionBridgeHandoff) {}

  async getPromotionBridgeHandoff(
    promotionDecisionId: string,
  ): Promise<TopicSelectionPromotionBridgeHandoff> {
    if (promotionDecisionId !== this.handoff.promotion_decision_id) {
      throw new AppError(404, 'NOT_FOUND', `PromotionDecision ${promotionDecisionId} not found.`);
    }
    return this.handoff;
  }
}

class RecordingPaperProjectGateway implements TopicSelectionPaperProjectIntakeGateway {
  readonly createCalls: CreatePaperProjectRequest[] = [];

  async createPaperProject(input: CreatePaperProjectRequest): Promise<CreatePaperProjectResponse> {
    this.createCalls.push(input);
    return {
      paper_id: 'paper_project_checkpoint_001',
      status: 'active',
      paper_active_sp_full: null,
      paper_active_sp_partial: null,
      created_at: TOPIC_SELECTION_V1C_ACCEPTANCE_TIMESTAMP,
    };
  }

  async deletePaperProject(): Promise<void> {}
}

function makeBridgeAcceptanceSubject(
  handoff = createTopicSelectionV1cPromotionBridgeHandoffFixture(),
  checkpointControl: Pick<TopicSelectionResearchCheckpointService, 'assertCompleteCheckpointChain'>
    = createAdvancingTopicSelectionCheckpointControlFixture(),
  paperProjectGateway?: TopicSelectionPaperProjectIntakeGateway,
) {
  const repository = new RecordingPaperProjectBridgeRepository();
  const handoffProvider = new MutablePromotionBridgeHandoffProvider(handoff);
  const service = new TopicSelectionV1cPaperProjectBridgeService({
    controlPlane: new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository()),
    repository,
    humanPromotionDecisionService: handoffProvider,
    checkpointControl,
    paperProjectGateway,
    idFactory: createTopicSelectionV1cAcceptanceIdFactory(),
    now: () => TOPIC_SELECTION_V1C_ACCEPTANCE_TIMESTAMP,
  });
  return {
    handoffProvider,
    repository,
    service,
  };
}

function emptyCheckpointControl(): TopicSelectionResearchCheckpointService {
  const controlPlane = new TopicSelectionControlPlaneService(
    new InMemoryTopicSelectionControlPlaneRepository(),
  );
  return new TopicSelectionResearchCheckpointService(
    new InMemoryTopicSelectionResearchCheckpointRepository(),
    controlPlane,
    { questionContractPolicy: 'topic-selection-question-contract@v1' }, // Immutable legacy-chain fixture.
  );
}

async function completeCheckpointControl(
  handoff: TopicSelectionPromotionBridgeHandoff,
): Promise<TopicSelectionResearchCheckpointService> {
  const checkpointControl = emptyCheckpointControl();
  const evidence = await checkpointControl.materializeCheckpoint({
    title_card_id: handoff.promotion_commitment_profile.title_card_id,
    checkpoint_kind: 'evidence_landscape',
    target_ref: topicSelectionV1cAcceptanceRef('evidence_map', 'evidence_map_checkpoint_001', 'v1'),
    target_snapshot_hash: 'a'.repeat(64),
    allowed_actions: ['advance', 'loopback'],
  });
  await checkpointControl.recordDecision(evidence.research_checkpoint_id, {
    decision_key: 'bridge_evidence_decision',
    decision: 'advance',
    actor: { actor_type: 'human', actor_id: 'reviewer_001' },
    confirmed_snapshot_hash: evidence.target_snapshot_hash,
    rationale: 'Evidence landscape is current for bridge acceptance.',
    review_payload: {
      review_kind: 'evidence_landscape',
      nearest_work_reviewed: true,
      disconfirming_evidence_reviewed: true,
      source_quality_reviewed: true,
      limitations: [],
    },
  });
  const gap = await checkpointControl.materializeCheckpoint({
    title_card_id: handoff.promotion_commitment_profile.title_card_id,
    checkpoint_kind: 'gap_selection',
    target_ref: topicSelectionV1cAcceptanceRef('need_candidate_arena', 'arena_checkpoint_001', 'v1'),
    target_snapshot_hash: 'b'.repeat(64),
    source_refs: [evidence.target_ref],
    allowed_actions: ['advance', 'loopback'],
  });
  await checkpointControl.adaptExistingStageDecision(gap.research_checkpoint_id, {
    decision_authority_ref: topicSelectionV1cAcceptanceRef('human_confirmed_decision', 'gap_checkpoint_decision_001'),
    confirmed_snapshot_hash: gap.target_snapshot_hash,
  });
  const question = await checkpointControl.materializeCheckpoint({
    title_card_id: handoff.promotion_commitment_profile.title_card_id,
    checkpoint_kind: 'question_contract',
    target_ref: topicSelectionV1cAcceptanceRef('topic_question_contract', 'question_contract_checkpoint_001', 'v1'),
    target_snapshot_hash: 'c'.repeat(64),
    source_refs: [gap.target_ref],
    allowed_actions: ['advance', 'loopback'],
  });
  await checkpointControl.recordDecision(question.research_checkpoint_id, {
    decision_key: 'bridge_question_decision',
    decision: 'advance',
    actor: { actor_type: 'human', actor_id: 'reviewer_001' },
    confirmed_snapshot_hash: question.target_snapshot_hash,
    rationale: 'Question contract is current for bridge acceptance.',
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
  const promotion = await checkpointControl.materializeCheckpoint({
    title_card_id: handoff.promotion_commitment_profile.title_card_id,
    checkpoint_kind: 'promotion',
    target_ref: handoff.promotion_input_snapshot_ref,
    target_snapshot_hash: handoff.promotion_input_snapshot_hash,
    source_refs: [question.target_ref],
    allowed_actions: ['advance', 'loopback'],
  });
  await checkpointControl.adaptExistingStageDecision(promotion.research_checkpoint_id, {
    decision_authority_ref: handoff.human_promotion_decision_ref,
    confirmed_snapshot_hash: handoff.promotion_input_snapshot_hash,
  });
  return checkpointControl;
}

test('N5 complete native checkpoint chain creates and consumes one obligation-carrying bridge', async () => {
  const handoff = createTopicSelectionV1cPromotionBridgeHandoffFixture();
  const checkpointControl = await completeCheckpointControl(handoff);
  const paperProjectGateway = new RecordingPaperProjectGateway();
  const subject = makeBridgeAcceptanceSubject(handoff, checkpointControl, paperProjectGateway);

  const created = await subject.service.createPaperProjectBridge({
    promotion_decision_id: handoff.promotion_decision_id,
  });
  const intake = await subject.service.createPaperProjectIntakeFromBridge({
    paper_project_bridge_id: created.paper_project_bridge.paper_project_bridge_id,
    bridge_payload_hash: created.paper_project_bridge.bridge_payload_hash,
    workspace_id: 'workspace_001',
    created_by: 'human',
  });

  assert.equal(intake.paper_project_created, true);
  assert.equal(paperProjectGateway.createCalls.length, 1);
  assert.equal(intake.carried_accepted_risk_refs.length, 1);
  assert.equal(intake.carried_condition_refs.length > 0, true);
});

test('N5 a post-bridge blocking objection invalidates intake before PaperProject creation', async () => {
  const handoff = createTopicSelectionV1cPromotionBridgeHandoffFixture();
  const checkpointControl = await completeCheckpointControl(handoff);
  const paperProjectGateway = new RecordingPaperProjectGateway();
  const subject = makeBridgeAcceptanceSubject(handoff, checkpointControl, paperProjectGateway);
  const created = await subject.service.createPaperProjectBridge({
    promotion_decision_id: handoff.promotion_decision_id,
  });
  const question = (await checkpointControl.listCheckpoints('title_card_001'))
    .find((checkpoint) => checkpoint.checkpoint_kind === 'question_contract' && checkpoint.current_checkpoint_key);
  assert.ok(question);
  await checkpointControl.recordObjection(question.research_checkpoint_id, {
    objection_key: 'post_bridge_academic_objection',
    severity: 'blocking',
    summary: 'The research object remains a top-k parameter choice.',
    rationale: 'Narrative enrichment did not establish a distinct mechanism or research object.',
    required_loopback: 'question_contract',
    actor: { actor_type: 'human', actor_id: 'reviewer_001' },
    confirmed_snapshot_hash: question.target_snapshot_hash,
  });

  await assert.rejects(
    () => subject.service.createPaperProjectIntakeFromBridge({
      paper_project_bridge_id: created.paper_project_bridge.paper_project_bridge_id,
      bridge_payload_hash: created.paper_project_bridge.bridge_payload_hash,
      workspace_id: 'workspace_001',
      created_by: 'human',
    }),
    /open blocking objections/u,
  );
  assert.equal(paperProjectGateway.createCalls.length, 0);
});
