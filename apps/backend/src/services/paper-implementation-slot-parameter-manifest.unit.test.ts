// Protect the current 14-slot manifest, route/policy bindings and closed request controls.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { Ajv } from 'ajv';
import {
  runPaperImplementationCrossBoardSynthesisRuntimeRequestSchema,
  runPaperImplementationEvidenceBoardCurationRuntimeRequestSchema,
  runPaperImplementationExperimentPlanningRuntimeRequestSchema,
  runPaperImplementationFeasibilityPlanningRuntimeRequestSchema,
  runPaperImplementationMotiveDecompositionRuntimeRequestSchema,
  runPaperImplementationMotiveEvolutionRuntimeRequestSchema,
  runPaperImplementationP1RuntimeReviewRequestSchema,
  runPaperImplementationResultAnalysisRuntimeRequestSchema,
  runPaperImplementationRoutePlanningRuntimeRequestSchema,
  runPaperImplementationTraceIntegrityDebateRuntimeRequestSchema,
  runPaperImplementationValidationCyclePlanningRuntimeRequestSchema,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';

import {
  exportPaperImplementationSlotParameterManifest,
  verifyPaperImplementationSlotParameterManifestCompleteness,
  PAPER_IMPLEMENTATION_SLOT_PARAMETER_MANIFEST_EXPORT_SCRIPT,
  PAPER_IMPLEMENTATION_SLOT_PARAMETER_MANIFEST_SNAPSHOT_PATH,
} from './paper-implementation-slot-parameter-manifest.js';

const REPO_ROOT_URL = new URL('../../../../', import.meta.url);
const SNAPSHOT_PATH = fileURLToPath(
  new URL(PAPER_IMPLEMENTATION_SLOT_PARAMETER_MANIFEST_SNAPSHOT_PATH, REPO_ROOT_URL),
);

void test('runtime export matches the committed SlotParameterManifest snapshot (freshness)', () => {
  const manifest = exportPaperImplementationSlotParameterManifest();
  const snapshotRaw = readFileSync(SNAPSHOT_PATH, 'utf8');
  const snapshot: unknown = JSON.parse(snapshotRaw);
  assert.deepStrictEqual(
    snapshot,
    JSON.parse(JSON.stringify(manifest)),
    `Committed snapshot ${PAPER_IMPLEMENTATION_SLOT_PARAMETER_MANIFEST_SNAPSHOT_PATH} is stale. Regenerate with: node ${PAPER_IMPLEMENTATION_SLOT_PARAMETER_MANIFEST_EXPORT_SCRIPT}`,
  );
  assert.strictEqual(
    snapshotRaw,
    `${JSON.stringify(manifest, null, 2)}\n`,
    'Snapshot serialization must be the deterministic 2-space export format.',
  );
});

test('runtime routes and debate policies have complete manifest bindings', () => {
  const routes = readFileSync(new URL('../routes/paper-implementation-routes.ts', import.meta.url), 'utf8');
  assert.deepEqual(verifyPaperImplementationSlotParameterManifestCompleteness({
    manifest: exportPaperImplementationSlotParameterManifest(),
    route_slot_segments: [...routes.matchAll(/runtime-slots\/([a-z0-9-]+)\/run/g)].map(match => match[1]),
  }), []);
});

// P-07 L1 negatives: bare per-request model parameters rejected at schema layer.

interface RuntimeRunRequestSchemaShape {
  additionalProperties?: boolean;
  properties?: Record<string, unknown>;
}

const RUNTIME_RUN_REQUEST_SCHEMAS: Array<[string, RuntimeRunRequestSchemaShape]> = [
  ['trace-integrity', runPaperImplementationTraceIntegrityDebateRuntimeRequestSchema],
  ['p1-review (claim-boundary/dossier-readiness)', runPaperImplementationP1RuntimeReviewRequestSchema],
  ['result-analysis', runPaperImplementationResultAnalysisRuntimeRequestSchema],
  ['experiment-planning (design/critique)', runPaperImplementationExperimentPlanningRuntimeRequestSchema],
  ['route-planning (architecture/skeptic)', runPaperImplementationRoutePlanningRuntimeRequestSchema],
  ['validation-cycle-planning', runPaperImplementationValidationCyclePlanningRuntimeRequestSchema],
  ['feasibility-planning', runPaperImplementationFeasibilityPlanningRuntimeRequestSchema],
  ['cross-board-synthesis', runPaperImplementationCrossBoardSynthesisRuntimeRequestSchema],
  ['evidence-board-curation', runPaperImplementationEvidenceBoardCurationRuntimeRequestSchema],
  ['motive-decomposition', runPaperImplementationMotiveDecompositionRuntimeRequestSchema],
  ['motive-evolution', runPaperImplementationMotiveEvolutionRuntimeRequestSchema],
];

const BARE_MODEL_PARAMETER_PAYLOADS: Array<[string, Record<string, unknown>]> = [
  ['temperature', { temperature: 0.7 }],

];

void test('P-07: runtime run request schemas are strict and reject bare model parameters', () => {
  const ajv = new Ajv({ allErrors: true, strict: false, removeAdditional: false });

  for (const [name, schema] of RUNTIME_RUN_REQUEST_SCHEMAS) {
    assert.strictEqual(
      schema.additionalProperties,
      false,
      `${name}: runtime run request schema must be strict (additionalProperties: false)`,
    );
    const declaredKeys = Object.keys(schema.properties ?? {});
    for (const [key] of BARE_MODEL_PARAMETER_PAYLOADS) {
      assert.ok(
        !declaredKeys.includes(key),
        `${name}: schema must not declare bare model parameter key ${key}`,
      );
    }

    const validate = ajv.compile(schema);
    for (const [key, payload] of BARE_MODEL_PARAMETER_PAYLOADS) {
      const valid = validate(payload);
      assert.strictEqual(valid, false, `${name}: payload with ${key} must fail validation`);
      const rejectedAsUnknownKey = (validate.errors ?? []).some(
        (error) =>
          error.keyword === 'additionalProperties'
          && (error.params as { additionalProperty?: string }).additionalProperty === key,
      );
      assert.ok(
        rejectedAsUnknownKey,
        `${name}: ${key} must be rejected as an unknown key at the schema layer (errors: ${JSON.stringify(validate.errors)})`,
      );
    }
  }
});
