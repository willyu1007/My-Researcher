import type { PrismaClient } from '@prisma/client';
import type { ExperimentScientificFinalizationReader } from '../experiment-scientific-finalization.reader.js';
import type { PaperImplementationExperimentLineageV2Repository } from '../paper-implementation-experiment-lineage-v2.repository.js';
import type { PaperImplementationExperimentSpineV2Repository } from '../experiment-spine-v2.repository.js';
import { isEffectiveHead } from '../../services/paper-implementation-experiment-lineage-v2-service.js';
import { mapPreparationReceipt, preparationConflict } from './prisma-experiment-preparation-repository.js';

/** Selects only completed, bound preparations. EF still verifies every sealed source. */
export class PrismaExperimentScientificFinalizationReader implements ExperimentScientificFinalizationReader {
  constructor(private readonly prisma: PrismaClient,
    private readonly lineage: PaperImplementationExperimentLineageV2Repository,
    private readonly spine: PaperImplementationExperimentSpineV2Repository) {}

  async listCompletedPreparationIds(after: string | null, limit: number) {
    const rows = await this.prisma.paperImplementationExperimentPreparationReceipt.findMany({
      where: { completedRevisionId: { not: null }, ...(after ? { id: { gt: after } } : {}) },
      orderBy: { id: 'asc' }, take: limit, select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async readPreparationRun(id: string) {
    const row = await this.prisma.paperImplementationExperimentPreparationReceipt.findUnique({ where: { id } });
    if (!row) throw preparationConflict('PREPARATION_NOT_FOUND');
    const receipt = mapPreparationReceipt(row);
    if (!receipt.completed_branch_id || !receipt.completed_revision_id) throw preparationConflict('PREPARATION_INCOMPLETE');
    const cycle = await this.lineage.findValidationCycleExperimentLineage(receipt.implementation_project_id, receipt.validation_cycle_id);
    const branch = cycle?.branches.find((item) => item.branch_id === receipt.completed_branch_id);
    if (!branch || branch.current_admitted_revision_id !== receipt.completed_revision_id) throw preparationConflict('PREPARATION_HEAD_DRIFT');
    const run = branch.head_run;
    if (!isEffectiveHead(branch, run)) throw preparationConflict('EXPERIMENT_MATERIALIZATION_PENDING');
    const bundle = await this.spine.findRevisionBundle(branch.branch_id, receipt.completed_revision_id);
    const snapshot = bundle?.revision.work_order_revision;
    const binding = snapshot?.work_order_schema_version === 'v2' ? snapshot.preparation_binding : null;
    if (!binding || binding.preparation_id !== id || binding.preview_hash !== receipt.preview.preview_hash
      || binding.source_hash !== receipt.preview.source_hash || binding.confirmation_record_id !== receipt.confirmation_record_id) {
      throw preparationConflict('PREPARATION_BINDING_CONFLICT');
    }
    // Historical science uses its accepted snapshot, not today's template/source execution gate.
    return { implementation_project_id: receipt.implementation_project_id, validation_cycle_id: receipt.validation_cycle_id,
      run_id: run.run_id, run_manifest_hash: run.run_manifest_hash };
  }

  async listSourceOutputs(runId: string) {
    const rows = await this.prisma.experimentFoundationProvisionalOutputV2.findMany({
      where: { outputKind: 'scientific_result_manifest', outputClass: 'scientific_source', collectionAttempt: {
        collectionState: 'collected', executionAttempt: { runId, lifecycleState: 'succeeded', executionMode: 'real_provider', provenance: 'real_provider' },
      } }, select: { id: true, collectionAttempt: { select: { executionAttempt: { select: { runCellId: true } } } } },
      orderBy: { id: 'asc' },
    });
    return rows.map((row) => ({ run_cell_id: row.collectionAttempt.executionAttempt.runCellId, source_output_id: row.id }));
  }
}
