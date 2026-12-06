import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { ExperimentFoundationExecutionAuthorizationV2 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-authorization-v2-contracts';
import type { LocalProcessRealProviderProfileV1 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-local-process-provider-v1-contracts';
import type { ExperimentFoundationExecutionBundleContentV4 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-real-provider-v2-contracts';
import {
  canonicalizeExperimentV2Json,
  serverHashExperimentFoundationExecutionBundleRevisionV2,
  serverHashExperimentFoundationLocalArtifactPinV1,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import { evaluateExecutionAuthorizationAdmissionV2 } from './experiment-foundation-execution-authorization-v2-admission.js';
import {
  ExperimentFoundationLocalProcessErrorV1,
  ExperimentFoundationLocalProcessPayloadV1Service,
  computeLocalArtifactDigestV1,
  computeLocalChecksumManifestV1,
  resolveLocalWorkspacePathV1,
} from './experiment-foundation-local-process-payload-v1-service.js';
import {
  ExperimentFoundationLocalProcessTransportV1,
} from './experiment-foundation-local-process-transport-v1.js';
import { createRealProviderV2TestFixture } from './experiment-foundation-real-provider-v2-test-fixture.js';
import {
  ExperimentFoundationRealProviderIntakeV2Service,
} from './experiment-foundation-real-provider-intake-v2-service.js';
import {
  ExperimentFoundationRealProviderCommandV2Worker,
} from './experiment-foundation-real-provider-command-v2-worker.js';
import {
  ExperimentFoundationScientificSourcePreparationServiceV1,
} from './experiment-foundation-scientific-source-v1-service.js';
import { InMemoryExperimentFoundationExecutionAuthorizationV2Repository } from '../repositories/in-memory-experiment-foundation-execution-authorization-v2-repository.js';
import { InMemoryExperimentFoundationExecutionV2Repository } from '../repositories/in-memory-experiment-foundation-execution-v2-repository.js';
import {
  createLocalProcessPriceSourceV1,
} from './experiment-foundation-local-process-composition-v1.js';
import {
  preparationSemanticPlan,
  preparationTemplateHash,
} from './experiment-preparation-template.js';
import { computeExpectedCp1InputManifest } from './paper-implementation-audit-checkpoint-service.js';
import { InMemoryExperimentFoundationV2Repository } from '../repositories/in-memory-experiment-foundation-v2-repository.js';
import { InMemoryExperimentFoundationExecutionBundleV2Repository } from '../repositories/in-memory-experiment-foundation-execution-bundle-v2-repository.js';
import { ExperimentFoundationV2Service } from './experiment-foundation-v2-service.js';
import { ExperimentFoundationExecutionBundleV2Service } from './experiment-foundation-execution-bundle-v2-service.js';
import { ExperimentPreparationMaterializer } from './experiment-preparation-materializer.js';

function createTempLocalWorkspace(scriptBody: string) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'ef-local-process-test-'));
  const workspaceRoot = path.join(root, 'workspace');
  const runsRoot = path.join(root, 'runs');
  const codeDir = path.join(workspaceRoot, 'workloads/sample/code');
  const inputDir = path.join(workspaceRoot, 'workloads/sample/data');
  mkdirSync(codeDir, { recursive: true });
  mkdirSync(inputDir, { recursive: true });
  mkdirSync(runsRoot, { recursive: true });
  writeFileSync(path.join(codeDir, 'entrypoint.py'), scriptBody, 'utf8');
  writeFileSync(path.join(inputDir, 'corpus.json'), JSON.stringify({ docs: 3 }), 'utf8');
  return { root, workspaceRoot, runsRoot, codeDir, inputDir };
}

function createLocalFixture(
  dirs: ReturnType<typeof createTempLocalWorkspace>,
  options: { entrypoint?: string; args?: string[] } = {},
) {
  const legacy = createRealProviderV2TestFixture();
  const codeDigest = computeLocalArtifactDigestV1(dirs.codeDir);
  const inputDigest = computeLocalArtifactDigestV1(dirs.inputDir);
  const codePin = { relative_path: 'workloads/sample/code', content_digest: codeDigest };
  const inputPin = { relative_path: 'workloads/sample/data', content_digest: inputDigest };
  const entrypoint = options.entrypoint ?? 'python3';
  const args = options.args ?? ['entrypoint.py'];
  const content: ExperimentFoundationExecutionBundleContentV4 = {
    execution_bundle_schema_version: 'v4',
    code_artifact: {
      ...codePin,
      pin_digest: serverHashExperimentFoundationLocalArtifactPinV1(codePin),
    },
    inputs: [{
      ...inputPin,
      pin_digest: serverHashExperimentFoundationLocalArtifactPinV1(inputPin),
      ordinal: 1,
      dataset_revision: {
        asset_type: 'Dataset',
        logical_id: 'dataset-1',
        revision_id: 'dataset-revision-1',
        revision_sequence: 1,
        content_hash: `sha256:${'4'.repeat(64)}`,
      },
    }],
    container_image: { runtime_kind: 'local_python_venv', python_version: '3.12' },
    permitted_scope: 'local_process_diagnostic',
    entrypoint,
    arguments: args,
    dependency_lock_digest: `sha256:${'6'.repeat(64)}`,
    output_contract: legacy.bundle.revision_content.output_contract,
  };
  const bundle = {
    ...legacy.bundle,
    schema_version: 'v4' as const,
    revision_content: content,
    content_hash: serverHashExperimentFoundationExecutionBundleRevisionV2(content),
  };
  const cells = legacy.prerequisite.cells.map((cell) => ({
    ...cell,
    task_spec: {
      ...cell.task_spec,
      execution_bundle: {
        ...cell.task_spec.execution_bundle,
        content_hash: bundle.content_hash,
      },
      command_snapshot: {
        command: entrypoint,
        arguments: [...args, `--cell-key=${cell.run_cell.cell_key}`],
      },
      resource_snapshot: {
        ...cell.task_spec.resource_snapshot,
        execution_flavor: 'local-cpu',
      },
      retry_snapshot: {
        ...cell.task_spec.retry_snapshot,
        timeout_seconds: 120,
      },
    },
  }));
  const prerequisite = { ...legacy.prerequisite, cells };
  const profile: LocalProcessRealProviderProfileV1 = {
    schema_version: 'LocalProcessRealProviderProfile@v1',
    provider: 'local_process',
    namespace: 'local-workstation',
    flavor: 'local-cpu',
    timeout_seconds: 120,
    workspace_root: dirs.workspaceRoot,
    runs_root: dirs.runsRoot,
    python_executable: 'python3',
  };
  return { bundle, prerequisite, profile };
}

test('computeLocalChecksumManifestV1 is deterministic and rejects path/symlink escapes', () => {
  const dirs = createTempLocalWorkspace('print("ok")\n');
  try {
    mkdirSync(path.join(dirs.codeDir, '__pycache__'), { recursive: true });
    writeFileSync(path.join(dirs.codeDir, '__pycache__/ignored.pyc'), 'junk');
    writeFileSync(path.join(dirs.codeDir, '.DS_Store'), 'junk');
    const first = computeLocalChecksumManifestV1(dirs.codeDir);
    assert.equal(first.entries.length, 1);
    assert.equal(first.entries[0]!.path, 'entrypoint.py');
    assert.equal(computeLocalArtifactDigestV1(dirs.codeDir), `sha256:${first.aggregate_checksum}`);

    assert.throws(
      () => resolveLocalWorkspacePathV1(dirs.workspaceRoot, '../runs'),
      (error: unknown) => error instanceof ExperimentFoundationLocalProcessErrorV1
        && error.reasonCode === 'REAL_PROVIDER_PAYLOAD_INVALID',
    );

    const outside = path.join(dirs.root, 'outside.txt');
    writeFileSync(outside, 'secret', 'utf8');
    symlinkSync(outside, path.join(dirs.codeDir, 'escape.txt'));
    assert.throws(
      () => computeLocalArtifactDigestV1(dirs.codeDir),
      (error: unknown) => error instanceof ExperimentFoundationLocalProcessErrorV1
        && error.reasonCode === 'REAL_PROVIDER_PAYLOAD_CONFLICT',
    );
  } finally {
    rmSync(dirs.root, { recursive: true, force: true });
  }
});

test('local_process authorization admits zero-USD reservations while hf_jobs keeps positive spend floor', () => {
  const now = '2026-12-04T00:00:00.000Z';
  const localAuth: ExperimentFoundationExecutionAuthorizationV2 = {
    authorization_id: 'auth-local-1',
    provider: 'local_process',
    provider_namespace: 'local-workstation',
    implementation_project_id: 'project-1',
    spend_ceiling_micro_usd: 0,
    allowed_flavors: ['local-cpu'],
    max_concurrency: 4,
    max_timeout_seconds: 3600,
    expires_at: '2026-12-05T00:00:00.000Z',
    issued_at: now,
    revoked_at: null,
    revocation_reason: null,
    state_version: 1,
  };
  const admitted = evaluateExecutionAuthorizationAdmissionV2({
    authorization: localAuth,
    usage: { committed_micro_usd: 0, remaining_micro_usd: 0, active_reservation_count: 0 },
    request: { flavor: 'local-cpu', unit_cost_micro_usd_per_minute: 0, timeout_seconds: 600 },
    now,
  });
  assert.deepEqual(admitted, { admitted: true, reserved_micro_usd: 0 });

  assert.throws(() => evaluateExecutionAuthorizationAdmissionV2({
    authorization: { ...localAuth, provider: 'hf_jobs', allowed_flavors: ['cpu-basic'] },
    usage: { committed_micro_usd: 0, remaining_micro_usd: 0, active_reservation_count: 0 },
    request: { flavor: 'cpu-basic', unit_cost_micro_usd_per_minute: 0, timeout_seconds: 600 },
    now,
  }), RangeError);
});

test('local_process transport enforces tamper check, secret stripping, full submit->reconcile->collect, and cancel', async () => {
  const script = `import json, os, pathlib, sys
binding = json.loads(os.environ['EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON'])
assert 'HF_TOKEN' not in os.environ, 'secret leaked'
assert 'DATABASE_URL' not in os.environ, 'db url leaked'
out_dir = pathlib.Path(os.environ['EXPERIMENT_FOUNDATION_OUTPUT_DIR'])
out_dir.mkdir(parents=True, exist_ok=True)
envelope = {
  'result_envelope_schema': binding['result_envelope_schema'],
  'run_id': binding['run_id'],
  'run_manifest_hash': binding['run_manifest_hash'],
  'run_cell_id': binding['run_cell_id'],
  'cell_key': binding['cell_key'],
  'training_task_spec_id': binding['training_task_spec_id'],
  'training_task_spec_hash': binding['training_task_spec_hash'],
  'execution_bundle_revision_id': binding['execution_bundle_revision_id'],
  'execution_bundle_revision_hash': binding['execution_bundle_revision_hash'],
  'parser_profile_version': binding['parser_profile_version'],
  'parser_profile_hash': binding['parser_profile_hash'],
  'outputs': {'exact_match_ppm': 925000},
}
(out_dir / 'result.json').write_text(json.dumps(envelope, sort_keys=True, separators=(',', ':')), encoding='utf-8')
`;
  const dirs = createTempLocalWorkspace(script);
  const originalHfToken = process.env.HF_TOKEN;
  const originalDbUrl = process.env.DATABASE_URL;
  process.env.HF_TOKEN = 'hf_should_never_leak';
  process.env.DATABASE_URL = 'postgresql://should-never-leak';
  try {
    const fixture = createLocalFixture(dirs);
    const payloadService = new ExperimentFoundationLocalProcessPayloadV1Service();
    const cell = fixture.prerequisite.cells[0]!;
    const materialized = payloadService.materialize({
      run: fixture.prerequisite.run,
      run_cell: cell.run_cell,
      task_spec: cell.task_spec,
      execution_bundle_revision: fixture.bundle,
      provider_idempotency_key: 'attempt-local-1:submit:1',
    }, fixture.profile);

    // 1. Tamper detection before spawn
    const transport = new ExperimentFoundationLocalProcessTransportV1();
    writeFileSync(path.join(dirs.inputDir, 'corpus.json'), JSON.stringify({ docs: 999 }), 'utf8');
    await assert.rejects(
      transport.submit({
        materialized,
        task_spec: cell.task_spec,
        provider_idempotency_key: 'attempt-local-1:submit:1',
        create_permitted: true,
        external_job_ref: null,
      }),
      (error: unknown) => error instanceof ExperimentFoundationLocalProcessErrorV1
        && error.reasonCode === 'REAL_PROVIDER_PAYLOAD_CONFLICT',
    );
    // Restore original input content
    writeFileSync(path.join(dirs.inputDir, 'corpus.json'), JSON.stringify({ docs: 3 }), 'utf8');

    // 2. One-create fence
    await assert.rejects(
      transport.submit({
        materialized,
        task_spec: cell.task_spec,
        provider_idempotency_key: 'attempt-local-1:submit:1',
        create_permitted: false,
        external_job_ref: null,
      }),
      (error: unknown) => error instanceof ExperimentFoundationLocalProcessErrorV1
        && error.reasonCode === 'REAL_PROVIDER_RECOVERY_NOT_FOUND',
    );

    // 3. Real submit -> reconcile -> collect
    const submitted = await transport.submit({
      materialized,
      task_spec: cell.task_spec,
      provider_idempotency_key: 'attempt-local-1:submit:1',
      create_permitted: true,
      external_job_ref: null,
    });
    assert.equal(submitted.external_job_ref.ref_type, 'local_process_job');

    let reconciled = submitted;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      reconciled = await transport.reconcile({
        materialized,
        task_spec: cell.task_spec,
        provider_idempotency_key: 'attempt-local-1:submit:1',
        create_permitted: false,
        external_job_ref: submitted.external_job_ref,
      });
      if (reconciled.normalized_state === 'succeeded') break;
      await new Promise((resolve) => { setTimeout(resolve, 50); });
    }
    assert.equal(reconciled.normalized_state, 'succeeded');

    const collected = await transport.collect({
      materialized,
      task_spec: cell.task_spec,
      provider_idempotency_key: 'attempt-local-1:submit:1',
      create_permitted: false,
      external_job_ref: submitted.external_job_ref,
    });
    assert.equal(collected.outcome.provider_stage, 'COMPLETED');
    assert.equal(collected.validated_result.handoff_schema_version, 'ExperimentFoundationValidatedProviderResultEnvelope@v1');

    // 4. Full Intake + Worker drain roundtrip over in-memory repositories
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 86_400_000).toISOString();
    const authRepo = new InMemoryExperimentFoundationExecutionAuthorizationV2Repository();
    await authRepo.issue({
      business_idempotency_key: 'local-auth-1',
      implementation_project_id: fixture.prerequisite.implementation_project_id,
      provider: 'local_process',
      provider_namespace: 'local-workstation',
      spend_ceiling_micro_usd: 0,
      allowed_flavors: ['local-cpu'],
      max_concurrency: 4,
      max_timeout_seconds: 600,
      expires_at: expiresAt,
    }, now);
    const execRepo = new InMemoryExperimentFoundationExecutionV2Repository({
      authorizationRepository: authRepo,
      realProviderPrerequisites: [fixture.prerequisite],
    });
    const bundleResolver = {
      resolveActiveReadyExact: async () => ({ revision: fixture.bundle }),
    };
    const localTransport = new ExperimentFoundationLocalProcessTransportV1();
    const localProfileResolver = async () => fixture.profile;
    const intake = new ExperimentFoundationRealProviderIntakeV2Service({
      repository: execRepo,
      authorizationRepository: authRepo,
      cycleClosureLookup: { isCycleClosed: async () => false },
      executionBundleResolver: bundleResolver,
      priceSource: async () => null,
      profileResolver: async () => { throw new Error('HF should not be called for v4 bundle'); },
      intakeEnabled: () => true,
      controlEnabled: () => true,
      localProcess: {
        enabled: () => true,
        profileResolver: localProfileResolver,
        priceSource: createLocalProcessPriceSourceV1(),
        payloadService,
      },
      now: () => now,
    });
    const inspection = await intake.inspectStart(fixture.prerequisite.run.run_id, { readOnly: true });
    assert.deepEqual(inspection, { available: true, reason_code: null });

    const started = await intake.startForApi(fixture.prerequisite.run.run_id, {
      business_idempotency_key: 'local-run-start-1',
    });
    assert.equal(started.execution_attempts.length, 2);
    assert.equal(started.provider_payloads[0]!.payload_schema, 'LocalProcessRunPayload@v1');

    const worker = new ExperimentFoundationRealProviderCommandV2Worker({
      repository: execRepo,
      authorizationRepository: authRepo,
      executionBundleResolver: bundleResolver,
      controlDrainEnabled: () => true,
      localProcess: {
        transport: localTransport,
        profileResolver: localProfileResolver,
        payloadService,
      },
      scientificSourcePreparationService: new ExperimentFoundationScientificSourcePreparationServiceV1({
        protocolResolver: async () => null,
      }),
    });

    for (let pass = 0; pass < 30; pass += 1) {
      await worker.drainUntilIdle({ max_passes: 10 });
      const attempts = await execRepo.listRunAttempts(fixture.prerequisite.run.run_id);
      if (attempts.every((a) => a.lifecycle_state === 'succeeded')) {
        const collections = await Promise.all(attempts.map((a) => execRepo.listAttemptCollections(a.id)));
        if (collections.every((list) => list.some((c) => c.collection_state === 'collected'))) break;
      }
      await new Promise((resolve) => { setTimeout(resolve, 60); });
    }
    const finalAttempts = await execRepo.listRunAttempts(fixture.prerequisite.run.run_id);
    assert.equal(finalAttempts.length, 2);
    for (const attempt of finalAttempts) {
      assert.equal(attempt.lifecycle_state, 'succeeded');
      assert.equal(attempt.external_job_ref_type, 'local_process_job');
      const cols = await execRepo.listAttemptCollections(attempt.id);
      assert.equal(cols[0]!.collection_state, 'collected');
    }
  } finally {
    if (originalHfToken === undefined) delete process.env.HF_TOKEN;
    else process.env.HF_TOKEN = originalHfToken;
    if (originalDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDbUrl;
    rmSync(dirs.root, { recursive: true, force: true });
  }
});

