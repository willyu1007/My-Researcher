import { Ajv } from 'ajv';
import { topicSelectionDownstreamTopicFeedbackCreateInputSchema } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-downstream-feedback-recheck-contracts';
import type { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import type { TopicSelectionV1cN6FeedbackNormalizationRuntimeService } from './topic-selection-v1c-n6-feedback-normalization-runtime-service.js';
import { TopicSelectionV1cN6FeedbackNormalizationAdmissionService, type TopicSelectionV1cN6FeedbackNormalizationSourceInput } from './topic-selection-v1c-n6-feedback-normalization-admission-service.js';
import { executeV1aCodexSubmission } from './topic-selection-v1a-codex-submission.js';
import { canonicalHash } from './topic-selection-v1b-harness-authority-hash.js';
import crypto from 'node:crypto';

import {
  TOPIC_SELECTION_ACTOR_TYPES,
  type TopicSelectionActorType,
  type TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type {
  TopicSelectionDecisionWorkQueueItemRecord,
  TopicSelectionImpactLevel,
  TopicSelectionRecheckEventRecord,
  TopicSelectionRecheckImpactRecord,
  TopicSelectionSeverity,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-recheck-risk-memory-contracts';
import type {
  TopicSelectionPaperProjectBridgeHandoff,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-paper-project-bridge-contracts';
import type {
  TopicSelectionDownstreamFeedbackImpactSummary,
  TopicSelectionDownstreamLoopbackCause,
  TopicSelectionDownstreamLoopbackTarget,
  TopicSelectionDownstreamRecheckRequest,
  TopicSelectionDownstreamTopicFeedbackCreateInput,
  TopicSelectionDownstreamTopicFeedbackRecord,
  TopicSelectionLoopbackClassification,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-downstream-feedback-recheck-contracts';
import {
  TOPIC_SELECTION_DOWNSTREAM_FEEDBACK_SOURCE_KINDS,
  TOPIC_SELECTION_DOWNSTREAM_LOOPBACK_CAUSES,
  computeDownstreamRecheckAdvisoryPriority,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1c-downstream-feedback-recheck-contracts';

import { AppError } from '../errors/app-error.js';
import type {
  TopicSelectionV1cDownstreamFeedbackRecheckRepository,
} from '../repositories/topic-selection-v1c-downstream-feedback-recheck.repository.js';
import {
  resolveTopicSelectionV1cDownstreamFeedbackPolicy,
} from './topic-selection-v1c-downstream-feedback-policy.js';

type IdFactory = (prefix: string) => string;

export type TopicSelectionPaperProjectBridgeHandoffProvider = {
  getPaperProjectBridgeHandoff(
    paperProjectBridgeId: string,
  ): Promise<TopicSelectionPaperProjectBridgeHandoff>;
};

export type TopicSelectionDownstreamRecheckSink = {
  recordDownstreamFeedback(input: {
    workspace_id?: string | null;
    title_card_id?: string | null;
    source_ref: TopicSelectionFunctionalRef;
    affected_ref: TopicSelectionFunctionalRef;
    feedback_type: string;
    reason_codes: string[];
    summary: string;
    impact_level?: TopicSelectionImpactLevel;
    severity?: TopicSelectionSeverity;
    required_actions?: string[];
    artifact_refs?: TopicSelectionFunctionalRef[];
    policy_version_id?: string | null;
    payload?: Record<string, unknown>;
    /** T-127 W-08: optional deterministic advisory ranking score for the queue item (record-only). */
    priority?: number | null;
  }): Promise<{
    event: TopicSelectionRecheckEventRecord | null;
    impact: TopicSelectionRecheckImpactRecord | null;
    queue_item: TopicSelectionDecisionWorkQueueItemRecord | null;
  }>;
};

export type TopicSelectionV1cDownstreamFeedbackRecheckResult = {
  downstream_topic_feedback: TopicSelectionDownstreamTopicFeedbackRecord;
  classification: TopicSelectionLoopbackClassification;
  recheck_request: TopicSelectionDownstreamRecheckRequest | null;
  impact_summary: TopicSelectionDownstreamFeedbackImpactSummary;
};

export type TopicSelectionV1cDownstreamRecheckProjection = {
  downstream_topic_feedback: TopicSelectionDownstreamTopicFeedbackRecord;
  recheck_request: TopicSelectionDownstreamRecheckRequest;
};

export type TopicSelectionV1cDownstreamFeedbackRecheckServiceOptions = {
  controlPlane: TopicSelectionControlPlaneService;
  feedbackRuntime?: TopicSelectionV1cN6FeedbackNormalizationRuntimeService;
  repository: TopicSelectionV1cDownstreamFeedbackRecheckRepository;
  paperProjectBridgeService: TopicSelectionPaperProjectBridgeHandoffProvider;
  recheckRiskMemoryService: TopicSelectionDownstreamRecheckSink;
  idFactory?: IdFactory;
  now?: () => string;
};

const TOPIC_SELECTION_SEVERITIES: readonly TopicSelectionSeverity[] = [
  'info',
  'warning',
  'blocking',
  'critical',
];
const TOPIC_SELECTION_ACTOR_TYPE_SET: readonly TopicSelectionActorType[] = [
  ...TOPIC_SELECTION_ACTOR_TYPES,
];

export type NormalizeDownstreamTopicFeedbackInput = TopicSelectionV1cN6FeedbackNormalizationSourceInput & {
  execution_spec: { execution_mode: 'codex_cli'; model_option_id?: null };
  workflow_run_id: string; node_attempt_id: string;
};
const sourceKeys = ['paper_project_bridge_id', 'workspace_id', 'downstream_source_kind', 'downstream_source_ref',
  'source_feedback_refs', 'observed_blocker_refs', 'artifact_refs', 'policy_version_id', 'created_by'];
export const topicSelectionCliFeedbackBodySchema = {
  type: 'object', additionalProperties: false,
  required: ['paper_project_bridge_id', 'downstream_source_kind', 'downstream_source_ref', 'raw_feedback_text', 'workflow_run_id', 'node_attempt_id', 'execution_spec'],
  properties: { ...Object.fromEntries(Object.entries(topicSelectionDownstreamTopicFeedbackCreateInputSchema.properties)
    .filter(([key]) => sourceKeys.includes(key))), raw_feedback_text: { type: 'string', minLength: 1 },
    workflow_run_id: { type: 'string', minLength: 1 }, node_attempt_id: { type: 'string', minLength: 1 },
    execution_spec: { type: 'object', additionalProperties: false, required: ['execution_mode'],
      properties: { execution_mode: { const: 'codex_cli' }, model_option_id: { type: 'null' } } } },
};
const validCliFeedback = new Ajv({ strict: false }).compile(topicSelectionCliFeedbackBodySchema);

export class TopicSelectionV1cDownstreamFeedbackRecheckService {
  private readonly repository: TopicSelectionV1cDownstreamFeedbackRecheckRepository;
  private readonly paperProjectBridgeService: TopicSelectionPaperProjectBridgeHandoffProvider;
  private readonly recheckRiskMemoryService: TopicSelectionDownstreamRecheckSink;
  private readonly idFactory: IdFactory;
  private readonly now: () => string;

  constructor(private readonly options: TopicSelectionV1cDownstreamFeedbackRecheckServiceOptions) {
    this.repository = options.repository;
    this.paperProjectBridgeService = options.paperProjectBridgeService;
    this.recheckRiskMemoryService = options.recheckRiskMemoryService;
    this.idFactory = options.idFactory ?? ((prefix) => `${prefix}_${crypto.randomUUID()}`);
    this.now = options.now ?? (() => new Date().toISOString());
  }

  async normalizeDownstreamTopicFeedback(input: NormalizeDownstreamTopicFeedbackInput) {
    input = structuredClone(input);
    if (!validCliFeedback(input) || !input.workflow_run_id.trim() || !input.node_attempt_id.trim()) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'CLI feedback requires raw source text and stable IDs without an external candidate.');
    }
    const { controlPlane, feedbackRuntime: runtime } = this.options;
    if (!controlPlane || !runtime) throw new AppError(500, 'INTERNAL_ERROR', 'CLI feedback runtime is not configured.');
    const { execution_spec: _executionSpec, workflow_run_id, node_attempt_id, ...source } = input;
    const handoff = await this.paperProjectBridgeService.getPaperProjectBridgeHandoff(input.paper_project_bridge_id);
    const runtimeIdentity = runtime.cliExecutionIdentity;
    const generated = await runtime.generateCandidate({ bridge_handoff: handoff, source, workflow_run_id, node_attempt_id,
      execution_mode: 'codex_cli', run_mode: 'product', policy_version: source.policy_version_id, created_by: 'system' });
    if (generated.status !== 'succeeded') throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'CLI feedback normalization did not succeed.',
      { blocker_codes: generated.invocation_result.blocker_codes });
    const admitted = new TopicSelectionV1cN6FeedbackNormalizationAdmissionService(runtime).admit({
      bridge_handoff: handoff, source, candidate_artifact: generated.candidate_artifact, candidate: generated.structured_output });
    if (!admitted.admitted) throw new AppError(422, 'GATE_CONSTRAINT_FAILED', admitted.blocker.message, { blocker_code: admitted.blocker.code });
    // Reuse the existing persistent submission guard for record-only domain effects. An ambiguous partial
    // recheck write stays blocked for inspection; completed calls replay their exact result without another write.
    const submissionInput = { ...input, title_card_id: handoff.bridge.title_card_id, handoff_hash: canonicalHash(handoff),
      runtime_hash: canonicalHash(runtimeIdentity), candidate_hash: canonicalHash(generated.structured_output) };
    return executeV1aCodexSubmission({ controlPlane, nodeId: 'topic-selection.v1c.downstream-feedback-recheck.v1', input: submissionInput,
      preflight: () => this.assertValidCreateInput(admitted.create_input), execute: async () => {
        const current = await this.paperProjectBridgeService.getPaperProjectBridgeHandoff(input.paper_project_bridge_id);
        if (canonicalHash(current) !== canonicalHash(handoff)) throw new AppError(409, 'VERSION_CONFLICT', 'Feedback bridge changed before recording.');
        const result = await this.recordDownstreamTopicFeedback({ ...admitted.create_input,
          feedback_payload: { raw_feedback_text: source.raw_feedback_text, cli_normalization: {
            candidate_artifact: generated.candidate_artifact, admission_identity_hash: admitted.admission_identity_hash } } });
        return { ...result, candidate_artifact: generated.candidate_artifact, admission_identity_hash: admitted.admission_identity_hash };
      } });
  }

  async recordDownstreamTopicFeedback(
    input: TopicSelectionDownstreamTopicFeedbackCreateInput,
  ): Promise<TopicSelectionV1cDownstreamFeedbackRecheckResult> {
    input = structuredClone(input);
    this.assertValidCreateInput(input);
    const bridgeHandoff = await this.paperProjectBridgeService.getPaperProjectBridgeHandoff(
      input.paper_project_bridge_id,
    );
    this.assertActiveBridgeHandoff(bridgeHandoff);
    this.assertWorkspace(input.workspace_id ?? null, bridgeHandoff);

    const now = this.now();
    const createdBy = input.created_by ?? 'system';
    const feedbackId = this.idFactory('downstream_topic_feedback');
    const feedbackRef = this.ref(
      'downstream_topic_feedback',
      feedbackId,
      bridgeHandoff.bridge.title_card_id,
      bridgeHandoff.bridge_payload_hash,
    );
    const bridgeRef = bridgeHandoff.paper_project_bridge_ref;
    const loopbackPolicy = resolveTopicSelectionV1cDownstreamFeedbackPolicy({
      feedback_signal: input.feedback_signal,
      bridge_handoff: bridgeHandoff,
    });
    const loopbackTarget = loopbackPolicy.loopback_target;
    const requiresRecheck = loopbackPolicy.requires_recheck;
    const affectedRef = loopbackPolicy.affected_ref;
    const requiredActions = this.resolveRequiredActions(input, requiresRecheck);
    const sourceRefs = this.uniqueRefs([
      bridgeRef,
      input.downstream_source_ref,
      ...(input.source_feedback_refs ?? []),
      bridgeHandoff.source_promotion_decision_ref,
      bridgeHandoff.promotion_commitment_profile_ref,
      bridgeHandoff.promotion_input_snapshot_ref,
      ...bridgeHandoff.source_refs,
    ]);
    const classification: TopicSelectionLoopbackClassification = {
      loopback_target: loopbackTarget,
      loopback_cause: input.feedback_signal,
      severity: input.severity,
      requires_recheck: requiresRecheck,
      affected_ref: affectedRef,
      affected_stage: loopbackPolicy.affected_stage,
      source_refs: sourceRefs,
      rationale: this.classificationRationale(input.feedback_signal, loopbackTarget),
      required_actions: requiredActions,
    };
    const intent = {
      workspace_id: bridgeHandoff.bridge.workspace_id ?? null, title_card_id: bridgeHandoff.bridge.title_card_id,
      paper_project_bridge_id: bridgeHandoff.paper_project_bridge_id, paper_project_bridge_ref: bridgeRef,
      source_promotion_decision_ref: bridgeHandoff.source_promotion_decision_ref,
      promotion_commitment_profile_ref: bridgeHandoff.promotion_commitment_profile_ref,
      promotion_input_snapshot_id: bridgeHandoff.promotion_input_snapshot_id,
      promotion_input_snapshot_ref: bridgeHandoff.promotion_input_snapshot_ref,
      promotion_input_snapshot_hash: bridgeHandoff.promotion_input_snapshot_hash,
      topic_package_id: bridgeHandoff.topic_package_id, package_version: bridgeHandoff.package_version,
      downstream_source_kind: input.downstream_source_kind, downstream_source_ref: input.downstream_source_ref,
      source_feedback_refs: input.source_feedback_refs ?? [], observed_blocker_refs: input.observed_blocker_refs ?? [],
      feedback_signal: input.feedback_signal, severity: input.severity, summary: input.summary.trim(),
      required_action: input.required_action?.trim() || null, classification, artifact_refs: input.artifact_refs ?? [],
      payload: { feedback_payload: input.feedback_payload ?? {}, bridge_payload_hash: bridgeHandoff.bridge_payload_hash,
        working_copy_payload_hash: bridgeHandoff.working_copy_payload_hash },
      policy_version_id: input.policy_version_id ?? null, created_by: createdBy,
    };
    const fingerprint = feedbackIdentity(intent);
    const existing = await this.repository.findFeedbackByFingerprint(fingerprint);
    if (existing) {
      if (existing.payload.feedback_identity_version !== FEEDBACK_IDENTITY_VERSION || feedbackIdentity(existing) !== fingerprint) {
        throw new AppError(409, 'VERSION_CONFLICT', 'Feedback identity version or recorded content drifted.');
      }
      return feedbackResult(existing);
    }
    // Old keys did not canonicalize optional ref metadata and can collide across facts.
    // Compare all original legacy rows within this bridge, without rewriting their keys.
    const history = await this.repository.listFeedbackByBridgeId(bridgeHandoff.paper_project_bridge_id);
    const legacy = history.find(row => feedbackIdentity(row) === fingerprint);
    if (legacy) {
      if (legacy.payload.feedback_identity_version != null) throw new AppError(409, 'VERSION_CONFLICT', 'Historical feedback identity version is invalid.');
      const originalKey = canonicalHash({ paper_project_bridge_id: legacy.paper_project_bridge_id,
        downstream_source_kind: legacy.downstream_source_kind, downstream_source_ref: legacy.downstream_source_ref,
        feedback_signal: legacy.feedback_signal, affected_ref: legacy.classification.affected_ref,
        summary: legacy.summary, required_actions: legacy.classification.required_actions });
      if (legacy.feedback_fingerprint !== originalKey) throw new AppError(409, 'VERSION_CONFLICT', 'Legacy feedback fingerprint is invalid.');
      return feedbackResult(legacy);
    }
    // Reuse the native persistent claim before any sink effect. Ambiguous partial writes require
    // inspection; an exact complete domain record above can recover a lost completion response.
    const submissionInput = { workspace_id: intent.workspace_id, title_card_id: intent.title_card_id,
      workflow_run_id: `downstream-feedback:${intent.paper_project_bridge_id}`, node_attempt_id: fingerprint,
      feedback_identity_version: FEEDBACK_IDENTITY_VERSION, feedback_fingerprint: fingerprint };
    return executeV1aCodexSubmission({ controlPlane: this.options.controlPlane,
      nodeId: 'topic-selection.v1c.downstream-feedback-record.v2', input: submissionInput,
      preflight: () => {}, execute: async () => {
        const impactLevel = this.impactLevelFor(input.severity, requiresRecheck);
        // T-127 W-08: deterministic recheck advisory ranking (record-only) — computed ONLY when a recheck is
        // required; it ranks recheck candidates for a human operator to read, it never routes a loopback or
        // mutates forward state (T-108 forward-only preserved).
        const advisory = requiresRecheck
          ? computeDownstreamRecheckAdvisoryPriority(input.severity, impactLevel, input.feedback_signal)
          : null;
        let recheckRequest: TopicSelectionDownstreamRecheckRequest | null = null;
        let recheckEventRef: TopicSelectionFunctionalRef | null = null;
        let recheckImpactRef: TopicSelectionFunctionalRef | null = null;
        let queueItemRef: TopicSelectionFunctionalRef | null = null;

        if (requiresRecheck) {
          recheckRequest = {
            downstream_recheck_request_id: this.idFactory('downstream_recheck_request'),
            feedback_ref: feedbackRef,
            loopback_target: loopbackTarget,
            loopback_cause: input.feedback_signal,
            affected_ref: affectedRef,
            required_actions: requiredActions,
            reason_codes: [input.feedback_signal],
            source_refs: sourceRefs,
            created_at: now,
          };
          const recheck = await this.recheckRiskMemoryService.recordDownstreamFeedback({
            workspace_id: bridgeHandoff.bridge.workspace_id ?? null,
            title_card_id: bridgeHandoff.bridge.title_card_id,
            source_ref: feedbackRef,
            affected_ref: affectedRef,
            feedback_type: `${input.downstream_source_kind}:${input.feedback_signal}`,
            reason_codes: [input.feedback_signal],
            summary: input.summary.trim(),
            impact_level: impactLevel,
            severity: input.severity,
            required_actions: requiredActions,
            artifact_refs: input.artifact_refs ?? [],
            policy_version_id: input.policy_version_id ?? null,
            // W-08: thread the deterministic advisory score onto the queue item (replaces the prior binary
            // 100/85 default for W-08-emitted rechecks; absent -> the sink keeps the binary default).
            priority: advisory?.advisory_priority ?? null,
            payload: {
              downstream_source_kind: input.downstream_source_kind,
              downstream_source_ref: input.downstream_source_ref,
              paper_project_bridge_ref: bridgeRef,
              source_feedback_refs: input.source_feedback_refs ?? [],
              observed_blocker_refs: input.observed_blocker_refs ?? [],
              classification,
              feedback_payload: input.feedback_payload ?? {},
            },
          });
          recheckEventRef = recheck.event
            ? this.ref('recheck_event', recheck.event.recheck_event_id, recheck.event.title_card_id ?? null)
            : null;
          recheckImpactRef = recheck.impact
            ? this.ref('recheck_impact', recheck.impact.recheck_impact_id, recheck.impact.title_card_id ?? null)
            : null;
          queueItemRef = recheck.queue_item
            ? this.ref(
              'decision_work_queue_item',
              recheck.queue_item.decision_work_queue_item_id,
              recheck.queue_item.title_card_id ?? null,
            )
            : null;
        }

        const impactSummary: TopicSelectionDownstreamFeedbackImpactSummary = {
          impact_level: impactLevel,
          severity: input.severity,
          loopback_target: loopbackTarget,
          loopback_cause: input.feedback_signal,
          requires_recheck: requiresRecheck,
          affected_ref: affectedRef,
          recheck_event_ref: recheckEventRef,
          recheck_impact_ref: recheckImpactRef,
          decision_work_queue_item_ref: queueItemRef,
          summary: requiresRecheck
            ? `Downstream feedback requires ${loopbackTarget} recheck.`
            : 'Downstream feedback recorded with no upstream recheck required.',
          // W-08: the same deterministic score, mirrored here so the read projection ranks without re-deriving.
          advisory_priority: advisory?.advisory_priority ?? null,
          advisory_rank_reason: advisory?.advisory_rank_reason ?? null,
        };
        const record: TopicSelectionDownstreamTopicFeedbackRecord = {
          ...intent, downstream_topic_feedback_id: feedbackId, feedback_fingerprint: fingerprint,
          recheck_request: recheckRequest, impact_summary: impactSummary,
          recheck_event_ref: recheckEventRef, recheck_impact_ref: recheckImpactRef, decision_work_queue_item_ref: queueItemRef,
          payload: { ...intent.payload, feedback_identity_version: FEEDBACK_IDENTITY_VERSION }, created_at: now,
        };
        const created = await this.repository.createFeedback(record);
        return feedbackResult(created);
      } });
  }

  async getDownstreamTopicFeedback(
    downstreamTopicFeedbackId: string,
  ): Promise<TopicSelectionDownstreamTopicFeedbackRecord> {
    const record = await this.repository.findFeedbackById(downstreamTopicFeedbackId);
    if (!record) {
      throw new AppError(
        404,
        'NOT_FOUND',
        `DownstreamTopicFeedback ${downstreamTopicFeedbackId} not found.`,
      );
    }
    return record;
  }

  async listDownstreamTopicFeedbackByBridge(
    paperProjectBridgeId: string,
  ): Promise<TopicSelectionDownstreamTopicFeedbackRecord[]> {
    return this.repository.listFeedbackByBridgeId(paperProjectBridgeId);
  }

  /**
   * T-127 W-08: the scoped, RANKED, record-only recheck-advisory read projection. Returns the bridge's
   * feedback records that require a recheck, ordered by advisory_priority (desc) then created_at (asc) as a
   * stable tie-break. Pure read — no writes, no loopback routing, no forward-state mutation (T-108 preserved).
   * This is the v1c-scoped surface the global, unsorted risk-memory queue does not provide.
   */
  async listDownstreamRecheckAdvisoriesByBridge(
    paperProjectBridgeId: string,
  ): Promise<TopicSelectionDownstreamTopicFeedbackRecord[]> {
    const records = await this.listDownstreamTopicFeedbackByBridge(paperProjectBridgeId);
    return records
      .filter((record) => record.impact_summary.requires_recheck)
      .sort((left, right) => {
        const leftPriority = left.impact_summary.advisory_priority ?? 0;
        const rightPriority = right.impact_summary.advisory_priority ?? 0;
        if (rightPriority !== leftPriority) {
          return rightPriority - leftPriority; // higher advisory_priority first
        }
        if (left.created_at === right.created_at) {
          return 0;
        }
        return left.created_at < right.created_at ? -1 : 1; // stable tie-break: older first
      });
  }

  async getDownstreamRecheckRequestByFeedback(
    downstreamTopicFeedbackId: string,
  ): Promise<TopicSelectionV1cDownstreamRecheckProjection> {
    const record = await this.getDownstreamTopicFeedback(downstreamTopicFeedbackId);
    if (!record.recheck_request) {
      throw new AppError(
        404,
        'NOT_FOUND',
        `DownstreamTopicFeedback ${downstreamTopicFeedbackId} has no downstream recheck request.`,
      );
    }
    return {
      downstream_topic_feedback: record,
      recheck_request: record.recheck_request,
    };
  }

  async getDownstreamRecheckRequest(
    downstreamRecheckRequestId: string,
  ): Promise<TopicSelectionV1cDownstreamRecheckProjection> {
    const record = await this.repository.findFeedbackByRecheckRequestId(downstreamRecheckRequestId);
    if (!record?.recheck_request) {
      throw new AppError(
        404,
        'NOT_FOUND',
        `DownstreamRecheckRequest ${downstreamRecheckRequestId} not found.`,
      );
    }
    return {
      downstream_topic_feedback: record,
      recheck_request: record.recheck_request,
    };
  }

  private assertValidCreateInput(
    input: TopicSelectionDownstreamTopicFeedbackCreateInput,
  ): void {
    if (!this.hasText(input.paper_project_bridge_id)) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'Downstream feedback requires paper_project_bridge_id.');
    }
    if (input.workspace_id !== undefined && input.workspace_id !== null && !this.hasText(input.workspace_id)) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'workspace_id must be non-empty when provided.');
    }
    if (!TOPIC_SELECTION_DOWNSTREAM_FEEDBACK_SOURCE_KINDS.includes(input.downstream_source_kind)) {
      throw new AppError(400, 'INVALID_PAYLOAD', `Unsupported downstream source kind: ${input.downstream_source_kind}.`);
    }
    if (!TOPIC_SELECTION_DOWNSTREAM_LOOPBACK_CAUSES.includes(input.feedback_signal)) {
      throw new AppError(400, 'INVALID_PAYLOAD', `Unsupported downstream feedback signal: ${input.feedback_signal}.`);
    }
    if (!TOPIC_SELECTION_SEVERITIES.includes(input.severity)) {
      throw new AppError(400, 'INVALID_PAYLOAD', `Unsupported downstream feedback severity: ${input.severity}.`);
    }
    if (input.created_by !== undefined && !TOPIC_SELECTION_ACTOR_TYPE_SET.includes(input.created_by)) {
      throw new AppError(400, 'INVALID_PAYLOAD', `Unsupported downstream feedback actor: ${input.created_by}.`);
    }
    if (!this.hasText(input.summary)) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'Downstream feedback requires a summary.');
    }
    this.assertRef(input.downstream_source_ref, 'downstream_source_ref');
    for (const sourceRef of input.source_feedback_refs ?? []) {
      this.assertRef(sourceRef, 'source_feedback_refs');
    }
    for (const blockerRef of input.observed_blocker_refs ?? []) {
      this.assertRef(blockerRef, 'observed_blocker_refs');
    }
    for (const artifactRef of input.artifact_refs ?? []) {
      this.assertRef(artifactRef, 'artifact_refs');
    }
  }

  private assertActiveBridgeHandoff(
    bridgeHandoff: TopicSelectionPaperProjectBridgeHandoff,
  ): void {
    if (
      bridgeHandoff.bridge_status !== 'active'
      || bridgeHandoff.bridge.bridge_status !== 'active'
      || bridgeHandoff.paper_project_bridge_id !== bridgeHandoff.bridge.paper_project_bridge_id
    ) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        `PaperProjectBridge ${bridgeHandoff.paper_project_bridge_id} is not an active downstream feedback source.`,
      );
    }
  }

  private assertWorkspace(
    requestedWorkspaceId: string | null,
    bridgeHandoff: TopicSelectionPaperProjectBridgeHandoff,
  ): void {
    const bridgeWorkspaceId = bridgeHandoff.bridge.workspace_id ?? null;
    if (requestedWorkspaceId && requestedWorkspaceId !== bridgeWorkspaceId) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        `PaperProjectBridge workspace mismatch: requested ${requestedWorkspaceId}, bridge ${bridgeWorkspaceId}.`,
      );
    }
    if (requestedWorkspaceId && !bridgeWorkspaceId) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        `PaperProjectBridge workspace mismatch: requested ${requestedWorkspaceId}, bridge has no workspace_id.`,
      );
    }
  }

  private resolveRequiredActions(
    input: TopicSelectionDownstreamTopicFeedbackCreateInput,
    requiresRecheck: boolean,
  ): string[] {
    const requiredAction = input.required_action?.trim() ?? '';
    if (requiresRecheck && !requiredAction) {
      throw new AppError(
        400,
        'INVALID_PAYLOAD',
        `Downstream feedback ${input.feedback_signal} requires a non-empty required_action.`,
      );
    }
    return requiredAction ? [requiredAction] : [];
  }

  private classificationRationale(
    cause: TopicSelectionDownstreamLoopbackCause,
    target: TopicSelectionDownstreamLoopbackTarget,
  ): string {
    return cause === 'no_recheck_needed'
      ? 'Feedback is recorded for replay and lineage without opening an upstream recheck.'
      : `Feedback signal ${cause} deterministically routes to ${target}.`;
  }

  private impactLevelFor(
    severity: TopicSelectionSeverity,
    requiresRecheck: boolean,
  ): TopicSelectionImpactLevel {
    if (!requiresRecheck) {
      return 'no_impact';
    }
    if (severity === 'critical') {
      return 'invalidated';
    }
    if (severity === 'warning') {
      return 'stale';
    }
    return 'recheck_required';
  }

  private assertRef(ref: TopicSelectionFunctionalRef | undefined, label: string): void {
    if (!ref || !this.hasText(ref.ref_type) || !this.hasText(ref.ref_id)) {
      throw new AppError(400, 'INVALID_PAYLOAD', `${label} must be a valid functional ref.`);
    }
  }

  private uniqueRefs(refs: TopicSelectionFunctionalRef[]): TopicSelectionFunctionalRef[] {
    const seen = new Set<string>();
    const result: TopicSelectionFunctionalRef[] = [];
    for (const ref of refs) {
      if (!ref || !this.hasText(ref.ref_type) || !this.hasText(ref.ref_id)) {
        continue;
      }
      const key = `${ref.ref_type}:${ref.ref_id}:${ref.version_id ?? ''}`;
      if (!seen.has(key)) {
        seen.add(key);
        result.push(ref);
      }
    }
    return result;
  }

  private ref(
    refType: string,
    refId: string,
    titleCardId?: string | null,
    versionId?: string | null,
  ): TopicSelectionFunctionalRef {
    return {
      ref_type: refType,
      ref_id: refId,
      title_card_id: titleCardId ?? null,
      version_id: versionId ?? null,
    };
  }

  private hasText(value: unknown): value is string {
    return typeof value === 'string' && value.trim().length > 0;
  }
}

