import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Ajv } from 'ajv';
import type { ExperimentFoundationExecutionBundleContentV3, ExperimentFoundationProviderResultEnvelopeV1 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-real-provider-v2-contracts';
import { paperImplementationExperimentV2AdmissionRequestSchema, type PaperImplementationExperimentV2AdmissionRequest } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-v2-contracts';
import { canonicalizeExperimentV2Json, serverHashExperimentFoundationHfRepoPinV1, serverHashExperimentV2SemanticContent } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import { AppError } from '../errors/app-error.js';
import { InMemoryExperimentFoundationExperimentSpineV2Repository, InMemoryPaperImplementationExperimentSpineV2Repository } from '../repositories/in-memory-experiment-spine-v2-repository.js';
import { InMemoryExperimentFoundationV2Repository } from '../repositories/in-memory-experiment-foundation-v2-repository.js';
import { InMemoryExperimentFoundationExecutionBundleV2Repository } from '../repositories/in-memory-experiment-foundation-execution-bundle-v2-repository.js';
import { canaryDirectory, canaryTemplate, materializeCanaryAssets } from '../test-support/hf-ag-news-canary-authority-fixture.js';
import { ExperimentFoundationV2Service } from './experiment-foundation-v2-service.js';
import { ExperimentFoundationExecutionBundleV2Service } from './experiment-foundation-execution-bundle-v2-service.js';
import { ExperimentFoundationV2MaterializationService } from './experiment-foundation-v2-materialization-service.js';
import { PaperImplementationExperimentV2AdmissionService } from './paper-implementation-experiment-v2-admission-service.js';
import { ExperimentFoundationScientificSourcePreparationServiceV1, EXPERIMENT_FOUNDATION_SCIENTIFIC_RESULT_SCHEMA_HASH_V1, EXPERIMENT_FOUNDATION_SCIENTIFIC_RESULT_PARSER_HASH_V1 } from './experiment-foundation-scientific-source-v1-service.js';
import { ExperimentFoundationHfJobsPayloadV1Service } from './experiment-foundation-hf-jobs-payload-v1-service.js';
import { createHfJobsFixture } from './experiment-foundation-hf-jobs-v1-test-fixture.js';
import type { HfJobsCollectSuccessV1 } from './experiment-foundation-hf-jobs-transport-v1.js';

const hash = `sha256:${'0'.repeat(64)}`;
test('canary authority templates freeze, attest, bind a WorkOrder v2 and seal the Python result fixture', async (t) => {
  const assets = new ExperimentFoundationV2Service(new InMemoryExperimentFoundationV2Repository());
  const { placeholders, refs, protocolReadiness } = await materializeCanaryAssets(assets);
  assert.equal(refs.length, 6);
  const body = canaryTemplate<{ display_name: string; expected_draft_version: null; draft_content: ExperimentFoundationExecutionBundleContentV3 }>(
    'execution-bundle.json', { ...placeholders, CODE_PIN_DIGEST: hash, AG_NEWS_PIN_DIGEST: hash, QWEN_PIN_DIGEST: hash });
  const content = body.draft_content;
  for (const pin of [content.code_artifact, ...content.inputs]) pin.pin_digest = serverHashExperimentFoundationHfRepoPinV1(pin);
  assert.equal(content.dependency_lock_digest, `sha256:${createHash('sha256').update(readFileSync(`${canaryDirectory}/requirements.lock`)).digest('hex')}`);
  assert.equal(content.output_contract.parser_profile_hash, EXPERIMENT_FOUNDATION_SCIENTIFIC_RESULT_PARSER_HASH_V1);
  assert.equal(content.output_contract.scientific_result_schema_hash, EXPERIMENT_FOUNDATION_SCIENTIFIC_RESULT_SCHEMA_HASH_V1);
  const bundles = new ExperimentFoundationExecutionBundleV2Service({ repository: new InMemoryExperimentFoundationExecutionBundleV2Repository() });
  await bundles.putDraft({ bundle_key: 'canary', ...body });
  const frozen = await bundles.freezeActiveRevision({ bundle_key: 'canary', expected_draft_version: 1 });
  assert.equal(frozen.readiness.outcome, 'passed');
  assert.deepEqual(await bundles.resolveActiveReadyExact({ execution_bundle_revision_id: frozen.revision.execution_bundle_revision_id,
    content_hash: frozen.revision.content_hash }), frozen);
  const bundleRef = { execution_bundle_id: frozen.identity.execution_bundle_id,
    execution_bundle_revision_id: frozen.revision.execution_bundle_revision_id,
    revision_sequence: frozen.revision.revision_sequence, content_hash: frozen.revision.content_hash };
  const hf = createHfJobsFixture();
  for (const cell_key of ['base-zero-shot', 'lora-r8']) {
    const payload = new ExperimentFoundationHfJobsPayloadV1Service().materialize({
      ...hf.prerequisite, execution_bundle_revision: frozen.revision,
      run_cell: { ...hf.prerequisite.run_cell, cell_key },
      task_spec: { ...hf.prerequisite.task_spec, execution_bundle: bundleRef,
        command_snapshot: { command: content.entrypoint, arguments: [...content.arguments, `--cell-key=${cell_key}`] },
        io_snapshot: { ...hf.prerequisite.task_spec.io_snapshot, ...content.output_contract, input_mirror_ordinals: [1, 2] },
        resource_snapshot: { cpu_cores: 4, memory_mb: 16_384, execution_flavor: 't4-small' },
        retry_snapshot: { max_attempts: 1, timeout_seconds: 3600 },
      },
    }, { ...hf.profile, flavor: 't4-small', timeout_seconds: 3600 });
    assert.equal(payload.create_job_request.flavor, 't4-small');
    assert.equal(payload.create_job_request.volumes.length, 3);
    assert.ok(payload.create_job_request.command.join(' ').includes('/mnt/pea-code/run.sh'));
    assert.ok(payload.create_job_request.volumes.every((volume) => volume.readOnly));
  }
  const workOrder = canaryTemplate<{ implementation_project_id: string; admission: PaperImplementationExperimentV2AdmissionRequest }>('work-order.json', {
    ...placeholders, READINESS_ATTESTATION_ID: protocolReadiness.attestation.readiness_attestation_id,
    READINESS_ATTESTATION_HASH: protocolReadiness.attestation.attestation_hash,
    ASSET_DEPENDENCIES: [...protocolReadiness.dependencies.map((row) => row.dependency), placeholders.PROTOCOL_REF],
    EXECUTION_BUNDLE_REF: bundleRef,
  });
  const validate = new Ajv({ strict: false, allErrors: true }).compile(paperImplementationExperimentV2AdmissionRequestSchema);
  assert.ok(validate(workOrder.admission), JSON.stringify(validate.errors));
  assert.deepEqual(workOrder.admission.exact_cells.map((cell) => cell.cell_key), ['base-zero-shot', 'lora-r8']);

  function makeCanarySpine() {
    const pi = new InMemoryPaperImplementationExperimentSpineV2Repository();
    const ef = new InMemoryExperimentFoundationExperimentSpineV2Repository();
    const cycleClosureLookup = { async isCycleClosed() { return false; } };
    const validationCycleId = 'validation-cycle-canary';
    const serverActor = 'system:paper-implementation-experiment-v2-admission';
    const admission = new PaperImplementationExperimentV2AdmissionService({
      repository: pi, cycleClosureLookup, admissionEnabled: () => true, serverActorId: serverActor,
      scopeReader: {
        async resolveExactScope(projectId, cycleId) {
          return projectId === workOrder.implementation_project_id && cycleId === validationCycleId
            ? { implementation_project_id: projectId, implementation_project_lifecycle_status: 'active',
              validation_cycle_id: cycleId, validation_cycle_lifecycle_status: 'admitted' }
            : null;
        },
      },
    });
    const materialization = new ExperimentFoundationV2MaterializationService({
      repository: ef, cycleClosureLookup, executionBundleResolver: bundles,
      readinessResolver: {
        async resolvePassedExactReadiness(input) {
          assert.equal(input.readiness_attestation_id, protocolReadiness.attestation.readiness_attestation_id);
          assert.equal(input.readiness_attestation_hash, protocolReadiness.attestation.attestation_hash);
          assert.deepEqual(input.target, protocolReadiness.attestation.target);
          return { attestation: protocolReadiness.attestation,
            ordered_dependencies: protocolReadiness.dependencies.map((row) => row.dependency) };
        },
      },
    });
    return { pi, ef, materialization, admit: (request: PaperImplementationExperimentV2AdmissionRequest) => admission.admit({
      implementation_project_id: workOrder.implementation_project_id, validation_cycle_id: validationCycleId,
      request, admitted_by: serverActor,
    }) };
  }

  await t.test('canary WorkOrder v2 admission materializes two t4-small TaskSpecs with the v3 bundle and six locked dependencies', async () => {
    const spine = makeCanarySpine();
    await spine.admit(workOrder.admission);
    const event = spine.pi.snapshot().outboxes[0]!.outbox.event;
    assert.equal(event.event_type, 'WorkOrderRevisionAdmitted');
    if (event.event_type !== 'WorkOrderRevisionAdmitted') return;
    assert.equal(event.payload.work_order_revision.work_order_schema_version, 'v2');
    assert.equal(frozen.revision.revision_content.execution_bundle_schema_version, 'v3');
    const materialized = await spine.materialization.consume(event);
    assert.equal(materialized.run.cell_count, 2);
    assert.deepEqual(materialized.run_cells.map((cell) => cell.cell_key), ['base-zero-shot', 'lora-r8']);
    assert.equal(materialized.task_specs.length, 2);
    assert.equal(materialized.version_lock.dependency_count, 6);
    assert.equal(protocolReadiness.dependencies.length, 5);
    assert.deepEqual(materialized.version_lock_dependencies,
      [...protocolReadiness.dependencies.map((row) => row.dependency), protocolReadiness.attestation.target]
        .map((dependency, index) => ({ version_lock_id: materialized.version_lock.version_lock_id,
          ordinal: index + 1, dependency })));
    assert.equal(materialized.run_recipe.version_lock_id, materialized.version_lock.version_lock_id);
    assert.deepEqual(materialized.run_cells.map((cell) => cell.training_task_spec_id),
      materialized.task_specs.map((spec) => spec.training_task_spec_id));
    for (const [index, spec] of materialized.task_specs.entries()) {
      assert.ok('execution_bundle' in spec);
      assert.deepEqual(spec.execution_bundle, bundleRef);
      assert.equal(spec.resource_snapshot.execution_flavor, 't4-small');
      assert.equal(spec.run_recipe_id, materialized.run_recipe.run_recipe_id);
      assert.deepEqual(spec.command_snapshot, { command: content.entrypoint,
        arguments: [...content.arguments, `--cell-key=${materialized.run_cells[index]!.cell_key}`] });
      assert.deepEqual(spec.io_snapshot.input_mirror_ordinals, [1, 2]);
    }
    assert.deepEqual(spine.ef.snapshot().materializations, [materialized]);
  });

  await t.test('per-cell flavor overrides reach each TaskSpec; an unknown cell key is refused at admission', async () => {
    const spine = makeCanarySpine();
    const request = structuredClone(workOrder.admission);
    if (request.work_order_revision.work_order_schema_version !== 'v2') throw new Error('expected WorkOrder v2');
    request.work_order_revision.resource_snapshot!.cell_execution_flavors = { 'base-zero-shot': 'cpu-upgrade' };
    assert.ok(validate(request), JSON.stringify(validate.errors));
    await spine.admit(request);
    const event = spine.pi.snapshot().outboxes[0]!.outbox.event;
    if (event.event_type !== 'WorkOrderRevisionAdmitted') throw new Error('expected admission event');
    const materialized = await spine.materialization.consume(event);
    assert.deepEqual(materialized.task_specs.map((spec) => spec.resource_snapshot),
      [{ cpu_cores: 4, memory_mb: 16_384, execution_flavor: 'cpu-upgrade' },
        { cpu_cores: 4, memory_mb: 16_384, execution_flavor: 't4-small' }]);

    // A cell key that names an Object.prototype member falls back to the WorkOrder flavor.
    const prototypeKey = structuredClone(workOrder.admission);
    if (prototypeKey.work_order_revision.work_order_schema_version !== 'v2') throw new Error('expected WorkOrder v2');
    prototypeKey.exact_cells[0]!.cell_key = 'constructor';
    prototypeKey.work_order_revision.resource_snapshot!.cell_execution_flavors = { 'lora-r8': 'cpu-upgrade' };
    const prototypeSpine = makeCanarySpine();
    await prototypeSpine.admit(prototypeKey);
    const prototypeEvent = prototypeSpine.pi.snapshot().outboxes[0]!.outbox.event;
    if (prototypeEvent.event_type !== 'WorkOrderRevisionAdmitted') throw new Error('expected admission event');
    assert.deepEqual((await prototypeSpine.materialization.consume(prototypeEvent)).task_specs
      .map((spec) => spec.resource_snapshot),
    [{ cpu_cores: 4, memory_mb: 16_384, execution_flavor: 't4-small' },
      { cpu_cores: 4, memory_mb: 16_384, execution_flavor: 'cpu-upgrade' }]);

    const unknown = structuredClone(request);
    if (unknown.work_order_revision.work_order_schema_version !== 'v2') throw new Error('expected WorkOrder v2');
    unknown.work_order_revision.resource_snapshot!.cell_execution_flavors = { 'lora-r16': 'a10g-small' };
    await assert.rejects(makeCanarySpine().admit(unknown),
      (error: unknown) => error instanceof AppError && error.details?.reason_code === 'WORK_ORDER_CELL_PLAN_INVALID');
  });

  await t.test('canary WorkOrder missing one transitive dependency rejects with READINESS_DEPENDENCY_DRIFT and no materialization writes', async () => {
    const spine = makeCanarySpine();
    const request = structuredClone(workOrder.admission);
    request.work_order_revision.asset_dependencies = request.work_order_revision.asset_dependencies.slice(1);
    await spine.admit(request);
    const beforePi = spine.pi.snapshot();
    const event = beforePi.outboxes[0]!.outbox.event;
    assert.equal(event.event_type, 'WorkOrderRevisionAdmitted');
    if (event.event_type !== 'WorkOrderRevisionAdmitted') return;
    await assert.rejects(spine.materialization.consume(event),
      (error: unknown) => error instanceof AppError && error.details?.reason_code === 'READINESS_DEPENDENCY_DRIFT');
    assert.deepEqual(spine.ef.snapshot(), { materializations: [], inboxes: [], outboxes: [] });
    assert.deepEqual(spine.pi.snapshot(), beforePi);
  });

  const protocolRef = refs.find((ref) => ref.asset_type === 'EvaluationProtocol')!;
  const protocol = await assets.getExactAssetRevision(protocolRef);
  assert.equal(protocol.asset_type, 'EvaluationProtocol');
  if (protocol.asset_type !== 'EvaluationProtocol') return;
  const snapshot = protocol.revision.evaluation_protocol_revision;
  assert.equal(snapshot.scientific_contract!.comparison_rules![0]!.left_cell_ordinal, 2);
  assert.equal(snapshot.scientific_contract!.comparison_rules![0]!.support_min, 20_000);
  assert.equal(snapshot.scientific_contract!.comparison_rules![0]!.contradiction_max, -20_000);

  // Synthetic provider handoff: the committed Python bytes are checked unchanged.
  const bytes = readFileSync(`${canaryDirectory}/result.fixture.json`, 'utf8');
  const envelope = JSON.parse(bytes) as ExperimentFoundationProviderResultEnvelopeV1;
  assert.equal(bytes, canonicalizeExperimentV2Json(envelope));
  const template = createHfJobsFixture().prerequisite;
  const runCell = { ...template.run_cell, run_id: envelope.run_id, run_cell_id: envelope.run_cell_id,
    cell_key: envelope.cell_key, ordinal: 1, training_task_spec_id: envelope.training_task_spec_id,
    training_task_spec_hash: envelope.training_task_spec_hash, seed: 42 };
  const task = { ...template.task_spec, training_task_spec_id: envelope.training_task_spec_id,
    task_spec_hash: envelope.training_task_spec_hash,
    execution_bundle: { ...bundleRef, execution_bundle_revision_id: envelope.execution_bundle_revision_id,
      content_hash: envelope.execution_bundle_revision_hash },
    io_snapshot: { ...template.task_spec.io_snapshot, ...content.output_contract },
  };
  const outcome: HfJobsCollectSuccessV1['outcome'] = {
    outcome_schema_version: 'HfJobsNormalizedOutcome@v1', adapter_identity: 'hf_jobs_http@v1',
    operation: 'collect', provider_idempotency_key: 'fixture-attempt', payload_hash: hash,
    external_job_ref: { ref_type: 'hf_jobs_job', job_id: 'fixture-job', namespace_hash: hash },
    provider_stage: 'COMPLETED', normalized_state: 'succeeded', result_manifest_hash: hash, response_hash: hash,
  };
  const preparation = new ExperimentFoundationScientificSourcePreparationServiceV1({
    protocolResolver: async () => ({ evaluation_protocol: { ...protocolRef, asset_type: 'EvaluationProtocol' }, protocol_snapshot: snapshot }),
  });
  const result = await preparation.prepare({ collection_attempt_id: 'fixture-collection', execution_attempt_id: 'fixture-attempt',
    run_manifest_hash: envelope.run_manifest_hash, run_cell: runCell, task_spec: task,
    collect_success: { outcome, validated_result: {
      handoff_schema_version: 'ExperimentFoundationValidatedProviderResultEnvelope@v1', canonical_envelope_json: bytes,
      envelope_byte_size: Buffer.byteLength(bytes), envelope_content_hash: serverHashExperimentV2SemanticContent({
        record_kind: 'AliyunPaiDlcCollectedResultEnvelope', schema_version: 'v1', hash_profile: 'ef-real-provider-control-json@v1', content: envelope,
      }),
    } },
  });
  assert.equal(result.status, 'sealed', JSON.stringify(result));
  if (result.status === 'sealed') assert.equal(result.manifest.ordered_observations[0]!.value, 750_000);
});
