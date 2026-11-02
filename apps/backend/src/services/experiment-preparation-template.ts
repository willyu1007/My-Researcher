import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Ajv } from 'ajv';
import * as assets from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-v2-contracts';
import {
  experimentFoundationExecutionBundleContentV3Schema, type ExperimentFoundationExecutionBundleContentV3,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-real-provider-v2-contracts';
import {
  hashExperimentPreparation, type ExperimentPreparationIntent,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import { serverHashExperimentFoundationHfRepoPinV1 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import {
  paperImplementationExperimentV2AdmissionRequestSchema, type PaperImplementationExperimentV2AdmissionRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-v2-contracts';
import type { ExperimentFoundationV2CreateAssetDraftInput } from './experiment-foundation-v2-service.js';

const directory = fileURLToPath(new URL('../../../../workloads/hf-ag-news-lora-canary/authority/', import.meta.url));
export const preparationAssetFiles = [
  ['data-policies.json', ['AG_NEWS_POLICY_REF']], ['datasets.json', ['TRAINING_DATASET_REF', 'EVALUATION_DATASET_REF']],
  ['metric.json', ['METRIC_REF']], ['benchmark.json', ['BENCHMARK_REF']], ['protocol.json', ['PROTOCOL_REF']],
] as const;
const ajv = new Ajv({ strict: false, allErrors: true, removeAdditional: false });
const assetValidator = ajv.compile<ExperimentFoundationV2CreateAssetDraftInput>({ anyOf: [
  ['Dataset', assets.experimentFoundationV2DatasetDraftContentV1Schema],
  ['DataPolicy', assets.experimentFoundationV2DataPolicyDraftContentV1Schema],
  ['MetricDefinition', assets.experimentFoundationV2MetricDefinitionDraftContentV1Schema],
  ['Benchmark', assets.experimentFoundationV2BenchmarkDraftContentV1Schema],
  ['EvaluationProtocol', assets.experimentFoundationV2EvaluationProtocolDraftContentV2Schema],
].map(([type, schema]) => ({ type: 'object', additionalProperties: false,
  required: ['asset_type', 'logical_id', 'draft_content'], properties: {
    asset_type: { const: type }, logical_id: { type: 'string' }, draft_content: schema,
  } })) });
const bundleValidator = ajv.compile<ExperimentFoundationExecutionBundleContentV3>(experimentFoundationExecutionBundleContentV3Schema);
const admissionValidator = ajv.compile<PaperImplementationExperimentV2AdmissionRequest>(paperImplementationExperimentV2AdmissionRequestSchema);

export function preparationTemplateHash(): string {
  return hashExperimentPreparation({ mapper: 'ag-news-preparation@v1', files:
    [...preparationAssetFiles.map(([name]) => name), 'execution-bundle.json', 'work-order.json']
      .map((name) => ({ name, content: readFileSync(`${directory}${name}`, 'utf8') })) });
}
export function preparationTemplateBindings(intent: ExperimentPreparationIntent): Record<string, unknown> {
  return {
    AG_NEWS_COMMIT: intent.materials.ag_news_commit, QWEN_COMMIT: intent.materials.qwen_commit,
    CODE_COMMIT: intent.materials.code_commit, CODE_REPO_ID: intent.materials.code_repo_id,
    IMAGE_REF: intent.materials.image_ref,
    AG_NEWS_TRAIN_CHECKSUM_MANIFEST: intent.materials.training_checksum_manifest,
    AG_NEWS_TEST_CHECKSUM_MANIFEST: intent.materials.evaluation_checksum_manifest,
  };
}
function render(file: string, bindings: Record<string, unknown>): unknown {
  // Replace complete JSON values before interpolated strings; JSON escaping is retained.
  const source = readFileSync(`${directory}${file}`, 'utf8');
  return JSON.parse(source.replace(/"\$\{([A-Z_]+)\}"/gu, (_match, key: string) => {
    if (!Object.hasOwn(bindings, key)) throw new Error(`Missing template input: ${key}`);
    return JSON.stringify(bindings[key]);
  }).replace(/\$\{([A-Z_]+)\}/gu, (_match, key: string) => {
    const value = bindings[key];
    if (typeof value !== 'string') throw new Error(`Missing string template input: ${key}`);
    return JSON.stringify(value).slice(1, -1);
  }));
}
function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
export function preparationAssets(file: string, bindings: Record<string, unknown>, intent: ExperimentPreparationIntent) {
  const raw = render(file, bindings);
  const nodes = Array.isArray(raw) ? raw as unknown[] : [raw];
  return nodes.map((node) => {
    if (object(node) && node.asset_type === 'DataPolicy') node.draft_content = structuredClone(intent.materials.data_policy);
    if (!assetValidator(node)) throw new Error(`Invalid preparation asset ${file}: ${ajv.errorsText(assetValidator.errors)}`);
    // Stable content-scoped identities permit reuse and avoid overwriting a researcher draft.
    return { ...node, logical_id: `prep-${node.asset_type.toLowerCase()}-${hashExperimentPreparation(node.draft_content).slice(7, 39)}` };
  });
}
export function preparationBundle(bindings: Record<string, unknown>) {
  const raw = render('execution-bundle.json', { ...bindings, CODE_PIN_DIGEST: `sha256:${'0'.repeat(64)}`,
    AG_NEWS_PIN_DIGEST: `sha256:${'0'.repeat(64)}`, QWEN_PIN_DIGEST: `sha256:${'0'.repeat(64)}` });
  if (!object(raw) || !bundleValidator(raw.draft_content)) throw new Error('Invalid preparation execution bundle');
  const content = raw.draft_content;
  for (const pin of [content.code_artifact, ...content.inputs]) pin.pin_digest = serverHashExperimentFoundationHfRepoPinV1(pin);
  return content;
}
export function preparationAdmission(bindings: Record<string, unknown>, intent: ExperimentPreparationIntent,
  design: { title: string; objective: string; scientific_intent: string }, businessKey: string) {
  const raw = render('work-order.json', { ...bindings, IMPLEMENTATION_PROJECT_ID: 'preparation', HF_NAMESPACE: 'not-an-authorization' });
  if (!object(raw) || !admissionValidator(raw.admission)) throw new Error('Invalid preparation WorkOrder');
  const request = raw.admission;
  request.branch_key = intent.branch_key;
  request.branch_frame.scientific_intent = design.scientific_intent;
  request.branch_frame.display_name = design.title;
  request.work_order_revision.title = design.title;
  request.work_order_revision.objective = design.objective;
  if (request.work_order_revision.work_order_schema_version !== 'v2') throw new Error('Executable template required');
  request.work_order_revision.resource_snapshot = { cpu_cores: 4, memory_mb: 16384,
    execution_flavor: intent.resources.execution_flavor };
  request.work_order_revision.run_policy.timeout_seconds = intent.resources.timeout_seconds;
  request.business_idempotency_key = businessKey;
  return request;
}

/** Planned references are symbolic. Actual IDs are projected to these same symbols before admission. */
export function preparationSemanticPlan(intent: ExperimentPreparationIntent, design: { title: string; objective: string; scientific_intent: string }) {
  const bindings = preparationTemplateBindings(intent);
  const nodes = [];
  const refs = [];
  for (const [file, keys] of preparationAssetFiles) {
    for (const [index, asset] of preparationAssets(file, bindings, intent).entries()) {
      const key = keys[index]!;
      const ref = { asset_type: asset.asset_type, logical_id: key, revision_id: `planned:${key}`,
        revision_sequence: 1, content_hash: hashExperimentPreparation(key) };
      bindings[key] = ref; refs.push(ref);
      nodes.push({ asset_type: asset.asset_type, content: asset.draft_content });
    }
  }
  const bundle = preparationBundle(bindings);
  const admission = preparationAdmission({ ...bindings, READINESS_ATTESTATION_ID: 'planned:readiness',
    READINESS_ATTESTATION_HASH: hashExperimentPreparation('readiness'), ASSET_DEPENDENCIES: [...refs].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    EXECUTION_BUNDLE_REF: { execution_bundle_id: 'planned:bundle', execution_bundle_revision_id: 'planned:bundle-revision',
      revision_sequence: 1, content_hash: hashExperimentPreparation('bundle') } }, intent, design, 'planned:admission');
  const graph = { assets: nodes, execution_bundle: bundle, admission };
  return { hash: hashExperimentPreparation(graph), graph };
}
