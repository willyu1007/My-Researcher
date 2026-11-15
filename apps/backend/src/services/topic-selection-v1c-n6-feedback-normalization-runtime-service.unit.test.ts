import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import {
  TOPIC_SELECTION_V1C_DOWNSTREAM_FEEDBACK_CANDIDATE_SCHEMA_VERSION,
  type TopicSelectionV1cDownstreamFeedbackCandidate,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-downstream-feedback-recheck-contracts';
import type {
  TopicSelectionPaperProjectBridgeHandoff,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-paper-project-bridge-contracts';
import type {
  TopicSelectionPromotionBridgeHandoff,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-human-promotion-decision-contracts';
import type {
  TopicSelectionDecisionWorkQueueItemRecord,
  TopicSelectionRecheckEventRecord,
  TopicSelectionRecheckImpactRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-recheck-risk-memory-contracts';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { InMemoryTopicSelectionV1cDownstreamFeedbackRecheckRepository } from '../repositories/in-memory-topic-selection-v1c-downstream-feedback-recheck-repository.js';
import { InMemoryTopicSelectionV1cPaperProjectBridgeRepository } from '../repositories/in-memory-topic-selection-v1c-paper-project-bridge-repository.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import {
  TOPIC_SELECTION_V1C_ACCEPTANCE_TIMESTAMP,
  createTopicSelectionV1cAcceptanceIdFactory,
  createTopicSelectionV1cPromotionBridgeHandoffFixture,
  topicSelectionV1cAcceptanceRef,
  TopicSelectionV1cAcceptancePromotionBridgeHandoffProvider,
} from './topic-selection-v1c-acceptance-scenario-fixtures.js';
import {
  TopicSelectionV1cDownstreamFeedbackRecheckService,
  type TopicSelectionDownstreamRecheckSink,
} from './topic-selection-v1c-downstream-feedback-recheck-service.js';
import {
  TopicSelectionV1cN6FeedbackNormalizationAdmissionService,
  type TopicSelectionV1cN6FeedbackNormalizationSourceInput,
} from './topic-selection-v1c-n6-feedback-normalization-admission-service.js';
import {
  TopicSelectionV1cN6FeedbackNormalizationRuntimeService,
} from './topic-selection-v1c-n6-feedback-normalization-runtime-service.js';
import {
  TopicSelectionV1cPaperProjectBridgeService,
} from './topic-selection-v1c-paper-project-bridge-service.js';
import { createAdvancingTopicSelectionCheckpointControlFixture } from './test-fixtures/topic-selection-v1c-checkpoint-control.fixture.js';
import { fakeCodexCliRunner } from './test-fixtures/topic-selection-codex-cli-fake-app-server.js';
import type { TopicSelectionDownstreamTopicFeedbackCreateInput } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-downstream-feedback-recheck-contracts';
import { canonicalHash } from './topic-selection-v1b-harness-authority-hash.js';
import type { PrismaClient } from '@prisma/client';
import { PrismaTopicSelectionV1cDownstreamFeedbackRecheckRepository } from '../repositories/prisma/prisma-topic-selection-v1c-downstream-feedback-recheck-repository.js';

const NOW = TOPIC_SELECTION_V1C_ACCEPTANCE_TIMESTAMP;

class RecordingRecheckSink implements TopicSelectionDownstreamRecheckSink {
  readonly calls: Parameters<TopicSelectionDownstreamRecheckSink['recordDownstreamFeedback']>[0][] = [];

  async recordDownstreamFeedback(
    input: Parameters<TopicSelectionDownstreamRecheckSink['recordDownstreamFeedback']>[0],
  ): ReturnType<TopicSelectionDownstreamRecheckSink['recordDownstreamFeedback']> {
    this.calls.push(input);
    return {
      event: {
        recheck_event_id: `recheck_event_${this.calls.length}`,
        title_card_id: input.title_card_id ?? input.source_ref.title_card_id ?? null,
        severity: input.severity ?? 'blocking',
      } as TopicSelectionRecheckEventRecord,
      impact: {
        recheck_impact_id: `recheck_impact_${this.calls.length}`,
        title_card_id: input.title_card_id ?? input.affected_ref.title_card_id ?? null,
        impact_level: input.impact_level ?? 'recheck_required',
      } as TopicSelectionRecheckImpactRecord,
      queue_item: {
        decision_work_queue_item_id: `decision_work_queue_item_${this.calls.length}`,
        title_card_id: input.title_card_id ?? input.affected_ref.title_card_id ?? null,
        queue_item_type: 'downstream_feedback',
      } as TopicSelectionDecisionWorkQueueItemRecord,
    };
  }
}

async function makeSubject(options: {
  promotionBridgeHandoff?: TopicSelectionPromotionBridgeHandoff;
} = {}) {
  const promotionBridgeHandoff = options.promotionBridgeHandoff
    ?? createTopicSelectionV1cPromotionBridgeHandoffFixture();
  const controlPlaneRepository = new InMemoryTopicSelectionControlPlaneRepository();
  const controlPlane = new TopicSelectionControlPlaneService(controlPlaneRepository, {
    idFactory: createTopicSelectionV1cAcceptanceIdFactory(),
    now: () => NOW,
  });
  const bridgeService = new TopicSelectionV1cPaperProjectBridgeService({
    repository: new InMemoryTopicSelectionV1cPaperProjectBridgeRepository(),
    humanPromotionDecisionService: new TopicSelectionV1cAcceptancePromotionBridgeHandoffProvider(
      promotionBridgeHandoff,
    ),
    checkpointControl: createAdvancingTopicSelectionCheckpointControlFixture(),
    idFactory: createTopicSelectionV1cAcceptanceIdFactory(),
    now: () => NOW,
  });
  const bridge = await bridgeService.createPaperProjectBridge({
    promotion_decision_id: 'promotion_decision_001',
    workspace_id: 'workspace_001',
  });
  const runtime = new TopicSelectionV1cN6FeedbackNormalizationRuntimeService(controlPlane);
  const admission = new TopicSelectionV1cN6FeedbackNormalizationAdmissionService(runtime);
  return {
    admission,
    bridge,
    bridgeService,
    controlPlane,
    runtime,
  };
}

function makeSource(
  handoff: TopicSelectionPaperProjectBridgeHandoff,
): TopicSelectionV1cN6FeedbackNormalizationSourceInput {
  return {
    paper_project_bridge_id: handoff.paper_project_bridge_id,
    workspace_id: 'workspace_001',
    downstream_source_kind: 'reviewer_check',
    downstream_source_ref: topicSelectionV1cAcceptanceRef('reviewer_check', 'reviewer_check_001'),
    source_feedback_refs: [topicSelectionV1cAcceptanceRef('review_comment', 'review_comment_001')],
    observed_blocker_refs: [topicSelectionV1cAcceptanceRef('topic_selection_blocker', 'blocker_001')],
    artifact_refs: [topicSelectionV1cAcceptanceRef('artifact_ref', 'artifact_feedback_001')],
    raw_feedback_text:
      'Reviewer check invalidates the original validated need; update the need before continuing.',
    policy_version_id: 'policy_v1',
    created_by: 'system',
  };
}

function findOptionalRef(
  handoff: TopicSelectionPaperProjectBridgeHandoff,
  refType: string,
): TopicSelectionFunctionalRef | null {
  return handoff.source_refs.find((item) => item.ref_type === refType) ?? null;
}

function compactRefs(
  refs: Array<TopicSelectionFunctionalRef | null | undefined>,
): TopicSelectionFunctionalRef[] {
  return refs.filter((ref): ref is TopicSelectionFunctionalRef => Boolean(ref));
}

function candidateOutput(
  handoff: TopicSelectionPaperProjectBridgeHandoff,
  source: TopicSelectionV1cN6FeedbackNormalizationSourceInput,
  overrides: Partial<TopicSelectionV1cDownstreamFeedbackCandidate> = {},
): TopicSelectionV1cDownstreamFeedbackCandidate {
  const affectedRef = findOptionalRef(handoff, 'validated_need');
  return {
    schema_version: TOPIC_SELECTION_V1C_DOWNSTREAM_FEEDBACK_CANDIDATE_SCHEMA_VERSION,
    paper_project_bridge_id: handoff.paper_project_bridge_id,
    workspace_id: 'workspace_001',
    downstream_source_kind: source.downstream_source_kind,
    downstream_source_ref: source.downstream_source_ref,
    source_feedback_refs: source.source_feedback_refs ?? [],
    observed_blocker_refs: source.observed_blocker_refs ?? [],
    feedback_signal: 'need_invalidated',
    severity: 'critical',
    summary: 'The downstream reviewer check invalidates the currently promoted need.',
    required_action: 'Recheck the validated need before continuing downstream work.',
    artifact_refs: source.artifact_refs ?? [],
    feedback_payload: {
      normalized_from: 'reviewer_check',
      raw_feedback_hash_hint: 'raw_feedback_hash_hint_001',
    },
    normalization_hints: {
      requires_recheck_hint: true,
      loopback_target_hint: 'validated_need',
      affected_ref_hint: affectedRef,
      reason_codes: ['need_invalidated'],
    },
    cited_refs: compactRefs([
      handoff.paper_project_bridge_ref,
      source.downstream_source_ref,
      affectedRef,
    ]),
    no_upstream_mutation_confirmed: true,
    ...overrides,
  };
}

test('raw feedback records changed facts with the same summary and replays only complete matching intent', async () => {
  const { bridge, bridgeService, controlPlane } = await makeSubject();
  const repository = new InMemoryTopicSelectionV1cDownstreamFeedbackRecheckRepository();
  const sink = new RecordingRecheckSink();
  const service = new TopicSelectionV1cDownstreamFeedbackRecheckService({ repository, controlPlane,
    paperProjectBridgeService: bridgeService, recheckRiskMemoryService: sink });
  const source = makeSource(bridge.handoff);
  const input: TopicSelectionDownstreamTopicFeedbackCreateInput = { ...source,
    feedback_signal: 'need_invalidated', severity: 'warning', summary: 'A new observation needs review.',
    required_action: 'Review this exact claim.', feedback_payload: { observation: 'first', nested: { a: 1, b: 2 } } };
  const before = structuredClone(bridge.handoff);
  const first = await service.recordDownstreamTopicFeedback(input);
  assert.deepEqual(await service.recordDownstreamTopicFeedback({ ...input, feedback_payload: {
    nested: { b: 2, a: 1 }, observation: 'first' } }), first);
  const variants: Partial<TopicSelectionDownstreamTopicFeedbackCreateInput>[] = [
    { severity: 'critical' }, { source_feedback_refs: [topicSelectionV1cAcceptanceRef('review_comment', 'new-comment')] },
    { observed_blocker_refs: [topicSelectionV1cAcceptanceRef('topic_selection_blocker', 'new-blocker')] },
    { artifact_refs: [topicSelectionV1cAcceptanceRef('artifact_ref', 'new-artifact')] },
    { feedback_payload: { observation: 'second' } }, { policy_version_id: 'changed-policy' }, { created_by: 'human' },
    { downstream_source_ref: { ...input.downstream_source_ref, version_id: 'new-version' } },
  ];
  for (const change of variants) {
    const changed = await service.recordDownstreamTopicFeedback({ ...input, ...change });
    assert.notEqual(changed.downstream_topic_feedback.downstream_topic_feedback_id, first.downstream_topic_feedback.downstream_topic_feedback_id);
    assert.deepEqual(await service.recordDownstreamTopicFeedback({ ...input, ...change }), changed);
    assert.deepEqual(sink.calls.at(-1)!.payload!.observed_blocker_refs, change.observed_blocker_refs ?? input.observed_blocker_refs);
    assert.deepEqual(sink.calls.at(-1)!.payload!.source_feedback_refs, change.source_feedback_refs ?? input.source_feedback_refs);
  }
  assert.equal((await repository.listFeedbackByBridgeId(input.paper_project_bridge_id)).length, variants.length + 1);
  assert.equal(sink.calls.length, variants.length + 1);
  assert.equal((await repository.findFeedbackById(first.downstream_topic_feedback.downstream_topic_feedback_id))!.severity, 'warning');
  assert.deepEqual(await bridgeService.getPaperProjectBridgeHandoff(input.paper_project_bridge_id), before);
});

test('legacy feedback replays only its complete original intent without rewriting its fingerprint', async () => {
  const { bridge, bridgeService, controlPlane } = await makeSubject();
  const repository = new InMemoryTopicSelectionV1cDownstreamFeedbackRecheckRepository();
  const sink = new RecordingRecheckSink();
  const service = new TopicSelectionV1cDownstreamFeedbackRecheckService({ repository, controlPlane,
    paperProjectBridgeService: bridgeService, recheckRiskMemoryService: sink });
  const input: TopicSelectionDownstreamTopicFeedbackCreateInput = { paper_project_bridge_id: bridge.handoff.paper_project_bridge_id,
    downstream_source_kind: 'manual', downstream_source_ref: topicSelectionV1cAcceptanceRef('review_comment', 'legacy'),
    feedback_signal: 'need_invalidated', severity: 'warning', summary: 'Review this need.',
    required_action: 'Review the exact original need.', feedback_payload: { retained: true } };
  const first = await service.recordDownstreamTopicFeedback(input);
  const legacy = structuredClone(first.downstream_topic_feedback);
  legacy.downstream_topic_feedback_id = 'legacy-feedback';
  legacy.feedback_fingerprint = canonicalHash({ paper_project_bridge_id: input.paper_project_bridge_id,
    downstream_source_kind: input.downstream_source_kind, downstream_source_ref: input.downstream_source_ref,
    feedback_signal: input.feedback_signal, affected_ref: legacy.classification.affected_ref, summary: input.summary, required_actions: [input.required_action] });
  delete legacy.payload.feedback_identity_version;
  const historical = new InMemoryTopicSelectionV1cDownstreamFeedbackRecheckRepository();
  await historical.createFeedback(legacy);
  const recovered = new TopicSelectionV1cDownstreamFeedbackRecheckService({ repository: historical, controlPlane,
    paperProjectBridgeService: bridgeService, recheckRiskMemoryService: sink });
  const exact = await recovered.recordDownstreamTopicFeedback(input);
  assert.deepEqual(exact.downstream_topic_feedback, legacy);
  const equivalent = await recovered.recordDownstreamTopicFeedback({ ...input, downstream_source_ref: {
    ...input.downstream_source_ref, version_id: null, legacy_ref: null,
  } });
  assert.deepEqual(equivalent.downstream_topic_feedback, legacy);
  assert.equal(sink.calls.length, 1);
  const unknown = structuredClone(legacy);
  unknown.payload.feedback_identity_version = 'unknown-history-version';
  const invalidHistory = new InMemoryTopicSelectionV1cDownstreamFeedbackRecheckRepository();
  await invalidHistory.createFeedback(unknown);
  const invalid = new TopicSelectionV1cDownstreamFeedbackRecheckService({ repository: invalidHistory, controlPlane,
    paperProjectBridgeService: bridgeService, recheckRiskMemoryService: sink });
  await assert.rejects(invalid.recordDownstreamTopicFeedback(input), /version/);
  assert.equal(sink.calls.length, 1);
  const changed = await recovered.recordDownstreamTopicFeedback({ ...input, severity: 'critical', feedback_payload: { retained: 'new' } });
  assert.notEqual(changed.downstream_topic_feedback.downstream_topic_feedback_id, legacy.downstream_topic_feedback_id);
  assert.deepEqual(await historical.findFeedbackById(legacy.downstream_topic_feedback_id), legacy);
  assert.equal(sink.calls.length, 2);
});

test('raw feedback retry after an ambiguous sink write refuses to duplicate the recheck', async () => {
  const { bridge, bridgeService, controlPlane } = await makeSubject();
  const repository = new InMemoryTopicSelectionV1cDownstreamFeedbackRecheckRepository();
  const sink = new RecordingRecheckSink();
  const service = () => new TopicSelectionV1cDownstreamFeedbackRecheckService({ repository, controlPlane,
    paperProjectBridgeService: bridgeService, recheckRiskMemoryService: sink });
  const input: TopicSelectionDownstreamTopicFeedbackCreateInput = { ...makeSource(bridge.handoff),
    feedback_signal: 'need_invalidated', severity: 'critical', summary: 'Review the exact claim.', required_action: 'Recheck.' };
  repository.createFeedback = async () => { throw new Error('ambiguous raw feedback commit'); };
  await assert.rejects(service().recordDownstreamTopicFeedback(input), /ambiguous raw feedback commit/);
  assert.equal(sink.calls.length, 1);
  await assert.rejects(service().recordDownstreamTopicFeedback(input), /running or interrupted/);
  assert.equal(sink.calls.length, 1);
});

test('raw feedback serializes concurrent retries and recovers a committed record after response loss', async () => {
  const { bridge, bridgeService, controlPlane } = await makeSubject();
  const repository = new InMemoryTopicSelectionV1cDownstreamFeedbackRecheckRepository();
  const sink = new RecordingRecheckSink();
  const service = () => new TopicSelectionV1cDownstreamFeedbackRecheckService({ repository, controlPlane,
    paperProjectBridgeService: bridgeService, recheckRiskMemoryService: sink });
  const input: TopicSelectionDownstreamTopicFeedbackCreateInput = { ...makeSource(bridge.handoff),
    feedback_signal: 'need_invalidated', severity: 'warning', summary: 'Review concurrent observations.', required_action: 'Recheck.' };
  const outcomes = await Promise.allSettled([service().recordDownstreamTopicFeedback(input), service().recordDownstreamTopicFeedback(input)]);
  assert.ok(outcomes.some(result => result.status === 'fulfilled'));
  assert.equal(sink.calls.length, 1);
  const saved = await service().recordDownstreamTopicFeedback(input);
  assert.equal(sink.calls.length, 1);
  const create = repository.createFeedback.bind(repository);
  repository.createFeedback = async record => { await create(record); throw new Error('response lost after feedback commit'); };
  const fresh = { ...input, severity: 'critical' as const };
  await assert.rejects(service().recordDownstreamTopicFeedback(fresh), /response lost/);
  const recovered = await service().recordDownstreamTopicFeedback(fresh);
  assert.equal(recovered.downstream_topic_feedback.severity, 'critical');
  assert.notEqual(recovered.downstream_topic_feedback.downstream_topic_feedback_id, saved.downstream_topic_feedback.downstream_topic_feedback_id);
  assert.equal(sink.calls.length, 2);
});

test('persisted feedback retains exact identity and refuses unknown versions or source-content drift', async () => {
  const { bridge, controlPlane } = await makeSubject();
  const rows = new Map<string, Record<string, unknown>>();
  const adapter = () => new PrismaTopicSelectionV1cDownstreamFeedbackRecheckRepository({ topicSelectionDownstreamTopicFeedback: {
    create: async ({ data }: { data: Record<string, unknown> }) => {
      const row = { ...JSON.parse(JSON.stringify(data)), createdAt: data.createdAt };
      rows.set(String(data.id), row); return row;
    },
    findFirst: async ({ where }: { where: { feedbackFingerprint: string } }) =>
      [...rows.values()].find(row => row.feedbackFingerprint === where.feedbackFingerprint) ?? null,
    findMany: async ({ where }: { where: { paperProjectBridgeId: string } }) =>
      [...rows.values()].filter(row => row.paperProjectBridgeId === where.paperProjectBridgeId),
  } } as unknown as PrismaClient);
  let current = structuredClone(bridge.handoff);
  const sink = new RecordingRecheckSink();
  const service = () => new TopicSelectionV1cDownstreamFeedbackRecheckService({ repository: adapter(), controlPlane,
    paperProjectBridgeService: { getPaperProjectBridgeHandoff: async () => current }, recheckRiskMemoryService: sink });
  const input: TopicSelectionDownstreamTopicFeedbackCreateInput = { paper_project_bridge_id: current.paper_project_bridge_id,
    downstream_source_kind: 'manual', downstream_source_ref: topicSelectionV1cAcceptanceRef('review_comment', 'codec'),
    feedback_signal: 'no_recheck_needed', severity: 'info', summary: 'Only formatting.', feedback_payload: { recorded: true } };
  const first = await service().recordDownstreamTopicFeedback(input);
  assert.deepEqual(await service().recordDownstreamTopicFeedback(input), first);
  const row = rows.get(first.downstream_topic_feedback.downstream_topic_feedback_id)!;
  const payload = structuredClone(row.payload as Record<string, unknown>);
  row.payload = { ...payload, feedback_identity_version: 'unknown-version' };
  await assert.rejects(service().recordDownstreamTopicFeedback(input), /version|drift/);
  row.payload = { ...payload, feedback_payload: { recorded: 'changed' } };
  await assert.rejects(service().recordDownstreamTopicFeedback(input), /drift/);
  row.payload = payload;
  current = { ...current, working_copy_payload_hash: 'new-frozen-working-copy' };
  const next = await service().recordDownstreamTopicFeedback(input);
  assert.notEqual(next.downstream_topic_feedback.feedback_fingerprint, first.downstream_topic_feedback.feedback_fingerprint);
  assert.deepEqual(row.payload, payload);
  assert.equal(sink.calls.length, 0);
});

test('CLI feedback preserves exact source metadata at its original ref position', async t => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { TopicSelectionAgentOrchestratorService } = await import('./topic-selection-agent-orchestrator-service.js');
  const { TopicSelectionModelProfileRegistryService } = await import('./topic-selection-model-profile-registry-service.js');
  const home = mkdtempSync(join(tmpdir(), 'feedback-refs-')); t.after(() => rmSync(home, { recursive: true, force: true }));
  const { bridge, bridgeService, controlPlane } = await makeSubject();
  const source = makeSource(bridge.handoff);
  source.observed_blocker_refs = [{ ...source.downstream_source_ref, legacy_ref: { evidence_id: 'original-evidence' } }];
  const original = candidateOutput(bridge.handoff, source, { feedback_payload: {} });
  let output = { ...original, observed_blocker_refs: [source.downstream_source_ref] };
  let allowed: TopicSelectionFunctionalRef[] = [];
  const runner = fakeCodexCliRunner({ codex_home: home, model: 'gpt-6-astra', reasoning_effort: 'high' }, async ({ prompt }) => {
    allowed = JSON.parse(prompt.split('[user]\n')[1]!).context_packet.allowed_refs;
    return JSON.stringify(output);
  }); t.after(() => runner.shutdown());
  const modelProfileRegistry = new TopicSelectionModelProfileRegistryService();
  const runtime = new TopicSelectionV1cN6FeedbackNormalizationRuntimeService(controlPlane, { modelProfileRegistry,
    agentOrchestrator: new TopicSelectionAgentOrchestratorService({ controlPlane, modelProfileRegistry,
      codexCliRunner: runner, codexCliModelId: 'gpt-6-astra' }) });
  const sink = new RecordingRecheckSink();
  const service = new TopicSelectionV1cDownstreamFeedbackRecheckService({ controlPlane, feedbackRuntime: runtime,
    repository: new InMemoryTopicSelectionV1cDownstreamFeedbackRecheckRepository(), paperProjectBridgeService: bridgeService, recheckRiskMemoryService: sink });
  const input = { ...source, workflow_run_id: 'source-identity', node_attempt_id: 'wrong-position', execution_spec: { execution_mode: 'codex_cli' as const } };
  await assert.rejects(service.normalizeDownstreamTopicFeedback(input), /source|refs/i);
  assert.equal(sink.calls.length, 0);
  output = original;
  const result = await service.normalizeDownstreamTopicFeedback({ ...input, node_attempt_id: 'correct-position' });
  assert.ok(allowed.some(ref => canonicalHash(ref) === canonicalHash(source.observed_blocker_refs![0])));
  assert.deepEqual(result.downstream_topic_feedback.observed_blocker_refs, source.observed_blocker_refs);
  assert.deepEqual(sink.calls[0]!.payload!.observed_blocker_refs, source.observed_blocker_refs);
});

test('CLI feedback recovers model output, records once, and blocks ambiguous domain retries without upstream mutation', async t => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { TopicSelectionAgentOrchestratorService } = await import('./topic-selection-agent-orchestrator-service.js');
  const { createDefaultTopicSelectionModelProfileRegistry, TopicSelectionModelProfileRegistryService } = await import('./topic-selection-model-profile-registry-service.js');
  const home = mkdtempSync(join(tmpdir(), 'feedback-cli-')); t.after(() => rmSync(home, { recursive: true, force: true }));
  const { bridge, bridgeService, controlPlane } = await makeSubject();
  const source = makeSource(bridge.handoff);
  const output = candidateOutput(bridge.handoff, source, { feedback_payload: {} });
  const before = structuredClone(bridge.handoff);
  const registry = createDefaultTopicSelectionModelProfileRegistry();
  const profile = registry.profiles.find(row => row.profile_id === 'topic-selection.v1c.downstream-feedback-normalization.v1')!;
  assert.ok(profile.allowed_execution_modes.includes('codex_cli'));
  assert.deepEqual(profile.run_mode_eligibility.codex_cli, ['product']);
  const modelProfileRegistry = new TopicSelectionModelProfileRegistryService({ registry });
  let calls = 0;
  const runner = fakeCodexCliRunner({ codex_home: home, model: 'gpt-6-astra', reasoning_effort: 'high' }, async ({ prompt }) => {
    assert.ok(prompt.includes(bridge.handoff.working_copy_payload.problem_statement));
    assert.match(prompt, /Reviewer check invalidates/);
    calls += 1;
    return JSON.stringify(output);
  }); t.after(() => runner.shutdown());
  const agentOrchestrator = new TopicSelectionAgentOrchestratorService({ controlPlane, modelProfileRegistry, codexCliRunner: runner, codexCliModelId: 'gpt-6-astra' });
  const repository = new InMemoryTopicSelectionV1cDownstreamFeedbackRecheckRepository();
  const sink = new RecordingRecheckSink();
  const service = () => new TopicSelectionV1cDownstreamFeedbackRecheckService({ repository, paperProjectBridgeService: bridgeService,
    recheckRiskMemoryService: sink, controlPlane,
    feedbackRuntime: new TopicSelectionV1cN6FeedbackNormalizationRuntimeService(controlPlane, { agentOrchestrator, modelProfileRegistry }) });
  const input = { ...source, workflow_run_id: 'cli-feedback', node_attempt_id: 'normalize', execution_spec: { execution_mode: 'codex_cli' as const } };
  const record = controlPlane.recordArtifactRef.bind(controlPlane); let interrupt = true;
  controlPlane.recordArtifactRef = async value => {
    if (interrupt && value.stable_key?.startsWith('n6-cli-feedback-output:')) { interrupt = false; throw new Error('candidate output interruption'); }
    return record(value);
  };
  await assert.rejects(service().normalizeDownstreamTopicFeedback(input), /candidate output interruption/);
  assert.equal(calls, 1); assert.equal(sink.calls.length, 0);
  const result = await service().normalizeDownstreamTopicFeedback(input);
  assert.equal(result.classification.loopback_target, 'validated_need');
  assert.equal(sink.calls.length, 1); assert.equal(calls, 1);
  assert.deepEqual(await service().normalizeDownstreamTopicFeedback(input), result);
  assert.equal(sink.calls.length, 1); assert.equal(calls, 1);
  await assert.rejects(service().normalizeDownstreamTopicFeedback({ ...input, raw_feedback_text: 'Changed report' }), /changed|different|conflict|already|checksum/i);
  assert.equal(calls, 1);
  output.severity = 'warning';
  const changed = await service().normalizeDownstreamTopicFeedback({ ...input, node_attempt_id: 'new-severity' });
  assert.notEqual(changed.downstream_topic_feedback.downstream_topic_feedback_id, result.downstream_topic_feedback.downstream_topic_feedback_id);
  assert.equal(changed.downstream_topic_feedback.severity, 'warning');
  assert.deepEqual(await service().normalizeDownstreamTopicFeedback({ ...input, node_attempt_id: 'new-severity' }), changed);
  assert.equal(sink.calls.length, 2); assert.equal(calls, 2);
  output.summary += ' New observation.';
  repository.createFeedback = async () => { throw new Error('ambiguous feedback commit'); };
  const retry = { ...input, node_attempt_id: 'partial' };
  await assert.rejects(service().normalizeDownstreamTopicFeedback(retry), /ambiguous feedback commit/);
  assert.equal(sink.calls.length, 3); assert.equal(calls, 3);
  await assert.rejects(service().normalizeDownstreamTopicFeedback(retry), /running or interrupted/);
  assert.equal(sink.calls.length, 3); assert.equal(calls, 3);
  assert.deepEqual(await bridgeService.getPaperProjectBridgeHandoff(bridge.handoff.paper_project_bridge_id), before);
});
