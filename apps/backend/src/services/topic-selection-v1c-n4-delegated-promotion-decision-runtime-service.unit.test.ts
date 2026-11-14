import { sha256Text, stableStringify } from './literature-content-processing-utils.js';
import { projectV1cDecisionResearchContext } from './topic-selection-v1c-codex-context-service.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import {
  TOPIC_SELECTION_V1C_DELEGATED_PROMOTION_DECISION_CANDIDATE_SCHEMA_VERSION,
  type TopicSelectionPromotionCondition,
  type TopicSelectionV1cDelegatedPromotionDecisionCandidate,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-human-promotion-decision-contracts';
import type {
  TopicSelectionPromotionGateHandoff,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-promotion-gate-contracts';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import {
  InMemoryTopicSelectionV1cHumanPromotionDecisionRepository,
} from '../repositories/in-memory-topic-selection-v1c-human-promotion-decision-repository.js';
import type {
  TopicSelectionV1cHumanPromotionDecisionPersistenceBundle,
} from '../repositories/topic-selection-v1c-human-promotion-decision.repository.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import {
  TOPIC_SELECTION_V1C_ACCEPTANCE_TIMESTAMP,
  topicSelectionV1cAcceptanceRef,
} from './topic-selection-v1c-acceptance-scenario-fixtures.js';
import {
  TopicSelectionV1cHumanPromotionDecisionService,
} from './topic-selection-v1c-human-promotion-decision-service.js';
import {
  TopicSelectionV1cN4DelegatedPromotionDecisionAdmissionService,
} from './topic-selection-v1c-n4-delegated-promotion-decision-admission-service.js';
import {
  TopicSelectionV1cN4DelegatedPromotionDecisionRuntimeService,
} from './topic-selection-v1c-n4-delegated-promotion-decision-runtime-service.js';
import { createAdvancingTopicSelectionCheckpointControlFixture } from './test-fixtures/topic-selection-v1c-checkpoint-control.fixture.js';
import { fakeCodexCliRunner } from './test-fixtures/topic-selection-codex-cli-fake-app-server.js';

const NOW = TOPIC_SELECTION_V1C_ACCEPTANCE_TIMESTAMP;

class RecordingHumanPromotionDecisionRepository
  extends InMemoryTopicSelectionV1cHumanPromotionDecisionRepository {
  readonly writes: TopicSelectionV1cHumanPromotionDecisionPersistenceBundle[] = [];

  override async createBundle(
    persistence: TopicSelectionV1cHumanPromotionDecisionPersistenceBundle,
  ): ReturnType<InMemoryTopicSelectionV1cHumanPromotionDecisionRepository['createBundle']> {
    this.writes.push(persistence);
    return super.createBundle(persistence);
  }
}

class GateHandoffProvider {
  constructor(private readonly handoff: TopicSelectionPromotionGateHandoff) {}

  async assertCurrentValueAdmission(promotionGateCheckId: string): Promise<void> {
    assert.ok(promotionGateCheckId); // Consumer-port fixture, not native source qualification.
  }

  async getPromotionGateHandoff(promotionGateCheckId: string): Promise<TopicSelectionPromotionGateHandoff> {
    assert.equal(promotionGateCheckId, this.handoff.promotion_gate_check_id);
    return this.handoff;
  }

  async getLatestPromotionGateHandoffByPromotionInputSnapshotId(
    promotionInputSnapshotId: string,
  ): Promise<TopicSelectionPromotionGateHandoff> {
    assert.equal(promotionInputSnapshotId, this.handoff.promotion_input_snapshot_id);
    return this.handoff;
  }
}

function ref(refType: string, refId: string, versionId: string | null = null): TopicSelectionFunctionalRef {
  return topicSelectionV1cAcceptanceRef(refType, refId, versionId);
}

function makeCondition(): TopicSelectionPromotionCondition {
  const sourceRef = ref('topic_package', 'topic_package_001', 'v1');
  return {
    condition_id: 'promotion_condition_001',
    condition_code: 'clarify_contribution_claim',
    owner: {
      actor_type: 'human',
      actor_id: 'reviewer_001',
    },
    required_action: {
      action_code: 'clarify_contribution_claim_before_outline_lock',
      severity: 'warning',
      loopback_target: 'package',
      refs: [sourceRef],
      reason: 'Clarify the contribution claim before outline lock.',
    },
    refs: [sourceRef],
    early_check_obligations: ['Re-check contribution claim before outline lock.'],
    verification_note: 'Condition is reviewer-visible.',
  };
}

