import type { ExperimentFoundationRealProviderIntakeV2ServiceOptions } from './experiment-foundation-real-provider-intake-v2-service.js';
import { ExperimentFoundationHfJobsTransportV1, type HfJobsTransportV1 } from './experiment-foundation-hf-jobs-transport-v1.js';
import { ExperimentFoundationHfJobsTokenProviderV1 } from './experiment-foundation-hf-jobs-token-v1.js';
import { HfJobsHttpV1, isHfObjectV1, readBoundedHfBodyV1 } from './experiment-foundation-hf-jobs-http-v1.js';

type ProfileResolver = ExperimentFoundationRealProviderIntakeV2ServiceOptions['profileResolver'];
type PriceSource = ExperimentFoundationRealProviderIntakeV2ServiceOptions['priceSource'];

/** Composition is lazy: neither constructing the transport nor pricing reads a token. */
export function composeHfJobsRealProviderV1(options: {
  intakeEnabled: boolean;
  drainEnabled: boolean;
  transport?: HfJobsTransportV1;
  profileResolver?: ProfileResolver;
  priceSource?: PriceSource;
  env?: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
  clock?: () => number;
}) {
  if (!options.intakeEnabled && !options.drainEnabled) return {};
  const env = options.env ?? process.env;
  const fetcher = options.fetch ?? globalThis.fetch;
  const outputRepo = env.EXPERIMENT_FOUNDATION_V2_HF_JOBS_OUTPUT_REPO;
  if (!options.profileResolver && !outputRepo?.trim()) {
    throw new Error('HF Jobs real-provider intake/drain requires EXPERIMENT_FOUNDATION_V2_HF_JOBS_OUTPUT_REPO.');
  }
  const profileResolver: ProfileResolver = options.profileResolver ?? (async (prerequisite, authorization) => {
    const task = prerequisite.cells[0]!.task_spec;
    return {
      schema_version: 'HfJobsRealProviderProfile@v1', provider: 'hf_jobs',
      namespace: authorization.provider_namespace, flavor: task.resource_snapshot.execution_flavor ?? 'cpu-basic',
      timeout_seconds: task.retry_snapshot.timeout_seconds, output_repo_id: outputRepo!,
      code_mount_path: '/mnt/pea-code', input_mount_root: '/mnt/pea-input', output_dir: '/mnt/pea-output',
      token_secret_name: 'HF_TOKEN', hub_client_requirement: 'huggingface_hub==2.2.0',
    };
  });
  return {
    profileResolver,
    priceSource: options.priceSource ?? createHfJobsPriceSourceV1(fetcher),
    transport: options.transport ?? new ExperimentFoundationHfJobsTransportV1({
      fetch: fetcher, baseUrl: 'https://huggingface.co',
      tokenProvider: new ExperimentFoundationHfJobsTokenProviderV1({ env }),
      writerTokenProvider: new ExperimentFoundationHfJobsTokenProviderV1({ env, writer: true }),
      clock: options.clock ?? Date.now,
    }),
  };
}

export function createHfJobsPriceSourceV1(fetcher: typeof fetch): PriceSource {
  return async (flavor) => {
    const response = await fetcher('https://huggingface.co/api/jobs/hardware', {
      redirect: 'error', signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error('HF hardware prices are unavailable.');
    }
    const hardware: unknown = JSON.parse(await readBoundedHfBodyV1(response, 1024 * 1024));
    if (!Array.isArray(hardware)) return null;
    const matches = hardware.filter((item: unknown) => isHfObjectV1(item) && item.name === flavor);
    const price: unknown = matches.length === 1 ? matches[0] : null;
    return isHfObjectV1(price) && price.unitLabel === 'minute'
      && typeof price.unitCostMicroUSD === 'number' && Number.isSafeInteger(price.unitCostMicroUSD)
      && price.unitCostMicroUSD > 0 ? price.unitCostMicroUSD : null;
  };
}


export function createHfJobsIdentityResolverV1(options: { env?: NodeJS.ProcessEnv; fetch?: typeof fetch } = {}) {
  const http = new HfJobsHttpV1({ fetch: options.fetch ?? globalThis.fetch,
    tokenProvider: new ExperimentFoundationHfJobsTokenProviderV1({ env: options.env }) });
  return () => http.whoami();
}