test('local_process transport cancel terminates a running child process', async () => {
  const dirs = createTempLocalWorkspace('import time\ntime.sleep(30)\n');
  try {
    const fixture = createLocalFixture(dirs);
    const payloadService = new ExperimentFoundationLocalProcessPayloadV1Service();
    const cell = fixture.prerequisite.cells[0]!;
    const materialized = payloadService.materialize({
      run: fixture.prerequisite.run,
      run_cell: cell.run_cell,
      task_spec: cell.task_spec,
      execution_bundle_revision: fixture.bundle,
      provider_idempotency_key: 'attempt-local-cancel:submit:1',
    }, fixture.profile);
    const transport = new ExperimentFoundationLocalProcessTransportV1();
    const submitted = await transport.submit({
      materialized,
      task_spec: cell.task_spec,
      provider_idempotency_key: 'attempt-local-cancel:submit:1',
      create_permitted: true,
      external_job_ref: null,
    });
    const canceled = await transport.cancel({
      materialized,
      task_spec: cell.task_spec,
      provider_idempotency_key: 'attempt-local-cancel:submit:1',
      create_permitted: false,
      external_job_ref: submitted.external_job_ref,
    });
    assert.equal(canceled.provider_stage, 'CANCELED');
    assert.equal(canceled.normalized_state, 'cancelled');
  } finally {
    rmSync(dirs.root, { recursive: true, force: true });
  }
});

