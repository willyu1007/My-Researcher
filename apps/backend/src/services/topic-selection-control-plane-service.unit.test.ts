import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  TopicSelectionFunctionalRef,
  TopicSelectionStateWriteIntent,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';

function makeService() {
  const repository = new InMemoryTopicSelectionControlPlaneRepository();
  let sequence = 0;
  const service = new TopicSelectionControlPlaneService(repository, {
    idFactory: (prefix) => `${prefix}_${++sequence}`,
    now: () => '2026-05-13T00:00:00.000Z',
  });
  return { repository, service };
}

function ref(refType: string, refId: string): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: 'title_card_t048',
  };
}

function stateWriteIntent(targetRef: TopicSelectionFunctionalRef): TopicSelectionStateWriteIntent {
  return {
    axis: 'execution',
    target_ref: targetRef,
    state_key: 'control_plane_probe',
    next_value: 'ready',
    reason: 'fake v1a harness transition',
  };
}

test('needs-human-review transition only passes with a valid human confirmation', async () => {
  const { service } = makeService();
  const targetRef = ref('topic_seed', 'seed_human_review');
  const gate = await service.runDeterministicGate({
    gate_key: 'fake-human-review-gate',
    target_ref: targetRef,
    verdict: 'needs_human_review',
    policy_version_id: 'transition_policy_v1',
  });

  const missingDecisionAttempt = await service.attemptTransition({
    transition_key: 'fake-human-review-transition',
    source_ref: targetRef,
    target_ref: ref('control_plane_probe', 'probe_human_review'),
    gate_result_id: gate.readiness_gate_result_id,
    actor: { actor_type: 'system' },
    human_decision_refs: [ref('human_confirmed_decision', 'missing_decision')],
    state_write_intents: [stateWriteIntent(targetRef)],
  });

  assert.equal(missingDecisionAttempt.result, 'needs_human_review');
  assert.deepEqual(missingDecisionAttempt.state_write_intents, []);
  assert.ok(missingDecisionAttempt.required_actions.includes('human_confirmed_decision_ref_not_found'));

  const invalidDecision = await service.recordHumanDecision({
    target_ref: targetRef,
    decision_type: 'reject',
    actor: { actor_type: 'human', actor_id: 'reviewer_1' },
    policy_version_id: 'transition_policy_v1',
  });
  const invalidDecisionAttempt = await service.attemptTransition({
    transition_key: 'fake-human-review-transition',
    source_ref: targetRef,
    target_ref: ref('control_plane_probe', 'probe_human_review'),
    gate_result_id: gate.readiness_gate_result_id,
    actor: { actor_type: 'system' },
    human_decision_refs: [ref('human_confirmed_decision', invalidDecision.human_confirmed_decision_id)],
    state_write_intents: [stateWriteIntent(targetRef)],
  });

  assert.equal(invalidDecisionAttempt.result, 'needs_human_review');
  assert.ok(invalidDecisionAttempt.required_actions.includes('human_confirmed_decision_confirm_required'));

  const validDecision = await service.recordHumanDecision({
    target_ref: targetRef,
    decision_type: 'confirm',
    actor: { actor_type: 'human', actor_id: 'reviewer_1' },
    policy_version_id: 'transition_policy_v1',
  });
  const validDecisionAttempt = await service.attemptTransition({
    transition_key: 'fake-human-review-transition',
    source_ref: targetRef,
    target_ref: ref('control_plane_probe', 'probe_human_review'),
    gate_result_id: gate.readiness_gate_result_id,
    actor: { actor_type: 'system' },
    human_decision_refs: [ref('human_confirmed_decision', validDecision.human_confirmed_decision_id)],
    state_write_intents: [stateWriteIntent(targetRef)],
  });

  assert.equal(validDecisionAttempt.result, 'passed');
  assert.equal(validDecisionAttempt.state_write_intents.length, 1);
});
