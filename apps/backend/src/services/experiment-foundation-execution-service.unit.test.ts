import assert from 'node:assert/strict';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { afterEach } from 'node:test';
import type {
  DataPolicy,
  ExperimentFoundationExternalLockRef,
  ExperimentFoundationRef,
  MetricDefinition,
  RunRecipe,
  SubmitExternalTrainingJobRequest,
  TrainingTaskMaterializationResult,
  TrainingTaskSpec,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-contracts';
import { AppError } from '../errors/app-error.js';
import { InMemoryExperimentFoundationExecutionRepository } from '../repositories/in-memory-experiment-foundation-execution-repository.js';
import { InMemoryExperimentFoundationRepository } from '../repositories/in-memory-experiment-foundation-repository.js';
import { ExperimentFoundationExecutionService } from './experiment-foundation-execution-service.js';
import { ExperimentFoundationService } from './experiment-foundation-service.js';

const timestamp = '2026-05-18T00:00:00.000Z';
const temporaryExecutionRoots = new Set<string>();

class CountingExperimentFoundationExecutionRepository extends InMemoryExperimentFoundationExecutionRepository {
  findByIdCalls = 0;

  override async findExternalTrainingJobById(externalJobId: string) {
    this.findByIdCalls += 1;
    return super.findExternalTrainingJobById(externalJobId);
  }
}

afterEach(async () => {
  await Promise.all(
    [...temporaryExecutionRoots].map((root) => rm(root, { recursive: true, force: true })),
  );
  temporaryExecutionRoots.clear();
});

function sourceRef(refType: string, refId: string): ExperimentFoundationRef {
  return { ref_type: refType, ref_id: refId };
}

function asPayload(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>;
}

function externalLockRef(refKind: ExperimentFoundationExternalLockRef['ref_kind']): ExperimentFoundationExternalLockRef {
  return {
    ref_kind: refKind,
    ref: sourceRef(refKind, `${refKind}_001`),
    ref_hash: `sha256:${refKind}`,
  };
}

function runRecipePayload(profileKind: RunRecipe['execution_profile']['profile_kind'] = 'standard_training'): RunRecipe {
  const readinessSnapshot = {
    readiness_report_id: 'readiness_report_001',
    readiness_report_hash: 'sha256:readiness-report',
    status: 'passed' as const,
    checked_at: timestamp,
    source_refs: [sourceRef('system_check', 'readiness')],
    blockers: [],
  };
  const fineTuningRefs = [
    externalLockRef('base_model'),
    externalLockRef('fine_tuning_dataset'),
    externalLockRef('fine_tuning_strategy'),
    externalLockRef('prompt_template'),
    externalLockRef('context_policy'),
  ];
  return {
    run_recipe_id: 'run_recipe_001',
    recipe_draft_id: 'recipe_draft_001',
    version_lock: {
      version_lock_id: 'version_lock_001',
      dataset_version_lock: {
        dataset_asset_id: 'dataset_asset_001',
        dataset_version_id: 'dataset_version_001',
        checksum_manifest_hash: 'sha256:checksum-manifest',
        split_protocol_hash: 'sha256:split-protocol',
        data_policy_id: 'data_policy_001',
        data_policy_hash: 'sha256:data-policy',
        locked_at: timestamp,
        source_refs: [sourceRef('dataset_version', 'dataset_version_001')],
      },
      evaluation_protocol_lock: {
        evaluation_protocol_id: 'evaluation_protocol_001',
        benchmark_asset_id: 'benchmark_asset_001',
        protocol_version: 'v1',
        protocol_hash: 'sha256:evaluation-protocol',
        metric_definition_refs: [sourceRef('metric_definition', 'metric_adapter_success')],
        locked_at: timestamp,
        source_refs: [sourceRef('evaluation_protocol', 'evaluation_protocol_001')],
      },
      baseline_implementation_locks: [{
        baseline_asset_id: 'baseline_asset_001',
        baseline_implementation_version_id: 'baseline_impl_001',
        version_label: 'v1',
        implementation_hash: 'sha256:baseline-implementation',
        code_ref: sourceRef('code', 'baseline_repo'),
        commit_hash: 'abc123',
        runtime_ref: sourceRef('runtime', 'node'),
        runtime_hash: 'sha256:runtime',
        entrypoint: 'baseline.js',
        locked_at: timestamp,
        source_refs: [],
      }],
      method_component_locks: [{
        method_recipe_component_id: 'method_component_001',
        component_kind: 'training_strategy',
        version_label: 'v1',
        component_hash: 'sha256:method-component',
        locked_at: timestamp,
        source_refs: [],
      }],
      external_lock_refs: profileKind === 'llm_fine_tuning' ? fineTuningRefs : [],
      readiness_snapshot: readinessSnapshot,
      version_lock_hash: 'sha256:version-lock',
      locked_at: timestamp,
      source_refs: [],
    },
    version_lock_hash: 'sha256:version-lock',
    resolved_params: { epochs: 1 },
    execution_profile: profileKind === 'llm_fine_tuning'
      ? {
          profile_kind: 'llm_fine_tuning',
          capability_requirements: ['fine_tuning'],
          resource_classes: ['cpu'],
          supports_distributed: false,
          long_running: false,
          fine_tuning_external_lock_refs: fineTuningRefs,
        }
      : {
          profile_kind: profileKind,
          capability_requirements: ['local_execution'],
          resource_classes: ['cpu'],
          supports_distributed: false,
          long_running: false,
        },
    config_snapshot: { epochs: 1 },
    config_snapshot_hash: 'sha256:config-snapshot',
    readiness_snapshot: readinessSnapshot,
    run_recipe_hash: 'sha256:run-recipe',
    locked_at: timestamp,
    source_refs: [sourceRef('recipe_draft', 'recipe_draft_001')],
    traceability_refs: [sourceRef('version_lock', 'version_lock_001')],
  };
}

function trainingTaskSpecPayload(
  overrides: Partial<TrainingTaskSpec> = {},
): TrainingTaskSpec {
  const profileKind = overrides.profile_kind ?? 'standard_training';
  const selectedPlatform = overrides.selected_platform ?? {
    platform_id: 'local_script_default',
    platform_kind: 'local_script',
    adapter_kind: 'local_script',
    adapter_version: 'test-local-v1',
    capability_refs: [sourceRef('capability', 'local_script')],
  } as const;
  return {
    training_task_spec_id: 'training_task_spec_001',
    materialization_request_id: 'materialization_request_001',
    run_recipe_id: 'run_recipe_001',
    run_recipe_hash: 'sha256:run-recipe',
    version_lock_hash: 'sha256:version-lock',
    profile_kind: profileKind,
    selected_platform: selectedPlatform,
    runtime_ref: sourceRef('runtime', 'node'),
    runtime_hash: 'sha256:runtime',
    command: process.execPath,
    args: ['-e', 'console.log("experiment-foundation-ok")'],
    env_refs: [],
    input_refs: [],
    output_contract: { working_directory: path.join(tmpdir(), 'experiment-foundation-test-output') },
    resource_request: { cpu: 1 },
    timeout_seconds: 10,
    retry_policy: { max_retries: 0 },
    auth_ref_names: [],
    config_snapshot_hash: 'sha256:config-snapshot',
    created_at: timestamp,
    source_refs: [sourceRef('materialize_training_task_spec_request', 'materialization_request_001')],
    traceability_refs: [sourceRef('run_recipe', 'run_recipe_001')],
    ...overrides,
  };
}

function materializationResultPayload(): TrainingTaskMaterializationResult {
  return {
    materialization_result_id: 'materialization_result_001',
    materialization_request_id: 'materialization_request_001',
    status: 'materialized',
    training_task_spec_ref: sourceRef('training_task_spec', 'training_task_spec_001'),
    training_task_spec_hash: 'sha256:training-task-spec',
    adapter_metadata_ref: {
      adapter_metadata_ref_id: 'adapter_metadata_ref_materialization',
      adapter_kind: 'local_script',
      adapter_version: 'test-local-v1',
      metadata_storage_ref: sourceRef('local_metadata_artifact', 'materialization_metadata'),
      metadata_hash: 'sha256:adapter-metadata',
      schema_version: 'experiment-foundation-adapter-metadata-v1',
      created_at: timestamp,
      source_refs: [],
    },
    adapter_metadata_hash: 'sha256:adapter-metadata',
    materialization_hash: 'sha256:materialization',
    idempotency_key: 'materialization-key-001',
    blockers: [],
    warnings: [],
    traceability_refs: [sourceRef('training_task_spec', 'training_task_spec_001')],
    event_refs: [],
    created_at: timestamp,
  };
}

function dataPolicyPayload(overrides: Partial<DataPolicy> = {}): DataPolicy {
  return {
    data_policy_id: 'data_policy_001',
    license: 'CC BY-SA 4.0',
    access_level: 'open',
    privacy_level: 'public',
    allowed_use_cases: ['benchmarking'],
    mirror_policy: 'allowed',
    approval_refs: [],
    policy_hash: 'sha256:data-policy',
    retention_notes: null,
    created_at: timestamp,
    ...overrides,
  };
}

function metricDefinitionPayload(overrides: Partial<MetricDefinition> = {}): MetricDefinition {
  return {
    metric_definition_id: 'metric_adapter_success',
    metric_key: 'adapter_success',
    name: 'Adapter success',
    description: 'Binary adapter smoke success metric.',
    direction: 'higher_is_better',
    unit: 'binary',
    value_type: 'number',
    evaluator_ref: sourceRef('evaluator', 'adapter_smoke'),
    parser_ref: null,
    validity_constraints: ['value must be 0 or 1'],
    created_at: timestamp,
    updated_at: timestamp,
    ...overrides,
  };
}

function submitRequest(overrides: Partial<SubmitExternalTrainingJobRequest> = {}): SubmitExternalTrainingJobRequest {
  return {
    training_task_spec_ref: sourceRef('training_task_spec', 'training_task_spec_001'),
    training_task_spec_hash: 'sha256:training-task-spec',
    materialization_result_ref: sourceRef('training_task_materialization_result', 'materialization_result_001'),
    materialization_result_hash: 'sha256:materialization',
    idempotency_key: 'submit-key-001',
    requested_by_ref: sourceRef('user', 'user_001'),
    source_refs: [sourceRef('test_case', 'submit')],
    ...overrides,
  };
}

async function createServices() {
  const registryService = new ExperimentFoundationService(new InMemoryExperimentFoundationRepository());
  const executionRepository = new CountingExperimentFoundationExecutionRepository();
  const executionService = new ExperimentFoundationExecutionService(executionRepository, registryService);
  return { registryService, executionService, executionRepository };
}

async function seedExecutableTask(
  registryService: ExperimentFoundationService,
  options: {
    adapterKind?: 'local_script' | 'aliyun_pai_dlc';
    dataPolicy?: DataPolicy;
    markReady?: boolean;
    command?: string;
    args?: string[];
    taskSpecOverrides?: Partial<TrainingTaskSpec>;
  } = {},
) {
  const adapterKind = options.adapterKind ?? 'local_script';
  const outputRoot = await mkdtemp(path.join(tmpdir(), 'experiment-foundation-execution-'));
  temporaryExecutionRoots.add(outputRoot);
  if (adapterKind === 'local_script') {
    process.env.EXPERIMENT_FOUNDATION_LOCAL_EXECUTION_ROOT = outputRoot;
  }
  const selectedPlatform = {
    platform_id: adapterKind === 'local_script' ? 'local_script_default' : 'aliyun_pai_dlc_default',
    platform_kind: adapterKind,
    adapter_kind: adapterKind,
    adapter_version: adapterKind === 'local_script' ? 'test-local-v1' : 'mock-aliyun-v1',
    capability_refs: [sourceRef('capability', adapterKind)],
  };
  const taskSpec = trainingTaskSpecPayload({
    selected_platform: selectedPlatform,
    command: options.command ?? process.execPath,
    args: options.args ?? ['-e', 'console.log("experiment-foundation-ok")'],
    output_contract: { working_directory: outputRoot },
    input_refs: [],
    ...options.taskSpecOverrides,
  });
  const materialization = {
    ...materializationResultPayload(),
    adapter_metadata_ref: {
      ...materializationResultPayload().adapter_metadata_ref!,
      adapter_kind: adapterKind,
      adapter_version: selectedPlatform.adapter_version,
    },
  };
  await registryService.createRecord({ record_kind: 'run_recipe', payload: asPayload(runRecipePayload(taskSpec.profile_kind)) });
  await registryService.createRecord({ record_kind: 'metric_definition', payload: asPayload(metricDefinitionPayload()) });
  await registryService.createRecord({ record_kind: 'training_task_spec', payload: asPayload(taskSpec) });
  await registryService.createRecord({ record_kind: 'training_task_materialization_result', payload: asPayload(materialization) });
  await registryService.createRecord({ record_kind: 'data_policy', payload: asPayload(options.dataPolicy ?? dataPolicyPayload()) });
  if (options.markReady !== false) {
    await registryService.checkReadiness({
      target_ref: sourceRef('training_task_spec', 'training_task_spec_001'),
      source_refs: [sourceRef('system_check', 'readiness')],
    });
  }
  return { outputRoot, taskSpec };
}

test('LocalScript robustness blocks disabled execution and execution-root escapes', async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousRoot = process.env.EXPERIMENT_FOUNDATION_LOCAL_EXECUTION_ROOT;
  const previousEnabled = process.env.EXPERIMENT_FOUNDATION_LOCAL_EXECUTION_ENABLED;
  const previousAllowed = process.env.EXPERIMENT_FOUNDATION_LOCAL_SCRIPT_ALLOWED_COMMANDS;
  let outsideRoot: string | null = null;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.EXPERIMENT_FOUNDATION_LOCAL_EXECUTION_ENABLED;
    process.env.EXPERIMENT_FOUNDATION_LOCAL_SCRIPT_ALLOWED_COMMANDS = process.execPath;
    const disabled = await createServices();
    await seedExecutableTask(disabled.registryService);
    await assert.rejects(
      () => disabled.executionService.submitJob(submitRequest()),
      (error) => error instanceof AppError && error.errorCode === 'GATE_CONSTRAINT_FAILED',
    );

    process.env.NODE_ENV = 'test';
    outsideRoot = await mkdtemp(path.join(tmpdir(), 'experiment-foundation-root-escape-'));
    const rootEscape = await createServices();
    await seedExecutableTask(rootEscape.registryService, {
      taskSpecOverrides: {
        output_contract: { working_directory: outsideRoot },
      },
    });
    await assert.rejects(
      () => rootEscape.executionService.submitJob(submitRequest()),
      (error) => error instanceof AppError && error.errorCode === 'GATE_CONSTRAINT_FAILED',
    );
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
    restoreOptionalEnv('EXPERIMENT_FOUNDATION_LOCAL_EXECUTION_ROOT', previousRoot);
    restoreOptionalEnv('EXPERIMENT_FOUNDATION_LOCAL_EXECUTION_ENABLED', previousEnabled);
    restoreOptionalEnv('EXPERIMENT_FOUNDATION_LOCAL_SCRIPT_ALLOWED_COMMANDS', previousAllowed);
    if (outsideRoot) {
      await rm(outsideRoot, { recursive: true, force: true });
    }
  }
});

