import { hashExperimentPreparation } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import type { ExperimentScientificFinalizationReader } from '../repositories/experiment-scientific-finalization.reader.js';
import type { ExperimentFoundationScientificValidationV2Repository } from '../repositories/experiment-foundation-scientific-validation-v2.repository.js';
import { AppError } from '../errors/app-error.js';
import { computeScientificValidatorProfileHashV2 } from './experiment-foundation-v2-scientific-rule-engine.js';
import type { ExperimentFoundationV2ScientificValidationService } from './experiment-foundation-v2-scientific-validation-service.js';

export interface ScientificFinalizationResult {
  preparation_id: string;
  report_id: string | null;
  validation_status: 'passed' | 'failed' | 'unsupported' | null;
  blocker: { code: string; retryable: boolean } | null;
}

/** Composes native idempotent commands only. No Attempt, provider or PI evidence writer. */
export class ExperimentScientificFinalizationService {
  private cursor: string | null = null;
  constructor(private readonly options: {
    reader: ExperimentScientificFinalizationReader;
    repository: ExperimentFoundationScientificValidationV2Repository;
    scientific: ExperimentFoundationV2ScientificValidationService;
    enabled: () => boolean;
    recoverClosedPacket?: (scope: Awaited<ReturnType<ExperimentScientificFinalizationReader['readPreparationRun']>>) => Promise<unknown>;
  }) {}

  async finalize(preparationId: string): Promise<ScientificFinalizationResult> {
    const base = { preparation_id: preparationId, report_id: null, validation_status: null };
    if (!this.options.enabled()) return { ...base, blocker: { code: 'EXPERIMENT_CONTINUITY_DISABLED', retryable: false } };
    try {
      const selected = await this.options.reader.readPreparationRun(preparationId);
      // A terminal report is immutable, including failed/unsupported. Never rerun a newer validator.
      const existing = await this.options.scientific.getScientificValidation(selected.run_id);
      if (existing) await this.options.recoverClosedPacket?.(selected);
      if (existing) return { preparation_id: preparationId, report_id: existing.report.report_id,
        validation_status: existing.report.status, blocker: null };
      const run = await this.options.repository.loadRun(selected.run_id, selected.run_manifest_hash);
      if (!run) throw blocked('SCIENTIFIC_FINALIZATION_SCOPE_DRIFT');
      const sources = await this.options.reader.listSourceOutputs(run.run_id);
      const results = await this.options.repository.loadSourceBoundRunResults(run.run_id);
      for (const cell of run.ordered_cells) {
        if (results.some((result) => result.run_cell_id === cell.run_cell_id)) continue;
        const exact = sources.filter((source) => source.run_cell_id === cell.run_cell_id);
        if (exact.length !== 1) throw blocked(exact.length ? 'SCIENTIFIC_SOURCE_AMBIGUOUS' : 'SCIENTIFIC_SOURCE_PENDING');
        const source = exact[0]!;
        await this.options.scientific.generateExperimentResult({ run_cell_id: cell.run_cell_id,
          scientific_source_output_id: source.source_output_id,
          idempotency_key: `${source.source_output_id}:generate-scientific-result@v1` });
      }
      const protocol = await this.options.repository.resolveEvaluationProtocol(run.run_id);
      if (!protocol) throw blocked('SCIENTIFIC_PROTOCOL_MISSING');
      const complete = await this.options.repository.loadSourceBoundRunResults(run.run_id);
      const key = hashExperimentPreparation({ purpose: 'preparation-scientific-validation@v1', run_id: run.run_id,
        run_manifest_hash: run.run_manifest_hash, protocol: protocol.evaluation_protocol,
        results: run.ordered_cells.map((cell) => {
          const result = complete.find((item) => item.run_cell_id === cell.run_cell_id);
          return { run_cell_id: cell.run_cell_id, result_id: result?.result_id, content_hash: result?.content_hash };
        }), validator_profile_hash: computeScientificValidatorProfileHashV2() });
      const outcome = await this.options.scientific.validateScientificBatch({ run_id: run.run_id,
        expected_run_manifest_hash: run.run_manifest_hash, idempotency_key: `preparation:${key}` });
      await this.options.recoverClosedPacket?.(selected);
      return { preparation_id: preparationId, report_id: outcome.report.report_id,
        validation_status: outcome.report.status, blocker: null };
    } catch (error) {
      return { ...base, blocker: error instanceof AppError
        ? { code: String(error.details?.reason_code ?? error.errorCode), retryable: error.details?.reason_code === 'SCIENTIFIC_SOURCE_PENDING' }
        : { code: 'SCIENTIFIC_FINALIZATION_RETRYABLE', retryable: true } };
    }
  }

  async drain(limit = 20): Promise<ScientificFinalizationResult[]> {
    if (!this.options.enabled()) return [];
    const pageSize = Number.isFinite(limit) ? Math.max(1, Math.min(100, Math.floor(limit))) : 20;
    const ids = await this.options.reader.listCompletedPreparationIds(this.cursor, pageSize);
    const results: ScientificFinalizationResult[] = [];
    for (const id of ids) {
      this.cursor = id;
      results.push(await this.finalize(id));
    }
    if (ids.length < pageSize) this.cursor = null;
    return results;
  }
}

function blocked(reason: string) {
  return new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Scientific finalization requires attention.', { reason_code: reason });
}
