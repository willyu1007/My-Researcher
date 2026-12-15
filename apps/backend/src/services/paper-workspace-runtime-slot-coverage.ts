import type {
  PaperWorkspaceRuntimeSlotCoverageItem,
  PaperWorkspaceRuntimeSlotCoverageSummary,
  PaperWorkspaceRuntimeSlotDispositionKind,
  PaperWorkspaceRuntimeSlotExecutionProvenance,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type { HumanConfirmationRecord } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-human-confirmation-contracts';
import type {
  ClaimCandidate,
  ImplementationDossier,
  ResultInterpretationPacket,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import {
  PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID,
  PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID,
  PAPER_IMPLEMENTATION_EXPERIMENT_CRITIQUE_SLOT_ID,
  PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_SLOT_ID,
  PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_SLOT_ID,
  PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_SLOT_ID,
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
  PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_SLOT_ID,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import type {
  PaperImplementationRuntimeAdmissionCoverageSummary,
  PaperImplementationRuntimeArtifactCoverageSummary,
} from '../repositories/paper-implementation-runtime.repository.js';
import type { PaperImplementationStoredValidationCycleClosureV2 } from '../repositories/paper-implementation-validation-cycle-closure-v2.repository.js';
import { normalizedPaperImplementationRefType } from './paper-implementation-runtime-utils.js';
import { PAPER_IMPLEMENTATION_SLOT_MANIFEST_BINDINGS } from './paper-implementation-slot-parameter-manifest.js';

export interface BuildRuntimeSlotCoverageInput {
  titleCardId: string | null;
  selectedCycleId: string | null;
  allKnownCycleIds: readonly string[];
  selectedClosure: PaperImplementationStoredValidationCycleClosureV2 | null;
  selectedCycleIsRisky: boolean;
  /** Current readiness watermark hash for an open (unclosed) selected cycle, if available. */
  currentOpenCycleWatermarkHash: string | null;
  /** True when cycle discovery failed, so cycle-dependent slot coverage must be withheld. */
  cycleDiscoveryUnavailable?: boolean;
  /** Artifact IDs whose open-cycle proposal/invocation watermark lookup failed (fail closed). */
  failedWatermarkLookupArtifactIds?: ReadonlySet<string>;
  /** Optional map of final runtime_artifact_id -> proposal/invocation watermark_hash for open-cycle scientific proposals. */
  scientificInvocationWatermarksByArtifactId?: ReadonlyMap<string, string>;
  scopedPackets: readonly ResultInterpretationPacket[];
  scopedClaims: readonly ClaimCandidate[];
  otherCycleClaimIds: ReadonlySet<string>;
  scopedDossiers: readonly ImplementationDossier[];
  otherCycleDossierIds: ReadonlySet<string>;
  hasVerifiedCleanDossier: boolean;
  hasVerifiedHumanReviewedRiskyDossier: boolean;
  hasCompleteClaimTracePack: boolean;
  hasVerifiedConsumedMotiveEvolutionDecision: boolean;
  humanConfirmations: readonly HumanConfirmationRecord[];
  latestPreparation: {
    preparation_id: string;
    confirmation_record_id: string;
    source_kind?: import('@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts').ExperimentPreparationIntent['source']['kind'];
  } | null;
  artifacts: readonly PaperImplementationRuntimeArtifactCoverageSummary[];
  admissions: readonly PaperImplementationRuntimeAdmissionCoverageSummary[];
}

const CYCLE_TARGETED_SLOT_IDS = new Set<string>([
  PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_SLOT_ID,
  PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_SLOT_ID,
  PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_SLOT_ID,
  PAPER_IMPLEMENTATION_EXPERIMENT_CRITIQUE_SLOT_ID,
]);

const SCIENTIFIC_INPUT_SNAPSHOT_WATERMARK_RE = /\.scientific\.(sha256:[a-f0-9]{64})$/u;

/**
 * Classifies executor provenance independently of dry_run acceptance mode:
 * provider_llm and codex_assisted remain attributed to their real executor even in dry_run;
 * only mocked_llm or run_mode='mock' is classified as fixture.
 */
function classifyExecutionProvenance(
  artifact: PaperImplementationRuntimeArtifactCoverageSummary | null,
): PaperWorkspaceRuntimeSlotExecutionProvenance {
  if (!artifact) return 'none';
  if (artifact.execution_mode === 'mocked_llm' || artifact.run_mode === 'mock') {
    return 'fixture';
  }
  if (artifact.execution_mode === 'codex_assisted') {
    return 'codex_assisted';
  }
  return 'provider';
}

function findQualifiedFinalAdmission(
  artifact: PaperImplementationRuntimeArtifactCoverageSummary,
  admissionsByArtifactId: ReadonlyMap<string, PaperImplementationRuntimeAdmissionCoverageSummary[]>,
): PaperImplementationRuntimeAdmissionCoverageSummary | null {
  if (artifact.artifact_scope !== 'final' || artifact.runtime_status !== 'passed') {
    return null;
  }
  if (!artifact.final_artifact_hash || artifact.final_artifact_hash.trim().length === 0) {
    return null;
  }
  const records = admissionsByArtifactId.get(artifact.runtime_artifact_id) ?? [];
  const normalizedTargetType = normalizedPaperImplementationRefType(artifact.target_ref.ref_type);
  return records.find((record) => (
    record.admission_scope === 'final'
    && record.admission_status === 'admitted'
    && record.issue_codes.length === 0
    && record.slot_id === artifact.slot_id
    && record.runtime_artifact_id === artifact.runtime_artifact_id
    && record.runtime_artifact_hash === artifact.artifact_identity_hash
    && record.observed_source_hash_bundle_hash === artifact.source_hash_bundle_hash
    && record.expected_source_hash_bundle_hash === artifact.source_hash_bundle_hash
    && record.admitted_artifact_hash !== null
    && record.admitted_artifact_hash === artifact.final_artifact_hash
    && record.expected_final_artifact_hash === artifact.final_artifact_hash
    && normalizedPaperImplementationRefType(record.target_ref.ref_type) === normalizedTargetType
    && record.target_ref.ref_id === artifact.target_ref.ref_id
  )) ?? null;
}

function sourceRefsMatchActiveCycle(
  artifact: PaperImplementationRuntimeArtifactCoverageSummary,
  scope: {
    selectedCycleId: string;
    selectedClosure: PaperImplementationStoredValidationCycleClosureV2 | null;
    scopedPacketIds: ReadonlySet<string>;
    scopedClaimIds: ReadonlySet<string>;
  },
): boolean {
  for (const sourceRef of artifact.source_refs) {
    const type = normalizedPaperImplementationRefType(sourceRef.ref_type);
    if (type === 'validationcycle' && sourceRef.ref_id === scope.selectedCycleId) return true;
    if (type === 'resultinterpretationpacket' && scope.scopedPacketIds.has(sourceRef.ref_id)) return true;
    if (type === 'claimcandidate' && scope.scopedClaimIds.has(sourceRef.ref_id)) return true;
    if (
      (type === 'validationcycleclosure' || type === 'validationcycleclosurev2')
      && scope.selectedClosure?.closure.closure_id === sourceRef.ref_id
    ) {
      return true;
    }
  }
  return false;
}

function artifactMatchesActiveScope(
  slotId: string,
  artifact: PaperImplementationRuntimeArtifactCoverageSummary,
  scope: {
    selectedCycleId: string | null;
    cycleDiscoveryUnavailable: boolean;
    otherCycleIds: ReadonlySet<string>;
    selectedClosure: PaperImplementationStoredValidationCycleClosureV2 | null;
    scopedPacketIds: ReadonlySet<string>;
    scopedClaimIds: ReadonlySet<string>;
    otherCycleClaimIds: ReadonlySet<string>;
    scopedDossierIds: ReadonlySet<string>;
    otherCycleDossierIds: ReadonlySet<string>;
  },
): boolean {
  const refType = normalizedPaperImplementationRefType(artifact.target_ref.ref_type);
  const refId = artifact.target_ref.ref_id;

  if (!scope.selectedCycleId) {
    // Distinguish "no cycles exist yet" from "all known cycles excluded" or "cycle discovery failed".
    // Keep route-targeted planning (e.g. technical_route_candidate) visible unless linked to an excluded cycle.
    if (scope.otherCycleIds.size > 0 || scope.cycleDiscoveryUnavailable) {
      const linkedToExcludedCycle = artifact.source_refs.some(
        (sourceRef) =>
          normalizedPaperImplementationRefType(sourceRef.ref_type) === 'validationcycle'
          && scope.otherCycleIds.has(sourceRef.ref_id),
      );
      if (
        linkedToExcludedCycle
        || slotId === PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID
        || slotId === PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID
        || slotId === PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID
        || slotId === PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_SLOT_ID
        || slotId === PAPER_IMPLEMENTATION_EXPERIMENT_CRITIQUE_SLOT_ID
        || refType === 'validationcycle'
        || refType === 'resultinterpretationpacket'
        || refType === 'validationcycleclosure'
        || refType === 'validationcycleclosurev2'
        || refType === 'claimcandidate'
        || refType === 'implementationdossier'
      ) {
        return false;
      }
    }
    return true;
  }

  if (slotId === PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID) {
    if (
      scope.selectedClosure?.closure.accepted_proposal_id
      && artifact.runtime_artifact_id === scope.selectedClosure.closure.accepted_proposal_id
    ) {
      return true;
    }
    if (refType === 'validationcycle') return refId === scope.selectedCycleId;
    if (refType === 'resultinterpretationpacket') return scope.scopedPacketIds.has(refId);
    if (refType === 'validationcycleclosure' || refType === 'validationcycleclosurev2') {
      return scope.selectedClosure?.closure.closure_id === refId;
    }
    return false;
  }

  if (slotId === PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID) {
    if (refType === 'claimcandidate') {
      if (scope.scopedClaimIds.has(refId)) return true;
      if (scope.otherCycleClaimIds.has(refId)) return false;
      // Pre-materialization claim review: require explicit lineage to the selected cycle/packets.
      return sourceRefsMatchActiveCycle(artifact, {
        selectedCycleId: scope.selectedCycleId,
        selectedClosure: scope.selectedClosure,
        scopedPacketIds: scope.scopedPacketIds,
        scopedClaimIds: scope.scopedClaimIds,
      });
    }
    if (refType === 'resultinterpretationpacket') return scope.scopedPacketIds.has(refId);
    if (refType === 'validationcycle') return refId === scope.selectedCycleId;
    return false;
  }

  if (slotId === PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID) {
    if (refType === 'implementationdossier') {
      if (scope.scopedDossierIds.has(refId)) return true;
      if (scope.otherCycleDossierIds.has(refId)) return false;
      // Pre-materialization dossier audit: require explicit lineage to the selected cycle/closure/packets.
      return sourceRefsMatchActiveCycle(artifact, {
        selectedCycleId: scope.selectedCycleId,
        selectedClosure: scope.selectedClosure,
        scopedPacketIds: scope.scopedPacketIds,
        scopedClaimIds: scope.scopedClaimIds,
      });
    }
    if (refType === 'validationcycle') return refId === scope.selectedCycleId;
    if (refType === 'validationcycleclosure' || refType === 'validationcycleclosurev2') {
      return scope.selectedClosure?.closure.closure_id === refId;
    }
    return false;
  }

  if (CYCLE_TARGETED_SLOT_IDS.has(slotId) && refType === 'validationcycle') {
    return refId === scope.selectedCycleId;
  }

  if (refType === 'validationcycle' && scope.otherCycleIds.has(refId)) {
    return false;
  }

  return true;
}

function extractScientificProposalWatermark(
  artifact: PaperImplementationRuntimeArtifactCoverageSummary,
  watermarksByArtifactId?: ReadonlyMap<string, string>,
): string | null {
  if (artifact.scientific_closure_proposal_watermark_hash) {
    return artifact.scientific_closure_proposal_watermark_hash;
  }
  const fromInvocation = watermarksByArtifactId?.get(artifact.runtime_artifact_id);
  if (fromInvocation) return fromInvocation;
  const match = SCIENTIFIC_INPUT_SNAPSHOT_WATERMARK_RE.exec(artifact.input_snapshot_ref.ref_id);
  return match?.[1] ?? null;
}

function resolveSlotDisposition(
  slotId: string,
  input: BuildRuntimeSlotCoverageInput,
  confirmationsById: ReadonlyMap<string, HumanConfirmationRecord>,
): { kind: PaperWorkspaceRuntimeSlotDispositionKind; detail: string | null } {
  if (slotId === PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID) {
    if (input.hasVerifiedHumanReviewedRiskyDossier) {
      return {
        kind: 'human_confirmed',
        detail: '已通过绑定 dossier_export 人工确认完成风险/负结果就绪审阅',
      };
    }
    if (input.hasVerifiedCleanDossier && !input.selectedCycleIsRisky && input.selectedClosure) {
      return {
        kind: 'low_risk_deterministic',
        detail: '本轮验证周期及档案全部冻结来源均为正向且无风险解释，已通过确定性追溯门控就绪检查',
      };
    }
    return { kind: 'none', detail: null };
  }

  if (slotId === PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID) {
    if (input.scopedClaims.length === 0) {
      return { kind: 'none', detail: null };
    }
    const allHumanConfirmed = input.scopedClaims.every((claim) => {
      const confirmId = claim.boundary.human_confirmation_ref?.ref_id ?? null;
      const record = confirmId ? confirmationsById.get(confirmId) ?? null : null;
      if (
        !record
        || record.status !== 'active'
        || record.confirmed_by_actor_type !== 'human'
        || record.confirmation_scope !== 'strong_claim_acceptance'
        || !record.consumed_at
        || !record.consumed_by_ref
      ) {
        return false;
      }
      const targetMatches = record.target_refs.some(
        (ref) =>
          normalizedPaperImplementationRefType(ref.ref_type) === 'claimcandidate'
          && ref.ref_id === claim.claim_candidate_id
          && (ref.title_card_id == null || !input.titleCardId || ref.title_card_id === input.titleCardId),
      );
      const consumedMatches =
        normalizedPaperImplementationRefType(record.consumed_by_ref.ref_type) === 'claimcandidate'
        && record.consumed_by_ref.ref_id === claim.claim_candidate_id
        && (record.consumed_by_ref.title_card_id == null
          || !input.titleCardId
          || record.consumed_by_ref.title_card_id === input.titleCardId);
      return targetMatches && consumedMatches;
    });
    if (allHumanConfirmed) {
      return {
        kind: 'human_confirmed',
        detail: '本轮全部主张均已绑定对应主张目标并完成消费的人工确认记录',
      };
    }
    const allBoundedLowRisk =
      !input.selectedCycleIsRisky
      && input.hasCompleteClaimTracePack
      && input.scopedClaims.every(
        (claim) =>
          claim.claim_strength !== 'strong'
          && claim.boundary.scope_change !== 'expanded'
          && (claim.boundary_gate_status === 'allow_tentative'
            || claim.boundary_gate_status === 'allow_moderate'),
      );
    if (allBoundedLowRisk) {
      return {
        kind: 'low_risk_deterministic',
        detail: '本轮均为正向周期下的受限实证主张（非 strong/expanded），已通过确定性主张边界与追溯检查',
      };
    }
    return { kind: 'none', detail: null };
  }

  if (slotId === PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_SLOT_ID) {
    if (input.hasVerifiedConsumedMotiveEvolutionDecision) {
      return {
        kind: 'human_confirmed',
        detail: '已通过已消费的 motive_evolution_decision 人工确认完成动机演化决策',
      };
    }
    return { kind: 'none', detail: null };
  }

  if (slotId === PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_SLOT_ID) {
    const prep = input.latestPreparation;
    if (prep?.source_kind === 'human_authored' && input.selectedCycleId) {
      const record = confirmationsById.get(prep.confirmation_record_id) ?? null;
      const matchesPreparation = Boolean(
        record
        && record.status === 'active'
        && record.confirmed_by_actor_type === 'human'
        && record.confirmation_scope === 'work_order_admission'
        && record.consumed_at
        && record.consumed_by_ref
        && normalizedPaperImplementationRefType(record.consumed_by_ref.ref_type) === 'experimentpreparation'
        && record.consumed_by_ref.ref_id === prep.preparation_id
        && record.target_refs.some(
          (ref) =>
            normalizedPaperImplementationRefType(ref.ref_type) === 'validationcycle'
            && ref.ref_id === input.selectedCycleId,
        ),
      );
      if (matchesPreparation) {
        return {
          kind: 'human_confirmed',
          detail: '本轮实验设计为人工编写并已绑定对应 preparation 的 work_order_admission 人工确认',
        };
      }
    }
    return { kind: 'none', detail: null };
  }

  return { kind: 'none', detail: null };
}

/**
 * Pure read-only runtime-slot review coverage derived from the single
 * PAPER_IMPLEMENTATION_SLOT_MANIFEST_BINDINGS registry alongside (not inside)
 * the 17 PI domain leaves. Never dispatches model calls or mutates records.
 */
export function buildPaperWorkspaceRuntimeSlotCoverage(
  input: BuildRuntimeSlotCoverageInput,
): PaperWorkspaceRuntimeSlotCoverageSummary {
  const admissionsByArtifactId = new Map<string, PaperImplementationRuntimeAdmissionCoverageSummary[]>();
  for (const record of input.admissions) {
    const bucket = admissionsByArtifactId.get(record.runtime_artifact_id);
    if (bucket) {
      bucket.push(record);
    } else {
      admissionsByArtifactId.set(record.runtime_artifact_id, [record]);
    }
  }
  const confirmationsById = new Map(
    input.humanConfirmations.map((record) => [record.confirmation_record_id, record]),
  );
  const scope = {
    selectedCycleId: input.selectedCycleId,
    cycleDiscoveryUnavailable: Boolean(input.cycleDiscoveryUnavailable),
    otherCycleIds: new Set(input.allKnownCycleIds.filter((id) => id !== input.selectedCycleId)),
    selectedClosure: input.selectedClosure,
    scopedPacketIds: new Set(input.scopedPackets.map((packet) => packet.result_interpretation_packet_id)),
    scopedClaimIds: new Set(input.scopedClaims.map((claim) => claim.claim_candidate_id)),
    otherCycleClaimIds: input.otherCycleClaimIds,
    scopedDossierIds: new Set(input.scopedDossiers.map((dossier) => dossier.dossier_id)),
    otherCycleDossierIds: input.otherCycleDossierIds,
  };

  let passedCount = 0;
  let passedProviderCount = 0;
  let passedFixtureCount = 0;
  let blockedOrRejectedCount = 0;
  let humanOrLowRiskCount = 0;
  let notRunCount = 0;

  const slots: PaperWorkspaceRuntimeSlotCoverageItem[] = PAPER_IMPLEMENTATION_SLOT_MANIFEST_BINDINGS.map(
    (binding) => {
      const slotArtifacts = input.artifacts
        .filter((artifact) => artifact.slot_id === binding.slot_id)
        .sort((left, right) => (
          right.created_at.localeCompare(left.created_at)
          || right.runtime_artifact_id.localeCompare(left.runtime_artifact_id)
        ));
      const activeArtifacts = slotArtifacts.filter((artifact) =>
        artifactMatchesActiveScope(binding.slot_id, artifact, scope),
      );
      const otherTargetArtifactCount = slotArtifacts.length - activeArtifacts.length;
      const finalArtifacts = activeArtifacts.filter((artifact) => artifact.artifact_scope === 'final');
      const roleArtifacts = activeArtifacts.filter((artifact) => artifact.artifact_scope === 'role');

      // Find the newest admitted final + passed artifact matching exact target/source/watermark hashes.
      let passedMatch: {
        artifact: PaperImplementationRuntimeArtifactCoverageSummary;
        admission: PaperImplementationRuntimeAdmissionCoverageSummary;
      } | null = null;
      let staleOpenCycleProposalDetected = false;
      let unverifiedOpenCycleProposalDetected = false;
      for (const artifact of finalArtifacts) {
        const admission = findQualifiedFinalAdmission(artifact, admissionsByArtifactId);
        if (!admission) continue;
        if (binding.slot_id === PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID) {
          if (
            input.selectedClosure?.closure.accepted_proposal_id
            && input.selectedClosure.closure.accepted_proposal_hash
          ) {
            if (
              artifact.runtime_artifact_id !== input.selectedClosure.closure.accepted_proposal_id
              || artifact.final_artifact_hash !== input.selectedClosure.closure.accepted_proposal_hash
            ) {
              continue;
            }
          } else if (!input.selectedClosure) {
            if (input.failedWatermarkLookupArtifactIds?.has(artifact.runtime_artifact_id)) {
              unverifiedOpenCycleProposalDetected = true;
              continue;
            }
            const proposalWatermark = extractScientificProposalWatermark(
              artifact,
              input.scientificInvocationWatermarksByArtifactId,
            );
            if (proposalWatermark) {
              if (!input.currentOpenCycleWatermarkHash) {
                unverifiedOpenCycleProposalDetected = true;
                continue;
              }
              if (proposalWatermark !== input.currentOpenCycleWatermarkHash) {
                staleOpenCycleProposalDetected = true;
                continue;
              }
            }
          }
        }
        passedMatch = { artifact, admission };
        break;
      }

      if (passedMatch) {
        const provenance = classifyExecutionProvenance(passedMatch.artifact);
        passedCount += 1;
        if (provenance === 'provider') passedProviderCount += 1;
        if (provenance === 'fixture') passedFixtureCount += 1;
        return {
          slot_id: binding.slot_id,
          runtime_route_segment: binding.runtime_route_segment,
          materialization_class: binding.materialization_class,
          status: 'passed',
          execution_provenance: provenance,
          disposition_kind: 'none',
          disposition_detail: null,
          admitted_final_artifact_id: passedMatch.artifact.runtime_artifact_id,
          admitted_admission_record_id: passedMatch.admission.admission_record_id,
          target_ref: {
            ref_type: passedMatch.artifact.target_ref.ref_type,
            ref_id: passedMatch.artifact.target_ref.ref_id,
            version_id: passedMatch.artifact.target_ref.version_id ?? null,
          },
          source_hash_bundle_hash: passedMatch.artifact.source_hash_bundle_hash,
          final_artifact_hash: passedMatch.artifact.final_artifact_hash,
          admitted_artifact_hash: passedMatch.admission.admitted_artifact_hash,
          execution_mode: passedMatch.artifact.execution_mode,
          run_mode: passedMatch.artifact.run_mode,
          model_profile_id: passedMatch.artifact.model_profile_id,
          model_option_id: passedMatch.artifact.model_option_id,
          provider_call_count: passedMatch.artifact.provider_call_count,
          runtime_status: passedMatch.artifact.runtime_status,
          issue_codes: [],
          total_artifact_count: activeArtifacts.length,
          final_artifact_count: finalArtifacts.length,
          role_artifact_count: roleArtifacts.length,
          other_target_artifact_count: otherTargetArtifactCount,
        };
      }

      if (activeArtifacts.length > 0) {
        const latest = finalArtifacts[0] ?? activeArtifacts[0]!;
        const latestAdmissions = admissionsByArtifactId.get(latest.runtime_artifact_id) ?? [];
        const latestFinalAdmission =
          latestAdmissions.find((record) => record.admission_scope === 'final')
          ?? latestAdmissions[0]
          ?? null;
        const issueCodes = new Set<string>(latest.blocker_codes);
        if (staleOpenCycleProposalDetected) {
          issueCodes.add('RESULT_PROPOSAL_WATERMARK_STALE');
        }
        if (unverifiedOpenCycleProposalDetected) {
          issueCodes.add('RESULT_PROPOSAL_WATERMARK_UNVERIFIED');
        }
        if (latest.artifact_scope !== 'final') {
          issueCodes.add('FINAL_ARTIFACT_NOT_ADMITTED');
        }
        if (latest.runtime_status !== 'passed') {
          issueCodes.add(`RUNTIME_STATUS_${latest.runtime_status.toUpperCase()}`);
        }
        if (!latestFinalAdmission) {
          issueCodes.add('RUNTIME_ADMISSION_MISSING');
        } else {
          for (const code of latestFinalAdmission.issue_codes) issueCodes.add(code);
          if (latestFinalAdmission.admission_status !== 'admitted') {
            issueCodes.add('RUNTIME_ADMISSION_REJECTED');
          }
          if (
            latest.artifact_scope === 'final'
            && latestFinalAdmission.admission_scope === 'final'
            && (latestFinalAdmission.observed_source_hash_bundle_hash !== latest.source_hash_bundle_hash
              || latestFinalAdmission.admitted_artifact_hash !== latest.final_artifact_hash)
          ) {
            issueCodes.add('RUNTIME_ADMISSION_HASH_MISMATCH');
          }
        }
        blockedOrRejectedCount += 1;
        return {
          slot_id: binding.slot_id,
          runtime_route_segment: binding.runtime_route_segment,
          materialization_class: binding.materialization_class,
          status: 'blocked_or_rejected',
          execution_provenance: classifyExecutionProvenance(latest),
          disposition_kind: 'none',
          disposition_detail: null,
          admitted_final_artifact_id: null,
          admitted_admission_record_id: null,
          target_ref: {
            ref_type: latest.target_ref.ref_type,
            ref_id: latest.target_ref.ref_id,
            version_id: latest.target_ref.version_id ?? null,
          },
          source_hash_bundle_hash: latest.source_hash_bundle_hash,
          final_artifact_hash: latest.final_artifact_hash,
          admitted_artifact_hash: latestFinalAdmission?.admitted_artifact_hash ?? null,
          execution_mode: latest.execution_mode,
          run_mode: latest.run_mode,
          model_profile_id: latest.model_profile_id,
          model_option_id: latest.model_option_id,
          provider_call_count: latest.provider_call_count,
          runtime_status: latest.runtime_status,
          issue_codes: [...issueCodes],
          total_artifact_count: activeArtifacts.length,
          final_artifact_count: finalArtifacts.length,
          role_artifact_count: roleArtifacts.length,
          other_target_artifact_count: otherTargetArtifactCount,
        };
      }

      const disposition = resolveSlotDisposition(binding.slot_id, input, confirmationsById);
      if (disposition.kind !== 'none') {
        humanOrLowRiskCount += 1;
        return {
          slot_id: binding.slot_id,
          runtime_route_segment: binding.runtime_route_segment,
          materialization_class: binding.materialization_class,
          status: 'human_or_low_risk_disposition',
          execution_provenance: 'none',
          disposition_kind: disposition.kind,
          disposition_detail: disposition.detail,
          admitted_final_artifact_id: null,
          admitted_admission_record_id: null,
          target_ref: null,
          source_hash_bundle_hash: null,
          final_artifact_hash: null,
          admitted_artifact_hash: null,
          execution_mode: null,
          run_mode: null,
          model_profile_id: null,
          model_option_id: null,
          provider_call_count: 0,
          runtime_status: null,
          issue_codes: [],
          total_artifact_count: 0,
          final_artifact_count: 0,
          role_artifact_count: 0,
          other_target_artifact_count: otherTargetArtifactCount,
        };
      }

      notRunCount += 1;
      return {
        slot_id: binding.slot_id,
        runtime_route_segment: binding.runtime_route_segment,
        materialization_class: binding.materialization_class,
        status: 'not_run',
        execution_provenance: 'none',
        disposition_kind: 'none',
        disposition_detail: null,
        admitted_final_artifact_id: null,
        admitted_admission_record_id: null,
        target_ref: null,
        source_hash_bundle_hash: null,
        final_artifact_hash: null,
        admitted_artifact_hash: null,
        execution_mode: null,
        run_mode: null,
        model_profile_id: null,
        model_option_id: null,
        provider_call_count: 0,
        runtime_status: null,
        issue_codes: [],
        total_artifact_count: 0,
        final_artifact_count: 0,
        role_artifact_count: 0,
        other_target_artifact_count: otherTargetArtifactCount,
      };
    },
  );

  return {
    manifest_slot_count: PAPER_IMPLEMENTATION_SLOT_MANIFEST_BINDINGS.length,
    selected_validation_cycle_id: input.selectedCycleId,
    passed_count: passedCount,
    passed_provider_count: passedProviderCount,
    passed_fixture_count: passedFixtureCount,
    blocked_or_rejected_count: blockedOrRejectedCount,
    human_or_low_risk_disposition_count: humanOrLowRiskCount,
    not_run_count: notRunCount,
    slots,
  };
}
