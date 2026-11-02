import type { ExperimentPreparationIntent } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import { canaryPlaceholders, canaryTemplate } from './hf-ag-news-canary-authority-fixture.js';

export function preparationIntent(): ExperimentPreparationIntent {
  return {
    template_id: 'hf-ag-news-lora@v1', branch_key: 'classification', execution_intent: 'prepare_only',
    source: { kind: 'human_authored', design: { title: 'Bounded AG News comparison',
      objective: 'Compare fixed subsets', scientific_intent: 'LoRA versus the base model on this subset only.' } },
    assertion_refs: [{ ref_type: 'motive_assertion', ref_id: 'assertion-1', version_id: 'motive-v1' }],
    materials: {
      ag_news_commit: 'a'.repeat(40), qwen_commit: 'b'.repeat(40), code_commit: 'c'.repeat(40),
      code_repo_id: 'research/canary', image_ref: `pytorch/runtime@sha256:${'d'.repeat(64)}`,
      training_checksum_manifest: { manifest_version: 'v1', algorithm: 'sha256',
        entries: [{ path: 'data/train.parquet', byte_size: 123, checksum: 'a'.repeat(64) }], aggregate_checksum: 'a'.repeat(64) },
      evaluation_checksum_manifest: { manifest_version: 'v1', algorithm: 'sha256',
        entries: [{ path: 'data/test.parquet', byte_size: 123, checksum: 'b'.repeat(64) }], aggregate_checksum: 'b'.repeat(64) },
      data_policy: canaryTemplate<Array<{ draft_content: ExperimentPreparationIntent['materials']['data_policy'] }>>(
        'data-policies.json', canaryPlaceholders)[0]!.draft_content,
    },
    resources: { execution_flavor: 't4-small', timeout_seconds: 3600 },
  };
}
