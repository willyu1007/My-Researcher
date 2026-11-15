import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import {
  TOPIC_SELECTION_V1B_PROVIDER_DEBATE_PATH,
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_RUN_REQUEST_SCHEMA_VERSION,
  type TopicSelectionV1bN6DivergentDebateRoleSlotId,
  type TopicSelectionV1bN6HarnessFrozenInputPayload,
  type TopicSelectionV1bTopicQuestionCandidateSetDraftPayload,
  type TopicSelectionV1bWorkflowHarnessRunRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-workflow-harness-contracts';
import { AppError } from '../errors/app-error.js';
import { canonicalHash } from './topic-selection-v1b-harness-authority-hash.js';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import { TopicSelectionContextPolicyProfileRegistryService } from './topic-selection-context-policy-profile-registry-service.js';
import { TopicSelectionModelProfileRegistryService, createDefaultTopicSelectionModelProfileRegistry } from './topic-selection-model-profile-registry-service.js';
import { TopicSelectionAgentOrchestratorService } from './topic-selection-agent-orchestrator-service.js';
import { fakeCodexCliRunner } from './test-fixtures/topic-selection-codex-cli-fake-app-server.js';
import { TopicSelectionBoundedDebateCoreService } from './topic-selection-bounded-debate-core-service.js';
import { recordDebateDerivedDraft, verifyDebateDerivedDraft } from './topic-selection-debate-draft-derivation-service.js';
import { TopicSelectionPromptPacketRuntimeService } from './topic-selection-prompt-packet-runtime-service.js';
import {
  TopicSelectionV1bN6DivergentDebateRuntimeService,
  V1bN6DivergentDebateStrategy,
  type V1bN6DebateHandoff,
} from './topic-selection-v1b-n6-divergent-debate-runtime-service.js';
import {
  type TopicSelectionV1bN6DivergentDebateRoleArtifact,
  type TopicSelectionV1bN6DivergentDebateRoleOutput,
} from './topic-selection-v1b-n6-divergent-debate-admission-service.js';

function makeStrategy(controlPlane?: TopicSelectionControlPlaneService): V1bN6DivergentDebateStrategy {
  return new V1bN6DivergentDebateStrategy(
    new TopicSelectionContextPolicyProfileRegistryService(),
    new TopicSelectionModelProfileRegistryService(),
    new TopicSelectionPromptPacketRuntimeService(),
    controlPlane,
  );
}

const handoff: V1bN6DebateHandoff = {
  request: { workspace_id: 'ws-1', title_card_id: 'tc-1', policy_version: 'pv-1' } as unknown as TopicSelectionV1bWorkflowHarnessRunRequest,
  frozenPayload: { n5_handoff_hash: 'n5h' } as unknown as TopicSelectionV1bN6HarnessFrozenInputPayload,
  candidateGenerationMode: 'initial_from_n5',
  modeContext: { kind: 'initial_from_n5', n7_loopback_projection_ref: null, n7_loopback_projection_hash: null, n7_loopback_projection: null },
  decisionMemory: null,
  baseSourceHashes: { frozen_input_hash: 'fih', n5_handoff_hash: 'n5h' },
  baseSourceRefs: [],
  executionPlan: null,
};

const WFR = 'wfr-1';
const NA = 'na-1';
const PV = 'pv-1';
const RM = 'product' as const;

test('CLI role replay keeps prior output refs stable and does not repeat the four model calls', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'n6-role-replay-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const controlPlane = new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository());
  const registry = createDefaultTopicSelectionModelProfileRegistry();
  const modelProfileRegistry = new TopicSelectionModelProfileRegistryService({ registry });
  const strategy = new V1bN6DivergentDebateStrategy(new TopicSelectionContextPolicyProfileRegistryService(),
    modelProfileRegistry, new TopicSelectionPromptPacketRuntimeService(), controlPlane);
  let calls = 0;
  const makeCore = () => new TopicSelectionBoundedDebateCoreService({ controlPlane,
    agentOrchestrator: new TopicSelectionAgentOrchestratorService({
      controlPlane, modelProfileRegistry, codexCliModelId: 'gpt-6-astra',
      codexCliRunner: fakeCodexCliRunner({ codex_home: home, model: 'gpt-6-astra', reasoning_effort: 'high' }, async ({ prompt }) => {
        calls += 1;
        const packet: { role_slot: TopicSelectionV1bN6DivergentDebateRoleSlotId } = JSON.parse(prompt.split('[user]\n')[1]!);
        const slot = packet.role_slot;
        return JSON.stringify({
          ...outputFor(slot, calls), ...(slot === 'n6_debate_arbiter' ? { repair_actions: [], synthesized_candidate_set: e2eCandidateSetDraft() } : {}),
        });
      }),
    }),
  });
  const request = { ...e2eRequest(), run_mode: 'product' as const, workflow_run_id: WFR, node_attempt_id: NA, title_card_id: 'tc-1', policy_version: PV };
  const base = { handoff: { ...handoff, request, baseSourceHashes: {
    ...handoff.baseSourceHashes, frozen_input_hash: request.frozen_input.frozen_input_hash ?? canonicalHash(request.frozen_input),
  } }, workflowRunId: WFR, nodeAttemptId: NA, executionMode: 'codex_cli' as const,
    runMode: 'product' as const, policyVersion: PV, modelOptionId: null, createdBy: 'system' as const };
  const inputs = (_slot: TopicSelectionV1bN6DivergentDebateRoleSlotId, index: number) => ({
    instance_index: index, codex_response: null, mocked_output: null,
  });
  const first = await makeCore().runDivergentLoop(strategy, base, inputs);
  assert.equal(first.status, 'completed');
  const replay = await makeCore().runDivergentLoop(strategy, base, inputs);
  assert.equal(replay.status, 'completed');
  assert.equal(calls, 4);
  assert.deepEqual(replay.ordered_role_artifacts.map(role => role.normalized_output_ref),
    first.ordered_role_artifacts.map(role => role.normalized_output_ref));
  assert.equal(first.status, 'completed');
  if (first.status !== 'completed') return;
  let releaseReceipt!: () => void;
  let reachedReceipt!: () => void;
  const receiptReached = new Promise<void>(resolve => { reachedReceipt = resolve; });
  const receiptRelease = new Promise<void>(resolve => { releaseReceipt = resolve; });
  t.after(() => releaseReceipt());
  const record = controlPlane.recordArtifactRef.bind(controlPlane);
  let firstReceipt = true;
  controlPlane.recordArtifactRef = async artifact => {
    if (artifact.stable_key?.startsWith('debate-draft-derivation:') && firstReceipt) {
      firstReceipt = false; reachedReceipt(); await receiptRelease;
    }
    return record(artifact);
  };
  const late = recordDebateDerivedDraft(controlPlane, {
    request, slot_id: 'n6_question_candidate_draft', final_role: first.final_role_artifact,
    loop_transcript_hash: first.loop_transcript_hash,
  });
  await receiptReached;
  if (replay.status !== 'completed') throw new Error('Expected completed replay');
  const winner = await recordDebateDerivedDraft(controlPlane, {
    request, slot_id: 'n6_question_candidate_draft', final_role: replay.final_role_artifact,
    loop_transcript_hash: replay.loop_transcript_hash,
  });
  releaseReceipt();
  const derived = await late;
  assert.deepEqual(derived, winner);
  assert.equal(calls, 4, 'Projecting the final role must not invoke another model.');
  assert.equal(derived.semantic_artifact.runtime_provenance_class, 'debate_derived');
  assert.equal(derived.semantic_artifact.runtime_audit_ref?.ref_id, replay.final_role_artifact.runtime_audit_ref?.ref_id);
  assert.deepEqual(derived.structured_output, first.final_structured_output.synthesized_candidate_set);
  await assert.rejects(verifyDebateDerivedDraft(controlPlane, request, {
    ...derived.semantic_artifact, normalized_output_hash: 'f'.repeat(64),
  }), /drifted/);
  await assert.rejects(verifyDebateDerivedDraft(controlPlane, { ...request, node_attempt_id: 'different-attempt' },
    derived.semantic_artifact), /drifted/);
});

