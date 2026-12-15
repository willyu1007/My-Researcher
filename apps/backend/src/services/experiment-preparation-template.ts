import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Ajv } from 'ajv';
import * as assets from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-v2-contracts';
import {
  experimentFoundationExecutionBundleContentV3Schema,
  experimentFoundationExecutionBundleContentV4Schema,
  type ExperimentFoundationExecutionBundleContentV3,
  type ExperimentFoundationExecutionBundleContentV4,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-real-provider-v2-contracts';
import {
  hashExperimentPreparation, isLocalPreparationIntent, PAPER2_REPLAY_TEMPLATE, type ExperimentPreparationIntent,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import {
  serverHashExperimentFoundationHfRepoPinV1,
  serverHashExperimentFoundationLocalArtifactPinV1,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import {
  paperImplementationExperimentV2AdmissionRequestSchema, type PaperImplementationExperimentV2AdmissionRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-v2-contracts';
import { assertPaper2ReplayPins, paper2ReplayDirectory, paper2ReplayFiles } from './paper2-preparation-replay.js';
import type { ExperimentFoundationV2CreateAssetDraftInput } from './experiment-foundation-v2-service.js';

const directory = fileURLToPath(new URL('../../../../workloads/hf-ag-news-lora-canary/authority/', import.meta.url));
const diagnosticDirectory = fileURLToPath(new URL('../../../../workloads/hf-jobs-roundtrip-diagnostic/authority/', import.meta.url));
const paper1Directory = fileURLToPath(new URL('../../../../workloads/paper1-clef-tar-order-preservation/authority/', import.meta.url));
const paper1V2Directory = fileURLToPath(new URL('../../../../workloads/paper1-clef-tar-order-preservation/authority-v2/', import.meta.url));
const wing2Directory = fileURLToPath(new URL('../../../../workloads/wing2-pmc-gate1ab/authority/', import.meta.url));
const paper2Cycle1Directory = fileURLToPath(new URL('../../../../workloads/paper2-musique-cycle1-audit/authority/', import.meta.url));
const preparationAssetFiles = [
  ['data-policies.json', ['AG_NEWS_POLICY_REF']], ['datasets.json', ['TRAINING_DATASET_REF', 'EVALUATION_DATASET_REF']],
  ['metric.json', ['METRIC_REF']], ['benchmark.json', ['BENCHMARK_REF']], ['protocol.json', ['PROTOCOL_REF']],
] as const;
export function preparationAssetFilesFor(templateId: ExperimentPreparationIntent['template_id']) {
  if (templateId === 'hf-ag-news-lora@v1') return preparationAssetFiles;
  if (templateId === 'hf-jobs-roundtrip-diagnostic@v1') {
    return [
      ['data-policies.json', ['DIAGNOSTIC_POLICY_REF']], ['datasets.json', ['FIXTURE_CORPUS_REF', 'FIXTURE_QUERY_REF']],
      ['metric.json', ['METRIC_REF']], ['benchmark.json', ['BENCHMARK_REF']], ['protocol.json', ['PROTOCOL_REF']],
    ] as const;
  }
  if (
    templateId === 'paper1-clef-tar-order-preservation@v1'
    || templateId === 'paper1-clef-tar-order-preservation@v2'
  ) {
    return [
      ['data-policies.json', ['PAPER_ONE_POLICY_REF']], ['datasets.json', ['CORPUS_DATASET_REF', 'VOCAB_DATASET_REF']],
      ['metric.json', ['METRIC_REF']], ['benchmark.json', ['BENCHMARK_REF']], ['protocol.json', ['PROTOCOL_REF']],
    ] as const;
  }
  if (templateId === 'wing2-pmc-gate1ab@v1') {
    return [
      ['data-policies.json', ['WING_TWO_POLICY_REF']], ['datasets.json', ['CORPUS_DATASET_REF', 'VOCAB_DATASET_REF']],
      ['metric.json', ['METRIC_REF']], ['benchmark.json', ['BENCHMARK_REF']], ['protocol.json', ['PROTOCOL_REF']],
    ] as const;
  }
  if (templateId === 'paper2-musique-cycle1-audit@v1' || templateId === PAPER2_REPLAY_TEMPLATE) {
    return [
      ['data-policies.json', ['PAPER_TWO_POLICY_REF']], ['datasets.json', ['CORPUS_DATASET_REF', 'VOCAB_DATASET_REF']],
      ['metric.json', ['METRIC_REF']], ['benchmark.json', ['BENCHMARK_REF']], ['protocol.json', ['PROTOCOL_REF']],
    ] as const;
  }
  throw new Error('Unsupported preparation template');
}
function templateDirectory(templateId: ExperimentPreparationIntent['template_id']) {
  preparationAssetFilesFor(templateId); // Reject unknown runtime values before reading files.
  if (templateId === 'hf-ag-news-lora@v1') return directory;
  if (templateId === 'paper1-clef-tar-order-preservation@v1') return paper1Directory;
  if (templateId === 'paper1-clef-tar-order-preservation@v2') return paper1V2Directory;
  if (templateId === 'wing2-pmc-gate1ab@v1') return wing2Directory;
  if (templateId === 'paper2-musique-cycle1-audit@v1') return paper2Cycle1Directory;
  if (templateId === PAPER2_REPLAY_TEMPLATE) return paper2ReplayDirectory;
  return diagnosticDirectory;
}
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
const bundleValidator = ajv.compile<
  ExperimentFoundationExecutionBundleContentV3 | ExperimentFoundationExecutionBundleContentV4
>({
  oneOf: [
    experimentFoundationExecutionBundleContentV3Schema,
    experimentFoundationExecutionBundleContentV4Schema,
  ],
});
const admissionValidator = ajv.compile<PaperImplementationExperimentV2AdmissionRequest>(paperImplementationExperimentV2AdmissionRequestSchema);

export function preparationTemplateHash(templateId: ExperimentPreparationIntent['template_id'] = 'hf-ag-news-lora@v1'): string {
  const mapper = templateId === 'hf-ag-news-lora@v1'
    ? 'ag-news-preparation@v1'
    : templateId === 'paper1-clef-tar-order-preservation@v1'
      ? 'paper1-clef-tar-preparation@v1'
      : templateId === 'paper1-clef-tar-order-preservation@v2'
        ? 'paper1-clef-tar-preparation@v2'
        : templateId === 'wing2-pmc-gate1ab@v1'
          ? 'wing2-pmc-gate1ab-preparation@v1'
          : templateId === 'paper2-musique-cycle1-audit@v1'
            ? 'paper2-musique-cycle1-audit-preparation@v1'
            : templateId === PAPER2_REPLAY_TEMPLATE
              ? 'paper2-musique-cycle1-audit-preparation@v2'
              : 'hf-roundtrip-preparation@v1';
  const extraFiles = templateId === 'hf-jobs-roundtrip-diagnostic@v1'
    ? ['../entrypoint.py', '../requirements.lock', '../fixtures/fixture.txt']
    : templateId === 'paper1-clef-tar-order-preservation@v1'
      ? ['../code/entrypoint.py', '../requirements.lock']
      : templateId === 'paper1-clef-tar-order-preservation@v2'
        ? ['../code-v2/entrypoint.py', '../requirements.lock']
        : templateId === 'wing2-pmc-gate1ab@v1'
          ? ['../code/entrypoint.py', '../code/run_wing2_pipeline.py', '../code/pmc_parser_and_hrel.py', '../code/shan_wang_ci.py', '../code/shan_wang_core.c', '../requirements.lock']
          : templateId === 'paper2-musique-cycle1-audit@v1'
            ? ['../code/entrypoint.py', '../code/audit_pipeline.py', '../code/run.sh', '../requirements.lock']
            : templateId === PAPER2_REPLAY_TEMPLATE ? paper2ReplayFiles : [];
  return hashExperimentPreparation({
    mapper,
    files: [...preparationAssetFilesFor(templateId).map(([name]) => name), 'execution-bundle.json', 'work-order.json', ...extraFiles]
      .map((name) => ({ name, content: readFileSync(`${templateDirectory(templateId)}${name}`, 'utf8') })),
  });
}
export function preparationTemplateBindings(intent: ExperimentPreparationIntent): Record<string, unknown> {
  if (isLocalPreparationIntent(intent)) {
    if (intent.template_id === PAPER2_REPLAY_TEMPLATE) assertPaper2ReplayPins(intent);
    const lock = intent.template_id === PAPER2_REPLAY_TEMPLATE ? '../replay-v2/requirements.lock' : '../requirements.lock';
    const lockBytes = readFileSync(templateDirectory(intent.template_id) + lock);
    const lockDigest = `sha256:${createHash('sha256').update(lockBytes).digest('hex')}`;
    return {
      CODE_RELATIVE_PATH: intent.materials.code_relative_path,
      CODE_DIGEST: intent.materials.code_digest,
      CORPUS_RELATIVE_PATH: intent.materials.corpus_relative_path,
      CORPUS_DIGEST: `sha256:${intent.materials.corpus_checksum_manifest.aggregate_checksum}`,
      CORPUS_CHECKSUM_MANIFEST: intent.materials.corpus_checksum_manifest,
      VOCAB_RELATIVE_PATH: intent.materials.vocab_relative_path,
      VOCAB_DIGEST: `sha256:${intent.materials.vocab_checksum_manifest.aggregate_checksum}`,
      VOCAB_CHECKSUM_MANIFEST: intent.materials.vocab_checksum_manifest,
      PYTHON_VERSION: intent.materials.python_version,
      ...(intent.template_id === 'wing2-pmc-gate1ab@v1'
        ? {
            WING_TWO_LOCK_DIGEST: lockDigest,
            CORPUS_KEY_TAG: intent.materials.corpus_checksum_manifest.aggregate_checksum.slice(0, 12),
            VOCAB_KEY_TAG: intent.materials.vocab_checksum_manifest.aggregate_checksum.slice(0, 12),
          }
        : intent.template_id === 'paper2-musique-cycle1-audit@v1' || intent.template_id === PAPER2_REPLAY_TEMPLATE
          ? {
              PAPER_TWO_LOCK_DIGEST: lockDigest,
              CORPUS_KEY_TAG: intent.materials.corpus_checksum_manifest.aggregate_checksum.slice(0, 12),
              VOCAB_KEY_TAG: intent.materials.vocab_checksum_manifest.aggregate_checksum.slice(0, 12),
            }
          : { PAPER_ONE_LOCK_DIGEST: lockDigest }),
    };
  }
  const common = { CODE_COMMIT: intent.materials.code_commit, CODE_REPO_ID: intent.materials.code_repo_id, IMAGE_REF: intent.materials.image_ref };
  if (intent.template_id === 'hf-jobs-roundtrip-diagnostic@v1') {
    const fixture = readFileSync(`${diagnosticDirectory}../fixtures/fixture.txt`);
    const checksum = createHash('sha256').update(fixture).digest('hex');
    return { ...common, FIXTURE_CHECKSUM_MANIFEST: { manifest_version: 'v1', algorithm: 'sha256',
      entries: [{ path: 'fixture.txt', byte_size: fixture.length, checksum }], aggregate_checksum: checksum },
      DIAGNOSTIC_LOCK_DIGEST: `sha256:${createHash('sha256').update(readFileSync(`${diagnosticDirectory}../requirements.lock`)).digest('hex')}` };
  }
  return { ...common,
    AG_NEWS_COMMIT: intent.materials.ag_news_commit, QWEN_COMMIT: intent.materials.qwen_commit,
    AG_NEWS_TRAIN_CHECKSUM_MANIFEST: intent.materials.training_checksum_manifest,
    AG_NEWS_TEST_CHECKSUM_MANIFEST: intent.materials.evaluation_checksum_manifest,
  };
}
function render(file: string, bindings: Record<string, unknown>, templateId: ExperimentPreparationIntent['template_id'] = 'hf-ag-news-lora@v1'): unknown {
  // Replace complete JSON values before interpolated strings; JSON escaping is retained.
  const source = readFileSync(`${templateDirectory(templateId)}${file}`, 'utf8');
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
  const raw = render(file, bindings, intent.template_id);
  const nodes = Array.isArray(raw) ? raw as unknown[] : [raw];
  return nodes.map((node) => {
    if (object(node) && node.asset_type === 'DataPolicy') node.draft_content = structuredClone(intent.materials.data_policy);
    if (!assetValidator(node)) throw new Error(`Invalid preparation asset ${file}: ${ajv.errorsText(assetValidator.errors)}`);
    // Stable content-scoped identities permit reuse and avoid overwriting a researcher draft.
    return { ...node, logical_id: `prep-${node.asset_type.toLowerCase()}-${hashExperimentPreparation(node.draft_content).slice(7, 39)}` };
  });
}
export function preparationBundle(bindings: Record<string, unknown>, intent?: ExperimentPreparationIntent) {
  const raw = render('execution-bundle.json', { ...bindings, CODE_PIN_DIGEST: `sha256:${'0'.repeat(64)}`,
    AG_NEWS_PIN_DIGEST: `sha256:${'0'.repeat(64)}`, QWEN_PIN_DIGEST: `sha256:${'0'.repeat(64)}`,
    CORPUS_PIN_DIGEST: `sha256:${'0'.repeat(64)}`, VOCAB_PIN_DIGEST: `sha256:${'0'.repeat(64)}` }, intent?.template_id);
  if (!object(raw) || !bundleValidator(raw.draft_content)) throw new Error('Invalid preparation execution bundle');
  const content = raw.draft_content;
  if (content.execution_bundle_schema_version === 'v4') {
    for (const pin of [content.code_artifact, ...content.inputs]) {
      pin.pin_digest = serverHashExperimentFoundationLocalArtifactPinV1(pin);
    }
  } else {
    for (const pin of [content.code_artifact, ...content.inputs]) {
      pin.pin_digest = serverHashExperimentFoundationHfRepoPinV1(pin);
    }
  }
  return content;
}
export function preparationAdmission(bindings: Record<string, unknown>, intent: ExperimentPreparationIntent,
  design: { title: string; objective: string; scientific_intent: string }, businessKey: string) {
  const raw = render('work-order.json', { ...bindings, IMPLEMENTATION_PROJECT_ID: 'preparation', HF_NAMESPACE: 'not-an-authorization' }, intent.template_id);
  if (!object(raw) || !admissionValidator(raw.admission)) throw new Error('Invalid preparation WorkOrder');
  const request = raw.admission;
  request.branch_key = intent.branch_key;
  request.branch_frame.scientific_intent = design.scientific_intent;
  request.branch_frame.display_name = design.title;
  request.work_order_revision.title = design.title;
  request.work_order_revision.objective = design.objective;
  if (request.work_order_revision.work_order_schema_version !== 'v2') throw new Error('Executable template required');
  request.work_order_revision.resource_snapshot = { cpu_cores: intent.template_id === 'hf-ag-news-lora@v1' ? 4 : 2, memory_mb: 16384,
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
  for (const [file, keys] of preparationAssetFilesFor(intent.template_id)) {
    for (const [index, asset] of preparationAssets(file, bindings, intent).entries()) {
      const key = keys[index]!;
      const ref = { asset_type: asset.asset_type, logical_id: key, revision_id: `planned:${key}`,
        revision_sequence: 1, content_hash: hashExperimentPreparation(key) };
      bindings[key] = ref; refs.push(ref);
      nodes.push({ asset_type: asset.asset_type, content: asset.draft_content });
    }
  }
  const bundle = preparationBundle(bindings, intent);
  const admission = preparationAdmission({ ...bindings, READINESS_ATTESTATION_ID: 'planned:readiness',
    READINESS_ATTESTATION_HASH: hashExperimentPreparation('readiness'), ASSET_DEPENDENCIES: [...refs].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    EXECUTION_BUNDLE_REF: { execution_bundle_id: 'planned:bundle', execution_bundle_revision_id: 'planned:bundle-revision',
      revision_sequence: 1, content_hash: hashExperimentPreparation('bundle') } }, intent, design, 'planned:admission');
  const graph = { assets: nodes, execution_bundle: bundle, admission };
  return { hash: hashExperimentPreparation(graph), graph };
}
