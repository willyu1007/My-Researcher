import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ExperimentFoundationV2Service } from '../services/experiment-foundation-v2-service.js';
import type { ExperimentFoundationV2ExactAssetRevisionRef } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-v2-contracts';

export const canaryDirectory = fileURLToPath(new URL('../../../../workloads/hf-ag-news-lora-canary/', import.meta.url));
export const canaryPlaceholders: Record<string, unknown> = {
  AG_NEWS_COMMIT: 'a'.repeat(40), QWEN_COMMIT: 'b'.repeat(40), CODE_COMMIT: 'c'.repeat(40),
  CODE_REPO_ID: 'fixture/canary', IMAGE_REF: `python/canary@sha256:${'d'.repeat(64)}`,
  HF_NAMESPACE: 'fixture-user', IMPLEMENTATION_PROJECT_ID: 'fixture-project',
  AG_NEWS_TRAIN_CHECKSUM_MANIFEST: { manifest_version: 'v1', algorithm: 'sha256',
    entries: [{ path: 'data/train-00000-of-00001.parquet', byte_size: 123, checksum: 'a'.repeat(64) }], aggregate_checksum: 'a'.repeat(64) },
  AG_NEWS_TEST_CHECKSUM_MANIFEST: { manifest_version: 'v1', algorithm: 'sha256',
    entries: [{ path: 'data/test-00000-of-00001.parquet', byte_size: 123, checksum: 'b'.repeat(64) }], aggregate_checksum: 'b'.repeat(64) },
};

export function canaryTemplate<T>(file: string, placeholders: Record<string, unknown>): T {
  const source = readFileSync(`${canaryDirectory}/authority/${file}`, 'utf8');
  const rendered = source.replace(/"\$\{([A-Z_]+)\}"/gu, (match, key: string) =>
    Object.hasOwn(placeholders, key) ? JSON.stringify(placeholders[key]) : match)
    .replace(/\$\{([A-Z_]+)\}/gu, (_match, key: string) => {
      if (typeof placeholders[key] !== 'string') throw new Error(`Unresolved template placeholder: ${key}`);
      return placeholders[key];
    });
  return JSON.parse(rendered) as T;
}

type AuthoringService = Pick<ExperimentFoundationV2Service, 'createAssetDraft' | 'freezeAssetDraft' | 'appendLifecycleEvent' | 'createReadinessAttestation'>;
export async function materializeCanaryAssets(service: AuthoringService) {
  const placeholders = { ...canaryPlaceholders };
  const refs: ExperimentFoundationV2ExactAssetRevisionRef[] = [];
  let protocolReadiness: Awaited<ReturnType<AuthoringService['createReadinessAttestation']>> | undefined;
  const files = [
    ['data-policies.json', ['AG_NEWS_POLICY_REF']],
    ['datasets.json', ['TRAINING_DATASET_REF', 'EVALUATION_DATASET_REF']],
    ['metric.json', ['METRIC_REF']], ['benchmark.json', ['BENCHMARK_REF']], ['protocol.json', ['PROTOCOL_REF']],
  ] as const;
  for (const [file, keys] of files) {
    const template = canaryTemplate<Parameters<AuthoringService['createAssetDraft']>[0] | Parameters<AuthoringService['createAssetDraft']>[0][]>(file, placeholders);
    for (const [index, input] of (Array.isArray(template) ? template : [template]).entries()) {
      await service.createAssetDraft(input);
      const frozen = await service.freezeAssetDraft({ asset_type: input.asset_type, logical_id: input.logical_id,
        expected_state_version: 1, business_idempotency_key: `freeze:${input.asset_type}:${input.logical_id}` });
      let expected_projection_state_version: number | null = null;
      const events = input.asset_type === 'Dataset' ? ['registered', 'activated', 'location_available'] as const
        : ['registered', 'activated'] as const;
      for (const event_type of events) {
        const event = await service.appendLifecycleEvent({ asset: frozen.exact_ref, expected_projection_state_version,
          event_type, reason_code: 'CANARY_FIXTURE' });
        expected_projection_state_version = event.projection.projection_state_version;
      }
      const readiness = await service.createReadinessAttestation({ target: frozen.exact_ref });
      if (readiness.attestation.status !== 'passed') throw new Error(`Canary readiness blocked: ${JSON.stringify(readiness)}`);
      if (input.asset_type === 'EvaluationProtocol') protocolReadiness = readiness;
      placeholders[keys[index]!] = frozen.exact_ref;
      refs.push(frozen.exact_ref);
    }
  }
  if (!protocolReadiness) throw new Error('Canary protocol readiness missing');
  return { placeholders, refs, protocolReadiness };
}
