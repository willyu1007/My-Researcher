import { Ajv } from 'ajv';
import { SCIENTIFIC_WRITING_DELIVERY_VERSION, scientificWritingDeliverySchema,
  type ScientificWritingDelivery } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-writing-delivery-contracts';
import type { ImplementationDossier, PaperImplementationWritingEntryPacket } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import type { ScientificObservationRefV1 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-scientific-validation-v2-contracts';
import { serverHashExperimentV2SemanticContent, serverHashExperimentFoundationScientificObservationV1,
  serverHashPaperImplementationExperimentV2WorkOrderRevision } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import type { ExperimentFoundationScientificValidationV2Repository } from '../repositories/experiment-foundation-scientific-validation-v2.repository.js';
import type { PaperImplementationExperimentSpineV2Repository } from '../repositories/experiment-spine-v2.repository.js';
import type { ExperimentPreparationRepository } from '../repositories/experiment-preparation.repository.js';
import type { ScientificInterpretationInvocationRepository } from '../repositories/scientific-interpretation-invocation.repository.js';
import {
  resolveVerifiedRunN7QueueReceipts,
  type RunN7QueueReceiptReader,
} from './n7-queue-receipt-snapshot.js';
import type { PaperImplementationClosedInterpretationPacketViewReader } from './paper-implementation-result-packet-v2-materializer.js';
import { AppError } from '../errors/app-error.js';

const valid = new Ajv({ strict: false }).compile<ScientificWritingDelivery>(scientificWritingDeliverySchema);
const agNewsProfile = { version: 'hf-ag-news-fixed-writing@v1',
  selection_rule: 'Exact closed Packet primary comparison; base-zero-shot and lora-r8 observation references only.',
  conversion_rule: 'Stored integer ppm / 10000; metric in percent, absolute difference in percentage points; no reaggregation.', decimal_places: 4 as const };
const protocolProfile = { version: 'protocol-scientific-writing@v1',
  selection_rule: 'Exact closed Packet primary comparison and all ordered run-cell sealed observations for its primary observation_key.',
  conversion_rule: 'Stored integer ppm / 10000 in percent and percentage points; non-ppm stored numeric values verbatim; no reaggregation.', decimal_places: 4 as const };
function hash(content: unknown) {
  return serverHashExperimentV2SemanticContent({ record_kind: 'PaperImplementationScientificWritingDelivery',
    schema_version: SCIENTIFIC_WRITING_DELIVERY_VERSION, hash_profile: 'pi-scientific-writing-json@v1', content });
}
function requireDelivery(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Scientific writing delivery source is unavailable or inconsistent.', { reason_code: reason });
}

/** Immutable numeric projection of original owners. Never generates evidence, interpretation or a Closure. */
export class PaperImplementationWritingDeliveryService {
  constructor(private readonly options: {
    closedPackets: PaperImplementationClosedInterpretationPacketViewReader;
    scientific: Pick<ExperimentFoundationScientificValidationV2Repository, 'loadValidationByRunId' | 'loadSourceBoundRunResults' | 'loadScientificResultGenerationAuthority'>;
    spine: Pick<PaperImplementationExperimentSpineV2Repository, 'findRevisionBundle'>;
    preparations: Pick<ExperimentPreparationRepository, 'find'>;
    invocations: Pick<ScientificInterpretationInvocationRepository, 'listByCycle'>;
    execution?: RunN7QueueReceiptReader;
    enabled: () => boolean;
  }) {}

  async assemble(packetId: string, dossier: ImplementationDossier, cycleId: string): Promise<ScientificWritingDelivery> {
    requireDelivery(this.options.enabled(), 'EXPERIMENT_CONTINUITY_DISABLED');
    const projectId = dossier.implementation_project_id;
    const closureRef = dossier.source.closed_validation_cycle_snapshot_refs?.find((ref) => ref.validation_cycle_id === cycleId);
    requireDelivery(closureRef, 'WRITING_CYCLE_NOT_IN_DOSSIER');
    const views = (await Promise.all(dossier.source.result_interpretation_packet_refs.map(async (ref) => {
      const view = await this.options.closedPackets.findClosedInterpretationPacketView(projectId, ref.ref_id);
      requireDelivery(view && ref.version_id === view.packet.packet_content_hash, 'WRITING_PACKET_SOURCE_DRIFT');
      return view;
    }))).filter((view) => view.packet.validation_cycle_id === cycleId);
    requireDelivery(views.length === 1, 'WRITING_PACKET_SCOPE_AMBIGUOUS');
    const view = views[0]!; const closure = view.closure;
    requireDelivery(closure.closure_id === closureRef.closure_id && closure.closure_snapshot_hash === closureRef.closure_snapshot_hash
      && closure.closure_kind === 'scientific_evidence_assessed' && closure.scientific_authority, 'WRITING_CLOSURE_SOURCE_DRIFT');
    const branches = closure.closure_watermark.ordered_branches;
    requireDelivery(branches.length === 1, 'WRITING_TWO_CELL_SCOPE_REQUIRED');
    const branch = branches[0]!;
    requireDelivery(branch.effective_head_run_id && branch.effective_head_run_manifest_hash && branch.ordered_cells.length >= 2, 'WRITING_TWO_CELL_SCOPE_REQUIRED');
    const bundle = await this.options.spine.findRevisionBundle(branch.branch_id, branch.current_admitted_revision_id);
    const revision = bundle?.revision.work_order_revision;
    requireDelivery(revision?.work_order_schema_version === 'v2' && revision.preparation_binding
      && serverHashPaperImplementationExperimentV2WorkOrderRevision(revision) === branch.current_admitted_revision_hash, 'WRITING_PREPARATION_BINDING_MISSING');
    const binding = revision.preparation_binding;
    const accepted = await this.options.preparations.find(binding.preparation_id);
    requireDelivery(accepted && accepted.implementation_project_id === projectId && accepted.validation_cycle_id === cycleId
      && accepted.completed_branch_id === branch.branch_id && accepted.completed_revision_id === branch.current_admitted_revision_id
      && accepted.confirmation_record_id === binding.confirmation_record_id && accepted.preview.preview_hash === binding.preview_hash
      && accepted.preview.source_hash === binding.source_hash, 'WRITING_PREPARATION_SOURCE_DRIFT');
    const isAgNewsFixed = accepted.preview.intent.template_id === 'hf-ag-news-lora@v1';
    if (isAgNewsFixed) {
      requireDelivery(branch.ordered_cells.length === 2, 'WRITING_TWO_CELL_SCOPE_REQUIRED');
    }
    const stored = await this.options.scientific.loadValidationByRunId(branch.effective_head_run_id);
    requireDelivery(stored?.report.status === 'passed' && stored.report.run_manifest_hash === branch.effective_head_run_manifest_hash, 'WRITING_SCIENTIFIC_REPORT_UNQUALIFIED');
    const authority = closure.scientific_authority;
    const facts = stored.report.ordered_comparison_results?.filter((item) => item.status === 'passed'
      && item.fact?.comparison_fact_id === authority.primary_comparison_fact_id && item.fact.comparison_fact_hash === authority.primary_comparison_fact_hash) ?? [];
    requireDelivery(facts.length === 1 && facts[0]!.fact, 'WRITING_PRIMARY_COMPARISON_DRIFT');
    const comparison = facts[0]!.fact;
    const isPpmUnit = comparison.raw_effect.unit === 'ppm';
    requireDelivery(
      comparison.evaluation_protocol_revision_hash === authority.evaluation_protocol_content_hash
      && stored.report.evaluation_protocol.revision_id === authority.evaluation_protocol_revision_id
      && (isAgNewsFixed
        ? isPpmUnit && Number.isSafeInteger(comparison.raw_effect.value)
        : Number.isFinite(comparison.raw_effect.value)),
      'WRITING_PROTOCOL_DRIFT',
    );
    const results = await this.options.scientific.loadSourceBoundRunResults(branch.effective_head_run_id);
    const observationRefs = [comparison.left_observation_ref, comparison.right_observation_ref];
    const sources: ScientificWritingDelivery['sources'] = [];
    const rows: ScientificWritingDelivery['rows'] = [];
    const activeProfile = isAgNewsFixed ? agNewsProfile : protocolProfile;

    if (isAgNewsFixed) {
      for (const key of ['base-zero-shot', 'lora-r8'] as const) {
        const selected = results.filter((result) => result.cell_key === key);
        requireDelivery(selected.length === 1, 'WRITING_RESULT_SCOPE_AMBIGUOUS');
        const result = selected[0]!;
        const cell = branch.ordered_cells.find((item) => item.run_cell_id === result.run_cell_id);
        requireDelivery(cell?.complete_result_ref?.result_id === result.result_id && cell.complete_result_ref.result_content_hash === result.content_hash
          && stored.report.ordered_cell_results.some((ref) => ref.result_id === result.result_id && ref.result_content_hash === result.content_hash), 'WRITING_RESULT_SOURCE_DRIFT');
        const refs = observationRefs.filter((ref) => ref.result_id === result.result_id && ref.result_content_hash === result.content_hash);
        requireDelivery(refs.length === 1, 'WRITING_OBSERVATION_SCOPE_AMBIGUOUS');
        const ref = refs[0]!;
        const observations = result.metric_observations.filter((item) => item.observation_id === ref.observation_id
          && item.ordinal === ref.observation_ordinal && item.observation_key === ref.observation_key);
        requireDelivery(observations.length === 1, 'WRITING_OBSERVATION_MISSING');
        const observation = observations[0]!;
        requireDelivery(serverHashExperimentFoundationScientificObservationV1(observation) === ref.observation_hash
          && observation.metric_key === 'exact_match_accuracy_ppm' && observation.split_key === 'test' && observation.unit === 'ppm'
          && Number.isSafeInteger(observation.value) && observation.value >= 0 && observation.value <= 1000000, 'WRITING_OBSERVATION_DRIFT');
        const source = await this.options.scientific.loadScientificResultGenerationAuthority(result.run_cell_id, result.source_output_id);
        requireDelivery(source && source.source_output_hash === result.source_output_hash
          && source.execution_attempt_id === result.execution_attempt_id && source.collection_attempt_id === result.collection_attempt_id
          && source.run_manifest_hash === result.run_manifest_hash && source.source_manifest.ordered_observations.some((item) =>
            serverHashExperimentFoundationScientificObservationV1(item) === ref.observation_hash), 'WRITING_SEALED_SOURCE_DRIFT');
        sources.push({ result, manifest: source.source_manifest,
          provider_result_locator: `result-manifest://${source.source_manifest.upstream.provider_result_manifest_hash}` });
        rows.push({ row_key: key, value: observation.value, unit: 'ppm', display_value: (observation.value / 10000).toFixed(4),
          display_unit: 'percent', observation_refs: [ref] });
      }
      rows.push({ row_key: 'difference', value: comparison.raw_effect.value, unit: 'ppm',
        display_value: (comparison.raw_effect.value / 10000).toFixed(4), display_unit: 'percentage_points', observation_refs: observationRefs });
    } else {
      for (const cell of branch.ordered_cells) {
        const selected = results.filter((result) => result.run_cell_id === cell.run_cell_id);
        requireDelivery(selected.length === 1, 'WRITING_RESULT_SCOPE_AMBIGUOUS');
        const result = selected[0]!;
        requireDelivery(cell.complete_result_ref?.result_id === result.result_id && cell.complete_result_ref.result_content_hash === result.content_hash
          && stored.report.ordered_cell_results.some((ref) => ref.result_id === result.result_id && ref.result_content_hash === result.content_hash), 'WRITING_RESULT_SOURCE_DRIFT');
        const matchingComparisonRefs = observationRefs.filter(
          (ref) => ref.result_id === result.result_id && ref.result_content_hash === result.content_hash,
        );
        requireDelivery(matchingComparisonRefs.length <= 1, 'WRITING_OBSERVATION_SCOPE_AMBIGUOUS');
        const primaryObservationKey = comparison.left_observation_ref.observation_key;
        const observations = result.metric_observations.filter(
          (item) => item.observation_key === primaryObservationKey,
        );
        requireDelivery(observations.length === 1, 'WRITING_OBSERVATION_MISSING');
        const observation = observations[0]!;
        const observationHash = serverHashExperimentFoundationScientificObservationV1(observation);
        const ref: ScientificObservationRefV1 = matchingComparisonRefs[0] ?? {
          run_cell_id: result.run_cell_id,
          result_id: result.result_id,
          result_content_hash: result.content_hash,
          observation_id: observation.observation_id,
          observation_ordinal: observation.ordinal,
          observation_key: observation.observation_key,
          observation_hash: observationHash,
        };
        requireDelivery(
          ref.observation_id === observation.observation_id
          && ref.observation_ordinal === observation.ordinal
          && ref.observation_key === observation.observation_key
          && ref.observation_hash === observationHash
          && observation.unit === comparison.raw_effect.unit
          && Number.isFinite(observation.value),
          'WRITING_OBSERVATION_DRIFT',
        );
        const source = await this.options.scientific.loadScientificResultGenerationAuthority(result.run_cell_id, result.source_output_id);
        requireDelivery(source && source.source_output_hash === result.source_output_hash
          && source.execution_attempt_id === result.execution_attempt_id && source.collection_attempt_id === result.collection_attempt_id
          && source.run_manifest_hash === result.run_manifest_hash && source.source_manifest.ordered_observations.some((item) =>
            serverHashExperimentFoundationScientificObservationV1(item) === ref.observation_hash), 'WRITING_SEALED_SOURCE_DRIFT');
        sources.push({ result, manifest: source.source_manifest,
          provider_result_locator: `result-manifest://${source.source_manifest.upstream.provider_result_manifest_hash}` });
        rows.push({
          row_key: result.cell_key,
          value: observation.value,
          unit: observation.unit,
          display_value: isPpmUnit ? (observation.value / 10000).toFixed(4) : observation.value.toFixed(4),
          display_unit: isPpmUnit ? 'percent' : 'raw',
          observation_refs: [ref],
        });
      }
      rows.push({
        row_key: 'difference',
        value: comparison.raw_effect.value,
        unit: comparison.raw_effect.unit,
        display_value: isPpmUnit ? (comparison.raw_effect.value / 10000).toFixed(4) : comparison.raw_effect.value.toFixed(4),
        display_unit: isPpmUnit ? 'percentage_points' : 'raw',
        observation_refs: observationRefs,
      });
    }
    const invocations = (await this.options.invocations.listByCycle(projectId, cycleId)).filter((receipt) =>
      receipt.preparation_id === binding.preparation_id && receipt.watermark_hash === closure.closure_watermark.closure_input_hash
      && receipt.result?.status === 'passed' && receipt.result.final_runtime_artifact?.runtime_artifact_id === closure.accepted_proposal_id
      && receipt.result.final_runtime_artifact.final_artifact_hash === closure.accepted_proposal_hash);
    requireDelivery(invocations.length === 1, 'WRITING_INTERPRETATION_SOURCE_DRIFT');
    const invocation = invocations[0]!;
    const modelOptionId = invocation.result?.final_runtime_artifact?.model_option_id;
    requireDelivery(modelOptionId, 'WRITING_INTERPRETATION_MODEL_MISSING');
    const verifiedQueueReceipts = this.options.execution
      ? await resolveVerifiedRunN7QueueReceipts(
        branch.effective_head_run_id,
        this.options.execution,
        { contributingAttemptIds: sources.map((item) => item.result.execution_attempt_id) },
      )
      : [];
    const queueObligationReceiptRefs = verifiedQueueReceipts.map((item) => item.receipt_ref);
    const content: Omit<ScientificWritingDelivery, 'content_hash'> = {
      schema_version: SCIENTIFIC_WRITING_DELIVERY_VERSION, writing_entry_packet_id: packetId, dossier,
      preparation_binding: binding, accepted_preview: accepted.preview, closure,
      result_packet_ref: { ref_type: 'result_interpretation_packet', ref_id: view.packet.result_interpretation_packet_id,
        version_id: view.packet.packet_content_hash },
      validation_report_ref: { ref_type: 'scientific_validation_report', ref_id: stored.report.report_id, version_id: stored.report.validation_hash },
      invocation: { receipt_id: invocation.id, input_hash: invocation.input_hash, watermark_hash: invocation.watermark_hash,
        model_option_id: modelOptionId, proposal_id: closure.accepted_proposal_id!, proposal_hash: closure.accepted_proposal_hash! },
      sources, comparison, rows,
      ...(queueObligationReceiptRefs.length > 0
        ? { queue_obligation_receipt_refs: queueObligationReceiptRefs }
        : {}),
      generator: { ...activeProfile, profile_hash: hash(activeProfile) },
    };
    const delivery = { ...content, content_hash: hash(content) };
    if (!valid(delivery)) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Scientific writing delivery schema is inconsistent.', { reason_code: 'WRITING_DELIVERY_SCHEMA_INVALID', schema_errors: valid.errors });
    return delivery;
  }
}

/** Read the committed snapshot, independent of new heads, templates, flags or generator versions. */
export function readScientificWritingDelivery(packet: PaperImplementationWritingEntryPacket): ScientificWritingDelivery {
  const value: unknown = packet.packet_payload.scientific_delivery;
  requireDelivery(valid(value), 'WRITING_DELIVERY_UNAVAILABLE');
  const { content_hash, ...content } = value;
  requireDelivery(hash(content) === content_hash && value.writing_entry_packet_id === packet.writing_entry_packet_id
    && value.dossier.dossier_id === packet.dossier_id && value.dossier.dossier_hash === packet.dossier_hash
    && value.dossier.dossier_version === packet.dossier_version, 'WRITING_DELIVERY_CONTENT_DRIFT');
  return value;
}

export function scientificWritingDeliveryCsv(delivery: ScientificWritingDelivery): string {
  const quote = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`;
  const queueReceiptRefs = delivery.queue_obligation_receipt_refs ?? [];
  const header = queueReceiptRefs.length > 0
    ? [
      'row',
      'value',
      'unit',
      'display_value',
      'display_unit',
      'delivery_hash',
      'n7_confirmation_qualification',
      'n7_queue_obligation_receipt_refs',
    ]
    : [
      'row',
      'value',
      'unit',
      'display_value',
      'display_unit',
      'delivery_hash',
      'n7_confirmation_qualification',
    ];
  const formattedQueueRefs = queueReceiptRefs
    .map((ref) => (ref.version_id ? `${ref.ref_type}:${ref.ref_id}@${ref.version_id}` : `${ref.ref_type}:${ref.ref_id}`))
    .join(';');
  return [
    header,
    ...delivery.rows.map((row) => {
      const base = [
        row.row_key,
        row.value,
        row.unit,
        row.display_value,
        row.display_unit,
        delivery.content_hash,
        delivery.closure.scientific_authority?.n7_confirmation_qualification ?? 'not_established',
      ];
      return queueReceiptRefs.length > 0 ? [...base, formattedQueueRefs] : base;
    }),
  ].map((row) => row.map(quote).join(',')).join('\r\n') + '\r\n';
}
