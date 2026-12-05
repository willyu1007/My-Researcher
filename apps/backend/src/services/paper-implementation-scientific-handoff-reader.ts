import type {
  PaperImplementationRecommendedP1Review,
  PaperImplementationScientificHandoff,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-scientific-handoff-contracts';
import {
  PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID,
  PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID,
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROFILE_ID,
  type RunPaperImplementationResultAnalysisRuntimeRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import type { ScientificInterpretationInvocationRepository, ScientificInterpretationInvocationReceipt } from '../repositories/scientific-interpretation-invocation.repository.js';
import type { PaperImplementationExperimentLineageV2Repository } from '../repositories/paper-implementation-experiment-lineage-v2.repository.js';
import type { ExperimentFoundationScientificValidationV2Repository } from '../repositories/experiment-foundation-scientific-validation-v2.repository.js';
import type { PaperImplementationExactClosureReader, PaperImplementationResultClaimDossierRepository } from '../repositories/paper-implementation-result-claim-dossier.repository.js';
import type { PaperImplementationCycleReadinessV2Service } from './paper-implementation-cycle-readiness-v2-service.js';
import type { PaperImplementationScientificClosureContextResolver } from './paper-implementation-scientific-closure-context-service.js';
import { isEffectiveHead } from './paper-implementation-experiment-lineage-v2-service.js';
import { isRiskyResultReviewTarget } from './paper-implementation-governance-gate-refs.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';
import { AppError } from '../errors/app-error.js';

function invocationState(receipt: ScientificInterpretationInvocationReceipt): PaperImplementationScientificHandoff['invocations'][number]['state'] {
  if (receipt.result) return receipt.result.status === 'passed' ? 'complete' : 'failed';
  if (receipt.invocation) return 'response_durable';
  if (receipt.lease_owner && receipt.lease_expires_at && receipt.lease_expires_at > new Date().toISOString()) return 'in_flight';
  return receipt.dispatched_at ? 'ambiguous_external_effect' : receipt.last_error_code ? 'failed' : 'prepared';
}

/** Read-only scientific handoff. Prepares inputs and choices, never invokes or accepts them. */
export class PaperImplementationScientificHandoffReader {
  constructor(private readonly options: {
    invocations: ScientificInterpretationInvocationRepository;
    readiness: Pick<PaperImplementationCycleReadinessV2Service, 'evaluate'>;
    context: PaperImplementationScientificClosureContextResolver;
    lineage: Pick<PaperImplementationExperimentLineageV2Repository, 'findValidationCycleExperimentLineage'>;
    scientific: Pick<ExperimentFoundationScientificValidationV2Repository, 'loadValidationByRunId' | 'loadSourceBoundRunResults' | 'resolveEvaluationProtocol'>;
    closure: PaperImplementationExactClosureReader;
    packets: Pick<PaperImplementationResultClaimDossierRepository, 'listResultInterpretationPackets'>;
    enabled: () => boolean;
  }) {}

  async read(projectId: string, cycleId: string): Promise<PaperImplementationScientificHandoff | null> {
    const [preparations, receipts] = await Promise.all([
      this.options.invocations.listPreparationIds(projectId, cycleId), this.options.invocations.listByCycle(projectId, cycleId),
    ]);
    if (!preparations.length && !receipts.length) return null;
    const [closure, readiness] = await Promise.all([this.options.closure.findStoredClosureByCycle(cycleId), this.options.readiness.evaluate(cycleId)]);
    if (closure && closure.implementation_project_id !== projectId) throw new AppError(409, 'VERSION_CONFLICT', 'Scientific handoff scope drifted.');
    const watermark = closure?.closure.closure_watermark ?? readiness.watermark;
    const invocations = receipts.map((receipt) => ({ receipt_id: receipt.id, execution_sequence: receipt.execution_sequence,
      state: invocationState(receipt), watermark_hash: receipt.watermark_hash, current: receipt.watermark_hash === watermark.closure_input_hash,
      proposal_id: receipt.result?.status === 'passed' && receipt.result.final_admission_record?.admission_status === 'admitted'
        ? receipt.result.final_runtime_artifact?.runtime_artifact_id ?? null : null,
      proposal_hash: receipt.result?.status === 'passed' && receipt.result.final_admission_record?.admission_status === 'admitted'
        ? receipt.result.final_runtime_artifact?.final_artifact_hash ?? null : null,
      replay_request: receipt.command_input,
    }));
    const base = { enabled: this.options.enabled(), expected_cycle_version: watermark.expected_cycle_version,
      expected_closure_watermark_hash: watermark.closure_input_hash, interpretation_request: null, invocations, blocker_code: null };
    if (closure) {
      const packets = await this.options.packets.listResultInterpretationPackets(projectId);
      const projectedPacket = packets.find(
        (packet) => 'closure_id' in packet && packet.closure_id === closure.closure.closure_id,
      );
      const recommendedP1Reviews: PaperImplementationRecommendedP1Review[] = [];
      if (projectedPacket && closure.closure.closure_kind === 'scientific_evidence_assessed') {
        const packetRef = {
          ref_type: 'result_interpretation_packet',
          ref_id: projectedPacket.result_interpretation_packet_id,
          version_id: projectedPacket.packet_content_hash ?? null,
        };
        const closureRef = {
          validation_cycle_id: cycleId,
          closure_id: closure.closure.closure_id,
          closure_snapshot_hash: closure.closure.closure_snapshot_hash,
        };
        if (projectedPacket.claim_implications.allowed_claim_ceiling === 'strong') {
          recommendedP1Reviews.push({
            slot_id: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID,
            trigger_reasons: ['strong_claim_ceiling_eligible'],
            endpoint: `/paper-implementation/projects/${encodeURIComponent(projectId)}/runtime-slots/claim-boundary-debate/run`,
            result_interpretation_packet_ref: packetRef,
            closure_ref: closureRef,
          });
        }
        const dossierTriggerReasons: string[] = [];
        if (
          isRiskyResultReviewTarget({
            interpretation_gate_status: projectedPacket.interpretation_gate_status,
            scientific_disposition: closure.closure.scientific_disposition,
          })
        ) {
          dossierTriggerReasons.push(
            closure.closure.scientific_disposition === 'negative'
              ? 'negative_scientific_disposition'
              : closure.closure.scientific_disposition === 'inconclusive'
                ? 'inconclusive_scientific_disposition'
                : 'passed_with_risk_interpretation',
          );
        }
        if (projectedPacket.source.failed_run_refs.length > 0) {
          dossierTriggerReasons.push('failed_runs_present');
        }
        if (projectedPacket.source.inconclusive_run_refs.length > 0) {
          dossierTriggerReasons.push('inconclusive_runs_present');
        }
        if (dossierTriggerReasons.length > 0) {
          recommendedP1Reviews.push({
            slot_id: PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID,
            trigger_reasons: dossierTriggerReasons,
            endpoint: `/paper-implementation/projects/${encodeURIComponent(projectId)}/runtime-slots/dossier-readiness-audit/run`,
            result_interpretation_packet_ref: packetRef,
            closure_ref: closureRef,
          });
        }
      }
      return {
        ...base,
        state: projectedPacket || closure.closure.closure_kind !== 'scientific_evidence_assessed'
          ? 'historical_complete'
          : 'packet_projection_pending',
        ...(recommendedP1Reviews.length > 0 ? { recommended_p1_reviews: recommendedP1Reviews } : {}),
      };
    }
    if (readiness.status === 'blocked') return { ...base, state: 'blocked', blocker_code: readiness.ordered_blockers[0]?.code ?? 'SCIENTIFIC_CYCLE_NOT_READY' };
    const lineage = await this.options.lineage.findValidationCycleExperimentLineage(projectId, cycleId);
    const activeBranches = (lineage?.branches ?? []).filter((branch) => !branch.retired_at);
    const reports = await Promise.all(activeBranches.flatMap((branch) => isEffectiveHead(branch, branch.head_run)
      ? [this.options.scientific.loadValidationByRunId(branch.head_run.run_id)] : []));
    if (reports.some((outcome) => outcome && outcome.report.status !== 'passed')) return { ...base, state: 'scientific_validation_failed', blocker_code: 'SCIENTIFIC_VALIDATION_NOT_QUALIFIED' };
    if (!reports.length || reports.some((report) => !report)) {
      for (const branch of activeBranches) {
        const run = branch.head_run;
        if (!isEffectiveHead(branch, run)) continue;
        if (await this.options.scientific.loadValidationByRunId(run.run_id)) continue;
        const [results, protocol] = await Promise.all([this.options.scientific.loadSourceBoundRunResults(run.run_id), this.options.scientific.resolveEvaluationProtocol(run.run_id)]);
        if (!protocol) return { ...base, state: 'blocked', blocker_code: 'SCIENTIFIC_PROTOCOL_MISSING' };
        for (const cell of run.cells) {
          if (results.some((result) => result.run_cell_id === cell.run_cell_id)) continue;
          const collected = run.attempts.filter((attempt) => attempt.run_cell_id === cell.run_cell_id && attempt.execution_mode === 'real_provider'
            && attempt.lifecycle_state === 'succeeded' && attempt.collection?.collection_state === 'collected');
          const sources = collected.filter((attempt) => attempt.collection?.output_kinds.includes('scientific_result_manifest'));
          if (collected.length && sources.length !== 1) return { ...base, state: 'blocked',
            blocker_code: sources.length ? 'SCIENTIFIC_SOURCE_AMBIGUOUS' : 'SCIENTIFIC_SOURCE_UNAVAILABLE' };
        }
      }
      return { ...base, state: 'collecting_facts', blocker_code: 'SCIENTIFIC_FINALIZATION_PENDING' };
    }
    if (readiness.status !== 'ready_with_evidence') return { ...base, state: 'awaiting_evidence_relay', blocker_code: readiness.ordered_blockers[0]?.code ?? null };
    try {
      const resolution = await this.options.context.resolve({ implementation_project_id: projectId, validation_cycle_id: cycleId,
        expected_closure_watermark_hash: watermark.closure_input_hash, title_card_id: null });
      const request: RunPaperImplementationResultAnalysisRuntimeRequest = { run_mode: 'product', execution_mode: 'provider_llm',
        model_profile_id: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROFILE_ID,
        target_ref: { ref_type: 'validation_cycle', ref_id: cycleId },
        input_snapshot_ref: { ref_type: 'implementation_input_snapshot', ref_id: `${cycleId}.scientific.${watermark.closure_input_hash}` },
        input_snapshot_hash: sha256Text(stableStringify(resolution.context)),
        source_refs: resolution.authoritative_sources.map((source) => source.source_ref),
        source_hashes: resolution.authoritative_sources.map((source) => source.source_hash),
        scientific_closure_intent: { schema_version: 'PaperImplementationScientificClosureIntent@v1', expected_closure_watermark_hash: watermark.closure_input_hash } };
      const current = invocations.filter((invocation) => invocation.current);
      const state = current.some((invocation) => invocation.state === 'in_flight') ? 'interpretation_running'
        : current.some((invocation) => invocation.state === 'response_durable' || invocation.state === 'prepared') ? 'local_recovery_ready'
        : current.some((invocation) => invocation.proposal_id) ? 'proposal_pending_review'
        : current.some((invocation) => invocation.state === 'ambiguous_external_effect') ? 'ambiguous_external_effect'
        : current.some((invocation) => invocation.state === 'failed') ? 'interpretation_failed'
        : current.length ? 'local_recovery_ready'
        : invocations.length ? 'proposal_stale' : 'interpretation_ready';
      return { ...base, state, interpretation_request: request };
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      return { ...base, state: 'blocked', blocker_code: String(error.details?.reason_code ?? error.errorCode) };
    }
  }
}
