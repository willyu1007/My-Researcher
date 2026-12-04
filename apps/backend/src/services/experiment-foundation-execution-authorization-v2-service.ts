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
  identityResolver: () => Promise<{ name: string }>;
  localIdentityResolver?: () => Promise<{ name: string }>;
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
    const provider = request.provider ?? 'hf_jobs';
    return this.execute(() => this.repository.issue(request, this.now(), async () => {
      if (provider === 'local_process') {
        const resolver = this.options.localIdentityResolver ?? (async () => ({ name: 'local-workstation' }));
        let identity: { name: string };
        try { identity = await resolver(); }
        catch {
          throw new AppError(409, 'VERSION_CONFLICT', 'Local execution identity is unavailable.', {
            reason_code: 'EXECUTION_AUTHORIZATION_IDENTITY_UNAVAILABLE',
          });
        }
        if (identity.name !== request.provider_namespace) {
          throw new AppError(409, 'VERSION_CONFLICT', 'Local execution owner does not match the requested namespace.', {
            reason_code: 'EXECUTION_AUTHORIZATION_NAMESPACE_MISMATCH',
          });
        }
        return;
      }
      let identity: { name: string };
      try { identity = await this.options.identityResolver(); }
      catch {
        throw new AppError(409, 'VERSION_CONFLICT', 'HF token identity is unavailable.', {
          reason_code: 'EXECUTION_AUTHORIZATION_IDENTITY_UNAVAILABLE',
        });
      }
      if (identity.name !== request.provider_namespace) {
        throw new AppError(409, 'VERSION_CONFLICT', 'HF token owner does not match the requested namespace.', {
          reason_code: 'EXECUTION_AUTHORIZATION_NAMESPACE_MISMATCH',
        });
      }
    }));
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

  /**
   * Read-only live HF Jobs account identity verification (zero DB writes, zero token exposure).
   * Must only be exposed behind the desktop pairing token guard so unauthenticated local requests
   * or browser fallback clients never trigger credentialed external HF `whoami()` probes.
   */
  async checkProviderIdentity(): Promise<
    | { provider: 'hf_jobs'; verified: true; provider_namespace: string }
    | { provider: 'hf_jobs'; verified: false; reason_code: 'EXECUTION_AUTHORIZATION_IDENTITY_UNAVAILABLE' }
  > {
    try {
      const identity = await this.options.identityResolver();
      const namespace = typeof identity?.name === 'string' ? identity.name.trim() : '';
      if (!namespace) {
        return {
          provider: 'hf_jobs',
          verified: false,
          reason_code: 'EXECUTION_AUTHORIZATION_IDENTITY_UNAVAILABLE',
        };
      }
      return {
        provider: 'hf_jobs',
        verified: true,
        provider_namespace: namespace,
      };
    } catch {
      return {
        provider: 'hf_jobs',
        verified: false,
        reason_code: 'EXECUTION_AUTHORIZATION_IDENTITY_UNAVAILABLE',
      };
    }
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