test('CLI Critic receives both persisted Explorer bodies and refuses content drift', async () => {
  const repository = new InMemoryTopicSelectionControlPlaneRepository();
  const controlPlane = new TopicSelectionControlPlaneService(repository);
  const strategy = makeStrategy(controlPlane);
  const prior: TopicSelectionV1bN6DivergentDebateRoleArtifact[] = [];
  for (const framing of ['Measure retrieval recall under vocabulary shift.', 'Measure citation precision with missing source passages.']) {
    const body = { role_slot: 'n6_debate_explorer', candidate_seeds: [{ question_framing: framing }] };
    const record = await controlPlane.recordArtifactRef({
      title_card_id: 'tc-1', workflow_run_id: WFR, artifact_kind: 'structured_output',
      storage_kind: 'inline', payload: body, checksum: canonicalHash(body), created_by: 'system',
    });
    prior.push({
      slot_id: 'n6_debate_explorer', role_artifact_hash: record.checksum,
      normalized_output_ref: { ref_type: 'artifact_ref', ref_id: record.artifact_ref_id },
      normalized_output_hash: record.checksum, structured_output_hash: record.checksum,
    } as TopicSelectionV1bN6DivergentDebateRoleArtifact);
  }
  const ctx = {
    handoff, slotId: 'n6_debate_critic' as const, priorRoleArtifacts: prior,
    priorRoleArtifactHashes: { n6_debate_explorer: prior[1]!.role_artifact_hash },
    workflowRunId: WFR, nodeAttemptId: NA, executionMode: 'codex_cli' as const,
    runMode: RM, policyVersion: PV, modelOptionId: null, createdBy: 'system' as const,
    invocationInputs: { instance_index: 0, codex_response: null, mocked_output: null },
  };
  const packet = await strategy.buildContextPacket({ ctx, sourceHashes: {}, runtimeInvocationContextHash: 'ric' });
  assert.deepEqual((packet.prior_role_outputs as Array<{ output: unknown }>).map(item => item.output), [
    { role_slot: 'n6_debate_explorer', candidate_seeds: [{ question_framing: 'Measure retrieval recall under vocabulary shift.' }] },
    { role_slot: 'n6_debate_explorer', candidate_seeds: [{ question_framing: 'Measure citation precision with missing source passages.' }] },
  ]);
  const explorer = await strategy.buildContextPacket({
    ctx: { ...ctx, slotId: 'n6_debate_explorer' }, sourceHashes: {}, runtimeInvocationContextHash: 'ric',
  });
  assert.deepEqual(explorer.prior_role_outputs, [], 'Initial Explorers must not copy each other.');
  await assert.rejects(strategy.buildContextPacket({
    ctx: { ...ctx, priorRoleArtifacts: [{ ...prior[0]!, normalized_output_hash: 'changed' }] },
    sourceHashes: {}, runtimeInvocationContextHash: 'ric',
  }), /prior role.*(hash|identity)/i);
});

