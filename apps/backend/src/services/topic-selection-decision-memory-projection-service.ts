import { Ajv } from 'ajv';
import type { TopicSelectionV1bWorkflowHarnessRunRequest } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-workflow-harness-contracts';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import {
  TOPIC_SELECTION_DECISION_MEMORY_PACKET_SCHEMA_VERSION,
  type TopicSelectionDecisionMemoryPacket,
  type TopicSelectionDecisionMemoryPacketEntry,
  TOPIC_SELECTION_DECISION_MEMORY_PACKET_V2, topicSelectionDecisionMemoryPacketV2Schema,
  type TopicSelectionDecisionMemoryPacketV2, type TopicSelectionDecisionMemorySourceView,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-decision-memory-packet-contracts';
import type {
  TopicSelectionNeedCandidateRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-need-validation-contracts';

import { AppError } from '../errors/app-error.js';
import {
  sha256Text,
  stableStringify,
} from './literature-content-processing-utils.js';
import type { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import type {
  TopicSelectionNeedValidationRepository,
} from '../repositories/topic-selection-need-validation.repository.js';
import type {
  TopicSelectionRecheckRiskMemoryRepository,
} from '../repositories/topic-selection-recheck-risk-memory.repository.js';
import type {
  TopicSelectionV1bTopicQuestionRepository,
} from '../repositories/topic-selection-v1b-topic-question.repository.js';
import type {
  TopicSelectionV1bValueAssessmentRepository,
} from '../repositories/topic-selection-v1b-value-assessment.repository.js';

// Decision Memory projection (T-123 Phase 4.1).
//
// Aggregates existing authority objects and freezes v2 context in diagnostic ArtifactRefs.
// It never writes decision authority. Legacy v1 remains diagnostic/history readback only;
// N6/N8 consume memory as non-authority context and deterministic warning material.
// Matching is exact-key (normalized text); semantic similarity is out of scope.

export const TOPIC_SELECTION_DECISION_MEMORY_DEFAULT_MAX_ENTRIES = 24;

const NEGATIVE_CANDIDATE_DECISION_STATUSES = new Set(['rejected', 'parked', 'merged']);

export type TopicSelectionDecisionMemoryProjectionDeps = {
  recheckRiskMemoryRepository: Pick<
    TopicSelectionRecheckRiskMemoryRepository,
    | 'listAcceptedRisksByTitleCardId'
    | 'listDecisionMemoryEntriesByTitleCardId'
    | 'listCandidateDecisionMemoriesByTitleCardId'
  >;
  needValidationRepository: Pick<
    TopicSelectionNeedValidationRepository,
    'listNeedCandidatesByTitleCardId' | 'listAdjudicationResultsByTitleCardId'
  >;
  valueAssessmentRepository: Pick<
    TopicSelectionV1bValueAssessmentRepository,
    'listDispositionDecisionsByTitleCardId' | 'findAssessmentById' | 'findInputSnapshotById' | 'findReasoningMemoById'
  >;
  topicQuestionRepository: Pick<
    TopicSelectionV1bTopicQuestionRepository,
    'listCandidateSetsByTitleCardId' | 'listCandidatesByCandidateSetId'
  >;
  controlPlaneService?: Pick<TopicSelectionControlPlaneService, 'recordArtifactRef' | 'getArtifactRefByStableKey' | 'getArtifactRef'>;
};

export type BuildTopicSelectionDecisionMemoryPacketInput = {
  title_card_id: string;
  max_entries?: number;
  workspace_id?: string | null;
};

/**
 * Exact-match dedup key: lowercase, letters/digits only, single-space collapsed.
 * Shared by the projection (entry keys) and the v1b N6 deterministic gate warning.
 */
export function normalizeDecisionMemoryTextKey(value: string): string | null {
  const normalized = value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return normalized.length > 0 ? normalized : null;
}

export class TopicSelectionDecisionMemoryProjectionService {
  constructor(private readonly deps: TopicSelectionDecisionMemoryProjectionDeps) {}

  async buildPacket(
    input: BuildTopicSelectionDecisionMemoryPacketInput,
  ): Promise<TopicSelectionDecisionMemoryPacket> {
    return this.project(input);
  }

  private async project(input: BuildTopicSelectionDecisionMemoryPacketInput,
    sourceViews?: Map<string, TopicSelectionDecisionMemorySourceView>): Promise<TopicSelectionDecisionMemoryPacket> {
    const titleCardId = input.title_card_id;
    const maxEntries = input.max_entries ?? TOPIC_SELECTION_DECISION_MEMORY_DEFAULT_MAX_ENTRIES;
    if (sourceViews && (!Number.isInteger(maxEntries) || maxEntries < 1 || maxEntries > 24)) memoryInvalid('Memory entry limit must be an integer from 1 to 24.');
    const text = (value: string) => sourceViews ? value : this.clip(value);

    const [needCandidates, adjudications, dispositions, acceptedRisks, memoryEntries, candidateMemories] =
      await Promise.all([
        this.deps.needValidationRepository.listNeedCandidatesByTitleCardId(titleCardId),
        this.deps.needValidationRepository.listAdjudicationResultsByTitleCardId(titleCardId),
        this.deps.valueAssessmentRepository.listDispositionDecisionsByTitleCardId(titleCardId),
        this.deps.recheckRiskMemoryRepository.listAcceptedRisksByTitleCardId(titleCardId),
        this.deps.recheckRiskMemoryRepository.listDecisionMemoryEntriesByTitleCardId(titleCardId),
        this.deps.recheckRiskMemoryRepository.listCandidateDecisionMemoriesByTitleCardId(titleCardId),
      ]);

    const candidateById = new Map<string, TopicSelectionNeedCandidateRecord>(
      needCandidates.map((candidate) => [candidate.need_candidate_id, candidate]),
    );
    const latestAdjudicationByCandidate = new Map<string, (typeof adjudications)[number]>();
    for (const adjudication of adjudications) {
      const existing = latestAdjudicationByCandidate.get(adjudication.need_candidate_id);
      if (!existing || adjudication.created_at > existing.created_at
        || (sourceViews && adjudication.created_at === existing.created_at && adjudication.adjudication_result_id.localeCompare(existing.adjudication_result_id) > 0)) {
        latestAdjudicationByCandidate.set(adjudication.need_candidate_id, adjudication);
      }
    }

    const entries: TopicSelectionDecisionMemoryPacketEntry[] = [];
    const add = (entry: TopicSelectionDecisionMemoryPacketEntry, sources: Record<string, unknown>,
      view: Partial<TopicSelectionDecisionMemorySourceView> = {}) => {
      if (sourceViews) {
        for (const source of Object.values(sources)) {
          if (!source || typeof source !== 'object') continue;
          const row = source as { title_card_id?: string | null; workspace_id?: string | null };
          if ((row.title_card_id != null && row.title_card_id !== titleCardId)
            || (input.workspace_id != null && row.workspace_id != null && row.workspace_id !== input.workspace_id)) memoryInvalid('Memory source scope differs from the request.');
        }
        sourceViews.set(entryKey(entry), { target_scope_ref: null, applicability_scope: null,
          effect_policy: null, expires_at: null, recheck_condition: null, reopening_conditions: null,
          source_details: {}, ...view, source_hashes: Object.fromEntries(Object.entries(sources)
            .filter(([, value]) => value != null).map(([key, value]) => [key, hash(value)])) });
      }
      entries.push(entry);
    };

    // S1 — rejected / parked / merged need candidates (+ adjudication rationale).
    for (const candidate of needCandidates) {
      if (!NEGATIVE_CANDIDATE_DECISION_STATUSES.has(candidate.decision_status)) {
        continue;
      }
      const adjudication = latestAdjudicationByCandidate.get(candidate.need_candidate_id) ?? null;
      add({
        source_type: candidate.decision_status === 'rejected'
          ? 'rejected_need_candidate'
          : candidate.decision_status === 'parked'
            ? 'parked_need_candidate'
            : 'merged_need_candidate',
        source_ref: this.ref('need_candidate', candidate.need_candidate_id, titleCardId),
        title_card_id: titleCardId,
        summary: text(candidate.candidate_need),
        reason: text(
          adjudication
            ? [adjudication.rationale, adjudication.rejected_reason].filter(Boolean).join(' | ')
            : candidate.unmet_need_statement,
        ),
        decision_kind: candidate.decision_status,
        severity: null,
        status: candidate.decision_status,
        created_at: adjudication?.created_at ?? candidate.created_at,
        normalized_text_key: normalizeDecisionMemoryTextKey(candidate.candidate_need),
        related_refs: adjudication
          ? [this.ref('adjudication_result', adjudication.adjudication_result_id, titleCardId)]
          : [],
      }, { need_candidate: candidate, adjudication }, { target_scope_ref: this.ref('need_candidate', candidate.need_candidate_id, titleCardId),
        source_details: { unmet_need_statement: candidate.unmet_need_statement, adjudication: adjudication ?? null } });
    }

    // S2 — non-advance value dispositions (negative memory for N8).
    for (const disposition of dispositions) {
      if (disposition.decision === 'advance_to_package') {
        continue;
      }
      add({
        source_type: 'non_advance_value_disposition',
        source_ref: this.ref('value_disposition_decision', disposition.value_disposition_decision_id, titleCardId),
        title_card_id: titleCardId,
        summary: text(
          `value disposition "${disposition.decision}" for topic question contract ${disposition.topic_question_contract_id}`,
        ),
        reason: text(disposition.decision_rationale),
        decision_kind: disposition.decision,
        severity: null,
        status: disposition.status,
        created_at: disposition.created_at,
        normalized_text_key: null,
        related_refs: [
          this.ref('topic_question_contract', disposition.topic_question_contract_id, titleCardId),
          ...(sourceViews ? disposition.blocker_refs : disposition.blocker_refs.slice(0, 3)),
          ...(sourceViews ? disposition.accepted_risk_refs : disposition.accepted_risk_refs.slice(0, 3)),
        ],
      }, { disposition }, { target_scope_ref: this.ref('topic_question_contract', disposition.topic_question_contract_id, titleCardId) });
    }

    // S3 — accepted risks.
    for (const risk of acceptedRisks) {
      add({
        source_type: 'accepted_risk',
        source_ref: this.ref('accepted_risk', risk.accepted_risk_id, titleCardId),
        title_card_id: titleCardId,
        summary: text(`accepted risk (${risk.risk_type}) on ${risk.target_ref.ref_type}/${risk.target_ref.ref_id}`),
        reason: text(risk.rationale),
        decision_kind: 'risk_acceptance',
        severity: risk.severity,
        status: risk.status,
        created_at: risk.created_at,
        normalized_text_key: null,
        related_refs: [risk.target_ref],
      }, { accepted_risk: risk }, { target_scope_ref: risk.target_ref,
        expires_at: risk.expires_at ?? null, recheck_condition: risk.recheck_condition ?? null,
        source_details: { scope_refs: risk.scope_refs, risk_type: risk.risk_type } });
    }

    // S4 — decision memory entries (+ candidate links resolved to candidate text).
    const memoryEntryRefIds = new Set(memoryEntries.map((entry) => entry.decision_memory_entry_id));
    for (const entry of memoryEntries) {
      add({
        source_type: 'decision_memory_entry',
        source_ref: this.ref('decision_memory_entry', entry.decision_memory_entry_id, titleCardId),
        title_card_id: titleCardId,
        summary: text(entry.rationale),
        reason: text(entry.rationale),
        decision_kind: `memory_${entry.memory_type}`,
        severity: entry.severity,
        status: entry.status,
        created_at: entry.created_at,
        normalized_text_key: null,
        related_refs: [entry.source_ref],
      }, { decision_memory_entry: entry }, { target_scope_ref: entry.target_scope_ref ?? null,
        applicability_scope: entry.applicability_scope, effect_policy: entry.effect_policy,
        expires_at: entry.expires_at ?? null, recheck_condition: entry.recheck_condition ?? null,
        reopening_conditions: Array.isArray(entry.payload.reopening_conditions)
          && entry.payload.reopening_conditions.every(item => typeof item === 'string') ? entry.payload.reopening_conditions : null,
        source_details: { source_stage: entry.source_stage, payload: entry.payload } });
    }
    for (const link of candidateMemories) {
      if (memoryEntryRefIds.has(link.decision_memory_entry_ref.ref_id)) {
        continue; // already represented by its memory entry
      }
      const candidate = candidateById.get(link.need_candidate_ref.ref_id) ?? null;
      add({
        source_type: 'decision_memory_entry',
        source_ref: this.ref('candidate_decision_memory', link.candidate_decision_memory_id, titleCardId),
        title_card_id: titleCardId,
        summary: text(candidate ? candidate.candidate_need : `candidate memory ${link.candidate_decision_memory_id}`),
        reason: text(link.reason_codes.join(', ') || 'candidate decision memory'),
        decision_kind: 'memory_candidate_link',
        severity: null,
        status: link.status,
        created_at: link.created_at,
        normalized_text_key: candidate ? normalizeDecisionMemoryTextKey(candidate.candidate_need) : null,
        related_refs: [link.decision_memory_entry_ref, link.need_candidate_ref],
      }, { candidate_memory: link, need_candidate: candidate }, { target_scope_ref: link.need_candidate_ref,
        source_details: { reason_codes: link.reason_codes } });
    }

    // S5 — previously generated topic-question candidates (dedup material for v1b N6).
    // Batch the per-set candidate loads (was O(S) sequential awaits). Promise.all preserves array
    // order, so the set + candidate iteration order is unchanged — the packet stays byte-identical
    // (it is part of the N6/N8 frozen-input lineage; order feeds the stable created_at sort below).
    const candidateSets = await this.deps.topicQuestionRepository.listCandidateSetsByTitleCardId(titleCardId);
    const priorCandidatesBySet = await Promise.all(
      candidateSets.map((set) => this.deps.topicQuestionRepository.listCandidatesByCandidateSetId(
        set.topic_question_candidate_set_id,
      )),
    );
    for (const [setIndex, set] of candidateSets.entries()) {
      for (const prior of priorCandidatesBySet[setIndex]!) {
        const portfolio = set.admission_readiness.portfolio_disposition;
        const items = isObject(portfolio) && Array.isArray(portfolio.candidate_dispositions) ? portfolio.candidate_dispositions : [];
        const disposition = items.find(item => isObject(item) && item.candidate_key === prior.candidate_key);
        const candidateDisposition = isObject(disposition) ? disposition : null;
        add({
          source_type: 'prior_topic_question_candidate',
          source_ref: this.ref('topic_question_candidate', prior.topic_question_candidate_id, titleCardId),
          title_card_id: titleCardId,
          summary: text(prior.main_question),
          reason: text(`previously generated in candidate set ${set.topic_question_candidate_set_id} (status: ${prior.status})`),
          decision_kind: 'prior_generation',
          severity: null,
          status: prior.status,
          created_at: prior.created_at,
          normalized_text_key: normalizeDecisionMemoryTextKey(prior.main_question),
          related_refs: [this.ref('topic_question_candidate_set', set.topic_question_candidate_set_id, titleCardId)],
        }, { prior_candidate: prior, candidate_set: set }, { target_scope_ref: this.ref('topic_question_candidate', prior.topic_question_candidate_id, titleCardId),
          reopening_conditions: stringsOrNull(candidateDisposition?.reopening_conditions),
          source_details: { expected_claim: prior.expected_claim, fallback_claim: prior.fallback_claim,
            max_claim_strength: prior.max_claim_strength, boundary_check: prior.boundary_check_payload,
            blockers: prior.blockers, objections: prior.objections, falsification_conditions: prior.falsification_conditions_payload,
            portfolio_disposition: candidateDisposition } });
      }
    }

    entries.sort((left, right) => right.created_at.localeCompare(left.created_at)
      || (sourceViews ? `${left.source_type}:${left.source_ref.ref_id}`.localeCompare(`${right.source_type}:${right.source_ref.ref_id}`) : 0));
    const entryCountsBySource: Record<string, number> = {};
    for (const entry of entries) {
      entryCountsBySource[entry.source_type] = (entryCountsBySource[entry.source_type] ?? 0) + 1;
    }
    const truncated = entries.length > maxEntries;

    // Resolve only the selected bounded history; excluded old rows are not a new admission prerequisite.
    if (sourceViews) for (const entry of entries.slice(0, maxEntries)) {
      if (entry.source_type !== 'non_advance_value_disposition') continue;
      const disposition = dispositions.find(row => row.value_disposition_decision_id === entry.source_ref.ref_id)!;
      const [assessment, memo] = await Promise.all([
        this.deps.valueAssessmentRepository.findAssessmentById(disposition.topic_value_assessment_id),
        this.deps.valueAssessmentRepository.findReasoningMemoById(disposition.value_reasoning_memo_id),
      ]);
      const snapshot = assessment && await this.deps.valueAssessmentRepository.findInputSnapshotById(assessment.topic_value_input_snapshot_id);
      if (!assessment || !memo || !snapshot || assessment.title_card_id !== titleCardId || memo.title_card_id !== titleCardId
        || snapshot.title_card_id !== titleCardId || snapshot.topic_question_contract_id !== disposition.topic_question_contract_id
        || assessment.value_reasoning_memo_id !== memo.value_reasoning_memo_id
        || memo.topic_value_assessment_id !== assessment.topic_value_assessment_id
        || [assessment, memo, snapshot].some(row => input.workspace_id != null && row.workspace_id != null && row.workspace_id !== input.workspace_id)) memoryInvalid('Historical value memory source is missing or inconsistent.');
      sourceViews.set(entryKey(entry), { ...sourceViews.get(entryKey(entry))!,
        source_hashes: { disposition: hash(disposition), assessment: hash(assessment), memo: hash(memo), snapshot: hash(snapshot) },
        source_details: { question_contract: snapshot.question_contract, reasoning_memo: memo,
          value_summary: assessment.value_summary, hard_gates: assessment.hard_gates,
          required_actions: disposition.required_actions, blocking_contexts: disposition.blocking_contexts,
          loopback_target_ref: disposition.loopback_target_ref ?? null } });
    }

    return {
      schema_version: TOPIC_SELECTION_DECISION_MEMORY_PACKET_SCHEMA_VERSION,
      title_card_id: titleCardId,
      scope: 'title_card',
      entries: entries.slice(0, maxEntries),
      entry_counts_by_source: entryCountsBySource,
      truncated,
      non_authority: true,
      evidence_policy: 'not_evidence',
    };
  }

  /** Freeze once per native attempt, before generation. Retries never query today's history. */
  async freezeForRequest(request: TopicSelectionV1bWorkflowHarnessRunRequest): Promise<TopicSelectionV1bWorkflowHarnessRunRequest> {
    const cp = this.deps.controlPlaneService;
    if (!cp || !request.title_card_id || !MEMORY_NODES.has(request.node_id)) memoryInvalid('Native memory preparation needs its owner and N6/N8 scope.');
    const sourceRefs: TopicSelectionFunctionalRef[] = [];
    for (const ref of request.frozen_input.source_refs) {
      const artifact = ref.ref_type === 'artifact_ref' ? await cp.getArtifactRef(ref.ref_id) : null;
      if (!isMemoryPayload(artifact?.payload)) sourceRefs.push(ref);
    }
    const { frozen_input_hash: _declared, ...base } = request.frozen_input;
    const envelope = { ...base, source_refs: sourceRefs };
    const preparedFor = { workspace_id: request.workspace_id ?? null, workflow_run_id: request.workflow_run_id,
      node_id: request.node_id, node_attempt_id: request.node_attempt_id, base_frozen_input_hash: hash(envelope) };
    const key = memoryKey(request);
    let artifact = await cp.getArtifactRefByStableKey(key);
    if (!artifact) {
      const views = new Map<string, TopicSelectionDecisionMemorySourceView>();
      const projected = await this.project({ title_card_id: request.title_card_id, workspace_id: request.workspace_id }, views);
      const packet: TopicSelectionDecisionMemoryPacketV2 = { ...projected, schema_version: TOPIC_SELECTION_DECISION_MEMORY_PACKET_V2,
        prepared_for: preparedFor, entries: projected.entries.map(entry => ({ ...entry, ...views.get(entryKey(entry))! })) };
      if (!validV2(packet)) memoryInvalid('Native memory projection is malformed.');
      try {
        artifact = await cp.recordArtifactRef({ stable_key: key, workspace_id: request.workspace_id ?? null,
          title_card_id: request.title_card_id, workflow_run_id: request.workflow_run_id, artifact_kind: 'diagnostic',
          storage_kind: 'inline', created_by: 'system', payload: JSON.parse(JSON.stringify(packet)), checksum: hash(packet) });
      } catch (error) {
        artifact = await cp.getArtifactRefByStableKey(key);
        if (!artifact) throw error;
      }
    }
    const ref = this.ref('artifact_ref', artifact.artifact_ref_id, request.title_card_id);
    const frozen = { ...envelope, source_refs: [...sourceRefs, ref] };
    const result = { ...request, frozen_input: { ...frozen, frozen_input_hash: hash(frozen) } };
    await resolveDecisionMemoryPacketFromSourceRefs({ sourceRefs: frozen.source_refs,
      getArtifactRef: id => cp.getArtifactRef(id), expectedTitleCardId: request.title_card_id, expectedRequest: result });
    return result;
  }

  /**
   * Persist a legacy v1 diagnostic projection for readback. Fresh N6/N8 memory must use
   * freezeForRequest; this optional diagnostic trace cannot establish native provenance.
   */
  async recordPacketArtifact(input: BuildTopicSelectionDecisionMemoryPacketInput & {
    workspace_id?: string | null;
    workflow_run_id?: string | null;
    created_by?: 'llm' | 'human' | 'hybrid' | 'system';
  }): Promise<{
    packet: TopicSelectionDecisionMemoryPacket;
    ref: TopicSelectionFunctionalRef;
    hash: string;
  }> {
    if (!this.deps.controlPlaneService) {
      throw new AppError(500, 'INTERNAL_ERROR', 'decision-memory projection has no control-plane service configured.');
    }
    const packet = await this.buildPacket(input);
    const hash = sha256Text(stableStringify(packet));
    const artifact = await this.deps.controlPlaneService.recordArtifactRef({
      workspace_id: input.workspace_id ?? null,
      title_card_id: input.title_card_id,
      artifact_kind: 'diagnostic',
      storage_kind: 'inline',
      workflow_run_id: input.workflow_run_id ?? null,
      payload: packet as unknown as Record<string, unknown>,
      checksum: hash,
      created_by: input.created_by ?? 'system',
    });
    return {
      packet,
      ref: {
        ref_type: 'artifact_ref',
        ref_id: artifact.artifact_ref_id,
        title_card_id: input.title_card_id,
      },
      hash,
    };
  }

  private ref(refType: string, refId: string, titleCardId: string): TopicSelectionFunctionalRef {
    return { ref_type: refType, ref_id: refId, title_card_id: titleCardId };
  }

  private clip(value: string): string {
    const trimmed = value.trim();
    return trimmed.length <= 280 ? trimmed : `${trimmed.slice(0, 277)}...`;
  }
}

export type ResolvedTopicSelectionDecisionMemoryPacket = {
  ref: TopicSelectionFunctionalRef;
  hash: string;
  packet: TopicSelectionDecisionMemoryPacket | TopicSelectionDecisionMemoryPacketV2;
  /** Persistence timestamp of the packet artifact (control-plane record created_at). */
  artifact_created_at: string | null;
};

/**
 * Resolve an optional decision-memory packet artifact from harness frozen_input.source_refs
 * (mirrors the v1b runtime-context projection resolution: artifact_ref scan, checksum check,
 * at most one). Shared by N6/N8 runtime services and the N6 deterministic gate so all three
 * read the same frozen reference.
 */
export async function resolveDecisionMemoryPacketFromSourceRefs(input: {
  sourceRefs: readonly TopicSelectionFunctionalRef[];
  getArtifactRef: (refId: string) => Promise<{
    payload?: unknown;
    checksum?: string | null;
    created_at?: string; stable_key?: string | null; created_by?: string; title_card_id?: string | null;
    workspace_id?: string | null; workflow_run_id?: string | null;
  } | null>;
  expectedTitleCardId?: string | null;
  /** Supplied for fresh generation/admission; v1 remains diagnostic/history readback only. */
  expectedRequest?: TopicSelectionV1bWorkflowHarnessRunRequest;
  /**
   * Opt-in staleness guard for frozen-input ASSEMBLY time (e.g. a coordinator validating
   * a packet before referencing it). Deterministic harness paths (N6/N8 runtime, gate)
   * MUST NOT pass this - a time-dependent check there would break the generation/admission
   * expected-identity equation and replay determinism.
   */
  maxAgeMs?: number;
  now?: () => Date;
}): Promise<ResolvedTopicSelectionDecisionMemoryPacket | null> {
  let resolved: ResolvedTopicSelectionDecisionMemoryPacket | null = null;
  for (const sourceRef of input.sourceRefs) {
    if (sourceRef.ref_type !== 'artifact_ref') {
      continue;
    }
    const artifact = await input.getArtifactRef(sourceRef.ref_id);
    const payload = artifact?.payload;
    if (
      typeof payload !== 'object'
      || payload === null
      || !isMemoryPayload(payload)
    ) {
      continue;
    }
    if (resolved) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'frozen input accepts at most one decision-memory packet artifact.');
    }
    const version = (payload as { schema_version: string }).schema_version;
    if (version !== TOPIC_SELECTION_DECISION_MEMORY_PACKET_SCHEMA_VERSION && version !== TOPIC_SELECTION_DECISION_MEMORY_PACKET_V2) memoryInvalid('Unknown decision-memory version.');
    const packet = payload as TopicSelectionDecisionMemoryPacket | TopicSelectionDecisionMemoryPacketV2;
    if (input.expectedRequest && packet.schema_version === TOPIC_SELECTION_DECISION_MEMORY_PACKET_SCHEMA_VERSION) memoryInvalid('Fresh memory requires the native v2 source; legacy packets are readback only.');
    if (packet.schema_version === TOPIC_SELECTION_DECISION_MEMORY_PACKET_V2) {
      if (!validV2(packet)) memoryInvalid('Decision-memory v2 schema is invalid.');
      if (sourceRef.title_card_id !== packet.title_card_id || (sourceRef.version_id ?? null) !== null
        || (sourceRef.legacy_ref ?? null) !== null) memoryInvalid('Memory functional-ref scope or version identity differs.');
      const request = input.expectedRequest;
      if (!request || !artifact || artifact.stable_key !== memoryKey(request) || artifact.created_by !== 'system'
        || artifact.title_card_id !== request.title_card_id || artifact.workflow_run_id !== request.workflow_run_id
        || (artifact.workspace_id ?? null) !== (request.workspace_id ?? null)
        || hash(packet.prepared_for) !== hash({ workspace_id: request.workspace_id ?? null, workflow_run_id: request.workflow_run_id,
          node_id: request.node_id, node_attempt_id: request.node_attempt_id,
          base_frozen_input_hash: memoryBaseHash(request, sourceRef.ref_id) })) memoryInvalid('Memory source owner or frozen attempt identity differs.');
      for (const entry of packet.entries) {
        if (entry.title_card_id !== packet.title_card_id || (entry.source_ref.title_card_id != null && entry.source_ref.title_card_id !== packet.title_card_id)
          || (entry.target_scope_ref?.title_card_id != null && entry.target_scope_ref.title_card_id !== packet.title_card_id)) memoryInvalid('Memory entry scope differs from its packet.');
      }
    }
    const packetHash = sha256Text(stableStringify(packet));
    if (!artifact?.checksum || artifact.checksum !== packetHash) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'decision-memory packet checksum is missing or drifted.');
    }
    if (packet.non_authority !== true) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'decision-memory packet must be non-authority.');
    }
    if (input.expectedTitleCardId && packet.title_card_id !== input.expectedTitleCardId) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'decision-memory packet title card does not match the run.');
    }
    const artifactCreatedAt = artifact?.created_at ?? null;
    if (input.maxAgeMs !== undefined) {
      if (!artifactCreatedAt) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'decision-memory packet artifact has no created_at; cannot enforce max age.');
      }
      const ageMs = (input.now?.() ?? new Date()).getTime() - new Date(artifactCreatedAt).getTime();
      if (!Number.isFinite(ageMs) || ageMs > input.maxAgeMs) {
        throw new AppError(400, 'INVALID_PAYLOAD', `decision-memory packet is stale (age ${Math.round(ageMs / 1000)}s exceeds max).`);
      }
    }
    resolved = { ref: sourceRef, hash: packetHash, packet, artifact_created_at: artifactCreatedAt };
  }
  return resolved;
}

