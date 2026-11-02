import type { ExperimentPreparationService } from './experiment-preparation-service.js';
import type { ExperimentScientificFinalizationService } from './experiment-scientific-finalization-service.js';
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
  read(
    implementationProjectId: string,
    selection?: { validation_cycle_id?: string; experiment_branch_id?: string },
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
      let blocker: { code: string; retryable: boolean } | null = null;
      try { blocker = (await this.options.preparations.advance(implementationProjectId, request.validation_cycle_id, request.preparation_id)).blocker; }
      catch (error) {
        if (!(error instanceof AppError)) throw error;
        blocker = { code: String(error.details?.reason_code ?? error.errorCode), retryable: false };
      }
      const current = await this.options.preparations.get(implementationProjectId, request.validation_cycle_id, request.preparation_id);
      const finalized = current.completed_revision_id
        ? await this.options.scientificFinalizer?.finalize(request.preparation_id) : null;
      const state = await this.options.ownerStateReader.read(implementationProjectId, { validation_cycle_id: request.validation_cycle_id,
        experiment_branch_id: current.completed_branch_id ?? request.experiment_branch_id });
      const response = resolvePaperImplementationScientificContinuationStage(state).response;
      if (!blocker && response.blocker?.code === 'SCIENTIFIC_FINALIZATION_PENDING' && finalized?.blocker) blocker = finalized.blocker;
      return blocker ? { ...response, status: 'blocked', blocker: { ...blocker, message: 'Accepted preparation requires attention.', source: 'domain' } } : response;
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