// ---- the round-trip / replay-parity guard (closes the f3-review obligation at the identity level):
// build a full fan-out chain's identities via the strategy, synthesize matching artifacts, and prove the
// f3 admission (driven by the SAME strategy as its builder) ADMITS them. The transcript is folded exactly
// as core.runDivergentLoop folds it, so a real run would re-derive byte-identically. ----

function outputFor(slot: TopicSelectionV1bN6DivergentDebateRoleSlotId, idx: number): TopicSelectionV1bN6DivergentDebateRoleOutput {
  const base = { schema_version: 'TopicSelectionV1bN6DivergentDebateRoleOutput@v1', role_slot: slot };
  if (slot === 'n6_debate_explorer') return { ...base, candidate_seeds: [{ seed_id: `s-${idx}`, question_framing: `f-${idx}`, evidence_refs: [] }] };
  if (slot === 'n6_debate_critic') return { ...base, critic_findings: [{ finding_code: 'weak_topic_question_candidate_set', severity: 'note', statement: 'thin' }] };
  return {
    ...base,
    repair_actions: [], synthesized_candidate_set: {
      candidates: [],
      generation_notes: [],
      human_review_triggers: [],
      portfolio_disposition: {
        outcome: 'none_viable',
        rationale: 'The fixture intentionally exercises an evidence-bounded empty portfolio.',
        confidence: 0.8,
        evidence_refs: [],
        rejection_reasons: [],
        reopening_conditions: ['Reopen when new candidate-supporting evidence is available.'],
        candidate_dispositions: [],
      },
      question_frame: {},
      recommended_candidate_keys: [],
    },
  };
}

