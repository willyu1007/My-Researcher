import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { PrismaClient } from '@prisma/client';
import type {
  TopicSelectionValidatedNeedRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-need-validation-contracts';
import { PrismaTopicSelectionControlPlaneRepository } from './prisma-topic-selection-control-plane-repository.js';
import { PrismaTopicSelectionNeedValidationRepository } from './prisma-topic-selection-need-validation-repository.js';
import { PrismaTopicSelectionResearchCheckpointRepository } from './prisma-topic-selection-research-checkpoint-repository.js';
import { TopicSelectionControlPlaneService } from '../../services/topic-selection-control-plane-service.js';
import { sha256Text, stableStringify } from '../../services/literature-content-processing-utils.js';
import { TopicSelectionResearchCheckpointService } from '../../services/topic-selection-research-checkpoint-service.js';
import { TopicSelectionRiskFindingService } from '../../services/topic-selection-risk-finding-service.js';

const RUN_PRISMA = Boolean(process.env.DATABASE_URL);
const HASH = 'a'.repeat(64);
const NOW = '2026-08-31T00:00:00.000Z';

test('Prisma checkpoint decisions are atomic under concurrent human submissions', {
  skip: RUN_PRISMA ? false : 'set DATABASE_URL to run Prisma checkpoint integration tests',
}, async () => {
  const databaseUrl = process.env.DATABASE_URL;
  assert.ok(databaseUrl);
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
  const titleCardId = `title_t147_${suffix}`;
  const checkpointRepository = new PrismaTopicSelectionResearchCheckpointRepository(prisma);
  const controlPlane = new TopicSelectionControlPlaneService(
    new PrismaTopicSelectionControlPlaneRepository(prisma),
  );
  const service = new TopicSelectionResearchCheckpointService(checkpointRepository, controlPlane,
    { questionContractPolicy: 'topic-selection-question-contract@v1' }); // Historical concurrency/replay fixture.
  const riskFindingService = new TopicSelectionRiskFindingService(controlPlane);

  try {
    const materialRiskInput = {
      title_card_id: titleCardId,
      source_snapshot_ref: {
        ref_type: 'topic_value_input_snapshot',
        ref_id: `value_input_${suffix}`,
        title_card_id: titleCardId,
      },
      source_snapshot_hash: HASH,
      source_ref: {
        ref_type: 'topic_question_contract',
        ref_id: `question_contract_risk_${suffix}`,
        title_card_id: titleCardId,
      },
      evidence_refs: [],
      risk_notes: ['The frozen local benchmark limits external validity.'],
      reviewer_objections: [],
      reviewer_risks: [],
      top_objections: [],
      critic_triggers: [],
      requires_critic_review: false,
      hard_gates: [],
      dimension_scores: [],
      risk_penalty_summary: null,
    };
    const concurrentFindings = await Promise.all(
      Array.from({ length: 8 }, () => riskFindingService.recordN8Findings(materialRiskInput)),
    );
    assert.equal(new Set(concurrentFindings.flat().map((entry) => entry.ref.ref_id)).size, 1);
    assert.equal(await prisma.topicSelectionArtifactRef.count({
      where: { titleCardId, stableKey: { startsWith: 'topic-selection-risk-finding:' } },
    }), 1);

    const materialize = () => service.materializeCheckpoint({
      title_card_id: titleCardId,
      checkpoint_kind: 'evidence_landscape',
      target_ref: {
        ref_type: 'evidence_map',
        ref_id: `evidence_${suffix}`,
        title_card_id: titleCardId,
      },
      target_snapshot_hash: HASH,
      allowed_actions: ['advance', 'loopback'],
      packet_payload: { nearest_work: [], disconfirming_evidence: [] },
    });
    const materialized = await Promise.all(Array.from({ length: 8 }, () => materialize()));
    const checkpoint = materialized[0]!;
    assert.deepEqual(
      new Set(materialized.map((entry) => entry.research_checkpoint_id)),
      new Set([checkpoint.research_checkpoint_id]),
    );
    assert.equal(await prisma.topicSelectionInputSnapshot.count({
      where: { titleCardId, policyVersion: 'v1' },
    }), 1);
    const decision = (decisionKey: string) => ({
      decision_key: decisionKey,
      decision: 'advance' as const,
      actor: { actor_type: 'human' as const, actor_id: 'researcher_t147' },
      confirmed_snapshot_hash: HASH,
      rationale: 'Exact current evidence review.',
      review_payload: {
        review_kind: 'evidence_landscape' as const,
        nearest_work_reviewed: true,
        disconfirming_evidence_reviewed: true,
        source_quality_reviewed: true,
        limitations: [],
      },
    });
    const results = await Promise.allSettled([
      service.recordDecision(checkpoint.research_checkpoint_id, decision(`decision_a_${suffix}`)),
      service.recordDecision(checkpoint.research_checkpoint_id, decision(`decision_b_${suffix}`)),
    ]);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    assert.equal(fulfilled.length, 1, JSON.stringify(results));
    assert.equal(rejected.length, 1, JSON.stringify(results));

    const stored = await prisma.topicSelectionResearchCheckpointDecision.findMany({
      where: { titleCardId },
    });
    assert.equal(stored.length, 1);
    const replay = await service.recordDecision(
      checkpoint.research_checkpoint_id,
      decision(stored[0]!.decisionKey),
    );
    assert.equal(replay.research_checkpoint_decision_id, stored[0]!.id);

    const gapHash = 'b'.repeat(64);
    const arenaCandidateRef = {
      ref_type: 'need_candidate',
      ref_id: `arena_candidate_${suffix}`,
      version_id: 'v1',
      title_card_id: titleCardId,
    };
    const arenaAdvisory = {
      schema_version: 'TopicSelectionResearchGapArenaAdvisory@v1' as const,
      arena_session_ref: { ref_type: 'research_arena_session', ref_id: `arena_session_${suffix}`, title_card_id: titleCardId },
      arena_input_snapshot_ref: { ref_type: 'input_snapshot', ref_id: `arena_input_${suffix}`, title_card_id: titleCardId },
      arena_synthesis_ref: { ref_type: 'artifact_ref', ref_id: `arena_synthesis_${suffix}`, title_card_id: titleCardId },
      arena_synthesis_hash: '9'.repeat(64),
      outcome: 'evidence_expansion_required' as const,
      summary: 'The current candidate requires more direct evidence.',
      candidate_dispositions: [{
        candidate_ref: arenaCandidateRef,
        disposition: 'parked' as const,
        rationale: 'Direct evidence is still missing.',
        drop_reason_code: null,
        reopening_conditions: ['Add a direct comparison.'],
        selected_against_candidate_ref: null,
        role_positions: [
          { participant_role: 'opportunity_scout' as const, recommended_disposition: 'parked' as const },
          { participant_role: 'prior_art_topic_killer' as const, recommended_disposition: 'parked' as const },
        ],
      }],
      risk_finding_refs: [],
      preserved_finding_ids: [],
      unresolved_dissent: [],
      required_next_delta: 'evidence' as const,
      support_only: true as const,
    };
    const gapCheckpoint = await service.materializeCheckpoint({
      title_card_id: titleCardId,
      checkpoint_kind: 'gap_selection',
      target_ref: {
        ref_type: 'need_candidate_arena',
        ref_id: `arena_${suffix}`,
        title_card_id: titleCardId,
      },
      target_snapshot_hash: gapHash,
      allowed_actions: ['advance', 'loopback'],
      packet_payload: {
        candidate_entries: [{ need_candidate_ref: arenaCandidateRef, semantic_group_key: 'arena_group', machine_viable: true }],
        arena_advisory: arenaAdvisory,
        arena_advisory_issue_codes: [],
      },
    });
    const arenaReviewInput = {
      idempotency_key: `arena_review_${suffix}`,
      actor: { actor_type: 'human' as const, actor_id: 'researcher_t147' },
      confirmed_input_snapshot_id: gapCheckpoint.input_snapshot_id,
      confirmed_candidate_pool_hash: gapCheckpoint.target_snapshot_hash,
      advisory_snapshot_hash: sha256Text(stableStringify(arenaAdvisory)),
      response: 'defer' as const,
      rationale: 'Inspect the current evidence before selecting a candidate.',
      human_gap_selection_review: null,
    };
    const concurrentArenaReviews = await Promise.all(
      Array.from({ length: 8 }, () => service.recordArenaAdvisoryReview(
        gapCheckpoint.research_checkpoint_id,
        arenaReviewInput,
      )),
    );
    assert.equal(new Set(concurrentArenaReviews.map((entry) => entry.review_ref.ref_id)).size, 1);
    assert.equal(await prisma.topicSelectionArtifactRef.count({
      where: { titleCardId, stableKey: { startsWith: 'topic-selection-arena-advisory-review:' } },
    }), 1);
    const restartedService = new TopicSelectionResearchCheckpointService(
      new PrismaTopicSelectionResearchCheckpointRepository(prisma),
      new TopicSelectionControlPlaneService(new PrismaTopicSelectionControlPlaneRepository(prisma)),
      { questionContractPolicy: 'topic-selection-question-contract@v1' },
    );
    const recoveredHistory = await restartedService.getArenaAdvisoryReviewHistory(
      gapCheckpoint.research_checkpoint_id,
    );
    assert.equal(recoveredHistory.reviews.length, 1);
    assert.equal(recoveredHistory.reviews[0]?.review.response, 'defer');
    assert.equal(recoveredHistory.reviews[0]?.advancement_binding.status, 'proposed');
    assert.deepEqual(recoveredHistory.reopen_signals, []);
    const validatedNeedId = `validated_need_${suffix}`;
    const existingAuthorityInput = {
      human_confirmed_decision_id: `human_decision_human_confirm_need_${suffix}`,
      title_card_id: titleCardId,
      target_ref: { ref_type: 'validated_need', ref_id: validatedNeedId, title_card_id: titleCardId },
      decision_type: 'confirm' as const,
      actor: { actor_type: 'human' as const, actor_id: 'researcher_t147' },
      rationale: 'HumanConfirmNeed authority for the frozen candidate pool.',
      resulting_authority_refs: [{
        ref_type: 'validated_need', ref_id: validatedNeedId, title_card_id: titleCardId,
      }],
    };
    const concurrentAuthorities = await Promise.all(
      Array.from({ length: 8 }, () => controlPlane.recordHumanDecision(existingAuthorityInput)),
    );
    const existingAuthority = concurrentAuthorities[0]!;
    assert.equal(new Set(concurrentAuthorities.map((entry) => entry.human_confirmed_decision_id)).size, 1);
    assert.equal(await prisma.topicSelectionHumanConfirmedDecision.count({
      where: { titleCardId, targetRefType: 'validated_need', targetRefId: validatedNeedId },
    }), 1);
    const adapt = () => service.adaptExistingStageDecision(gapCheckpoint.research_checkpoint_id, {
      decision_authority_ref: {
        ref_type: 'human_confirmed_decision',
        ref_id: existingAuthority.human_confirmed_decision_id,
        title_card_id: titleCardId,
      },
      confirmed_snapshot_hash: gapHash,
    });
    const concurrentAdaptations = await Promise.all(Array.from({ length: 8 }, adapt));
    const adapted = concurrentAdaptations[0]!;
    assert.equal(new Set(concurrentAdaptations.map((entry) => entry.decision_authority_ref?.ref_id)).size, 1);
    assert.equal(adapted.status, 'decided');
    assert.equal(adapted.decision_authority_ref?.ref_id, existingAuthority.human_confirmed_decision_id);
    await service.assertTransitionAllowed({ title_card_id: titleCardId, checkpoint_kind: 'gap_selection' });
    const preserved = await service.materializeCheckpoint({
      title_card_id: titleCardId,
      checkpoint_kind: 'gap_selection',
      target_ref: {
        ref_type: 'need_candidate_arena',
        ref_id: `support_only_reprojection_${suffix}`,
        title_card_id: titleCardId,
      },
      target_snapshot_hash: 'c'.repeat(64),
      allowed_actions: ['loopback', 'reject', 'hold'],
      packet_payload: { support_only: true },
      preserve_decided_current: true,
    });
    assert.equal(preserved.research_checkpoint_id, adapted.research_checkpoint_id);
    assert.equal(preserved.status, 'decided');
    assert.equal(await prisma.topicSelectionResearchCheckpoint.count({
      where: { titleCardId, checkpointKind: 'gap_selection' },
    }), 1);

    const needCandidateId = `need_candidate_${suffix}`;
    const evidenceMapId = `evidence_map_need_${suffix}`;
    await prisma.topicSelectionNeedCandidate.create({ data: {
      id: needCandidateId,
      titleCardId,
      evidenceMapId,
      candidateVersion: 'v1',
      lifecycleStatus: 'hypothesis',
      decisionStatus: 'ready_for_validation',
      reviewStatus: 'needs_human_review',
      freshnessStatus: 'current',
      candidateNeed: 'Concurrent HumanConfirmNeed authority must converge.',
      unmetNeedStatement: 'Concurrent exact confirmation previously duplicated authority writes.',
      mechanismType: 'workflow_gap',
      mechanismPayload: {},
      priorArtStatus: 'no_strong_solution_found',
      evidenceMapRef: { ref_type: 'evidence_map', ref_id: evidenceMapId, title_card_id: titleCardId },
      searchRunId: `search_run_${suffix}`,
      searchPlanId: `search_plan_${suffix}`,
      literatureSnapshotId: `literature_snapshot_${suffix}`,
      searchRunRef: { ref_type: 'search_run', ref_id: `search_run_${suffix}`, title_card_id: titleCardId },
      searchPlanRef: { ref_type: 'search_plan', ref_id: `search_plan_${suffix}`, title_card_id: titleCardId },
      literatureSnapshotRef: {
        ref_type: 'literature_snapshot', ref_id: `literature_snapshot_${suffix}`, title_card_id: titleCardId,
      },
      evidenceRoleBundle: {
        support_unit_refs: [], challenge_unit_refs: [], baseline_unit_refs: [], context_unit_refs: [],
      },
      createdBy: 'system',
      createdAt: new Date(NOW),
      updatedAt: new Date(NOW),
    } });
    const validatedNeed: TopicSelectionValidatedNeedRecord = {
      validated_need_id: validatedNeedId,
      workspace_id: null,
      title_card_id: titleCardId,
      source_need_candidate_id: needCandidateId,
      adjudication_result_id: `adjudication_${suffix}`,
      support_packet_id: `support_packet_${suffix}`,
      human_decision_id: existingAuthority.human_confirmed_decision_id,
      validated_need_statement: 'Exact concurrent confirmation converges on one validated need.',
      mechanism_type: 'workflow_gap',
      mechanism_summary: null,
      mechanism_payload: {},
      scope_notes: null,
      non_goal_notes: null,
      prior_art_status: 'no_strong_solution_found',
      evidence_map_ref: { ref_type: 'evidence_map', ref_id: evidenceMapId, title_card_id: titleCardId },
      search_run_ref: { ref_type: 'search_run', ref_id: `search_run_${suffix}`, title_card_id: titleCardId },
      search_plan_ref: { ref_type: 'search_plan', ref_id: `search_plan_${suffix}`, title_card_id: titleCardId },
      literature_snapshot_ref: {
        ref_type: 'literature_snapshot', ref_id: `literature_snapshot_${suffix}`, title_card_id: titleCardId,
      },
      support_packet_ref: {
        ref_type: 'validation_decision_support_packet', ref_id: `support_packet_${suffix}`, title_card_id: titleCardId,
      },
      adjudication_result_ref: {
        ref_type: 'validate_need_adjudication_result', ref_id: `adjudication_${suffix}`, title_card_id: titleCardId,
      },
      human_decision_ref: {
        ref_type: 'human_confirmed_decision',
        ref_id: existingAuthority.human_confirmed_decision_id,
        title_card_id: titleCardId,
      },
      evidence_role_bundle: {
        support_unit_refs: [], challenge_unit_refs: [], baseline_unit_refs: [], context_unit_refs: [],
      },
      strength_assessment_refs: [],
      conflict_refs: [],
      residual_risk_refs: [],
      accepted_risk_refs: [],
      trace_refs: [],
      created_by: 'human',
      created_at: NOW,
    };
    const needRepository = new PrismaTopicSelectionNeedValidationRepository(prisma);
    const confirm = () => needRepository.confirmValidatedNeed({
      validated_need: validatedNeed,
      candidate_patch: {
        lifecycle_status: 'closed',
        decision_status: 'resulted_in_validated_need',
        review_status: 'human_confirmed',
        result_adjudication_id: validatedNeed.adjudication_result_id,
        result_validated_need_id: validatedNeed.validated_need_id,
        updated_at: NOW,
      },
    });
    const concurrentValidatedNeeds = await Promise.all(Array.from({ length: 8 }, confirm));
    assert.equal(new Set(concurrentValidatedNeeds.map((entry) => entry.validated_need.validated_need_id)).size, 1);
    assert.equal(await prisma.topicSelectionValidatedNeed.count({ where: { id: validatedNeedId } }), 1);

    const questionCheckpoint = async (input: {
      contractId: string;
      snapshotHash: string;
      sliceVersion: string;
    }) => service.materializeCheckpoint({
      title_card_id: titleCardId,
      checkpoint_kind: 'question_contract',
      target_ref: {
        ref_type: 'topic_question_contract',
        ref_id: input.contractId,
        title_card_id: titleCardId,
        version_id: input.contractId,
      },
      target_snapshot_hash: input.snapshotHash,
      source_refs: [
        {
          ref_type: 'research_slice',
          ref_id: `research_slice_${suffix}`,
          title_card_id: titleCardId,
          version_id: input.sliceVersion,
        },
        {
          ref_type: 'evidence_map',
          ref_id: `evidence_${suffix}`,
          title_card_id: titleCardId,
        },
      ],
      allowed_actions: ['advance', 'loopback', 'reject', 'hold'],
      packet_payload: { contract_id: input.contractId, slice_version: input.sliceVersion },
    });
    const questionDecision = (snapshotHash: string, decisionKey: string) => ({
      decision_key: decisionKey,
      decision: 'advance' as const,
      actor: { actor_type: 'human' as const, actor_id: 'researcher_t147' },
      confirmed_snapshot_hash: snapshotHash,
      rationale: 'Exact current question-design review.',
      review_payload: {
        review_kind: 'question_contract' as const,
        mechanism_identifiable: true,
        proxy_operationalized: true,
        confounds_reviewed: true,
        falsification_reviewed: true,
        claim_ceiling_reviewed: true,
        objections_reviewed: true,
        review_notes: ['Prisma integration confirmation.'],
      },
    });
    const questionV1 = await questionCheckpoint({
      contractId: `question_contract_v1_${suffix}`,
      snapshotHash: 'c'.repeat(64),
      sliceVersion: 'v1',
    });
    await service.recordDecision(
      questionV1.research_checkpoint_id,
      questionDecision(questionV1.target_snapshot_hash, `question_decision_v1_${suffix}`),
    );
    const objection = await service.recordObjection(questionV1.research_checkpoint_id, {
      objection_key: `academic_objection_${suffix}`,
      severity: 'critical',
      summary: 'Parameter-only framing is academically insufficient.',
      rationale: 'A top-k rewrite does not revise the research object or mechanism.',
      required_loopback: 'research_slice',
      actor: { actor_type: 'human', actor_id: 'researcher_t147' },
      confirmed_snapshot_hash: questionV1.target_snapshot_hash,
    });
    const reworded = await questionCheckpoint({
      contractId: `question_contract_reworded_${suffix}`,
      snapshotHash: 'd'.repeat(64),
      sliceVersion: 'v1',
    });
    await assert.rejects(
      service.resolveObjection(objection.research_objection_id, {
        resolution_key: `reworded_resolution_${suffix}`,
        resolution_type: 'resolved_with_revision',
        actor: { actor_type: 'human', actor_id: 'researcher_t147' },
        resolved_snapshot_hash: reworded.target_snapshot_hash,
        rationale: 'Only the question wording changed.',
        output_refs: [reworded.target_ref],
      }),
      /revised research_slice authority/u,
    );
    const revised = await questionCheckpoint({
      contractId: `question_contract_v2_${suffix}`,
      snapshotHash: 'e'.repeat(64),
      sliceVersion: 'v2',
    });
    const revisedSlice = revised.source_refs.find((ref) => ref.ref_type === 'research_slice');
    const currentEvidence = revised.source_refs.find((ref) => ref.ref_type === 'evidence_map');
    assert.ok(revisedSlice && currentEvidence);
    const substantiveResolution = (resolutionKey: string) => ({
      resolution_key: resolutionKey,
      resolution_type: 'resolved_with_revision' as const,
      actor: { actor_type: 'human' as const, actor_id: 'researcher_t147' },
      resolved_snapshot_hash: revised.target_snapshot_hash,
      rationale: 'The revised slice changes the research object and cites the current evidence authority.',
      output_refs: [revised.target_ref, revisedSlice, currentEvidence],
    });
    const resolutionResults = await Promise.allSettled([
      service.resolveObjection(
        objection.research_objection_id,
        substantiveResolution(`substantive_resolution_a_${suffix}`),
      ),
      service.resolveObjection(
        objection.research_objection_id,
        substantiveResolution(`substantive_resolution_b_${suffix}`),
      ),
    ]);
    assert.equal(resolutionResults.filter((result) => result.status === 'fulfilled').length, 1);
    const rejectedResolution = resolutionResults.find(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    assert.ok(rejectedResolution);
    assert.equal((rejectedResolution.reason as { statusCode?: number }).statusCode, 409);
    await service.recordDecision(
      revised.research_checkpoint_id,
      questionDecision(revised.target_snapshot_hash, `question_decision_v2_${suffix}`),
    );
    await service.assertTransitionAllowed({
      title_card_id: titleCardId,
      checkpoint_kind: 'question_contract',
      target_ref: revised.target_ref,
    });
    const promotionHash = 'f'.repeat(64);
    const promotionInputRef = {
      ref_type: 'promotion_input_snapshot',
      ref_id: `promotion_input_${suffix}`,
      title_card_id: titleCardId,
      version_id: promotionHash,
    };
    const criticEvidenceRef = {
      ref_type: 'topic_value_assessment',
      ref_id: `value_assessment_${suffix}`,
      title_card_id: titleCardId,
    };
    const promotion = await service.materializePromotionCheckpoint({
      title_card_id: titleCardId,
      promotion_input_snapshot_ref: promotionInputRef,
      promotion_input_snapshot_hash: promotionHash,
      topic_question_contract_ref: revised.target_ref,
      source_refs: [criticEvidenceRef],
      gate_ready: true,
      accepted_risk_refs: [],
      required_actions: [],
      pass_with_risk_findings: [],
      critic_findings: [{
        finding_id: `critic_${suffix}`,
        summary: 'The independent critic repair cites the inspected value authority.',
        resolution_status: 'accepted_and_repaired',
        mapping_refs: [criticEvidenceRef],
      }],
      proposed_condition_actions: [],
    });
    assert.equal(promotion.allowed_actions.includes('advance'), true);
    await service.adaptExistingStageDecision(promotion.research_checkpoint_id, {
      decision_authority_ref: {
        ref_type: 'human_promotion_decision',
        ref_id: `human_promotion_decision_${suffix}`,
        title_card_id: titleCardId,
        version_id: promotionHash,
      },
      confirmed_snapshot_hash: promotionHash,
    });
    const completeChain = await service.assertCompleteCheckpointChain({
      title_card_id: titleCardId,
      promotion_input_snapshot_ref: promotionInputRef,
      promotion_input_snapshot_hash: promotionHash,
    });
    assert.deepEqual(
      completeChain.map((entry) => entry.checkpoint_kind),
      ['evidence_landscape', 'gap_selection', 'question_contract', 'promotion'],
    );
    assert.equal(await prisma.topicSelectionResearchObjectionResolution.count({ where: { titleCardId } }), 1);
  } finally {
    await prisma.topicSelectionValidatedNeed.deleteMany({ where: { titleCardId } });
    await prisma.topicSelectionNeedCandidate.deleteMany({ where: { titleCardId } });
    await prisma.topicSelectionResearchObjectionResolution.deleteMany({ where: { titleCardId } });
    await prisma.topicSelectionResearchObjection.deleteMany({ where: { titleCardId } });
    await prisma.topicSelectionResearchCheckpointDecision.deleteMany({ where: { titleCardId } });
    await prisma.topicSelectionResearchCheckpoint.deleteMany({ where: { titleCardId } });
    await prisma.topicSelectionHumanConfirmedDecision.deleteMany({ where: { titleCardId } });
    await prisma.topicSelectionInputSnapshot.deleteMany({ where: { titleCardId } });
    await prisma.topicSelectionArtifactRef.deleteMany({ where: { titleCardId } });
    await prisma.$disconnect();
  }
});