test('paper1-clef-tar-order-preservation@v1 preparation template materializes valid v4 bundle and 4-cell WorkOrder', async () => {
  const repoRoot = path.resolve(import.meta.dirname, '../../../../');
  const codeDigest = computeLocalArtifactDigestV1(
    path.join(repoRoot, 'workloads/paper1-clef-tar-order-preservation/code'),
  );
  const corpusManifest = computeLocalChecksumManifestV1(
    path.join(repoRoot, 'workloads/paper1-clef-tar-order-preservation/data/corpus'),
  );
  const vocabManifest = computeLocalChecksumManifestV1(
    path.join(repoRoot, 'workloads/paper1-clef-tar-order-preservation/data/vocab'),
  );
  const templateHash = preparationTemplateHash('paper1-clef-tar-order-preservation@v1');
  assert.match(templateHash, /^sha256:[a-f0-9]{64}$/u);
  const design = {
    title: 'Paper 1 CLEF TAR',
    objective: 'Evaluate L2+L3 order-preserving fusion across 24 CLEF 2017 reviews.',
    scientific_intent: 'Compare single-vec additive, matched hard threshold, Follow_m-Max, and exact pushdown.',
  };
  const intent = {
    template_id: 'paper1-clef-tar-order-preservation@v1' as const,
    branch_key: 'paper1-clef-tar-main',
    source: {
      kind: 'human_authored' as const,
      design,
    },
    assertion_refs: [{ ref_type: 'motive_assertion', ref_id: 'assert-1' }],
    execution_intent: 'prepare_only' as const,
    materials: {
      code_relative_path: 'workloads/paper1-clef-tar-order-preservation/code',
      code_digest: codeDigest,
      corpus_relative_path: 'workloads/paper1-clef-tar-order-preservation/data/corpus',
      corpus_checksum_manifest: corpusManifest,
      vocab_relative_path: 'workloads/paper1-clef-tar-order-preservation/data/vocab',
      vocab_checksum_manifest: vocabManifest,
      python_version: '3.12',
      data_policy: {
        schema_version: 'v1' as const,
        policy_key: 'clef-tar-pubmed-terms',
        display_name: 'CLEF 2017 TAR + PubMed terms',
        license_expression: 'LicenseRef-CLEF-TAR-PubMed-Research',
        access_level: 'open' as const,
        source_terms_uri: 'https://github.com/CLEF-TAR/tar',
        redistribution_allowed: false,
        commercial_use_allowed: false,
        use_constraints: ['Academic research evaluation only.'],
      },
    },
    resources: { execution_flavor: 'local-cpu' as const, timeout_seconds: 1800 },
  };
  const plan = preparationSemanticPlan(intent, design);
  assert.equal(plan.graph.execution_bundle.execution_bundle_schema_version, 'v4');
  assert.equal(plan.graph.admission.exact_cells.length, 4);
  const assetRepo = new InMemoryExperimentFoundationV2Repository();
  const assets = new ExperimentFoundationV2Service(assetRepo);
  const bundles = new ExperimentFoundationExecutionBundleV2Service({
    repository: new InMemoryExperimentFoundationExecutionBundleV2Repository(),
  });
  const materializer = new ExperimentPreparationMaterializer({ assetRepository: assetRepo, assets, bundles });
  const materialized = await materializer.materialize(intent, design, 'paper1-unit-materialize', plan.hash, async () => {});
  assert.equal(materialized.request.exact_cells.length, 4);
  assert.match(materialized.resolved_materials_hash, /^sha256:[a-f0-9]{64}$/u);
});

