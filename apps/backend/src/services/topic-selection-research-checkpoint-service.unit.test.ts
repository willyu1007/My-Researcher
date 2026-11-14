import { TopicSelectionResearchCheckpointBackfillService } from './topic-selection-research-checkpoint-backfill-service.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import { TopicSelectionResearchCheckpointController } from '../controllers/topic-selection-research-checkpoint-controller.js';
import { registerTopicSelectionResearchCheckpointRoutes } from '../routes/topic-selection-research-checkpoint-routes.js';
import type {
  TopicSelectionEvidenceMapRecord,
  TopicSelectionEvidenceUnitRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-evidence-map-contracts';
import type {
  TopicSelectionCoverageAssessmentRecord,
  TopicSelectionCoverageRowIntentRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-search-resource-contracts';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { InMemoryTopicSelectionResearchCheckpointRepository } from '../repositories/in-memory-topic-selection-research-checkpoint-repository.js';
import type { TopicSelectionResearchArenaRepository } from '../repositories/topic-selection-research-arena.repository.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import { TopicSelectionResearchCheckpointService } from './topic-selection-research-checkpoint-service.js';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const HASH_C = 'c'.repeat(64);
const HASH_D = 'd'.repeat(64);
const NOW = '2026-08-25T10:00:00.000Z';

type StageProjectionSources = NonNullable<
  ConstructorParameters<typeof TopicSelectionResearchCheckpointService>[2]
>['stageProjectionSources'];

function createService(
  stageProjectionSources?: StageProjectionSources,
  arenaRepository?: Pick<TopicSelectionResearchArenaRepository, 'findCurrentSession'>,
) {
  let sequence = 0;
  const controlPlane = new TopicSelectionControlPlaneService(
    new InMemoryTopicSelectionControlPlaneRepository(),
    { idFactory: (prefix) => `${prefix}_${++sequence}`, now: () => NOW },
  );
  const repository = new InMemoryTopicSelectionResearchCheckpointRepository();
  const options = {
    idFactory: (prefix: string) => `${prefix}_${++sequence}`,
    now: () => NOW,
    stageProjectionSources,
    arenaRepository,
    // Explicit legacy composition qualifies immutable pre-cutover records.
    questionContractPolicy: 'topic-selection-question-contract@v1' as const,
  };
  const service = new TopicSelectionResearchCheckpointService(repository, controlPlane, options);
  return { controlPlane, repository, service };
}

async function materialize(
  service: TopicSelectionResearchCheckpointService,
  targetSnapshotHash = HASH_A,
) {
  return service.materializeCheckpoint({
    title_card_id: 'title_1',
    checkpoint_kind: 'evidence_landscape',
    target_ref: {
      ref_type: 'evidence_map',
      ref_id: targetSnapshotHash === HASH_A ? 'evidence_1' : 'evidence_2',
      title_card_id: 'title_1',
    },
    target_snapshot_hash: targetSnapshotHash,
    source_refs: [{ ref_type: 'literature_record', ref_id: 'paper_1' }],
    allowed_actions: ['loopback', 'advance'],
    packet_payload: {
      nearest_work: [{ title: 'Closest baseline' }],
      disconfirming_evidence: [{ claim: 'Alternative explanation' }],
    },
  });
}

function advancingDecision(snapshotHash = HASH_A) {
  return {
    decision_key: `decision_${snapshotHash[0]}`,
    decision: 'advance' as const,
    actor: { actor_type: 'human' as const, actor_id: 'researcher_1' },
    confirmed_snapshot_hash: snapshotHash,
    rationale: 'Reviewed the current nearest work, challenges, and source quality.',
    review_payload: {
      review_kind: 'evidence_landscape' as const,
      nearest_work_reviewed: true,
      disconfirming_evidence_reviewed: true,
      source_quality_reviewed: true,
      limitations: [],
    },
  };
}

async function materializeSelectedArenaGap(service: TopicSelectionResearchCheckpointService) {
  const firstRef = {
    ref_type: 'need_candidate',
    ref_id: 'candidate_selected',
    title_card_id: 'title_1',
    version_id: 'v1',
  };
  const alternativeRef = {
    ref_type: 'need_candidate',
    ref_id: 'candidate_parked',
    title_card_id: 'title_1',
    version_id: 'v1',
  };
  const rolePositions = (disposition: 'selected' | 'parked') => [
    { participant_role: 'opportunity_scout' as const, recommended_disposition: disposition },
    { participant_role: 'prior_art_topic_killer' as const, recommended_disposition: disposition },
  ];
  const advisory = {
    schema_version: 'TopicSelectionResearchGapArenaAdvisory@v1' as const,
    arena_session_ref: { ref_type: 'research_arena_session', ref_id: 'arena_1', title_card_id: 'title_1' },
    arena_input_snapshot_ref: { ref_type: 'input_snapshot', ref_id: 'arena_input_1', title_card_id: 'title_1' },
    arena_synthesis_ref: { ref_type: 'artifact_ref', ref_id: 'arena_synthesis_1', title_card_id: 'title_1' },
    arena_synthesis_hash: HASH_B,
    outcome: 'selected' as const,
    summary: 'Select the stronger candidate while keeping one viable alternative parked.',
    candidate_dispositions: [
      {
        candidate_ref: firstRef,
        disposition: 'selected' as const,
        rationale: 'Best current evidence-grounded path.',
        drop_reason_code: null,
        reopening_conditions: [],
        selected_against_candidate_ref: null,
        role_positions: rolePositions('selected'),
      },
      {
        candidate_ref: alternativeRef,
        disposition: 'parked' as const,
        rationale: 'Keep available if the selected mechanism fails.',
        drop_reason_code: null,
        reopening_conditions: ['Selected mechanism becomes infeasible.'],
        selected_against_candidate_ref: firstRef,
        role_positions: rolePositions('parked'),
      },
    ],
    risk_finding_refs: [],
    preserved_finding_ids: [],
    unresolved_dissent: [],
    required_next_delta: null,
    support_only: true as const,
  };
  const checkpoint = await service.materializeCheckpoint({
    title_card_id: 'title_1',
    checkpoint_kind: 'gap_selection',
    target_ref: { ref_type: 'need_candidate_arena', ref_id: 'arena_target_1', title_card_id: 'title_1' },
    target_snapshot_hash: HASH_C,
    source_refs: [firstRef, alternativeRef],
    allowed_actions: ['advance', 'hold', 'loopback', 'reject'],
    packet_payload: {
      candidate_entries: [
        { need_candidate_ref: firstRef, semantic_group_key: 'group_selected', machine_viable: true },
        { need_candidate_ref: alternativeRef, semantic_group_key: 'group_parked', machine_viable: true },
      ],
      arena_advisory: advisory,
      arena_advisory_issue_codes: [],
    },
  });
  const humanReview = {
    research_checkpoint_id: checkpoint.research_checkpoint_id,
    confirmed_candidate_pool_hash: checkpoint.target_snapshot_hash,
    selected_candidate_ref: firstRef,
    direct_prior_art_pressure_reviewed: true,
    disconfirming_evidence_reviewed: true,
    candidate_reviews: [
      {
        need_candidate_ref: firstRef,
        disposition: 'selected' as const,
        distinct_from_selected_axes: [],
        rationale: 'Best current path.',
      },
      {
        need_candidate_ref: alternativeRef,
        disposition: 'viable_alternative' as const,
        distinct_from_selected_axes: ['mechanism' as const],
        rationale: 'Substantively distinct fallback.',
      },
    ],
  };
  return { advisory, alternativeRef, checkpoint, firstRef, humanReview };
}

function humanConfirmNeedIntent(
  humanReview: Awaited<ReturnType<typeof materializeSelectedArenaGap>>['humanReview'],
  actorId = 'researcher_1',
) {
  return {
    schema_version: 'TopicSelectionHumanConfirmNeedIntent@v1' as const,
    adjudication_result_ref: {
      ref_type: 'validate_need_adjudication_result',
      ref_id: 'adjudication_1',
      title_card_id: 'title_1',
    },
    output_validated_need_ref: {
      ref_type: 'validated_need',
      ref_id: 'validated_need_1',
      title_card_id: 'title_1',
    },
    confirmation_input: {
      schema_version: 'HumanConfirmationInput@v1' as const,
      actor_mode: 'human' as const,
      accountable_human_ref: { actor_type: 'human' as const, actor_id: actorId },
      rationale: 'Advance after reviewing the complete frozen candidate portfolio.',
      accepted_risk_refs: [],
      required_check_results: [],
      delegated_executor: null,
      gap_selection_review: humanReview,
      arena_advisory_review_ref: null,
    },
  };
}

async function materializeQuestion(
  service: TopicSelectionResearchCheckpointService,
  input: { snapshotHash: string; contractId: string; sliceVersion: string },
) {
  return service.materializeCheckpoint({
    title_card_id: 'title_question',
    checkpoint_kind: 'question_contract',
    target_ref: {
      ref_type: 'topic_question_contract',
      ref_id: input.contractId,
      title_card_id: 'title_question',
      version_id: input.contractId,
    },
    target_snapshot_hash: input.snapshotHash,
    source_refs: [
      {
        ref_type: 'research_slice',
        ref_id: 'research_slice_1',
        title_card_id: 'title_question',
        version_id: input.sliceVersion,
      },
      {
        ref_type: 'evidence_map',
        ref_id: 'evidence_map_question',
        title_card_id: 'title_question',
        version_id: 'v1',
      },
    ],
    allowed_actions: ['advance', 'loopback', 'reject', 'hold'],
    packet_payload: { semantic_design_snapshot: input.snapshotHash },
  });
}

test('backfilled question view retains its top-level frozen claim boundaries', async () => {
  const { service } = createService();
  const checkpoint = await service.materializeCheckpoint({
    title_card_id: 'title_question', checkpoint_kind: 'question_contract', provenance_class: 'backfilled',
    target_ref: { ref_type: 'topic_question_contract', ref_id: 'backfilled_contract', title_card_id: 'title_question' },
    target_snapshot_hash: HASH_A, allowed_actions: ['advance', 'loopback'],
    packet_payload: {
      main_question: 'Does a frozen intervention improve recall?',
      expected_claim: 'A bounded local improvement', fallback_claim: 'An informative null result',
      max_claim_strength: 'One controlled comparison', claim_ceiling: 'The frozen corpus only',
      prohibited_claims: ['Universal superiority'],
    },
  });
  const frozen = await service.getPacket(checkpoint.research_checkpoint_id);
  const human = await service.getStageView('title_question', 'research_question', 'human');
  for (const text of ['A bounded local improvement', 'An informative null result', 'One controlled comparison', 'The frozen corpus only', 'Universal superiority']) {
    assert.ok(human.markdown.includes(text), text);
  }
  assert.deepEqual(await service.getPacket(checkpoint.research_checkpoint_id), frozen);
});

test('continuation envelope advances routine local work only until the next human boundary', async () => {
  const { service } = createService();
  const initialEnvelope = await service.getContinuationEnvelope('title_1');
  assert.equal(initialEnvelope.boundary_reached, false);
  assert.equal(initialEnvelope.target_human_decision_stage, 'evidence_landscape');
  const routineInput = {
    schema_version: 'TopicSelectionResearchContinuationEnvelopeEvaluationInput@v1' as const,
    envelope_hash: initialEnvelope.envelope_hash,
    manifest_hash: initialEnvelope.manifest_hash,
    proposed_effects: [
      'local_read',
      'deterministic_local_write',
      'bounded_non_provider_job',
      'verification',
      'recoverable_retry',
      'selected_local_backend_lifecycle',
    ] as const,
  };
  const routine = await service.evaluateContinuationEnvelope('title_1', routineInput);
  assert.equal(routine.decision, 'continue');
  assert.deepEqual(await service.evaluateContinuationEnvelope('title_1', routineInput), routine);

  const confirmationRequired = await service.evaluateContinuationEnvelope('title_1', {
    ...routineInput,
    proposed_effects: [
      'research_meaning_change',
      'human_authority_write',
      'material_risk_acceptance',
      'provider_or_material_cost',
      'external_acquisition',
      'destructive_or_control_sensitive',
      'target_environment_change',
      'material_scope_expansion',
      'ambiguous_recovery',
    ],
  });
  assert.equal(confirmationRequired.decision, 'stop_for_human');
  assert.equal(confirmationRequired.blocking_effects.length, 9);
  assert.equal((await service.listCheckpoints('title_1')).length, 0);

  const checkpoint = await materialize(service, HASH_A);
  const stale = await service.evaluateContinuationEnvelope('title_1', routineInput);
  assert.equal(stale.decision, 'refresh_envelope');
  assert.deepEqual(stale.reason_codes, ['ENVELOPE_STALE']);
  const pendingEnvelope = await service.getContinuationEnvelope('title_1');
  assert.equal(pendingEnvelope.boundary_reached, true);
  const pending = await service.evaluateContinuationEnvelope('title_1', {
    ...routineInput,
    envelope_hash: pendingEnvelope.envelope_hash,
    manifest_hash: pendingEnvelope.manifest_hash,
  });
  assert.equal(pending.decision, 'stop_for_human');
  assert.deepEqual(pending.reason_codes, ['HUMAN_DECISION_BOUNDARY_REACHED']);

  await service.recordDecision(checkpoint.research_checkpoint_id, advancingDecision());
  const advancedEnvelope = await service.getContinuationEnvelope('title_1');
  assert.equal(advancedEnvelope.boundary_reached, false);
  assert.equal(advancedEnvelope.target_human_decision_stage, 'research_gap');
  const advanced = await service.evaluateContinuationEnvelope('title_1', {
    ...routineInput,
    envelope_hash: advancedEnvelope.envelope_hash,
    manifest_hash: advancedEnvelope.manifest_hash,
  });
  assert.equal(advanced.decision, 'continue');
});

function questionDecision(snapshotHash: string, decisionKey: string) {
  return {
    decision_key: decisionKey,
    decision: 'advance' as const,
    actor: { actor_type: 'human' as const, actor_id: 'researcher_1' },
    confirmed_snapshot_hash: snapshotHash,
    rationale: 'Reviewed the current research design and its claim boundary.',
    review_payload: {
      review_kind: 'question_contract' as const,
      mechanism_identifiable: true,
      proxy_operationalized: true,
      confounds_reviewed: true,
      falsification_reviewed: true,
      claim_ceiling_reviewed: true,
      objections_reviewed: true,
      review_notes: ['Exact-snapshot question confirmation.'],
    },
  };
}

function questionReviewV2() {
  return {
    review_kind: 'question_contract' as const,
    review_version: 'topic-selection-question-review@v2' as const,
    relation_testability_reviewed: true,
    proxy_operationalized: true,
    confounds_reviewed: true,
    falsification_reviewed: true,
    claim_ceiling_reviewed: true,
    objections_reviewed: true,
    deferred_obligations_reviewed: true,
    deferred_item_reviews: [],
    review_notes: ['Review testability, without asserting an established effect.'],
  };
}

test('v2 Human review cannot reinterpret a legacy question checkpoint, including hold', async () => {
  const { service } = createService();
  const checkpoint = await materializeQuestion(service, {
    snapshotHash: HASH_A, contractId: 'legacy_contract', sliceVersion: 'v1',
  });
  await assert.rejects(service.recordDecision(checkpoint.research_checkpoint_id, {
    ...questionDecision(HASH_A, 'mismatched_v2_review'),
    decision: 'hold',
    review_payload: questionReviewV2(),
  }), /review version.*policy/u);
  assert.equal((await service.getCheckpoint(checkpoint.research_checkpoint_id)).status, 'pending');
});

test('checkpoint HTTP review keeps v2 fields intact and rejects hybrid or unknown versions', async t => {
  const { service } = createService();
  const checkpoint = await materializeQuestion(service, {
    snapshotHash: HASH_A, contractId: 'http_legacy_contract', sliceVersion: 'v1',
  });
  const app = Fastify({ logger: false });
  t.after(() => app.close());
  await registerTopicSelectionResearchCheckpointRoutes(app, new TopicSelectionResearchCheckpointController(service));
  const payload = {
    ...questionDecision(HASH_A, 'http_v2_hold'), decision: 'hold', review_payload: questionReviewV2(),
  };
  const submit = (body: object) => app.inject({
    method: 'POST', url: `/topic-selection/checkpoints/${checkpoint.research_checkpoint_id}/decisions`, payload: body,
  });
  assert.equal((await submit(payload)).statusCode, 409);
  assert.equal((await submit({ ...payload, review_payload: {
    ...questionDecision(HASH_A, 'hybrid').review_payload, ...questionReviewV2(),
  } })).statusCode, 400);
  assert.equal((await submit({ ...payload, review_payload: {
    ...questionReviewV2(), review_version: 'topic-selection-question-review@v999',
  } })).statusCode, 400);
  assert.equal((await submit({ ...payload, review_payload: {
    ...questionReviewV2(), relation_testability_reviewed: undefined,
  } })).statusCode, 400);
  assert.equal((await service.getCheckpoint(checkpoint.research_checkpoint_id)).status, 'pending');
  assert.equal((await submit(questionDecision(HASH_A, 'http_legacy_exact'))).statusCode, 201);
});

test('checkpoint lifecycle is recoverable, snapshot-bound, and fail-closed', async () => {
  const { service } = createService();
  const first = await materialize(service);
  const replay = await materialize(service);
  assert.equal(replay.research_checkpoint_id, first.research_checkpoint_id);

  const packet = await service.getPacket(first.research_checkpoint_id);
  assert.deepEqual(packet.packet_payload, {
    nearest_work: [{ title: 'Closest baseline' }],
    disconfirming_evidence: [{ claim: 'Alternative explanation' }],
  });
  await assert.rejects(
    service.assertTransitionAllowed({ title_card_id: 'title_1', checkpoint_kind: 'evidence_landscape' }),
    /has not advanced/u,
  );

  const decision = await service.recordDecision(first.research_checkpoint_id, advancingDecision());
  const decisionReplay = await service.recordDecision(first.research_checkpoint_id, advancingDecision());
  assert.equal(decisionReplay.research_checkpoint_decision_id, decision.research_checkpoint_decision_id);
  await service.assertTransitionAllowed({
    title_card_id: 'title_1',
    checkpoint_kind: 'evidence_landscape',
    target_snapshot_hash: HASH_A,
  });

  const objection = await service.recordObjection(first.research_checkpoint_id, {
    objection_key: 'objection_1',
    severity: 'blocking',
    summary: 'The evidence does not rule out the main alternative.',
    rationale: 'The negative evidence is too weak to distinguish mechanisms.',
    required_loopback: 'evidence_landscape',
    actor: { actor_type: 'human', actor_id: 'researcher_1' },
    confirmed_snapshot_hash: HASH_A,
  });
  await assert.rejects(
    service.assertTransitionAllowed({ title_card_id: 'title_1', checkpoint_kind: 'evidence_landscape' }),
    /open blocking objections/u,
  );
  const second = await materialize(service, HASH_B);
  await assert.rejects(
    service.resolveObjection(objection.research_objection_id, {
      resolution_key: 'resolution_same_snapshot',
      resolution_type: 'resolved_with_evidence',
      actor: { actor_type: 'human', actor_id: 'researcher_1' },
      resolved_snapshot_hash: HASH_A,
      rationale: 'A wording-only change must not resolve the objection.',
      output_refs: [first.target_ref],
    }),
    /current checkpoint snapshot/u,
  );
  await service.resolveObjection(objection.research_objection_id, {
    resolution_key: 'resolution_1',
    resolution_type: 'resolved_with_evidence',
    actor: { actor_type: 'human', actor_id: 'researcher_1' },
    resolved_snapshot_hash: HASH_B,
    rationale: 'A revised evidence landscape now contains the discriminating negative result.',
    output_refs: [
      second.target_ref,
      { ref_type: 'literature_record', ref_id: 'paper_1' },
    ],
  });
  await service.recordDecision(second.research_checkpoint_id, advancingDecision(HASH_B));
  await service.assertTransitionAllowed({
    title_card_id: 'title_1',
    checkpoint_kind: 'evidence_landscape',
    target_snapshot_hash: HASH_B,
  });

  const history = await service.listCheckpoints('title_1');
  assert.equal(history.length, 2);
  assert.equal(history[0]?.status, 'superseded');
  assert.equal(history[0]?.superseded_by_checkpoint_id, second.research_checkpoint_id);
  assert.equal(history[1]?.status, 'decided');
  await assert.rejects(
    service.recordDecision(first.research_checkpoint_id, {
      ...advancingDecision(),
      decision_key: 'late_decision',
    }),
    /not current/u,
  );
  await assert.rejects(
    service.recordDecision(second.research_checkpoint_id, {
      ...advancingDecision(HASH_B),
      decision_key: decision.decision_key,
    }),
    /different checkpoint/u,
  );
});

test('blocking academic-sufficiency objections survive question rewording until the requested slice loopback changes', async () => {
  const { service } = createService();
  const first = await materializeQuestion(service, {
    snapshotHash: HASH_A,
    contractId: 'question_contract_v1',
    sliceVersion: 'v1',
  });
  await service.recordDecision(first.research_checkpoint_id, questionDecision(HASH_A, 'question_decision_v1'));
  const objection = await service.recordObjection(first.research_checkpoint_id, {
    objection_key: 'academic_sufficiency_objection',
    severity: 'critical',
    summary: 'The research object is a parameter choice rather than an academic contribution.',
    rationale: 'Changing top-k wording does not introduce a distinct mechanism or research object.',
    required_loopback: 'research_slice',
    actor: { actor_type: 'human', actor_id: 'researcher_1' },
    confirmed_snapshot_hash: HASH_A,
  });

  const upstreamEvidence = await service.materializeCheckpoint({
    title_card_id: 'title_question',
    checkpoint_kind: 'evidence_landscape',
    target_ref: {
      ref_type: 'evidence_map',
      ref_id: 'evidence_map_revised_for_question',
      title_card_id: 'title_question',
      version_id: 'v2',
    },
    target_snapshot_hash: HASH_B,
    source_refs: [{ ref_type: 'literature_record', ref_id: 'paper_revised' }],
    allowed_actions: ['advance', 'loopback'],
    packet_payload: { revised_for_question_objection: true },
  });
  await service.recordDecision(upstreamEvidence.research_checkpoint_id, {
    ...advancingDecision(HASH_B),
    decision_key: 'upstream_evidence_revision',
  });
  await service.assertTransitionAllowed({
    title_card_id: 'title_question',
    checkpoint_kind: 'evidence_landscape',
    target_ref: upstreamEvidence.target_ref,
  });

  const reworded = await materializeQuestion(service, {
    snapshotHash: HASH_B,
    contractId: 'question_contract_reworded',
    sliceVersion: 'v1',
  });
  await assert.rejects(
    service.resolveObjection(objection.research_objection_id, {
      resolution_key: 'rewording_resolution',
      resolution_type: 'resolved_with_revision',
      actor: { actor_type: 'human', actor_id: 'researcher_1' },
      resolved_snapshot_hash: HASH_B,
      rationale: 'The question wording changed.',
      output_refs: [reworded.target_ref],
    }),
    /revised research_slice authority/u,
  );
  await assert.rejects(
    service.recordDecision(reworded.research_checkpoint_id, questionDecision(HASH_B, 'question_decision_reworded')),
    /unresolved blocking human objection/u,
  );

  const revised = await materializeQuestion(service, {
    snapshotHash: HASH_C,
    contractId: 'question_contract_revised_object',
    sliceVersion: 'v2',
  });
  const revisedSliceRef = revised.source_refs.find((ref) => ref.ref_type === 'research_slice');
  const revisedEvidenceRef = revised.source_refs.find((ref) => ref.ref_type === 'evidence_map');
  assert.ok(revisedSliceRef);
  assert.ok(revisedEvidenceRef);
  await service.resolveObjection(objection.research_objection_id, {
    resolution_key: 'substantive_resolution',
    resolution_type: 'resolved_with_revision',
    actor: { actor_type: 'human', actor_id: 'researcher_1' },
    resolved_snapshot_hash: HASH_C,
    rationale: 'The selected research slice now changes the research object and mechanism.',
    output_refs: [revised.target_ref, revisedSliceRef, revisedEvidenceRef],
  });
  await service.recordDecision(revised.research_checkpoint_id, questionDecision(HASH_C, 'question_decision_v2'));
  await service.assertTransitionAllowed({
    title_card_id: 'title_question',
    checkpoint_kind: 'question_contract',
    target_ref: revised.target_ref,
  });
});

function evidenceMap(): TopicSelectionEvidenceMapRecord {
  return {
    evidence_map_id: 'evidence_map_1',
    workspace_id: null,
    title_card_id: 'title_1',
    evidence_map_version: 'v1',
    status: 'ready',
    review_status: 'machine_checked',
    freshness_status: 'current',
    search_run_ref: { ref_type: 'search_run', ref_id: 'search_run_1', title_card_id: 'title_1' },
    search_plan_ref: { ref_type: 'search_plan', ref_id: 'search_plan_1', title_card_id: 'title_1' },
    literature_snapshot_ref: { ref_type: 'literature_snapshot', ref_id: 'snapshot_1', title_card_id: 'title_1' },
    unit_count: 3,
    support_unit_count: 1,
    challenge_unit_count: 1,
    baseline_unit_count: 1,
    context_unit_count: 0,
    digest_payload: {},
    stale_reason_codes: [],
    artifact_refs: [],
    created_by: 'system',
    created_at: NOW,
  };
}

function coverageRow(id: string, role: 'support' | 'challenge' | 'baseline'): TopicSelectionCoverageRowIntentRecord {
  return {
    coverage_row_intent_id: id,
    search_plan_id: 'search_plan_1',
    workspace_id: null,
    title_card_id: 'title_1',
    coverage_key: id,
    intent_type: role,
    query: `${role} query`,
    rationale: `${role} coverage`,
    required: true,
    priority: 1,
    target_source_types: ['paper'],
    expected_evidence_role: role,
    refs: [],
    created_at: NOW,
  };
}

function coverageAssessment(
  id: string,
  rowId: string,
  verdict: TopicSelectionCoverageAssessmentRecord['verdict'],
  createdAt: string,
): TopicSelectionCoverageAssessmentRecord {
  return {
    coverage_assessment_id: id,
    search_plan_id: 'search_plan_1',
    coverage_row_intent_id: rowId,
    verdict,
    issue_codes: verdict === 'missing' ? ['NO_DIRECT_EVIDENCE'] : [],
    confidence: 0.9,
    assessed_by: 'system',
    created_at: createdAt,
  };
}

function evidenceUnit(
  id: string,
  role: 'support' | 'challenge' | 'baseline' | 'context',
  abstractOnly = false,
): TopicSelectionEvidenceUnitRecord {
  return {
    evidence_unit_id: id,
    workspace_id: null,
    title_card_id: 'title_1',
    evidence_map_id: 'evidence_map_1',
    evidence_map_version: 'v1',
    search_run_ref: { ref_type: 'search_run', ref_id: 'search_run_1', title_card_id: 'title_1' },
    search_plan_ref: { ref_type: 'search_plan', ref_id: 'search_plan_1', title_card_id: 'title_1' },
    literature_snapshot_ref: { ref_type: 'literature_snapshot', ref_id: 'snapshot_1', title_card_id: 'title_1' },
    coverage_row_intent_ref: { ref_type: 'coverage_row_intent', ref_id: `coverage_${role}`, title_card_id: 'title_1' },
    literature_ref: { ref_type: 'literature_record', ref_id: `paper_${id}` },
    source_refs: [{ ref_type: 'literature_fulltext', ref_id: `source_${id}` }],
    locator: {
      locator_type: abstractOnly ? 'abstract' : 'section',
      locator_ref: { ref_type: abstractOnly ? 'literature_abstract' : 'literature_section', ref_id: `locator_${id}` },
      literature_ref: { ref_type: 'literature_record', ref_id: `paper_${id}` },
      source_ref: { ref_type: 'literature_source', ref_id: `source_${id}` },
      document_ref: abstractOnly ? null : { ref_type: 'literature_document', ref_id: `document_${id}` },
      section_ref: abstractOnly ? null : { ref_type: 'literature_section', ref_id: `section_${id}` },
    },
    evidence_role: role,
    source_attribution_kind: role === 'challenge' ? 'counter_evidence' : 'source_claim',
    source_statement: `${role} claim`,
    normalized_statement: null,
    interpretation_payload: {},
    extraction_confidence: 0.9,
    abstract_only: abstractOnly,
    review_status: 'machine_checked',
    freshness_status: 'current',
    issue_codes: abstractOnly ? ['ABSTRACT_ONLY_SUPPORT'] : [],
    created_by: 'system',
    created_at: NOW,
  };
}

test('evidence policy blocks abstract-only core, missing neighbor, and missing disconfirming material', async () => {
  const rows = [coverageRow('coverage_support', 'support'), coverageRow('coverage_challenge', 'challenge'), coverageRow('coverage_baseline', 'baseline')];

  const abstractContext = createService();
  const abstractCheckpoint = await abstractContext.service.materializeEvidenceLandscapeCheckpoint({
    evidence_map: evidenceMap(),
    evidence_units: [
      evidenceUnit('support', 'support', true),
      evidenceUnit('challenge', 'challenge'),
      evidenceUnit('baseline', 'baseline'),
    ],
    conflict_sets: [],
    coverage_row_intents: rows,
    coverage_assessments: [],
  });
  assert.equal(abstractCheckpoint.allowed_actions.includes('advance'), false);
  assert.equal(abstractCheckpoint.required_action_refs.length > 0, true);

  const missingContext = createService();
  const missingCheckpoint = await missingContext.service.materializeEvidenceLandscapeCheckpoint({
    evidence_map: evidenceMap(),
    evidence_units: [evidenceUnit('support', 'support')],
    conflict_sets: [],
    coverage_row_intents: rows,
    coverage_assessments: [],
  });
  const packet = await missingContext.service.getPacket(missingCheckpoint.research_checkpoint_id);
  const issueCodes = (packet.packet_payload.policy_issues as Array<{ code: string }>).map((issue) => issue.code);
  assert.deepEqual(issueCodes, ['DIRECT_NEIGHBOR_COVERAGE_REQUIRED', 'DISCONFIRMING_EVIDENCE_REQUIRED']);
});

test('required missing coverage advances only through exact persisted Human acceptance', async () => {
  const { service } = createService();
  const rows = [
    coverageRow('coverage_support', 'support'),
    coverageRow('coverage_challenge', 'challenge'),
    coverageRow('coverage_baseline', 'baseline'),
  ];
  const checkpoint = await service.materializeEvidenceLandscapeCheckpoint({
    evidence_map: evidenceMap(),
    evidence_units: [
      evidenceUnit('support', 'support'),
      evidenceUnit('challenge', 'challenge'),
      evidenceUnit('baseline', 'baseline'),
    ],
    conflict_sets: [],
    coverage_row_intents: rows,
    coverage_assessments: [
      coverageAssessment('assessment_support', 'coverage_support', 'satisfied', NOW),
      coverageAssessment('assessment_challenge', 'coverage_challenge', 'missing', NOW),
      coverageAssessment('assessment_baseline', 'coverage_baseline', 'missing', NOW),
    ],
  });
  const challengeRef = {
    ref_type: 'coverage_row_intent',
    ref_id: 'coverage_challenge',
    title_card_id: 'title_1',
  };
  const baselineRef = {
    ref_type: 'coverage_row_intent',
    ref_id: 'coverage_baseline',
    title_card_id: 'title_1',
  };

  await assert.rejects(
    service.recordDecision(checkpoint.research_checkpoint_id, advancingDecision(checkpoint.target_snapshot_hash)),
    /requires exact Human acceptance/u,
  );
  await assert.rejects(
    service.recordDecision(checkpoint.research_checkpoint_id, {
      ...advancingDecision(checkpoint.target_snapshot_hash),
      decision_key: 'decision_incomplete_coverage',
      review_payload: {
        ...advancingDecision(checkpoint.target_snapshot_hash).review_payload,
        accepted_coverage: {
          coverage_row_refs: [challengeRef],
          rationale: 'Accept only one of two rows.',
        },
      },
    }),
    /exact current missing coverage rows/u,
  );
  await assert.rejects(
    service.recordDecision(checkpoint.research_checkpoint_id, {
      ...advancingDecision(checkpoint.target_snapshot_hash),
      decision_key: 'decision_stale_coverage',
      review_payload: {
        ...advancingDecision(checkpoint.target_snapshot_hash).review_payload,
        accepted_coverage: {
          coverage_row_refs: [{ ...challengeRef, version_id: 'stale' }, baselineRef],
          rationale: 'This includes a stale row representation.',
        },
      },
    }),
    /exact current missing coverage rows/u,
  );

  const acceptedInput = {
    ...advancingDecision(checkpoint.target_snapshot_hash),
    decision_key: 'decision_exact_coverage',
    review_payload: {
      ...advancingDecision(checkpoint.target_snapshot_hash).review_payload,
      accepted_coverage: {
        coverage_row_refs: [challengeRef, baselineRef],
        rationale: 'Accept both exact current missing rows while retaining their risk downstream.',
      },
    },
  };
  const decision = await service.recordDecision(checkpoint.research_checkpoint_id, acceptedInput);
  assert.deepEqual(decision.review_payload, acceptedInput.review_payload);
  assert.deepEqual((await service.getPacket(checkpoint.research_checkpoint_id)).decision, decision);
  const acceptedView = await service.getStageView('title_1', 'evidence_landscape', 'human');
  assert.match(acceptedView.markdown, /人工已接受未解决覆盖风险/u);
  assert.match(acceptedView.markdown, /coverage_challenge、coverage_baseline|coverage_baseline、coverage_challenge/u);
  assert.match(acceptedView.markdown, /Accept both exact current missing rows while retaining their risk downstream\./u);
  assert.deepEqual((await service.getCheckpoint(checkpoint.research_checkpoint_id)).required_action_refs, []);
  await service.assertTransitionAllowed({
    title_card_id: 'title_1',
    checkpoint_kind: 'evidence_landscape',
    target_snapshot_hash: checkpoint.target_snapshot_hash,
  });
  const gapCheckpoint = await service.materializeGapSelectionCheckpoint({
    title_card_id: 'title_1',
    evidence_map_ref: checkpoint.target_ref,
    candidates: [],
  });
  assert.ok(gapCheckpoint.source_refs.some((ref) =>
    ref.ref_type === 'research_checkpoint_decision'
    && ref.ref_id === decision.research_checkpoint_decision_id));
  assert.equal(
    (await service.recordDecision(checkpoint.research_checkpoint_id, acceptedInput)).research_checkpoint_decision_id,
    decision.research_checkpoint_decision_id,
  );
  await assert.rejects(
    service.recordDecision(checkpoint.research_checkpoint_id, {
      ...acceptedInput,
      review_payload: {
        ...acceptedInput.review_payload,
        accepted_coverage: {
          ...acceptedInput.review_payload.accepted_coverage,
          rationale: 'Changed after the decision was recorded.',
        },
      },
    }),
    /different decision content/u,
  );
});

test('legacy evidence replay preserves a superseded checkpoint and shows unrecorded literature limits without rewriting history', async () => {
  const input = {
    evidence_map: evidenceMap(),
    evidence_units: [evidenceUnit('support', 'support'), evidenceUnit('challenge', 'challenge'), evidenceUnit('baseline', 'baseline')],
    conflict_sets: [], coverage_row_intents: [], coverage_assessments: [],
  };
  const fixture = createService();
  const current = await fixture.service.materializeEvidenceLandscapeCheckpoint(input);
  const currentPacket = await fixture.service.getPacket(current.research_checkpoint_id);
  const { literature_coverage_limitations: _limitations, ...legacyPayload } = currentPacket.packet_payload;
  const { service } = createService();
  const legacy = await service.materializeCheckpoint({
    title_card_id: 'title_1', checkpoint_kind: 'evidence_landscape', target_ref: current.target_ref,
    target_snapshot_hash: sha256Text(stableStringify(legacyPayload)),
    source_refs: current.source_refs, allowed_actions: current.allowed_actions,
    required_action_refs: current.required_action_refs, policy_version_id: current.policy_version_id,
    packet_payload: legacyPayload,
  });
  const decisionInput = advancingDecision(legacy.target_snapshot_hash);
  await service.recordDecision(legacy.research_checkpoint_id, decisionInput);
  const human = await service.getStageView('title_1', 'evidence_landscape', 'human');
  assert.match(human.markdown, /原审阅快照未记录近期文献覆盖验证/u);
  const historicalPacket = await service.getPacket(legacy.research_checkpoint_id);
  assert.equal('literature_coverage_limitations' in historicalPacket.packet_payload, false);
  const successor = await service.materializeEvidenceLandscapeCheckpoint({
    ...input, evidence_map: { ...input.evidence_map, evidence_map_id: 'evidence_map_successor', evidence_map_version: 'v2' },
  });
  const replay = await service.materializeEvidenceLandscapeCheckpoint(input);
  assert.equal(replay.research_checkpoint_id, legacy.research_checkpoint_id);
  assert.equal(replay.status, 'superseded');
  assert.deepEqual((await service.getPacket(legacy.research_checkpoint_id)).packet_payload, historicalPacket.packet_payload);
  assert.equal((await service.getStageManifest('title_1')).stages.find((stage) => stage.stage === 'evidence_landscape')?.authority_ref?.ref_id, successor.target_ref.ref_id);
  assert.equal((await service.listCheckpoints('title_1')).length, 2);
  assert.deepEqual((await service.getPacket(legacy.research_checkpoint_id)).decision, historicalPacket.decision);
});

test('Arena advisory review history recovers a deferred label without advancing authority', async () => {
  const { service } = createService();
  const { advisory, checkpoint } = await materializeSelectedArenaGap(service);
  const recorded = await service.recordArenaAdvisoryReview(checkpoint.research_checkpoint_id, {
    idempotency_key: 'recover_defer_once',
    actor: { actor_type: 'human', actor_id: 'researcher_1' },
    confirmed_input_snapshot_id: checkpoint.input_snapshot_id,
    confirmed_candidate_pool_hash: checkpoint.target_snapshot_hash,
    advisory_snapshot_hash: sha256Text(stableStringify(advisory)),
    response: 'defer',
    rationale: 'I need to inspect the evidence first.',
    human_gap_selection_review: null,
  });

  const history = await service.getArenaAdvisoryReviewHistory(checkpoint.research_checkpoint_id);

  assert.equal(history.checkpoint_currentness, 'current');
  assert.equal(history.gap_input_snapshot_id, checkpoint.input_snapshot_id);
  assert.deepEqual(history.reviews.map((item) => item.review_ref), [recorded.review_ref]);
  assert.deepEqual(history.reviews[0]?.advancement_binding, {
    status: 'proposed',
    human_confirmed_decision_ref: null,
  });
  assert.deepEqual(history.projection_issues, []);
  assert.deepEqual(history.reopen_signals, []);
  assert.match(history.history_hash, /^[a-f0-9]{64}$/u);
});

test('advancing Arena advisory labels require and persist the complete HumanConfirmNeed intent', async () => {
  const { service } = createService();
  const { advisory, checkpoint, humanReview } = await materializeSelectedArenaGap(service);
  const base = {
    idempotency_key: 'intent_bound_accept',
    actor: { actor_type: 'human' as const, actor_id: 'researcher_1' },
    confirmed_input_snapshot_id: checkpoint.input_snapshot_id,
    confirmed_candidate_pool_hash: checkpoint.target_snapshot_hash,
    advisory_snapshot_hash: sha256Text(stableStringify(advisory)),
    response: 'accept' as const,
    rationale: 'The recommendation matches the reviewed candidate portfolio.',
    human_gap_selection_review: humanReview,
  };

  await assert.rejects(
    service.recordArenaAdvisoryReview(checkpoint.research_checkpoint_id, base),
    /complete HumanConfirmNeed intent/u,
  );

  const recorded = await service.recordArenaAdvisoryReview(checkpoint.research_checkpoint_id, {
    ...base,
    human_confirm_need_intent: {
      schema_version: 'TopicSelectionHumanConfirmNeedIntent@v1',
      adjudication_result_ref: {
        ref_type: 'validate_need_adjudication_result',
        ref_id: 'adjudication_1',
        title_card_id: 'title_1',
      },
      output_validated_need_ref: {
        ref_type: 'validated_need',
        ref_id: 'validated_need_1',
        title_card_id: 'title_1',
      },
      confirmation_input: {
        schema_version: 'HumanConfirmationInput@v1',
        actor_mode: 'human',
        accountable_human_ref: { actor_type: 'human', actor_id: 'researcher_1' },
        rationale: 'Advance the selected candidate after reviewing the complete frozen portfolio.',
        accepted_risk_refs: [],
        required_check_results: [],
        delegated_executor: null,
        gap_selection_review: humanReview,
        arena_advisory_review_ref: null,
      },
    },
  });
  const persistedIntent = (recorded.review as unknown as {
    human_confirm_need_intent: { intent_hash: string; confirmation_input: { arena_advisory_review_ref: null } };
  }).human_confirm_need_intent;

  assert.match(persistedIntent.intent_hash, /^[a-f0-9]{64}$/u);
  assert.equal(persistedIntent.confirmation_input.arena_advisory_review_ref, null);
});

test('concurrent exact Arena advisory review submissions converge on one artifact', async () => {
  let sequence = 0;
  let tick = 0;
  const now = () => new Date(Date.UTC(2026, 7, 30, 0, 0, 0, tick++)).toISOString();
  const controlPlane = new TopicSelectionControlPlaneService(
    new InMemoryTopicSelectionControlPlaneRepository(),
    { idFactory: (prefix) => `${prefix}_${++sequence}`, now },
  );
  const service = new TopicSelectionResearchCheckpointService(
    new InMemoryTopicSelectionResearchCheckpointRepository(),
    controlPlane,
    { idFactory: (prefix) => `${prefix}_${++sequence}`, now },
  );
  const { advisory, checkpoint, humanReview } = await materializeSelectedArenaGap(service);
  const input = {
    idempotency_key: 'concurrent_exact_review',
    actor: { actor_type: 'human' as const, actor_id: 'researcher_1' },
    confirmed_input_snapshot_id: checkpoint.input_snapshot_id,
    confirmed_candidate_pool_hash: checkpoint.target_snapshot_hash,
    advisory_snapshot_hash: sha256Text(stableStringify(advisory)),
    response: 'accept' as const,
    rationale: 'Exact concurrent retries must converge.',
    human_gap_selection_review: humanReview,
    human_confirm_need_intent: humanConfirmNeedIntent(humanReview),
  };
  const [left, right] = await Promise.all([
    service.recordArenaAdvisoryReview(checkpoint.research_checkpoint_id, input),
    service.recordArenaAdvisoryReview(checkpoint.research_checkpoint_id, input),
  ]);
  assert.equal(left.review_ref.ref_id, right.review_ref.ref_id);
  assert.equal(left.review.review_id, right.review.review_id);
  assert.equal(left.review.created_at, right.review.created_at);
});

test('promotion checkpoint requires the complete chain and maps every advancement risk before bridge eligibility', async () => {
  const { service } = createService();
  const promotionInputRef = {
    ref_type: 'promotion_input_snapshot',
    ref_id: 'promotion_input_1',
    title_card_id: 'title_1',
    version_id: HASH_D,
  };
  const questionContractRef = {
    ref_type: 'topic_question_contract',
    ref_id: 'question_contract_1',
    title_card_id: 'title_1',
    version_id: 'v1',
  };
  const findingRef = {
    ref_type: 'topic_value_assessment',
    ref_id: 'value_assessment_1',
    title_card_id: 'title_1',
  };
  const basePromotionInput = {
    title_card_id: 'title_1',
    promotion_input_snapshot_ref: promotionInputRef,
    promotion_input_snapshot_hash: HASH_D,
    topic_question_contract_ref: questionContractRef,
    source_refs: [findingRef],
    gate_ready: true,
    accepted_risk_refs: [],
    required_actions: [],
    pass_with_risk_findings: [{
      finding_id: 'value_assessment_pass_with_risk',
      summary: 'Originality remains exposed to a direct-neighbor result.',
      refs: [findingRef],
    }],
    critic_findings: [],
    proposed_condition_actions: [],
  };

  const blocked = await service.materializePromotionCheckpoint(basePromotionInput);
  assert.equal(blocked.allowed_actions.includes('advance'), false);
  const blockedPacket = await service.getPacket(blocked.research_checkpoint_id);
  assert.deepEqual(
    (blockedPacket.packet_payload.policy_issue_codes as string[]).sort(),
    ['CHECKPOINT_CHAIN_INCOMPLETE', 'UNMAPPED_PASS_WITH_RISK_FINDING'],
  );

  const evidence = await materialize(service);
  await service.recordDecision(evidence.research_checkpoint_id, advancingDecision());
  const gap = await service.materializeCheckpoint({
    title_card_id: 'title_1',
    checkpoint_kind: 'gap_selection',
    target_ref: { ref_type: 'need_candidate_arena', ref_id: 'arena_1', title_card_id: 'title_1' },
    target_snapshot_hash: HASH_B,
    source_refs: [evidence.target_ref],
    allowed_actions: ['advance', 'loopback'],
  });
  await service.adaptExistingStageDecision(gap.research_checkpoint_id, {
    decision_authority_ref: {
      ref_type: 'human_confirmed_decision',
      ref_id: 'gap_human_decision_1',
      title_card_id: 'title_1',
    },
    confirmed_snapshot_hash: HASH_B,
  });
  const question = await service.materializeCheckpoint({
    title_card_id: 'title_1',
    checkpoint_kind: 'question_contract',
    target_ref: questionContractRef,
    target_snapshot_hash: HASH_C,
    source_refs: [gap.target_ref],
    allowed_actions: ['advance', 'loopback'],
  });
  await service.recordDecision(
    question.research_checkpoint_id,
    questionDecision(HASH_C, 'question_decision_for_promotion'),
  );

  const unmapped = await service.materializePromotionCheckpoint(basePromotionInput);
  const unmappedPacket = await service.getPacket(unmapped.research_checkpoint_id);
  assert.deepEqual(
    unmappedPacket.packet_payload.policy_issue_codes,
    ['UNMAPPED_PASS_WITH_RISK_FINDING'],
  );

  const criticWithoutEvidence = await service.materializePromotionCheckpoint({
    ...basePromotionInput,
    proposed_condition_actions: [{
      action_code: 'verify_direct_neighbor_novelty',
      refs: [findingRef],
    }],
    critic_findings: [{
      finding_id: 'critic_finding_1',
      summary: 'The repair needs source-bound evidence.',
      resolution_status: 'accepted_and_repaired',
      mapping_refs: [],
    }],
  });
  const criticPacket = await service.getPacket(criticWithoutEvidence.research_checkpoint_id);
  assert.deepEqual(
    criticPacket.packet_payload.policy_issue_codes,
    ['UNRESOLVED_INDEPENDENT_CRITIC_FINDING'],
  );

  const qualified = await service.materializePromotionCheckpoint({
    ...basePromotionInput,
    proposed_condition_actions: [{
      action_code: 'verify_direct_neighbor_novelty',
      refs: [findingRef],
    }],
    critic_findings: [{
      finding_id: 'critic_finding_1',
      summary: 'The repair is bound to the inspected value evidence.',
      resolution_status: 'accepted_and_repaired',
      mapping_refs: [findingRef],
    }],
  });
  assert.equal(qualified.allowed_actions.includes('advance'), true);
  await service.adaptExistingStageDecision(qualified.research_checkpoint_id, {
    decision_authority_ref: {
      ref_type: 'human_promotion_decision',
      ref_id: 'human_promotion_decision_1',
      title_card_id: 'title_1',
    },
    confirmed_snapshot_hash: HASH_D,
  });
  await service.assertCompleteCheckpointChain({
    title_card_id: 'title_1',
    promotion_input_snapshot_ref: promotionInputRef,
    promotion_input_snapshot_hash: HASH_D,
  });

  const revisedEvidence = await materialize(service, HASH_D);
  await service.recordDecision(revisedEvidence.research_checkpoint_id, {
    ...advancingDecision(HASH_D),
    decision_key: 'revised_evidence_decision',
  });
  await assert.rejects(
    service.assertCompleteCheckpointChain({
      title_card_id: 'title_1',
      promotion_input_snapshot_ref: promotionInputRef,
      promotion_input_snapshot_hash: HASH_D,
    }),
    /stale upstream checkpoint lineage/u,
  );
});

test('legacy question backfill apply stops before any write and directs native rematerialization', async () => {
  const { controlPlane, repository } = createService();
  const current = new TopicSelectionResearchCheckpointService(repository, controlPlane);
  const source = { listBackfillAnchors: async () => (['evidence_landscape', 'question_contract'] as const).map(checkpoint_kind => ({
    title_card_id: 'backfill-title', checkpoint_kind,
    target_ref: { ref_type: checkpoint_kind === 'question_contract' ? 'topic_question_contract' : 'evidence_map',
      ref_id: checkpoint_kind, title_card_id: 'backfill-title' },
    target_snapshot_payload: { original: true }, source_refs: [], allowed_actions: ['hold'] as Array<'hold'>,
    packet_payload: { original: true },
  })) };
  const backfill = new TopicSelectionResearchCheckpointBackfillService(source, current);
  assert.equal((await backfill.preview()).anchors_seen, 2);
  await assert.rejects(backfill.backfill(), { details: { reason_code: 'N7_BACKFILL_REQUIRES_NATIVE_REMATERIALIZATION' } });
  assert.deepEqual(await current.listCheckpoints('backfill-title'), []);
});
