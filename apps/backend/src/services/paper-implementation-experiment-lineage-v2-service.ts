import type {
  ProjectValidationCyclesLineageV2Response,
  ValidationCycleExperimentLineageEffectiveHeadRunV2,
  ValidationCycleExperimentLineageQueueObligationReceiptV2,
  ValidationCycleExperimentLineageV2Response,
  WorkOrderBranchRevisionHistoryV2Response,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-lineage-v2-contracts';

import type {
  PaperImplementationExperimentLineageV2BranchRecord,
  PaperImplementationExperimentLineageV2CycleReadModel,
  PaperImplementationExperimentLineageV2HeadRunRecord,
  PaperImplementationExperimentLineageV2ProjectCyclesReadModel,
  PaperImplementationExperimentLineageV2Repository,
} from '../repositories/paper-implementation-experiment-lineage-v2.repository.js';

export type PaperImplementationExperimentLineageV2ServiceReasonCode =
  | 'IMPLEMENTATION_PROJECT_NOT_FOUND'
  | 'VALIDATION_CYCLE_NOT_FOUND'
  | 'WORK_ORDER_BRANCH_NOT_FOUND';

export class PaperImplementationExperimentLineageV2ServiceError extends Error {
  constructor(
    public readonly reasonCode: PaperImplementationExperimentLineageV2ServiceReasonCode,
    message: string,
  ) {
    super(message);
    this.name = 'PaperImplementationExperimentLineageV2ServiceError';
  }
}

export interface PaperImplementationExperimentLineageV2ServiceOptions {
  repository: PaperImplementationExperimentLineageV2Repository;
  readRunQueueReceipts?: (
    runId: string,
    options?: { contributingAttemptIds?: readonly string[] },
  ) => Promise<ValidationCycleExperimentLineageQueueObligationReceiptV2[]>;
}

export interface PaperImplementationExperimentLineageV2ActionAttempt {
  execution_attempt_id: string;
  run_cell_id: string;
  execution_mode: string;
  lifecycle_state: string;
}

export interface PaperImplementationExperimentLineageV2ActionHead {
  branch_id: string;
  run_id: string;
  run_cell_ids: string[];
  attempts: PaperImplementationExperimentLineageV2ActionAttempt[];
}

export interface PaperImplementationExperimentLineageV2ActionContext {
  implementation_project_id: string;
  validation_cycle_id: string;
  lifecycle_status: string;
  closure: ValidationCycleExperimentLineageV2Response['validation_cycle']['closure'];
  effective_heads: PaperImplementationExperimentLineageV2ActionHead[];
}

export interface PaperImplementationSemanticLineageSnapshotV2 {
  implementation_project_id: string;
  validation_cycles: Array<{
    summary: ProjectValidationCyclesLineageV2Response['validation_cycles'][number];
    lineage: ValidationCycleExperimentLineageV2Response;
  }>;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function isEffectiveHead(
  branch: PaperImplementationExperimentLineageV2BranchRecord,
  run: PaperImplementationExperimentLineageV2HeadRunRecord | null,
): run is PaperImplementationExperimentLineageV2HeadRunRecord {
  return run !== null
    && run.head_acknowledged
    && branch.head_revision_id === branch.current_admitted_revision_id
    && branch.head_revision_sequence === branch.current_admitted_revision_sequence
    && branch.head_run_id === run.run_id
    && branch.head_run_manifest_hash === run.run_manifest_hash
    && run.external_pi_branch_id === branch.branch_id
    && run.external_pi_work_order_revision_id === branch.current_admitted_revision_id
    && run.external_pi_work_order_revision_hash === branch.current_admitted_revision_hash
    && run.external_pi_revision_sequence === branch.current_admitted_revision_sequence;
}

function effectiveHeadResponse(
  run: PaperImplementationExperimentLineageV2HeadRunRecord,
): ValidationCycleExperimentLineageEffectiveHeadRunV2 {
  const cells = [...run.cells].sort((left, right) => (
    left.ordinal - right.ordinal
    || compareText(left.run_cell_id, right.run_cell_id)
  ));
  const ordinalByCellId = new Map(cells.map((cell) => [cell.run_cell_id, cell.ordinal]));
  const attempts = [...run.attempts].sort((left, right) => (
    (ordinalByCellId.get(left.run_cell_id) ?? Number.MAX_SAFE_INTEGER)
      - (ordinalByCellId.get(right.run_cell_id) ?? Number.MAX_SAFE_INTEGER)
    || left.attempt_sequence - right.attempt_sequence
    || compareText(left.execution_attempt_id, right.execution_attempt_id)
  ));
  return {
    run_id: run.run_id,
    run_manifest_hash: run.run_manifest_hash,
    ordered_cells: cells.map((cell) => ({
      ordinal: cell.ordinal,
      cell_key: cell.cell_key,
      training_task_spec_id: cell.training_task_spec_id,
      training_task_spec_hash: cell.training_task_spec_hash,
    })),
    ordered_attempts: attempts.map((attempt) => ({
      execution_attempt_id: attempt.execution_attempt_id,
      attempt_sequence: attempt.attempt_sequence,
      execution_mode: attempt.execution_mode,
      lifecycle_state: attempt.lifecycle_state,
      terminal_reason_code: attempt.terminal_reason_code,
      updated_at: attempt.updated_at,
    })),
    collection_summaries: attempts
      .filter((attempt) => attempt.collection !== null)
      .map((attempt) => ({
        execution_attempt_id: attempt.execution_attempt_id,
        collection_state: attempt.collection!.collection_state,
        output_kinds: [...new Set(attempt.collection!.output_kinds)].sort(compareText),
      })),
  };
}

function projectValidationCyclesResponse(
  readModel: PaperImplementationExperimentLineageV2ProjectCyclesReadModel,
): ProjectValidationCyclesLineageV2Response {
  return {
    implementation_project_id: readModel.implementation_project_id,
    validation_cycles: [...readModel.cycles]
      .sort((left, right) => (
        compareText(right.created_at, left.created_at)
        || compareText(left.validation_cycle_id, right.validation_cycle_id)
      ))
      .map((cycle) => ({
        validation_cycle_id: cycle.validation_cycle_id,
        status: cycle.lifecycle_status,
        ...(cycle.supersedes_cycle_id ? { supersedes_cycle_id: cycle.supersedes_cycle_id } : {}),
        target_ref: {
          type: cycle.target_ref_type,
          id: cycle.target_ref_id,
          version: cycle.target_version_id,
        },
        created_at: cycle.created_at,
        closure: cycle.closure,
        branch_count: cycle.branch_count,
        admitted_branch_count: cycle.admitted_branch_count,
        total_run_count: cycle.total_run_count,
        active_real_attempt_count: cycle.active_real_attempt_count,
      })),
  };
}

function validationCycleLineageResponse(
  readModel: PaperImplementationExperimentLineageV2CycleReadModel,
): ValidationCycleExperimentLineageV2Response {
  const branches = [...readModel.branches].sort((left, right) => (
    compareText(left.branch_key, right.branch_key)
    || compareText(left.branch_id, right.branch_id)
  ));
  return {
    implementation_project_id: readModel.implementation_project_id,
    validation_cycle: {
      validation_cycle_id: readModel.validation_cycle_id,
      status: readModel.lifecycle_status,
      ...(readModel.supersedes_cycle_id ? { supersedes_cycle_id: readModel.supersedes_cycle_id } : {}),
      target_ref: {
        type: readModel.target_ref_type,
        id: readModel.target_ref_id,
        version: readModel.target_version_id,
      },
      created_at: readModel.created_at,
      closure: readModel.closure,
    },
    branches: branches.map((branch, index) => {
      const common = {
        ordinal: index + 1,
        branch_id: branch.branch_id,
        branch_key: branch.branch_key,
        parent_branch_key: branch.parent_branch_key,
        ...(branch.retired_at
          ? {
            retired_at: branch.retired_at,
            retired_reason: branch.retired_reason ?? null,
          }
          : {}),
        current_admitted_revision: {
          work_order_revision_id: branch.current_admitted_revision_id,
          work_order_revision_hash: branch.current_admitted_revision_hash,
          revision_sequence: branch.current_admitted_revision_sequence,
        },
      };
      return isEffectiveHead(branch, branch.head_run)
        ? {
          ...common,
          effective_head_run: effectiveHeadResponse(branch.head_run),
          head_blocker: null,
        }
        : {
          ...common,
          effective_head_run: null,
          head_blocker: 'BRANCH_HEAD_NOT_FROZEN',
        };
    }),
  };
}

export class PaperImplementationExperimentLineageV2Service {
  constructor(
    private readonly options: PaperImplementationExperimentLineageV2ServiceOptions,
  ) {}

  async listProjectValidationCycles(
    implementationProjectId: string,
  ): Promise<ProjectValidationCyclesLineageV2Response> {
    const readModel = await this.options.repository.listProjectValidationCycles(
      implementationProjectId,
    );
    if (!readModel) {
      throw new PaperImplementationExperimentLineageV2ServiceError(
        'IMPLEMENTATION_PROJECT_NOT_FOUND',
        `ImplementationProject does not exist: ${implementationProjectId}`,
      );
    }
    return projectValidationCyclesResponse(readModel);
  }

  async listProjectSemanticLineageSnapshot(
    implementationProjectId: string,
  ): Promise<PaperImplementationSemanticLineageSnapshotV2> {
    const readModel = await this.options.repository.findProjectSemanticLineageSnapshot(
      implementationProjectId,
    );
    if (!readModel) {
      throw new PaperImplementationExperimentLineageV2ServiceError(
        'IMPLEMENTATION_PROJECT_NOT_FOUND',
        `ImplementationProject does not exist: ${implementationProjectId}`,
      );
    }
    const project = projectValidationCyclesResponse(readModel.project_cycles);
    const enrichedLineages = await Promise.all(
      readModel.cycle_lineages.map(async (cycle) => [
        cycle.validation_cycle_id,
        await this.enrichCycleLineage(cycle, validationCycleLineageResponse(cycle)),
      ] as const),
    );
    const lineageByCycleId = new Map(enrichedLineages);
    if (lineageByCycleId.size !== readModel.cycle_lineages.length) {
      throw new Error(`Project semantic lineage contains duplicate Cycles: ${implementationProjectId}`);
    }
    const validationCycles = project.validation_cycles.map((summary) => {
      const lineage = lineageByCycleId.get(summary.validation_cycle_id);
      if (!lineage) {
        throw new PaperImplementationExperimentLineageV2ServiceError(
          'VALIDATION_CYCLE_NOT_FOUND',
          `ValidationCycle disappeared from the project semantic snapshot: ${summary.validation_cycle_id}`,
        );
      }
      return { summary, lineage };
    });
    if (validationCycles.length !== lineageByCycleId.size) {
      throw new Error(`Project semantic lineage includes an unlisted Cycle: ${implementationProjectId}`);
    }
    return {
      implementation_project_id: project.implementation_project_id,
      validation_cycles: validationCycles,
    };
  }

  async getValidationCycleExperimentLineage(
    implementationProjectId: string,
    validationCycleId: string,
  ): Promise<ValidationCycleExperimentLineageV2Response> {
    const readModel = await this.requireValidationCycleReadModel(
      implementationProjectId,
      validationCycleId,
    );
    return this.enrichCycleLineage(readModel, validationCycleLineageResponse(readModel));
  }

  private async enrichCycleLineage(
    readModel: PaperImplementationExperimentLineageV2CycleReadModel,
    lineage: ValidationCycleExperimentLineageV2Response,
  ): Promise<ValidationCycleExperimentLineageV2Response> {
    const readRunQueueReceipts = this.options.readRunQueueReceipts;
    if (!readRunQueueReceipts) return lineage;
    const readModelBranchById = new Map(
      readModel.branches.map((branch) => [branch.branch_id, branch]),
    );
    const branches = await Promise.all(
      lineage.branches.map(async (branch) => {
        if (!branch.effective_head_run) {
          return branch;
        }
        const rawHeadRun = readModelBranchById.get(branch.branch_id)?.head_run ?? null;
        if (!rawHeadRun) {
          return branch;
        }
        const latestRealAttemptByCell = new Map<
          string,
          PaperImplementationExperimentLineageV2HeadRunRecord['attempts'][number]
        >();
        for (const attempt of rawHeadRun.attempts) {
          if (attempt.execution_mode !== 'real_provider') continue;
          const existing = latestRealAttemptByCell.get(attempt.run_cell_id);
          if (
            !existing
            || attempt.attempt_sequence > existing.attempt_sequence
            || (attempt.attempt_sequence === existing.attempt_sequence
              && compareText(attempt.execution_attempt_id, existing.execution_attempt_id) > 0)
          ) {
            latestRealAttemptByCell.set(attempt.run_cell_id, attempt);
          }
        }
        const contributingAttemptIds = [...latestRealAttemptByCell.values()]
          .map((attempt) => attempt.execution_attempt_id)
          .sort(compareText);
        if (contributingAttemptIds.length === 0) {
          return branch;
        }
        const receipts = await readRunQueueReceipts(branch.effective_head_run.run_id, {
          contributingAttemptIds,
        });
        if (receipts.length === 0) return branch;
        return {
          ...branch,
          effective_head_run: {
            ...branch.effective_head_run,
            queue_obligation_receipts: receipts,
          },
        };
      }),
    );
    return {
      ...lineage,
      branches,
    };
  }

  async getValidationCycleActionContext(
    implementationProjectId: string,
    validationCycleId: string,
  ): Promise<PaperImplementationExperimentLineageV2ActionContext> {
    const readModel = await this.requireValidationCycleReadModel(
      implementationProjectId,
      validationCycleId,
    );
    const effectiveHeads = [...readModel.branches]
      .filter((branch) => !branch.retired_at)
      .sort((left, right) => (
        compareText(left.branch_key, right.branch_key)
        || compareText(left.branch_id, right.branch_id)
      ))
      .flatMap((branch) => {
        if (!isEffectiveHead(branch, branch.head_run)) return [];
        const cells = [...branch.head_run.cells].sort((left, right) => (
          left.ordinal - right.ordinal
          || compareText(left.run_cell_id, right.run_cell_id)
        ));
        const cellOrdinalById = new Map(
          cells.map((cell) => [cell.run_cell_id, cell.ordinal]),
        );
        const attempts = [...branch.head_run.attempts].sort((left, right) => (
          (cellOrdinalById.get(left.run_cell_id) ?? Number.MAX_SAFE_INTEGER)
            - (cellOrdinalById.get(right.run_cell_id) ?? Number.MAX_SAFE_INTEGER)
          || left.attempt_sequence - right.attempt_sequence
          || compareText(left.execution_attempt_id, right.execution_attempt_id)
        ));
        return [{
          branch_id: branch.branch_id,
          run_id: branch.head_run.run_id,
          run_cell_ids: cells.map((cell) => cell.run_cell_id),
          attempts: attempts.map((attempt) => ({
            execution_attempt_id: attempt.execution_attempt_id,
            run_cell_id: attempt.run_cell_id,
            execution_mode: attempt.execution_mode,
            lifecycle_state: attempt.lifecycle_state,
          })),
        }];
      });
    return {
      implementation_project_id: readModel.implementation_project_id,
      validation_cycle_id: readModel.validation_cycle_id,
      lifecycle_status: readModel.lifecycle_status,
      closure: readModel.closure,
      effective_heads: effectiveHeads,
    };
  }

  async getWorkOrderBranchRevisionHistory(
    implementationProjectId: string,
    branchId: string,
  ): Promise<WorkOrderBranchRevisionHistoryV2Response> {
    const readModel = await this.options.repository.findWorkOrderBranchRevisionHistory(
      implementationProjectId,
      branchId,
    );
    if (!readModel) {
      throw new PaperImplementationExperimentLineageV2ServiceError(
        'WORK_ORDER_BRANCH_NOT_FOUND',
        `WorkOrder branch does not exist in the requested project: ${branchId}`,
      );
    }
    return {
      implementation_project_id: readModel.implementation_project_id,
      validation_cycle_id: readModel.validation_cycle_id,
      branch_id: readModel.branch_id,
      branch_key: readModel.branch_key,
      parent_branch_key: readModel.parent_branch_key,
      history_includes_superseded_revisions: true,
      revisions: [...readModel.revisions]
        .sort((left, right) => (
          left.revision_sequence - right.revision_sequence
          || compareText(left.work_order_revision_id, right.work_order_revision_id)
        ))
        .map((revision) => {
          if (
            (revision.admitted_at === null)
            !== (revision.admission_business_idempotency_key === null)
          ) {
            throw new Error(
              `Revision admission metadata is partial: ${revision.work_order_revision_id}`,
            );
          }
          const isHeadRunSource = revision.run !== null
            && readModel.head_revision_id === revision.work_order_revision_id
            && readModel.head_revision_sequence === revision.revision_sequence
            && readModel.head_run_id === revision.run.run_id
            && readModel.head_run_manifest_hash === revision.run.run_manifest_hash;
          return {
            work_order_revision_id: revision.work_order_revision_id,
            revision_sequence: revision.revision_sequence,
            content_hash: revision.content_hash,
            parent_revision_id: revision.parent_revision_id,
            admission: revision.admitted_at === null
              ? null
              : {
                admitted_at: revision.admitted_at,
                business_idempotency_key:
                  revision.admission_business_idempotency_key!,
              },
            is_current_admitted:
              readModel.current_admitted_revision_id === revision.work_order_revision_id,
            is_head_run_source: isHeadRunSource,
            run_ref: revision.run,
            cell_count: revision.cell_count,
          };
      }),
    };
  }

  private async requireValidationCycleReadModel(
    implementationProjectId: string,
    validationCycleId: string,
  ): Promise<PaperImplementationExperimentLineageV2CycleReadModel> {
    const readModel = await this.options.repository.findValidationCycleExperimentLineage(
      implementationProjectId,
      validationCycleId,
    );
    if (!readModel) {
      throw new PaperImplementationExperimentLineageV2ServiceError(
        'VALIDATION_CYCLE_NOT_FOUND',
        `ValidationCycle does not exist in the requested project: ${validationCycleId}`,
      );
    }
    return readModel;
  }
}