// ---- f5 e2e (the EXECUTABLE parity proof): a mocked_llm fan-out runs the real strategy through
// core.runDivergentLoop + the f3 admission + the gate bridge, against the real orchestrator/registries/
// in-memory control plane. status 'completed' means the core's [slot,arity] transcript fold == the
// admission re-fold AND every per-instance identity re-derived byte-identically (admission would block
// otherwise) — closing the f3/f4 executable-parity obligation. ----

const TITLE_CARD_ID = 'title_card_001';
const fref = (refType: string, refId: string): TopicSelectionFunctionalRef => ({ ref_type: refType, ref_id: refId, title_card_id: TITLE_CARD_ID, version_id: null });
const h64 = (seed: string): string => seed.repeat(64).slice(0, 64);
const EVIDENCE_REF = fref('evidence_unit', 'evidence_unit_001');
const INCLUDED_BOUNDARY_REF = fref('research_slice_boundary', 'boundary_included_001');
const EXCLUDED_BOUNDARY_REF = fref('research_slice_boundary', 'boundary_excluded_001');
const NEED_REF = fref('validated_need', 'validated_need_001');

function e2eFrozenPayload(): TopicSelectionV1bN6HarnessFrozenInputPayload {
  return {
    n5_handoff_hash: h64('a'),
    constraint_profile_ref: fref('research_constraint_profile', 'constraint_profile_001'),
    constraint_profile_hash: h64('b'),
    intake_readiness_ref: fref('readiness_assessment', 'intake_readiness_001'),
    intake_readiness_hash: h64('c'),
    research_slice_ref: fref('research_slice', 'research_slice_001'),
    research_slice_hash: h64('d'),
    research_slice_selection_ref: fref('research_slice_selection_decision', 'slice_selection_001'),
    research_slice_selection_hash: h64('e'),
    research_slice_option_set_ref: fref('research_slice_option_set', 'option_set_001'),
    research_slice_option_set_hash: h64('f'),
    selected_slice_option_ref: fref('research_slice_option', 'slice_option_001'),
    selected_slice_option_hash: h64('1'),
  };
}

function e2eRequest(): TopicSelectionV1bWorkflowHarnessRunRequest {
  const payload = e2eFrozenPayload();
  return {
    schema_version: TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_RUN_REQUEST_SCHEMA_VERSION,
    workspace_id: 'workspace_001',
    title_card_id: TITLE_CARD_ID,
    workflow_run_id: 'workflow_run_v1b_n6_debate_001',
    node_attempt_id: 'node_attempt_v1b_n6_debate_001',
    node_id: 'topic-selection.v1b.generate-topic-question-candidates.v1',
    policy_version: 'topic-selection-v1b-node-policy-v1',
    run_mode: 'test',
    created_by: 'system',
    frozen_input: {
      input_contract: 'N5ToN6Handoff@v1',
      snapshot_kind: 'research_slice_selection_decision',
      source_refs: [
        fref('research_slice_selection_decision', 'slice_selection_001'),
        payload.research_slice_ref,
        payload.research_slice_selection_ref,
        payload.research_slice_option_set_ref,
        payload.selected_slice_option_ref,
        payload.constraint_profile_ref,
        payload.intake_readiness_ref,
      ],
      payload: payload as unknown as Record<string, unknown>,
    },
  } as unknown as TopicSelectionV1bWorkflowHarnessRunRequest;
}

