import assert from 'node:assert/strict';
import test from 'node:test';
import type { TopicSelectionFunctionalRef } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import { AppError } from '../errors/app-error.js';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { InMemoryTopicSelectionNeedValidationRepository } from '../repositories/in-memory-topic-selection-need-validation-repository.js';
import { InMemoryTopicSelectionRecheckRiskMemoryRepository } from '../repositories/in-memory-topic-selection-recheck-risk-memory-repository.js';
import { InMemoryTopicSelectionSearchResourceRepository } from '../repositories/in-memory-topic-selection-search-resource-repository.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import { TopicSelectionRecheckRiskMemoryService } from './topic-selection-recheck-risk-memory-service.js';

function ref(refType: string, refId: string, titleCardId = 'title_card_t051'): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: titleCardId,
  };
}

function makeContext() {
  let sequence = 0;
  const now = () => '2026-05-13T00:00:00.000Z';
  const idFactory = (prefix: string) => `${prefix}_${++sequence}`;
  const controlPlaneRepository = new InMemoryTopicSelectionControlPlaneRepository();
  const controlPlane = new TopicSelectionControlPlaneService(controlPlaneRepository, { idFactory, now });
  const recheckRepository = new InMemoryTopicSelectionRecheckRiskMemoryRepository();
  const searchRepository = new InMemoryTopicSelectionSearchResourceRepository();
  const needValidationRepository = new InMemoryTopicSelectionNeedValidationRepository();
  const service = new TopicSelectionRecheckRiskMemoryService(
    recheckRepository,
    controlPlane,
    searchRepository,
    needValidationRepository,
    { idFactory, now },
  );
  return {
    controlPlane,
    needValidationRepository,
    recheckRepository,
    searchRepository,
    service,
  };
}

test('AcceptedRisk requires scope and expiry or recheck condition, and expiry reopens review', async () => {
  const ctx = makeContext();

  await assert.rejects(
    () => ctx.service.acceptRisk({
      title_card_id: 'title_card_t051',
      risk_type: 'coverage_gap',
      target_ref: ref('need_candidate', 'need_005'),
      scope_refs: [],
      rationale: 'Missing scope must fail.',
      accepted_by: { actor_type: 'human', actor_id: 'reviewer_1' },
      recheck_condition: 'new evidence arrives',
    }),
    (error: unknown) => error instanceof AppError && error.errorCode === 'INVALID_PAYLOAD',
  );

  await assert.rejects(
    () => ctx.service.acceptRisk({
      title_card_id: 'title_card_t051',
      risk_type: 'coverage_gap',
      target_ref: ref('need_candidate', 'need_005'),
      scope_refs: [ref('search_plan', 'search_plan_005')],
      rationale: 'Missing expiry and recheck condition must fail.',
      accepted_by: { actor_type: 'human', actor_id: 'reviewer_1' },
    }),
    (error: unknown) => error instanceof AppError && error.errorCode === 'INVALID_PAYLOAD',
  );

  const risk = await ctx.service.acceptRisk({
    title_card_id: 'title_card_t051',
    risk_type: 'coverage_gap',
    target_ref: ref('need_candidate', 'need_005'),
    scope_refs: [ref('search_plan', 'search_plan_005')],
    affected_object_refs: [ref('need_candidate', 'need_005')],
    rationale: 'Proceed while accepting a bounded coverage gap.',
    accepted_by: { actor_type: 'human', actor_id: 'reviewer_1' },
    expires_at: '2026-05-12T00:00:00.000Z',
  });
  const interpreted = await ctx.service.interpretAcceptedRiskExpiry({
    accepted_risk_id: risk.accepted_risk_id,
  });

  assert.equal(risk.status, 'active');
  assert.equal((await ctx.recheckRepository.findAcceptedRiskById(risk.accepted_risk_id))?.status, 'expired');
  assert.equal(interpreted.event?.event_type, 'accepted_risk_expiry');
  assert.equal(interpreted.queue_item?.queue_item_type, 'accepted_risk_expiry');
});
