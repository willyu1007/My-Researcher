import assert from 'node:assert/strict';
import test from 'node:test';

import { InMemoryPaperImplementationRuntimeTelemetryRepository } from '../repositories/in-memory-paper-implementation-runtime-telemetry-repository.js';
import type { PaperImplementationRuntimeTelemetryRepository } from '../repositories/paper-implementation-runtime-telemetry.repository.js';
import { derivePaperImplementationRuntimeTelemetryTierMode } from './paper-implementation-runtime-utils.js';
import {
  PaperImplementationRuntimeTelemetryService,
  type PaperImplementationRuntimeProviderCallResultLike,
  type RecordPaperImplementationRuntimeProviderCallInput,
} from './paper-implementation-runtime-telemetry-service.js';

function providerResult(overrides: {
  executionMode?: string;
  provider?: string | null;
  modelOption?: string | null;
  telemetry?: {
    elapsed_ms?: number | null;
    input_tokens?: number | null;
    output_tokens?: number | null;
    total_tokens?: number | null;
    cost_usd?: number | null;
  } | null;
} = {}): PaperImplementationRuntimeProviderCallResultLike {
  return {
    provenance: {
      execution_mode: overrides.executionMode ?? 'provider_llm',
      provider_id: overrides.provider ?? 'openai',
      model_option_id: overrides.modelOption ?? 'gpt-strong',
      telemetry: overrides.telemetry === undefined
        ? { elapsed_ms: 1200, input_tokens: 400, output_tokens: 90, total_tokens: 490, cost_usd: 0.012 }
        : overrides.telemetry,
    },
  };
}

function serviceWith(repository: PaperImplementationRuntimeTelemetryRepository) {
  let seq = 0;
  return new PaperImplementationRuntimeTelemetryService({
    repository,
    idFactory: (prefix) => `${prefix}_${(seq += 1).toString().padStart(4, '0')}`,
    now: () => `2026-07-15T00:00:${(seq).toString().padStart(2, '0')}.000Z`,
  });
}

function call(
  overrides: Partial<RecordPaperImplementationRuntimeProviderCallInput>,
): RecordPaperImplementationRuntimeProviderCallInput {
  const merged: RecordPaperImplementationRuntimeProviderCallInput = {
    implementationProjectId: 'project_a',
    runId: 'run_1',
    slotId: 'route_architecture',
    roleSlotId: 'route_architecture.route_candidates',
    callIndex: 1,
    executionMode: 'provider_llm',
    result: providerResult(),
    outcome: 'passed',
    retryKind: null,
    compressionApplied: false,
    shadowTier: null,
    tierMode: null,
    ...overrides,
  };
  // Mirror production: the shared helper derives tierMode from slotId +
  // shadowTier, so a test that doesn't set it explicitly gets the same value.
  if (!('tierMode' in overrides)) {
    merged.tierMode = derivePaperImplementationRuntimeTelemetryTierMode(merged.slotId, merged.shadowTier);
  }
  return merged;
}

// S4 复审 FA-3 regression: a debate-slot technical retry must be repaid ONCE
// (the retried attempt's cost), never rate 1.0 — the pre-FA-3 shared
// call_index made the replacement attempt a duplicate and double-counted it.

test('debate-slot single retry repays only the retried attempt cost (cost ratio, not 1.0)', async () => {
  const repository = new InMemoryPaperImplementationRuntimeTelemetryRepository();
  const service = serviceWith(repository);
  const debate = {
    slotId: 'trace_integrity_review',
    roleSlotId: 'trace_integrity_review.skeptic_challenge',
  };
  // Attempt 1 times out and is retried; attempt 2 (unique call_index) passes.
  await service.recordProviderCall(call({
    ...debate,
    callIndex: 1,
    outcome: 'retried',
    retryKind: 'technical',
    result: providerResult({ telemetry: { cost_usd: 0.02, elapsed_ms: 1, input_tokens: 1, output_tokens: 1, total_tokens: 2 } }),
  }));
  await service.recordProviderCall(call({
    ...debate,
    callIndex: 2,
    outcome: 'passed',
    result: providerResult({ telemetry: { cost_usd: 0.03, elapsed_ms: 1, input_tokens: 1, output_tokens: 1, total_tokens: 2 } }),
  }));

  const [summary] = await service.listProjectRunSummaries('project_a');
  assert.equal(summary.total_cost_usd, 0.05);
  assert.equal(summary.repaid_cost_usd, 0.02);
  // Cost-ratio repaid rate (0.02 / 0.05); the double-count bug reported 1.0.
  assert.equal(summary.repaid_cost_rate, 0.4);
});

// S4 复审 FA-4: coordinator re-advance runs (fresh run_id per attempt) are
// repaid at the project level via the node_attempt_id naming convention.