const FEEDBACK_IDENTITY_VERSION = 'topic-selection-downstream-feedback-identity@v2';
type FeedbackIntent = Omit<TopicSelectionDownstreamTopicFeedbackRecord, 'downstream_topic_feedback_id' | 'feedback_fingerprint'
  | 'recheck_request' | 'impact_summary' | 'recheck_event_ref' | 'recheck_impact_ref' | 'decision_work_queue_item_ref' | 'created_at'>;

/** Object keys are canonical; arrays retain recorded order. Optional ref metadata has one null form. */
function feedbackIdentity(record: FeedbackIntent): string {
  const ref = (value: TopicSelectionFunctionalRef) => ({ ref_type: value.ref_type, ref_id: value.ref_id,
    version_id: value.version_id ?? null, title_card_id: value.title_card_id ?? null, legacy_ref: value.legacy_ref ?? null });
  return canonicalHash({ schema_version: FEEDBACK_IDENTITY_VERSION,
    workspace_id: record.workspace_id ?? null, title_card_id: record.title_card_id ?? null,
    paper_project_bridge_id: record.paper_project_bridge_id, paper_project_bridge_ref: ref(record.paper_project_bridge_ref),
    source_promotion_decision_ref: ref(record.source_promotion_decision_ref), promotion_commitment_profile_ref: ref(record.promotion_commitment_profile_ref),
    promotion_input_snapshot_id: record.promotion_input_snapshot_id, promotion_input_snapshot_ref: ref(record.promotion_input_snapshot_ref),
    promotion_input_snapshot_hash: record.promotion_input_snapshot_hash, topic_package_id: record.topic_package_id, package_version: record.package_version,
    downstream_source_kind: record.downstream_source_kind, downstream_source_ref: ref(record.downstream_source_ref),
    source_feedback_refs: record.source_feedback_refs.map(ref), observed_blocker_refs: record.observed_blocker_refs.map(ref),
    artifact_refs: record.artifact_refs.map(ref), feedback_signal: record.feedback_signal, severity: record.severity,
    summary: record.summary, required_action: record.required_action ?? null, policy_version_id: record.policy_version_id ?? null, created_by: record.created_by,
    classification: { loopback_target: record.classification.loopback_target, requires_recheck: record.classification.requires_recheck,
      affected_ref: ref(record.classification.affected_ref), affected_stage: record.classification.affected_stage,
      source_refs: record.classification.source_refs.map(ref), required_actions: record.classification.required_actions },
    feedback_payload: record.payload.feedback_payload ?? {}, bridge_payload_hash: record.payload.bridge_payload_hash,
    working_copy_payload_hash: record.payload.working_copy_payload_hash });
}

function feedbackResult(record: TopicSelectionDownstreamTopicFeedbackRecord): TopicSelectionV1cDownstreamFeedbackRecheckResult {
  return { downstream_topic_feedback: record, classification: record.classification,
    recheck_request: record.recheck_request ?? null, impact_summary: record.impact_summary };
}
