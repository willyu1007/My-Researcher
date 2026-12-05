import type { ExperimentPreparationService } from './experiment-preparation-service.js';
import type { ExperimentScientificFinalizationService } from './experiment-scientific-finalization-service.js';
import type {
  ExperimentPreparationBlocker,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import type {
  CreatePaperImplementationScientificContinuationRequest,
  PaperImplementationScientificContinuationEffect,
  PaperImplementationScientificContinuationResponse,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-contracts';
import type { AdvancePaperImplementationCoordinatorRunRequest } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-coordinator-contracts';

import { AppError } from '../errors/app-error.js';
import {
  resolvePaperImplementationScientificContinuationStage,
  type PaperImplementationScientificContinuationOwnerState,
} from './paper-implementation-scientific-continuation-stage-resolver.js';

export interface PaperImplementationScientificContinuationStateReader {
  assertBranchNotRetired?(
    implementationProjectId: string,
    validationCycleId: string,
    target: string | { branchId?: string | null; branchKey?: string | null },
  ): Promise<void>;
  read(
    implementationProjectId: string,
    selection?: { validation_cycle_id?: string; experiment_branch_id?: string; read_only?: boolean },
  ): Promise<PaperImplementationScientificContinuationOwnerState>;
}

export interface PaperImplementationScientificContinuationCoordinator {
  advance(
    implementationProjectId: string,
    coordinatorRunId: string,
    request?: AdvancePaperImplementationCoordinatorRunRequest,
  ): Promise<unknown>;
}

export interface PaperImplementationScientificContinuationServiceOptions {
  ownerStateReader: PaperImplementationScientificContinuationStateReader;
  coordinator: PaperImplementationScientificContinuationCoordinator;
  preparations?: ExperimentPreparationService | null;
  scientificFinalizer?: ExperimentScientificFinalizationService | null;
}

function uniqueEffects(
  effects: PaperImplementationScientificContinuationEffect[],
): PaperImplementationScientificContinuationEffect[] {
  return [...new Set(effects)];
}

/**
 * Rereads domain owners after resuming an existing lane or an exact accepted
 * preparation. Only the latter can compose EF execution and deterministic
 * science; research interpretation and acceptance remain explicit commands.
 */
export class PaperImplementationScientificContinuationService {
  constructor(
    private readonly options: PaperImplementationScientificContinuationServiceOptions,
  ) {}

  /** Inspect durable owners without advancing a lane, preparation or provider. */
  async inspect(request: CreatePaperImplementationScientificContinuationRequest): Promise<PaperImplementationScientificContinuationResponse> {
    if (request.experiment_branch_id && !request.validation_cycle_id) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'Exact branch selection requires validation_cycle_id.');
    }
    let branch = request.experiment_branch_id;
    let preparationRevision: string | null = null;
    if (request.preparation_id) {
      if (!request.validation_cycle_id) throw new AppError(400, 'INVALID_PAYLOAD', 'Preparation inspection requires validation_cycle_id.');
      if (!this.options.preparations) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Preparation reader is unavailable.');
      const receipt = await this.options.preparations.get(request.implementation_project_id, request.validation_cycle_id, request.preparation_id);
      if (branch && receipt.completed_branch_id !== branch) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Preparation branch differs from selection.');
      if (!receipt.completed_branch_id || !receipt.completed_revision_id) throw new AppError(409, 'GATE_CONSTRAINT_FAILED',
        'Selected preparation has no admitted branch yet.', { reason_code: 'EXPERIMENT_PREPARATION_PENDING', preparation_id: receipt.preparation_id,
          last_error_code: receipt.last_error_code });
      branch = receipt.completed_branch_id;
      preparationRevision = receipt.completed_revision_id;
    }
    const state = await this.options.ownerStateReader.read(request.implementation_project_id, {
      validation_cycle_id: request.validation_cycle_id, experiment_branch_id: branch, read_only: true,
    });
    if (state.project_lifecycle_status === 'missing') throw new AppError(404, 'NOT_FOUND', 'ImplementationProject not found.');
    if (preparationRevision && state.experiment?.work_order_revision_id !== preparationRevision) throw new AppError(409, 'GATE_CONSTRAINT_FAILED',
      'Selected preparation is no longer the admitted branch head.', { reason_code: 'PREPARATION_HEAD_DRIFT', preparation_id: request.preparation_id });
    if ((!request.validation_cycle_id && state.active_validation_cycle_count > 1)
      || (!branch && (state.experiment?.admitted_branch_count ?? 0) > 1)) {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Select an exact Cycle and branch before inspection.', { reason_code: 'SCIENTIFIC_SCOPE_AMBIGUOUS' });
    }
    return resolvePaperImplementationScientificContinuationStage(state).response;
  }

  async continue(
    request: CreatePaperImplementationScientificContinuationRequest,
  ): Promise<PaperImplementationScientificContinuationResponse> {
    const implementationProjectId = request.implementation_project_id?.trim();
    if (!implementationProjectId) {
      throw new AppError(
        400,
        'INVALID_PAYLOAD',
        'implementation_project_id is required.',
      );
    }

    if (request.experiment_branch_id && !request.validation_cycle_id) throw new AppError(400, 'INVALID_PAYLOAD', 'Exact branch selection requires validation_cycle_id.');
    if (request.preparation_id) {
      if (!request.validation_cycle_id) throw new AppError(400, 'INVALID_PAYLOAD', 'Preparation continuation requires validation_cycle_id.');
      if (!this.options.preparations) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Experiment continuity is disabled.', { reason_code: 'EXPERIMENT_CONTINUITY_DISABLED' });
      const receipt = await this.options.preparations.get(implementationProjectId, request.validation_cycle_id, request.preparation_id);
      if (request.experiment_branch_id && receipt.completed_branch_id !== request.experiment_branch_id) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Preparation branch differs from selected branch.');
      const preflightBranchId = receipt.completed_branch_id ?? request.experiment_branch_id ?? null;
      const preflightBranchKey = receipt.branch_key ?? null;
      if (preflightBranchId || preflightBranchKey) {
        await this.options.ownerStateReader.assertBranchNotRetired?.(
          implementationProjectId,
          request.validation_cycle_id,
          { branchId: preflightBranchId, branchKey: preflightBranchKey },
        );
      }
      let blocker: ExperimentPreparationBlocker | null = null;
      try { blocker = (await this.options.preparations.advance(implementationProjectId, request.validation_cycle_id, request.preparation_id)).blocker; }
      catch (error) {
        if (!(error instanceof AppError)) throw error;
        blocker = { code: String(error.details?.reason_code ?? error.errorCode), retryable: false };
      }
      const current = await this.options.preparations.get(implementationProjectId, request.validation_cycle_id, request.preparation_id);
      const currentBranchId = current.completed_branch_id ?? request.experiment_branch_id ?? null;
      const currentBranchKey = current.branch_key ?? null;
      if (currentBranchId || currentBranchKey) {
        await this.options.ownerStateReader.assertBranchNotRetired?.(
          implementationProjectId,
          request.validation_cycle_id,
          { branchId: currentBranchId, branchKey: currentBranchKey },
        );
      }
      const finalized = current.completed_revision_id
        ? await this.options.scientificFinalizer?.finalize(request.preparation_id) : null;
      const state = await this.options.ownerStateReader.read(implementationProjectId, { validation_cycle_id: request.validation_cycle_id,
        experiment_branch_id: currentBranchId ?? undefined });
      const response = resolvePaperImplementationScientificContinuationStage(state).response;
      if (!blocker && response.blocker?.code === 'SCIENTIFIC_FINALIZATION_PENDING' && finalized?.blocker) blocker = finalized.blocker;
      const blockerMessage = blocker?.code === 'PREPARATION_ASSET_FAMILY_KEY_CONFLICT' && blocker.details
        ? `Asset family key "${blocker.details.family_key}" (${blocker.details.asset_type}) is already owned by logical_id "${blocker.details.existing_logical_id}".`
        : 'Accepted preparation requires attention.';
      return blocker ? { ...response, status: 'blocked', blocker: { ...blocker, message: blockerMessage, source: 'domain' } } : response;
    }
    const initialState = await this.options.ownerStateReader.read(implementationProjectId, request);
    // Project-level lanes have no proven relationship to an exact Cycle selector.
    if (request.validation_cycle_id) initialState.coordinator_runs = [];
    const initial = resolvePaperImplementationScientificContinuationStage(initialState);
    const action = initial.automatic_action;
    if (!action) return initial.response;

    await this.options.coordinator.advance(
      implementationProjectId,
      action.coordinator_run_id,
      {},
    );

    const resumedState = await this.options.ownerStateReader.read(implementationProjectId, request);
    const resumed = resolvePaperImplementationScientificContinuationStage(resumedState).response;
    return {
      ...resumed,
      effects: {
        performed: uniqueEffects([...resumed.effects.performed, 'coordinator_run']),
        reused: resumed.effects.reused,
        llm_lane_id: action.lane_id,
      },
    };
  }
}