test('LocalScript robustness keeps shell metacharacter args literal with shell=false', async () => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousRoot = process.env.EXPERIMENT_FOUNDATION_LOCAL_EXECUTION_ROOT;
  const markerRoot = await mkdtemp(path.join(tmpdir(), 'experiment-foundation-shell-false-'));
  const injectedMarker = path.join(markerRoot, 'shell-injected-marker');
  process.env.NODE_ENV = 'test';
  try {
    const { registryService, executionService } = await createServices();
    await seedExecutableTask(registryService, {
      args: [
        '-e',
        'console.log("shell-false-ok")',
        `$(touch ${injectedMarker})`,
      ],
    });
    const submitted = await executionService.submitJob(submitRequest());
    const synced = await syncUntilTerminal(executionService, submitted.external_job.external_job_id);
    assert.equal(synced.external_job.job_status, 'succeeded');
    await assert.rejects(
      () => access(injectedMarker),
      /ENOENT/,
      'shell metacharacter argument must not create a marker file',
    );
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
    restoreOptionalEnv('EXPERIMENT_FOUNDATION_LOCAL_EXECUTION_ROOT', previousRoot);
    await rm(markerRoot, { recursive: true, force: true });
  }
});

function restoreOptionalEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

async function syncUntilTerminal(
  executionService: ExperimentFoundationExecutionService,
  externalJobId: string,
  expectedStatus: 'succeeded' | 'failed' | 'cancelled' = 'succeeded',
) {
  let latest;
  for (let attempt = 0; attempt < 120; attempt += 1) {
    latest = await executionService.syncJob(externalJobId, {
      source_refs: [sourceRef('test_case', 'sync')],
    });
    if (latest.external_job.job_status === expectedStatus) {
      return latest;
    }
    await sleep(25);
  }
  assert.fail(`External job ${externalJobId} did not reach ${expectedStatus}; latest=${latest?.external_job.job_status}`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
