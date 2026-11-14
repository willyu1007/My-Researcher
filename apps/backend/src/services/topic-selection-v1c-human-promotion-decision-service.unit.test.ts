import test from 'node:test';
import assert from 'node:assert/strict';

import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import { TOPIC_SELECTION_RISK_FINDING_CONTRACT_VERSION } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type { TopicSelectionAcceptedRiskRecord } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-recheck-risk-memory-contracts';
import type {
  TopicSelectionPromotionCondition,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-human-promotion-decision-contracts';
import type {
  TopicSelectionArgumentReadinessMiniCheckRecord,
  TopicSelectionPromotionDecisionSupportRecord,
  TopicSelectionPromotionDossierRecord,
  TopicSelectionPromotionGateCheckRecord,
  TopicSelectionPromotionGateHandoff,
  TopicSelectionPromotionGateRequiredAction,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-promotion-gate-contracts';

import { AppError } from '../errors/app-error.js';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { InMemoryTopicSelectionResearchCheckpointRepository } from '../repositories/in-memory-topic-selection-research-checkpoint-repository.js';
import { InMemoryTopicSelectionV1cHumanPromotionDecisionRepository } from '../repositories/in-memory-topic-selection-v1c-human-promotion-decision-repository.js';
import {
  TopicSelectionV1cHumanPromotionDecisionService,
  type RecordHumanPromotionDecisionInput,
} from './topic-selection-v1c-human-promotion-decision-service.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import { TopicSelectionResearchCheckpointService } from './topic-selection-research-checkpoint-service.js';
import { createAdvancingTopicSelectionCheckpointControlFixture } from './test-fixtures/topic-selection-v1c-checkpoint-control.fixture.js';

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

function requiredAction(
  actionCode = 'refine_package_summary',
  loopbackTarget: TopicSelectionPromotionGateRequiredAction['loopback_target'] = 'package',
): TopicSelectionPromotionGateRequiredAction {
  return {
    action_code: actionCode,
    severity: 'blocking',
    loopback_target: loopbackTarget,
    refs: [ref(loopbackTarget === 'evidence_or_search' ? 'recheck_request' : 'topic_package', `${actionCode}_ref`)],
    reason: `Required action ${actionCode}.`,
  };
}

function makeGateHandoff(
  overrides: Partial<TopicSelectionPromotionGateHandoff> = {},
): TopicSelectionPromotionGateHandoff {
  const promotionInputSnapshotRef = ref('promotion_input_snapshot', 'promotion_input_snapshot_001');
  const sourceRefs = [
    promotionInputSnapshotRef,
    ref('topic_package', 'topic_package_001', 'v1'),
    ref('topic_question', 'topic_question_001'),
    ref('topic_question_contract', 'topic_question_contract_001', 'v1'),
  ];
  const support: TopicSelectionPromotionDecisionSupportRecord = {
    promotion_decision_support_id: 'promotion_decision_support_001',
    support_run_key: 'support_run_key_001',
    workspace_id: 'workspace_001',
    title_card_id: 'title_card_001',
    promotion_input_snapshot_id: 'promotion_input_snapshot_001',
    promotion_input_snapshot_ref: promotionInputSnapshotRef,
    promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
    topic_package_id: 'topic_package_001',
    package_version: 'v1',
    support_generation_mode: 'deterministic',
    support_status: 'succeeded',
    summary: 'Ready for human promotion decision.',
    reviewer_questions: [],
    risk_notes: [],
    recheck_notes: [],
    source_refs: sourceRefs,
    accepted_risk_refs: [],
    blocker_refs: [],
    recheck_request_refs: [],
    memory_suggestion_refs: [],
    warnings: [],
    llm_draft_payload: null,
    input_snapshot_id: 'input_snapshot_gate_001',
    workflow_run_id: 'workflow_run_gate_001',
    artifact_refs: [ref('artifact_ref', 'artifact_ref_support_001')],
    created_by: 'system',
    created_at: NOW,
  };
  const dossier: TopicSelectionPromotionDossierRecord = {
    promotion_dossier_id: 'promotion_dossier_001',
    support_run_key: support.support_run_key,
    workspace_id: support.workspace_id,
    title_card_id: support.title_card_id,
    promotion_decision_support_id: support.promotion_decision_support_id,
    promotion_input_snapshot_id: support.promotion_input_snapshot_id,
    topic_package_id: support.topic_package_id,
    package_version: support.package_version,
    summary: 'Reviewer packet.',
    reviewer_packet_artifact_ref: ref('artifact_ref', 'artifact_ref_dossier_001'),
    dossier_payload: {
      source_snapshot_excerpt: {
        topic_package_id: 'topic_package_001',
        package_version: 'v1',
        contribution_summary: 'A focused contribution summary.',
        evaluation_plan: 'A bounded evaluation plan.',
        claim_ceiling: 'Correlation and mechanism claims only.',
        prohibited_claims: ['Do not claim causal proof.'],
        selected_literature_evidence_ids: ['literature_evidence_001'],
        selected_evidence_refs: [ref('evidence_unit', 'evidence_unit_001')],
      },
    },
    source_refs: sourceRefs,
    artifact_refs: [ref('artifact_ref', 'artifact_ref_dossier_001')],
    created_by: 'system',
    created_at: NOW,
  };
  const mini: TopicSelectionArgumentReadinessMiniCheckRecord = {
    argument_readiness_mini_check_id: 'argument_readiness_mini_check_001',
    support_run_key: support.support_run_key,
    workspace_id: support.workspace_id,
    title_card_id: support.title_card_id,
    promotion_decision_support_id: support.promotion_decision_support_id,
    promotion_input_snapshot_id: support.promotion_input_snapshot_id,
    check_status: 'passed',
    check_items: [
      {
        check_key: 'claim_ceiling_visible',
        status: 'passed',
        message: 'Claim ceiling is visible.',
        refs: [ref('topic_question_contract', 'topic_question_contract_001')],
      },
    ],
    blockers: [],
    warnings: [],
    required_actions: [],
    early_check_obligations: ['Re-check claim wording before outline lock.'],
    source_refs: sourceRefs,
    artifact_refs: [],
    created_by: 'system',
    created_at: NOW,
  };
  const snapshotHashes = {
    bundle_hash: 'bundle_hash_001',
    package_snapshot_hash: 'package_snapshot_hash_001',
    package_draft_input_snapshot_hash: 'package_draft_input_snapshot_hash_001',
    promotion_input_snapshot_hash: support.promotion_input_snapshot_hash,
  };
  const gate: TopicSelectionPromotionGateCheckRecord = {
    promotion_gate_check_id: 'promotion_gate_check_001',
    support_run_key: support.support_run_key,
    workspace_id: support.workspace_id,
    title_card_id: support.title_card_id,
    promotion_decision_support_id: support.promotion_decision_support_id,
    promotion_dossier_id: dossier.promotion_dossier_id,
    argument_readiness_mini_check_id: mini.argument_readiness_mini_check_id,
    promotion_input_snapshot_id: support.promotion_input_snapshot_id,
    promotion_input_snapshot_ref: promotionInputSnapshotRef,
    promotion_input_snapshot_hash: support.promotion_input_snapshot_hash,
    disposition: 'ready_for_human_decision',
    promote_allowed: true,
    blockers: [],
    warnings: [],
    required_actions: [],
    loopback_hints: [],
    accepted_risk_refs: [],
    blocker_refs: [],
    recheck_request_refs: [],
    memory_suggestion_refs: [],
    source_refs: sourceRefs,
    snapshot_hashes: snapshotHashes,
    input_snapshot_id: 'input_snapshot_gate_001',
    workflow_run_id: 'workflow_run_gate_001',
    gate_result_id: 'readiness_gate_result_gate_001',
    transition_attempt_id: 'transition_attempt_gate_001',
    trace_snapshot_id: 'trace_snapshot_gate_001',
    artifact_refs: [ref('artifact_ref', 'artifact_ref_gate_001')],
    created_by: 'system',
    created_at: NOW,
  };
  const base: TopicSelectionPromotionGateHandoff = {
    promotion_gate_check_id: gate.promotion_gate_check_id,
    promotion_gate_check_ref: ref('promotion_gate_check', gate.promotion_gate_check_id),
    promotion_decision_support_ref: ref('promotion_decision_support', support.promotion_decision_support_id),
    promotion_dossier_ref: ref('promotion_dossier', dossier.promotion_dossier_id),
    argument_readiness_mini_check_ref: ref('argument_readiness_mini_check', mini.argument_readiness_mini_check_id),
    promotion_input_snapshot_id: support.promotion_input_snapshot_id,
    promotion_input_snapshot_ref: promotionInputSnapshotRef,
    promotion_input_snapshot_hash: support.promotion_input_snapshot_hash,
    topic_package_id: support.topic_package_id,
    package_version: support.package_version,
    disposition: gate.disposition,
    promote_allowed: gate.promote_allowed,
    required_actions: gate.required_actions,
    loopback_hints: gate.loopback_hints,
    accepted_risk_refs: gate.accepted_risk_refs,
    blocker_refs: gate.blocker_refs,
    recheck_request_refs: gate.recheck_request_refs,
    memory_suggestion_refs: gate.memory_suggestion_refs,
    snapshot_hashes: snapshotHashes,
    support,
    dossier,
    argument_readiness_mini_check: mini,
    gate_check: gate,
  };
  const next = {
    ...base,
    ...overrides,
  };
  return {
    ...next,
    gate_check: {
      ...gate,
      ...(overrides.gate_check ?? {}),
    },
    support: {
      ...support,
      ...(overrides.support ?? {}),
    },
    dossier: {
      ...dossier,
      ...(overrides.dossier ?? {}),
    },
    argument_readiness_mini_check: {
      ...mini,
      ...(overrides.argument_readiness_mini_check ?? {}),
    },
  };
}

function makeCondition(): TopicSelectionPromotionCondition {
  const action = requiredAction('clarify_contribution_claim', 'package');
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
    verification_note: 'Human-visible condition.',
  };
}

class StubPromotionGateService {
  private readonly latestByInputSnapshotId = new Map<string, TopicSelectionPromotionGateHandoff>();
  readonly handoffsByGateCheckId = new Map<string, TopicSelectionPromotionGateHandoff>();

  constructor(handoff: TopicSelectionPromotionGateHandoff = makeGateHandoff()) {
    this.addHandoff(handoff, true);
  }

  addHandoff(handoff: TopicSelectionPromotionGateHandoff, latest: boolean): void {
    this.handoffsByGateCheckId.set(handoff.promotion_gate_check_id, handoff);
    if (latest) {
      this.latestByInputSnapshotId.set(handoff.promotion_input_snapshot_id, handoff);
    }
  }

  async assertCurrentValueAdmission(promotionGateCheckId: string): Promise<void> {
    assert.ok(promotionGateCheckId); // Consumer-port fixture, not native source qualification.
  }

  async getPromotionGateHandoff(
    promotionGateCheckId: string,
  ): Promise<TopicSelectionPromotionGateHandoff> {
    const handoff = this.handoffsByGateCheckId.get(promotionGateCheckId);
    if (!handoff) {
      throw new AppError(404, 'NOT_FOUND', `PromotionGateCheck ${promotionGateCheckId} not found.`);
    }
    return handoff;
  }

  async getLatestPromotionGateHandoffByPromotionInputSnapshotId(
    promotionInputSnapshotId: string,
  ): Promise<TopicSelectionPromotionGateHandoff> {
    const handoff = this.latestByInputSnapshotId.get(promotionInputSnapshotId);
    if (!handoff) {
      throw new AppError(404, 'NOT_FOUND', `PromotionGateCheck for ${promotionInputSnapshotId} not found.`);
    }
    return handoff;
  }
}

function makeSubject(
  handoff: TopicSelectionPromotionGateHandoff = makeGateHandoff(),
  checkpointControl: Pick<
    TopicSelectionResearchCheckpointService,
    'adaptExistingStageDecision' | 'getPacket' | 'materializePromotionCheckpoint'
  > = createAdvancingTopicSelectionCheckpointControlFixture(),
  acceptedRisks: TopicSelectionAcceptedRiskRecord[] = [],
) {
  const repository = new InMemoryTopicSelectionV1cHumanPromotionDecisionRepository();
  const promotionGateService = new StubPromotionGateService(handoff);
  const service = new TopicSelectionV1cHumanPromotionDecisionService({
    repository,
    promotionGateService,
    checkpointControl,
    acceptedRiskProvider: {
      findAcceptedRiskById: async (acceptedRiskId) =>
        acceptedRisks.find((risk) => risk.accepted_risk_id === acceptedRiskId) ?? null,
    },
    idFactory: makeIdFactory(),
    now: () => NOW,
  });
  return {
    repository,
    promotionGateService,
    service,
  };
}

async function createAdvancingCheckpointControl() {
  let sequence = 0;
  const controlPlane = new TopicSelectionControlPlaneService(
    new InMemoryTopicSelectionControlPlaneRepository(),
    { idFactory: (prefix) => `${prefix}_${++sequence}`, now: () => NOW },
  );
  const checkpointControl = new TopicSelectionResearchCheckpointService(
    new InMemoryTopicSelectionResearchCheckpointRepository(),
    controlPlane,
    { idFactory: (prefix) => `${prefix}_${++sequence}`, now: () => NOW,
      questionContractPolicy: 'topic-selection-question-contract@v1' }, // Completed legacy-chain fixture.
  );
  const evidence = await checkpointControl.materializeCheckpoint({
    title_card_id: 'title_card_001',
    checkpoint_kind: 'evidence_landscape',
    target_ref: ref('evidence_map', 'evidence_map_001', 'v1'),
    target_snapshot_hash: 'a'.repeat(64),
    allowed_actions: ['advance', 'loopback'],
  });
  await checkpointControl.recordDecision(evidence.research_checkpoint_id, {
    decision_key: 'promotion_evidence_decision',
    decision: 'advance',
    actor: { actor_type: 'human', actor_id: 'reviewer_001' },
    confirmed_snapshot_hash: evidence.target_snapshot_hash,
    rationale: 'Evidence reviewed for promotion.',
    review_payload: {
      review_kind: 'evidence_landscape',
      nearest_work_reviewed: true,
      disconfirming_evidence_reviewed: true,
      source_quality_reviewed: true,
      limitations: [],
    },
  });
  const gap = await checkpointControl.materializeCheckpoint({
    title_card_id: 'title_card_001',
    checkpoint_kind: 'gap_selection',
    target_ref: ref('need_candidate_arena', 'arena_001', 'v1'),
    target_snapshot_hash: 'b'.repeat(64),
    source_refs: [evidence.target_ref],
    allowed_actions: ['advance', 'loopback'],
  });
  await checkpointControl.adaptExistingStageDecision(gap.research_checkpoint_id, {
    decision_authority_ref: ref('human_confirmed_decision', 'gap_decision_001'),
    confirmed_snapshot_hash: gap.target_snapshot_hash,
  });
  const question = await checkpointControl.materializeCheckpoint({
    title_card_id: 'title_card_001',
    checkpoint_kind: 'question_contract',
    target_ref: ref('topic_question_contract', 'topic_question_contract_001', 'v1'),
    target_snapshot_hash: 'c'.repeat(64),
    source_refs: [gap.target_ref],
    allowed_actions: ['advance', 'loopback'],
  });
  await checkpointControl.recordDecision(question.research_checkpoint_id, {
    decision_key: 'promotion_question_decision',
    decision: 'advance',
    actor: { actor_type: 'human', actor_id: 'reviewer_001' },
    confirmed_snapshot_hash: question.target_snapshot_hash,
    rationale: 'Question contract reviewed for promotion.',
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
  return checkpointControl;
}

test('human promotion authority cannot advance an unmapped stable material-risk finding and adapts the exact promotion checkpoint', async () => {
  const checkpointControl = await createAdvancingCheckpointControl();
  const hash = 'd'.repeat(64);
  const findingRef = ref(
    'artifact_ref',
    'risk_finding_001',
    TOPIC_SELECTION_RISK_FINDING_CONTRACT_VERSION,
  );
  const warning = {
    code: 'material_risk_findings_carried_forward',
    message: 'Originality remains exposed to a direct-neighbor result.',
    severity: 'warning' as const,
    refs: [findingRef],
  };
  const handoff = makeGateHandoff({
    promotion_input_snapshot_hash: hash,
    risk_finding_refs: [findingRef],
    snapshot_hashes: {
      bundle_hash: 'bundle_hash_001',
      package_snapshot_hash: 'package_snapshot_hash_001',
      package_draft_input_snapshot_hash: 'package_draft_input_snapshot_hash_001',
      promotion_input_snapshot_hash: hash,
    },
    support: {
      promotion_input_snapshot_hash: hash,
      risk_finding_refs: [findingRef],
      source_refs: [
        ...makeGateHandoff().support.source_refs,
        findingRef,
      ],
      warnings: [warning],
    } as never,
    gate_check: {
      promotion_input_snapshot_hash: hash,
      risk_finding_refs: [findingRef],
      source_refs: [
        ...makeGateHandoff().gate_check.source_refs,
        findingRef,
      ],
      warnings: [warning],
      snapshot_hashes: {
        bundle_hash: 'bundle_hash_001',
        package_snapshot_hash: 'package_snapshot_hash_001',
        package_draft_input_snapshot_hash: 'package_draft_input_snapshot_hash_001',
        promotion_input_snapshot_hash: hash,
      },
    } as never,
  });
  const { service, repository } = makeSubject(handoff, checkpointControl);

  await assert.rejects(
    () => service.recordHumanPromotionDecision({
      promotion_gate_check_id: handoff.promotion_gate_check_id,
      decision: 'promote_to_paper_project',
      human_actor: { actor_type: 'human', actor_id: 'reviewer_001' },
      rationale: 'Do not silently accept the warning.',
      confirmed_snapshot_hash: hash,
    }),
    /pass-with-risk/u,
  );
  assert.equal(await repository.findCurrentBundleByPromotionInputSnapshotId(handoff.promotion_input_snapshot_id), null);

  const action = requiredAction(findingRef.ref_id, 'question');
  action.refs = [findingRef];
  const condition: TopicSelectionPromotionCondition = {
    ...makeCondition(),
    condition_id: 'condition_originality_001',
    condition_code: action.action_code,
    required_action: action,
    refs: [findingRef],
    early_check_obligations: ['Verify novelty against the direct neighbor before implementation scope lock.'],
  };
  const result = await service.recordHumanPromotionDecision({
    promotion_gate_check_id: handoff.promotion_gate_check_id,
    decision: 'promote_with_conditions',
    human_actor: { actor_type: 'human', actor_id: 'reviewer_001' },
    rationale: 'Promote only with an owned novelty verification.',
    confirmed_snapshot_hash: hash,
    conditions: [condition],
  });
  const status = await checkpointControl.getResearchStatus('title_card_001');
  assert.equal(result.promotion_decision.bridge_eligible, true);
  assert.equal(status.required_checkpoint_kind, null);
  assert.equal(status.next_authorized_transition, 'topic-selection.research.create-paper-project-bridge');
});

test('promote_with_conditions requires and freezes conditions in commitment handoff', async () => {
  const { service } = makeSubject();
  const condition = makeCondition();

  const result = await service.recordHumanPromotionDecision({
    promotion_gate_check_id: 'promotion_gate_check_001',
    decision: 'promote_with_conditions',
    human_actor: {
      actor_type: 'human',
      actor_id: 'reviewer_001',
    },
    rationale: 'Ready with a condition.',
    confirmed_snapshot_hash: 'promotion_input_snapshot_hash_001',
    conditions: [condition],
    allowed_refinements: [
      {
        refinement_code: 'wording_only',
        scope: 'title_and_abstract_claim_wording',
        refs: [ref('topic_package', 'topic_package_001')],
      },
    ],
  });

  assert.equal(result.promotion_commitment_profile?.conditions[0]?.condition_code, 'clarify_contribution_claim');
  assert.equal(
    result.bridge_handoff?.early_check_obligations.includes('Re-check contribution claim before outline lock.'),
    true,
  );

  await assert.rejects(
    () => makeSubject().service.recordHumanPromotionDecision({
      promotion_gate_check_id: 'promotion_gate_check_001',
      decision: 'promote_with_conditions',
      human_actor: {
        actor_type: 'human',
        actor_id: 'reviewer_001',
      },
      rationale: 'Missing condition.',
      confirmed_snapshot_hash: 'promotion_input_snapshot_hash_001',
    }),
    (error) => error instanceof AppError && error.errorCode === 'GATE_CONSTRAINT_FAILED',
  );
});

test('same human decision key is idempotent while same snapshot different decision conflicts', async () => {
  const { service } = makeSubject();
  const input = {
    promotion_gate_check_id: 'promotion_gate_check_001',
    decision: 'promote_to_paper_project' as const,
    human_actor: {
      actor_type: 'human' as const,
      actor_id: 'reviewer_001',
    },
    rationale: 'Ready to promote.',
    confirmed_snapshot_hash: 'promotion_input_snapshot_hash_001',
  };

  const first = await service.recordHumanPromotionDecision(input);
  const second = await service.recordHumanPromotionDecision(input);

  assert.equal(second.promotion_decision.promotion_decision_id, first.promotion_decision.promotion_decision_id);
  await assert.rejects(
    () => service.recordHumanPromotionDecision({
      ...input,
      decision: 'park',
      rationale: 'Different decision.',
    }),
    (error) => error instanceof AppError && error.errorCode === 'VERSION_CONFLICT',
  );
});

// T-128 W-13 provenance-integrity guard. The pure-human POST /topic-selection/v1c/promotion-decisions route uses
// additionalProperties:true, so an unknown body field survives schema validation and reaches the controller, which
// passes request.body straight into recordHumanPromotionDecision. This proves a caller-smuggled
// `delegated_decision_provenance` on the decision input is NOT persisted — a fully-human decision can never be
// falsely stamped as agent-delegated (the inverse of impersonation; this protects audit trust). The guard must hold
// regardless of decision class, so it is exercised on both a promote (bridge-eligible) and a non-promote (park)
// decision — each in a fresh subject, since one promotion input snapshot can carry only one current decision.
for (const decision of ['promote_to_paper_project', 'park'] as const) {
  test(`pure-human writer ignores a spoofed delegated_decision_provenance on a ${decision} decision (not persisted)`, async () => {
    const { service, repository } = makeSubject();

    // A hostile HTTP client smuggling a fabricated provenance marker through the additionalProperties:true body.
    const spoofedBody = {
      promotion_gate_check_id: 'promotion_gate_check_001',
      decision,
      human_actor: { actor_type: 'human', actor_id: 'reviewer_001' },
      rationale: 'Fully human decision.',
      confirmed_snapshot_hash: 'promotion_input_snapshot_hash_001',
      delegated_decision_provenance: {
        source: 'codex_delegated',
        admission_identity_hash: 'forged_admission_identity_hash',
      },
    } as unknown as RecordHumanPromotionDecisionInput;

    const result = await service.recordHumanPromotionDecision(spoofedBody);
    const stored = await repository.findPromotionDecisionById(result.promotion_decision.promotion_decision_id);

    assert.equal(
      result.promotion_decision.delegated_decision_provenance ?? null,
      null,
      'a fully-human decision must never be stamped as agent-delegated from a request-body field',
    );
    assert.equal(stored?.delegated_decision_provenance ?? null, null);
  });
}