function makeGateHandoff(): TopicSelectionPromotionGateHandoff {
  const gateRef = ref('promotion_gate_check', 'promotion_gate_check_001');
  const supportRef = ref('promotion_decision_support', 'promotion_decision_support_001');
  const dossierRef = ref('promotion_dossier', 'promotion_dossier_001');
  const readinessRef = ref('argument_readiness_mini_check', 'argument_readiness_mini_check_001');
  const inputRef = ref('promotion_input_snapshot', 'promotion_input_snapshot_001');
  const topicPackageRef = ref('topic_package', 'topic_package_001', 'v1');
  const topicQuestionContractRef = ref('topic_question_contract', 'topic_question_contract_001', 'v1');
  const acceptedRiskRef = ref('accepted_risk', 'accepted_risk_001');
  const artifactRef = ref('artifact_ref', 'artifact_ref_001');
  return {
    promotion_gate_check_id: 'promotion_gate_check_001',
    promotion_gate_check_ref: gateRef,
    promotion_decision_support_ref: supportRef,
    promotion_dossier_ref: dossierRef,
    argument_readiness_mini_check_ref: readinessRef,
    promotion_input_snapshot_id: 'promotion_input_snapshot_001',
    promotion_input_snapshot_ref: inputRef,
    promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
    topic_package_id: 'topic_package_001',
    package_version: 'v1',
    disposition: 'ready_for_human_decision',
    promote_allowed: true,
    required_actions: [],
    loopback_hints: [],
    accepted_risk_refs: [acceptedRiskRef],
    blocker_refs: [],
    recheck_request_refs: [],
    memory_suggestion_refs: [],
    snapshot_hashes: {
      bundle_hash: 'bundle_hash_001',
      package_snapshot_hash: 'package_snapshot_hash_001',
      package_draft_input_snapshot_hash: 'package_draft_input_snapshot_hash_001',
      promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
    },
    support: {
      promotion_decision_support_id: 'promotion_decision_support_001',
      support_run_key: 'support_run_key_001',
      workspace_id: 'workspace_001',
      title_card_id: 'title_card_001',
      promotion_input_snapshot_id: 'promotion_input_snapshot_001',
      promotion_input_snapshot_ref: inputRef,
      promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
      topic_package_id: 'topic_package_001',
      package_version: 'v1',
      support_generation_mode: 'llm_draft',
      support_status: 'succeeded',
      summary: 'Ready for human promotion decision.',
      reviewer_questions: [],
      risk_notes: [],
      recheck_notes: [],
      source_refs: [inputRef, topicPackageRef, topicQuestionContractRef],
      accepted_risk_refs: [acceptedRiskRef],
      blocker_refs: [],
      recheck_request_refs: [],
      memory_suggestion_refs: [],
      warnings: [],
      llm_draft_payload: {
        summary: 'Ready for human promotion decision.',
      },
      input_snapshot_id: 'input_snapshot_support_001',
      workflow_run_id: 'workflow_run_support_001',
      artifact_refs: [supportRef, artifactRef],
      created_by: 'llm',
      created_at: NOW,
    },
    dossier: {
      promotion_dossier_id: 'promotion_dossier_001',
      support_run_key: 'support_run_key_001',
      workspace_id: 'workspace_001',
      title_card_id: 'title_card_001',
      promotion_decision_support_id: 'promotion_decision_support_001',
      promotion_input_snapshot_id: 'promotion_input_snapshot_001',
      topic_package_id: 'topic_package_001',
      package_version: 'v1',
      summary: 'Reviewer packet is ready.',
      reviewer_packet_artifact_ref: artifactRef,
      dossier_payload: {
        source_snapshot_excerpt: {
          contribution_summary: 'A bounded workflow contribution.',
          evaluation_plan: 'A bounded evaluation plan.',
          claim_ceiling: 'Correlation and mechanism claims only.',
          prohibited_claims: ['Do not claim causal proof.'],
          selected_literature_evidence_ids: ['evidence_unit_001'],
          selected_evidence_refs: [ref('evidence_unit', 'evidence_unit_001')],
        },
      },
      source_refs: [inputRef, topicPackageRef],
      artifact_refs: [dossierRef, artifactRef],
      created_by: 'system',
      created_at: NOW,
    },
    argument_readiness_mini_check: {
      argument_readiness_mini_check_id: 'argument_readiness_mini_check_001',
      support_run_key: 'support_run_key_001',
      workspace_id: 'workspace_001',
      title_card_id: 'title_card_001',
      promotion_decision_support_id: 'promotion_decision_support_001',
      promotion_input_snapshot_id: 'promotion_input_snapshot_001',
      check_status: 'passed',
      check_items: [],
      blockers: [],
      warnings: [],
      required_actions: [],
      early_check_obligations: ['Re-check contribution claim before outline lock.'],
      source_refs: [inputRef, topicPackageRef],
      artifact_refs: [readinessRef, artifactRef],
      created_by: 'system',
      created_at: NOW,
    },
    gate_check: {
      promotion_gate_check_id: 'promotion_gate_check_001',
      support_run_key: 'support_run_key_001',
      workspace_id: 'workspace_001',
      title_card_id: 'title_card_001',
      promotion_decision_support_id: 'promotion_decision_support_001',
      promotion_dossier_id: 'promotion_dossier_001',
      argument_readiness_mini_check_id: 'argument_readiness_mini_check_001',
      promotion_input_snapshot_id: 'promotion_input_snapshot_001',
      promotion_input_snapshot_ref: inputRef,
      promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
      disposition: 'ready_for_human_decision',
      promote_allowed: true,
      blockers: [],
      warnings: [],
      required_actions: [],
      loopback_hints: [],
      accepted_risk_refs: [acceptedRiskRef],
      blocker_refs: [],
      recheck_request_refs: [],
      memory_suggestion_refs: [],
      source_refs: [inputRef, topicPackageRef],
      snapshot_hashes: {
        bundle_hash: 'bundle_hash_001',
        package_snapshot_hash: 'package_snapshot_hash_001',
        package_draft_input_snapshot_hash: 'package_draft_input_snapshot_hash_001',
        promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
      },
      input_snapshot_id: 'input_snapshot_gate_001',
      workflow_run_id: 'workflow_run_gate_001',
      gate_result_id: 'gate_result_001',
      transition_attempt_id: 'transition_attempt_001',
      trace_snapshot_id: 'trace_snapshot_001',
      artifact_refs: [gateRef, artifactRef],
      created_by: 'system',
      created_at: NOW,
    },
  };
}

