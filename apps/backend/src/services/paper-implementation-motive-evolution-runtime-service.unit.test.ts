import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_OPTION_DESIGNER_ROLE_SLOT_ID,
  PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_PROFILE_ID,
  PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_RISK_CHALLENGER_ROLE_SLOT_ID,
  PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_SLOT_ID,
  type PaperImplementationMotiveEvolutionChallengeCheck,
  type PaperImplementationMotiveEvolutionDecisionOption,
  type PaperImplementationMotiveEvolutionDesignedOption,
  type PaperImplementationMotiveEvolutionOptionDesignerRoleOutput,
  type PaperImplementationMotiveEvolutionOptionDesignerRoleWireOutput,
  type PaperImplementationMotiveEvolutionRiskChallengerRoleOutput,
  type PaperImplementationMotiveEvolutionRiskChallengerRoleWireOutput,
  type PaperImplementationMotiveEvolutionRoleSlotId,
  type RunPaperImplementationMotiveEvolutionRuntimeRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';

import type {
  ImplementationProject,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-contracts';

import { InMemoryPaperImplementationRepository } from '../repositories/in-memory-paper-implementation-repository.js';
import { InMemoryPaperImplementationRuntimeRepository } from '../repositories/in-memory-paper-implementation-runtime-repository.js';
import { PaperImplementationRuntimeAdmissionService } from './paper-implementation-runtime-admission-service.js';
import { PaperImplementationMotiveEvolutionRuntimeService } from './paper-implementation-motive-evolution-runtime-service.js';
import type {
  TopicSelectionAgentInvocationResult,
} from './topic-selection-agent-orchestrator-service.js';
import {
  sha256Text,
  stableStringify,
} from './literature-content-processing-utils.js';

const PROJECT_ID = 'implementation_project_motive_evolution_runtime_001';
const TITLE_CARD_ID = 'title_card_motive_evolution_runtime_001';
const NOW = '2026-06-09T10:00:00.000Z';
const OPTION_SET_HASH = hash('motive-evolution-option-set-001');

type Outcome =
  'passed' | 'wire_proto_option_key' | 'challenger_option_set_mismatch';

type ProvenanceDriftKind = true | 'identity' | 'source' | 'run_mode';

interface StubCall {
  node_id: string;
  workflow_run_id?: string;
  node_attempt_id?: string | null;
  invocation_attempt_id?: string | null;
  execution_mode: string;
  executor_kind: string;
  run_mode?: string;
  feature_id?: string | null;
  profile_id?: string;
  output_contract?: string;
  model_option_id?: string | null;
  prompt?: {
    promptTemplateId: string;
    version: string;
  };
  schema_name?: string;
  messages: Array<{ role: 'system' | 'user'; content: string }>;
  input_refs?: TopicSelectionFunctionalRef[];
  runtime_token_budget?: unknown;
  debate_extension?: {
    role?: string;
    round_index?: number;
    parent_invocation_attempt_ids?: string[];
  } | null;
}

class StubMotiveEvolutionAgentOrchestrator {
  readonly calls: StubCall[] = [];

  constructor(
    private readonly outcomes: Partial<Record<PaperImplementationMotiveEvolutionRoleSlotId, Outcome[]>> = {},
    private readonly provenanceDrifts: Partial<Record<PaperImplementationMotiveEvolutionRoleSlotId, ProvenanceDriftKind>> = {},
  ) {}

  async invokeStructuredOutput<T>(input: StubCall): Promise<TopicSelectionAgentInvocationResult<T>> {
    this.calls.push(input);
    const roleSlotId = input.node_id as PaperImplementationMotiveEvolutionRoleSlotId;
    const outcome = this.outcomes[roleSlotId]?.shift() ?? 'passed';
    const prior = this.priorRole(input);
    const provenanceDrift = this.provenanceDrifts[roleSlotId] ?? false;
    if (roleSlotId === PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_OPTION_DESIGNER_ROLE_SLOT_ID) {
      return invocationResult(this.designerOutputForOutcome(outcome) as T, input, provenanceDrift);
    }
    return invocationResult(this.challengerOutputForOutcome(outcome, prior) as T, input, provenanceDrift);
  }

  private designerOutputForOutcome(outcome: Outcome): PaperImplementationMotiveEvolutionOptionDesignerRoleOutput {
    if (outcome === 'wire_proto_option_key') {
      // F3-1: an option_key that collides with an Object.prototype member must
      // canonicalize into the by-key map as a normal own property.
      return wireDesignerRoleOutput({
        designed_options: designedOptionsByKey('__proto__'),
      }) as unknown as PaperImplementationMotiveEvolutionOptionDesignerRoleOutput;
    }
    return designerRoleOutput();
  }

  private challengerOutputForOutcome(
    outcome: Outcome,
    prior: PriorRoleMaterial,
  ): PaperImplementationMotiveEvolutionRiskChallengerRoleOutput {
    if (outcome === 'wire_proto_option_key') {
      return wireChallengerRoleOutput(prior, {
        challenged_option_keys: ['__proto__'],
        decision_options: decisionOptionsByKey('__proto__'),
      }) as unknown as PaperImplementationMotiveEvolutionRiskChallengerRoleOutput;
    }
    if (outcome === 'challenger_option_set_mismatch') {
      return challengerRoleOutput(prior, {
        option_set_hash: hash('different-option-set'),
      });
    }
    return challengerRoleOutput(prior);
  }

  private priorRole(input: StubCall): PriorRoleMaterial {
    const userMessage = input.messages.find((message) => message.role === 'user')?.content ?? '{}';
    const parsed = JSON.parse(userMessage) as {
      prior_role_artifacts?: Array<{
        artifact_ref: TopicSelectionFunctionalRef;
        artifact_hash: string;
        option_set_hash?: string | null;
      }>;
    };
    const prior = parsed.prior_role_artifacts?.[0];
    return {
      designer_role_artifact_ref: prior?.artifact_ref ?? ref('motive_evolution_role_artifact', 'designer_missing'),
      designer_role_artifact_hash: prior?.artifact_hash ?? hash('designer-missing'),
      option_set_hash: prior?.option_set_hash ?? OPTION_SET_HASH,
    };
  }
}

interface PriorRoleMaterial {
  designer_role_artifact_ref: TopicSelectionFunctionalRef;
  designer_role_artifact_hash: string;
  option_set_hash: string;
}

test('motive evolution runtime records two-role decision support without domain writes', async () => {
  const { service, repository, orchestrator } = serviceFixture();
  const request = providerRequest();
  const result = await service.runEvolutionDecisionSupport(PROJECT_ID, request);

  assert.equal(result.status, 'passed');
  assert.equal(result.slot_id, PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_SLOT_ID);
  assert.equal(result.workflow_type, 'motive_evolution');
  assert.equal(result.provider_call_count, 2);
  assert.equal(orchestrator.calls.length, 2);
  assert.equal(orchestrator.calls[0]?.node_id, PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_OPTION_DESIGNER_ROLE_SLOT_ID);
  assert.equal(orchestrator.calls[1]?.node_id, PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_RISK_CHALLENGER_ROLE_SLOT_ID);
  assert.equal(orchestrator.calls[0]?.feature_id, 'paper_implementation');
  assert.equal(orchestrator.calls[0]?.profile_id, PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_PROFILE_ID);
  assert.equal(orchestrator.calls[0]?.model_option_id, `${PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_PROFILE_ID}.openai-balanced`);
  assert.equal(Boolean(orchestrator.calls[0]?.runtime_token_budget), true);
  assert.equal(Boolean(orchestrator.calls[1]?.runtime_token_budget), true);
  assert.equal(orchestrator.calls[0]?.debate_extension?.role, 'explorer');
  assert.equal(orchestrator.calls[1]?.debate_extension?.role, 'deep_critic');
  assert.equal(orchestrator.calls[0]?.debate_extension?.round_index, 1);
  assert.equal(orchestrator.calls[1]?.debate_extension?.round_index, 2);
  assert.equal(orchestrator.calls[1]?.debate_extension?.parent_invocation_attempt_ids?.length, 1);
  assert.match(orchestrator.calls[0]?.messages[0]?.content ?? '', /motive evolution decision support/);
  assert.match(orchestrator.calls[1]?.messages[0]?.content ?? '', /Challenge every designer option on its substance/);
  assert.equal(includesRef(orchestrator.calls[0]?.input_refs ?? [], request.target_motive_refs[0]), true);
  assert.equal(includesRef(orchestrator.calls[0]?.input_refs ?? [], request.portfolio_snapshot_ref), true);
  assert.equal(includesRef(orchestrator.calls[0]?.input_refs ?? [], request.evidence_board_refs[0]), true);
  assert.equal(includesRef(orchestrator.calls[0]?.input_refs ?? [], request.trace_manifest_refs[0]), true);
  assert.equal(result.runtime_artifacts.length, 3);
  assert.equal(result.final_runtime_artifact?.artifact_scope, 'final');
  assert.equal(result.final_admission_record?.admission_status, 'admitted');
  assert.equal(
    Object.keys(result.final_runtime_artifact?.artifact_payload.decision_options as Record<string, unknown>).length,
    1,
  );
  assert.equal(result.final_runtime_artifact?.artifact_payload.no_domain_gate_request, true);
  assert.equal(result.final_runtime_artifact?.artifact_payload.no_queue_side_effect, true);
  assert.equal(result.final_runtime_artifact?.artifact_payload.no_motive_write_side_effect, true);
  assert.equal(result.final_runtime_artifact?.artifact_payload.no_motive_evolution_side_effect, true);
  assert.equal(result.final_runtime_artifact?.artifact_payload.no_portfolio_mutation_side_effect, true);
  assert.equal(result.final_runtime_artifact?.artifact_payload.no_board_write_side_effect, true);
  assert.equal(result.final_runtime_artifact?.artifact_payload.no_evidence_binding_side_effect, true);
  assert.equal(result.final_runtime_artifact?.artifact_payload.no_trace_repair_queue_side_effect, true);
  assert.equal(
    (result.final_runtime_artifact?.artifact_payload.cache_identity as Record<string, unknown>).option_set_hash,
    OPTION_SET_HASH,
  );
  for (const forbiddenField of [
    'motive_evolution_decision_request',
    'ApplyMotivePortfolioDecisionRequest',
    'motive_roles_after_decision',
    'core_motive_version_patch',
    'domain_gate_request',
    'queue_action',
    'writer_dto_payload',
    'rendered_prompt_text',
    'raw_provider_output',
    'debate_transcript',
  ]) {
    assert.equal(forbiddenField in (result.final_runtime_artifact?.artifact_payload ?? {}), false);
  }
  assert.equal(result.operational_telemetry.provider_call_count_consistent, true);
  assert.equal(result.operational_telemetry.response_reuse_status_counts.miss, 3);

  const storedArtifacts = await repository.listRuntimeArtifacts(PROJECT_ID, {
    slot_id: PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_SLOT_ID,
  });
  assert.equal(storedArtifacts.length, 3);
  assert.equal(stableStringify(result).includes('raw_provider_response'), false);
  assert.equal(stableStringify(result).includes('motive_evolution_decision_request'), false);
});

test('motive evolution wire prototype-polluting option_key canonicalizes as a plain own key (S3 复审 F3-1)', async () => {
  // F3-1: an option_key of '__proto__' (or any Object.prototype member) used to
  // land as a [[Prototype]] mutation of a plain-object map — the option silently
  // vanished from designed_options and the canonical map carried prototype
  // pollution. A null-prototype map keeps it as a normal own property.
  const { service, orchestrator } = serviceFixture({
    [PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_OPTION_DESIGNER_ROLE_SLOT_ID]: ['wire_proto_option_key'],
    [PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_RISK_CHALLENGER_ROLE_SLOT_ID]: ['wire_proto_option_key'],
  });
  const result = await service.runEvolutionDecisionSupport(PROJECT_ID, {
    ...providerRequest(),
    run_id: 'motive_evolution_wire_proto_key_run_001',
  });

  assert.equal(result.status, 'passed');
  assert.equal(orchestrator.calls.length, 2);
  const designerOutput = (result.runtime_artifacts[0]?.artifact_payload as {
    role_output?: { designed_options?: Record<string, unknown> };
  }).role_output;
  const designedOptions = designerOutput?.designed_options ?? {};
  // The '__proto__' option entered the canonical map as an own key (would be [] on a plain-object map).
  assert.deepEqual(Object.keys(designedOptions), ['__proto__']);
  // No global prototype pollution, and normal JSON serialization round-trips the key as an own property.
  assert.equal(({} as Record<string, unknown>).option_kind, undefined);
  assert.equal(Object.hasOwn(JSON.parse(JSON.stringify(designedOptions)) as object, '__proto__'), true);
});

function implementationProjectFixture(
  lifecycleStatus: ImplementationProject['lifecycle_status'] = 'active',
): ImplementationProject {
  return {
    implementation_project_id: PROJECT_ID,
    intake_snapshot_id: `${PROJECT_ID}_intake_snapshot`,
    workspace_id: 'workspace_001',
    title_card_id: TITLE_CARD_ID,
    paper_project_bridge_id: `${PROJECT_ID}_bridge`,
    bridge_payload_hash: 'bridge_payload_hash_001',
    target_paper_project_ref: null,
    lifecycle_status: lifecycleStatus,
    freshness_status: 'fresh',
    source_status: 'active',
    version_number: 1,
    policy_version_id: 'policy_v1',
    created_by: 'system',
    created_at: NOW,
    updated_at: NOW,
  };
}

function projectRepositoryFixture(
  project: ImplementationProject | null,
): InMemoryPaperImplementationRepository {
  const repository = new InMemoryPaperImplementationRepository();
  if (project) {
    void repository.createBootstrap({
      implementation_project: project,
      intake_snapshot: {
        intake_snapshot_id: project.intake_snapshot_id,
        implementation_project_id: project.implementation_project_id,
        workspace_id: project.workspace_id,
        title_card_id: project.title_card_id,
        paper_project_bridge_id: project.paper_project_bridge_id,
        paper_project_bridge_ref: {
          ref_type: 'paper_project_bridge',
          ref_id: project.paper_project_bridge_id,
          title_card_id: project.title_card_id,
          version_id: null,
        },
        bridge_payload_hash: project.bridge_payload_hash,
        promotion_decision_id: 'promotion_decision_001',
        promotion_decision_ref: {
          ref_type: 'promotion_decision',
          ref_id: 'promotion_decision_001',
          title_card_id: project.title_card_id,
          version_id: null,
        },
        promotion_commitment_profile_id: 'promotion_commitment_profile_001',
        promotion_commitment_profile_ref: {
          ref_type: 'promotion_commitment_profile',
          ref_id: 'promotion_commitment_profile_001',
          title_card_id: project.title_card_id,
          version_id: null,
        },
        promotion_input_snapshot_id: 'promotion_input_snapshot_001',
        promotion_input_snapshot_ref: {
          ref_type: 'promotion_input_snapshot',
          ref_id: 'promotion_input_snapshot_001',
          title_card_id: project.title_card_id,
          version_id: null,
        },
        promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
        topic_package_id: 'topic_package_001',
        package_version: 'v1',
        source_status: 'active',
        snapshot_hashes: {
          bundle_hash: 'bundle_hash_001',
          package_snapshot_hash: 'package_snapshot_hash_001',
          package_draft_input_snapshot_hash: 'package_draft_input_snapshot_hash_001',
          promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
        },
        source_refs: [],
        accepted_risk_refs: [],
        condition_refs: [],
        early_check_obligations: [],
        working_copy_payload: {
          editable_title: 'Working paper title',
          problem_statement: 'Problem statement.',
          contribution_summary: 'Contribution summary.',
          evaluation_plan: 'Evaluation plan.',
          initial_planning_notes: [],
          claim_ceiling: 'Bounded claim ceiling.',
          prohibited_claims: [],
          conditions: [],
          accepted_risk_refs: [],
          early_check_obligations: [],
          source_lineage_summary: {},
        },
        working_copy_payload_hash: 'working_copy_payload_hash_001',
        source_handoff: {} as never,
        target_paper_project_ref: null,
        intake_snapshot_hash: 'intake_snapshot_hash_001',
        policy_version_id: 'policy_v1',
        created_by: 'system',
        created_at: NOW,
      },
    });
  }
  return repository;
}

function serviceFixture(
  outcomes?: Partial<Record<PaperImplementationMotiveEvolutionRoleSlotId, Outcome[]>>,
  provenanceDrifts?: Partial<Record<PaperImplementationMotiveEvolutionRoleSlotId, ProvenanceDriftKind>>,
  project: ImplementationProject | null = implementationProjectFixture(),
) {
  const repository = new InMemoryPaperImplementationRuntimeRepository();
  let sequence = 0;
  const idFactory = (prefix: string) => `${prefix}_${++sequence}`;
  const runtimeAdmission = new PaperImplementationRuntimeAdmissionService({
    repository,
    idFactory,
    now: () => NOW,
  });
  const orchestrator = new StubMotiveEvolutionAgentOrchestrator(outcomes, provenanceDrifts);
  const service = new PaperImplementationMotiveEvolutionRuntimeService({
    projectRepository: projectRepositoryFixture(project),
    runtimeAdmission,
    agentOrchestrator: orchestrator,
    idFactory,
    now: () => NOW,
  });
  return { service, repository, orchestrator };
}

function providerRequest(): RunPaperImplementationMotiveEvolutionRuntimeRequest {
  return {
    run_id: 'motive_evolution_runtime_run_001',
    run_mode: 'product',
    execution_mode: 'provider_llm',
    model_profile_id: PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_PROFILE_ID,
    model_option_id: `${PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_PROFILE_ID}.openai-balanced`,
    target_ref: ref('core_motive_version', 'core_motive_version_001'),
    target_version_id: 'v1',
    target_motive_refs: [ref('core_motive', 'core_motive_001')],
    target_motive_hashes: [hash('core-motive-001')],
    target_core_motive_version_refs: [ref('core_motive_version', 'core_motive_version_001')],
    target_core_motive_version_hashes: [hash('core-motive-version-001')],
    input_snapshot_ref: ref('implementation_input_snapshot', 'input_snapshot_001'),
    input_snapshot_hash: hash('input-snapshot'),
    portfolio_snapshot_ref: ref('motive_portfolio_snapshot', 'portfolio_snapshot_001'),
    portfolio_snapshot_hash: hash('portfolio-snapshot-001'),
    evidence_board_refs: [ref('motive_evidence_board_version', 'board_version_001')],
    evidence_board_hashes: [hash('board-version-001')],
    evidence_binding_refs: [ref('evidence_binding', 'evidence_binding_001')],
    evidence_binding_hashes: [hash('evidence-binding-001')],
    challenge_refs: [ref('motive_challenge', 'challenge_001')],
    conflict_refs: [ref('motive_conflict', 'conflict_001')],
    trace_manifest_refs: [ref('trace_manifest', 'trace_manifest_001')],
    trace_manifest_hashes: [hash('trace-manifest-001')],
    human_confirmation_policy_ref: ref('human_confirmation_policy', 'policy_001'),
    human_confirmation_policy_hash: hash('human-confirmation-policy-001'),
    source_refs: [
      ref('source', 'source_001'),
      ref('motive_evidence_board_version', 'board_version_001'),
      ref('evidence_binding', 'evidence_binding_001'),
      ref('trace_manifest', 'trace_manifest_001'),
    ],
    source_hashes: [
      hash('source-001'),
      hash('board-version-001'),
      hash('evidence-binding-001'),
      hash('trace-manifest-001'),
    ],
    motive_context_packets: [{
      packet_ref: ref('motive_context_packet', 'motive_context_packet_001'),
      packet_hash: hash('motive-context-packet-001'),
      packet_kind: 'motive_version_state',
      content_summary: 'Provider-readable motive version state summary bound to refs and hashes.',
      key_facts: ['Current motive version has unresolved challenge evidence.'],
      covered_target_refs: [
        ref('core_motive_version', 'core_motive_version_001'),
        ref('core_motive', 'core_motive_001'),
      ],
      covered_evidence_refs: [
        ref('motive_evidence_board_version', 'board_version_001'),
        ref('evidence_binding', 'evidence_binding_001'),
      ],
      covered_trace_manifest_refs: [ref('trace_manifest', 'trace_manifest_001')],
      covered_source_refs: [ref('source', 'source_001')],
    }],
    validation_cycle_refs: [ref('validation_cycle', 'validation_cycle_001')],
    validation_cycle_hashes: [hash('validation-cycle-001')],
    result_packet_refs: [ref('result_interpretation_packet', 'result_packet_001')],
    result_packet_hashes: [hash('result-packet-001')],
    cross_board_review_refs: [ref('cross_board_review', 'cross_board_review_001')],
    cross_board_review_hashes: [hash('cross-board-review-001')],
    prior_evolution_decision_refs: [ref('motive_evolution_decision', 'prior_evolution_001')],
    prior_evolution_decision_hashes: [hash('prior-evolution-001')],
    prior_portfolio_decision_refs: [ref('motive_portfolio_decision', 'portfolio_decision_001')],
    prior_portfolio_decision_hashes: [hash('portfolio-decision-001')],
    accepted_risk_refs: [ref('accepted_risk', 'accepted_risk_001')],
    accepted_risk_hashes: [hash('accepted-risk-001')],
    human_request_refs: [ref('human_request', 'human_request_001')],
    human_request_hashes: [hash('human-request-001')],
    preflight_blocker_codes: [],
  };
}

function designedOption(
  overrides: Partial<PaperImplementationMotiveEvolutionDesignedOption> = {},
): PaperImplementationMotiveEvolutionDesignedOption {
  return {
    option_kind: 'repair_evidence_board_first',
    supporting_refs: [
      ref('core_motive_version', 'core_motive_version_001'),
      ref('motive_evidence_board_version', 'board_version_001'),
      ref('evidence_binding', 'evidence_binding_001'),
    ],
    challenging_refs: [
      ref('motive_challenge', 'challenge_001'),
      ref('trace_manifest', 'trace_manifest_001'),
    ],
    portfolio_impact_class: 'evidence_board_only',
    human_confirmation_required: false,
    recommended_next_gate: 'evidence_board_curation',
    blocker_codes: [],
    warning_codes: [],
    ...overrides,
  };
}

function decisionOption(
  overrides: Partial<PaperImplementationMotiveEvolutionDecisionOption> = {},
): PaperImplementationMotiveEvolutionDecisionOption {
  return {
    ...designedOption(),
    challenge_check: challengeCheck(),
    ...overrides,
  };
}

function challengeCheck(
  overrides: Partial<PaperImplementationMotiveEvolutionChallengeCheck> = {},
): PaperImplementationMotiveEvolutionChallengeCheck {
  return {
    evidence_status: 'partial',
    trace_status: 'satisfied',
    portfolio_status: 'satisfied',
    human_confirmation_status: 'not_applicable',
    downstream_impact_status: 'partial',
    blocking_reason_codes: [],
    ...overrides,
  };
}

function designedOptionsByKey(
  optionKey: string,
  overrides: Partial<PaperImplementationMotiveEvolutionDesignedOption> = {},
): Record<string, PaperImplementationMotiveEvolutionDesignedOption> {
  return {
    [optionKey]: designedOption(overrides),
  };
}

function decisionOptionsByKey(
  optionKey: string,
  overrides: Partial<PaperImplementationMotiveEvolutionDecisionOption> = {},
): Record<string, PaperImplementationMotiveEvolutionDecisionOption> {
  return {
    [optionKey]: decisionOption(overrides),
  };
}

function designerRoleOutput(
  overrides: Partial<PaperImplementationMotiveEvolutionOptionDesignerRoleOutput> = {},
): PaperImplementationMotiveEvolutionOptionDesignerRoleOutput {
  return {
    role_slot_id: PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_OPTION_DESIGNER_ROLE_SLOT_ID,
    role_status: 'passed',
    summary: 'Designed motive evolution support options for deterministic review.',
    cited_source_refs: [ref('source', 'source_001')],
    support_result_status: 'options_proposed',
    blocker_codes: [],
    warning_codes: [],
    no_domain_gate_request: true,
    no_queue_side_effect: true,
    no_motive_write_side_effect: true,
    no_motive_evolution_side_effect: true,
    no_portfolio_mutation_side_effect: true,
    no_board_write_side_effect: true,
    no_evidence_binding_side_effect: true,
    no_trace_repair_queue_side_effect: true,
    reviewed_target_motive_refs: [ref('core_motive', 'core_motive_001')],
    reviewed_core_motive_version_refs: [ref('core_motive_version', 'core_motive_version_001')],
    designed_options: designedOptionsByKey('evolution_option_001'),
    option_set_hash: OPTION_SET_HASH,
    ...overrides,
  };
}

function challengerRoleOutput(
  prior: PriorRoleMaterial,
  overrides: Partial<PaperImplementationMotiveEvolutionRiskChallengerRoleOutput> = {},
): PaperImplementationMotiveEvolutionRiskChallengerRoleOutput {
  return {
    role_slot_id: PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_RISK_CHALLENGER_ROLE_SLOT_ID,
    role_status: 'passed',
    summary: 'Challenged every motive evolution support option for deterministic review.',
    cited_source_refs: [ref('source', 'source_001')],
    support_result_status: 'options_proposed',
    blocker_codes: [],
    warning_codes: [],
    no_domain_gate_request: true,
    no_queue_side_effect: true,
    no_motive_write_side_effect: true,
    no_motive_evolution_side_effect: true,
    no_portfolio_mutation_side_effect: true,
    no_board_write_side_effect: true,
    no_evidence_binding_side_effect: true,
    no_trace_repair_queue_side_effect: true,
    designer_role_artifact_ref: prior.designer_role_artifact_ref,
    designer_role_artifact_hash: prior.designer_role_artifact_hash,
    option_set_hash: prior.option_set_hash,
    challenged_option_keys: ['evolution_option_001'],
    decision_options: decisionOptionsByKey('evolution_option_001'),
    ...overrides,
  };
}

/** S3-β1: provider wire encoding of the canonical designer output. */
function wireDesignerRoleOutput(
  overrides: Partial<PaperImplementationMotiveEvolutionOptionDesignerRoleOutput> = {},
): PaperImplementationMotiveEvolutionOptionDesignerRoleWireOutput {
  const { designed_options: designedOptions, ...rest } = designerRoleOutput(overrides);
  return {
    ...rest,
    designed_option_entries: Object.entries(designedOptions).map(([optionKey, option]) => ({
      option_key: optionKey,
      ...option,
    })),
  };
}

/** S3-β1: provider wire encoding of the canonical challenger output. */
function wireChallengerRoleOutput(
  prior: PriorRoleMaterial,
  overrides: Partial<PaperImplementationMotiveEvolutionRiskChallengerRoleOutput> = {},
): PaperImplementationMotiveEvolutionRiskChallengerRoleWireOutput {
  const { decision_options: decisionOptions, ...rest } = challengerRoleOutput(prior, overrides);
  return {
    ...rest,
    decision_option_entries: Object.entries(decisionOptions).map(([optionKey, option]) => ({
      option_key: optionKey,
      ...option,
    })),
  };
}

function invocationResult<T>(
  output: T,
  call: StubCall,
  provenanceDrift: ProvenanceDriftKind | false = false,
): TopicSelectionAgentInvocationResult<T> {
  return baseInvocationResult({
    output,
    call,
    provenanceDrift,
    status: 'succeeded',
    errorCode: null,
    blockerCodes: [],
  });
}

function baseInvocationResult<T>(input: {
  output: T | null;
  call: StubCall;
  provenanceDrift: ProvenanceDriftKind | false;
  status: 'succeeded' | 'blocked';
  errorCode: string | null;
  blockerCodes: string[];
}): TopicSelectionAgentInvocationResult<T> {
  const outputHash = input.output ? hash(input.output) : hash(input.errorCode);
  const workflowRunId = input.call.workflow_run_id ?? 'motive_evolution_runtime_run_001';
  const nodeAttemptId = input.call.node_attempt_id ?? `${input.call.node_id}.attempt-0`;
  const invocationAttemptId = input.call.invocation_attempt_id ?? `${input.call.node_id}.call-1`;
  const identityDrifted = input.provenanceDrift === true || input.provenanceDrift === 'identity';
  const sourceDrifted = input.provenanceDrift === 'source';
  const runModeDrifted = input.provenanceDrift === 'run_mode';
  const profileId = identityDrifted
    ? 'paper-implementation.route-architecture.route-candidates.v1'
    : input.call.profile_id ?? PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_PROFILE_ID;
  const modelOptionId = identityDrifted
    ? `${PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_PROFILE_ID}.unknown-provider-option`
    : input.call.execution_mode === 'provider_llm'
      ? input.call.model_option_id ?? `${PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_PROFILE_ID}.openai-balanced`
      : null;
  const sourceKind = sourceDrifted
    ? 'mock_fixture'
    : input.call.execution_mode === 'provider_llm' ? 'provider_response' : 'mock_fixture';
  const nonProvider = sourceDrifted
    ? true
    : input.call.execution_mode !== 'provider_llm';
  const runMode = runModeDrifted
    ? 'acceptance'
    : input.call.run_mode ?? (input.call.execution_mode === 'provider_llm' ? 'product' : 'acceptance');
  const provenance = {
    workflow_run_id: workflowRunId,
    node_id: input.call.node_id,
    node_attempt_id: nodeAttemptId,
    invocation_attempt_id: invocationAttemptId,
    execution_mode: input.call.execution_mode,
    executor_kind: input.call.executor_kind,
    source_kind: sourceKind,
    non_provider: nonProvider,
    run_mode: runMode,
    profile_id: profileId,
    profile_version: 'v1',
    profile_hash: hash('profile'),
    model_option_id: modelOptionId,
    normalized_params_hash: input.call.execution_mode === 'provider_llm' ? hash('normalized-params') : null,
    capability_degraded: false,
    capability_degrade_reason: null,
    output_contract: input.call.output_contract ?? 'PaperImplementationMotiveEvolutionRoleArtifact@v1',
    prompt_template_id: input.call.prompt?.promptTemplateId ?? 'paper-implementation-motive-evolution-decision-support',
    prompt_template_version: input.call.prompt?.version ?? 'v1',
    schema_name: input.call.schema_name ?? (
      input.call.node_id.endsWith('risk_challenger')
        ? 'paper_implementation_motive_evolution_risk_challenger_output'
        : 'paper_implementation_motive_evolution_option_designer_output'
    ),
    prompt_packet_hash: hash(`prompt:${input.call.node_id}`),
    prompt_packet_cache_status: 'miss',
    prompt_packet_cache_result_ref: null,
    prompt_packet_cache_result_hash: null,
    response_hash: outputHash,
    structured_output_hash: outputHash,
    cache_status: 'not_applicable',
    response_reuse_ref: null,
    telemetry: input.call.execution_mode === 'provider_llm' ? { request_count: 1 } : null,
  };
  return {
    schema_version: 'v1',
    node_id: input.call.node_id,
    workflow_run_id: workflowRunId,
    node_attempt_id: nodeAttemptId,
    status: input.status,
    structured_output: input.output,
    provenance,
    validation: input.status === 'succeeded'
      ? { valid: true, error_count: 0, errors: [] }
      : { valid: false, error_count: 1, errors: [{ keyword: 'required' }] },
    token_budget_gate_result: tokenBudgetGateResult(input.call.node_id),
    warning_codes: [],
    blocker_codes: input.blockerCodes,
    error_code: input.errorCode,
    audit_snapshot: {
      schema_version: 'topic-selection-agent-invocation-audit-v1',
      node_id: input.call.node_id,
      workflow_run_id: workflowRunId,
      node_attempt_id: nodeAttemptId,
      status: input.status,
      provenance,
      token_budget_gate_result: tokenBudgetGateResult(input.call.node_id),
      validation: input.status === 'succeeded'
        ? { valid: true, error_count: 0, errors: [] }
        : { valid: false, error_count: 1, errors: [{ keyword: 'required' }] },
      warning_codes: [],
      blocker_codes: input.blockerCodes,
      error_code: input.errorCode,
      created_at: NOW,
    },
    created_at: NOW,
    audit_artifact_ref: null,
  } as unknown as TopicSelectionAgentInvocationResult<T>;
}

function tokenBudgetGateResult(nodeId: string) {
  return {
    provider_id: null,
    model_id: null,
    profile_id: PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_PROFILE_ID,
    model_option_id: null,
    estimated_input_tokens: 1600,
    estimated_output_tokens: 4096,
    context_window_tokens: 128000,
    schema_overhead_tokens: 2000,
    decision: 'within_budget',
    compression_strategy_ref: ref('compression_strategy', `paper-implementation-motive-evolution-context-compression-${nodeId}`),
    blocker_codes: [],
    warning_codes: [],
  };
}

function ref(refType: string, refId: string): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: TITLE_CARD_ID,
    version_id: 'v1',
  };
}