test('paper1-clef-tar-order-preservation@v2 preparation template materializes valid v4 bundle and 5-cell WorkOrder', async () => {
  const repoRoot = path.resolve(import.meta.dirname, '../../../../');
  const codeDigest = computeLocalArtifactDigestV1(
    path.join(repoRoot, 'workloads/paper1-clef-tar-order-preservation/code-v2'),
  );
  const corpusManifest = computeLocalChecksumManifestV1(
    path.join(repoRoot, 'workloads/paper1-clef-tar-order-preservation/data/corpus'),
  );
  const vocabManifest = computeLocalChecksumManifestV1(
    path.join(repoRoot, 'workloads/paper1-clef-tar-order-preservation/data/vocab-v2'),
  );
  const templateHash = preparationTemplateHash('paper1-clef-tar-order-preservation@v2');
  assert.match(templateHash, /^sha256:[a-f0-9]{64}$/u);
  const design = {
    title: 'Paper 1 CLEF TAR Audited v2',
    objective: 'Evaluate 5-cell order-preserving fusion across 24 CP-1 audited reviews and 3 frozen encoders.',
    scientific_intent: 'Compare additive, hard-threshold, uncapped Follow_m-Max, plateau-capped Follow_m-Max, and exact pushdown.',
  };
  const intent = {
    template_id: 'paper1-clef-tar-order-preservation@v2' as const,
    branch_key: 'paper1-clef-tar-audited-v2',
    source: {
      kind: 'human_authored' as const,
      design,
    },
    assertion_refs: [{ ref_type: 'motive_assertion', ref_id: 'assert-1' }],
    execution_intent: 'prepare_only' as const,
    materials: {
      code_relative_path: 'workloads/paper1-clef-tar-order-preservation/code-v2',
      code_digest: codeDigest,
      corpus_relative_path: 'workloads/paper1-clef-tar-order-preservation/data/corpus',
      corpus_checksum_manifest: corpusManifest,
      vocab_relative_path: 'workloads/paper1-clef-tar-order-preservation/data/vocab-v2',
      vocab_checksum_manifest: vocabManifest,
      python_version: '3.12',
      data_policy: {
        schema_version: 'v1' as const,
        policy_key: 'clef-tar-pubmed-terms',
        display_name: 'CLEF 2017 TAR + PubMed terms',
        license_expression: 'LicenseRef-CLEF-TAR-PubMed-Research',
        access_level: 'open' as const,
        source_terms_uri: 'https://github.com/CLEF-TAR/tar',
        redistribution_allowed: false,
        commercial_use_allowed: false,
        use_constraints: ['Academic research evaluation only.'],
      },
    },
    resources: { execution_flavor: 'local-cpu' as const, timeout_seconds: 1800 },
  };
  const plan = preparationSemanticPlan(intent, design);
  assert.equal(plan.graph.execution_bundle.execution_bundle_schema_version, 'v4');
  assert.equal(plan.graph.admission.exact_cells.length, 5);
  const assetRepo = new InMemoryExperimentFoundationV2Repository();
  const assets = new ExperimentFoundationV2Service(assetRepo);
  const bundles = new ExperimentFoundationExecutionBundleV2Service({
    repository: new InMemoryExperimentFoundationExecutionBundleV2Repository(),
  });
  const materializer = new ExperimentPreparationMaterializer({ assetRepository: assetRepo, assets, bundles });
  const materialized = await materializer.materialize(intent, design, 'paper1-v2-unit-materialize', plan.hash, async () => {});
  assert.equal(materialized.request.exact_cells.length, 5);
  assert.match(materialized.resolved_materials_hash, /^sha256:[a-f0-9]{64}$/u);
});