export type DecisionMemoryDedupWarning = {
  code: 'decision_memory_duplicate_candidate';
  message: string;
  refs: TopicSelectionFunctionalRef[];
};

/**
 * Deterministic exact-key dedup between generated candidate texts and memory entries.
 * Pure function so the v1b N6 gate stays replay-deterministic and unit-testable.
 */
export function computeDecisionMemoryDedupWarnings(
  packet: TopicSelectionDecisionMemoryPacket | TopicSelectionDecisionMemoryPacketV2,
  candidates: ReadonlyArray<{ candidate_key: string; main_question: string }>,
): DecisionMemoryDedupWarning[] {
  const entriesByKey = new Map<string, TopicSelectionDecisionMemoryPacket['entries']>();
  for (const entry of packet.entries) {
    if (!entry.normalized_text_key) {
      continue;
    }
    const bucket = entriesByKey.get(entry.normalized_text_key) ?? [];
    bucket.push(entry);
    entriesByKey.set(entry.normalized_text_key, bucket);
  }
  const warnings: DecisionMemoryDedupWarning[] = [];
  for (const candidate of candidates) {
    const key = normalizeDecisionMemoryTextKey(candidate.main_question);
    if (!key) {
      continue;
    }
    const matches = entriesByKey.get(key);
    if (!matches || matches.length === 0) {
      continue;
    }
    warnings.push({
      code: 'decision_memory_duplicate_candidate',
      message: `candidate "${candidate.candidate_key}" duplicates ${matches.length} decision-memory entr${matches.length === 1 ? 'y' : 'ies'} (${matches.map((m) => `${m.source_type}:${m.source_ref.ref_id}`).join(', ')}).`,
      refs: matches.map((m) => m.source_ref),
    });
  }
  return warnings;
}