function includesRef(refs: TopicSelectionFunctionalRef[], expected: TopicSelectionFunctionalRef): boolean {
  const expectedKey = stableStringify(expected);
  return refs.some((item) => stableStringify(item) === expectedKey);
}

function hash(value: unknown): string {
  return sha256Text(stableStringify(value));
}

// ── T-124 D2-pre1: in-slot designer→challenger designed_options body thread ──
// gs001-lora-live-006/007 root cause: the challenger received only the designer
// artifact ref/hash + option_set_hash, never the designed_options body, so the
// challenger LLM self-reported MISSING_DESIGNER_OPTION_KEYS /
// MISSING_DESIGNER_ARTIFACT_CONTENT and could not challenge content it never saw.

function parsePriorRoleArtifacts(call: StubCall | undefined): Array<{
  role_slot_id?: string;
  artifact_ref?: TopicSelectionFunctionalRef;
  artifact_hash?: string;
  option_set_hash?: string | null;
  designed_option_keys?: string[];
  designed_options?: Record<string, unknown>;
}> {
  const userMessage = call?.messages.find((message) => message.role === 'user')?.content ?? '{}';
  const parsed = JSON.parse(userMessage) as {
    prior_role_artifacts?: Array<{
      role_slot_id?: string;
      artifact_ref?: TopicSelectionFunctionalRef;
      artifact_hash?: string;
      option_set_hash?: string | null;
      designed_option_keys?: string[];
      designed_options?: Record<string, unknown>;
    }>;
  };
  return parsed.prior_role_artifacts ?? [];
}