test('wing2-pmc-gate1ab@v1 preparation template materializes valid v4 bundle, 3-cell WorkOrder, and CP-1 manifest', async () => {
  const repoRoot = path.resolve(import.meta.dirname, '../../../../');
  const codeDigest = computeLocalArtifactDigestV1(
    path.join(repoRoot, 'workloads/wing2-pmc-gate1ab/code'),
  );
  // Use committed authority files as deterministic checksum fixtures so CI stays independent of gitignored data/.
  const corpusManifest = computeLocalChecksumManifestV1(
    path.join(repoRoot, 'workloads/wing2-pmc-gate1ab/authority/datasets.json'),
  );
  const vocabManifest = computeLocalChecksumManifestV1(
    path.join(repoRoot, 'workloads/wing2-pmc-gate1ab/authority/protocol.json'),
  );
  const templateHash = preparationTemplateHash('wing2-pmc-gate1ab@v1');
  assert.match(templateHash, /^sha256:[a-f0-9]{64}$/u);
  const design = {
    title: 'Wing 2 PMC Gate 1A/1B D50 Calibration',
    objective: 'Evaluate Gate 1A prevalence, Gate 1B 3-arm paired frontier follow, and r=0..6 reread budget sweeps.',
    scientific_intent: 'Compare Arm 1 frontier follow vs Arm 3 single-step rewrite (primary Delta_deploy) and Arm 2 mismatched donor (secondary Delta_mech).',
  };
  const intent = {
    template_id: 'wing2-pmc-gate1ab@v1' as const,
    branch_key: 'wing2-pmc-gate1ab-dev50',
    source: {
      kind: 'human_authored' as const,
      design,
    },
    assertion_refs: [{ ref_type: 'motive_assertion', ref_id: 'assert-wing2-1' }],
    execution_intent: 'prepare_only' as const,
    materials: {
      code_relative_path: 'workloads/wing2-pmc-gate1ab/code',
      code_digest: codeDigest,
      corpus_relative_path: 'workloads/wing2-pmc-gate1ab/authority/datasets.json',
      corpus_checksum_manifest: corpusManifest,
      vocab_relative_path: 'workloads/wing2-pmc-gate1ab/authority/protocol.json',
      vocab_checksum_manifest: vocabManifest,
      python_version: '3.12',
      data_policy: {
        schema_version: 'v1' as const,
        policy_key: 'wing2-pmc-ccby-terms',
        display_name: 'NCBI PMC Open Access strict CC-BY 4.0',
        license_expression: 'CC-BY-4.0',
        access_level: 'open' as const,
        source_terms_uri: 'https://pmc.ncbi.nlm.nih.gov/tools/openftlist/',
        redistribution_allowed: true,
        commercial_use_allowed: true,
        use_constraints: ['Verified CC-BY 4.0 PMC XML only; zero external LLM API spend.'],
      },
    },
    resources: { execution_flavor: 'local-mps' as const, timeout_seconds: 3600 },
  };
  const cp1Expected = computeExpectedCp1InputManifest(intent);
  assert.match(cp1Expected.expected_manifest_digest, /^sha256:[a-f0-9]{64}$/u);
  assert.equal(cp1Expected.required_check_codes.length, 4);
  assert.equal(cp1Expected.required_component_digests.corpus_manifest, `sha256:${corpusManifest.aggregate_checksum}`);
  assert.equal(cp1Expected.required_component_digests.vocab_manifest, `sha256:${vocabManifest.aggregate_checksum}`);

  const plan = preparationSemanticPlan(intent, design);
  assert.equal(plan.graph.execution_bundle.execution_bundle_schema_version, 'v4');
  assert.equal(plan.graph.admission.exact_cells.length, 3);
  assert.deepEqual(
    plan.graph.admission.exact_cells.map((c: { cell_key: string }) => c.cell_key),
    ['arm1-frontier-follow', 'arm2-mismatched-donor', 'arm3-single-step-rewrite'],
  );
  const assetRepo = new InMemoryExperimentFoundationV2Repository();
  const assets = new ExperimentFoundationV2Service(assetRepo);
  const bundles = new ExperimentFoundationExecutionBundleV2Service({
    repository: new InMemoryExperimentFoundationExecutionBundleV2Repository(),
  });
  const materializer = new ExperimentPreparationMaterializer({ assetRepository: assetRepo, assets, bundles });
  const materialized = await materializer.materialize(intent, design, 'wing2-unit-materialize', plan.hash, async () => {});
  assert.equal(materialized.request.exact_cells.length, 3);
  assert.match(materialized.resolved_materials_hash, /^sha256:[a-f0-9]{64}$/u);
});

