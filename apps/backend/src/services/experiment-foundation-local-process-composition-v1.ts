import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExperimentFoundationExecutionAuthorizationV2 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-authorization-v2-contracts';
import type { LocalProcessRealProviderProfileV1 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-local-process-provider-v1-contracts';
import type { ExperimentFoundationRealProviderExecutionV2Prerequisite } from '../repositories/experiment-foundation-execution-v2.repository.js';
import {
  ExperimentFoundationLocalProcessPayloadV1Service,
} from './experiment-foundation-local-process-payload-v1-service.js';
import {
  ExperimentFoundationLocalProcessTransportV1,
  type LocalProcessTransportV1,
} from './experiment-foundation-local-process-transport-v1.js';

export type LocalProcessProfileResolverV1 = (
  prerequisite: ExperimentFoundationRealProviderExecutionV2Prerequisite,
  authorization: ExperimentFoundationExecutionAuthorizationV2,
) => Promise<LocalProcessRealProviderProfileV1>;

export type LocalProcessPriceSourceV1 = (flavor: string) => Promise<number | null>;

export interface ComposedLocalProcessRealProviderV1 {
  profileResolver: LocalProcessProfileResolverV1;
  priceSource: LocalProcessPriceSourceV1;
  payloadService: ExperimentFoundationLocalProcessPayloadV1Service;
  transport: LocalProcessTransportV1;
}

const DEFAULT_REPO_ROOT = path.resolve(
  fileURLToPath(new URL('../../../../', import.meta.url)),
);

export function createLocalProcessPriceSourceV1(): LocalProcessPriceSourceV1 {
  return async (flavor) => (flavor === 'local-cpu' || flavor === 'local-mps' ? 0 : null);
}

export function createLocalProcessIdentityResolverV1(options: { env?: NodeJS.ProcessEnv } = {}) {
  const env = options.env ?? process.env;
  const configured = env.EXPERIMENT_FOUNDATION_V2_LOCAL_NAMESPACE?.trim();
  const namespace = configured && /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/u.test(configured)
    ? configured
    : 'local-workstation';
  return async () => ({ name: namespace });
}

export function composeLocalProcessRealProviderV1(options: {
  enabled: boolean;
  workspaceRoot?: string;
  runsRoot?: string;
  pythonExecutable?: string;
  profileResolver?: LocalProcessProfileResolverV1;
  priceSource?: LocalProcessPriceSourceV1;
  transport?: LocalProcessTransportV1;
  env?: NodeJS.ProcessEnv;
}): ComposedLocalProcessRealProviderV1 | undefined {
  if (!options.enabled) return undefined;
  const env = options.env ?? process.env;
  const workspaceRoot = path.resolve(
    options.workspaceRoot
      ?? env.EXPERIMENT_FOUNDATION_V2_LOCAL_WORKSPACE_ROOT?.trim()
      ?? DEFAULT_REPO_ROOT,
  );
  const runsRoot = path.resolve(
    options.runsRoot
      ?? env.EXPERIMENT_FOUNDATION_V2_LOCAL_RUNS_ROOT?.trim()
      ?? path.join(os.tmpdir(), 'my-researcher-ef-v2-local-runs'),
  );
  const pythonExecutable =
    options.pythonExecutable
    ?? env.EXPERIMENT_FOUNDATION_V2_LOCAL_PYTHON?.trim()
    ?? 'python3';

  const profileResolver: LocalProcessProfileResolverV1 = options.profileResolver ?? (async (prerequisite, authorization) => {
    const task = prerequisite.cells[0]!.task_spec;
    const rawFlavor = task.resource_snapshot.execution_flavor ?? 'local-cpu';
    const flavor: 'local-cpu' | 'local-mps' = rawFlavor === 'local-mps' ? 'local-mps' : 'local-cpu';
    return {
      schema_version: 'LocalProcessRealProviderProfile@v1',
      provider: 'local_process',
      namespace: authorization.provider_namespace,
      flavor,
      timeout_seconds: task.retry_snapshot.timeout_seconds,
      workspace_root: workspaceRoot,
      runs_root: runsRoot,
      python_executable: pythonExecutable,
    };
  });

  return {
    profileResolver,
    priceSource: options.priceSource ?? createLocalProcessPriceSourceV1(),
    payloadService: new ExperimentFoundationLocalProcessPayloadV1Service(),
    transport: options.transport ?? new ExperimentFoundationLocalProcessTransportV1(),
  };
}