test('motive evolution runtime threads the designer designed_options body into the challenger context (D2-pre1, provider mode)', async () => {
  const { service, orchestrator } = serviceFixture();
  const result = await service.runEvolutionDecisionSupport(PROJECT_ID, {
    ...providerRequest(),
    run_id: 'motive_evolution_designer_body_thread_provider_run_001',
  });

  assert.equal(result.status, 'passed');
  assert.equal(orchestrator.calls.length, 2);

  // The designer call (no prior role) carries no injected designer body.
  assert.deepEqual(parsePriorRoleArtifacts(orchestrator.calls[0]), []);

  // The challenger call carries the designer's FULL canonical designed_options
  // body verbatim, enumerated by designed_option_keys and fenced by option_set_hash.
  const challengerPrior = parsePriorRoleArtifacts(orchestrator.calls[1]);
  assert.equal(challengerPrior.length, 1);
  const [prior] = challengerPrior;
  assert.equal(prior?.role_slot_id, PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_OPTION_DESIGNER_ROLE_SLOT_ID);
  assert.equal(prior?.option_set_hash, OPTION_SET_HASH);
  assert.deepEqual(prior?.designed_option_keys, ['evolution_option_001']);
  assert.deepEqual(prior?.designed_options, designedOptionsByKey('evolution_option_001'));
  // A designed-option field the challenger could only know from the body, not the refs.
  assert.equal(
    (prior?.designed_options?.evolution_option_001 as { option_kind?: string })?.option_kind,
    'repair_evidence_board_first',
  );
});

