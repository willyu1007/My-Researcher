import assert from 'node:assert/strict';
import test from 'node:test';
import { Ajv } from 'ajv';
import {
  experimentPreparationIntentSchema, type Paper2ReplayIntent,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import { diagnosticPreparationIntent } from '../test-support/experiment-preparation-fixture.js';
import { preparationSemanticPlan, preparationTemplateHash } from './experiment-preparation-template.js';
import { computeExpectedCp1InputManifest } from './paper-implementation-audit-checkpoint-service.js';
import { paper2ReplayMaterials, paper2ReplayDesign, replaySourceDesign } from './paper2-preparation-replay.js';
import { InMemoryExperimentFoundationV2Repository } from '../repositories/in-memory-experiment-foundation-v2-repository.js';
import { InMemoryExperimentFoundationExecutionBundleV2Repository } from '../repositories/in-memory-experiment-foundation-execution-bundle-v2-repository.js';
import { ExperimentFoundationV2Service } from './experiment-foundation-v2-service.js';
import { ExperimentFoundationExecutionBundleV2Service } from './experiment-foundation-execution-bundle-v2-service.js';
import { ExperimentPreparationMaterializer } from './experiment-preparation-materializer.js';

const templateId = 'paper2-musique-cycle1-audit@v2';
const hash = 'a'.repeat(64);
const manifest = { manifest_version: 'v1', algorithm: 'sha256',
  entries: [{ path: 'manifest.json', byte_size: 16, checksum: hash }], aggregate_checksum: hash };
const parent = { kind: 'preparation_replay', preparation_id: 'previous', preview_hash: `sha256:${hash}` } as const;
const previous = diagnosticPreparationIntent();
const candidate = {
  template_id: templateId,
  branch_key: 'paper2-musique-cycle1-audit-main',
  source: parent,
  assertion_refs: previous.assertion_refs,
  execution_intent: 'prepare_only',
  materials: {
    code_relative_path: 'workloads/a/code', code_digest: `sha256:${hash}`,
    corpus_relative_path: 'workloads/a/corpus', corpus_checksum_manifest: manifest,
    vocab_relative_path: 'workloads/a/protocol', vocab_checksum_manifest: manifest,
    python_version: '3.12.6', data_policy: previous.materials.data_policy,
  },
  resources: { execution_flavor: 'local-cpu', timeout_seconds: 600 },
};

test('Paper 2 V2 accepts only a hash-bound replay, prepare_only and local CPU', () => {
  const validate = new Ajv({ strict: false }).compile(experimentPreparationIntentSchema);
  assert.ok(validate(candidate), JSON.stringify(validate.errors));
  for (const invalid of [
    { ...candidate, execution_intent: 'run_when_ready' },
    { ...candidate, resources: { ...candidate.resources, execution_flavor: 'local-mps' } },
    { ...candidate, source: previous.source },
    { ...candidate, source: { ...parent, preview_hash: 'unbound' } },
    { ...candidate, source: { ...parent, design: {} } },
    { ...candidate, template_id: 'paper2-musique-cycle1-audit@v1' },
    { ...previous, source: parent },
  ]) assert.equal(validate(invalid), false);
});

function replayIntent(): Paper2ReplayIntent {
  return {
    ...candidate, template_id: templateId, execution_intent: 'prepare_only',
    source: { ...parent, preview_hash: 'sha256:face04e0fe6ae08d65fa03f0df0657a8ebb2e8345127b1991a304e46b8e2f4d0' },
    materials: paper2ReplayMaterials(), resources: { execution_flavor: 'local-cpu', timeout_seconds: 600 },
  };
}

const originalDesign = { title: 'Original question', scientific_intent: 'Audit measurement', objective: 'Old comparison' };

test('Paper 2 V2 pins a distinct CP1 and a single descriptive comparison on the same branch frame', () => {
  const intent = replayIntent();
  const validate = new Ajv({ strict: false }).compile(experimentPreparationIntentSchema);
  assert.ok(validate(intent), JSON.stringify(validate.errors));
  const design = paper2ReplayDesign(originalDesign);
  assert.equal(design.title, originalDesign.title);
  assert.equal(design.scientific_intent, originalDesign.scientific_intent);
  assert.match(design.objective, /strict Q/u);
  const plan = preparationSemanticPlan(intent, design);
  assert.equal(plan.hash, preparationSemanticPlan(intent, design).hash);
  assert.equal(plan.graph.execution_bundle.execution_bundle_schema_version, 'v4');
  assert.equal(plan.graph.assets.length, 6);
  assert.deepEqual(plan.graph.admission.exact_cells.map((cell) => cell.cell_key), ['guarded-review', 'legacy-exact']);
  assert.equal(plan.graph.admission.branch_frame.comparison_role, 'primary');
  assert.equal(plan.graph.admission.branch_frame.scientific_intent, originalDesign.scientific_intent);
  const cp1 = computeExpectedCp1InputManifest(intent);
  assert.deepEqual(cp1.required_component_digests, {
    corpus_manifest: 'sha256:' + intent.materials.corpus_checksum_manifest.aggregate_checksum,
    vocab_manifest: 'sha256:' + intent.materials.vocab_checksum_manifest.aggregate_checksum,
  });
  assert.match(preparationTemplateHash(templateId), /^sha256:[a-f0-9]{64}$/u);
  assert.equal(preparationTemplateHash('paper2-musique-cycle1-audit@v1'),
    'sha256:1035b73972ae2a697ff3227f847485ea971216d5cb37c85ac398aed2cf3efbff');
  for (const change of [
    { code_relative_path: 'unreviewed' }, { code_digest: 'sha256:' + hash },
    { corpus_checksum_manifest: manifest }, { vocab_checksum_manifest: manifest },
    { data_policy: previous.materials.data_policy },
  ]) {
    assert.throws(() => preparationSemanticPlan({ ...intent, materials: { ...intent.materials, ...change } } as Paper2ReplayIntent,
      design), /pinned development/u);
  }
  assert.throws(() => preparationSemanticPlan({ ...intent, source: parent }, design), /pinned development/u);
});

test('offline materialization of the replay preserves one informational comparison and the report contract', async () => {
  const repository = new InMemoryExperimentFoundationV2Repository();
  const materializer = new ExperimentPreparationMaterializer({ assetRepository: repository,
    assets: new ExperimentFoundationV2Service(repository),
    bundles: new ExperimentFoundationExecutionBundleV2Service({ repository: new InMemoryExperimentFoundationExecutionBundleV2Repository() }) });
  const intent = replayIntent();
  const design = paper2ReplayDesign(originalDesign);
  const plan = preparationSemanticPlan(intent, design);
  const result = await materializer.materialize(intent, design, 'offline', plan.hash, async () => {});
  const order = result.request.work_order_revision;
  assert.equal(order.work_order_schema_version, 'v2');
  const ref = order.asset_dependencies.find((asset) => asset.asset_type === 'EvaluationProtocol');
  assert.ok(ref);
  const frozen = await repository.runInTransaction((tx) => tx.findAssetRevisionById(ref.asset_type, ref.revision_id));
  assert.ok(frozen?.asset_type === 'EvaluationProtocol');
  const spec = frozen.revision.evaluation_protocol_revision.scientific_contract;
  assert.equal(spec?.primary_comparison_key, 'guarded_minus_exact_steps');
  assert.equal(spec?.comparison_rules?.length, 1);
  assert.equal(spec?.artifact_slots[0]?.artifact_key, 'paper2_replay');
  assert.equal(spec?.observation_slots[0]?.statistic.kind, 'sum');
});

test('a scoped V1 source must be complete and current, with unchanged assertions and branch', () => {
  const intent = replayIntent();
  const prior = {
    preparation_id: parent.preparation_id, branch_key: intent.branch_key,
    completed_revision_id: 'old', completed_branch_id: 'main',
    preview: { intent: { template_id: 'paper2-musique-cycle1-audit@v1', assertion_refs: intent.assertion_refs },
      preview_hash: intent.source.preview_hash, design: originalDesign },
  };
  const active = { currentRevisionId: 'old', headRevisionId: 'old', retiredAt: null };
  assert.deepEqual(replaySourceDesign(intent, prior, active), paper2ReplayDesign(originalDesign));
  for (const changed of [
    { ...prior, completed_revision_id: null }, { ...prior, completed_branch_id: null },
    { ...prior, branch_key: 'unrelated' },
    { ...prior, preview: { ...prior.preview, preview_hash: parent.preview_hash } },
    { ...prior, preview: { ...prior.preview, intent: { ...prior.preview.intent, assertion_refs: [] } } },
    { ...prior, preview: { ...prior.preview, intent: { ...prior.preview.intent, template_id: 'other' } } },
  ]) assert.throws(() => replaySourceDesign(intent, changed, active), /source/u);
  for (const changed of [
    { ...active, currentRevisionId: 'later' }, { ...active, headRevisionId: null },
    { ...active, retiredAt: new Date() }, null,
  ]) assert.throws(() => replaySourceDesign(intent, prior, changed), /source/u);
  assert.deepEqual(replaySourceDesign(intent, prior, { ...active, currentRevisionId: 'owned' }, 'owned'),
    paper2ReplayDesign(originalDesign));
});
