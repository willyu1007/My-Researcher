import assert from 'node:assert/strict';
import test from 'node:test';
import { AppError } from '../errors/app-error.js';
import {
  PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID,
  PAPER_IMPLEMENTATION_CORE_MOTIVE_BOOTSTRAP_PROFILE_ID,
  PAPER_IMPLEMENTATION_CROSS_BOARD_SYNTHESIS_PROFILE_ID,
  PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
  PAPER_IMPLEMENTATION_EVIDENCE_BOARD_CURATION_PROFILE_ID,
  PAPER_IMPLEMENTATION_EXPERIMENT_CRITIQUE_PROFILE_ID,
  PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_PROFILE_ID,
  PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_PROFILE_ID,
  PAPER_IMPLEMENTATION_MOTIVE_DECOMPOSITION_PROFILE_ID,
  PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_PROFILE_ID,
  PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_PROFILE_ID,
  PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_REVIEW_PROFILE_ID,
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROFILE_ID,
  PAPER_IMPLEMENTATION_TRACE_INTEGRITY_DEBATE_PROFILE_ID,
  PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_PROFILE_ID,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import {
  TOPIC_SELECTION_V1B_N6_DEBATE_ARBITER_PROFILE_ID,
  TOPIC_SELECTION_V1B_N6_DEBATE_CRITIC_PROFILE_ID,
  TOPIC_SELECTION_V1B_N6_DEBATE_EXPLORER_PROFILE_ID,
  TOPIC_SELECTION_V1B_N6_REFINEMENT_DELTA_DEBATE_EXPLORER_PROFILE_ID,
  TOPIC_SELECTION_V1B_N6_REFINEMENT_DELTA_DEBATE_CRITIC_PROFILE_ID,
  TOPIC_SELECTION_V1B_N6_REFINEMENT_DELTA_DEBATE_ARBITER_PROFILE_ID,
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_PROFILE_IDS,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-workflow-harness-contracts';
import {
  createDefaultTopicSelectionModelProfileRegistry,
  TOPIC_SELECTION_EVIDENCE_CONVERGENCE_ROUND_PROFILE_IDS,
  TOPIC_SELECTION_CONFIRMATION_SEMANTIC_REVIEW_SINGLE_AGENT_PROFILE_ID,
  TOPIC_SELECTION_EVIDENCE_MAP_EXTRACTION_SINGLE_AGENT_PROFILE_ID,
  TOPIC_SELECTION_GENERATE_NEED_CANDIDATE_SINGLE_AGENT_PROFILE_ID,
  TOPIC_SELECTION_NEED_ADJUDICATION_SINGLE_AGENT_PROFILE_ID,
  TOPIC_SELECTION_NEED_DISCOVERY_ARBITER_FINAL_PROFILE_ID,
  TOPIC_SELECTION_NEED_DISCOVERY_ARBITER_FRAMING_PROFILE_ID,
  TOPIC_SELECTION_NEED_DISCOVERY_DEEP_CRITIC_PROFILE_ID,
  TOPIC_SELECTION_NEED_DISCOVERY_EXPLORER_PROFILE_ID,
  TOPIC_SELECTION_RESEARCH_ARENA_OPPORTUNITY_SCOUT_PROFILE_ID,
  TOPIC_SELECTION_RESEARCH_ARENA_PRIOR_ART_TOPIC_KILLER_PROFILE_ID,
  TOPIC_SELECTION_RESOURCE_SAMPLING_CLASSIFICATION_PROFILE_ID,
  TOPIC_SELECTION_V1C_BOUNDED_MICRO_DEBATE_PROFILE_ID,
  TOPIC_SELECTION_V1C_DELEGATED_PROMOTION_DECISION_PROFILE_ID,
  TOPIC_SELECTION_V1C_DOWNSTREAM_FEEDBACK_NORMALIZATION_PROFILE_ID,
  TOPIC_SELECTION_V1C_PROMOTION_DECISION_SUPPORT_PROFILE_ID,
  TopicSelectionModelProfileRegistryService,
} from './topic-selection-model-profile-registry-service.js';

const PAPER_IMPLEMENTATION_PROMOTED_PROFILE_IDS = [
  PAPER_IMPLEMENTATION_TRACE_INTEGRITY_DEBATE_PROFILE_ID,
  PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID,
  PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROFILE_ID,
  PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_PROFILE_ID,
  PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_REVIEW_PROFILE_ID,
  PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_PROFILE_ID,
  PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_PROFILE_ID,
  PAPER_IMPLEMENTATION_CROSS_BOARD_SYNTHESIS_PROFILE_ID,
  PAPER_IMPLEMENTATION_EVIDENCE_BOARD_CURATION_PROFILE_ID,
  PAPER_IMPLEMENTATION_CORE_MOTIVE_BOOTSTRAP_PROFILE_ID,
  PAPER_IMPLEMENTATION_MOTIVE_DECOMPOSITION_PROFILE_ID,
  PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_PROFILE_ID,
  PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_PROFILE_ID,
  PAPER_IMPLEMENTATION_EXPERIMENT_CRITIQUE_PROFILE_ID,
] as const;

test('bounded ResultAnalysis configuration rejects invalid native limits without changing other PI defaults', () => {
  const service = new TopicSelectionModelProfileRegistryService();
  const other = service.resolveProfile({ profile_id: PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_PROFILE_ID,
    execution_mode: 'provider_llm', run_mode: 'product' });
  assert.deepEqual(other.selected_model_option?.provider_overrides, {});
  for (const invalid of [{ max_output_tokens: 0 }, { max_output_tokens: 0.5 }, { service_tier: 'priority' }]) {
    const registry = createDefaultTopicSelectionModelProfileRegistry();
    const profile = registry.profiles.find((item) => item.profile_id === PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROFILE_ID);
    const option = profile?.model_options.find((item) => item.use_when.includes('default_provider_run'));
    assert.ok(option);
    Object.assign(option.provider_overrides, invalid);
    assert.equal(service.validateRegistry(registry).valid, false);
  }
});

test('only qualified topic-selection profiles admit product CLI execution without provider options', () => {
  const service = new TopicSelectionModelProfileRegistryService();
  const ids = TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_PROFILE_IDS;
  const qualified = new Set<string>([
    ids.constraint_profile_support, ids.intake_readiness_support, ids.slice_selection_support,
    ids.n6_loopback_triage_support, ids.n7_candidate_grouping_support, ids.n7_failed_trial_synthesis_support,
    ids.research_slice_options_single_agent, ids.topic_question_candidates_single_agent, ids.topic_value_assessment_single_agent,
    ids.n7_n8_debate_admission_support, ids.n7_n6_refinement_delta_admission,
    ids.n8_bounded_debate, TOPIC_SELECTION_V1B_N6_DEBATE_EXPLORER_PROFILE_ID,
    TOPIC_SELECTION_V1B_N6_DEBATE_CRITIC_PROFILE_ID, TOPIC_SELECTION_V1B_N6_DEBATE_ARBITER_PROFILE_ID,
    TOPIC_SELECTION_V1B_N6_REFINEMENT_DELTA_DEBATE_EXPLORER_PROFILE_ID,
    TOPIC_SELECTION_V1B_N6_REFINEMENT_DELTA_DEBATE_CRITIC_PROFILE_ID,
    TOPIC_SELECTION_V1B_N6_REFINEMENT_DELTA_DEBATE_ARBITER_PROFILE_ID,
    TOPIC_SELECTION_RESOURCE_SAMPLING_CLASSIFICATION_PROFILE_ID,
    TOPIC_SELECTION_EVIDENCE_MAP_EXTRACTION_SINGLE_AGENT_PROFILE_ID,
    TOPIC_SELECTION_GENERATE_NEED_CANDIDATE_SINGLE_AGENT_PROFILE_ID,
    TOPIC_SELECTION_NEED_DISCOVERY_EXPLORER_PROFILE_ID, TOPIC_SELECTION_NEED_DISCOVERY_DEEP_CRITIC_PROFILE_ID,
    TOPIC_SELECTION_NEED_DISCOVERY_ARBITER_FRAMING_PROFILE_ID, TOPIC_SELECTION_NEED_DISCOVERY_ARBITER_FINAL_PROFILE_ID,
    TOPIC_SELECTION_NEED_ADJUDICATION_SINGLE_AGENT_PROFILE_ID, TOPIC_SELECTION_CONFIRMATION_SEMANTIC_REVIEW_SINGLE_AGENT_PROFILE_ID,
    TOPIC_SELECTION_V1C_PROMOTION_DECISION_SUPPORT_PROFILE_ID, TOPIC_SELECTION_V1C_BOUNDED_MICRO_DEBATE_PROFILE_ID,
    TOPIC_SELECTION_V1C_DELEGATED_PROMOTION_DECISION_PROFILE_ID, TOPIC_SELECTION_V1C_DOWNSTREAM_FEEDBACK_NORMALIZATION_PROFILE_ID,
    ...Object.values(TOPIC_SELECTION_EVIDENCE_CONVERGENCE_ROUND_PROFILE_IDS),
    TOPIC_SELECTION_RESEARCH_ARENA_OPPORTUNITY_SCOUT_PROFILE_ID, TOPIC_SELECTION_RESEARCH_ARENA_PRIOR_ART_TOPIC_KILLER_PROFILE_ID,
  ]);
  assert.equal(qualified.size, 36);
  const registry = createDefaultTopicSelectionModelProfileRegistry();
  assert.deepEqual(new Set(registry.profiles.filter(profile => profile.allowed_execution_modes.includes('codex_cli'))
    .map(profile => profile.profile_id)), qualified);
  for (const profile of registry.profiles) {
    const resolve = () => service.resolveProfile({ profile_id: profile.profile_id,
      execution_mode: 'codex_cli', run_mode: 'product', model_option_id: null });
    if (qualified.has(profile.profile_id)) {
      assert.equal(resolve().selected_model_option, null);
      assert.deepEqual(profile.run_mode_eligibility.codex_cli, ['product']);
    } else {
      assert.throws(resolve, AppError);
      assert.deepEqual(profile.run_mode_eligibility.codex_cli, []);
    }
  }
});

test('model profile registry keeps PaperImplementation product mode provider-only', () => {
  const service = new TopicSelectionModelProfileRegistryService();

  for (const profileId of PAPER_IMPLEMENTATION_PROMOTED_PROFILE_IDS) {
    const productProvider = service.resolveProfile({
      profile_id: profileId,
      execution_mode: 'provider_llm',
      run_mode: 'product',
    });
    assert.deepEqual(productProvider.profile.run_mode_eligibility, {
      mocked_llm: ['test', 'acceptance'],
      codex_assisted: ['test', 'acceptance'],
      codex_cli: [],
      provider_llm: ['acceptance', 'product'],
    });
    assert.equal(productProvider.selected_model_option?.provider_id, 'openai');

    assert.throws(
      () => service.resolveProfile({
        profile_id: profileId,
        execution_mode: 'codex_assisted',
        run_mode: 'product',
      }),
      (error: unknown) =>
        error instanceof AppError
        && error.errorCode === 'INVALID_PAYLOAD'
        && error.message === 'run_mode is not allowed by model profile.',
    );
    assert.throws(
      () => service.resolveProfile({
        profile_id: profileId,
        execution_mode: 'mocked_llm',
        run_mode: 'product',
      }),
      (error: unknown) =>
        error instanceof AppError
        && error.errorCode === 'INVALID_PAYLOAD'
        && error.message === 'run_mode is not allowed by model profile.',
    );

    const codexAcceptance = service.resolveProfile({
      profile_id: profileId,
      execution_mode: 'codex_assisted',
      run_mode: 'acceptance',
    });
    assert.equal(codexAcceptance.selected_model_option, null);

    const mockedTest = service.resolveProfile({
      profile_id: profileId,
      execution_mode: 'mocked_llm',
      run_mode: 'test',
    });
    assert.equal(mockedTest.selected_model_option, null);
  }
});