test('motive evolution runtime keeps the option_set_hash echo check enforced after body injection (D2-pre1 no-relax)', async () => {
  // The designer body is injected into the challenger context, yet the echo
  // reconciliation is NOT relaxed: a challenger that drifts option_set_hash still
  // fails closed with MOTIVE_EVOLUTION_OPTION_SET_MISMATCH on both attempts.
  const { service, orchestrator } = serviceFixture({
    [PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_RISK_CHALLENGER_ROLE_SLOT_ID]: [
      'challenger_option_set_mismatch',
      'challenger_option_set_mismatch',
    ],
  });
  const result = await service.runEvolutionDecisionSupport(PROJECT_ID, {
    ...providerRequest(),
    run_id: 'motive_evolution_designer_body_thread_norelax_run_001',
  });

  // The challenger still received the full designer body (fix present)…
  const challengerPrior = parsePriorRoleArtifacts(orchestrator.calls[1]);
  assert.deepEqual(challengerPrior[0]?.designed_options, designedOptionsByKey('evolution_option_001'));
  // …but the drifted echo is rejected — the semantic check is untouched.
  assert.equal(result.status, 'failed_runtime');
  assert.equal(result.final_runtime_artifact, null);
  assert.equal(result.runtime_artifacts.at(-1)?.runtime_failure_code, 'MOTIVE_EVOLUTION_OPTION_SET_MISMATCH');
});