test('local_process transport recovers COMPLETED after parent loss via surviving exit.json and fails closed on invalid result', async () => {
  const script = `import json, os, pathlib
binding = json.loads(os.environ['EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON'])
out_dir = pathlib.Path(os.environ['EXPERIMENT_FOUNDATION_OUTPUT_DIR'])
out_dir.mkdir(parents=True, exist_ok=True)
envelope = {
  'result_envelope_schema': binding['result_envelope_schema'],
  'run_id': binding['run_id'],
  'run_manifest_hash': binding['run_manifest_hash'],
  'run_cell_id': binding['run_cell_id'],
  'cell_key': binding['cell_key'],
  'training_task_spec_id': binding['training_task_spec_id'],
  'training_task_spec_hash': binding['training_task_spec_hash'],
  'execution_bundle_revision_id': binding['execution_bundle_revision_id'],
  'execution_bundle_revision_hash': binding['execution_bundle_revision_hash'],
  'parser_profile_version': binding['parser_profile_version'],
  'parser_profile_hash': binding['parser_profile_hash'],
  'outputs': {'delta_hat': 0.00001},
}
(out_dir / 'result.json').write_text(json.dumps(envelope, sort_keys=True, separators=(',', ':')).replace('1e-05', '0.00001'), encoding='utf-8')
`;
  const dirs = createTempLocalWorkspace(script);
  try {
    const fixture = createLocalFixture(dirs);
    const payloadService = new ExperimentFoundationLocalProcessPayloadV1Service();
    const cell = fixture.prerequisite.cells[0]!;
    const materialized = payloadService.materialize({
      run: fixture.prerequisite.run,
      run_cell: cell.run_cell,
      task_spec: cell.task_spec,
      execution_bundle_revision: fixture.bundle,
      provider_idempotency_key: 'attempt-parent-loss:submit:1',
    }, fixture.profile);

    const transport1 = new ExperimentFoundationLocalProcessTransportV1();
    const submitted = await transport1.submit({
      materialized,
      task_spec: cell.task_spec,
      provider_idempotency_key: 'attempt-parent-loss:submit:1',
      create_permitted: true,
      external_job_ref: null,
    });
    const attemptDir = path.join(dirs.runsRoot, 'attempts', materialized.deterministic_label_value);
    const exitFile = path.join(attemptDir, 'exit.json');
    const stateFile = path.join(attemptDir, 'state.json');

    // Wait for detached supervisor to finish and write exit.json
    const deadline = Date.now() + 8_000;
    while (!existsSync(exitFile) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.equal(existsSync(exitFile), true, 'surviving supervisor must write exit.json');
    await new Promise((r) => setTimeout(r, 120));

    // Simulate parent exit before Node exit callback ran by resetting state.json to stale RUNNING
    const rawState = JSON.parse(readFileSync(stateFile, 'utf8')) as Record<string, unknown>;
    rawState.stage = 'RUNNING';
    rawState.finished_at = null;
    rawState.exit_code = null;
    rawState.signal = null;
    writeFileSync(stateFile, `${JSON.stringify(rawState, null, 2)}\n`, 'utf8');

    // Brand-new transport instance (simulating backend restart) reconciles via exit.json + result.json validation
    const transport2 = new ExperimentFoundationLocalProcessTransportV1();
    const reconciled = await transport2.reconcile({
      materialized,
      task_spec: cell.task_spec,
      provider_idempotency_key: 'attempt-parent-loss:submit:1',
      create_permitted: false,
      external_job_ref: submitted.external_job_ref,
    });
    assert.equal(reconciled.provider_stage, 'COMPLETED');
    assert.equal(reconciled.normalized_state, 'succeeded');

    const collected = await transport2.collect({
      materialized,
      task_spec: cell.task_spec,
      provider_idempotency_key: 'attempt-parent-loss:submit:1',
      create_permitted: false,
      external_job_ref: submitted.external_job_ref,
    });
    assert.equal(collected.outcome.provider_stage, 'COMPLETED');

    // Negative check: stale RUNNING with exit_code=0 receipt but missing result.json must fail closed to ERROR
    unlinkSync(path.join(materialized.run_request.output_dir, 'result.json'));
    writeFileSync(stateFile, `${JSON.stringify(rawState, null, 2)}\n`, 'utf8');
    const transport3 = new ExperimentFoundationLocalProcessTransportV1();
    const failedClosed = await transport3.reconcile({
      materialized,
      task_spec: cell.task_spec,
      provider_idempotency_key: 'attempt-parent-loss:submit:1',
      create_permitted: false,
      external_job_ref: submitted.external_job_ref,
    });
    assert.equal(failedClosed.provider_stage, 'ERROR');
    assert.equal(failedClosed.normalized_state, 'failed');
  } finally {
    rmSync(dirs.root, { recursive: true, force: true });
  }
});

test('wing2 entrypoint Python canonical_json matches TypeScript canonicalizeExperimentV2Json on float vectors', () => {
  const repoRoot = path.resolve(import.meta.dirname, '../../../../');
  const codeDir = path.join(repoRoot, 'workloads/wing2-pmc-gate1ab/code');
  const vector = {
    z_small_fixed: 0.00001,
    a_neg_small: -0.00001,
    b_threshold_fixed: 0.000001,
    c_threshold_exp: 1e-7,
    d_mid_small: 0.0000123456,
    e_zero: 0,
    f_one: 1,
    g_large_fixed: 1e20,
    h_large_exp: 1e21,
    i_nested: [0.1, -0.000005, 0.30000000000000004, true, false, null, '中文 Δ_deploy'],
    '\uE000': 'pua_bmp_after_surrogate_in_utf16',
    '\u{10000}': 'astral_surrogate_before_e000_in_utf16',
    '\uFFFD': 'replacement_char_last',
  };
  const tsCanonical = canonicalizeExperimentV2Json(vector);
  const pyOut = execFileSync(
    'python3',
    [
      '-c',
      [
        'import json, pathlib, sys',
        `src = (pathlib.Path(${JSON.stringify(codeDir)}) / 'entrypoint.py').read_text(encoding='utf-8')`,
        'ns = {}',
        'exec("from decimal import Decimal\\nimport json, math\\nfrom typing import Any\\n" + src[src.index("def format_ecmascript_number"):src.index("def sha256_bytes")], ns)',
        'vec = json.loads(sys.argv[1])',
        'print(ns["canonical_json"](vec), end="")',
        'try:',
        '    ns["canonical_json"]({"unsafe": 9007199254740993})',
        '    raise SystemExit("unsafe_int_not_rejected")',
        'except ValueError:',
        '    pass',
      ].join('\n'),
      JSON.stringify(vector),
    ],
    { encoding: 'utf8' },
  );
  assert.equal(pyOut, tsCanonical);
  assert.equal(tsCanonical.includes('1e-05'), false);
  assert.equal(tsCanonical.includes('0.00001'), true);
  assert.ok(
    tsCanonical.indexOf('"\u{10000}"') < tsCanonical.indexOf('"\uE000"'),
    'UTF-16 code unit ordering must place U+10000 (surrogate 0xD800) before U+E000',
  );
});
