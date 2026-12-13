import { AppError } from '../errors/app-error.js';
import { PREPARATION_RETRYABLE_REASONS } from '../repositories/experiment-preparation.repository.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { Ajv } from 'ajv';
import {
  experimentPreparationAssetConflictDetailsSchema,
  experimentPreparationIntentSchema,
  experimentPreparationOutcomeSchema,
  hashExperimentPreparation,
  type ExperimentPreparationIntent,
  type ExperimentPreparationReceipt,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import type { ExperimentPreparationRepository } from '../repositories/experiment-preparation.repository.js';
import { preparationTemplateHash, preparationTemplateBindings, preparationSemanticPlan, preparationAssets } from './experiment-preparation-template.js';
import { preparationIntent, diagnosticPreparationIntent } from '../test-support/experiment-preparation-fixture.js';
import { InMemoryExperimentFoundationV2Repository } from '../repositories/in-memory-experiment-foundation-v2-repository.js';
import { InMemoryExperimentFoundationExecutionBundleV2Repository } from '../repositories/in-memory-experiment-foundation-execution-bundle-v2-repository.js';
import { ExperimentFoundationV2Service } from './experiment-foundation-v2-service.js';
import { ExperimentFoundationExecutionBundleV2Service } from './experiment-foundation-execution-bundle-v2-service.js';
import { ExperimentPreparationMaterializer } from './experiment-preparation-materializer.js';
import { ExperimentPreparationService } from './experiment-preparation-service.js';

test('diagnostic intent admits only its fixed CPU flavor, bounded timeout and pinned materials', () => {
  const validate = new Ajv({ strict: false }).compile(experimentPreparationIntentSchema);
  const intent = diagnosticPreparationIntent();
  assert.ok(validate(intent), JSON.stringify(validate.errors));
  for (const invalid of [
    { ...intent, template_id: 'unknown' },
    { ...intent, resources: { ...intent.resources, execution_flavor: 't4-small' } },
    { ...intent, resources: { ...intent.resources, timeout_seconds: 1201 } },
    { ...intent, materials: { ...intent.materials, code_commit: 'main' } },
    { ...intent, materials: { ...intent.materials, fixture_path: 'unreviewed.txt' } },
    { ...intent, command: 'sh -c unreviewed' },
    { ...preparationIntent(), resources: { execution_flavor: 'cpu-basic', timeout_seconds: 1200 } },
  ]) assert.equal(validate(invalid), false, JSON.stringify(invalid));
});

test('diagnostic materialization converges on its own graph without a scientific contract', async () => {
  const repository = new InMemoryExperimentFoundationV2Repository();
  const materializer = new ExperimentPreparationMaterializer({ assetRepository: repository,
    assets: new ExperimentFoundationV2Service(repository),
    bundles: new ExperimentFoundationExecutionBundleV2Service({ repository: new InMemoryExperimentFoundationExecutionBundleV2Repository() }) });
  const intent = diagnosticPreparationIntent();
  if (intent.source.kind !== 'human_authored') throw new Error('manual source expected');
  const plan = preparationSemanticPlan(intent, intent.source.design);
  const first = await materializer.materialize(intent, intent.source.design, 'diagnostic', plan.hash, async () => {});
  const replay = await materializer.materialize(intent, intent.source.design, 'diagnostic', plan.hash, async () => {});
  assert.deepEqual(first, replay);
  if (first.request.work_order_revision.work_order_schema_version !== 'v2') throw new Error('v2 required');
  assert.equal(first.request.work_order_revision.resource_snapshot?.execution_flavor, 'cpu-basic');
  assert.equal(first.request.work_order_revision.run_policy.timeout_seconds, 1200);
  assert.equal(first.request.work_order_revision.run_policy.max_attempts_per_cell, 1);
  assert.deepEqual(first.request.exact_cells.map((cell) => cell.cell_key), ['upload-roundtrip', 'cancel-wait']);
  const protocol = first.request.work_order_revision.asset_dependencies.find((ref) => ref.asset_type === 'EvaluationProtocol');
  assert.ok(protocol);
  const frozen = await repository.runInTransaction((tx) => tx.findAssetRevisionById(protocol.asset_type, protocol.revision_id));
  assert.ok(frozen?.asset_type === 'EvaluationProtocol');
  assert.equal(frozen.revision.evaluation_protocol_revision.scientific_contract, undefined);
  assert.equal(preparationTemplateHash(), 'sha256:c76186a7a6bb80cdda88b96f5127bee07f6928519e11983c892fa4c03be8a0a3');
});

test('the bounded template requires immutable inputs and binds execution intent', () => {
  const intent = preparationIntent();
  const validate = new Ajv({ strict: false }).compile<ExperimentPreparationIntent>(experimentPreparationIntentSchema);
  assert.ok(validate(intent), JSON.stringify(validate.errors));
  const bindings = preparationTemplateBindings(intent);
  assert.equal(bindings.CODE_REPO_ID, 'research/canary');
  assert.equal(bindings.AG_NEWS_COMMIT, 'a'.repeat(40));
  const changed = structuredClone(intent); changed.materials.ag_news_commit = 'main';
  assert.equal(validate(changed), false);
  assert.notEqual(hashExperimentPreparation(intent), hashExperimentPreparation({ ...intent, execution_intent: 'run_when_ready' }));
});

test('preparation preserves the accepted graph and refuses revoked dependencies', async () => {
  const repository = new InMemoryExperimentFoundationV2Repository();
  const assets = new ExperimentFoundationV2Service(repository);
  const materializer = new ExperimentPreparationMaterializer({ assetRepository: repository,
    assets,
    bundles: new ExperimentFoundationExecutionBundleV2Service({ repository: new InMemoryExperimentFoundationExecutionBundleV2Repository() }) });
  const intent = preparationIntent();
  if (intent.source.kind !== 'human_authored') throw new Error('manual test source expected');
  const first = await materializer.materialize(intent, intent.source.design, 'accept-1', preparationSemanticPlan(intent, intent.source.design).hash, async () => {});
  const changed = structuredClone(intent); changed.resources.timeout_seconds += 60;
  let steps = 0;
  await assert.rejects(materializer.materialize(changed, intent.source.design, 'old-accepted-plan',
    preparationSemanticPlan(intent, intent.source.design).hash, async () => { steps += 1; }), /cannot continue/);
  assert.equal(steps, 0, 'a changed mapper/plan cannot resume an older human-reviewed semantic graph');
  const policy = first.request.work_order_revision.asset_dependencies.find((ref) => ref.asset_type === 'DataPolicy'); assert.ok(policy);
  const projection = await repository.runInTransaction((tx) => tx.findLifecycleProjection(policy)); assert.ok(projection);
  await assets.appendLifecycleEvent({ asset: policy, expected_projection_state_version: projection.projection_state_version,
    event_type: 'revoked', reason_code: 'withdrawn' });
  await assert.rejects(materializer.materialize(intent, intent.source.design, 'after-revocation',
    preparationSemanticPlan(intent, intent.source.design).hash, async () => {}), (error) => error instanceof AppError && error.details?.reason_code === 'ASSET_REVISION_REVOKED');
});

test('shared native assets converge after an actual concurrent lifecycle CAS conflict', async () => {
  const repository = new InMemoryExperimentFoundationV2Repository();
  const materializer = new ExperimentPreparationMaterializer({ assetRepository: repository, assets: new ExperimentFoundationV2Service(repository),
    bundles: new ExperimentFoundationExecutionBundleV2Service({ repository: new InMemoryExperimentFoundationExecutionBundleV2Repository() }) });
  const intent = preparationIntent(); if (intent.source.kind !== 'human_authored') throw new Error('manual source required');
  const design = intent.source.design; const hash = preparationSemanticPlan(intent, design).hash;
  const outcomes = await Promise.allSettled(['left', 'right'].map((key) => materializer.materialize(intent, design, key, hash, async () => {})));
  const failed = outcomes.find((outcome) => outcome.status === 'rejected'); assert.ok(failed?.status === 'rejected');
  assert.ok(failed.reason instanceof AppError);
  assert.equal(failed.reason.details?.reason_code, 'ASSET_LIFECYCLE_PROJECTION_CAS_CONFLICT');
  assert.ok(PREPARATION_RETRYABLE_REASONS.some((code) => code === failed.reason.details?.reason_code));
  const recovered = await materializer.materialize(intent, design, 'right', hash, async () => {});
  const winner = outcomes.find((outcome) => outcome.status === 'fulfilled'); assert.ok(winner?.status === 'fulfilled');
  assert.deepEqual(recovered.request.work_order_revision, winner.value.request.work_order_revision);
});

test('preparation refuses a foreign draft without overwriting its content', async () => {
  const intent = preparationIntent(); if (intent.source.kind !== 'human_authored') throw new Error('manual source required');
  const repository = new InMemoryExperimentFoundationV2Repository(); const assets = new ExperimentFoundationV2Service(repository);
  const [expected] = preparationAssets('data-policies.json', preparationTemplateBindings(intent), intent); assert.ok(expected);
  if (expected.asset_type !== 'DataPolicy') throw new Error('policy template required');
  const foreign = { ...expected, draft_content: { ...expected.draft_content, display_name: 'Foreign researcher draft' } };
  await assets.createAssetDraft(foreign);
  const materializer = new ExperimentPreparationMaterializer({ assetRepository: repository, assets,
    bundles: new ExperimentFoundationExecutionBundleV2Service({ repository: new InMemoryExperimentFoundationExecutionBundleV2Repository() }) });
  await assert.rejects(materializer.materialize(intent, intent.source.design, 'foreign', preparationSemanticPlan(intent, intent.source.design).hash,
    async () => {}), (error) => error instanceof AppError && error.details?.reason_code === 'PREPARATION_ASSET_CONFLICT');
  const stored = await repository.runInTransaction((tx) => tx.findAssetIdentity('DataPolicy', expected.logical_id));
  assert.equal(stored?.asset_type === 'DataPolicy' && stored.asset.data_policy_draft?.display_name, 'Foreign researcher draft');
});

test('preparation surfaces permanent asset family-key collisions as non-retryable structured blockers without mutating existing assets', async () => {
  const intent = preparationIntent();
  if (intent.source.kind !== 'human_authored') throw new Error('manual source required');
  const repository = new InMemoryExperimentFoundationV2Repository();
  const assets = new ExperimentFoundationV2Service(repository);
  const [expected] = preparationAssets('data-policies.json', preparationTemplateBindings(intent), intent);
  assert.ok(expected && expected.asset_type === 'DataPolicy');

  const existingLogicalId = 'legacy-shared-data-policy';
  await assets.createAssetDraft({
    asset_type: 'DataPolicy',
    logical_id: existingLogicalId,
    draft_content: {
      ...expected.draft_content,
      display_name: 'Legacy policy owner',
    },
  });
  const frozenExisting = await assets.freezeAssetDraft({
    asset_type: 'DataPolicy',
    logical_id: existingLogicalId,
    expected_state_version: 1,
    business_idempotency_key: 'freeze-legacy-policy',
  });

  const materializer = new ExperimentPreparationMaterializer({
    assetRepository: repository,
    assets,
    bundles: new ExperimentFoundationExecutionBundleV2Service({
      repository: new InMemoryExperimentFoundationExecutionBundleV2Repository(),
    }),
  });
  const plan = preparationSemanticPlan(intent, intent.source.design);
  const validateDetails = new Ajv({ strict: false }).compile(experimentPreparationAssetConflictDetailsSchema);

  await assert.rejects(
    materializer.materialize(intent, intent.source.design, 'family-collision', plan.hash, async () => {}),
    (error) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.details?.reason_code, 'PREPARATION_ASSET_FAMILY_KEY_CONFLICT');
      assert.ok(validateDetails(error.details?.details), JSON.stringify(validateDetails.errors));
      assert.deepEqual(error.details?.details, {
        asset_type: 'DataPolicy',
        family_key: expected.draft_content.policy_key,
        requested_logical_id: expected.logical_id,
        existing_logical_id: existingLogicalId,
        existing_current_revision_id: frozenExisting.exact_ref.revision_id,
        existing_draft_state_version: 2,
      });
      return true;
    },
  );

  assert.equal(PREPARATION_RETRYABLE_REASONS.includes('ASSET_IDENTITY_CONFLICT' as never), false);
  assert.equal(PREPARATION_RETRYABLE_REASONS.includes('PREPARATION_ASSET_FAMILY_KEY_CONFLICT' as never), false);

  const sourceHash = hashExperimentPreparation({ test: 'family-collision' });
  const previewBody = {
    implementation_project_id: 'impl_1',
    validation_cycle_id: 'vc_1',
    intent,
    design: intent.source.design,
    source_hash: sourceHash,
    template_hash: preparationTemplateHash(intent.template_id),
    limitations: [],
    semantic_plan: plan,
  };
  let storedReceipt: ExperimentPreparationReceipt = {
    preparation_id: 'prep_family_collision',
    implementation_project_id: 'impl_1',
    validation_cycle_id: 'vc_1',
    branch_key: intent.branch_key,
    business_idempotency_key: 'bk_family_collision',
    command_hash: hashExperimentPreparation({ cmd: 'family-collision' }),
    confirmation_record_id: 'conf_1',
    preview: { ...previewBody, preview_hash: hashExperimentPreparation(previewBody) },
    completed_branch_id: null,
    completed_revision_id: null,
    lease_owner: null,
    lease_version: 0,
    lease_expires_at: null,
    last_error_code: null,
    accepted_at: '2026-12-05T00:00:00.000Z',
  };
  const prepRepo: ExperimentPreparationRepository = {
    async readContext() { throw new Error('unused'); },
    async assertAcceptedSource() {},
    async find(id) { return id === storedReceipt.preparation_id ? structuredClone(storedReceipt) : null; },
    async findByBusinessKey() { return null; },
    async accept() { throw new Error('unused'); },
    async claim(id, owner, now) {
      assert.equal(id, storedReceipt.preparation_id);
      storedReceipt = {
        ...storedReceipt,
        lease_owner: owner,
        lease_version: storedReceipt.lease_version + 1,
        lease_expires_at: new Date(Date.parse(now) + 120_000).toISOString(),
        last_error_code: null,
      };
      return structuredClone(storedReceipt);
    },
    async assertLease() {},
    async release(_completion, reason) {
      storedReceipt = {
        ...storedReceipt,
        lease_owner: null,
        lease_expires_at: null,
        last_error_code: reason,
      };
    },
    async listPending() { return []; },
  };
  const service = new ExperimentPreparationService({
    repository: prepRepo,
    materializer,
    admission: { async admitPrepared() { throw new Error('must not admit'); } },
    enabled: () => true,
  });

  const outcome = await service.resume('impl_1', 'vc_1', storedReceipt.preparation_id);
  const validateOutcome = new Ajv({ strict: false }).compile(experimentPreparationOutcomeSchema);
  assert.ok(validateOutcome(outcome), JSON.stringify(validateOutcome.errors));
  assert.equal(outcome.preparation.last_error_code, 'PREPARATION_ASSET_FAMILY_KEY_CONFLICT');
  assert.deepEqual(outcome.blocker, {
    code: 'PREPARATION_ASSET_FAMILY_KEY_CONFLICT',
    retryable: false,
    details: {
      asset_type: 'DataPolicy',
      family_key: expected.draft_content.policy_key,
      requested_logical_id: expected.logical_id,
      existing_logical_id: existingLogicalId,
      existing_current_revision_id: frozenExisting.exact_ref.revision_id,
      existing_draft_state_version: 2,
    },
  });

  const existingAfter = await repository.runInTransaction((tx) => tx.findAssetIdentity('DataPolicy', existingLogicalId));
  assert.equal(existingAfter?.asset_type === 'DataPolicy' && existingAfter.asset.data_policy_draft?.display_name, 'Legacy policy owner');
});

