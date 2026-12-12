import type { PaperWorkspaceRecord } from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import { readUnprotectedFile } from '@paper-engineering-assistant/shared/research-lifecycle/n7-protected-access-guard';
import type { TopicSelectionFunctionalRef } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type { TopicSelectionResearchContinuationEffectClass } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-research-checkpoint-contracts';
import {
  TOPIC_SELECTION_SEARCH_RUN_HANDOFF_SCHEMA_VERSION,
  type TopicSelectionSearchRunHandoff,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-search-resource-contracts';
import {
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_RUN_REQUEST_SCHEMA_VERSION,
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION,
  type TopicSelectionV1bWorkflowHarnessRunRequest,
  type TopicSelectionV1bWorkflowHarnessTracePayload,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-workflow-harness-contracts';
import { AppError } from '../errors/app-error.js';
import type { LiteratureRepository } from '../repositories/literature-repository.js';
import type { PaperWorkspaceRepository } from '../repositories/paper-workspace-repository.js';
import type { TopicSelectionEvidenceMapRepository } from '../repositories/topic-selection-evidence-map.repository.js';
import type { TopicSelectionNeedValidationRepository } from '../repositories/topic-selection-need-validation.repository.js';
import type { TopicSelectionResearchCheckpointRepository } from '../repositories/topic-selection-research-checkpoint.repository.js';
import type { TopicSelectionSearchResourceRepository } from '../repositories/topic-selection-search-resource.repository.js';
import type { TopicSelectionV1bIntakeRepository } from '../repositories/topic-selection-v1b-intake.repository.js';
import type { TopicSelectionV1bResearchSliceRepository } from '../repositories/topic-selection-v1b-research-slice.repository.js';
import type { TopicSelectionV1bTopicPackageRepository } from '../repositories/topic-selection-v1b-topic-package.repository.js';
import type { TopicSelectionV1bTopicQuestionRepository } from '../repositories/topic-selection-v1b-topic-question.repository.js';
import type { TopicSelectionV1cPromotionGateRepository } from '../repositories/topic-selection-v1c-promotion-gate.repository.js';
import type { TopicSelectionV1cPromotionInputRepository } from '../repositories/topic-selection-v1c-promotion-input.repository.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';
import {
  fulltextDocumentMatchesAuthoritativeAsset,
  selectAuthoritativeRawFulltextAssetFromList,
} from './literature-flow/literature-flow-artifact-runtime.js';
import type { WorkflowAdvanceDispatchInput } from './paper-workspace-broker-service.js';
import type { ResolvedWorkflowAdvanceTarget } from './paper-workspace-operator-adapter.js';
import type { TitleCardManagementService } from './title-card-management.service.js';
import type { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import type { TopicSelectionEvidenceMapService } from './topic-selection-evidence-map-service.js';
import {
  TOPIC_SELECTION_EVIDENCE_MAP_EXTRACTION_SINGLE_AGENT_PROFILE_ID,
  TOPIC_SELECTION_GENERATE_NEED_CANDIDATE_SINGLE_AGENT_PROFILE_ID,
  TOPIC_SELECTION_NEED_ADJUDICATION_SINGLE_AGENT_PROFILE_ID,
} from './topic-selection-model-profile-registry-service.js';
import type { TopicSelectionNeedValidationService } from './topic-selection-need-validation-service.js';
import type { TopicSelectionSearchResourceService } from './topic-selection-search-resource-service.js';
import {
  canonicalHash,
  hashV1bFrozenInput,
} from './topic-selection-v1b-harness-authority-hash.js';
import {
  bundleRef as buildV1aBundleRef,
  v1aBundleSourceRefs,
} from './topic-selection-v1b-harness-ref-builders.js';
import type {
  TopicSelectionV1bRunCoordinatorNodeInput,
  TopicSelectionV1bRunCoordinatorService,
  TopicSelectionV1bRunStateProjection,
} from './topic-selection-v1b-run-coordinator-service.js';
import type { TopicSelectionV1cN2BoundedDebateCoordinatorService } from './topic-selection-v1c-n2-bounded-debate-coordinator-service.js';
import type { TopicSelectionV1cPromotionGateService } from './topic-selection-v1c-promotion-gate-service.js';
import type { TopicSelectionV1cPromotionInputService } from './topic-selection-v1c-promotion-input-service.js';
import { promotionSupportDebateRequired } from './topic-selection-v1c-promotion-support-policy.js';
import type { TopicSelectionWorkflowHarnessService } from './topic-selection-workflow-harness-service.js';

const V1B_N1_NODE_ID = 'topic-selection.v1b.create-intake-snapshot.v1';
const V1B_N2_NODE_ID = 'topic-selection.v1b.record-research-constraint-profile.v1';
const V1B_N4_NODE_ID = 'topic-selection.v1b.generate-research-slice-options.v1';
const V1B_N5_NODE_ID = 'topic-selection.v1b.select-research-slice.v1';
const V1B_N6_NODE_ID = 'topic-selection.v1b.generate-topic-question-candidates.v1';
const V1B_N7_NODE_ID = 'topic-selection.v1b.materialize-topic-question-contract.v1';
const V1B_N8_NODE_ID = 'topic-selection.v1b.assess-topic-value.v1';

const V1B_HUMAN_HALT_NODES = new Set([V1B_N2_NODE_ID, V1B_N5_NODE_ID]);
const V1B_CODEX_CLI_MODEL_NODES = new Set([V1B_N4_NODE_ID, V1B_N6_NODE_ID, V1B_N8_NODE_ID]);

const PAID_PROVIDER_WORKFLOW_NODES = new Set([
  'topic-selection.v1a.build-evidence-map.v1',
  'topic-selection.v1a.generate-need-candidate.v1',
  'topic-selection.v1a.validate-need-adjudication.v1',
  V1B_N4_NODE_ID,
  V1B_N6_NODE_ID,
  V1B_N8_NODE_ID,
  'topic-selection.v1c.create-promotion-decision-support.v1',
]);

/**
 * Derives the real continuation-envelope effect classes for a validated workflow target.
 * Paid Codex extraction/adjudication/debate/support steps require 'provider_or_material_cost'
 * so the checkpoint service's CONFIRMATION_REQUIRED_EFFECT gate is reachable.
 */
export function deriveWorkflowTargetEffects(
  targetNodeId: string,
  options?: {
    n7RecoveryKind?: 'substantive' | 'canonical_no_op' | null;
    executionSpec?: { execution_mode?: string | null } | null;
  },
): TopicSelectionResearchContinuationEffectClass[] {
  if (
    PAID_PROVIDER_WORKFLOW_NODES.has(targetNodeId)
    || (targetNodeId === V1B_N7_NODE_ID && options?.n7RecoveryKind === 'substantive')
    || options?.executionSpec?.execution_mode === 'codex_cli'
  ) {
    return ['provider_or_material_cost'];
  }
  return ['deterministic_local_write'];
}

const DEFAULT_CODEX_SPEC = { execution_mode: 'codex_cli' as const, model_option_id: null };

export interface PaperWorkspaceWorkflowOrchestratorDeps {
  workspaceRepo: PaperWorkspaceRepository;
  titleCardService: TitleCardManagementService;
  literatureRepo?: Pick<LiteratureRepository, 'listSourcesByLiteratureId'>
    & Partial<
      Pick<
        LiteratureRepository,
        | 'listContentAssetsByLiteratureId'
        | 'listFulltextDocumentsByLiteratureId'
        | 'listFulltextParagraphsByDocumentId'
      >
    >;
  searchResourceRepo: TopicSelectionSearchResourceRepository;
  searchResourceService: TopicSelectionSearchResourceService;
  evidenceMapRepo: TopicSelectionEvidenceMapRepository;
  evidenceMapService: TopicSelectionEvidenceMapService;
  needValidationRepo: TopicSelectionNeedValidationRepository;
  needValidationService: TopicSelectionNeedValidationService;
  checkpointRepo: TopicSelectionResearchCheckpointRepository;
  v1aHarnessService: TopicSelectionWorkflowHarnessService;
  v1bIntakeRepo: TopicSelectionV1bIntakeRepository;
  v1bSliceRepo: TopicSelectionV1bResearchSliceRepository;
  v1bQuestionRepo?: TopicSelectionV1bTopicQuestionRepository;
  v1bTopicPackageRepo: TopicSelectionV1bTopicPackageRepository;
  v1bRunCoordinator: TopicSelectionV1bRunCoordinatorService;
  controlPlane?: TopicSelectionControlPlaneService;
  v1cPromotionInputRepo: TopicSelectionV1cPromotionInputRepository;
  v1cPromotionInputService: TopicSelectionV1cPromotionInputService;
  v1cPromotionGateRepo: TopicSelectionV1cPromotionGateRepository;
  v1cPromotionGateService: TopicSelectionV1cPromotionGateService;
  v1cBoundedDebateCoordinator: TopicSelectionV1cN2BoundedDebateCoordinatorService;
}

function makeRef(
  refType: string,
  refId: string,
  titleCardId: string,
  versionId: string | null = null,
): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    version_id: versionId,
    title_card_id: titleCardId,
  };
}

function computeV1bRunSourceHash(state: TopicSelectionV1bRunStateProjection): string {
  return sha256Text(
    stableStringify({
      mode: 'advance_run',
      title_card_id: state.title_card_id,
      workflow_run_id: state.workflow_run_id,
      next_node_id: state.next_node_id,
      run_complete: state.run_complete,
      last_completed_node_id: state.last_completed_node_id,
      latest_attempts: state.nodes.map((node) => ({
        node_id: node.node_id,
        attempt_count: node.attempt_count,
        latest_attempt_id: node.latest?.node_attempt_id ?? null,
        latest_gate_status: node.latest?.gate_status ?? null,
        latest_route_decision: node.latest?.route_decision ?? null,
        n5_loopback_target: node.latest?.n5_loopback_target ?? null,
      })),
    }),
  );
}

function detectPendingN5MoreOptionsLoopback(state: TopicSelectionV1bRunStateProjection): boolean {
  let latestNodeId: string | null = null;
  let latestSeq = -1;
  let latestN5Target: string | null = null;
  let latestRoute: string | null = null;
  for (const node of state.nodes) {
    if (node.latest && node.latest.seq > latestSeq) {
      latestSeq = node.latest.seq;
      latestNodeId = node.node_id;
      latestRoute = node.latest.route_decision;
      latestN5Target = node.latest.n5_loopback_target ?? null;
    }
  }
  return (
    latestNodeId === V1B_N5_NODE_ID
    && latestRoute === 'loopback'
    && latestN5Target === 'plan_research_slice_run'
  );
}

/**
 * Server-owned single-step topic-selection workflow resolver and dispatcher for Paper Workspace.
 *
 * Strictly delegates every mutation to its native domain owner across:
 *   - v1a: TopicSeed -> LiteratureSnapshot & SearchPlan -> SearchRun -> EvidenceMap -> Strength ->
 *          [evidence_landscape human gate] -> NeedCandidate -> Adjudication ->
 *          [gap_selection human gate] -> V1aToV1bInputBundle
 *   - v1b: N1 intake bootstrap -> N2..N11 coordinator steps (with codex_cli specs, N5->N4 retry,
 *          strict adopted-run scoping, lock-held precheck, and zero-step halt rejection)
 *   - v1c: PromotionInputSnapshot -> PromotionDecisionSupport -> PromotionGateCheck ->
 *          [promotion human gate]
 */
export class PaperWorkspaceWorkflowOrchestratorService {
  private readonly workspaceAdvanceLocks = new Map<string, Promise<void>>();

  constructor(private readonly deps: PaperWorkspaceWorkflowOrchestratorDeps) {}

  private async withWorkspaceAdvanceLock<T>(
    workspaceId: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const previous = this.workspaceAdvanceLocks.get(workspaceId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = previous.then(() => current);
    this.workspaceAdvanceLocks.set(workspaceId, chained);
    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (this.workspaceAdvanceLocks.get(workspaceId) === chained) {
        this.workspaceAdvanceLocks.delete(workspaceId);
      }
    }
  }

  private resolveRetryTargetFromState(state: TopicSelectionV1bRunStateProjection): {
    targetNodeId: string;
    reason: string;
    sourceNodeId: string;
  } | null {
    const pendingHalt = this.deps.v1bRunCoordinator.inspectPendingHalt?.(state) ?? null;
    if (pendingHalt) {
      const retryable =
        pendingHalt.reason === 'harness_loopback'
        || pendingHalt.reason === 'harness_blocked'
        || pendingHalt.reason === 'harness_retryable_failure';
      if (!retryable) {
        return null;
      }
      if (pendingHalt.loopback_target_node_id) {
        // N9 -> N7 refine_question requires researcher-authored refinement_payload via UI, not broker advance.
        if (pendingHalt.node_id === 'topic-selection.v1b.decide-value-disposition.v1') {
          return null;
        }
        return {
          targetNodeId: pendingHalt.loopback_target_node_id,
          reason: pendingHalt.reason,
          sourceNodeId: pendingHalt.node_id,
        };
      }
      if (!V1B_HUMAN_HALT_NODES.has(pendingHalt.node_id)) {
        return {
          targetNodeId: pendingHalt.node_id,
          reason: pendingHalt.reason,
          sourceNodeId: pendingHalt.node_id,
        };
      }
      return null;
    }
    if (detectPendingN5MoreOptionsLoopback(state)) {
      return {
        targetNodeId: V1B_N4_NODE_ID,
        reason: 'harness_loopback',
        sourceNodeId: V1B_N5_NODE_ID,
      };
    }
    return null;
  }

  private async listWaitingV1bRunIds(titleCardId: string): Promise<string[]> {
    const waiting = new Set<string>();
    const [intakeSnapshots, sliceOptionSets, checkpoints] = await Promise.all([
      this.deps.v1bIntakeRepo?.listIntakeSnapshotsByTitleCardId?.(titleCardId).catch(() => []) ?? [],
      this.deps.v1bSliceRepo?.listOptionSetsByTitleCardId?.(titleCardId).catch(() => []) ?? [],
      this.deps.checkpointRepo?.listCheckpointsByTitleCardId?.(titleCardId).catch(() => []) ?? [],
    ]);
    for (const snap of intakeSnapshots) {
      if (!snap.workflow_run_id) continue;
      // R9-P1-2: Resolve N2 completion per run/intake so a constraint profile from Run A on a
      // shared input bundle never hides Run B's pending N2 gate during waiting-run discovery.
      let runHasAdmittedN2: boolean | null = null;
      const runState = await this.deps.v1bRunCoordinator
        ?.getRunState?.(snap.workflow_run_id)
        .catch(() => null);
      if (runState && Array.isArray(runState.nodes) && runState.nodes.some((n) => n.attempt_count > 0)) {
        const n2Node = runState.nodes.find((n) => n.node_id === V1B_N2_NODE_ID);
        runHasAdmittedN2 = Boolean(n2Node?.latest_admitted?.authority_ref?.ref_id);
      }
      if (runHasAdmittedN2 === null && this.deps.controlPlane) {
        const artifacts = await this.deps.controlPlane
          .listArtifactRefsByWorkflowRunId(snap.workflow_run_id)
          .catch(() => []);
        const traces = artifacts.filter((art) => {
          const trace = art.payload as unknown as TopicSelectionV1bWorkflowHarnessTracePayload | null;
          return (
            art.artifact_kind === 'trace'
            && trace?.payload_schema === TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION
          );
        });
        if (traces.length > 0) {
          runHasAdmittedN2 = traces.some((art) => {
            const trace = art.payload as unknown as TopicSelectionV1bWorkflowHarnessTracePayload;
            return (
              trace.node_id === V1B_N2_NODE_ID
              && Boolean(trace.result?.authority_ref?.ref_id)
              && (trace.result.gate_status === 'admitted'
                || trace.result.gate_status === 'admitted_with_warnings'
                || trace.result.route_decision === 'invoke_next')
            );
          });
        }
      }
      if (runHasAdmittedN2 === false) {
        waiting.add(snap.workflow_run_id);
      } else if (runHasAdmittedN2 === null) {
        const profiles = await this.deps.v1bIntakeRepo
          .listResearchConstraintProfilesByBundleId(snap.v1b_input_bundle_id)
          .catch(() => []);
        const intakeProfiles = profiles.filter(
          (p) => !p.v1b_intake_snapshot_id || p.v1b_intake_snapshot_id === snap.v1b_intake_snapshot_id,
        );
        if (intakeProfiles.length === 0) {
          waiting.add(snap.workflow_run_id);
        }
      }
    }
    for (const optSet of sliceOptionSets) {
      if (optSet.status === 'ready_for_selection' && optSet.workflow_run_id) {
        waiting.add(optSet.workflow_run_id);
      }
    }
    // R6-P2-4: Include any run waiting on a pending N7 question_contract checkpoint.
    const pendingN7Checkpoint = checkpoints.find(
      (c) => c.checkpoint_kind === 'question_contract' && c.current_checkpoint_key != null && c.status === 'pending',
    );
    if (pendingN7Checkpoint?.target_ref?.ref_id) {
      const contractId = pendingN7Checkpoint.target_ref.ref_id;
      const contract = await this.deps.v1bQuestionRepo
        ?.findTopicQuestionContractById(contractId)
        .catch(() => null);
      if (contract?.created_by_workflow_run_id) {
        waiting.add(contract.created_by_workflow_run_id);
      } else if (this.deps.controlPlane) {
        for (const snap of intakeSnapshots) {
          if (!snap.workflow_run_id || waiting.has(snap.workflow_run_id)) continue;
          const artifacts = await this.deps.controlPlane
            .listArtifactRefsByWorkflowRunId(snap.workflow_run_id)
            .catch(() => []);
          const matchedN7 = artifacts.some((art) => {
            const trace = art.payload as unknown as TopicSelectionV1bWorkflowHarnessTracePayload | null;
            return (
              art.artifact_kind === 'trace'
              && trace?.payload_schema === TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION
              && trace.node_id === V1B_N7_NODE_ID
              && trace.result?.authority_ref?.ref_id === contractId
            );
          });
          if (matchedN7) {
            waiting.add(snap.workflow_run_id);
          }
        }
      }
    }
    return [...waiting];
  }

  /**
   * R15-P2-3: Detect when a recorded SearchRun's bound fulltext_paragraph refs were replaced
   * by a subsequent PDF reattachment/reprocessing so the resolver can issue a fresh plan/run
   * instead of repeatedly failing EvidenceMap construction against stale paragraph IDs.
   */
  private async isSearchRunParagraphBindingStale(searchRun: {
    evidence_map_input_refs?: readonly TopicSelectionFunctionalRef[];
    evidence_bindings?: ReadonlyArray<{
      literature_ref?: TopicSelectionFunctionalRef;
      source_refs?: readonly TopicSelectionFunctionalRef[];
    }>;
  }): Promise<boolean> {
    if (
      !this.deps.literatureRepo?.listContentAssetsByLiteratureId
      || !this.deps.literatureRepo?.listFulltextDocumentsByLiteratureId
      || !this.deps.literatureRepo?.listFulltextParagraphsByDocumentId
    ) {
      return false;
    }
    const boundParagraphIds = new Set<string>();
    const literatureIds = new Set<string>();
    for (const ref of searchRun.evidence_map_input_refs ?? []) {
      if (ref.ref_type === 'fulltext_paragraph') boundParagraphIds.add(ref.ref_id);
      if (ref.ref_type === 'literature') literatureIds.add(ref.ref_id);
    }
    for (const binding of searchRun.evidence_bindings ?? []) {
      if (binding.literature_ref?.ref_type === 'literature') {
        literatureIds.add(binding.literature_ref.ref_id);
      }
      for (const ref of binding.source_refs ?? []) {
        if (ref.ref_type === 'fulltext_paragraph') boundParagraphIds.add(ref.ref_id);
      }
    }
    if (boundParagraphIds.size === 0 || literatureIds.size === 0) {
      return false;
    }
    const liveAuthoritativeParagraphIds = new Set<string>();
    for (const litId of literatureIds) {
      const assets = await this.deps.literatureRepo
        .listContentAssetsByLiteratureId(litId)
        .catch(() => []);
      const authoritative = selectAuthoritativeRawFulltextAssetFromList(assets);
      if (!authoritative.ok) continue;
      const documents = await this.deps.literatureRepo
        .listFulltextDocumentsByLiteratureId(litId)
        .catch(() => []);
      for (const doc of documents) {
        if (!['READY', 'PARTIAL_READY'].includes(doc.status)) continue;
        if (!fulltextDocumentMatchesAuthoritativeAsset(doc, authoritative.asset)) continue;
        const paragraphs = await this.deps.literatureRepo
          .listFulltextParagraphsByDocumentId(doc.id)
          .catch(() => []);
        for (const p of paragraphs) {
          liveAuthoritativeParagraphIds.add(p.id);
        }
      }
    }
    for (const boundId of boundParagraphIds) {
      if (!liveAuthoritativeParagraphIds.has(boundId)) {
        return true;
      }
    }
    return false;
  }

  private async findLatestV1bToV1cBundle(
    titleCardId: string,
    adoptedRunId?: string | null,
    scope?: {
      allowedRunIds?: ReadonlySet<string>;
      requiredValidatedNeedId?: string;
    },
  ) {
    const packages =
      (await this.deps.v1bTopicPackageRepo
        ?.listPackagesByTitleCardId?.(titleCardId)
        .catch(() => [])) ?? [];
    const scopedRunId = adoptedRunId?.trim() || null;
    const allowedRunIds = scopedRunId
      ? new Set<string>([scopedRunId])
      : scope?.allowedRunIds ?? null;
    const requiredValidatedNeedId = scopedRunId ? null : (scope?.requiredValidatedNeedId ?? null);

    if (allowedRunIds && allowedRunIds.size === 0) {
      return null;
    }

    // R14-P1-4 & R26-P1-2: Scope promotion bundle resolution to the explicitly adopted v1b run
    // OR (for unbound workspaces with a current confirmed gap) to runs belonging to the current
    // research gap so historical runs/bundles never hijack or block a newly confirmed gap.
    let scopedAuthorityRefIds: Set<string> | null = null;
    const ensureScopedAuthorityRefIds = async (): Promise<Set<string>> => {
      if (scopedAuthorityRefIds) return scopedAuthorityRefIds;
      scopedAuthorityRefIds = new Set<string>();
      if (allowedRunIds && this.deps.controlPlane) {
        for (const runId of allowedRunIds) {
          const artifacts = await this.deps.controlPlane
            .listArtifactRefsByWorkflowRunId(runId)
            .catch(() => []);
          for (const art of artifacts) {
            const trace = art.payload as unknown as TopicSelectionV1bWorkflowHarnessTracePayload | null;
            if (
              art.artifact_kind === 'trace'
              && trace?.payload_schema === TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION
              && trace.result?.authority_ref?.ref_id
            ) {
              scopedAuthorityRefIds.add(trace.result.authority_ref.ref_id);
            }
          }
        }
      }
      return scopedAuthorityRefIds;
    };

    for (const pkg of packages) {
      // R27-P1-2: Skip superseded or non-ready packages/bundles even when replacement and
      // superseded rows share the same updatedAt timestamp in PostgreSQL.
      if (
        pkg.package_readiness_status != null
        && pkg.package_readiness_status !== 'ready_for_promotion_review'
      ) {
        continue;
      }
      const bundle = await this.deps.v1bTopicPackageRepo
        .findV1cInputBundleByPackageId(pkg.topic_package_id)
        .catch(() => null);
      if (!bundle) continue;
      if (bundle.bundle_status != null && bundle.bundle_status !== 'ready_for_promotion_review') {
        continue;
      }
      if (requiredValidatedNeedId && Array.isArray(bundle.validated_need_refs) && bundle.validated_need_refs.length > 0) {
        if (!bundle.validated_need_refs.some((ref) => ref.ref_id === requiredValidatedNeedId)) {
          continue;
        }
      }
      if (!allowedRunIds) {
        return bundle;
      }
      const explicitOwnerRunId =
        bundle.workflow_run_id
        ?? pkg.workflow_run_id
        ?? bundle.package_snapshot?.workflow_run_id
        ?? null;
      if (explicitOwnerRunId) {
        if (allowedRunIds.has(explicitOwnerRunId)) {
          return bundle;
        }
        continue;
      }
      const ownedAuthorityIds = await ensureScopedAuthorityRefIds();
      if (
        ownedAuthorityIds.has(pkg.topic_package_id)
        || ownedAuthorityIds.has(bundle.v1b_to_v1c_input_bundle_id)
      ) {
        return bundle;
      }
      // Unbound current-gap fallback when a minimal bundle omits workflow_run_id and controlPlane traces
      // are absent, but validated_need_refs explicitly pin the bundle to the current confirmed need.
      if (
        !scopedRunId
        && requiredValidatedNeedId
        && Array.isArray(bundle.validated_need_refs)
        && bundle.validated_need_refs.some((ref) => ref.ref_id === requiredValidatedNeedId)
      ) {
        return bundle;
      }
    }
    return null;
  }

  /**
   * R27-P2-1: Resolve the active promotion bundle using the EXACT same lineage scope as
   * resolveWorkflowAdvanceTargetRaw (explicit adoptedRunId when bound, or the current confirmed
   * research gap's intake lineage when unbound) so approved v1c proposals never select an older
   * gap's bundle during execution and falsely fail with PROPOSAL_STALE.
   */
  private async resolveActiveV1cBundleForWorkspace(
    titleCardId: string,
    adoptedRunId: string | null,
  ) {
    if (adoptedRunId) {
      return this.findLatestV1bToV1cBundle(titleCardId, adoptedRunId);
    }
    const currentValidatedNeed = await this.findCurrentValidatedNeedForTitleCard(titleCardId);
    if (!currentValidatedNeed) {
      return this.findLatestV1bToV1cBundle(titleCardId, null);
    }
    const [bundles, intakeSnapshots] = await Promise.all([
      this.deps.needValidationRepo
        ?.listV1aToV1bInputBundlesByValidatedNeedId?.(currentValidatedNeed.validated_need_id)
        .catch(() => []) ?? [],
      this.deps.v1bIntakeRepo
        ?.listIntakeSnapshotsByTitleCardId?.(titleCardId)
        .catch(() => []) ?? [],
    ]);
    const currentMatchingBundle =
      bundles.find(
        (bundle) =>
          bundle.evidence_map_ref?.ref_id === currentValidatedNeed.evidence_map_ref?.ref_id
          && bundle.human_decision_ref?.ref_id === currentValidatedNeed.human_decision_id,
      ) ?? null;
    if (!currentMatchingBundle) {
      return null;
    }
    const currentGapIntakes = intakeSnapshots.filter(
      (snapshot) => snapshot.v1b_input_bundle_id === currentMatchingBundle.v1b_input_bundle_id,
    );
    if (currentGapIntakes.length === 0) {
      return null;
    }
    const currentGapRunIds = new Set(
      currentGapIntakes
        .map((snapshot) => snapshot.workflow_run_id)
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0),
    );
    return this.findLatestV1bToV1cBundle(titleCardId, null, {
      allowedRunIds: currentGapRunIds,
      requiredValidatedNeedId: currentValidatedNeed.validated_need_id,
    });
  }

  private deterministicV1cSupportIds(snapshotId: string) {
    const workflowRunId = `v1c_promo_${snapshotId}`;
    const nodeAttemptId = `v1c_support_${snapshotId}`;
    const cliRunKey = `v1c-cli-promotion:${canonicalHash([workflowRunId, nodeAttemptId])}`;
    // Exact native key from TopicSelectionV1cN2BoundedDebateCoordinatorService
    const debateRunKey = canonicalHash([
      'v1c-n2-bounded-debate-v1',
      snapshotId,
      workflowRunId,
      nodeAttemptId,
    ]);
    return { workflowRunId, nodeAttemptId, cliRunKey, debateRunKey };
  }

  private async findExistingV1cSupportForSnapshot(snapshotId: string) {
    const ids = this.deterministicV1cSupportIds(snapshotId);
    const byKey =
      (await this.deps.v1cPromotionGateRepo
        .findSupportBundleBySupportRunKey(ids.cliRunKey)
        .catch(() => null))
      ?? (await this.deps.v1cPromotionGateRepo
        .findSupportBundleBySupportRunKey(ids.debateRunKey)
        .catch(() => null));
    if (byKey) {
      return byKey;
    }
    const latestBundle = await this.deps.v1cPromotionGateRepo
      .findLatestBundleByPromotionInputSnapshotId(snapshotId)
      .catch(() => null);
    if (!latestBundle) {
      return null;
    }
    return {
      promotion_decision_support: latestBundle.promotion_decision_support,
      promotion_dossier: latestBundle.promotion_dossier,
    };
  }

  async resolveWorkflowAdvanceTarget(
    workspace: Pick<PaperWorkspaceRecord, 'id' | 'title_card_id' | 'adopted_waiting_workflow_run_id'>,
    requestedRunId: string | null,
  ): Promise<ResolvedWorkflowAdvanceTarget | null> {
    const resolved = await this.resolveWorkflowAdvanceTargetRaw(workspace, requestedRunId);
    if (!resolved) {
      return null;
    }
    if (resolved.requested_effects && resolved.requested_effects.length > 0) {
      return resolved;
    }
    return {
      ...resolved,
      requested_effects: deriveWorkflowTargetEffects(resolved.expected_target_node_id),
    };
  }

  /**
   * R23-P1-1: Return unresolved blocking/critical objections recorded on gap_selection checkpoints
   * for this title card, newest first.
   */
  private async listOpenBlockingGapObjections(titleCardId: string) {
    const objections =
      (await this.deps.checkpointRepo
        ?.listObjectionsByTitleCardId?.(titleCardId)
        .catch(() => [])) ?? [];
    const blockingGap = objections.filter(
      (obj) =>
        obj.checkpoint_kind === 'gap_selection'
        && (obj.severity === 'blocking' || obj.severity === 'critical'),
    );
    const open: typeof blockingGap = [];
    for (const obj of blockingGap) {
      const resolution = await this.deps.checkpointRepo
        ?.findObjectionResolutionByObjectionId?.(obj.research_objection_id)
        .catch(() => null);
      if (!resolution) {
        open.push(obj);
      }
    }
    return open.sort((left, right) =>
      right.created_at.localeCompare(left.created_at)
      || right.research_objection_id.localeCompare(left.research_objection_id),
    );
  }

  /**
   * R23-P1-2: Resolve the currently confirmed ValidatedNeed bound to the live ready/current
   * EvidenceMap and advancing gap_selection checkpoint (with zero open blocking gap objections).
   * Prevents a historical ValidatedNeed/bundle from an earlier replaced EvidenceMap from hijacking
   * v1b bootstrap or v1a->v1b bundle publication.
   */
  private async findCurrentValidatedNeedForTitleCard(titleCardId: string) {
    const [validatedNeeds, evidenceMaps, gapCheckpoint, openBlockingGapObjections] = await Promise.all([
      this.deps.needValidationRepo?.listValidatedNeedsByTitleCardId?.(titleCardId).catch(() => []) ?? [],
      this.deps.evidenceMapRepo?.listEvidenceMapsByTitleCardId?.(titleCardId).catch(() => []) ?? [],
      this.deps.checkpointRepo?.findCurrentCheckpoint?.(titleCardId, 'gap_selection').catch(() => null) ?? null,
      this.listOpenBlockingGapObjections(titleCardId),
    ]);
    if (validatedNeeds.length === 0 || openBlockingGapObjections.length > 0) {
      return null;
    }
    const currentEvidenceMap =
      evidenceMaps.find((m) => m.status === 'ready' && m.freshness_status === 'current') ?? null;
    if (evidenceMaps.length > 0 && !currentEvidenceMap) {
      return null;
    }
    if (gapCheckpoint) {
      if (
        gapCheckpoint.status !== 'decided'
        || gapCheckpoint.required_action_refs.length > 0
        || !gapCheckpoint.decision_authority_ref?.ref_id
      ) {
        return null;
      }
      if (currentEvidenceMap) {
        const checkpointMapRefs = gapCheckpoint.source_refs.filter((r) => r.ref_type === 'evidence_map');
        if (
          checkpointMapRefs.length > 0
          && !checkpointMapRefs.some((r) => r.ref_id === currentEvidenceMap.evidence_map_id)
        ) {
          return null;
        }
      }
    }
    return (
      validatedNeeds.find((need) => {
        if (currentEvidenceMap && need.evidence_map_ref?.ref_id !== currentEvidenceMap.evidence_map_id) {
          return false;
        }
        if (gapCheckpoint?.decision_authority_ref?.ref_id) {
          const authId = gapCheckpoint.decision_authority_ref.ref_id;
          if (need.human_decision_id !== authId && need.human_decision_ref?.ref_id !== authId) {
            return false;
          }
        }
        return true;
      }) ?? null
    );
  }

  /**
   * R24-P1-1: Determine whether an exact workflow target node is a permitted preparation or
   * blocking-objection / loopback revision step while a human checkpoint is still open, without
   * bypassing the human approval gate for downstream advancement.
   */
  async isContinuationBoundaryPreparationOrLoopbackAllowed(
    workspace: Pick<PaperWorkspaceRecord, 'id' | 'title_card_id'>,
    targetNodeId: string,
    targetHumanDecisionStage: string | null,
  ): Promise<boolean> {
    const titleCardId = workspace.title_card_id;
    if (!titleCardId || !targetNodeId) {
      return false;
    }

    const evidenceLoopbackNodes = new Set([
      'topic-selection.v1a.create-search-plan.v1',
      'topic-selection.v1a.record-search-run.v1',
      'topic-selection.v1a.build-evidence-map.v1',
    ]);

    if (targetHumanDecisionStage === 'evidence_landscape') {
      if (!evidenceLoopbackNodes.has(targetNodeId)) {
        return false;
      }
      const evCheckpoint = await this.deps.checkpointRepo
        .findCurrentCheckpoint(titleCardId, 'evidence_landscape')
        .catch(() => null);
      if (!evCheckpoint || evCheckpoint.status !== 'decided') {
        return false;
      }
      const evDecision = await this.deps.checkpointRepo
        .findDecisionByCheckpointId?.(evCheckpoint.research_checkpoint_id)
        .catch(() => null);
      return evDecision?.decision === 'loopback';
    }

    if (targetHumanDecisionStage === 'research_gap') {
      const gapCheckpoint = await this.deps.checkpointRepo
        .findCurrentCheckpoint(titleCardId, 'gap_selection')
        .catch(() => null);
      if (!gapCheckpoint || gapCheckpoint.status !== 'pending') {
        return false;
      }
      const openBlockingGapObjections = await this.listOpenBlockingGapObjections(titleCardId);
      const latestBlocking = openBlockingGapObjections[0] ?? null;

      // Case A: Blocking objection recorded on the current gap_selection snapshot -> allow ONLY
      // the exact native loopback steps for the recorded required_loopback target.
      if (latestBlocking && latestBlocking.target_snapshot_hash === gapCheckpoint.target_snapshot_hash) {
        const requiredLoopback = latestBlocking.required_loopback ?? 'evidence_landscape';
        if (requiredLoopback === 'evidence_landscape') {
          return evidenceLoopbackNodes.has(targetNodeId);
        }
        if (requiredLoopback === 'gap_selection') {
          return targetNodeId === 'topic-selection.v1a.generate-need-candidate.v1';
        }
        return false;
      }

      // Case B: Machine adjudication preparation for unadjudicated candidates on the current
      // EvidenceMap (initial or post-objection revision) before human gap confirmation.
      if (targetNodeId === 'topic-selection.v1a.validate-need-adjudication.v1') {
        const [maps, allCandidates, allAdjudications] = await Promise.all([
          this.deps.evidenceMapRepo.listEvidenceMapsByTitleCardId(titleCardId).catch(() => []),
          this.deps.needValidationRepo.listNeedCandidatesByTitleCardId(titleCardId).catch(() => []),
          this.deps.needValidationRepo.listAdjudicationResultsByTitleCardId(titleCardId).catch(() => []),
        ]);
        const currentMap = maps.find((m) => m.status === 'ready' && m.freshness_status === 'current');
        if (!currentMap) {
          return false;
        }
        const needCandidates = allCandidates.filter(
          (c) => c.evidence_map_ref?.ref_id === currentMap.evidence_map_id,
        );
        const currentCandidateIds = new Set(needCandidates.map((c) => c.need_candidate_id));
        const adjudications = allAdjudications.filter((adj) =>
          currentCandidateIds.has(adj.need_candidate_id),
        );
        const adjudicatedIds = new Set(adjudications.map((adj) => adj.need_candidate_id));
        const hasValidated = adjudications.some((adj) => adj.final_decision === 'validate');
        const hasUnadjudicated = needCandidates.some((c) => !adjudicatedIds.has(c.need_candidate_id));
        if (!hasValidated && hasUnadjudicated) {
          return true;
        }
        if (latestBlocking && latestBlocking.target_snapshot_hash !== gapCheckpoint.target_snapshot_hash) {
          const objMs = Date.parse(latestBlocking.created_at ?? '');
          const postCandidates = Number.isFinite(objMs)
            ? needCandidates.filter((c) => Date.parse(c.created_at ?? '') > objMs)
            : [];
          const postIds = new Set(postCandidates.map((c) => c.need_candidate_id));
          const hasPostValidated = adjudications.some(
            (adj) => postIds.has(adj.need_candidate_id) && adj.final_decision === 'validate',
          );
          const hasPostUnadjudicated = postCandidates.some((c) => !adjudicatedIds.has(c.need_candidate_id));
          return !hasPostValidated && hasPostUnadjudicated;
        }
      }
      return false;
    }

    return false;
  }

  private async resolveWorkflowAdvanceTargetRaw(
    workspace: Pick<PaperWorkspaceRecord, 'id' | 'title_card_id' | 'adopted_waiting_workflow_run_id'> & {
      lineage_kind?: PaperWorkspaceRecord['lineage_kind'];
      accepted_bridge_id?: string | null;
    },
    requestedRunId: string | null,
  ): Promise<ResolvedWorkflowAdvanceTarget | null> {
    if (!workspace.title_card_id) {
      return null;
    }
    // R6-P1-4: A workspace already bound to an accepted promotion bridge has a frozen topic-selection
    // lineage and must never advance newer TitleCard-wide v1a/v1b/v1c steps.
    if (workspace.lineage_kind === 'promoted_bridge' && workspace.accepted_bridge_id != null) {
      return null;
    }
    const titleCardId = workspace.title_card_id;
    const adoptedRunId = workspace.adopted_waiting_workflow_run_id?.trim() || null;

    // R25-P1-2 & R26-P1-2: For unbound workspaces with a currently confirmed research gap,
    // resolve implicit downstream v1b/v1c artifacts strictly against the intake(s) belonging to
    // that current gap's handoff bundle so historical v1b runs or historical v1c bundles can
    // never hijack, stall, or mask a newly confirmed gap (while preserving explicit adoptedRunId).
    const intakeSnapshots =
      (await this.deps.v1bIntakeRepo
        ?.listIntakeSnapshotsByTitleCardId?.(titleCardId)
        .catch(() => [])) ?? [];
    const currentValidatedNeed = !adoptedRunId
      ? await this.findCurrentValidatedNeedForTitleCard(titleCardId)
      : null;
    let currentMatchingBundle: Awaited<
      ReturnType<PaperWorkspaceWorkflowOrchestratorDeps['needValidationRepo']['listV1aToV1bInputBundlesByValidatedNeedId']>
    >[number] | null = null;
    let currentGapScoped = false;
    let currentGapRunIds: Set<string> | null = null;
    let currentGapIntakes = intakeSnapshots;
    if (!adoptedRunId && currentValidatedNeed) {
      currentGapScoped = true;
      const bundles = await this.deps.needValidationRepo
        .listV1aToV1bInputBundlesByValidatedNeedId(currentValidatedNeed.validated_need_id)
        .catch(() => []);
      currentMatchingBundle =
        bundles.find(
          (bundle) =>
            bundle.evidence_map_ref?.ref_id === currentValidatedNeed.evidence_map_ref?.ref_id
            && bundle.human_decision_ref?.ref_id === currentValidatedNeed.human_decision_id,
        ) ?? null;
      if (currentMatchingBundle) {
        currentGapIntakes = intakeSnapshots.filter(
          (snapshot) => snapshot.v1b_input_bundle_id === currentMatchingBundle!.v1b_input_bundle_id,
        );
        const bootstrapRunId = `v1b_run_${currentMatchingBundle.v1b_input_bundle_id}`;
        if (currentGapIntakes.length === 0) {
          const existingBootstrapRun = await this.deps.v1bRunCoordinator
            .getRunState(bootstrapRunId)
            .catch(() => null);
          if (!existingBootstrapRun?.title_card_id) {
            return {
              workflow_run_id: bootstrapRunId,
              expected_target_node_id: V1B_N1_NODE_ID,
              expected_source_hash: sha256Text(
                stableStringify({
                  mode: 'bootstrap_v1b',
                  title_card_id: titleCardId,
                  v1b_input_bundle_id: currentMatchingBundle.v1b_input_bundle_id,
                }),
              ),
              summary_hint: '基于已确认研究需求启动问题收敛与约束画像流程（N1）',
            };
          }
          currentGapRunIds = new Set([bootstrapRunId]);
        } else {
          currentGapRunIds = new Set(
            currentGapIntakes
              .map((snapshot) => snapshot.workflow_run_id)
              .filter((id): id is string => typeof id === 'string' && id.trim().length > 0),
          );
        }
      } else {
        // Confirmed gap has no V1aToV1bInputBundle yet — skip historical v1b/v1c lineages and fall
        // through to Step 4 so v1a publishes the fresh handoff bundle for the current gap.
        currentGapIntakes = [];
        currentGapRunIds = new Set();
      }
    } else if (!adoptedRunId) {
      // R28-P1-1: If an unbound workspace has an active/pending/unconfirmed v1a gap or EvidenceMap
      // decision, treat it as having no eligible historical v1b/v1c runs rather than resuming an
      // older superseded gap's v1b intake.
      const [maps, evCheckpoint, gapCheckpoint, openGapObj] = await Promise.all([
        this.deps.evidenceMapRepo?.listEvidenceMapsByTitleCardId?.(titleCardId).catch(() => []) ?? [],
        this.deps.checkpointRepo?.findCurrentCheckpoint?.(titleCardId, 'evidence_landscape').catch(() => null) ?? null,
        this.deps.checkpointRepo?.findCurrentCheckpoint?.(titleCardId, 'gap_selection').catch(() => null) ?? null,
        this.listOpenBlockingGapObjections(titleCardId),
      ]);
      if (
        maps.length > 0
        || evCheckpoint?.status === 'pending'
        || gapCheckpoint?.status === 'pending'
        || openGapObj.length > 0
      ) {
        currentGapScoped = true;
        currentGapIntakes = [];
        currentGapRunIds = new Set();
      }
    }

    // 1. v1c promotion handoff once a V1bToV1cInputBundle is published for the active lineage
    // (R14-P1-4: strictly scoped to adoptedRunId when bound; R26-P1-2: scoped to current gap when unbound)
    const v1cBundle =
      currentGapScoped && (!currentMatchingBundle || currentGapIntakes.length === 0)
        ? null
        : await this.findLatestV1bToV1cBundle(
            titleCardId,
            adoptedRunId,
            currentGapScoped && currentValidatedNeed
              ? {
                  allowedRunIds: currentGapRunIds ?? new Set(),
                  requiredValidatedNeedId: currentValidatedNeed.validated_need_id,
                }
              : undefined,
          );
    if (v1cBundle) {
      const existingGates = await this.deps.v1cPromotionGateRepo
        .listGateChecksByTitleCardId(titleCardId)
        .catch(() => []);
      const snapshot = await this.deps.v1cPromotionInputRepo
        .findSnapshotByBundleId(v1cBundle.v1b_to_v1c_input_bundle_id)
        .catch(() => null);
      if (!snapshot) {
        return {
          workflow_run_id: `v1c_promo:${v1cBundle.v1b_to_v1c_input_bundle_id}`,
          expected_target_node_id: 'topic-selection.v1c.create-promotion-input-snapshot.v1',
          expected_source_hash: sha256Text(
            stableStringify({
              mode: 'v1c_snapshot',
              title_card_id: titleCardId,
              v1b_to_v1c_input_bundle_id: v1cBundle.v1b_to_v1c_input_bundle_id,
              bundle_hash: v1cBundle.bundle_hash,
            }),
          ),
          summary_hint: '基于已发布的选题包创建立项输入快照（PromotionInputSnapshot）',
        };
      }
      const gateForSnapshot = existingGates.find(
        (g) => g.promotion_input_snapshot_id === snapshot.promotion_input_snapshot_id,
      );
      if (!gateForSnapshot && snapshot.closure_status === 'ready_for_gate') {
        const ids = this.deterministicV1cSupportIds(snapshot.promotion_input_snapshot_id);
        const existingSupport = await this.findExistingV1cSupportForSnapshot(
          snapshot.promotion_input_snapshot_id,
        );
        if (!existingSupport) {
          return {
            workflow_run_id: ids.workflowRunId,
            expected_target_node_id: 'topic-selection.v1c.create-promotion-decision-support.v1',
            expected_source_hash: sha256Text(
              stableStringify({
                mode: 'v1c_support',
                title_card_id: titleCardId,
                promotion_input_snapshot_id: snapshot.promotion_input_snapshot_id,
                promotion_input_snapshot_hash: snapshot.promotion_input_snapshot_hash,
              }),
            ),
            execution_spec: DEFAULT_CODEX_SPEC,
            requested_effects: deriveWorkflowTargetEffects(
              'topic-selection.v1c.create-promotion-decision-support.v1',
            ),
            summary_hint: '基于立项输入快照生成立项决策支持档案（PromotionDecisionSupport）',
          };
        }
        return {
          workflow_run_id: ids.workflowRunId,
          expected_target_node_id: 'topic-selection.v1c.create-promotion-gate-check.v1',
          expected_source_hash: sha256Text(
            stableStringify({
              mode: 'v1c_gate_check',
              title_card_id: titleCardId,
              promotion_decision_support_id:
                existingSupport.promotion_decision_support.promotion_decision_support_id,
            }),
          ),
          requested_effects: deriveWorkflowTargetEffects(
            'topic-selection.v1c.create-promotion-gate-check.v1',
          ),
          summary_hint: '执行立项门控检查以开启研究者立项决定（PromotionGateCheck）',
        };
      }
      // Promotion gate already exists (human gate active or already decided)
      return null;
    }

    // 2. Existing v1b workflow run (strictly honoring adopted_waiting_workflow_run_id, current-gap scope & ambiguity guard)
    const allWaitingRuns = await this.listWaitingV1bRunIds(titleCardId);
    const scopedWaitingRuns =
      currentGapScoped && currentGapRunIds
        ? allWaitingRuns.filter((runId) => currentGapRunIds!.has(runId))
        : allWaitingRuns;
    if (!adoptedRunId && scopedWaitingRuns.length > 1) {
      // Withhold broker advance while multiple waiting v1b runs remain disambiguation-pending
      return null;
    }

    const candidateRunIds = adoptedRunId
      ? [adoptedRunId]
      : currentGapScoped
        ? [
            ...(requestedRunId && currentGapRunIds?.has(requestedRunId) ? [requestedRunId] : []),
            ...(currentGapIntakes[0]?.workflow_run_id ? [currentGapIntakes[0].workflow_run_id] : []),
            ...(currentGapIntakes.length === 0 && currentGapRunIds ? [...currentGapRunIds] : []),
          ].filter((id, idx, arr): id is string => typeof id === 'string' && id.trim().length > 0 && arr.indexOf(id) === idx)
        : [requestedRunId, intakeSnapshots[0]?.workflow_run_id ?? null].filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0,
          );

    for (const candidateRunId of candidateRunIds) {
      const state = await this.deps.v1bRunCoordinator
        .getRunState(candidateRunId)
        .catch(() => null);
      if (!state || !state.title_card_id || state.title_card_id !== titleCardId) {
        continue;
      }
      // R6-P1-3: Derive retry targets directly from the native v1b halt frontier (covering
      // retryable N4 failures, N6 debate escalation/gate failures, N5->N4 more-options loopbacks,
      // and N8->N7 feedback re-entries) rather than only the N5->N4 special case!
      const retryTarget = this.resolveRetryTargetFromState(state);
      if (retryTarget) {
        const needsCodexForRetry =
          V1B_CODEX_CLI_MODEL_NODES.has(retryTarget.targetNodeId)
          || (retryTarget.targetNodeId === V1B_N7_NODE_ID
            && retryTarget.sourceNodeId === 'topic-selection.v1b.assess-topic-value.v1');
        const retryExecutionSpec = needsCodexForRetry ? DEFAULT_CODEX_SPEC : null;
        return {
          workflow_run_id: candidateRunId,
          expected_target_node_id: retryTarget.targetNodeId,
          expected_source_hash: computeV1bRunSourceHash(state),
          retry_node_id: retryTarget.targetNodeId,
          ...(retryExecutionSpec ? { execution_spec: retryExecutionSpec } : {}),
          requested_effects: deriveWorkflowTargetEffects(retryTarget.targetNodeId, {
            executionSpec: retryExecutionSpec,
          }),
          summary_hint:
            retryTarget.sourceNodeId === V1B_N5_NODE_ID && retryTarget.targetNodeId === V1B_N4_NODE_ID
              ? '按 N5 补充切片要求重新生成候选研究切片（N4）'
              : `按原生回退/重试前沿重新执行节点（${retryTarget.targetNodeId}）`,
        };
      }
      if (this.deps.v1bRunCoordinator.inspectPendingHalt?.(state)) {
        // Non-retryable native halt (e.g. human review / wait / N9 human refinement) -> stop for human
        return null;
      }
      if (state.run_complete || !state.next_node_id) {
        continue;
      }
      if (V1B_HUMAN_HALT_NODES.has(state.next_node_id)) {
        // Human gate active — researcher must act via inline gate card
        return null;
      }
      const n7RecoveryKind =
        state.next_node_id === V1B_N7_NODE_ID && state.recovery_frontier != null
          ? await this.deps.v1bRunCoordinator
              .classifyPendingN7Recovery(candidateRunId)
              .catch(() => null)
          : null;
      const needsCodexSpec =
        V1B_CODEX_CLI_MODEL_NODES.has(state.next_node_id)
        || (state.next_node_id === V1B_N7_NODE_ID && n7RecoveryKind === 'substantive');
      const nextExecutionSpec = needsCodexSpec ? DEFAULT_CODEX_SPEC : null;
      return {
        workflow_run_id: candidateRunId,
        expected_target_node_id: state.next_node_id,
        expected_source_hash: computeV1bRunSourceHash(state),
        ...(nextExecutionSpec ? { execution_spec: nextExecutionSpec } : {}),
        requested_effects: deriveWorkflowTargetEffects(state.next_node_id, {
          n7RecoveryKind,
          executionSpec: nextExecutionSpec,
        }),
        summary_hint: `推进当前研究工作流下一步（${state.next_node_id}）`,
      };
    }

    // 3. An explicitly adopted v1b workspace stays pinned to its adopted lineage and never falls
    // through into TitleCard-wide v1a progression or unrelated gap bootstraps.
    if (adoptedRunId) {
      return null;
    }

    // 4. v1a step-by-step native progression from brand-new TitleCard up to V1aToV1bInputBundle
    const existingSeeds = await this.deps.searchResourceRepo
      .listTopicSeedsByTitleCardId(titleCardId)
      .catch(() => []);
    if (existingSeeds.length === 0) {
      const titleCard = await this.deps.titleCardService.getTitleCard(titleCardId).catch(() => null);
      if (!titleCard) return null;
      return {
        workflow_run_id: `v1a_seed:${titleCardId}`,
        expected_target_node_id: 'topic-selection.v1a.bootstrap-topic-seed.v1',
        expected_source_hash: sha256Text(
          stableStringify({
            mode: 'bootstrap_v1a_seed',
            title_card_id: titleCardId,
            working_title: titleCard.working_title,
            brief: titleCard.brief,
          }),
        ),
        summary_hint: '根据当前论文工作标题与研究简介初始化选题种子（TopicSeed）',
      };
    }

    // 4b. If human already confirmed a current-lineage ValidatedNeed, publish V1aToV1bInputBundle
    if (currentValidatedNeed) {
      const existingBundles = await this.deps.needValidationRepo
        .listV1aToV1bInputBundlesByValidatedNeedId(currentValidatedNeed.validated_need_id)
        .catch(() => []);
      const matchingExistingBundle = existingBundles.find(
        (bundle) =>
          bundle.evidence_map_ref?.ref_id === currentValidatedNeed.evidence_map_ref?.ref_id
          && bundle.human_decision_ref?.ref_id === currentValidatedNeed.human_decision_id,
      );
      if (!matchingExistingBundle) {
        return {
          workflow_run_id: `v1a_bundle:${currentValidatedNeed.validated_need_id}`,
          expected_target_node_id: 'topic-selection.v1a.publish-v1b-input-bundle.v1',
          expected_source_hash: sha256Text(
            stableStringify({
              mode: 'v1a_publish_v1b_bundle',
              title_card_id: titleCardId,
              validated_need_id: currentValidatedNeed.validated_need_id,
            }),
          ),
          summary_hint: '发布 v1a 到 v1b 的已确认研究需求交接包',
        };
      }
      return null;
    }

    // 4c. SearchPlan (with LiteratureResourcePoolSnapshot from TitleCard evidence basket)
    const latestSeed = existingSeeds[0]!;
    const searchPlans = await this.deps.searchResourceRepo
      .listSearchPlansByTitleCardId(titleCardId)
      .catch(() => []);
    if (searchPlans.length === 0) {
      const basket = await this.deps.titleCardService.getEvidenceBasket(titleCardId).catch(() => null);
      const basketIds = (basket?.items ?? []).map((item) => item.literature_id).sort();
      return {
        workflow_run_id: `v1a_plan:${latestSeed.topic_seed_id}`,
        expected_target_node_id: 'topic-selection.v1a.create-search-plan.v1',
        expected_source_hash: sha256Text(
          stableStringify({
            mode: 'v1a_create_search_plan',
            title_card_id: titleCardId,
            topic_seed_id: latestSeed.topic_seed_id,
            basket_ids: basketIds,
          }),
        ),
        summary_hint: '基于证据篮快照创建初始检索与覆盖计划（SearchPlan）',
      };
    }

    const buildCreateSearchPlanTarget = async (summaryHint: string): Promise<ResolvedWorkflowAdvanceTarget> => {
      const basket = await this.deps.titleCardService
        .getEvidenceBasket(titleCardId)
        .catch(() => ({ items: [] as Array<{ literature_id: string }> }));
      const basketIds = (basket?.items ?? []).map((item) => item.literature_id).sort();
      return {
        workflow_run_id: `v1a_plan:${latestSeed.topic_seed_id}`,
        expected_target_node_id: 'topic-selection.v1a.create-search-plan.v1',
        expected_source_hash: sha256Text(
          stableStringify({
            mode: 'v1a_create_search_plan',
            title_card_id: titleCardId,
            topic_seed_id: latestSeed.topic_seed_id,
            basket_ids: basketIds,
          }),
        ),
        summary_hint: summaryHint,
      };
    };

    // 4d. SearchRun for the latest SearchPlan
    const latestPlan = searchPlans[0]!;
    const searchRun = await this.deps.searchResourceRepo
      .findSearchRunBySearchPlanId(latestPlan.search_plan_id)
      .catch(() => null);
    if (!searchRun) {
      return {
        workflow_run_id: `v1a_run:${latestPlan.search_plan_id}`,
        expected_target_node_id: 'topic-selection.v1a.record-search-run.v1',
        expected_source_hash: sha256Text(
          stableStringify({
            mode: 'v1a_record_search_run',
            title_card_id: titleCardId,
            search_plan_id: latestPlan.search_plan_id,
          }),
        ),
        summary_hint: '记录检索执行与证据覆盖绑定结果（SearchRun）',
      };
    }

    // 4e. Build current EvidenceMap (and recover stale PDF paragraph bindings or active evidence_landscape loopbacks)
    const evidenceMaps = await this.deps.evidenceMapRepo
      .listEvidenceMapsByTitleCardId(titleCardId)
      .catch(() => []);
    const currentEvidenceMap =
      evidenceMaps.find((m) => m.status === 'ready' && m.freshness_status === 'current') ?? null;

    const buildEvidenceMapTargetForRun = (
      runId: string,
      summaryHint = '从检索运行构建可溯源证据版图（EvidenceMap）',
    ): ResolvedWorkflowAdvanceTarget => ({
      workflow_run_id: `v1a_emap:${runId}`,
      expected_target_node_id: 'topic-selection.v1a.build-evidence-map.v1',
      expected_source_hash: sha256Text(
        stableStringify({
          mode: 'v1a_build_evidence_map',
          title_card_id: titleCardId,
          search_run_id: runId,
        }),
      ),
      execution_spec: DEFAULT_CODEX_SPEC,
      summary_hint: summaryHint,
    });

    if (!currentEvidenceMap) {
      // R15-P2-3: If bound fulltext paragraphs in this SearchRun were replaced by a newer PDF
      // reprocessing, refresh via a new SearchPlan/SearchRun instead of looping on a broken run.
      if (await this.isSearchRunParagraphBindingStale(searchRun)) {
        return buildCreateSearchPlanTarget('已检测到全文段落修订更新，重新创建检索计划与绑定快照（SearchPlan）');
      }
      return buildEvidenceMapTargetForRun(searchRun.search_run_id);
    }

    // 4f. Assess EvidenceStrength (opens evidence_landscape human checkpoint)
    const strengths = await this.deps.evidenceMapRepo
      .listEvidenceStrengthAssessmentsByEvidenceMapId(currentEvidenceMap.evidence_map_id)
      .catch(() => []);
    if (strengths.length === 0) {
      return {
        workflow_run_id: `v1a_strength:${currentEvidenceMap.evidence_map_id}`,
        expected_target_node_id: 'topic-selection.v1a.assess-evidence-strength.v1',
        expected_source_hash: sha256Text(
          stableStringify({
            mode: 'v1a_assess_evidence_strength',
            title_card_id: titleCardId,
            evidence_map_id: currentEvidenceMap.evidence_map_id,
          }),
        ),
        summary_hint: '评估当前证据版图强弱并开启证据格局人工审阅门控',
      };
    }

    // Stop if evidence_landscape checkpoint is pending or decided hold/reject;
    // R15-P2-1: Route decided 'loopback' to its selected upstream target ('search_plan' or 'evidence_map').
    const evCheckpoint = await this.deps.checkpointRepo
      .findCurrentCheckpoint(titleCardId, 'evidence_landscape')
      .catch(() => null);
    if (evCheckpoint && evCheckpoint.status === 'pending') {
      return null;
    }
    if (
      evCheckpoint
      && evCheckpoint.status === 'decided'
      && evCheckpoint.research_checkpoint_id
      && (!evCheckpoint.target_ref?.ref_id || evCheckpoint.target_ref.ref_id === currentEvidenceMap.evidence_map_id)
    ) {
      const evDecision = await this.deps.checkpointRepo
        .findDecisionByCheckpointId?.(evCheckpoint.research_checkpoint_id)
        .catch(() => null);
      if (evDecision && evDecision.decision === 'loopback') {
        const loopbackTarget = evDecision.loopback_target ?? 'search_plan';
        if (loopbackTarget === 'search_plan') {
          const decidedAtMs = Date.parse(evDecision.created_at ?? evCheckpoint.decided_at ?? '');
          const planCreatedAtMs = Date.parse(latestPlan.created_at ?? '');
          const planPredatesLoopback =
            latestPlan.search_plan_id === currentEvidenceMap.search_plan_ref?.ref_id
            || (Number.isFinite(decidedAtMs) && Number.isFinite(planCreatedAtMs) && planCreatedAtMs <= decidedAtMs);
          if (planPredatesLoopback) {
            return buildCreateSearchPlanTarget('按证据景观回退决定重新制定检索计划（SearchPlan）');
          }
          // A newer SearchPlan & SearchRun already landed after loopback: rebuild EvidenceMap against it
          if (await this.isSearchRunParagraphBindingStale(searchRun)) {
            return buildCreateSearchPlanTarget('已检测到全文段落修订更新，重新创建检索计划与绑定快照（SearchPlan）');
          }
          return buildEvidenceMapTargetForRun(
            searchRun.search_run_id,
            '基于回退后的最新检索运行重建证据版图（EvidenceMap）',
          );
        }
        if (loopbackTarget === 'evidence_map') {
          if (await this.isSearchRunParagraphBindingStale(searchRun)) {
            return buildCreateSearchPlanTarget('已检测到全文段落修订更新，重新创建检索计划与绑定快照（SearchPlan）');
          }
          return buildEvidenceMapTargetForRun(
            searchRun.search_run_id,
            '按证据景观回退决定重建证据版图（EvidenceMap）',
          );
        }
        return null;
      }
      if (evDecision && evDecision.decision !== 'advance') {
        return null;
      }
    }

    // 4g. Generate NeedCandidate batch after evidence_landscape human review advances
    // R8-P1-4: Scope both need generation and adjudication strictly to the CURRENT evidence map
    // so retired map candidates/adjudications never block or hijack a replacement evidence map!
    const allNeedCandidates = await this.deps.needValidationRepo
      .listNeedCandidatesByTitleCardId(titleCardId)
      .catch(() => []);
    const needCandidates = allNeedCandidates.filter(
      (candidate) => candidate.evidence_map_ref?.ref_id === currentEvidenceMap.evidence_map_id,
    );
    if (needCandidates.length === 0) {
      return {
        workflow_run_id: `v1a_need:${currentEvidenceMap.evidence_map_id}`,
        expected_target_node_id: 'topic-selection.v1a.generate-need-candidate.v1',
        expected_source_hash: sha256Text(
          stableStringify({
            mode: 'v1a_generate_need_candidate',
            title_card_id: titleCardId,
            evidence_map_id: currentEvidenceMap.evidence_map_id,
            evidence_strength_id: strengths[0]!.evidence_strength_assessment_id,
          }),
        ),
        execution_spec: DEFAULT_CODEX_SPEC,
        summary_hint: '基于已审阅的证据版图生成候选研究缺口（NeedCandidate）',
      };
    }

    // 4h. Validate Need Adjudication & R23-P1-1 blocking gap objection loopback routing
    const gapCheckpoint = await this.deps.checkpointRepo
      .findCurrentCheckpoint(titleCardId, 'gap_selection')
      .catch(() => null);
    const openBlockingGapObjections = await this.listOpenBlockingGapObjections(titleCardId);
    const latestBlockingGapObjection = openBlockingGapObjections[0] ?? null;

    // R23-P1-1: If the researcher recorded a blocking objection on the current gap_selection
    // checkpoint and no revised checkpoint snapshot has materialized yet, route directly to the
    // selected native loopback target so the operator produces the required revision.
    if (
      gapCheckpoint
      && gapCheckpoint.status === 'pending'
      && latestBlockingGapObjection
      && latestBlockingGapObjection.target_snapshot_hash === gapCheckpoint.target_snapshot_hash
    ) {
      const requiredLoopback = latestBlockingGapObjection.required_loopback ?? 'evidence_landscape';
      if (requiredLoopback === 'evidence_landscape') {
        const objCreatedAtMs = Date.parse(latestBlockingGapObjection.created_at ?? '');
        const planCreatedAtMs = Date.parse(latestPlan.created_at ?? '');
        const planPredatesObjection =
          latestPlan.search_plan_id === currentEvidenceMap.search_plan_ref?.ref_id
          || (Number.isFinite(objCreatedAtMs) && Number.isFinite(planCreatedAtMs) && planCreatedAtMs <= objCreatedAtMs);
        if (planPredatesObjection) {
          return buildCreateSearchPlanTarget('按研究需求阻断异议回退：重新制定检索计划并补充证据（SearchPlan）');
        }
        if (await this.isSearchRunParagraphBindingStale(searchRun)) {
          return buildCreateSearchPlanTarget('已检测到全文段落修订更新，重新创建检索计划与绑定快照（SearchPlan）');
        }
        return buildEvidenceMapTargetForRun(
          searchRun.search_run_id,
          '按研究需求阻断异议回退：基于新检索重建证据版图（EvidenceMap）',
        );
      }
      if (requiredLoopback === 'gap_selection') {
        return {
          workflow_run_id: `v1a_need_loopback:${currentEvidenceMap.evidence_map_id}:${latestBlockingGapObjection.research_objection_id}`,
          expected_target_node_id: 'topic-selection.v1a.generate-need-candidate.v1',
          expected_source_hash: sha256Text(
            stableStringify({
              mode: 'v1a_generate_need_candidate',
              title_card_id: titleCardId,
              evidence_map_id: currentEvidenceMap.evidence_map_id,
              evidence_strength_id: strengths[0]!.evidence_strength_assessment_id,
              loopback_objection_id: latestBlockingGapObjection.research_objection_id,
              loopback_checkpoint_id: gapCheckpoint.research_checkpoint_id,
              loopback_checkpoint_snapshot_hash: gapCheckpoint.target_snapshot_hash,
            }),
          ),
          execution_spec: DEFAULT_CODEX_SPEC,
          summary_hint: '按研究需求阻断异议回退：重新生成候选研究缺口（NeedCandidate）',
        };
      }
    }

    // (R15-P2-2: keep adjudicating remaining unadjudicated candidates until at least one candidate
    // has a 'validate' adjudication — or after a gap_selection loopback, at least one revised
    // candidate created after the blocking objection is adjudicated.)
    const currentCandidateIds = new Set(needCandidates.map((c) => c.need_candidate_id));
    const allAdjudications = await this.deps.needValidationRepo
      .listAdjudicationResultsByTitleCardId(titleCardId)
      .catch(() => []);
    const adjudications = allAdjudications.filter(
      (adj) => currentCandidateIds.has(adj.need_candidate_id),
    );
    const adjudicatedCandidateIds = new Set(adjudications.map((adj) => adj.need_candidate_id));
    const objectionTimeMs = latestBlockingGapObjection
      ? Date.parse(latestBlockingGapObjection.created_at ?? '')
      : Number.NaN;
    const postObjectionCandidates =
      latestBlockingGapObjection
      && gapCheckpoint
      && latestBlockingGapObjection.target_snapshot_hash !== gapCheckpoint.target_snapshot_hash
      && Number.isFinite(objectionTimeMs)
        ? needCandidates.filter((c) => Date.parse(c.created_at ?? '') > objectionTimeMs)
        : [];
    const postObjectionCandidateIds = new Set(postObjectionCandidates.map((c) => c.need_candidate_id));
    const hasPostObjectionValidated =
      postObjectionCandidates.length > 0
      && adjudications.some(
        (adj) => postObjectionCandidateIds.has(adj.need_candidate_id) && adj.final_decision === 'validate',
      );
    const nextPostObjectionUnadjudicated =
      postObjectionCandidates.find((c) => !adjudicatedCandidateIds.has(c.need_candidate_id)) ?? null;
    const hasValidatedAdjudication = adjudications.some((adj) => adj.final_decision === 'validate');
    const nextUnadjudicatedCandidate =
      (!hasPostObjectionValidated && nextPostObjectionUnadjudicated)
      || (!hasValidatedAdjudication
        ? (needCandidates.find((candidate) => !adjudicatedCandidateIds.has(candidate.need_candidate_id)) ?? null)
        : null);
    if (nextUnadjudicatedCandidate) {
      return {
        workflow_run_id: `v1a_adj:${nextUnadjudicatedCandidate.need_candidate_id}`,
        expected_target_node_id: 'topic-selection.v1a.validate-need-adjudication.v1',
        expected_source_hash: sha256Text(
          stableStringify({
            mode: 'v1a_validate_need_adjudication',
            title_card_id: titleCardId,
            need_candidate_id: nextUnadjudicatedCandidate.need_candidate_id,
          }),
        ),
        execution_spec: DEFAULT_CODEX_SPEC,
        summary_hint: '执行研究缺口裁决并开启缺口选择人工确认门控',
      };
    }

    // Waiting for human confirmation at gap_selection gate
    return null;
  }

  async dispatchWorkflowAdvance(
    dispatchInput: WorkflowAdvanceDispatchInput,
  ): Promise<Record<string, unknown>> {
    if (!dispatchInput.title_card_id) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Workspace has no bound title_card_id for topic-selection workflow dispatch.',
      );
    }
    const titleCardId = dispatchInput.title_card_id;
    const target = dispatchInput.expected_target_node_id;

    // R6-P1-1: Non-v1b steps (v1a / v1c) serialize per workspace, validate the live pending
    // frontier BEFORE consuming the approval / claiming the command ledger, and reject stale approvals.
    if (target.startsWith('topic-selection.v1a.') || target.startsWith('topic-selection.v1c.')) {
      return this.withWorkspaceAdvanceLock(dispatchInput.workspace_id, async () => {
        if (dispatchInput.onFrontierValidated) {
          const liveWorkspace = await this.deps.workspaceRepo.findWorkspaceById(
            dispatchInput.workspace_id,
          );
          if (!liveWorkspace) {
            throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${dispatchInput.workspace_id}" not found.`);
          }
          const liveTarget = await this.resolveWorkflowAdvanceTarget(
            {
              ...liveWorkspace,
              title_card_id: liveWorkspace.title_card_id ?? titleCardId,
            },
            dispatchInput.workflow_run_id,
          );
          if (
            !liveTarget
            || liveTarget.expected_target_node_id !== target
            || liveTarget.expected_source_hash !== dispatchInput.expected_source_hash
          ) {
            throw new AppError(
              409,
              'PROPOSAL_STALE',
              `Workflow frontier moved from "${target}" to "${liveTarget?.expected_target_node_id ?? 'none'}" before approval.`,
            );
          }
          await dispatchInput.onFrontierValidated();
        }
        return this.dispatchNonV1bAdvance(dispatchInput, titleCardId, target);
      });
    }

    return this.dispatchV1bAdvance(dispatchInput, titleCardId, target);
  }

  private async dispatchNonV1bAdvance(
    dispatchInput: WorkflowAdvanceDispatchInput,
    titleCardId: string,
    target: string,
  ): Promise<Record<string, unknown>> {
    // --- v1a paths ---
    if (target === 'topic-selection.v1a.bootstrap-topic-seed.v1') {
      const existingSeeds = await this.deps.searchResourceRepo.listTopicSeedsByTitleCardId(titleCardId);
      if (existingSeeds.length > 0) {
        throw new AppError(409, 'PROPOSAL_STALE', 'TopicSeed has already been initialized for this TitleCard.');
      }
      const titleCard = await this.deps.titleCardService.getTitleCard(titleCardId);
      const currentHash = sha256Text(
        stableStringify({
          mode: 'bootstrap_v1a_seed',
          title_card_id: titleCardId,
          working_title: titleCard.working_title,
          brief: titleCard.brief,
        }),
      );
      if (currentHash !== dispatchInput.expected_source_hash) {
        throw new AppError(409, 'PROPOSAL_STALE', 'TitleCard changed between proposal preview and approval.');
      }
      const seed = await this.deps.searchResourceService.createTopicSeedFromTitleCard({
        title_card_id: titleCardId,
        workspace_id: dispatchInput.workspace_id,
        intent_summary: titleCard.brief.trim() || titleCard.working_title.trim(),
        created_by: 'system',
      });
      return {
        mode: 'bootstrap_v1a_seed',
        title_card_id: titleCardId,
        topic_seed_id: seed.topic_seed_id,
        expected_target_node_id: target,
        steps_executed: 1,
      };
    }

    if (target === 'topic-selection.v1a.create-search-plan.v1') {
      const seeds = await this.deps.searchResourceRepo.listTopicSeedsByTitleCardId(titleCardId);
      const latestSeed = seeds[0];
      if (!latestSeed) {
        throw new AppError(409, 'PROPOSAL_STALE', 'No TopicSeed exists for SearchPlan creation.');
      }
      const basket = await this.deps.titleCardService.getEvidenceBasket(titleCardId);
      const basketIds = basket.items.map((item) => item.literature_id).sort();
      const currentHash = sha256Text(
        stableStringify({
          mode: 'v1a_create_search_plan',
          title_card_id: titleCardId,
          topic_seed_id: latestSeed.topic_seed_id,
          basket_ids: basketIds,
        }),
      );
      if (currentHash !== dispatchInput.expected_source_hash) {
        throw new AppError(409, 'PROPOSAL_STALE', 'Evidence basket or TopicSeed changed before approval.');
      }
      if (basket.items.length === 0) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          '创建检索计划前，请先在文献库中将至少一篇文献加入当前论文的证据篮。',
        );
      }
      const snapshot = await this.deps.searchResourceService.createLiteratureResourcePoolSnapshot({
        workspace_id: dispatchInput.workspace_id,
        title_card_id: titleCardId,
        topic_seed_id: latestSeed.topic_seed_id,
        source_scope: 'title_card_evidence_basket',
        created_by: 'system',
      });
      const focus = latestSeed.working_title.trim() || latestSeed.intent_summary.trim();
      const refs = snapshot.literature_refs.slice(0, 8);
      const roleIntents: Array<{ role: 'support' | 'challenge' | 'baseline' | 'context'; label: string }> = [
        { role: 'support', label: `supporting evidence for ${focus}` },
        { role: 'challenge', label: `counter-evidence and limitations for ${focus}` },
        { role: 'baseline', label: `comparison baselines for ${focus}` },
        { role: 'context', label: `problem context and setting for ${focus}` },
      ];
      const createdPlan = await this.deps.searchResourceService.createSearchPlan({
        workspace_id: dispatchInput.workspace_id,
        title_card_id: titleCardId,
        topic_seed_id: latestSeed.topic_seed_id,
        literature_resource_pool_snapshot_id: snapshot.literature_resource_pool_snapshot_id,
        query_intents: roleIntents.map((r) => r.label),
        coverage_intents: roleIntents.map((r, idx) => ({
          coverage_key: `${r.role}-${idx + 1}`,
          intent_type: r.role,
          query: r.label,
          expected_evidence_role: r.role,
          rationale: `Grounded ${r.role} coverage intent for ${focus}.`,
          required: true,
          priority: idx,
          target_source_types: ['paper'],
          refs,
        })),
        created_by: 'system',
      });
      return {
        mode: 'v1a_create_search_plan',
        title_card_id: titleCardId,
        literature_resource_pool_snapshot_id: snapshot.literature_resource_pool_snapshot_id,
        search_plan_id: createdPlan.search_plan.search_plan_id,
        steps_executed: 1,
      };
    }

    if (target === 'topic-selection.v1a.record-search-run.v1') {
      const plans = await this.deps.searchResourceRepo.listSearchPlansByTitleCardId(titleCardId);
      const latestPlan = plans[0];
      if (!latestPlan) {
        throw new AppError(409, 'PROPOSAL_STALE', 'No SearchPlan found to record SearchRun.');
      }
      const currentHash = sha256Text(
        stableStringify({
          mode: 'v1a_record_search_run',
          title_card_id: titleCardId,
          search_plan_id: latestPlan.search_plan_id,
        }),
      );
      if (currentHash !== dispatchInput.expected_source_hash) {
        throw new AppError(409, 'PROPOSAL_STALE', 'SearchPlan changed between proposal preview and approval.');
      }
      const snapshot = await this.deps.searchResourceRepo.findLiteratureResourcePoolSnapshotById(
        latestPlan.literature_snapshot_ref.ref_id,
      );
      if (!snapshot || snapshot.literature_refs.length === 0) {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'SearchPlan literature snapshot is missing or empty.');
      }
      const rowIntents = await this.deps.searchResourceRepo.listCoverageRowIntentsBySearchPlanId(
        latestPlan.search_plan_id,
      );
      const snapshotSourceRefById = new Map(
        snapshot.content_source_refs.map((ref) => [ref.ref_id, ref]),
      );
      // R7-P2-4 & R12-P2-4: Bind each basket literature record strictly to its OWN source records
      // from the snapshot (never sharing Paper A's literature_source refs onto Paper B). When a
      // paper has verified authoritative PDF paragraphs, emit ONE deterministic canonical verified
      // literature_source ref for that paper in evidence_map_input_refs so multi-source PDF-only
      // records satisfy TopicSelectionV1aCodexContextService's unambiguous single-source invariant.
      const MAX_BOUND_PARAGRAPHS_PER_PAPER = 24;
      const perPaperSourceRefs = new Map<string, TopicSelectionFunctionalRef[]>();
      const boundParagraphRefs: TopicSelectionFunctionalRef[] = [];
      const selectedInputSourceRefs: TopicSelectionFunctionalRef[] = [];
      const claimedOwnSourceIds = new Set<string>();
      for (const litRef of snapshot.literature_refs) {
        if (this.deps.literatureRepo) {
          const ownSources = await this.deps.literatureRepo
            .listSourcesByLiteratureId(litRef.ref_id)
            .catch(() => []);
          for (const source of ownSources) {
            claimedOwnSourceIds.add(source.id);
          }
          const matchedRefs = ownSources
            .map((source) => snapshotSourceRefById.get(source.id))
            .filter((ref): ref is TopicSelectionFunctionalRef => Boolean(ref));
          const paperParagraphRefs: TopicSelectionFunctionalRef[] = [];
          // R10-P1-1, R11-P1-3 & R12-P2-4: Bind eligible, checksum-verified fulltext_paragraph refs
          // ONLY from a document proven to belong to the authoritative current raw_fulltext asset
          // generation (never from a superseded PDF or unverified legacy document), supporting
          // records with 1 OR MORE literature_source rows.
          if (
            matchedRefs.length >= 1
            && this.deps.literatureRepo.listContentAssetsByLiteratureId
            && this.deps.literatureRepo.listFulltextDocumentsByLiteratureId
            && this.deps.literatureRepo.listFulltextParagraphsByDocumentId
          ) {
            const assets = await this.deps.literatureRepo
              .listContentAssetsByLiteratureId(litRef.ref_id)
              .catch(() => []);
            const authoritative = selectAuthoritativeRawFulltextAssetFromList(assets);
            if (authoritative.ok) {
              const documents = await this.deps.literatureRepo
                .listFulltextDocumentsByLiteratureId(litRef.ref_id)
                .catch(() => []);
              const docParagraphEntries = await Promise.all(
                documents.map(async (document) => ({
                  document,
                  paragraphs: await this.deps.literatureRepo!
                    .listFulltextParagraphsByDocumentId!(document.id)
                    .catch(() => []),
                })),
              );
              const refIdCounts = new Map<string, number>();
              for (const { paragraphs } of docParagraphEntries) {
                for (const p of paragraphs) {
                  refIdCounts.set(p.id, (refIdCounts.get(p.id) ?? 0) + 1);
                  if (p.paragraphId && p.paragraphId !== p.id) {
                    refIdCounts.set(p.paragraphId, (refIdCounts.get(p.paragraphId) ?? 0) + 1);
                  }
                }
              }
              const sortedDocs = [...docParagraphEntries].sort((a, b) =>
                b.document.updatedAt.localeCompare(a.document.updatedAt),
              );
              for (const { document, paragraphs } of sortedDocs) {
                if (!['READY', 'PARTIAL_READY'].includes(document.status)) continue;
                if (!fulltextDocumentMatchesAuthoritativeAsset(document, authoritative.asset)) continue;
                const normalizedText =
                  document.normalizedText
                  ?? (document.normalizedTextPath
                    ? await readUnprotectedFile(document.normalizedTextPath)
                        .then((buf) => buf.toString('utf8'))
                        .catch(() => null)
                    : null);
                if (!normalizedText?.trim() || document.normalizedTextChecksum !== sha256Text(normalizedText)) {
                  continue;
                }
                const normalizedWs = normalizedText.replace(/\s+/g, ' ');
                const verifiedRefs: TopicSelectionFunctionalRef[] = [];
                for (const paragraph of paragraphs) {
                  if (verifiedRefs.length >= MAX_BOUND_PARAGRAPHS_PER_PAPER) break;
                  const trimmed = paragraph.text.trim();
                  if (!trimmed || paragraph.checksum !== sha256Text(paragraph.text)) continue;
                  if (!normalizedWs.includes(paragraph.text.replace(/\s+/g, ' ').trim())) continue;
                  if ((refIdCounts.get(paragraph.id) ?? 0) !== 1) continue;
                  verifiedRefs.push({
                    ref_type: 'fulltext_paragraph',
                    ref_id: paragraph.id,
                    title_card_id: titleCardId,
                    version_id: null,
                  });
                }
                if (verifiedRefs.length > 0) {
                  paperParagraphRefs.push(...verifiedRefs);
                  break;
                }
              }
            }
          }
          boundParagraphRefs.push(...paperParagraphRefs);
          const effectivePaperSourceRefs =
            paperParagraphRefs.length > 0 && matchedRefs.length > 1
              ? [matchedRefs[0]!]
              : matchedRefs;
          selectedInputSourceRefs.push(...effectivePaperSourceRefs);
          perPaperSourceRefs.set(litRef.ref_id, [...effectivePaperSourceRefs, ...paperParagraphRefs]);
        } else {
          perPaperSourceRefs.set(litRef.ref_id, []);
        }
      }
      const evidenceMapSourceRefs = this.deps.literatureRepo
        ? [
            ...selectedInputSourceRefs,
            ...snapshot.content_source_refs.filter((ref) => !claimedOwnSourceIds.has(ref.ref_id)),
          ]
        : snapshot.content_source_refs;
      // Record curated basket honestly as seeded_resource input without fabricating
      // live retrieval hits or claiming unverified coverage intents are satisfied.
      const contextIntent =
        rowIntents.find((intent) => intent.expected_evidence_role === 'context') ?? rowIntents[0];
      const runResult = await this.deps.searchResourceService.recordSearchRun({
        workspace_id: dispatchInput.workspace_id,
        title_card_id: titleCardId,
        search_plan_id: latestPlan.search_plan_id,
        literature_resource_pool_snapshot_id: snapshot.literature_resource_pool_snapshot_id,
        run_kind: 'manual_import',
        run_status: 'partial',
        query_provenance: rowIntents.map((intent) => ({
          coverage_key: intent.coverage_key,
          query: intent.query,
          source: 'paper_workspace_curated_basket',
          executed: false,
        })),
        result_accounting: {
          total_result_count: snapshot.literature_refs.length,
          unique_literature_count: snapshot.literature_refs.length,
          duplicate_result_count: 0,
          failed_source_count: 0,
          skipped_source_count: 0,
        },
        source_health_summary: {
          source_count: snapshot.content_source_refs.length,
          failed_source_count: 0,
          warning_codes: ['CURATED_BASKET_LIVE_SEARCH_NOT_EXECUTED'],
        },
        dedup_summary: {
          duplicate_groups: 0,
          canonical_work_refs: snapshot.literature_refs,
        },
        evidence_map_input_refs: [
          ...snapshot.literature_refs,
          ...evidenceMapSourceRefs,
          ...boundParagraphRefs,
        ],
        coverage_observations: rowIntents.map((intent) => ({
          coverage_row_intent_id: intent.coverage_row_intent_id,
          status: 'not_run' as const,
          result_count: 0,
          source_count: 0,
          missing_reason_codes: ['CURATED_BASKET_LIVE_SEARCH_NOT_EXECUTED'],
          notes: 'Curated basket recorded as seeded input; live retrieval queries were not executed.',
        })),
        evidence_bindings: contextIntent
          ? snapshot.literature_refs.map((litRef) => ({
              coverage_row_intent_id: contextIntent.coverage_row_intent_id,
              literature_ref: litRef,
              source_refs: perPaperSourceRefs.get(litRef.ref_id) ?? [],
              binding_kind: 'seeded_resource' as const,
              result_rank: null,
            }))
          : [],
        coverage_assessments: rowIntents.map((intent) => ({
          coverage_row_intent_id: intent.coverage_row_intent_id,
          verdict: 'missing' as const,
          issue_codes: ['UNVERIFIED_BASKET_COVERAGE'],
          confidence: null,
          assessed_by: 'system' as const,
        })),
        coverage_risk_acceptances: [],
        created_by: 'system',
      });
      return {
        mode: 'v1a_record_search_run',
        title_card_id: titleCardId,
        search_run_id: runResult.search_run.search_run_id,
        steps_executed: 1,
      };
    }

    if (target === 'topic-selection.v1a.build-evidence-map.v1') {
      const plans = await this.deps.searchResourceRepo.listSearchPlansByTitleCardId(titleCardId);
      const latestPlan = plans[0];
      const searchRun = latestPlan
        ? await this.deps.searchResourceRepo.findSearchRunBySearchPlanId(latestPlan.search_plan_id)
        : null;
      if (!latestPlan || !searchRun) {
        throw new AppError(409, 'PROPOSAL_STALE', 'No SearchRun found to build EvidenceMap.');
      }
      const currentHash = sha256Text(
        stableStringify({
          mode: 'v1a_build_evidence_map',
          title_card_id: titleCardId,
          search_run_id: searchRun.search_run_id,
        }),
      );
      if (currentHash !== dispatchInput.expected_source_hash) {
        throw new AppError(409, 'PROPOSAL_STALE', 'SearchRun changed between proposal preview and approval.');
      }
      const [snapshot, rowIntents, bindings, assessments] = await Promise.all([
        this.deps.searchResourceRepo.findLiteratureResourcePoolSnapshotById(
          latestPlan.literature_snapshot_ref.ref_id,
        ),
        this.deps.searchResourceRepo.listCoverageRowIntentsBySearchPlanId(latestPlan.search_plan_id),
        this.deps.searchResourceRepo.listCoverageEvidenceBindingsBySearchPlanId(latestPlan.search_plan_id),
        this.deps.searchResourceRepo.listCoverageAssessmentsBySearchPlanId(latestPlan.search_plan_id),
      ]);
      if (!snapshot) {
        throw new AppError(409, 'PROPOSAL_STALE', 'SearchRun literature snapshot not found.');
      }
      const handoff: TopicSelectionSearchRunHandoff = {
        schema_version: TOPIC_SELECTION_SEARCH_RUN_HANDOFF_SCHEMA_VERSION,
        search_run_ref: makeRef('search_run', searchRun.search_run_id, titleCardId),
        search_plan_ref: makeRef('search_plan', latestPlan.search_plan_id, titleCardId, latestPlan.plan_version),
        literature_resource_pool_snapshot_ref: latestPlan.literature_snapshot_ref,
        literature_snapshot_hash: snapshot.snapshot_hash,
        coverage_row_intent_refs: rowIntents.map((r) =>
          makeRef('coverage_row_intent', r.coverage_row_intent_id, titleCardId),
        ),
        coverage_role_expectations: rowIntents.map((r) => ({
          coverage_row_intent_ref: makeRef('coverage_row_intent', r.coverage_row_intent_id, titleCardId),
          coverage_key: r.coverage_key,
          expected_evidence_role: r.expected_evidence_role,
          required: r.required,
        })),
        method_family_targets: [],
        evidence_map_input_refs: searchRun.evidence_map_input_refs,
        coverage_binding_refs: bindings.map((b) =>
          makeRef('coverage_evidence_binding', b.coverage_evidence_binding_id, titleCardId),
        ),
        coverage_assessment_refs: assessments.map((a) =>
          makeRef('coverage_assessment', a.coverage_assessment_id, titleCardId),
        ),
        coverage_summary: {
          row_count: rowIntents.length,
          satisfied_count: assessments.filter((a) => a.verdict === 'satisfied').length,
        },
        source_health_summary: searchRun.source_health_summary,
        result_accounting: searchRun.result_accounting,
        raw_log_artifact_refs: searchRun.artifact_refs,
        policy_version: 'v1',
        output_schema_version: 'v1',
      };
      const result = await this.deps.v1aHarnessService.runBuildEvidenceMapScenario({
        scenario_id: 'paper-workspace.v1a.build-evidence-map.v1',
        scenario_case_id: dispatchInput.command_id,
        workspace_id: dispatchInput.workspace_id,
        title_card_id: titleCardId,
        workflow_run_id: dispatchInput.workflow_run_id,
        node_attempt_id: `pw_v1a_emap_${dispatchInput.command_id}`,
        search_run_handoff: handoff,
        extraction_draft: null,
        execution_mode: 'codex_cli',
        run_mode: 'product',
        profile_id: TOPIC_SELECTION_EVIDENCE_MAP_EXTRACTION_SINGLE_AGENT_PROFILE_ID,
        policy_version: 'v1',
        output_schema_version: 'v1',
        created_by: 'system',
      });
      if (result.node_result.status !== 'succeeded' || !result.node_result.evidence_map_ref) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          `Build EvidenceMap did not succeed (status=${result.node_result.status}).`,
          { node_result: result.node_result },
        );
      }
      return {
        mode: 'v1a_build_evidence_map',
        title_card_id: titleCardId,
        evidence_map_id: result.node_result.evidence_map_ref.ref_id,
        steps_executed: 1,
      };
    }

    if (target === 'topic-selection.v1a.assess-evidence-strength.v1') {
      const maps = await this.deps.evidenceMapRepo.listEvidenceMapsByTitleCardId(titleCardId);
      const currentMap = maps.find((m) => m.status === 'ready' && m.freshness_status === 'current');
      if (!currentMap) {
        throw new AppError(409, 'PROPOSAL_STALE', 'No current ready EvidenceMap found.');
      }
      const currentHash = sha256Text(
        stableStringify({
          mode: 'v1a_assess_evidence_strength',
          title_card_id: titleCardId,
          evidence_map_id: currentMap.evidence_map_id,
        }),
      );
      if (currentHash !== dispatchInput.expected_source_hash) {
        throw new AppError(409, 'PROPOSAL_STALE', 'EvidenceMap changed before approval.');
      }
      const units = await this.deps.evidenceMapRepo.listEvidenceUnitsByEvidenceMapId(
        currentMap.evidence_map_id,
      );
      const byRole = (role: string) =>
        units.filter((u) => u.evidence_role === role).map((u) => u.evidence_unit_id);
      const assessment = await this.deps.evidenceMapService.assessEvidenceStrength({
        workspace_id: dispatchInput.workspace_id,
        evidence_map_id: currentMap.evidence_map_id,
        target_ref: makeRef('evidence_map', currentMap.evidence_map_id, titleCardId, currentMap.evidence_map_version),
        purpose: 'need_validation',
        role_bundle: {
          support_unit_ids: byRole('support'),
          challenge_unit_ids: byRole('challenge'),
          baseline_unit_ids: byRole('baseline'),
          context_unit_ids: byRole('context'),
        },
        assessment_workflow_version: 'v1',
        policy_version_id: 'v1',
        created_by: 'system',
      });
      return {
        mode: 'v1a_assess_evidence_strength',
        title_card_id: titleCardId,
        evidence_strength_assessment_id: assessment.evidence_strength_assessment_id,
        steps_executed: 1,
      };
    }

    if (target === 'topic-selection.v1a.generate-need-candidate.v1') {
      const [seeds, plans, maps] = await Promise.all([
        this.deps.searchResourceRepo.listTopicSeedsByTitleCardId(titleCardId),
        this.deps.searchResourceRepo.listSearchPlansByTitleCardId(titleCardId),
        this.deps.evidenceMapRepo.listEvidenceMapsByTitleCardId(titleCardId),
      ]);
      const latestSeed = seeds[0];
      const latestPlan = plans[0];
      const currentMap = maps.find((m) => m.status === 'ready' && m.freshness_status === 'current');
      const searchRun = latestPlan
        ? await this.deps.searchResourceRepo.findSearchRunBySearchPlanId(latestPlan.search_plan_id)
        : null;
      const strengths = currentMap
        ? await this.deps.evidenceMapRepo.listEvidenceStrengthAssessmentsByEvidenceMapId(
            currentMap.evidence_map_id,
          )
        : [];
      if (!latestSeed || !latestPlan || !currentMap || !searchRun || strengths.length === 0) {
        throw new AppError(409, 'PROPOSAL_STALE', 'Required v1a evidence lineage is incomplete.');
      }
      const latestStrength = strengths[0]!;
      // R24-P2-1: When regenerating candidates for a gap_selection blocking objection loopback,
      // load and bind the recorded objection, current checkpoint snapshot, and prior candidates
      // into both the approval source hash and Codex discovery/challenge payload.
      const loopbackPrefix = `v1a_need_loopback:${currentMap.evidence_map_id}:`;
      const isLoopbackRegeneration = dispatchInput.workflow_run_id.startsWith(loopbackPrefix);
      let matchedLoopbackObjection:
        | Awaited<ReturnType<PaperWorkspaceWorkflowOrchestratorService['listOpenBlockingGapObjections']>>[number]
        | null = null;
      let matchedGapCheckpoint:
        | Awaited<ReturnType<TopicSelectionResearchCheckpointRepository['findCurrentCheckpoint']>>
        | null = null;
      if (isLoopbackRegeneration) {
        const loopbackObjectionId = dispatchInput.workflow_run_id.slice(loopbackPrefix.length);
        const [openBlockingGapObjections, gapCheckpoint] = await Promise.all([
          this.listOpenBlockingGapObjections(titleCardId),
          this.deps.checkpointRepo.findCurrentCheckpoint(titleCardId, 'gap_selection').catch(() => null),
        ]);
        matchedLoopbackObjection =
          openBlockingGapObjections.find((o) => o.research_objection_id === loopbackObjectionId) ?? null;
        matchedGapCheckpoint = gapCheckpoint;
        if (
          !matchedLoopbackObjection
          || !matchedGapCheckpoint
          || matchedGapCheckpoint.status !== 'pending'
          || matchedLoopbackObjection.target_snapshot_hash !== matchedGapCheckpoint.target_snapshot_hash
        ) {
          throw new AppError(
            409,
            'PROPOSAL_STALE',
            'Blocking gap objection or checkpoint snapshot changed before candidate regeneration.',
          );
        }
      }

      const currentHash = sha256Text(
        stableStringify({
          mode: 'v1a_generate_need_candidate',
          title_card_id: titleCardId,
          evidence_map_id: currentMap.evidence_map_id,
          evidence_strength_id: latestStrength.evidence_strength_assessment_id,
          ...(isLoopbackRegeneration && matchedLoopbackObjection && matchedGapCheckpoint
            ? {
                loopback_objection_id: matchedLoopbackObjection.research_objection_id,
                loopback_checkpoint_id: matchedGapCheckpoint.research_checkpoint_id,
                loopback_checkpoint_snapshot_hash: matchedGapCheckpoint.target_snapshot_hash,
              }
            : {}),
        }),
      );
      if (currentHash !== dispatchInput.expected_source_hash) {
        throw new AppError(409, 'PROPOSAL_STALE', 'Evidence lineage changed before approval.');
      }
      const [evidenceUnits, conflictSets, allExistingCandidates] = await Promise.all([
        this.deps.evidenceMapRepo.listEvidenceUnitsByEvidenceMapId(currentMap.evidence_map_id),
        this.deps.evidenceMapRepo.listConflictSetsByEvidenceMapId(currentMap.evidence_map_id),
        this.deps.needValidationRepo.listNeedCandidatesByTitleCardId(titleCardId).catch(() => []),
      ]);
      const priorMapCandidates = allExistingCandidates.filter(
        (candidate) => candidate.evidence_map_ref?.ref_id === currentMap.evidence_map_id,
      );
      const strengthRef = makeRef(
        'evidence_strength_assessment',
        latestStrength.evidence_strength_assessment_id,
        titleCardId,
      );
      const evidenceRefTable = [
        ...evidenceUnits.map((unit) => ({
          evidence_ref: makeRef('evidence_unit', unit.evidence_unit_id, titleCardId, currentMap.evidence_map_version),
          role: unit.evidence_role,
        })),
        ...conflictSets.map((conflict) => ({
          evidence_ref: makeRef('evidence_conflict', conflict.evidence_conflict_set_id, titleCardId, currentMap.evidence_map_version),
          role: 'conflict',
        })),
        { evidence_ref: strengthRef, role: 'strength_assessment' },
      ];
      const explorationPrompts = matchedLoopbackObjection
        ? [
            'Generate traceable research need candidates grounded in the current evidence map.',
            `Address the recorded human blocking objection (${matchedLoopbackObjection.research_objection_id}): ${matchedLoopbackObjection.summary}. Rationale: ${matchedLoopbackObjection.rationale}.`,
            'Propose substantively distinct framings from the prior candidates listed in sibling_candidate_digest rather than repeating previously rejected framings.',
          ]
        : ['Generate traceable research need candidates grounded in the current evidence map.'];
      const challengePrompts = matchedLoopbackObjection
        ? [
            'Preserve counter-evidence, limitations, and unresolved conflicts into validation.',
            `Explicitly test every candidate against the blocking objection: "${matchedLoopbackObjection.summary}" (${matchedLoopbackObjection.rationale}).`,
          ]
        : ['Preserve counter-evidence, limitations, and unresolved conflicts into validation.'];
      const res = await this.deps.v1aHarnessService.runGenerateNeedCandidateScenario({
        scenario_id: 'paper-workspace.v1a.generate-need-candidate.v1',
        scenario_case_id: dispatchInput.command_id,
        workspace_id: dispatchInput.workspace_id,
        title_card_id: titleCardId,
        workflow_run_id: dispatchInput.workflow_run_id,
        node_attempt_id: `pw_v1a_need_${dispatchInput.command_id}`,
        topic_scope_ref: makeRef('topic_seed', latestSeed.topic_seed_id, titleCardId, latestSeed.seed_version),
        evidence_map_ref: makeRef('evidence_map', currentMap.evidence_map_id, titleCardId, currentMap.evidence_map_version),
        evidence_strength_ref: strengthRef,
        resource_sample_set_ref: null,
        search_snapshot_refs: [makeRef('search_run', searchRun.search_run_id, titleCardId)],
        resource_snapshot_refs: [latestPlan.literature_snapshot_ref],
        policy_version: 'v1',
        output_schema_version: 'v1',
        profile_id: TOPIC_SELECTION_GENERATE_NEED_CANDIDATE_SINGLE_AGENT_PROFILE_ID,
        execution_mode: 'codex_cli',
        run_mode: 'product',
        exploration_payload: {
          topic_scope: {
            working_title: latestSeed.working_title,
            intent_summary: latestSeed.intent_summary,
          },
          evidence_signal_digest: {
            support_count: currentMap.support_unit_count,
            challenge_count: currentMap.challenge_unit_count,
            baseline_count: currentMap.baseline_unit_count,
            context_count: currentMap.context_unit_count,
          },
          resource_sample_digest: {
            unit_count: currentMap.unit_count,
          },
          search_coverage_digest: {
            search_plan_id: latestPlan.search_plan_id,
            search_run_id: searchRun.search_run_id,
          },
          sibling_candidate_digest: {
            candidate_count: priorMapCandidates.length,
            ...(priorMapCandidates.length > 0
              ? {
                  prior_candidates: priorMapCandidates.map((candidate) => ({
                    need_candidate_id: candidate.need_candidate_id,
                    candidate_need: candidate.candidate_need,
                    unmet_need_statement: candidate.unmet_need_statement,
                    mechanism_type: candidate.mechanism_type,
                    prior_art_status: candidate.prior_art_status,
                  })),
                }
              : {}),
          },
          decision_memory_digest: {
            required_challenges: matchedLoopbackObjection && matchedGapCheckpoint
              ? [
                  {
                    objection_id: matchedLoopbackObjection.research_objection_id,
                    checkpoint_id: matchedGapCheckpoint.research_checkpoint_id,
                    checkpoint_snapshot_hash: matchedGapCheckpoint.target_snapshot_hash,
                    summary: matchedLoopbackObjection.summary,
                    rationale: matchedLoopbackObjection.rationale,
                    required_loopback: matchedLoopbackObjection.required_loopback ?? 'gap_selection',
                  },
                ]
              : [],
          },
          exploration_prompts: explorationPrompts,
          challenge_prompts: challengePrompts,
          allowed_outputs: ['ranked_candidate_draft_batch'],
          forbidden_outputs: ['authority_write_outside_harness'],
        },
        arbiter_payload: {
          node_policy_ref: makeRef('node_policy', 'generate_need_candidate_v1', titleCardId),
          output_schema_ref: makeRef('schema', 'ranked_candidate_draft_batch_v1', titleCardId),
          authority_boundary: {
            authority_object: 'NeedCandidate',
            forbidden: ['NeedCandidateSet', 'ValidatedNeed', 'TopicQuestionContract'],
          },
          max_persisted_candidates: 5,
          deterministic_gate_checklist: ['schema_validation', 'admission_gates'],
          role_level_summaries: [{ role: 'single_agent', summary: 'paper-workspace-product-cli' }],
          candidate_pool_digest: { candidate_count: 0 },
          evidence_ref_table: evidenceRefTable,
          rejected_framing_table: [],
          unresolved_points: [],
          batch_ranking_rules: ['rank grounded drafts first'],
          persistence_rules: ['persist only admitted candidates'],
          failure_rules: ['block malformed drafts'],
        },
        current_round_index: 1,
        remaining_round_budget: 0,
        persist_admitted_candidates: true,
        persistence_context: {
          search_run_ref: makeRef('search_run', searchRun.search_run_id, titleCardId),
          search_plan_ref: makeRef('search_plan', latestPlan.search_plan_id, titleCardId, latestPlan.plan_version),
          literature_snapshot_ref: latestPlan.literature_snapshot_ref,
        },
        created_by: 'system',
      });
      const persistedCount =
        res.adapter_result.persist_need_candidate_batch_result?.persisted_candidates.length ?? 0;
      if (res.scenario_status !== 'passed' || persistedCount === 0) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          `Generate NeedCandidate halted without persisting candidates (status=${res.scenario_status}).`,
        );
      }
      return {
        mode: 'v1a_generate_need_candidate',
        title_card_id: titleCardId,
        persisted_candidate_count: persistedCount,
        steps_executed: 1,
      };
    }

    if (target === 'topic-selection.v1a.validate-need-adjudication.v1') {
      const [maps, allCandidates, allAdjudications] = await Promise.all([
        this.deps.evidenceMapRepo.listEvidenceMapsByTitleCardId(titleCardId),
        this.deps.needValidationRepo.listNeedCandidatesByTitleCardId(titleCardId),
        this.deps.needValidationRepo.listAdjudicationResultsByTitleCardId(titleCardId),
      ]);
      const currentMap = maps.find((m) => m.status === 'ready' && m.freshness_status === 'current');
      if (!currentMap) {
        throw new AppError(409, 'PROPOSAL_STALE', 'No current ready EvidenceMap found for need adjudication.');
      }
      const candidates = allCandidates.filter(
        (candidate) => candidate.evidence_map_ref?.ref_id === currentMap.evidence_map_id,
      );
      const requestedCandidateId = dispatchInput.workflow_run_id.startsWith('v1a_adj:')
        ? dispatchInput.workflow_run_id.slice('v1a_adj:'.length)
        : null;
      const adjudicatedIds = new Set(allAdjudications.map((adj) => adj.need_candidate_id));
      const targetCandidate =
        (requestedCandidateId
          ? candidates.find((candidate) => candidate.need_candidate_id === requestedCandidateId)
          : null)
        ?? candidates.find((candidate) => !adjudicatedIds.has(candidate.need_candidate_id))
        ?? candidates[0];
      if (!targetCandidate) {
        throw new AppError(
          409,
          'PROPOSAL_STALE',
          'No NeedCandidate bound to the current EvidenceMap is available for adjudication.',
        );
      }
      const currentHash = sha256Text(
        stableStringify({
          mode: 'v1a_validate_need_adjudication',
          title_card_id: titleCardId,
          need_candidate_id: targetCandidate.need_candidate_id,
        }),
      );
      if (currentHash !== dispatchInput.expected_source_hash) {
        throw new AppError(409, 'PROPOSAL_STALE', 'NeedCandidate changed before approval.');
      }
      const res = await this.deps.v1aHarnessService.runValidateNeedAdjudicationScenario({
        scenario_id: 'paper-workspace.v1a.validate-need-adjudication.v1',
        scenario_case_id: dispatchInput.command_id,
        workspace_id: dispatchInput.workspace_id,
        title_card_id: titleCardId,
        workflow_run_id: dispatchInput.workflow_run_id,
        node_attempt_id: `pw_v1a_adj_${dispatchInput.command_id}`,
        need_candidate_ref: makeRef(
          'need_candidate',
          targetCandidate.need_candidate_id,
          titleCardId,
          targetCandidate.candidate_version,
        ),
        evidence_map_ref: targetCandidate.evidence_map_ref,
        search_run_ref: targetCandidate.search_run_ref,
        search_plan_ref: targetCandidate.search_plan_ref,
        literature_snapshot_ref: targetCandidate.literature_snapshot_ref,
        execution_mode: 'codex_cli',
        run_mode: 'product',
        executor_kind: 'single_agent',
        profile_id: TOPIC_SELECTION_NEED_ADJUDICATION_SINGLE_AGENT_PROFILE_ID,
        fixture_human_decision: false,
        policy_version: 'v1',
        output_schema_version: 'v1',
        created_by: 'system',
      });
      if (!res.node_result.adjudication_result_ref) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          `Validate Need Adjudication did not produce an adjudication result (status=${res.node_result.status}).`,
        );
      }
      return {
        mode: 'v1a_validate_need_adjudication',
        title_card_id: titleCardId,
        adjudication_result_id: res.node_result.adjudication_result_ref.ref_id,
        steps_executed: 1,
      };
    }

    if (target === 'topic-selection.v1a.publish-v1b-input-bundle.v1') {
      // R23-P1-2: Enforce current EvidenceMap & advancing gap_selection confirmation before publishing bundle.
      const latestNeed = await this.findCurrentValidatedNeedForTitleCard(titleCardId);
      if (!latestNeed) {
        throw new AppError(
          409,
          'PROPOSAL_STALE',
          'No current-lineage ValidatedNeed bound to the live EvidenceMap found for v1b bundle publication.',
        );
      }
      const currentHash = sha256Text(
        stableStringify({
          mode: 'v1a_publish_v1b_bundle',
          title_card_id: titleCardId,
          validated_need_id: latestNeed.validated_need_id,
        }),
      );
      if (currentHash !== dispatchInput.expected_source_hash) {
        throw new AppError(409, 'PROPOSAL_STALE', 'ValidatedNeed changed before approval.');
      }
      const bundle = await this.deps.needValidationService.publishV1bInputBundle({
        validated_need_id: latestNeed.validated_need_id,
        created_by: 'system',
      });
      return {
        mode: 'v1a_publish_v1b_bundle',
        title_card_id: titleCardId,
        v1b_input_bundle_id: bundle.v1b_input_bundle_id,
        steps_executed: 1,
      };
    }

    // --- v1c paths (R3-P1-3 & R14-P1-4 adopted-run lineage scoping) ---
    if (target.startsWith('topic-selection.v1c.')) {
      const workspace = await this.deps.workspaceRepo
        .findWorkspaceById(dispatchInput.workspace_id)
        .catch(() => null);
      const adoptedRunId = workspace?.adopted_waiting_workflow_run_id?.trim() || null;

      if (target === 'topic-selection.v1c.create-promotion-input-snapshot.v1') {
        const v1cBundle = await this.resolveActiveV1cBundleForWorkspace(titleCardId, adoptedRunId);
        if (!v1cBundle) {
          throw new AppError(409, 'PROPOSAL_STALE', 'No V1bToV1cInputBundle exists for promotion handoff.');
        }
        const currentHash = sha256Text(
          stableStringify({
            mode: 'v1c_snapshot',
            title_card_id: titleCardId,
            v1b_to_v1c_input_bundle_id: v1cBundle.v1b_to_v1c_input_bundle_id,
            bundle_hash: v1cBundle.bundle_hash,
          }),
        );
        if (currentHash !== dispatchInput.expected_source_hash) {
          throw new AppError(409, 'PROPOSAL_STALE', 'V1bToV1cInputBundle changed before approval.');
        }
        const snapshot = await this.deps.v1cPromotionInputService.createPromotionInputSnapshot({
          v1b_to_v1c_input_bundle_id: v1cBundle.v1b_to_v1c_input_bundle_id,
          workspace_id: dispatchInput.workspace_id,
          created_by: 'system',
        });
        return {
          mode: 'v1c_snapshot',
          title_card_id: titleCardId,
          promotion_input_snapshot_id: snapshot.promotion_input_snapshot_id,
          closure_status: snapshot.closure_status,
          steps_executed: 1,
        };
      }

      if (target === 'topic-selection.v1c.create-promotion-decision-support.v1') {
        const v1cBundle = await this.resolveActiveV1cBundleForWorkspace(titleCardId, adoptedRunId);
        const snapshot = v1cBundle
          ? await this.deps.v1cPromotionInputRepo.findSnapshotByBundleId(v1cBundle.v1b_to_v1c_input_bundle_id)
          : null;
        if (!snapshot) {
          throw new AppError(409, 'PROPOSAL_STALE', 'PromotionInputSnapshot not found.');
        }
        const currentHash = sha256Text(
          stableStringify({
            mode: 'v1c_support',
            title_card_id: titleCardId,
            promotion_input_snapshot_id: snapshot.promotion_input_snapshot_id,
            promotion_input_snapshot_hash: snapshot.promotion_input_snapshot_hash,
          }),
        );
        if (currentHash !== dispatchInput.expected_source_hash) {
          throw new AppError(409, 'PROPOSAL_STALE', 'PromotionInputSnapshot changed before approval.');
        }
        const handoff = await this.deps.v1cPromotionInputService.getPromotionInputHandoff(
          snapshot.promotion_input_snapshot_id,
        );
        const ids = this.deterministicV1cSupportIds(snapshot.promotion_input_snapshot_id);
        const supportRes = promotionSupportDebateRequired(handoff)
          ? await this.deps.v1cBoundedDebateCoordinator.createPromotionDecisionSupportFromBoundedDebate({
              promotion_input_snapshot_id: snapshot.promotion_input_snapshot_id,
              workspace_id: dispatchInput.workspace_id,
              workflow_run_id: ids.workflowRunId,
              node_attempt_id: ids.nodeAttemptId,
              execution_spec: DEFAULT_CODEX_SPEC,
            })
          : await this.deps.v1cPromotionGateService.createPromotionDecisionSupport({
              promotion_input_snapshot_id: snapshot.promotion_input_snapshot_id,
              workspace_id: dispatchInput.workspace_id,
              workflow_run_id: ids.workflowRunId,
              node_attempt_id: ids.nodeAttemptId,
              execution_spec: DEFAULT_CODEX_SPEC,
            });
        return {
          mode: 'v1c_support',
          title_card_id: titleCardId,
          promotion_decision_support_id:
            supportRes.promotion_decision_support.promotion_decision_support_id,
          steps_executed: 1,
        };
      }

      if (target === 'topic-selection.v1c.create-promotion-gate-check.v1') {
        const v1cBundle = await this.resolveActiveV1cBundleForWorkspace(titleCardId, adoptedRunId);
        const snapshot = v1cBundle
          ? await this.deps.v1cPromotionInputRepo.findSnapshotByBundleId(v1cBundle.v1b_to_v1c_input_bundle_id)
          : null;
        if (!snapshot) {
          throw new AppError(409, 'PROPOSAL_STALE', 'PromotionInputSnapshot not found.');
        }
        const existingSupport = await this.findExistingV1cSupportForSnapshot(
          snapshot.promotion_input_snapshot_id,
        );
        if (!existingSupport) {
          throw new AppError(409, 'PROPOSAL_STALE', 'PromotionDecisionSupport not found.');
        }
        const supportId = existingSupport.promotion_decision_support.promotion_decision_support_id;
        const currentHash = sha256Text(
          stableStringify({
            mode: 'v1c_gate_check',
            title_card_id: titleCardId,
            promotion_decision_support_id: supportId,
          }),
        );
        if (currentHash !== dispatchInput.expected_source_hash) {
          throw new AppError(409, 'PROPOSAL_STALE', 'PromotionDecisionSupport changed before approval.');
        }
        const gateRes = await this.deps.v1cPromotionGateService.createPromotionGateCheckFromSupport({
          promotion_decision_support_id: supportId,
        });
        return {
          mode: 'v1c_gate_check',
          title_card_id: titleCardId,
          promotion_gate_check_id: gateRes.promotion_gate_check.promotion_gate_check_id,
          disposition: gateRes.promotion_gate_check.disposition,
          steps_executed: 1,
        };
      }
    }

    throw new AppError(400, 'INVALID_PAYLOAD', `Unsupported non-v1b workflow target "${target}".`);
  }

  private async dispatchV1bAdvance(
    dispatchInput: WorkflowAdvanceDispatchInput,
    titleCardId: string,
    target: string,
  ): Promise<Record<string, unknown>> {
    // --- v1b N1 intake bootstrap ---
    if (target === V1B_N1_NODE_ID) {
      // R23-P1-2: Require the bootstrap bundle to belong to the currently confirmed research gap
      // and live ready/current EvidenceMap so a replaced EvidenceMap never reuses a historical bundle.
      const currentNeed = await this.findCurrentValidatedNeedForTitleCard(titleCardId);
      let matchedBundle:
        | Awaited<ReturnType<TopicSelectionNeedValidationRepository['listV1aToV1bInputBundlesByValidatedNeedId']>>[number]
        | null = null;
      if (currentNeed) {
        const bundles = await this.deps.needValidationRepo.listV1aToV1bInputBundlesByValidatedNeedId(
          currentNeed.validated_need_id,
        );
        const candidate = bundles.find(
          (b) =>
            b.evidence_map_ref?.ref_id === currentNeed.evidence_map_ref?.ref_id
            && b.human_decision_ref?.ref_id === currentNeed.human_decision_id
            && sha256Text(
              stableStringify({
                mode: 'bootstrap_v1b',
                title_card_id: titleCardId,
                v1b_input_bundle_id: b.v1b_input_bundle_id,
              }),
            ) === dispatchInput.expected_source_hash,
        );
        if (candidate) {
          matchedBundle = candidate;
        }
      }
      if (!matchedBundle) {
        throw new AppError(
          409,
          'PROPOSAL_STALE',
          'Verified V1aToV1bInputBundle no longer matches the approved bootstrap hash.',
        );
      }
      const matchedBundleRef = buildV1aBundleRef(matchedBundle);
      const sourceRefs = v1aBundleSourceRefs(matchedBundle, matchedBundleRef);
      const frozen = {
        input_contract: 'V1aToV1bInputBundleFrozenRef@v1',
        snapshot_kind: 'v1a_valid_need_bundle',
        source_refs: [
          makeRef(
            'v1a_valid_need_bundle',
            matchedBundle.v1b_input_bundle_id,
            titleCardId,
            matchedBundle.bundle_version,
          ),
        ],
        payload: {
          v1b_input_bundle_id: matchedBundle.v1b_input_bundle_id,
          v1a_bundle_ref: matchedBundleRef,
          v1a_bundle_hash: canonicalHash(matchedBundle),
          source_refs_hash: canonicalHash(sourceRefs),
        },
      };
      const bootstrapRequest: TopicSelectionV1bWorkflowHarnessRunRequest = {
        schema_version: TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_RUN_REQUEST_SCHEMA_VERSION,
        title_card_id: titleCardId,
        workflow_run_id: dispatchInput.workflow_run_id,
        node_attempt_id: `pw_n1_${dispatchInput.command_id}`,
        node_id: V1B_N1_NODE_ID,
        policy_version: 'topic-selection-v1b-node-policy-v1',
        frozen_input: {
          ...frozen,
          frozen_input_hash: hashV1bFrozenInput(frozen),
        },
        created_by: 'system',
      };
      const report = await this.deps.v1bRunCoordinator.advanceUntilBlocked({
        workflow_run_id: dispatchInput.workflow_run_id,
        bootstrap_request: bootstrapRequest,
        max_steps: 1,
        run_mode: 'product',
        precheck: async (state) => {
          if (state.title_card_id && state.title_card_id !== titleCardId) {
            throw new AppError(
              403,
              'FORBIDDEN',
              `Workflow run ${dispatchInput.workflow_run_id} belongs to another TitleCard.`,
            );
          }
          if (state.nodes.some((n) => n.attempt_count > 0)) {
            throw new AppError(
              409,
              'PROPOSAL_STALE',
              `Workflow run ${dispatchInput.workflow_run_id} was already initialized before approval.`,
            );
          }
          // R48-P1-2: Re-resolve the live workspace target inside the locked precheck before
          // consuming approval so confirming a replacement gap invalidates stale bootstrap proposals.
          const liveWorkspace = await this.deps.workspaceRepo.findWorkspaceById(
            dispatchInput.workspace_id,
          );
          if (!liveWorkspace) {
            throw new AppError(404, 'NOT_FOUND', `PaperWorkspace "${dispatchInput.workspace_id}" not found.`);
          }
          const liveTarget = await this.resolveWorkflowAdvanceTarget(
            {
              ...liveWorkspace,
              title_card_id: liveWorkspace.title_card_id ?? titleCardId,
            },
            dispatchInput.workflow_run_id,
          );
          if (
            !liveTarget
            || liveTarget.workflow_run_id !== dispatchInput.workflow_run_id
            || liveTarget.expected_target_node_id !== target
            || liveTarget.expected_source_hash !== dispatchInput.expected_source_hash
          ) {
            throw new AppError(
              409,
              'PROPOSAL_STALE',
              `Workflow advance lineage changed before approval (live target: ${liveTarget ? `${liveTarget.workflow_run_id}:${liveTarget.expected_target_node_id}` : 'none'}).`,
            );
          }
          await dispatchInput.onFrontierValidated?.({
            dispatched_node_attempt_id: bootstrapRequest.node_attempt_id,
          });
        },
      });
      if ((report.steps?.length ?? 0) === 0) {
        const haltReason = report.halt?.reason ?? null;
        if (haltReason === 'node_timeout' || haltReason === 'run_timeout') {
          throw new AppError(
            504,
            'WORKFLOW_NODE_TIMEOUT',
            report.halt?.message
              || `v1b intake bootstrap timed out (${haltReason}); outcome is ambiguous until confirmed or reconciled.`,
            {
              halt_reason: haltReason,
              halt_node_id: report.halt?.node_id ?? null,
              blockers: report.halt?.blockers ?? [],
            },
          );
        }
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          report.halt?.message || `v1b intake bootstrap halted without executing a step (${haltReason ?? 'unknown'}).`,
          {
            halt_reason: haltReason,
            halt_node_id: report.halt?.node_id ?? null,
            blockers: report.halt?.blockers ?? [],
          },
        );
      }
      const lastBootstrapStep = report.steps[report.steps.length - 1]!;
      // R11-P2-4: Count both 'admitted' and 'admitted_with_warnings' as advances when the
      // native route decision advances or completes, retaining warnings in the receipt.
      const bootstrapAdvanced =
        (lastBootstrapStep.gate_status === 'admitted'
          || lastBootstrapStep.gate_status === 'admitted_with_warnings')
        && (lastBootstrapStep.route_decision === 'invoke_next'
          || lastBootstrapStep.route_decision === 'stop_v1b_complete');
      if (bootstrapAdvanced) {
        await this.deps.workspaceRepo.updateWorkspace(dispatchInput.workspace_id, {
          adopted_waiting_workflow_run_id: dispatchInput.workflow_run_id,
          now: new Date().toISOString(),
        });
      }
      return {
        mode: 'bootstrap_v1b',
        workflow_run_id: dispatchInput.workflow_run_id,
        v1b_input_bundle_id: matchedBundle.v1b_input_bundle_id,
        expected_target_node_id: target,
        advanced: bootstrapAdvanced,
        gate_status: lastBootstrapStep.gate_status,
        admitted_with_warnings: lastBootstrapStep.gate_status === 'admitted_with_warnings',
        route_decision: lastBootstrapStep.route_decision,
        step_node_id: lastBootstrapStep.node_id,
        step_attempt_id: lastBootstrapStep.node_attempt_id,
        halt_reason: report.halt?.reason ?? null,
        halt_node_id: report.halt?.node_id ?? null,
        halt_blockers: report.halt?.blockers ?? [],
        steps_executed: report.steps.length,
        next_node_id: report.run_state?.next_node_id ?? null,
      };
    }

    // --- Existing v1b run advance (including N5->N4 retry & server-resolved codex_cli node_inputs) ---
    const workspace = await this.deps.workspaceRepo.findWorkspaceById(dispatchInput.workspace_id);
    if (
      workspace?.adopted_waiting_workflow_run_id
      && workspace.adopted_waiting_workflow_run_id !== dispatchInput.workflow_run_id
    ) {
      throw new AppError(
        409,
        'PROPOSAL_STALE',
        `Workflow run ${dispatchInput.workflow_run_id} does not match workspace adopted run ${workspace.adopted_waiting_workflow_run_id}.`,
      );
    }

    // Build server-owned node_inputs for model-backed v1b nodes
    const preState = await this.deps.v1bRunCoordinator
      .getRunState(dispatchInput.workflow_run_id)
      .catch(() => null);
    let nodeInput: TopicSelectionV1bRunCoordinatorNodeInput | null = null;
    if (target === V1B_N6_NODE_ID) {
      const n6State = preState?.nodes.find((n) => n.node_id === V1B_N6_NODE_ID);
      const hasEscalation = Boolean(
        n6State?.latest?.warnings.some((w) => w.code === 'N6_DEBATE_ESCALATION_RECOMMENDED'),
      );
      const isInitialN6 = (n6State?.attempt_count ?? 0) === 0;
      if (isInitialN6) {
        nodeInput = {
          debate: {
            kind: 'n6_divergent',
            execution_mode: 'codex_cli',
            generation_mode: 'initial_from_n5',
          },
        };
      } else if (hasEscalation) {
        nodeInput = {
          debate: {
            kind: 'n6_divergent',
            execution_mode: 'codex_cli',
            generation_mode: 'regeneration_after_n6_gate_failure',
          },
        };
      } else {
        nodeInput = { execution_spec: dispatchInput.execution_spec ?? DEFAULT_CODEX_SPEC };
      }
    } else if (target === V1B_N7_NODE_ID && preState?.recovery_frontier != null) {
      const recoveryKind = await this.deps.v1bRunCoordinator
        .classifyPendingN7Recovery(dispatchInput.workflow_run_id)
        .catch(() => null);
      if (recoveryKind === 'substantive') {
        nodeInput = { execution_spec: dispatchInput.execution_spec ?? DEFAULT_CODEX_SPEC };
      } else {
        // canonical_no_op recovery forbids execution_spec/debate (otherwise halts with debate_not_applicable)
        nodeInput = null;
      }
    } else if (V1B_CODEX_CLI_MODEL_NODES.has(target) || dispatchInput.execution_spec) {
      nodeInput = { execution_spec: dispatchInput.execution_spec ?? DEFAULT_CODEX_SPEC };
    }

    const report = await this.deps.v1bRunCoordinator.advanceUntilBlocked({
      workflow_run_id: dispatchInput.workflow_run_id,
      retry_node_id: dispatchInput.retry_node_id ?? null,
      max_steps: 1,
      run_mode: 'product',
      node_inputs: nodeInput ? { [target]: nodeInput } : undefined,
      precheck: async (state) => {
        if (!state.title_card_id) {
          throw new AppError(
            409,
            'PROPOSAL_STALE',
            `Workflow run ${dispatchInput.workflow_run_id} has no initialized traces.`,
          );
        }
        if (state.title_card_id !== titleCardId) {
          throw new AppError(
            403,
            'FORBIDDEN',
            `Workflow run ${dispatchInput.workflow_run_id} does not belong to workspace TitleCard ${titleCardId}.`,
          );
        }
        const liveRetryTarget = this.resolveRetryTargetFromState(state);
        const matchesRetryTarget =
          liveRetryTarget != null
          && dispatchInput.retry_node_id === liveRetryTarget.targetNodeId
          && target === liveRetryTarget.targetNodeId;
        if (!matchesRetryTarget && state.next_node_id !== target) {
          throw new AppError(
            409,
            'PROPOSAL_STALE',
            `Workflow run frontier moved from "${target}" to "${liveRetryTarget?.targetNodeId ?? state.next_node_id ?? 'none'}" before approval.`,
          );
        }
        const liveHash = computeV1bRunSourceHash(state);
        if (liveHash !== dispatchInput.expected_source_hash) {
          throw new AppError(
            409,
            'PROPOSAL_STALE',
            'Workflow run state changed between proposal preview and approval.',
          );
        }
        // R48-P1-2: Re-resolve the live workspace target (applying current-gap scoping, adopted
        // run binding, and promotion freeze) inside the locked precheck before consuming the
        // proposal so an approval for a superseded v1b run can never advance a replaced direction.
        const liveWorkspace = await this.deps.workspaceRepo.findWorkspaceById(
          dispatchInput.workspace_id,
        );
        if (!liveWorkspace) {
          throw new AppError(
            404,
            'NOT_FOUND',
            `PaperWorkspace "${dispatchInput.workspace_id}" not found.`,
          );
        }
        const liveTarget = await this.resolveWorkflowAdvanceTarget(
          {
            ...liveWorkspace,
            title_card_id: liveWorkspace.title_card_id ?? titleCardId,
          },
          dispatchInput.workflow_run_id,
        );
        if (
          !liveTarget
          || liveTarget.workflow_run_id !== dispatchInput.workflow_run_id
          || liveTarget.expected_target_node_id !== target
          || (liveTarget.retry_node_id ?? null) !== (dispatchInput.retry_node_id ?? null)
          || liveTarget.expected_source_hash !== dispatchInput.expected_source_hash
        ) {
          throw new AppError(
            409,
            'PROPOSAL_STALE',
            `Workflow advance lineage changed before approval (live target: ${liveTarget ? `${liveTarget.workflow_run_id}:${liveTarget.expected_target_node_id}` : 'none'}).`,
          );
        }
        // R6-P1-1 & R11-P1-2: Consume approval and claim command ledger inside the native
        // withRunLock critical section ONLY AFTER confirming live frontier + source_hash match,
        // persisting the exact predicted native node_attempt_id before invoking the node!
        const predictedAttemptId =
          this.deps.v1bRunCoordinator.predictNextAttemptId?.(state, target) ?? null;
        await dispatchInput.onFrontierValidated?.({
          dispatched_node_attempt_id: predictedAttemptId,
        });
      },
    });

    if ((report.steps?.length ?? 0) === 0) {
      const haltReason = report.halt?.reason ?? null;
      // node_timeout / run_timeout are soft timeouts: the underlying invocation may still
      // publish its result, so throw 504 (non-deterministic) so the broker preserves 'ambiguous'
      // command status until outcome is confirmed or reconciled!
      if (haltReason === 'node_timeout' || haltReason === 'run_timeout') {
        throw new AppError(
          504,
          'WORKFLOW_NODE_TIMEOUT',
          report.halt?.message
            || `Workflow advance timed out (${haltReason}); outcome is ambiguous until confirmed or reconciled.`,
          {
            halt_reason: haltReason,
            halt_node_id: report.halt?.node_id ?? null,
            blockers: report.halt?.blockers ?? [],
          },
        );
      }
      const budgetNode = report.halt?.node_id
        ? report.run_state?.nodes?.find((n) => n.node_id === report.halt?.node_id)
        : null;
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        report.halt?.message
          || `Workflow advance halted without executing a step (${haltReason ?? 'unknown'}).`,
        {
          halt_reason: haltReason,
          halt_node_id: report.halt?.node_id ?? null,
          pending_retry_node_id:
            report.halt?.pending_retry_node_id
            ?? report.run_state?.pending_retry_node_id
            ?? dispatchInput.retry_node_id
            ?? null,
          workflow_run_id: dispatchInput.workflow_run_id,
          loopback_count: budgetNode?.loopback_count ?? null,
          blockers: report.halt?.blockers ?? [],
        },
      );
    }

    // R6-P2-3 & R11-P2-4: Inspect the executed step's actual gate_status and route_decision so a
    // blocked/retry/loopback attempt is never reported as a completed advance, while both
    // 'admitted' and 'admitted_with_warnings' count as advances when the route advances or completes.
    const lastStep = report.steps[report.steps.length - 1]!;
    const advanced =
      (lastStep.gate_status === 'admitted' || lastStep.gate_status === 'admitted_with_warnings')
      && (lastStep.route_decision === 'invoke_next'
        || lastStep.route_decision === 'stop_v1b_complete');

    return {
      workflow_run_id: dispatchInput.workflow_run_id,
      expected_target_node_id: target,
      retry_node_id: dispatchInput.retry_node_id ?? null,
      advanced,
      gate_status: lastStep.gate_status,
      admitted_with_warnings: lastStep.gate_status === 'admitted_with_warnings',
      route_decision: lastStep.route_decision,
      step_node_id: lastStep.node_id,
      step_attempt_id: lastStep.node_attempt_id,
      halt_reason: report.halt?.reason ?? null,
      halt_message: report.halt?.message ?? null,
      halt_node_id: report.halt?.node_id ?? null,
      halt_blockers: report.halt?.blockers ?? [],
      blockers: report.halt?.blockers ?? [],
      steps_executed: report.steps.length,
      next_node_id: report.run_state?.next_node_id ?? null,
    };
  }
}