const validV2 = new Ajv({ strict: false }).compile(topicSelectionDecisionMemoryPacketV2Schema);
const MEMORY_NODES = new Set(['topic-selection.v1b.generate-topic-question-candidates.v1', 'topic-selection.v1b.assess-topic-value.v1']);
const hash = (value: unknown) => sha256Text(stableStringify(JSON.parse(JSON.stringify(value))));
function memoryInvalid(message: string): never { throw new AppError(409, 'VERSION_CONFLICT', message); }
function isMemoryPayload(value: unknown): value is { schema_version: string } {
  return typeof value === 'object' && value !== null && 'schema_version' in value
    && typeof value.schema_version === 'string' && value.schema_version.startsWith('TopicSelectionDecisionMemoryPacket@');
}
function memoryKey(request: TopicSelectionV1bWorkflowHarnessRunRequest) {
  return `native-decision-memory-v2:${hash([request.workspace_id ?? null, request.title_card_id, request.workflow_run_id, request.node_id, request.node_attempt_id])}`;
}
function memoryBaseHash(request: TopicSelectionV1bWorkflowHarnessRunRequest, packetId: string) {
  const { frozen_input_hash: _declared, ...base } = request.frozen_input;
  return hash({ ...base, source_refs: base.source_refs.filter(ref => ref.ref_type !== 'artifact_ref' || ref.ref_id !== packetId) });
}

function entryKey(entry: TopicSelectionDecisionMemoryPacketEntry) {
  return `${entry.source_type}:${entry.source_ref.ref_type}:${entry.source_ref.ref_id}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function stringsOrNull(value: unknown): string[] | null {
  return Array.isArray(value) && value.every(item => typeof item === 'string') ? value : null;
}