test('paper2-musique-cycle1-audit@v1 template hashes, validates assets, and builds two-cell local_process plan', () => {
  const dummyHash = 'a'.repeat(64);
  const manifest = {
    manifest_version: 'v1' as const,
    algorithm: 'sha256' as const,
    entries: [{ path: 'manifest.json', byte_size: 16, checksum: dummyHash }],
    aggregate_checksum: dummyHash,
  };
  const intent: ExperimentPreparationIntent = {
    template_id: 'paper2-musique-cycle1-audit@v1',
    branch_key: 'paper2-musique-cycle1-audit-v1',
    execution_intent: 'prepare_only',
    assertion_refs: [{ ref_type: 'motive_assertion', ref_id: 'motive_assertion_1', version_id: 'cmv_1', title_card_id: 'tc_1' }],
    source: {
      kind: 'human_authored',
      design: {
        title: 'Paper 2 Cycle 1 MuSiQue Natural Qualification Audit',
        objective: 'Execute Probe 1A + Probe 1B on dev_audit without accessing dev_sealed_eval.',
        scientific_intent: 'Validate natural qualification eligibility, reliability, adequacy, and fixed-denominator readout.',
      },
    },
    materials: {
      code_relative_path: 'workloads/paper2-musique-cycle1-audit/code',
      code_digest: `sha256:${dummyHash}`,
      corpus_relative_path: 'workloads/paper2-musique-cycle1-audit/data/corpus',
      corpus_checksum_manifest: manifest,
      vocab_relative_path: 'workloads/paper2-musique-cycle1-audit/data/protocol',
      vocab_checksum_manifest: manifest,
      python_version: '3.12.6',
      data_policy: {
        schema_version: 'v1',
        policy_key: 'paper2-musique-ccby-terms',
        display_name: 'MuSiQue CC-BY-4.0 dev_audit only',
        license_expression: 'CC-BY-4.0',
        access_level: 'open',
        source_terms_uri: 'https://huggingface.co/datasets/bdsaglam/musique',
        redistribution_allowed: true,
        commercial_use_allowed: true,
        use_constraints: ['dev_audit only'],
      },
    },
    resources: { execution_flavor: 'local-mps', timeout_seconds: 3600 },
  };
  const templateHash = preparationTemplateHash(intent.template_id);
  assert.match(templateHash, /^sha256:[0-9a-f]{64}$/u);
  if (intent.source.kind !== 'human_authored') throw new Error('expected human_authored');
  const plan = preparationSemanticPlan(intent, intent.source.design);
  assert.match(plan.hash, /^sha256:[0-9a-f]{64}$/u);
  const admission = plan.graph.admission as { exact_cells: Array<{ cell_key: string }> };
  assert.deepEqual(
    admission.exact_cells.map((c) => c.cell_key),
    ['fixed-denominator-qualification-readout', 'support-passage-proxy-control'],
  );
});
