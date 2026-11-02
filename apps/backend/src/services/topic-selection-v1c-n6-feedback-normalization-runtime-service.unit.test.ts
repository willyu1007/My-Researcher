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
  output.summary += ' New observation.';
  repository.createFeedback = async () => { throw new Error('ambiguous feedback commit'); };
  const retry = { ...input, node_attempt_id: 'partial' };
  await assert.rejects(service().normalizeDownstreamTopicFeedback(retry), /ambiguous feedback commit/);
  assert.equal(sink.calls.length, 2); assert.equal(calls, 2);
  await assert.rejects(service().normalizeDownstreamTopicFeedback(retry), /running or interrupted/);
  assert.equal(sink.calls.length, 2); assert.equal(calls, 2);
  assert.deepEqual(await bridgeService.getPaperProjectBridgeHandoff(bridge.handoff.paper_project_bridge_id), before);
});
