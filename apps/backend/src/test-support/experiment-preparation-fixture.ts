import type { ExperimentPreparationIntent, AgNewsExperimentPreparationIntent, DiagnosticExperimentPreparationIntent } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import { canaryPlaceholders, canaryTemplate } from './hf-ag-news-canary-authority-fixture.js';

export function preparationIntent(): AgNewsExperimentPreparationIntent {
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

export function diagnosticPreparationIntent(): DiagnosticExperimentPreparationIntent {
  return {
    template_id: 'hf-jobs-roundtrip-diagnostic@v1', branch_key: 'hf-diagnostic', execution_intent: 'prepare_only',
    source: { kind: 'human_authored', design: { title: 'HF workflow diagnostic',
      objective: 'Verify exact upload/readback and authenticated cancellation.',
      scientific_intent: 'Engineering diagnostics only; no model quality or scientific comparison.' } },
    assertion_refs: [{ ref_type: 'motive_assertion', ref_id: 'diagnostic-assertion', version_id: 'motive-v1' }],
    materials: { code_repo_id: 'research/canary', code_commit: 'c'.repeat(40), image_ref: `python/runtime@sha256:${'d'.repeat(64)}`,
      data_policy: { schema_version: 'v1', policy_key: 'ef-diagnostic-fixture', display_name: 'Synthetic diagnostic fixture',
        license_expression: 'LicenseRef-EF-Diagnostic-Fixture', access_level: 'private',
        source_terms_uri: 'urn:ef:diagnostic-fixture:v1', redistribution_allowed: false,
        commercial_use_allowed: false, use_constraints: ['Engineering diagnostic only; no research measurements.'] } },
    resources: { execution_flavor: 'cpu-basic', timeout_seconds: 1200 },
  };
}