function e2eCandidateSetDraft(): TopicSelectionV1bTopicQuestionCandidateSetDraftPayload {
  return {
    question_frame: {
      target_setting: 'Local-first CS paper engineering assistant workflows.',
      target_community: 'CS paper engineering researchers',
      object_scope: 'v1b harness-native topic selection candidate generation',
      task_scope: 'candidate generation, deterministic gates, and replay drift checks',
      intervention_or_approach: 'WorkflowHarness-native candidate-set gate with frozen semantic artifacts',
      comparison_baseline: 'route-only smoke tests without harness-level product acceptance',
      observable_outcome: 'stable candidate-set refs and replay hashes',
      assumption_refs: [],
      evidence_refs: [EVIDENCE_REF],
      frame_payload: { fixture: true },
    },
    recommended_candidate_keys: ['harness_candidate'],
    generation_notes: ['Candidate stays inside the selected ResearchSlice and preserves N5 lineage.'],
    human_review_triggers: [],
    candidates: [
      {
        candidate_key: 'harness_candidate',
        main_question: 'How can a WorkflowHarness-native candidate gate improve replayable v1b topic selection?',
        sub_questions: ['Which N5 lineage hashes must remain frozen before N7 admission?'],
        question_type: 'system',
        contribution_hypothesis: 'system',
        source_validated_need_refs: [NEED_REF],
        answerability_plan: {
          datasets_or_resources: ['v1b harness trace fixtures'],
          metrics: ['hash drift detection rate'],
          baselines: ['route-only smoke coverage'],
          ablations_or_comparisons: ['without frozen semantic artifact admission'],
          evaluation_setting: 'local deterministic harness acceptance tests',
          dependency_risks: ['provider canary behavior is not exercised in this fixture'],
          open_dependencies: [],
          known_gaps: [],
          required_evidence_refs: [EVIDENCE_REF],
        },
        answerability_verdict: 'answerable',
        expected_claim: 'A harness-native candidate gate improves replayable v1b topic selection.',
        fallback_claim: 'The gate preserves candidate lineage for downstream review.',
        max_claim_strength: 'Bounded workflow claim about candidate lineage and replay.',
        observable_success_criteria: ['N6 emits candidate set refs and hashes.'],
        boundary_check: {
          preserved_boundary_refs: [INCLUDED_BOUNDARY_REF],
          excluded_boundary_refs: [EXCLUDED_BOUNDARY_REF],
          boundary_violations: [],
          prohibited_claims: ['promotion decision'],
          allowed_refinements: ['tighten candidate wording'],
        },
        traceability_check: {
          support_evidence_refs: [EVIDENCE_REF],
          challenge_evidence_refs: [EVIDENCE_REF],
          baseline_evidence_refs: [EVIDENCE_REF],
          context_evidence_refs: [EVIDENCE_REF],
          mapped_evidence_refs: [EVIDENCE_REF],
          unmapped_assumptions: [],
        },
        falsification_conditions: [
          {
            condition_type: 'claim_overstrong',
            severity: 'hard',
            statement: 'If changed frozen N5 lineage hashes are not detected, the candidate claim must be lowered.',
            trigger_evidence_refs: [EVIDENCE_REF],
            trigger_source_refs: [fref('research_slice', 'research_slice_001')],
            related_contract_fields: ['expected_claim'],
            expected_action: 'lower_claim_strength',
            check_timing: 'before_value_assessment',
            confidence: 'high',
          },
        ],
        risk_notes: [],
        blockers: [],
        objections: [],
        human_review_triggers: [],
        confidence: 0.84,
      },
    ],
  };
}

