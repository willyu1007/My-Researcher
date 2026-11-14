import { canonicalHash } from './topic-selection-v1b-harness-authority-hash.js';
import { defaultLlmConfig } from './llm-config-loader.js';
import { TopicSelectionContextPolicyProfileRegistryService, TOPIC_SELECTION_V1C_N2_CONTEXT_RUNTIME_PROFILE_IDS, TOPIC_SELECTION_V1C_N2_INVOCATION_SLOT_IDS } from './topic-selection-context-policy-profile-registry-service.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import { TOPIC_SELECTION_RISK_FINDING_CONTRACT_VERSION } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type {
  TopicSelectionPromotionDecisionSupportLlmDraft,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-promotion-gate-contracts';
import type {
  TopicSelectionPromotionInputSnapshotHandoff,
  TopicSelectionPromotionInputSnapshotRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-promotion-input-contracts';

import { AppError } from '../errors/app-error.js';
import { InMemoryTopicSelectionV1cPromotionGateRepository } from '../repositories/in-memory-topic-selection-v1c-promotion-gate-repository.js';
import {
  TopicSelectionV1cPromotionGateService,
} from './topic-selection-v1c-promotion-gate-service.js';
import { fakeCodexCliRunner } from './test-fixtures/topic-selection-codex-cli-fake-app-server.js';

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

function makeEvidenceRef() {
  return {
    topic_question_evidence_ref_id: 'topic_question_evidence_ref_001',
    workspace_id: null,
    title_card_id: 'title_card_001',
    topic_question_id: 'topic_question_001',
    topic_question_contract_id: 'topic_question_contract_001',
    evidence_ref: ref('evidence_unit', 'evidence_unit_001'),
    evidence_role: 'support' as const,
    mapped_question_part: 'main_question',
    rationale: 'supports the package',
    source_locator_snapshot: {},
    created_at: NOW,
  };
}

function makeHandoff(
  overrides: Partial<TopicSelectionPromotionInputSnapshotHandoff> = {},
): TopicSelectionPromotionInputSnapshotHandoff {
  const promotionInputSnapshotRef = ref('promotion_input_snapshot', 'promotion_input_snapshot_001');
  const snapshot: TopicSelectionPromotionInputSnapshotRecord = {
    promotion_input_snapshot_id: 'promotion_input_snapshot_001',
    workspace_id: 'workspace_001',
    title_card_id: 'title_card_001',
    v1b_to_v1c_input_bundle_id: 'v1b_to_v1c_input_bundle_001',
    topic_package_id: 'topic_package_001',
    package_version: 'v1',
    closure_status: 'ready_for_gate',
    stop_condition_code: null,
    required_actions: [],
    blockers: [],
    warnings: [],
    check_details: [],
    bundle_hash: 'bundle_hash_001',
    package_snapshot_hash: 'package_snapshot_hash_001',
    package_draft_input_snapshot_hash: 'package_draft_input_snapshot_hash_001',
    promotion_input_snapshot_hash: 'promotion_input_snapshot_hash_001',
    source_bundle_ref: ref('v1b_to_v1c_input_bundle', 'v1b_to_v1c_input_bundle_001'),
    promotion_input_snapshot_ref: promotionInputSnapshotRef,
    topic_package_ref: ref('topic_package', 'topic_package_001', 'v1'),
    package_trace_boundary_check_ref: ref('package_trace_boundary_check', 'package_trace_boundary_check_001'),
    package_readiness_assessment_ref: ref('topic_package_readiness_assessment', 'package_readiness_assessment_001'),
    topic_value_assessment_ref: ref('topic_value_assessment', 'topic_value_assessment_001'),
    value_reasoning_memo_ref: ref('value_reasoning_memo', 'value_reasoning_memo_001'),
    value_disposition_decision_ref: ref('value_disposition_decision', 'value_disposition_decision_001'),
    topic_question_ref: ref('topic_question', 'topic_question_001'),
    topic_question_contract_ref: ref('topic_question_contract', 'topic_question_contract_001'),
    answerability_plan_ref: ref('topic_question_answerability_plan', 'answerability_plan_001'),
    research_slice_ref: ref('research_slice', 'research_slice_001', 'v1'),
    validated_need_refs: [ref('validated_need', 'validated_need_001')],
    evidence_refs: [makeEvidenceRef()],
    accepted_risk_refs: [],
    blocker_refs: [],
    memory_suggestion_refs: [],
    recheck_request_refs: [],
    readiness_check_refs: [
      ref('package_trace_boundary_check', 'package_trace_boundary_check_001'),
      ref('topic_package_readiness_assessment', 'package_readiness_assessment_001'),
    ],
    replacement_bundle_ref: null,
    source_bundle_snapshot: {} as never,
    package_snapshot: {
      topic_package_id: 'topic_package_001',
      title_card_id: 'title_card_001',
      package_version: 'v1',
      package_readiness_status: 'ready_for_promotion_review',
      contribution_summary: 'A focused contribution summary.',
      evaluation_plan: 'A bounded evaluation plan.',
      claim_ceiling: 'Correlation and mechanism claims only.',
      selected_literature_evidence_ids: ['literature_evidence_001'],
      selected_evidence_refs: [ref('evidence_unit', 'evidence_unit_001')],
      package_payload: {
        claim_ceiling_summary: 'Correlation and mechanism claims only.',
      },
    } as never,
    package_draft_input_snapshot: {
      question_contract: {
        claim_ceiling: 'Correlation and mechanism claims only.',
      },
    } as never,
    input_snapshot_id: 'input_snapshot_source_001',
    workflow_run_id: 'workflow_run_source_001',
    gate_result_id: 'gate_result_source_001',
    transition_attempt_id: 'transition_attempt_source_001',
    trace_snapshot_id: 'trace_snapshot_source_001',
    artifact_refs: [ref('artifact_ref', 'artifact_ref_source_001')],
    created_by: 'system',
    created_at: NOW,
  };
  const base: TopicSelectionPromotionInputSnapshotHandoff = {
    promotion_input_snapshot_id: snapshot.promotion_input_snapshot_id,
    promotion_input_snapshot_ref: promotionInputSnapshotRef,
    v1b_to_v1c_input_bundle_id: snapshot.v1b_to_v1c_input_bundle_id,
    topic_package_id: snapshot.topic_package_id,
    package_version: snapshot.package_version,
    closure_status: 'ready_for_gate',
    topic_package_ref: snapshot.topic_package_ref,
    package_trace_boundary_check_ref: snapshot.package_trace_boundary_check_ref,
    package_readiness_assessment_ref: snapshot.package_readiness_assessment_ref,
    topic_value_assessment_ref: snapshot.topic_value_assessment_ref,
    value_reasoning_memo_ref: snapshot.value_reasoning_memo_ref,
    value_disposition_decision_ref: snapshot.value_disposition_decision_ref,
    topic_question_ref: snapshot.topic_question_ref,
    topic_question_contract_ref: snapshot.topic_question_contract_ref,
    answerability_plan_ref: snapshot.answerability_plan_ref,
    research_slice_ref: snapshot.research_slice_ref,
    validated_need_refs: snapshot.validated_need_refs,
    evidence_refs: snapshot.evidence_refs,
    accepted_risk_refs: snapshot.accepted_risk_refs,
    blocker_refs: snapshot.blocker_refs,
    memory_suggestion_refs: snapshot.memory_suggestion_refs,
    recheck_request_refs: snapshot.recheck_request_refs,
    readiness_check_refs: snapshot.readiness_check_refs,
    snapshot_hashes: {
      bundle_hash: snapshot.bundle_hash,
      package_snapshot_hash: snapshot.package_snapshot_hash,
      package_draft_input_snapshot_hash: snapshot.package_draft_input_snapshot_hash,
      promotion_input_snapshot_hash: snapshot.promotion_input_snapshot_hash,
    },
    snapshot,
  };
  return {
    ...base,
    ...overrides,
    snapshot: {
      ...snapshot,
      ...(overrides.snapshot ?? {}),
    },
  };
}

class StubPromotionInputService {
  calls = 0;

  constructor(
    private readonly result: TopicSelectionPromotionInputSnapshotHandoff | Error = makeHandoff(),
  ) {}

  async getPromotionInputHandoff(
    _promotionInputSnapshotId: string,
  ): Promise<TopicSelectionPromotionInputSnapshotHandoff> {
    this.calls += 1;
    if (this.result instanceof Error) {
      throw this.result;
    }
    return this.result;
  }
}

function makeSubject(input: {
  handoff?: TopicSelectionPromotionInputSnapshotHandoff;
  handoffError?: Error;
  llmGateway?: any;
} = {}) {
  const repository = new InMemoryTopicSelectionV1cPromotionGateRepository();
  const promotionInputService = new StubPromotionInputService(input.handoffError ?? input.handoff ?? makeHandoff());
  const service = new TopicSelectionV1cPromotionGateService({
    repository,
    promotionInputService,
    llmGateway: input.llmGateway,
    idFactory: makeIdFactory(),
    now: () => NOW,
  });
  return { service, repository, promotionInputService };
}

test('material-risk support requires Debate before deterministic or single-agent work and writes', async () => {
  const riskRef = ref('artifact_ref', 'material_risk_001', TOPIC_SELECTION_RISK_FINDING_CONTRACT_VERSION);
  for (const risk of ['accepted', 'finding'] as const) {
    const handoff = makeHandoff(risk === 'accepted'
      ? { accepted_risk_refs: [ref('accepted_risk', 'accepted_risk_001')] }
      : { snapshot: { source_bundle_snapshot: { artifact_refs: [riskRef] } } as never });
    const { service, repository } = makeSubject({ handoff });
    for (const mode of ['deterministic', 'llm_draft'] as const) {
      await assert.rejects(service.createPromotionGateSupport({
        promotion_input_snapshot_id: handoff.promotion_input_snapshot_id,
        support_generation_mode: mode,
      }), (error: unknown) => error instanceof AppError
        && error.statusCode === 409
        && error.details?.blocker_code === 'PROMOTION_SUPPORT_DEBATE_REQUIRED');
    }
    assert.equal(await repository.findLatestBundleByPromotionInputSnapshotId(handoff.promotion_input_snapshot_id), null);
    assert.equal(await repository.findDecisionSupportById('promotion_decision_support_001'), null);
  }
});

test('ordinary promotion CLI generates advisory prose once and recovers its support commit', async t => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { TopicSelectionControlPlaneService } = await import('./topic-selection-control-plane-service.js');
  const { InMemoryTopicSelectionControlPlaneRepository } = await import('../repositories/in-memory-topic-selection-control-plane-repository.js');
  const { TopicSelectionAgentOrchestratorService } = await import('./topic-selection-agent-orchestrator-service.js');
  const { createDefaultTopicSelectionModelProfileRegistry, TopicSelectionModelProfileRegistryService } = await import('./topic-selection-model-profile-registry-service.js');
  const home = mkdtempSync(join(tmpdir(), 'promotion-cli-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const handoff = makeHandoff();
  const controlPlane = new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository());
  const registry = createDefaultTopicSelectionModelProfileRegistry();
  const profile = registry.profiles.find(row => row.profile_id === 'topic-selection-promotion-decision-support')!;
  assert.ok(profile.allowed_execution_modes.includes('codex_cli'));
  assert.deepEqual(profile.run_mode_eligibility.codex_cli, ['product']);
  const modelProfileRegistry = new TopicSelectionModelProfileRegistryService({ registry });
  const draft = { summary: 'Historical reproduction does not establish novelty; Human investment review remains pending.',
    reviewer_questions: ['Does the controlled archive assumption hold?'], risk_notes: ['Incomplete judgments limit interpretation.'],
    recheck_notes: [], dossier_markdown: 'Only historical replication is supported.', condition_candidates: [] };
  let calls = 0;
  const runner = fakeCodexCliRunner({ codex_home: home, model: 'gpt-6-astra', reasoning_effort: 'high' }, async ({ prompt }) => {
    calls += 1;
    assert.match(prompt, /original comparison contradicts broad superiority/);
    return JSON.stringify(draft);
  });
  t.after(() => runner.shutdown());
  const agentOrchestrator = new TopicSelectionAgentOrchestratorService({ controlPlane, modelProfileRegistry, codexCliRunner: runner, codexCliModelId: 'gpt-6-astra' });
  const repository = new InMemoryTopicSelectionV1cPromotionGateRepository();
  let currentUnavailable = false;
  const promotionInputService = { getPromotionInputHistoryHandoff: async () => handoff, getPromotionInputHandoff: async () => {
    if (currentUnavailable) throw new Error('current value source unavailable'); return handoff;
  } };
  const service = () => new TopicSelectionV1cPromotionGateService({ repository, controlPlane, modelProfileRegistry, agentOrchestrator,
    promotionInputService,
    resolveResearchContext: async () => ({ original_evidence: 'The original comparison contradicts broad superiority.', frozen_domain: handoff.snapshot.package_draft_input_snapshot }),
  });
  const input = { promotion_input_snapshot_id: handoff.promotion_input_snapshot_id, workflow_run_id: 'promotion-cli', node_attempt_id: 'ordinary',
    execution_spec: { execution_mode: 'codex_cli' as const } };
  const create = repository.createSupportBundle.bind(repository);
  let interrupt = true;
  repository.createSupportBundle = async bundle => { if (interrupt) { interrupt = false; throw new Error('interrupted before support commit'); } return create(bundle); };
  await assert.rejects(service().createPromotionDecisionSupport(input), /interrupted before support commit/);
  assert.equal(calls, 1);
  const result = await service().createPromotionDecisionSupport(input);
  assert.equal(result.promotion_decision_support.summary, draft.summary);
  assert.equal(result.promotion_decision_support.support_generation_mode, 'llm_draft');
  assert.deepEqual(await service().createPromotionDecisionSupport(input), result);
  assert.equal(calls, 1);
  await assert.rejects(service().createPromotionDecisionSupport({ ...input, policy_version_id: 'changed' }), /changed|drift|different/i);
  await assert.rejects(service().createPromotionDecisionSupport({ ...input, model: { providerId: 'openai', modelId: 'foreign' } }), /model|CLI/i);
  // Controlled completed v4 row: archived exact identity is read-only, never a new gate.
  const archived = defaultLlmConfig().getPrompt('topic-selection', 'topic-selection-promotion-decision-support.history-v4');
  const context = new TopicSelectionContextPolicyProfileRegistryService().resolveProfile({
    context_policy_profile_id: TOPIC_SELECTION_V1C_N2_CONTEXT_RUNTIME_PROFILE_IDS.promotion_support_llm_draft,
    invocation_slot_id: TOPIC_SELECTION_V1C_N2_INVOCATION_SLOT_IDS.promotion_support_llm_draft,
  });
  const model = modelProfileRegistry.resolveProfile({ profile_id: profile.profile_id, execution_mode: 'codex_cli', run_mode: 'product', model_option_id: null });
  const dossier = (await repository.findDossierById(result.promotion_dossier.promotion_dossier_id))!;
  (dossier.dossier_payload.cli_execution as Record<string, unknown>).request_hash = canonicalHash({ input, handoff,
    prompt: { ...archived, id: 'topic-selection-promotion-decision-support' }, model: model.profile_hash,
    context: context.profile_hash, runner: agentOrchestrator.codexCliExecutionIdentity });
  (dossier.dossier_payload.support_policy as Record<string, unknown>).prompt_template_version = '4';
  currentUnavailable = true;
  assert.equal((await service().createPromotionDecisionSupport(input)).promotion_decision_support.promotion_decision_support_id,
    result.promotion_decision_support.promotion_decision_support_id);
  await assert.rejects(service().createPromotionDecisionSupport({ ...input, node_attempt_id: 'new-after-v4' }), /current value/);
  await assert.rejects(service().createPromotionGateCheckFromSupport({ promotion_decision_support_id: result.promotion_decision_support.promotion_decision_support_id }), /current producer/);
  assert.equal(calls, 1);
  currentUnavailable = false;
  handoff.accepted_risk_refs.push(ref('accepted_risk', 'risk-unreviewed'));
  await assert.rejects(service().createPromotionDecisionSupport({ ...input, node_attempt_id: 'risk' }), /Debate|risk/i);
  assert.equal(calls, 1);
});

test('FIND-028: deterministic memory/recheck proposals remain advisory and cannot waive the recheck gate', async () => {
  const handoff = makeHandoff({ memory_suggestion_refs: [ref('memory_suggestion', 'memory_001')],
    recheck_request_refs: [ref('recheck_request', 'recheck_001')] });
  const { service } = makeSubject({ handoff });
  const result = await service.createPromotionGateSupport({ promotion_input_snapshot_id: handoff.promotion_input_snapshot_id });
  const groups = result.promotion_dossier.dossier_payload.condition_candidates as TopicSelectionPromotionDecisionSupportLlmDraft['condition_candidates'];
  assert.deepEqual(groups?.map((group) => group.refs), [handoff.memory_suggestion_refs, handoff.recheck_request_refs]);
  assert.ok(groups?.every((group) => group.early_check_obligations.length > 0 && !('owner' in group)));
  assert.equal(result.promotion_gate_check.disposition, 'recheck_required');
  assert.equal(result.promotion_gate_check.promote_allowed, false);
});