function candidateOutput(
  handoff: TopicSelectionPromotionGateHandoff,
  overrides: Partial<TopicSelectionV1cDelegatedPromotionDecisionCandidate> = {},
): TopicSelectionV1cDelegatedPromotionDecisionCandidate {
  const condition = makeCondition();
  return {
    schema_version: TOPIC_SELECTION_V1C_DELEGATED_PROMOTION_DECISION_CANDIDATE_SCHEMA_VERSION,
    promotion_gate_check_id: handoff.promotion_gate_check_id,
    promotion_input_snapshot_id: handoff.promotion_input_snapshot_id,
    promotion_input_snapshot_hash: handoff.promotion_input_snapshot_hash,
    workspace_id: 'workspace_001',
    title_card_id: handoff.gate_check.title_card_id,
    decision: 'promote_with_conditions',
    rationale: 'Ready for bridge authorization with one explicit condition.',
    confirmed_snapshot_hash: handoff.promotion_input_snapshot_hash,
    conditions: [condition],
    required_actions: [],
    loopback_target: null,
    allowed_refinements: [],
    stop_conditions: [],
    reopen_conditions: [],
    cited_refs: [
      handoff.promotion_gate_check_ref,
      handoff.promotion_input_snapshot_ref,
      ...condition.refs,
    ],
    decision_support_refs: [
      handoff.promotion_gate_check_ref,
      handoff.promotion_input_snapshot_ref,
      handoff.promotion_decision_support_ref,
    ],
    no_authority_write_confirmed: true,
    no_bridge_creation_confirmed: true,
    human_review_required: true,
    ...overrides,
  };
}