test('assisted N6 retains four role receptions plus its ordinary draft bridge without claiming CLI body visibility', async () => {
  const controlPlane = new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository());
  let researchResolutions = 0;
  const runtime = new TopicSelectionV1bN6DivergentDebateRuntimeService(controlPlane, {
    resolveResearchContext: async () => { researchResolutions += 1; throw new Error('Assisted does not resolve CLI bodies.'); },
  });
  const draft = e2eCandidateSetDraft();
  const roles: NonNullable<Parameters<typeof runtime.runDivergentDebate>[0]['role_outputs']> = {};
  for (const slot of ['n6_debate_explorer', 'n6_debate_critic', 'n6_debate_arbiter'] as const) {
    roles[slot] = Array.from({ length: slot === 'n6_debate_explorer' ? 2 : 1 }, (_, index) => ({
      instance_index: index,
      mocked_output: null,
      codex_response: { operator_label: 'controlled-external-output', output: {
        ...outputFor(slot, index), ...(slot === 'n6_debate_arbiter' ? { synthesized_candidate_set: draft } : {}),
      } },
    }));
  }
  const request = { ...e2eRequest(), run_mode: 'acceptance' as const };
  const result = await runtime.runDivergentDebate({ request, generation_mode: 'initial_from_n5',
    execution_mode: 'codex_assisted', role_outputs: roles });
  assert.equal(result.status, 'completed', JSON.stringify(result));
  assert.equal(researchResolutions, 0);
  if (result.status !== 'completed' || result.gate_draft.status !== 'succeeded') throw new Error('Expected external draft reception.');
  assert.equal(result.gate_draft.semantic_artifact.runtime_provenance_class, 'runtime_verified');
  assert.deepEqual(result.gate_draft.structured_output, draft);
  const records = await controlPlane.listArtifactRefsByWorkflowRunId(request.workflow_run_id);
  const contexts = records.filter(row => ['TopicSelectionV1bN6DivergentDebateRoleContextPacket@v1',
    'TopicSelectionV1bN6DraftRuntimeContextPacket@v1'].includes(String(row.payload?.schema_version)));
  assert.equal(contexts.filter(row => row.payload?.schema_version === 'TopicSelectionV1bN6DraftRuntimeContextPacket@v1').length, 1);
  assert.equal(contexts.length, 5);
  for (const context of contexts) {
    assert.equal(context.payload!.research_context, undefined);
    assert.equal((context.payload!.source_hashes as Record<string, unknown>).research_context_hash, undefined);
  }
  const audits = records.filter(row => (row.payload?.provenance as Record<string, unknown> | undefined)?.node_id === request.node_id);
  assert.equal(audits.length, 5, 'External receptions preserve their own audit; they are not four CLI model calls.');
});

// T-128 W-14: mirror of the N8 dormancy-gate pin — provider_llm divergent debate is representable
// but rejected at entry while the shared const says dormant (W-19 flips it; D8: no auto-flip).
test('W-14 dormancy gate: provider_llm N6 divergent debate rejects at entry (409, zero control-plane writes)', async () => {
  assert.equal(TOPIC_SELECTION_V1B_PROVIDER_DEBATE_PATH.dormant, true);

  const repository = new InMemoryTopicSelectionControlPlaneRepository();
  const controlPlane = new TopicSelectionControlPlaneService(repository);
  const runtime = new TopicSelectionV1bN6DivergentDebateRuntimeService(controlPlane);
  const request = e2eRequest();
  await assert.rejects(
    runtime.runDivergentDebate({
      request,
      generation_mode: 'initial_from_n5',
      execution_mode: 'provider_llm',
      role_outputs: {},
    }),
    (error: unknown) => error instanceof AppError
      && error.statusCode === 409
      && error.errorCode === 'GATE_CONSTRAINT_FAILED'
      && /DORMANT/.test(error.message)
      && /calibration_gate_release/.test(error.message)
      && /W-19/.test(error.message),
  );
  assert.deepEqual(
    await controlPlane.listArtifactRefsByWorkflowRunId(request.workflow_run_id),
    [],
    'the guard fires before any control-plane write',
  );
});
