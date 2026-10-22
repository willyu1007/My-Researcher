import type {
  ExperimentFoundationExecutionAuthorizationV2IssueRequest,
  ExperimentFoundationExecutionAuthorizationV2RevokeRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-authorization-v2-contracts';
import { AppError } from '../errors/app-error.js';
import {
  ExperimentFoundationExecutionAuthorizationV2RepositoryConstraintError,
  type ExperimentFoundationExecutionAuthorizationV2Repository,
} from '../repositories/experiment-foundation-execution-authorization-v2.repository.js';

export interface ExperimentFoundationExecutionAuthorizationV2ServiceOptions {
  enabled: () => boolean;
  now?: () => string;
}

export class ExperimentFoundationExecutionAuthorizationV2Service {
  private readonly now: () => string;

  constructor(
    private readonly repository: ExperimentFoundationExecutionAuthorizationV2Repository,
    private readonly options: ExperimentFoundationExecutionAuthorizationV2ServiceOptions,
  ) {
    this.now = options.now ?? (() => new Date().toISOString());
  }

  async issue(request: ExperimentFoundationExecutionAuthorizationV2IssueRequest) {
    return this.execute(() => this.repository.issue(request, this.now()));
  }

  async revoke(authorizationId: string, request: ExperimentFoundationExecutionAuthorizationV2RevokeRequest) {
    return this.execute(() => this.repository.revoke(authorizationId, request, this.now()));
  }

  async get(authorizationId: string) {
    return this.execute(async () => {
      const result = await this.repository.get(authorizationId);
      if (!result) throw new ExperimentFoundationExecutionAuthorizationV2RepositoryConstraintError('EXECUTION_AUTHORIZATION_NOT_FOUND');
      return result;
    });
  }

  async listByImplementationProject(implementationProjectId: string) {
    return this.execute(() => this.repository.listByImplementationProject(implementationProjectId));
  }

  private async execute<T>(operation: () => Promise<T>): Promise<T> {
    if (!this.options.enabled()) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Experiment Foundation v2 execution authorization is disabled.', {
        reason_code: 'EF_V2_EXECUTION_AUTHORIZATION_DISABLED',
      });
    }
    try {
      return await operation();
    } catch (error) {
      if (error instanceof ExperimentFoundationExecutionAuthorizationV2RepositoryConstraintError) {
        const status = error.reasonCode.endsWith('_NOT_FOUND') ? 404
          : error.reasonCode === 'EXECUTION_AUTHORIZATION_COMMAND_INVALID' ? 400 : 409;
        throw new AppError(status, status === 404 ? 'NOT_FOUND' : status === 400 ? 'INVALID_PAYLOAD' : 'VERSION_CONFLICT', error.message, { reason_code: error.reasonCode });
      }
      throw error;
    }
  }
}