test('CLI N4 preserves original context and replays receipt interruption before exact Human acceptance', async t => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { TopicSelectionAgentOrchestratorService } = await import('./topic-selection-agent-orchestrator-service.js');
  const { TopicSelectionV1cN4DelegatedPromotionDecisionService } = await import('./topic-selection-v1c-n4-delegated-promotion-decision-service.js');
  const { createDefaultTopicSelectionModelProfileRegistry, TopicSelectionModelProfileRegistryService } = await import('./topic-selection-model-profile-registry-service.js');
  const home = mkdtempSync(join(tmpdir(), 'delegated-cli-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const handoff = makeGateHandoff();
  const output = candidateOutput(handoff);
  output.conditions = output.conditions.map(({ owner: _owner, ...condition }) => condition);
  const controlPlane = new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository());
  const registry = createDefaultTopicSelectionModelProfileRegistry();
  const profile = registry.profiles.find(row => row.profile_id === 'topic-selection.v1c.delegated-promotion-decision.v1')!;
  assert.ok(profile.allowed_execution_modes.includes('codex_cli'));
  assert.deepEqual(profile.run_mode_eligibility.codex_cli, ['product']);
  const modelProfileRegistry = new TopicSelectionModelProfileRegistryService({ registry });
  let calls = 0;
  const runner = fakeCodexCliRunner({ codex_home: home, model: 'gpt-6-astra', reasoning_effort: 'high' }, async ({ prompt, output_schema }) => {
    assert.match(prompt, /Original evidence limits the promotion claim/);
    const outputSchema = output_schema as { properties: { cited_refs: { items: { properties: { legacy_ref: { anyOf?: unknown } } } } } };
    const legacySchema = outputSchema.properties.cited_refs.items.properties.legacy_ref;
    if (handoff.promotion_gate_check_ref.legacy_ref != null) assert.ok(legacySchema.anyOf);
    else assert.deepEqual(legacySchema, { type: 'null' });
    calls += 1;
    return JSON.stringify(output);
  });
  t.after(() => runner.shutdown());
  const agentOrchestrator = new TopicSelectionAgentOrchestratorService({ controlPlane, modelProfileRegistry, codexCliRunner: runner, codexCliModelId: 'gpt-6-astra' });
  const repository = new RecordingHumanPromotionDecisionRepository();
  const gateService = new GateHandoffProvider(handoff);
  const humanPromotionDecisionService = new TopicSelectionV1cHumanPromotionDecisionService({ repository,
    promotionGateService: gateService, checkpointControl: createAdvancingTopicSelectionCheckpointControlFixture() });
  let context = 'Original evidence limits the promotion claim';
  let upgraded = false;
  let auditIdentity = 'original-runtime';
  const service = () => {
    const runtime = new TopicSelectionV1cN4DelegatedPromotionDecisionRuntimeService(controlPlane, { modelProfileRegistry, agentOrchestrator,
      resolveResearchContext: async () => {
        const original = { original_evidence: context, promotion_dossier: { dossier_payload: {
          scientific_claim: context, debate_execution: { role_artifacts: [{ runner: auditIdentity }], critic_resolutions: ['Retain limitation'] },
          support_policy: { admission_identity: { runner: auditIdentity }, path: 'bounded_debate' },
        } } };
        return upgraded ? projectV1cDecisionResearchContext(original) : original;
      } });
    return new TopicSelectionV1cN4DelegatedPromotionDecisionService({ controlPlane, runtime,
      admission: new TopicSelectionV1cN4DelegatedPromotionDecisionAdmissionService(runtime),
      gateService, humanPromotionDecisionService });
  };
  const input = { promotion_gate_check_id: handoff.promotion_gate_check_id, workflow_run_id: 'cli-n4', node_attempt_id: 'candidate',
    execution_spec: { execution_mode: 'codex_cli' as const } };
  const record = controlPlane.recordArtifactRef.bind(controlPlane);
  let interrupt = true;
  controlPlane.recordArtifactRef = async value => {
    if (interrupt && value.stable_key?.startsWith('v1c-cli-delegated:')) { interrupt = false; throw new Error('candidate receipt interruption'); }
    return record(value);
  };
  await assert.rejects(service().generateDelegatedPromotionCandidate(input), /candidate receipt interruption/);
  assert.equal(calls, 1); assert.equal(repository.writes.length, 0);
  upgraded = true; // Upgrade after model completion but before the outer candidate receipt exists.
  const preview = await service().generateDelegatedPromotionCandidate(input);
  assert.deepEqual(await service().generateDelegatedPromotionCandidate(input), preview);
  assert.equal(calls, 1); assert.equal(repository.writes.length, 0);
  const acceptance = { promotion_gate_check_id: input.promotion_gate_check_id, workflow_run_id: input.workflow_run_id,
    node_attempt_id: input.node_attempt_id, candidate_receipt_ref: preview.candidate_receipt_ref, confirmed_candidate_hash: preview.candidate_hash,
    human_actor: { actor_type: 'human' as const, actor_id: 'reviewer' }, promote_reconfirmed: true,
    condition_owners: output.conditions.map(condition => ({ condition_id: condition.condition_id, owner: { actor_type: 'human' as const, actor_id: 'researcher' } })) };
  auditIdentity = 'changed-runtime';
  await assert.rejects(service().recordDelegatedPromotionDecision(acceptance), /drift|differs|match/i);
  assert.equal(repository.writes.length, 0);
  auditIdentity = 'original-runtime';
  context = 'Changed evidence';
  await assert.rejects(service().recordDelegatedPromotionDecision(acceptance), /drift|differs|match/i);
  assert.equal(repository.writes.length, 0);
  context = 'Original evidence limits the promotion claim';
  const accepted = await service().recordDelegatedPromotionDecision(acceptance);
  assert.ok(accepted); assert.equal(repository.writes.length, 1); assert.equal(calls, 1);
  assert.deepEqual(await service().recordDelegatedPromotionDecision(acceptance), accepted);
  assert.equal(repository.writes.length, 1); assert.equal(calls, 1);
  // A controlled persisted old-runtime carrier is history only, never fresh producer qualification.
  const receipt = (await controlPlane.getArtifactRef(preview.candidate_receipt_ref.ref_id))!;
  const originalReceipt = structuredClone(receipt.payload!);
  receipt.payload!.runtime_hash = sha256Text('historical-prompt-4-runtime');
  receipt.checksum = sha256Text(stableStringify(receipt.payload));
  assert.deepEqual(await service().recordDelegatedPromotionDecision(acceptance), accepted);
  await assert.rejects(service().recordDelegatedPromotionDecision({ ...acceptance,
    human_actor: { actor_type: 'human', actor_id: 'different-researcher' } }), /stale|regenerate|changed/i);
  assert.equal(repository.writes.length, 1);
  assert.equal(calls, 1);
  receipt.payload = originalReceipt; receipt.checksum = sha256Text(stableStringify(originalReceipt));
  output.decision_support_refs = [];
  await assert.rejects(service().generateDelegatedPromotionCandidate({ ...input, node_attempt_id: 'missing-support-refs' }), /must cite/);
  assert.equal(repository.writes.length, 1); assert.equal(calls, 2);
  context = 'Original evidence limits the promotion claim. '.repeat(25000);
  await assert.rejects(service().generateDelegatedPromotionCandidate({ ...input, node_attempt_id: 'oversized' }), /did not succeed/);
  assert.equal(calls, 2, 'Full-context overflow stops before a paid call; it cannot fall back to ref-only compression.');
  context = 'Original evidence limits the promotion claim';
  handoff.promotion_gate_check_ref.legacy_ref = { ref_id: 'legacy-gate' };
  output.decision_support_refs = [handoff.promotion_gate_check_ref, handoff.promotion_input_snapshot_ref];
  const legacy = await service().generateDelegatedPromotionCandidate({ ...input, node_attempt_id: 'legacy-identity' });
  assert.deepEqual(legacy.candidate.decision_support_refs[0]?.legacy_ref, { ref_id: 'legacy-gate' });
  assert.equal(repository.writes.length, 1); assert.equal(calls, 3);
  upgraded = false;
  controlPlane.recordArtifactRef = async value => {
    if (value.stable_key?.startsWith('codex-attempt:') && value.stable_key.endsWith(':outcome')) {
      throw new Error('Interrupted before model outcome persisted');
    }
    return record(value);
  };
  const pendingInput = { ...input, node_attempt_id: 'pending-upgrade' };
  await assert.rejects(service().generateDelegatedPromotionCandidate(pendingInput), /interrupted|did not succeed/i);
  assert.equal(calls, 4);
  controlPlane.recordArtifactRef = record;
  upgraded = true;
  await assert.rejects(service().generateDelegatedPromotionCandidate(pendingInput), /in progress|interrupted|did not succeed/i);
  assert.equal(calls, 4, 'Audit representation compatibility cannot repeat an ambiguous paid attempt.');
  assert.equal(repository.writes.length, 1);
});
