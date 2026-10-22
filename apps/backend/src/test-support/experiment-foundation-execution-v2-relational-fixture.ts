import {
  createHash,
  randomUUID,
} from 'node:crypto';

import {
  PrismaClient,
} from '@prisma/client';

import {
  serverHashExperimentFoundationExternalJobRefV2,
  serverHashExperimentFoundationExecutionAttemptEventV2,
  serverHashExperimentFoundationProviderCommandV2,
  serverHashExperimentFoundationV2ReadinessAttestation,
  serverHashExperimentFoundationV2ReadinessDependencyManifest,
  serverHashExperimentFoundationV2RunManifest,
  serverHashExperimentFoundationV2RunRecipe,
  serverHashExperimentFoundationV2TrainingTaskSpec,
  serverHashExperimentFoundationV2VersionLock,
  serverHashExperimentFoundationV2VersionLockDependencyManifest,
  serverHashExperimentV2EventEnvelope,
  serverHashExperimentV2EventPayload,
  serverHashPaperImplementationExperimentV2ApprovedPlan,
  serverHashPaperImplementationExperimentV2BranchFrame,
  serverHashPaperImplementationExperimentV2Cell,
  serverHashPaperImplementationExperimentV2CellPlan,
  serverHashPaperImplementationExperimentV2WorkOrderRevision,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';

import type {
  ExperimentFoundationTrainingTaskSpecV2,
  ExperimentFoundationV2ExactAssetRevisionRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-v2-contracts';

import type {
  BranchHeadAdvancedEventV1,
  ExperimentFoundationIntegrationInboxV2,
  RunManifestFrozenEventV1,
  WorkOrderRevisionAdmittedEventV1,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-v2-contracts';

import {
  ExperimentFoundationExecutionV2ConstraintError,
} from '../repositories/experiment-foundation-execution-v2.repository.js';

import type {
  ExperimentFoundationExecutionAttemptEventV2Record,
  ExperimentFoundationExecutionAttemptV2Record,
  ExperimentFoundationExecutionV2StartInput,
  ExperimentFoundationProviderCommandV2Record,
  ExperimentFoundationProviderPayloadV2Record,
} from '../repositories/experiment-foundation-execution-v2.repository.js';

import {
  EXPERIMENT_FOUNDATION_V2_HEAD_ACKNOWLEDGEMENT_CONSUMER,
  EXPERIMENT_FOUNDATION_V2_MATERIALIZATION_CONSUMER,
  type ExperimentFoundationV2MaterializationBundle,
} from '../repositories/experiment-spine-v2.repository.js';

import {
  PrismaExperimentFoundationSpineV2Repository,
} from '../repositories/prisma/prisma-experiment-foundation-spine-v2-repository.js';

import {
  PrismaExperimentFoundationExecutionV2Repository,
} from '../repositories/prisma/prisma-experiment-foundation-execution-v2-repository.js';

interface Fixture {
  prefix: string;
  now: string;
  later: string;
  leaseExpiry: string;
  runId: string;
  runCellId: string;
  taskId: string;
  payloadId: string;
  workflowKey: string;
}

export async function seedPackAPrerequisite(
  prisma: PrismaClient,
  cellCount = 1,
): Promise<Fixture> {
  const prefix = `ef-execution-rel-${randomUUID()}`;
  const now = '2026-07-13T00:00:00.000Z';
  const later = '2026-07-13T00:01:00.000Z';
  const leaseExpiry = '2026-07-13T00:10:00.000Z';
  const targetEventId = `${prefix}-target-event`;
  const dependencyEventId = `${prefix}-dependency-event`;
  const readinessId = `${prefix}-readiness`;
  const versionLockId = `${prefix}-lock`;
  const recipeId = `${prefix}-recipe`;
  const taskId = `${prefix}-task`;
  const runId = `${prefix}-run`;
  const runCellId = `${prefix}-cell`;
  const revisionId = `${prefix}-pi-revision`;
  const branchId = `${prefix}-branch`;
  const branchKey = `${prefix}-main`;
  const projectId = `${prefix}-project`;
  const cycleId = `${prefix}-cycle`;
  const targetHash = fixtureHash(prefix, 'target');
  const dependencyHash = fixtureHash(prefix, 'dependency');
  const evaluatorProfileHash = fixtureHash(prefix, 'evaluator-profile');
  const target: ExperimentFoundationV2ExactAssetRevisionRef = {
    asset_type: 'EvaluationProtocol',
    logical_id: `${prefix}-protocol`,
    revision_id: `${prefix}-protocol-revision`,
    revision_sequence: 1,
    content_hash: targetHash,
  };
  const dependency: ExperimentFoundationV2ExactAssetRevisionRef = {
    asset_type: 'Dataset',
    logical_id: `${prefix}-dataset`,
    revision_id: `${prefix}-dataset-revision`,
    revision_sequence: 1,
    content_hash: dependencyHash,
  };
  const readinessDependencies = [dependency];
  const readinessDependencyManifestHash =
    serverHashExperimentFoundationV2ReadinessDependencyManifest(readinessDependencies);
  const qualificationSnapshot = {
    target_lifecycle_sequence: 1,
    dependency_count: readinessDependencies.length,
    all_dependencies_active: true,
    all_required_rules_supported: true,
  };
  const readinessHash = serverHashExperimentFoundationV2ReadinessAttestation({
    target,
    status: 'passed',
    evaluator_profile_version: 'v1',
    evaluator_profile_hash: evaluatorProfileHash,
    dependency_manifest_hash: readinessDependencyManifestHash,
    qualification_snapshot: qualificationSnapshot,
    blockers: [],
  });
  const branchFrame = {
    frame_schema_version: 'v1' as const,
    display_name: 'Relational Pack B fixture',
    scientific_intent: 'Verify immutable Pack A lineage before E1.',
    comparison_role: 'primary' as const,
    parent_branch_key: null,
  };
  const branchFrameHash = serverHashPaperImplementationExperimentV2BranchFrame(branchFrame);
  const assetDependencies = [target, dependency];
  const workOrderRevision = {
    work_order_schema_version: 'v1' as const,
    title: 'Relational execution fixture',
    objective: 'Materialize an exact simulation-only Run.',
    readiness_attestation_id: readinessId,
    readiness_attestation_hash: readinessHash,
    asset_dependencies: assetDependencies,
    run_policy: { max_attempts_per_cell: 2, timeout_seconds: 60 },
  };
  const revisionHash = serverHashPaperImplementationExperimentV2WorkOrderRevision(
    workOrderRevision,
  );
  const ordinals = Array.from({ length: cellCount }, (_, index) => index + 1);
  const exactCells = ordinals.map((ordinal) => {
    const semanticCell = {
      cell_key: `cell-${ordinal}`,
      seed: ordinal,
      repeat_index: 0,
      parameters: [{ name: 'ordinal', value: ordinal }],
      required_result_contract: { metrics: [], artifacts: [] },
    };
    return {
      ordinal,
      work_order_cell_id: ordinal === 1
        ? `${prefix}-pi-cell`
        : `${prefix}-pi-cell-${ordinal}`,
      ...semanticCell,
      cell_hash: serverHashPaperImplementationExperimentV2Cell(semanticCell),
    };
  });
  const cellPlanHash = serverHashPaperImplementationExperimentV2CellPlan(exactCells);
  const approvedPlanHash = serverHashPaperImplementationExperimentV2ApprovedPlan({
    branch_frame_hash: branchFrameHash,
    work_order_revision_hash: revisionHash,
    cell_plan_hash: cellPlanHash,
  });
  const admittedPayload: WorkOrderRevisionAdmittedEventV1['payload'] = {
    admission_id: `${prefix}-admission`,
    branch_frame_hash: branchFrameHash,
    work_order_revision: workOrderRevision,
    readiness_attestation_id: readinessId,
    readiness_attestation_hash: readinessHash,
    asset_dependencies: assetDependencies,
    exact_cells: exactCells,
  };
  const admittedEvent: WorkOrderRevisionAdmittedEventV1 = {
    event_id: `${prefix}-admitted-event`,
    event_type: 'WorkOrderRevisionAdmitted',
    schema_version: 'v1',
    producer_domain: 'PaperImplementation',
    occurred_at: now,
    correlation_id: `${prefix}-correlation`,
    causation_id: `${prefix}-admission-request`,
    business_idempotency_key: `${prefix}-admission-business`,
    implementation_project_id: projectId,
    validation_cycle_id: cycleId,
    branch_id: branchId,
    branch_key: branchKey,
    work_order_revision_id: revisionId,
    work_order_revision_hash: revisionHash,
    branch_revision_sequence: 1,
    cell_plan_hash: cellPlanHash,
    approved_plan_hash: approvedPlanHash,
    payload_hash: serverHashExperimentV2EventPayload(
      'WorkOrderRevisionAdmitted',
      'v1',
      admittedPayload,
    ),
    payload: admittedPayload,
  };

  await prisma.experimentFoundationAssetLifecycleEventV2.createMany({ data: [
    {
      id: targetEventId,
      assetType: 'EvaluationProtocol',
      assetId: target.logical_id,
      assetRevisionId: target.revision_id,
      assetRevisionSequence: 1,
      assetRevisionHash: targetHash,
      eventSequence: 1,
      eventType: 'activated',
      eventSchemaVersion: 'v1',
      reasonCode: 'relational_fixture',
      actorType: 'server',
      occurredAt: new Date(now),
    },
    {
      id: dependencyEventId,
      assetType: 'Dataset',
      assetId: dependency.logical_id,
      assetRevisionId: dependency.revision_id,
      assetRevisionSequence: 1,
      assetRevisionHash: dependencyHash,
      eventSequence: 1,
      eventType: 'activated',
      eventSchemaVersion: 'v1',
      reasonCode: 'relational_fixture',
      actorType: 'server',
      occurredAt: new Date(now),
    },
  ] });
  await prisma.experimentFoundationAssetLifecycleProjectionV2.createMany({ data: [
    {
      id: `${prefix}-target-projection`,
      assetType: 'EvaluationProtocol',
      assetId: target.logical_id,
      currentRevisionId: target.revision_id,
      currentRevisionSequence: 1,
      currentRevisionHash: targetHash,
      lifecycleSequence: 1,
      lifecycleStatus: 'active',
      locationAvailable: true,
      stateVersion: 1,
      lastEventId: targetEventId,
      updatedAt: new Date(now),
    },
    {
      id: `${prefix}-dependency-projection`,
      assetType: 'Dataset',
      assetId: dependency.logical_id,
      currentRevisionId: dependency.revision_id,
      currentRevisionSequence: 1,
      currentRevisionHash: dependencyHash,
      lifecycleSequence: 1,
      lifecycleStatus: 'active',
      locationAvailable: true,
      stateVersion: 1,
      lastEventId: dependencyEventId,
      updatedAt: new Date(now),
    },
  ] });
  await prisma.experimentFoundationReadinessAttestationV2.create({ data: {
    id: readinessId,
    targetAssetType: 'EvaluationProtocol',
    targetAssetId: target.logical_id,
    targetRevisionId: target.revision_id,
    targetRevisionSequence: 1,
    targetRevisionHash: targetHash,
    evaluatorProfileVersion: 'v1',
    evaluatorProfileHash,
    dependencyManifestHash: readinessDependencyManifestHash,
    outcome: 'passed',
    qualificationSnapshotJson: qualificationSnapshot,
    blockerSnapshotJson: [],
    attestationHash: readinessHash,
    attestedAt: new Date(now),
  } });
  await prisma.experimentFoundationReadinessDependencyV2.create({ data: {
    id: `${prefix}-readiness-dependency`,
    attestationId: readinessId,
    ordinal: 1,
    dependencyRole: 'Dataset',
    dependencyAssetType: 'Dataset',
    dependencyAssetId: dependency.logical_id,
    dependencyRevisionId: dependency.revision_id,
    dependencyRevisionSequence: 1,
    dependencyRevisionHash: dependencyHash,
  } });
  const materializationKey = `${revisionId}:${approvedPlanHash}`;
  const versionLockDependencies = assetDependencies.map((asset, index) => ({
    version_lock_id: versionLockId,
    ordinal: index + 1,
    dependency: asset,
  }));
  const versionLockDependencyManifestHash =
    serverHashExperimentFoundationV2VersionLockDependencyManifest(assetDependencies);
  const lockHash = serverHashExperimentFoundationV2VersionLock({
    materialization_key: materializationKey,
    readiness_attestation_id: readinessId,
    readiness_attestation_hash: readinessHash,
    dependency_manifest_hash: versionLockDependencyManifestHash,
    dependencies: versionLockDependencies.map(({ ordinal, dependency: exactDependency }) => ({
      ordinal,
      dependency: exactDependency,
    })),
  });
  const recipeSnapshot = {
    recipe_schema_version: 'v1' as const,
    entrypoint: 'fixture.mjs',
    arguments: [],
    environment_keys: [],
  };
  const recipeHash = serverHashExperimentFoundationV2RunRecipe({
    materialization_key: materializationKey,
    version_lock_id: versionLockId,
    readiness_attestation_id: readinessId,
    recipe_snapshot: recipeSnapshot,
  });
  const taskSpecs = exactCells.map((cell) => {
    const taskMaterializationKey = `${materializationKey}:cell:${cell.ordinal}`;
    const commandSnapshot = { command: 'run', arguments: [] };
    const ioSnapshot: ExperimentFoundationTrainingTaskSpecV2['io_snapshot'] = {
      input_keys: ['input'],
      output_keys: ['simulation_lifecycle_trace'],
    };
    const resourceSnapshot = { cpu_cores: 1, memory_mb: 128 };
    const retrySnapshot = { max_attempts: 2 };
    return {
      training_task_spec_id: cell.ordinal === 1 ? taskId : `${prefix}-task-${cell.ordinal}`,
      materialization_key: taskMaterializationKey,
      run_recipe_id: recipeId,
      external_pi_work_order_revision_id: revisionId,
      external_pi_work_order_revision_hash: revisionHash,
      external_pi_cell_id: cell.work_order_cell_id,
      external_pi_cell_hash: cell.cell_hash,
      command_snapshot: commandSnapshot,
      io_snapshot: {
        input_keys: [...ioSnapshot.input_keys],
        output_keys: [...ioSnapshot.output_keys],
      },
      resource_snapshot: resourceSnapshot,
      retry_snapshot: retrySnapshot,
      task_spec_hash: serverHashExperimentFoundationV2TrainingTaskSpec({
        materialization_key: taskMaterializationKey,
        run_recipe_id: recipeId,
        external_pi_work_order_revision_id: revisionId,
        external_pi_work_order_revision_hash: revisionHash,
        external_pi_cell_id: cell.work_order_cell_id,
        external_pi_cell_hash: cell.cell_hash,
        admitted_cell: cell,
        command_snapshot: commandSnapshot,
        io_snapshot: ioSnapshot,
        resource_snapshot: resourceSnapshot,
        retry_snapshot: retrySnapshot,
      }),
      created_at: now,
    };
  });
  const runCells = exactCells.map((cell, index) => ({
    run_cell_id: cell.ordinal === 1 ? runCellId : `${prefix}-cell-${cell.ordinal}`,
    run_id: runId,
    ordinal: cell.ordinal,
    cell_key: cell.cell_key,
    external_pi_cell_id: cell.work_order_cell_id,
    external_pi_cell_hash: cell.cell_hash,
    training_task_spec_id: taskSpecs[index]!.training_task_spec_id,
    training_task_spec_hash: taskSpecs[index]!.task_spec_hash,
    seed: cell.seed,
    repeat_index: cell.repeat_index,
  }));
  const runManifestHash = serverHashExperimentFoundationV2RunManifest(runCells);
  const frozenPayload: RunManifestFrozenEventV1['payload'] = {
    source_event_id: admittedEvent.event_id,
    version_lock_id: versionLockId,
    version_lock_hash: lockHash,
    run_recipe_id: recipeId,
    run_recipe_hash: recipeHash,
    run_id: runId,
    run_manifest_hash: runManifestHash,
    task_spec_bindings: runCells.map((cell) => ({
      ordinal: cell.ordinal,
      work_order_cell_id: cell.external_pi_cell_id,
      cell_key: cell.cell_key,
      cell_hash: cell.external_pi_cell_hash,
      training_task_spec_id: cell.training_task_spec_id,
      training_task_spec_hash: cell.training_task_spec_hash,
    })),
  };
  const frozenEvent: RunManifestFrozenEventV1 = {
    event_id: `${prefix}-run-frozen-event`,
    event_type: 'RunManifestFrozen',
    schema_version: 'v1',
    producer_domain: 'ExperimentFoundation',
    occurred_at: now,
    correlation_id: admittedEvent.correlation_id,
    causation_id: admittedEvent.event_id,
    business_idempotency_key: admittedEvent.business_idempotency_key,
    implementation_project_id: projectId,
    validation_cycle_id: cycleId,
    branch_id: branchId,
    branch_key: branchKey,
    work_order_revision_id: revisionId,
    work_order_revision_hash: revisionHash,
    branch_revision_sequence: 1,
    cell_plan_hash: cellPlanHash,
    approved_plan_hash: approvedPlanHash,
    payload_hash: serverHashExperimentV2EventPayload('RunManifestFrozen', 'v1', frozenPayload),
    payload: frozenPayload,
  };
  const materialization: ExperimentFoundationV2MaterializationBundle = {
    inbox: {
      inbox_id: `${prefix}-materializer-inbox`,
      consumer_name: EXPERIMENT_FOUNDATION_V2_MATERIALIZATION_CONSUMER,
      source_event_id: admittedEvent.event_id,
      business_idempotency_key: admittedEvent.business_idempotency_key,
      payload_hash: admittedEvent.payload_hash,
      source_event_hash: serverHashExperimentV2EventEnvelope(admittedEvent),
      scope: {
        implementation_project_id: projectId,
        validation_cycle_id: cycleId,
        branch_id: branchId,
        branch_key: branchKey,
        work_order_revision_id: revisionId,
        work_order_revision_hash: revisionHash,
        branch_revision_sequence: 1,
        cell_plan_hash: cellPlanHash,
        approved_plan_hash: approvedPlanHash,
      },
      outcome: 'processed',
      reason_code: null,
      processed_at: now,
    },
    version_lock: {
      version_lock_id: versionLockId,
      materialization_key: materializationKey,
      readiness_attestation_id: readinessId,
      readiness_attestation_hash: readinessHash,
      dependency_manifest_hash: versionLockDependencyManifestHash,
      dependency_count: versionLockDependencies.length,
      lock_hash: lockHash,
      created_at: now,
    },
    version_lock_dependencies: versionLockDependencies,
    run_recipe: {
      run_recipe_id: recipeId,
      materialization_key: materializationKey,
      version_lock_id: versionLockId,
      readiness_attestation_id: readinessId,
      recipe_snapshot: recipeSnapshot,
      recipe_hash: recipeHash,
      created_at: now,
    },
    task_specs: taskSpecs,
    run: {
      run_id: runId,
      external_pi_work_order_revision_id: revisionId,
      external_pi_work_order_revision_hash: revisionHash,
      external_pi_branch_revision_sequence: 1,
      run_manifest_hash: runManifestHash,
      cell_count: runCells.length,
      frozen_at: now,
    },
    run_cells: runCells,
    outbox: {
      outbox_id: `${prefix}-run-frozen-outbox`,
      aggregate_transition_key: 'run-manifest-frozen',
      event: frozenEvent,
      created_at: now,
    },
  };
  const spineRepository = new PrismaExperimentFoundationSpineV2Repository(prisma);
  await spineRepository.commitMaterialization(materialization, admittedEvent);
  const headEventPayload: BranchHeadAdvancedEventV1['payload'] = {
    source_event_id: frozenEvent.event_id,
    run_id: runId,
    run_manifest_hash: runManifestHash,
    accepted_revision_sequence: 1,
    branch_state_version: 2,
  };
  const headEvent: BranchHeadAdvancedEventV1 = {
    event_id: `${prefix}-head-event`,
    event_type: 'BranchHeadAdvanced',
    schema_version: 'v1',
    producer_domain: 'PaperImplementation',
    occurred_at: now,
    correlation_id: `${prefix}-correlation`,
    causation_id: frozenEvent.event_id,
    business_idempotency_key: `${prefix}-head-business`,
    implementation_project_id: projectId,
    validation_cycle_id: cycleId,
    branch_id: branchId,
    branch_key: branchKey,
    work_order_revision_id: revisionId,
    work_order_revision_hash: revisionHash,
    branch_revision_sequence: 1,
    cell_plan_hash: cellPlanHash,
    approved_plan_hash: approvedPlanHash,
    payload_hash: serverHashExperimentV2EventPayload(
      'BranchHeadAdvanced',
      'v1',
      headEventPayload,
    ),
    payload: headEventPayload,
  };
  const acknowledgement: ExperimentFoundationIntegrationInboxV2 = {
    inbox_id: `${prefix}-head-ack`,
    consumer_name: EXPERIMENT_FOUNDATION_V2_HEAD_ACKNOWLEDGEMENT_CONSUMER,
    source_event_id: headEvent.event_id,
    business_idempotency_key: headEvent.business_idempotency_key,
    payload_hash: headEvent.payload_hash,
    source_event_hash: serverHashExperimentV2EventEnvelope(headEvent),
    scope: {
      implementation_project_id: projectId,
      validation_cycle_id: cycleId,
      branch_id: branchId,
      branch_key: branchKey,
      work_order_revision_id: revisionId,
      work_order_revision_hash: revisionHash,
      branch_revision_sequence: 1,
      cell_plan_hash: cellPlanHash,
      approved_plan_hash: approvedPlanHash,
    },
    outcome: 'processed',
    reason_code: null,
    processed_at: now,
  };
  await spineRepository.commitAcknowledgement(acknowledgement, headEvent);
  return {
    prefix,
    now,
    later,
    leaseExpiry,
    runId,
    runCellId,
    taskId,
    payloadId: `${prefix}-payload`,
    workflowKey: `${prefix}-workflow`,
  };
}

export function makeStart(
  prerequisite: NonNullable<Awaited<ReturnType<PrismaExperimentFoundationExecutionV2Repository['resolveRunPrerequisite']>>>,
  fixture: Fixture,
): ExperimentFoundationExecutionV2StartInput {
  const records = prerequisite.cells.map((cell) => {
    const ordinal = cell.run_cell.ordinal;
    const suffix = ordinal === 1 ? '' : `-${ordinal}`;
    const payload: ExperimentFoundationProviderPayloadV2Record = {
      id: `${fixture.payloadId}${suffix}`,
      materialization_key: `${fixture.prefix}-payload${suffix}-materialization`,
      run_id: fixture.runId,
      run_manifest_hash: prerequisite.run.run_manifest_hash,
      run_cell_id: cell.run_cell.run_cell_id,
      cell_key: cell.run_cell.cell_key,
      training_task_spec_id: cell.task_spec.training_task_spec_id,
      training_task_spec_hash: cell.task_spec.task_spec_hash,
      payload_schema: 'FakeAliyunPaiDlcSubmitPayload@v1',
      adapter_identity: 'deterministic_fake_aliyun_pai_dlc@v1',
      execution_mode: 'simulation',
      provenance: 'non_production_fake_provider',
      provider_profile_version: 'v1',
      redacted_manifest: {
        manifest_schema_version: 'v1',
        payload_schema: 'FakeAliyunPaiDlcSubmitPayload@v1',
        adapter_identity: 'deterministic_fake_aliyun_pai_dlc@v1',
        simulation_profile_version: 'v1',
        job_name: `${fixture.prefix}-fake-job${suffix}`,
        source_binding: {
          run_id: fixture.runId,
          run_manifest_hash: prerequisite.run.run_manifest_hash,
          run_cell_id: cell.run_cell.run_cell_id,
          cell_key: cell.run_cell.cell_key,
          training_task_spec_id: cell.task_spec.training_task_spec_id,
          training_task_spec_hash: cell.task_spec.task_spec_hash,
        },
        command_summary: { command: 'python', argument_count: 2 },
        resource_summary: { cpu_cores: 2, memory_mb: 4096 },
        input_keys: ['dataset'],
        output_keys: ['simulation_lifecycle_trace'],
        redacted_fields: [
          'canonical_payload_bytes',
          'profile.workspace_id',
          'simulated_job.arguments',
        ],
      },
      payload_hash: hash('y'),
      payload_byte_size: 100,
      created_at: fixture.now,
    };
    const attempt: ExperimentFoundationExecutionAttemptV2Record = {
      id: `${fixture.prefix}-attempt${suffix}`,
      implementation_project_id: prerequisite.implementation_project_id,
      validation_cycle_id: prerequisite.validation_cycle_id,
      external_pi_branch_id: prerequisite.external_pi_branch_id,
      external_pi_work_order_revision_id: prerequisite.run.external_pi_work_order_revision_id,
      external_pi_work_order_revision_hash: prerequisite.run.external_pi_work_order_revision_hash,
      external_pi_revision_sequence: prerequisite.run.external_pi_branch_revision_sequence,
      run_id: fixture.runId,
      run_manifest_hash: prerequisite.run.run_manifest_hash,
      run_cell_id: cell.run_cell.run_cell_id,
      cell_key: cell.run_cell.cell_key,
      training_task_spec_id: cell.task_spec.training_task_spec_id,
      training_task_spec_hash: cell.task_spec.task_spec_hash,
      provider_payload_id: payload.id,
      provider_payload_hash: payload.payload_hash,
      head_acknowledgement_inbox_id: prerequisite.head_acknowledgement.inbox_id,
      attempt_sequence: 1,
      workflow_business_key: fixture.workflowKey,
      workflow_request_hash: hash('f'),
      execution_mode: 'simulation',
      provenance: 'non_production_fake_provider',
      provider_idempotency_key: `${fixture.prefix}-attempt${suffix}:submit:1`,
      lifecycle_state: 'prepared',
      state_version: 0,
      external_job_ref: null,
      external_job_ref_hash: null,
      terminal_reason_code: null,
      created_at: fixture.now,
      updated_at: fixture.now,
      terminal_at: null,
    };
    const event = makeHashedEvent({
      id: `${fixture.prefix}-created-event${suffix}`,
      execution_attempt_id: attempt.id,
      event_sequence: 1,
      event_type: 'created',
      prior_state: null,
      next_state: 'prepared',
      provider_command_id: null,
      payload_hash: payload.payload_hash,
      external_job_ref: null,
      external_job_ref_hash: null,
      event_snapshot: {
        snapshot_schema_version: 'v1',
        reason_code: null,
        observed_provider_state: null,
        note: null,
      },
      occurred_at: fixture.now,
    });
    const command = makeCommand(attempt, 1, 'submit', `${fixture.prefix}-submit${suffix}`);
    return { payload, attempt, event, command };
  });
  return {
    run_id: fixture.runId,
    business_idempotency_key: fixture.workflowKey,
    request_hash: hash('f'),
    expected_run_manifest_hash: prerequisite.run.run_manifest_hash,
    expected_head_acknowledgement_inbox_id: prerequisite.head_acknowledgement.inbox_id,
    expected_head_acknowledgement_payload_hash: prerequisite.head_acknowledgement.event_payload_hash,
    expected_readiness_attestation_id: prerequisite.readiness.readiness_attestation_id,
    expected_readiness_attestation_hash: prerequisite.readiness.readiness_attestation_hash,
    payloads: records.map((record) => record.payload),
    attempts: records.map((record) => record.attempt),
    events: records.map((record) => record.event),
    commands: records.map((record) => record.command),
  };
}

export function regenerateStartIdentities(
  source: ExperimentFoundationExecutionV2StartInput,
  suffix: string,
): ExperimentFoundationExecutionV2StartInput {
  const next = structuredClone(source);
  const payload = next.payloads[0]!;
  const attempt = next.attempts[0]!;
  const event = next.events[0]!;
  const command = next.commands[0]!;
  payload.id = `${payload.id}-${suffix}`;
  attempt.id = `${attempt.id}-${suffix}`;
  attempt.provider_payload_id = payload.id;
  attempt.provider_idempotency_key = `${attempt.id}:submit:1`;
  event.id = `${event.id}-${suffix}`;
  event.execution_attempt_id = attempt.id;
  next.events[0] = rehashEvent(event, {});
  command.id = `${command.id}-${suffix}`;
  command.execution_attempt_id = attempt.id;
  command.provider_idempotency_key = attempt.provider_idempotency_key;
  command.command_snapshot = {
    ...command.command_snapshot,
    provider_payload_id: payload.id,
  };
  command.command_hash = hashProviderCommand(
    command.provider_idempotency_key,
    command.command_snapshot,
  );
  return next;
}

export function makeEvent(
  prior: ExperimentFoundationExecutionAttemptV2Record,
  next: ExperimentFoundationExecutionAttemptV2Record,
  commandId: string,
  at: string,
): ExperimentFoundationExecutionAttemptEventV2Record {
  return makeHashedEvent({
    id: `${next.id}-submitted-event`,
    execution_attempt_id: next.id,
    event_sequence: 2,
    event_type: 'submitted',
    prior_state: prior.lifecycle_state,
    next_state: next.lifecycle_state,
    provider_command_id: commandId,
    payload_hash: next.provider_payload_hash,
    external_job_ref: next.external_job_ref,
    external_job_ref_hash: next.external_job_ref_hash,
    event_snapshot: {
      snapshot_schema_version: 'v1',
      reason_code: null,
      observed_provider_state: null,
      note: null,
    },
    occurred_at: at,
  });
}

export function makeCommand(
  attempt: ExperimentFoundationExecutionAttemptV2Record,
  sequence: number,
  operation: 'submit' | 'sync' | 'cancel',
  id: string,
): ExperimentFoundationProviderCommandV2Record {
  const commandSnapshot = {
    command_schema_version: 'v1',
    operation,
    provider_payload_id: attempt.provider_payload_id,
    provider_payload_hash: attempt.provider_payload_hash,
    external_job_ref: attempt.external_job_ref === null
      ? null
      : exactExternalJobRef(attempt.external_job_ref),
    cancellation_reason: operation === 'cancel' ? 'operator_cancelled' : null,
  };
  const providerIdempotencyKey = `${attempt.id}:${operation}:${sequence}`;
  return {
    id,
    execution_attempt_id: attempt.id,
    collection_attempt_id: null,
    command_sequence: sequence,
    operation,
    command_snapshot: commandSnapshot,
    command_hash: hashProviderCommand(providerIdempotencyKey, commandSnapshot),
    provider_idempotency_key: providerIdempotencyKey,
    payload_hash: attempt.provider_payload_hash,
    external_job_ref: attempt.external_job_ref,
    external_job_ref_hash: attempt.external_job_ref_hash,
    state: 'pending',
    lease_version: 0,
    lease_owner: null,
    lease_expires_at: null,
    last_heartbeat_at: null,
    attempt_count: 0,
    next_attempt_at: null,
    response_hash: null,
    last_error_code: null,
    created_at: attempt.updated_at,
    updated_at: attempt.updated_at,
    completed_at: null,
  };
}

export function hashProviderCommand(
  providerIdempotencyKey: string,
  commandSnapshot: ExperimentFoundationProviderCommandV2Record['command_snapshot'],
): string {
  return serverHashExperimentFoundationProviderCommandV2({
    provider_idempotency_key: providerIdempotencyKey,
    command_snapshot: commandSnapshot,
  });
}

export function makeHashedEvent(
  event: Omit<ExperimentFoundationExecutionAttemptEventV2Record, 'event_hash'>,
): ExperimentFoundationExecutionAttemptEventV2Record {
  return {
    ...event,
    event_hash: serverHashExperimentFoundationExecutionAttemptEventV2({
      execution_attempt_id: event.execution_attempt_id,
      event_sequence: event.event_sequence,
      event_type: event.event_type,
      prior_state: event.prior_state,
      next_state: event.next_state,
      provider_command_id: event.provider_command_id,
      payload_hash: event.payload_hash,
      external_job_ref: event.external_job_ref,
      external_job_ref_hash: event.external_job_ref_hash,
      event_snapshot: event.event_snapshot,
      occurred_at: event.occurred_at,
    }),
  };
}

export function rehashEvent(
  event: ExperimentFoundationExecutionAttemptEventV2Record,
  overrides: Partial<Omit<ExperimentFoundationExecutionAttemptEventV2Record, 'event_hash'>>,
): ExperimentFoundationExecutionAttemptEventV2Record {
  const { event_hash: _discardedHash, ...unhashed } = event;
  return makeHashedEvent({ ...unhashed, ...overrides });
}

export function attemptData(record: ExperimentFoundationExecutionAttemptV2Record) {
  return {
    id: record.id,
    externalPiImplementationProjectId: record.implementation_project_id,
    externalPiValidationCycleId: record.validation_cycle_id,
    externalPiBranchId: record.external_pi_branch_id,
    externalPiWorkOrderRevisionId: record.external_pi_work_order_revision_id,
    externalPiWorkOrderRevisionHash: record.external_pi_work_order_revision_hash,
    externalPiRevisionSequence: record.external_pi_revision_sequence,
    runId: record.run_id,
    runManifestHash: record.run_manifest_hash,
    runCellId: record.run_cell_id,
    cellKey: record.cell_key,
    trainingTaskSpecId: record.training_task_spec_id,
    trainingTaskSpecHash: record.training_task_spec_hash,
    providerPayloadId: record.provider_payload_id,
    providerPayloadHash: record.provider_payload_hash,
    headAcknowledgementInboxId: record.head_acknowledgement_inbox_id,
    attemptSequence: record.attempt_sequence,
    workflowBusinessKey: record.workflow_business_key,
    workflowRequestHash: record.workflow_request_hash,
    executionMode: record.execution_mode,
    provenance: record.provenance,
    providerIdempotencyKey: record.provider_idempotency_key,
    lifecycleState: record.lifecycle_state,
    stateVersion: record.state_version,
    createdAt: new Date(record.created_at),
    updatedAt: new Date(record.updated_at),
  };
}

export async function cleanup(prisma: PrismaClient, prefix: string): Promise<void> {
  const startsWith = { startsWith: prefix };
  await prisma.experimentFoundationProvisionalOutputV2.deleteMany({ where: { id: startsWith } });
  await prisma.experimentFoundationExecutionAttemptEventV2.deleteMany({ where: { id: startsWith } });
  await prisma.experimentFoundationProviderCommandV2.deleteMany({ where: { id: startsWith } });
  await prisma.experimentFoundationCollectionAttemptV2.deleteMany({ where: { id: startsWith } });
  await prisma.experimentFoundationExecutionAttemptV2.deleteMany({ where: { id: startsWith } });
  await prisma.experimentFoundationProviderPayloadV2.deleteMany({ where: { id: startsWith } });
  await prisma.experimentFoundationIntegrationInboxV2.deleteMany({ where: { id: startsWith } });
  await prisma.experimentFoundationIntegrationOutboxV2.deleteMany({ where: { id: startsWith } });
  await prisma.experimentFoundationRunCellV2.deleteMany({ where: { id: startsWith } });
  await prisma.experimentFoundationRunV2.deleteMany({ where: { id: startsWith } });
  await prisma.experimentFoundationTrainingTaskSpecV2.deleteMany({ where: { id: startsWith } });
  await prisma.experimentFoundationRunRecipeV2.deleteMany({ where: { id: startsWith } });
  await prisma.experimentFoundationVersionLockDependencyV2.deleteMany({
    where: { id: startsWith },
  });
  await prisma.experimentFoundationVersionLockV2.deleteMany({ where: { id: startsWith } });
  await prisma.experimentFoundationReadinessDependencyV2.deleteMany({ where: { id: startsWith } });
  await prisma.experimentFoundationReadinessAttestationV2.deleteMany({ where: { id: startsWith } });
  await prisma.experimentFoundationAssetLifecycleProjectionV2.deleteMany({ where: { id: startsWith } });
  await prisma.experimentFoundationAssetLifecycleEventV2.deleteMany({ where: { id: startsWith } });
}

export function hash(character: string): string {
  return `sha256:${createHash('sha256').update(character).digest('hex')}`;
}

export function fixtureHash(prefix: string, label: string): string {
  return `sha256:${createHash('sha256').update(`${prefix}:${label}`).digest('hex')}`;
}

export function exactExternalJobRef(refId: string) {
  return {
    ref_type: 'fake_aliyun_pai_dlc_job',
    ref_id: refId,
  } as const;
}

export function externalJobRefHash(refId: string): string {
  return serverHashExperimentFoundationExternalJobRefV2(refId);
}

export function reason(reasonCode: string) {
  return (error: unknown) => error instanceof ExperimentFoundationExecutionV2ConstraintError
    && error.reasonCode === reasonCode;
}

export function databaseCheck(constraintName: string) {
  return (error: unknown) => error instanceof Error
    && `${error.message}\n${JSON.stringify(error)}`.includes(constraintName);
}
