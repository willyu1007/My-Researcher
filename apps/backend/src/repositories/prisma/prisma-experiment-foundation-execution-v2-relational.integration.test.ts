import { createHfJobsExecutionFixture } from '../../services/experiment-foundation-hf-jobs-v1-test-fixture.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Prisma,
  PrismaClient,
} from '@prisma/client';
import {
  openVerifiedDisposablePostgresTestDatabase,
} from '../../test-support/disposable-postgres-test-database.js';
import type {
  ExperimentFoundationExecutionAttemptV2Record,
  ExperimentFoundationProviderPayloadV2Record,
} from '../experiment-foundation-execution-v2.repository.js';
import {
  mapExperimentFoundationExecutionAttemptEventV2CreateData,
  mapExperimentFoundationProviderCommandV2CreateData,
  mapExperimentFoundationProviderPayloadV2CreateData,
  PrismaExperimentFoundationExecutionV2Repository,
} from './prisma-experiment-foundation-execution-v2-repository.js';
import { PrismaExperimentFoundationExecutionAuthorizationV2Repository } from './prisma-experiment-foundation-execution-authorization-v2-repository.js';
import {
  createExecutionAttemptEventV2Record,
  createProviderCommandV2Record,
  enqueueExecutionAttemptCancelV2,
} from '../../services/experiment-foundation-execution-v2-service.js';
import {
  executionAuthorizationIssueV2,
  EXECUTION_AUTHORIZATION_TEST_NOW,
} from '../../test-support/experiment-foundation-execution-authorization-v2-test-fixture.js';
import {
  seedPackAPrerequisite,
  makeStart,
  regenerateStartIdentities,
  makeEvent,
  makeCommand,
  hashProviderCommand,
  makeHashedEvent,
  rehashEvent,
  attemptData,
  cleanup,
  hash,
  fixtureHash,
  exactExternalJobRef,
  externalJobRefHash,
  reason,
  databaseCheck,
} from '../../test-support/experiment-foundation-execution-v2-relational-fixture.js';
import { createHfJobsFixture } from '../../services/experiment-foundation-hf-jobs-v1-test-fixture.js';
import { ExperimentFoundationHfJobsPayloadV1Service } from '../../services/experiment-foundation-hf-jobs-payload-v1-service.js';
import { serverHashExperimentFoundationExternalJobRefV2 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';

const RUN_REAL_POSTGRES = process.env.EXPERIMENT_FOUNDATION_EXECUTION_V2_RELATIONAL_PRISMA === '1';
const REAL_POSTGRES_SKIP_REASON =
  'set EXPERIMENT_FOUNDATION_EXECUTION_V2_RELATIONAL_PRISMA=1 with the explicit randomized disposable database identity variables';

const EXPECTED_PACK_B_INDEXES = [
  'ExperimentFoundationCollectionAttemptV2_pkey',
  'ExperimentFoundationExecutionAttemptEventV2_pkey',
  'ExperimentFoundationExecutionAttemptV2_pkey',
  'ExperimentFoundationProviderCommandV2_pkey',
  'ExperimentFoundationProviderPayloadV2_pkey',
  'ExperimentFoundationProvisionalOutputV2_pkey',
  'ef_collection_attempt_exact_attempt_unique',
  'ef_collection_attempt_exact_binding_unique',
  'ef_collection_attempt_execution_unique',
  'ef_execution_attempt_cell_sequence_unique',
  'ef_execution_attempt_cycle_mode_state_idx',
  'ef_execution_attempt_collection_binding_unique',
  'ef_execution_attempt_event_command_unique',
  'ef_execution_attempt_event_exact_command_unique',
  'ef_execution_attempt_event_hash_unique',
  'ef_execution_attempt_event_sequence_unique',
  'ef_execution_attempt_event_time_idx',
  'ef_execution_attempt_exact_payload_unique',
  'ef_execution_attempt_head_ack_idx',
  'ef_execution_attempt_provider_idempotency_unique',
  'ef_execution_attempt_run_sequence_idx',
  'ef_execution_attempt_workflow_business_unique',
  'ef_provider_command_attempt_hash_unique',
  'ef_provider_command_attempt_sequence_unique',
  'ef_provider_command_collection_idx',
  'ef_provider_command_exact_attempt_unique',
  'ef_provider_command_idempotency_unique',
  'ef_provider_command_lease_expiry_idx',
  'ef_provider_command_ready_idx',
  'ef_provider_payload_cell_profile_unique',
  'ef_provider_payload_exact_binding_unique',
  'ef_provider_payload_exact_hash_unique',
  'ef_provider_payload_materialization_unique',
  'ef_provider_payload_run_cell_idx',
  'ef_provider_payload_task_spec_idx',
  'ef_provisional_output_collection_hash_unique',
  'ef_provisional_output_collection_kind_unique',
  'ef_provisional_output_collection_ordinal_unique',
  'ef_provisional_output_exact_source_unique',
] as const;

test(
  'Prisma EF execution v2 atomically persists E1 and rolls back an invalid E3 command chain',
  {
    skip: RUN_REAL_POSTGRES
      ? false
      : REAL_POSTGRES_SKIP_REASON,
    timeout: 90_000,
  },
  async () => {
    const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'packb');
    const fixture = await seedPackAPrerequisite(prisma);
    const repository = new PrismaExperimentFoundationExecutionV2Repository(prisma);

    try {
      const prerequisite = await repository.resolveRunPrerequisite(fixture.runId);
      assert.ok(prerequisite);
      const start = makeStart(prerequisite, fixture);
      const outcome = await repository.startWorkflowSimulation(start);
      assert.equal(outcome.replayed, false);
      assert.equal((await repository.findWorkflowSimulationStart(fixture.runId, fixture.workflowKey))?.replayed, true);
      assert.equal(await prisma.experimentFoundationExecutionAttemptV2.count({
        where: { runId: fixture.runId },
      }), 1);

      const claimed = (await repository.claimCommands({
        lease_owner: 'relational-worker',
        claimed_at: fixture.later,
        lease_expires_at: fixture.leaseExpiry,
        limit: 1,
      }))[0]!;
      const prepared = start.attempts[0]!;
      const submitted: ExperimentFoundationExecutionAttemptV2Record = {
        ...prepared,
        lifecycle_state: 'submitted',
        state_version: 1,
        external_job_ref: 'relational-job',
        external_job_ref_hash: externalJobRefHash('relational-job'),
        updated_at: fixture.later,
      };
      const event = makeEvent(prepared, submitted, claimed.id, fixture.later);
      const invalidNext = makeCommand(submitted, 2, 'sync', `${fixture.prefix}-invalid-sync`);
      invalidNext.payload_hash = hash('x');
      await assert.rejects(repository.commitCommandOutcome({
        command_id: claimed.id,
        lease_owner: 'relational-worker',
        expected_lease_version: claimed.lease_version,
        committed_at: fixture.later,
        response_hash: hash('r'),
        expected_attempt_state_version: 0,
        next_attempt: submitted,
        event,
        next_command: invalidNext,
      }));
      assert.equal((await repository.findAttempt(prepared.id))?.lifecycle_state, 'prepared');
      assert.equal((await prisma.experimentFoundationProviderCommandV2.findUnique({
        where: { id: claimed.id },
        select: { commandState: true },
      }))?.commandState, 'claimed');
      assert.equal((await repository.listAttemptEvents(prepared.id)).length, 1);

      const validNext = makeCommand(submitted, 2, 'sync', `${fixture.prefix}-valid-sync`);
      await repository.commitCommandOutcome({
        command_id: claimed.id,
        lease_owner: 'relational-worker',
        expected_lease_version: claimed.lease_version,
        committed_at: fixture.later,
        response_hash: hash('r'),
        expected_attempt_state_version: 0,
        next_attempt: submitted,
        event,
        next_command: validNext,
      });
      assert.equal((await repository.findAttempt(prepared.id))?.lifecycle_state, 'submitted');
      assert.equal((await prisma.experimentFoundationProviderCommandV2.findUnique({
        where: { id: claimed.id },
        select: { commandState: true },
      }))?.commandState, 'succeeded');

      await assert.rejects(prisma.experimentFoundationExecutionAttemptV2.create({
        data: {
          ...attemptData({
            ...prepared,
            id: `${fixture.prefix}-cross-scope-attempt`,
            external_pi_branch_id: `${fixture.prefix}-wrong-branch`,
            attempt_sequence: 2,
            workflow_business_key: `${fixture.prefix}-cross-scope`,
            provider_idempotency_key: `${fixture.prefix}-cross-scope-provider`,
          }),
        },
      }));
    } finally {
      await cleanup(prisma, fixture.prefix);
      await prisma.$disconnect();
    }
  },
);

test(
  'M7 Prisma maps exact HF real-provider manifests and preserves typed repository reads',
  {
    skip: RUN_REAL_POSTGRES ? false : REAL_POSTGRES_SKIP_REASON,
    timeout: 90_000,
  },
  async () => {
    const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'packb');
    const fixture = await seedPackAPrerequisite(prisma);
    const repository = new PrismaExperimentFoundationExecutionV2Repository(prisma);
    try {
      const prerequisite = await repository.resolveRunPrerequisite(fixture.runId);
      assert.ok(prerequisite);
      const simulationStart = makeStart(prerequisite, fixture);
      const simulationPayload = simulationStart.payloads[0]!;
      const simulationAttempt = simulationStart.attempts[0]!;
      const materializedFixture = createHfJobsExecutionFixture();
      const materialized = new ExperimentFoundationHfJobsPayloadV1Service().materialize({
        run: materializedFixture.prerequisite.run,
        run_cell: materializedFixture.prerequisite.cells[0]!.run_cell,
        task_spec: materializedFixture.prerequisite.cells[0]!.task_spec,
        execution_bundle_revision: materializedFixture.bundle,
        provider_idempotency_key: `${fixture.prefix}-real-attempt:submit:1`,
      }, materializedFixture.profile);
      const realPayload: ExperimentFoundationProviderPayloadV2Record = {
        ...simulationPayload,
        id: `${fixture.prefix}-real-payload`,
        materialization_key: `${fixture.prefix}-real-payload-materialization`,
        payload_schema: 'HfJobsCreateJobPayload@v1',
        adapter_identity: 'hf_jobs_http@v1',
        execution_mode: 'real_provider',
        provenance: 'real_provider',
        provider_profile_version: materialized.record.provider_profile_version,
        redacted_manifest: {
          ...materialized.record.redacted_manifest,
          source_binding: {
            ...materialized.record.redacted_manifest.source_binding,
            run_id: simulationPayload.run_id,
            run_manifest_hash: simulationPayload.run_manifest_hash,
            run_cell_id: simulationPayload.run_cell_id,
            cell_key: simulationPayload.cell_key,
            training_task_spec_id: simulationPayload.training_task_spec_id,
            training_task_spec_hash: simulationPayload.training_task_spec_hash,
          },
        },
        payload_hash: fixtureHash(fixture.prefix, 'real-payload'),
      };
      const realAttempt: ExperimentFoundationExecutionAttemptV2Record = {
        ...simulationAttempt,
        id: `${fixture.prefix}-real-attempt`,
        provider_payload_id: realPayload.id,
        provider_payload_hash: realPayload.payload_hash,
        workflow_business_key: `${fixture.prefix}-real-workflow`,
        workflow_request_hash: fixtureHash(fixture.prefix, 'real-request'),
        execution_mode: 'real_provider',
        provenance: 'real_provider',
        provider_idempotency_key: `${fixture.prefix}-real-attempt:submit:1`,
      };
      const realEvent = createExecutionAttemptEventV2Record({
        id: `${fixture.prefix}-real-event`,
        attempt: realAttempt,
        sequence: 1,
        eventType: 'created',
        priorState: null,
        nextState: 'prepared',
        commandId: null,
        reasonCode: null,
        observedProviderState: null,
        occurredAt: fixture.now,
      });
      const realCommand = createProviderCommandV2Record({
        id: `${fixture.prefix}-real-command`,
        attempt: realAttempt,
        sequence: 1,
        operation: 'submit',
        providerIdempotencyKey: realAttempt.provider_idempotency_key,
        externalJobRef: null,
        collectionAttemptId: null,
        cancellationReason: null,
        now: fixture.now,
      });
      const realPayloadData =
        mapExperimentFoundationProviderPayloadV2CreateData(realPayload);
      assert.equal(realPayloadData.redactedManifestVersion, 'v1');
      assert.throws(
        () => mapExperimentFoundationProviderPayloadV2CreateData({
          ...simulationPayload,
          redacted_manifest: realPayload.redacted_manifest,
        }),
        reason('PROVIDER_PAYLOAD_CONFLICT'),
      );

      await prisma.$transaction([
        prisma.experimentFoundationProviderPayloadV2.create({ data: realPayloadData }),
        prisma.experimentFoundationExecutionAttemptV2.create({ data: attemptData(realAttempt) }),
        prisma.experimentFoundationExecutionAttemptEventV2.create({ data: {
          id: realEvent.id,
          executionAttemptId: realEvent.execution_attempt_id,
          eventSequence: realEvent.event_sequence,
          eventType: realEvent.event_type,
          priorState: realEvent.prior_state,
          nextState: realEvent.next_state,
          providerCommandId: null,
          providerPayloadHash: realEvent.payload_hash,
          externalJobRefJson: Prisma.DbNull,
          externalJobRefHash: null,
          eventSchemaVersion: 'v1',
          eventSnapshotJson: realEvent.event_snapshot as Prisma.InputJsonValue,
          eventHash: realEvent.event_hash,
          occurredAt: new Date(realEvent.occurred_at),
        } }),
        prisma.experimentFoundationProviderCommandV2.create({ data: {
          id: realCommand.id,
          executionAttemptId: realCommand.execution_attempt_id,
          collectionAttemptId: null,
          commandSequence: realCommand.command_sequence,
          operation: realCommand.operation,
          commandSchemaVersion: 'v1',
          commandSnapshotJson: realCommand.command_snapshot as Prisma.InputJsonValue,
          commandHash: realCommand.command_hash,
          responseHash: null,
          providerIdempotencyKey: realCommand.provider_idempotency_key,
          providerPayloadHash: realCommand.payload_hash,
          externalJobRefJson: Prisma.DbNull,
          externalJobRefHash: null,
          commandState: 'pending',
          leaseVersion: 0,
          attemptCount: 0,
          createdAt: new Date(realCommand.created_at),
          updatedAt: new Date(realCommand.updated_at),
        } }),
      ]);

      assert.equal((await repository.findProviderPayload(realPayload.id))?.execution_mode, 'real_provider');
      assert.equal((await prisma.experimentFoundationProviderPayloadV2.findUniqueOrThrow({
        where: { id: realPayload.id },
        select: { redactedManifestVersion: true },
      })).redactedManifestVersion, 'v1');
      assert.equal((await repository.findAttempt(realAttempt.id))?.provenance, 'real_provider');
      assert.equal((await repository.listAttemptCommands(realAttempt.id))[0]?.operation, 'submit');
      assert.equal((await repository.listCycleActiveRealAttemptRefs({
        implementation_project_id: realAttempt.implementation_project_id,
        validation_cycle_id: realAttempt.validation_cycle_id,
      })).length, 1);
      await assert.rejects(prisma.experimentFoundationProviderPayloadV2.create({ data: {
        ...realPayloadData,
        id: `${fixture.prefix}-manifest-mirror-drift`,
        materializationKey: `${fixture.prefix}-manifest-mirror-drift-materialization`,
        redactedManifestVersion: 'v2',
      } }));
      const simulationPayloadData =
        mapExperimentFoundationProviderPayloadV2CreateData(simulationPayload);
      await assert.rejects(prisma.experimentFoundationProviderPayloadV2.create({ data: {
        ...simulationPayloadData,
        id: `${fixture.prefix}-simulation-manifest-v2`,
        materializationKey: `${fixture.prefix}-simulation-manifest-v2-materialization`,
        redactedManifestVersion: 'v2',
        redactedManifestJson: realPayload.redacted_manifest as Prisma.InputJsonValue,
      } }));

      await assert.rejects(prisma.experimentFoundationProviderPayloadV2.create({ data: {
        id: `${fixture.prefix}-mixed-payload`,
        materializationKey: `${fixture.prefix}-mixed-payload-materialization`,
        runId: realPayload.run_id,
        runManifestHash: realPayload.run_manifest_hash,
        runCellId: realPayload.run_cell_id,
        cellKey: realPayload.cell_key,
        trainingTaskSpecId: realPayload.training_task_spec_id,
        trainingTaskSpecHash: realPayload.training_task_spec_hash,
        payloadSchemaVersion: 'AliyunPaiDlcCreateJobPayload@v1',
        adapterIdentity: 'aliyun_pai_dlc_official_sdk@v1',
        executionMode: 'simulation',
        provenance: 'real_provider',
        providerProfileVersion: 'mixed-profile',
        redactedManifestVersion: 'v2',
        redactedManifestJson: realPayload.redacted_manifest as Prisma.InputJsonValue,
        payloadHash: fixtureHash(fixture.prefix, 'mixed-payload'),
        payloadByteSize: 1,
        createdAt: new Date(fixture.now),
      } }));
    } finally {
      await cleanup(prisma, fixture.prefix);
      await prisma.$disconnect();
    }
  },
);

test(
  'Prisma EF execution v2 rejects a persisted TaskSpec snapshot tamper before every E1 write',
  {
    skip: RUN_REAL_POSTGRES
      ? false
      : REAL_POSTGRES_SKIP_REASON,
    timeout: 90_000,
  },
  async () => {
    const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'packb');
    const fixture = await seedPackAPrerequisite(prisma);
    const repository = new PrismaExperimentFoundationExecutionV2Repository(prisma);
    let taskTriggerDisabled = false;
    try {
      const prerequisite = await repository.resolveRunPrerequisite(fixture.runId);
      assert.ok(prerequisite);
      const start = makeStart(prerequisite, fixture);
      await prisma.$executeRawUnsafe(
        'ALTER TABLE "ExperimentFoundationTrainingTaskSpecV2" DISABLE TRIGGER USER',
      );
      taskTriggerDisabled = true;
      await prisma.experimentFoundationTrainingTaskSpecV2.update({
        where: { id: fixture.taskId },
        data: {
          taskSpecSnapshotJson: {
            schema_version: 'v1',
            command_snapshot: { command: 'tampered-before-e1', arguments: [] },
            io_snapshot: {
              input_keys: ['input'],
              output_keys: ['simulation_lifecycle_trace'],
            },
            resource_snapshot: { cpu_cores: 1, memory_mb: 128 },
            retry_snapshot: { max_attempts: 2 },
          },
        },
      });
      await prisma.$executeRawUnsafe(
        'ALTER TABLE "ExperimentFoundationTrainingTaskSpecV2" ENABLE TRIGGER USER',
      );
      taskTriggerDisabled = false;

      await assert.rejects(
        repository.resolveRunPrerequisite(fixture.runId),
        reason('EXECUTION_SCOPE_DRIFT'),
      );
      await assert.rejects(
        repository.startWorkflowSimulation(start),
        reason('EXECUTION_SCOPE_DRIFT'),
      );
      assert.equal(await prisma.experimentFoundationProviderPayloadV2.count({
        where: { runId: fixture.runId },
      }), 0);
      assert.equal(await prisma.experimentFoundationExecutionAttemptV2.count({
        where: { runId: fixture.runId },
      }), 0);
      assert.equal(await prisma.experimentFoundationExecutionAttemptEventV2.count({
        where: { executionAttempt: { runId: fixture.runId } },
      }), 0);
      assert.equal(await prisma.experimentFoundationProviderCommandV2.count({
        where: { executionAttempt: { runId: fixture.runId } },
      }), 0);
    } finally {
      if (taskTriggerDisabled) {
        await prisma.$executeRawUnsafe(
          'ALTER TABLE "ExperimentFoundationTrainingTaskSpecV2" ENABLE TRIGGER USER',
        );
      }
      await cleanup(prisma, fixture.prefix);
      await prisma.$disconnect();
    }
  },
);

test(
  'Prisma EF execution v2 concurrent E1 exact replay converges and rejects workflow binding drift',
  {
    skip: RUN_REAL_POSTGRES
      ? false
      : REAL_POSTGRES_SKIP_REASON,
    timeout: 90_000,
  },
  async () => {
    const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'packb');
    const fixture = await seedPackAPrerequisite(prisma);
    const repository = new PrismaExperimentFoundationExecutionV2Repository(prisma);

    try {
      const prerequisite = await repository.resolveRunPrerequisite(fixture.runId);
      assert.ok(prerequisite);
      const first = makeStart(prerequisite, fixture);
      const drifted = structuredClone(first);
      drifted.attempts[0]!.workflow_business_key = `${fixture.workflowKey}-drift`;
      await assert.rejects(repository.startWorkflowSimulation(drifted));
      const eventHashDrift = structuredClone(first);
      eventHashDrift.events[0]!.event_hash = hash('e');
      await assert.rejects(
        repository.startWorkflowSimulation(eventHashDrift),
        reason('PROVIDER_RESPONSE_INVALID'),
      );
      const commandHashDrift = structuredClone(first);
      commandHashDrift.commands[0]!.command_hash = hash('c');
      await assert.rejects(
        repository.startWorkflowSimulation(commandHashDrift),
        reason('PROVIDER_RESPONSE_INVALID'),
      );
      assert.equal(await prisma.experimentFoundationExecutionAttemptV2.count({
        where: { runId: fixture.runId },
      }), 0);

      const second = regenerateStartIdentities(first, 'competitor');
      const outcomes = await Promise.all([
        repository.startWorkflowSimulation(first),
        repository.startWorkflowSimulation(second),
      ]);
      assert.deepEqual(outcomes.map((outcome) => outcome.replayed).sort(), [false, true]);
      assert.equal(outcomes[0]!.attempts[0]!.id, outcomes[1]!.attempts[0]!.id);
      assert.equal(outcomes[0]!.payloads[0]!.id, outcomes[1]!.payloads[0]!.id);
      assert.equal(await prisma.experimentFoundationExecutionAttemptV2.count({
        where: { runId: fixture.runId },
      }), 1);
    } finally {
      await cleanup(prisma, fixture.prefix);
      await prisma.$disconnect();
    }
  },
);

test(
  'Prisma EF execution v2 batches a large E1 cell set with bounded query shape',
  {
    skip: RUN_REAL_POSTGRES
      ? false
      : REAL_POSTGRES_SKIP_REASON,
    timeout: 90_000,
  },
  async () => {
    const cellCount = 48;
    const { prisma } = await openVerifiedDisposablePostgresTestDatabase(
      process.env,
      'packb',
      (databaseUrl) => new PrismaClient({
        datasources: { db: { url: databaseUrl } },
        log: [{ emit: 'event', level: 'query' }],
      }),
    );
    const queries: string[] = [];
    let captureQueries = false;
    prisma.$on('query', (event) => {
      if (captureQueries) queries.push(event.query);
    });
    const fixture = await seedPackAPrerequisite(prisma, cellCount);
    const repository = new PrismaExperimentFoundationExecutionV2Repository(prisma);

    try {
      const prerequisite = await repository.resolveRunPrerequisite(fixture.runId);
      assert.ok(prerequisite);
      assert.equal(prerequisite.cells.length, cellCount);
      const start = makeStart(prerequisite, fixture);

      captureQueries = true;
      const outcome = await repository.startWorkflowSimulation(start);
      captureQueries = false;

      assert.equal(outcome.replayed, false);
      assert.equal(outcome.attempts.length, cellCount);
      assert.equal(await prisma.experimentFoundationExecutionAttemptV2.count({
        where: { runId: fixture.runId },
      }), cellCount);
      assert.ok(
        queries.length < cellCount,
        `E1 emitted ${queries.length} SQL statements for ${cellCount} cells`,
      );
      for (const table of [
        'ExperimentFoundationProviderPayloadV2',
        'ExperimentFoundationExecutionAttemptV2',
        'ExperimentFoundationExecutionAttemptEventV2',
        'ExperimentFoundationProviderCommandV2',
      ]) {
        assert.equal(
          queries.filter((query) => /^INSERT INTO /.test(query) && query.includes(`"${table}"`)).length,
          1,
          `${table} must be persisted by one createMany statement`,
        );
      }
      assert.ok(
        queries.some((query) => (
          /^SELECT /.test(query)
          && query.includes('"ExperimentFoundationExecutionAttemptV2"')
          && /GROUP BY .*"runCellId"/s.test(query)
          && /MAX\(.*"attemptSequence"\)/s.test(query)
        )),
        'latest Attempt discovery must aggregate attemptSequence by runCellId in Postgres',
      );
    } finally {
      captureQueries = false;
      await cleanup(prisma, fixture.prefix);
      await prisma.$disconnect();
    }
  },
);

test(
  'Prisma EF execution v2 pre-submit cancel commits command before its FK-bound event and replays',
  {
    skip: RUN_REAL_POSTGRES
      ? false
      : REAL_POSTGRES_SKIP_REASON,
    timeout: 90_000,
  },
  async () => {
    const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'packb');
    const fixture = await seedPackAPrerequisite(prisma);
    const repository = new PrismaExperimentFoundationExecutionV2Repository(prisma);

    try {
      const prerequisite = await repository.resolveRunPrerequisite(fixture.runId);
      assert.ok(prerequisite);
      const start = makeStart(prerequisite, fixture);
      await repository.startWorkflowSimulation(start);
      const prepared = start.attempts[0]!;
      const cancelled: ExperimentFoundationExecutionAttemptV2Record = {
        ...prepared,
        lifecycle_state: 'cancelled',
        state_version: 1,
        terminal_reason_code: 'operator_cancelled',
        updated_at: fixture.later,
        terminal_at: fixture.later,
      };
      const command = makeCommand(
        prepared,
        2,
        'cancel',
        `${fixture.prefix}-cancel-before-submit`,
      );
      const event = makeHashedEvent({
        id: `${fixture.prefix}-cancelled-event`,
        execution_attempt_id: prepared.id,
        event_sequence: 2,
        event_type: 'cancelled',
        prior_state: 'prepared',
        next_state: 'cancelled',
        provider_command_id: command.id,
        payload_hash: prepared.provider_payload_hash,
        external_job_ref: null,
        external_job_ref_hash: null,
        event_snapshot: {
          snapshot_schema_version: 'v1',
          reason_code: 'operator_cancelled',
          observed_provider_state: null,
          note: null,
        },
        occurred_at: fixture.later,
      });
      const input = {
        attempt_id: prepared.id,
        expected_attempt_state_version: 0,
        command,
        event,
        next_attempt: cancelled,
      };

      const regeneratedCommand = {
        ...command,
        id: `${fixture.prefix}-cancel-before-submit-competitor`,
      };
      const [committed, concurrentReplay] = await Promise.all([
        repository.enqueueControlCommand(input),
        repository.enqueueControlCommand({
          ...input,
          command: regeneratedCommand,
          event: rehashEvent(event, {
            id: `${fixture.prefix}-cancelled-event-competitor`,
            provider_command_id: regeneratedCommand.id,
          }),
        }),
      ]);
      assert.equal(committed.state, 'succeeded');
      assert.equal(concurrentReplay.id, committed.id);
      assert.equal((await repository.findAttempt(prepared.id))?.lifecycle_state, 'cancelled');
      assert.deepEqual(
        (await repository.listAttemptCommands(prepared.id)).map((row) => [
          row.operation,
          row.state,
          row.last_error_code,
        ]),
        [
          ['submit', 'terminal', 'cancelled_before_submit'],
          ['cancel', 'succeeded', null],
        ],
      );
      assert.deepEqual(
        (await repository.listAttemptEvents(prepared.id)).map((row) => row.event_type),
        ['created', 'cancelled'],
      );
      assert.equal((await repository.enqueueControlCommand(input)).id, committed.id);
    } finally {
      await cleanup(prisma, fixture.prefix);
      await prisma.$disconnect();
    }
  },
);

test(
  'Prisma EF execution v2 persists cancel during a submit lease and defers its claim until E3',
  {
    skip: RUN_REAL_POSTGRES
      ? false
      : REAL_POSTGRES_SKIP_REASON,
    timeout: 90_000,
  },
  async () => {
    const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'packb');
    const fixture = await seedPackAPrerequisite(prisma);
    const repository = new PrismaExperimentFoundationExecutionV2Repository(prisma);

    try {
      const prerequisite = await repository.resolveRunPrerequisite(fixture.runId);
      assert.ok(prerequisite);
      const start = makeStart(prerequisite, fixture);
      await repository.startWorkflowSimulation(start);
      const prepared = start.attempts[0]!;
      const claimedSubmit = (await repository.claimCommands({
        lease_owner: 'relational-crashed-submit-worker',
        claimed_at: fixture.later,
        lease_expires_at: fixture.leaseExpiry,
        limit: 1,
        command_kinds: ['submit'],
      }))[0]!;
      const cancelCommand = makeCommand(
        prepared,
        2,
        'cancel',
        `${fixture.prefix}-cancel-during-submit-lease`,
      );
      cancelCommand.provider_idempotency_key = `${prepared.id}:cancel:leased-submit`;
      cancelCommand.command_hash = hashProviderCommand(
        cancelCommand.provider_idempotency_key,
        cancelCommand.command_snapshot,
      );
      const cancelled: ExperimentFoundationExecutionAttemptV2Record = {
        ...prepared,
        lifecycle_state: 'cancelled',
        state_version: 1,
        terminal_reason_code: 'operator_cancelled',
        updated_at: fixture.later,
        terminal_at: fixture.later,
      };
      const cancelEvent = makeHashedEvent({
        id: `${fixture.prefix}-leased-submit-cancel-event`,
        execution_attempt_id: prepared.id,
        event_sequence: 2,
        event_type: 'cancelled',
        prior_state: 'prepared',
        next_state: 'cancelled',
        provider_command_id: cancelCommand.id,
        payload_hash: prepared.provider_payload_hash,
        external_job_ref: null,
        external_job_ref_hash: null,
        event_snapshot: {
          snapshot_schema_version: 'v1',
          reason_code: 'operator_cancelled',
          observed_provider_state: null,
          note: null,
        },
        occurred_at: fixture.later,
      });
      const input = {
        attempt_id: prepared.id,
        expected_attempt_state_version: 0,
        command: cancelCommand,
        event: cancelEvent,
        next_attempt: cancelled,
      };

      const intent = await repository.enqueueControlCommand(input);
      assert.equal(intent.state, 'pending');
      assert.equal((await repository.enqueueControlCommand(input)).id, intent.id);
      assert.equal((await repository.findAttempt(prepared.id))?.lifecycle_state, 'prepared');
      assert.deepEqual(
        (await repository.listAttemptEvents(prepared.id)).map((event) => event.event_type),
        ['created'],
      );
      assert.deepEqual(await repository.claimCommands({
        lease_owner: 'relational-cancel-worker',
        claimed_at: fixture.later,
        lease_expires_at: fixture.leaseExpiry,
        limit: 1,
        command_kinds: ['cancel'],
      }), []);

      const submitted: ExperimentFoundationExecutionAttemptV2Record = {
        ...prepared,
        lifecycle_state: 'submitted',
        state_version: 1,
        external_job_ref: 'relational-job-after-lease',
        external_job_ref_hash: externalJobRefHash('relational-job-after-lease'),
        updated_at: fixture.later,
      };
      const sync = makeCommand(
        submitted,
        3,
        'sync',
        `${fixture.prefix}-sync-after-cancel-intent`,
      );
      await repository.commitCommandOutcome({
        command_id: claimedSubmit.id,
        lease_owner: 'relational-crashed-submit-worker',
        expected_lease_version: claimedSubmit.lease_version,
        committed_at: fixture.later,
        response_hash: hash('r'),
        expected_attempt_state_version: 0,
        next_attempt: submitted,
        event: makeEvent(prepared, submitted, claimedSubmit.id, fixture.later),
        next_command: sync,
      });
      const claimedCancel = (await repository.claimCommands({
        lease_owner: 'relational-cancel-worker',
        claimed_at: fixture.later,
        lease_expires_at: fixture.leaseExpiry,
        limit: 1,
        command_kinds: ['cancel'],
      }))[0]!;
      assert.equal(claimedCancel.id, intent.id);
      assert.equal(claimedCancel.command_sequence, 2);
      assert.equal((await prisma.experimentFoundationProviderCommandV2.findUnique({
        where: { id: sync.id },
        select: { commandSequence: true },
      }))?.commandSequence, 3);
    } finally {
      await cleanup(prisma, fixture.prefix);
      await prisma.$disconnect();
    }
  },
);

test(
  'Prisma EF execution v2 cleanup migration restricts immutable updates and closes exact schema domains',
  {
    skip: RUN_REAL_POSTGRES
      ? false
      : REAL_POSTGRES_SKIP_REASON,
    timeout: 90_000,
  },
  async () => {
    const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'packb');
    const fixture = await seedPackAPrerequisite(prisma);
    const repository = new PrismaExperimentFoundationExecutionV2Repository(prisma);

    try {
      const prerequisite = await repository.resolveRunPrerequisite(fixture.runId);
      assert.ok(prerequisite);
      const start = makeStart(prerequisite, fixture);
      const acknowledgementIdDrift = structuredClone(start);
      acknowledgementIdDrift.expected_head_acknowledgement_inbox_id =
        `${start.expected_head_acknowledgement_inbox_id}-drift`;
      await assert.rejects(
        repository.startWorkflowSimulation(acknowledgementIdDrift),
        reason('EXECUTION_HEAD_ACK_REQUIRED'),
      );
      const acknowledgementHashDrift = structuredClone(start);
      acknowledgementHashDrift.expected_head_acknowledgement_payload_hash = hash('x');
      await assert.rejects(
        repository.startWorkflowSimulation(acknowledgementHashDrift),
        reason('EXECUTION_HEAD_ACK_REQUIRED'),
      );
      assert.equal(await prisma.experimentFoundationExecutionAttemptV2.count({
        where: { runId: fixture.runId },
      }), 0);

      await repository.startWorkflowSimulation(start);
      const prepared = start.attempts[0]!;
      const submit = start.commands[0]!;

      const activeRealFenceInput = {
        implementation_project_id: prepared.implementation_project_id,
        validation_cycle_id: prepared.validation_cycle_id,
      };
      assert.deepEqual(
        await repository.listCycleActiveRealAttemptRefs(activeRealFenceInput),
        [],
      );
      await assert.rejects(
        prisma.experimentFoundationExecutionAttemptV2.create({
          data: {
            ...attemptData(prepared),
            id: `${fixture.prefix}-rejected-real-attempt`,
            attemptSequence: 2,
            workflowBusinessKey: `${fixture.prefix}-rejected-real-workflow`,
            providerIdempotencyKey: `${fixture.prefix}-rejected-real-provider`,
            executionMode: 'real_provider',
          },
        }),
        databaseCheck('ef_execution_attempt_exact_tuple_check'),
      );
      assert.deepEqual(
        await repository.listCycleActiveRealAttemptRefs(activeRealFenceInput),
        [],
      );

      for (const data of [
        {
          lifecycleState: 'prepared',
          terminalReasonCode: 'simulation_succeeded',
          terminalAt: null,
        },
        {
          lifecycleState: 'succeeded',
          terminalReasonCode: 'simulation_failed',
          terminalAt: new Date(fixture.later),
        },
        {
          lifecycleState: 'cancelled',
          terminalReasonCode: 'simulation_succeeded',
          terminalAt: new Date(fixture.later),
        },
        {
          lifecycleState: 'failed',
          terminalReasonCode: 'operator_cancelled',
          terminalAt: new Date(fixture.later),
        },
      ] as const) {
        await assert.rejects(prisma.experimentFoundationExecutionAttemptV2.update({
          where: { id: prepared.id },
          data,
        }));
      }
      assert.equal(
        (await prisma.experimentFoundationExecutionAttemptV2.findUniqueOrThrow({
          where: { id: prepared.id },
        })).lifecycleState,
        'prepared',
      );

      const refId = `${fixture.prefix}-tampered-job`;
      const refHash = externalJobRefHash(refId);
      await prisma.experimentFoundationExecutionAttemptV2.update({
        where: { id: prepared.id },
        data: {
          externalJobRefSchemaVersion: 'v1',
          externalJobRefJson: exactExternalJobRef(refId),
          externalJobRefHash: hash('x'),
        },
      });
      await assert.rejects(
        repository.findAttempt(prepared.id),
        reason('EXECUTION_SCOPE_DRIFT'),
      );
      await prisma.experimentFoundationExecutionAttemptV2.update({
        where: { id: prepared.id },
        data: {
          externalJobRefJson: {
            ...exactExternalJobRef(refId),
            unexpected: true,
          },
          externalJobRefHash: refHash,
        },
      });
      await assert.rejects(
        repository.findAttempt(prepared.id),
        reason('EXECUTION_SCOPE_DRIFT'),
      );
      await prisma.experimentFoundationExecutionAttemptV2.update({
        where: { id: prepared.id },
        data: {
          externalJobRefSchemaVersion: null,
          externalJobRefJson: Prisma.DbNull,
          externalJobRefHash: null,
        },
      });

      await prisma.experimentFoundationProviderCommandV2.update({
        where: { id: submit.id },
        data: {
          externalJobRefJson: exactExternalJobRef(refId),
          externalJobRefHash: hash('x'),
        },
      });
      await assert.rejects(
        repository.listAttemptCommands(prepared.id),
        reason('PROVIDER_RESPONSE_INVALID'),
      );
      await prisma.experimentFoundationProviderCommandV2.update({
        where: { id: submit.id },
        data: {
          externalJobRefJson: {
            ...exactExternalJobRef(refId),
            unexpected: true,
          },
          externalJobRefHash: refHash,
        },
      });
      await assert.rejects(
        repository.listAttemptCommands(prepared.id),
        reason('PROVIDER_RESPONSE_INVALID'),
      );
      await prisma.experimentFoundationProviderCommandV2.update({
        where: { id: submit.id },
        data: {
          externalJobRefJson: Prisma.DbNull,
          externalJobRefHash: null,
        },
      });

      await assert.rejects(prisma.experimentFoundationRunV2.update({
        where: { id: fixture.runId },
        data: { runManifestHash: hash('x') },
      }));
      assert.equal(
        (await prisma.experimentFoundationRunV2.findUniqueOrThrow({
          where: { id: fixture.runId },
        })).runManifestHash,
        prerequisite.run.run_manifest_hash,
      );

      const indexes = await prisma.$queryRaw<Array<{ index_name: string }>>`
        SELECT indexname AS index_name
        FROM pg_indexes
        WHERE schemaname = 'public'
          AND tablename IN (
            'ExperimentFoundationProviderPayloadV2',
            'ExperimentFoundationExecutionAttemptV2',
            'ExperimentFoundationExecutionAttemptEventV2',
            'ExperimentFoundationProviderCommandV2',
            'ExperimentFoundationCollectionAttemptV2',
            'ExperimentFoundationProvisionalOutputV2'
          )
        ORDER BY indexname
      `;
      assert.deepEqual(
        indexes.map((row) => row.index_name),
        [...EXPECTED_PACK_B_INDEXES].sort(),
      );

      const collectionSequenceColumns = await prisma.$queryRaw<Array<{ count: bigint }>>`
        SELECT COUNT(*) AS count
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'ExperimentFoundationCollectionAttemptV2'
          AND column_name = 'collectionSequence'
      `;
      assert.equal(Number(collectionSequenceColumns[0]?.count ?? 0), 0);

      const removedFoundationPlaceholders = await prisma.$queryRaw<Array<{
        table_name: string;
        column_name: string;
      }>>`
        SELECT table_name, column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND (
            (
              table_name = 'ExperimentFoundationVersionLockV2'
              AND column_name IN ('lockSchemaVersion', 'resolvedLockJson')
            )
            OR (
              table_name IN (
                'ExperimentFoundationDatasetV2',
                'ExperimentFoundationDataPolicyV2',
                'ExperimentFoundationMetricDefinitionV2',
                'ExperimentFoundationBenchmarkV2',
                'ExperimentFoundationEvaluationProtocolV2'
              )
              AND column_name IN ('draftSchemaVersion', 'draftHash')
            )
          )
        ORDER BY table_name, column_name
      `;
      assert.deepEqual(removedFoundationPlaceholders, []);

      const foreignKeys = await prisma.$queryRaw<Array<{
        constraint_name: string;
        update_action: string;
      }>>`
        SELECT conname AS constraint_name, confupdtype::text AS update_action
        FROM pg_constraint
        WHERE contype = 'f'
          AND conrelid IN (
            '"ExperimentFoundationProviderPayloadV2"'::regclass,
            '"ExperimentFoundationExecutionAttemptV2"'::regclass,
            '"ExperimentFoundationExecutionAttemptEventV2"'::regclass,
            '"ExperimentFoundationProviderCommandV2"'::regclass,
            '"ExperimentFoundationCollectionAttemptV2"'::regclass,
            '"ExperimentFoundationProvisionalOutputV2"'::regclass
          )
        ORDER BY conname
      `;
      assert.equal(foreignKeys.length, 15);
      assert.ok(foreignKeys.every((row) => row.update_action === 'r'));

      const checkRows = await prisma.$queryRaw<Array<{
        constraint_name: string;
        definition: string;
      }>>`
        SELECT conname AS constraint_name, pg_get_constraintdef(oid) AS definition
        FROM pg_constraint
        WHERE conname IN (
          'ef_execution_attempt_terminal_reason_check',
          'ef_collection_attempt_state_check',
          'ef_attempt_event_type_check'
        )
        ORDER BY conname
      `;
      const checks = new Map(
        checkRows.map((row) => [row.constraint_name, row.definition]),
      );
      assert.doesNotMatch(
        checks.get('ef_execution_attempt_terminal_reason_check') ?? '',
        /collection_failed/,
      );
      assert.match(
        checks.get('ef_execution_attempt_terminal_reason_check') ?? '',
        /simulation_succeeded/,
      );
      assert.match(
        checks.get('ef_execution_attempt_terminal_reason_check') ?? '',
        /operator_cancelled/,
      );
      assert.match(
        checks.get('ef_execution_attempt_terminal_reason_check') ?? '',
        /provider_response_invalid/,
      );
      assert.doesNotMatch(
        checks.get('ef_collection_attempt_state_check') ?? '',
        /collecting/,
      );
      assert.doesNotMatch(checks.get('ef_attempt_event_type_check') ?? '', /reconciled/);
      assert.match(
        checks.get('ef_attempt_event_type_check') ?? '',
        /collection_failed/,
      );
    } finally {
      await cleanup(prisma, fixture.prefix);
      await prisma.$disconnect();
    }
  },
);

test('HF Prisma relational lane admits the new tuple and namespace-bound ref while rejecting a mixed tuple', {
  skip: RUN_REAL_POSTGRES ? false : REAL_POSTGRES_SKIP_REASON, timeout: 90_000,
}, async () => {
  const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'packb');
  const fixture = await seedPackAPrerequisite(prisma);
  const repository = new PrismaExperimentFoundationExecutionV2Repository(prisma);
  try {
    const prerequisite = await repository.resolveRunPrerequisite(fixture.runId);
    assert.ok(prerequisite);
    const start = makeStart(prerequisite, fixture);
    const original = start.payloads[0]!;
    const hf = createHfJobsFixture();
    const materialized = new ExperimentFoundationHfJobsPayloadV1Service().materialize(hf.prerequisite, hf.profile);
    const payload: ExperimentFoundationProviderPayloadV2Record = { ...original, ...materialized.record,
      id: original.id, materialization_key: original.materialization_key, run_id: original.run_id,
      run_manifest_hash: original.run_manifest_hash, run_cell_id: original.run_cell_id, cell_key: original.cell_key,
      training_task_spec_id: original.training_task_spec_id, training_task_spec_hash: original.training_task_spec_hash,
      redacted_manifest: { ...materialized.record.redacted_manifest, source_binding: {
        ...materialized.record.redacted_manifest.source_binding, run_id: original.run_id, run_manifest_hash: original.run_manifest_hash,
        run_cell_id: original.run_cell_id, cell_key: original.cell_key,
        training_task_spec_id: original.training_task_spec_id, training_task_spec_hash: original.training_task_spec_hash,
      } } };
    const data = mapExperimentFoundationProviderPayloadV2CreateData(payload);
    await prisma.experimentFoundationProviderPayloadV2.create({ data });
    assert.deepEqual(await repository.findProviderPayload(payload.id), payload);
    await assert.rejects(prisma.experimentFoundationProviderPayloadV2.create({ data: {
      ...data, id: `${fixture.prefix}-mixed`, materializationKey: `${fixture.prefix}-mixed`, adapterIdentity: 'aliyun_pai_dlc_official_sdk@v1',
    } }), databaseCheck('ef_provider_payload_exact_tuple_check'));
    const attempt = { ...start.attempts[0]!, execution_mode: 'real_provider' as const, provenance: 'real_provider' as const,
      provider_payload_hash: payload.payload_hash, lifecycle_state: 'submitted' as const };
    const ref = { ref_type: 'hf_jobs_job' as const, job_id: 'hf-job-1', namespace_hash: materialized.record.redacted_manifest.namespace_hash };
    await prisma.experimentFoundationExecutionAttemptV2.create({ data: { ...attemptData(attempt), externalJobRefSchemaVersion: 'v1',
      externalJobRefJson: ref, externalJobRefHash: serverHashExperimentFoundationExternalJobRefV2(ref) } });
    assert.equal((await repository.findAttempt(attempt.id))?.external_job_ref_namespace_hash, ref.namespace_hash);
  } finally {
    await cleanup(prisma, fixture.prefix);
    await prisma.$disconnect();
  }
});

/** Seeds one real-provider Attempt with a pending submit (dispatched `submitAttemptCount` times) and a revoked authorization's reservation. */
async function seedHfPendingSubmitAttempt(prisma: PrismaClient, submitAttemptCount: number) {
  const fixture = await seedPackAPrerequisite(prisma);
  const repository = new PrismaExperimentFoundationExecutionV2Repository(prisma);
  const ledger = new PrismaExperimentFoundationExecutionAuthorizationV2Repository(prisma);
  const prerequisite = await repository.resolveRunPrerequisite(fixture.runId);
  assert.ok(prerequisite);
  const start = makeStart(prerequisite, fixture);
  const original = start.payloads[0]!;
  const hf = createHfJobsFixture();
  const materialized = new ExperimentFoundationHfJobsPayloadV1Service().materialize(hf.prerequisite, hf.profile);
  const payload: ExperimentFoundationProviderPayloadV2Record = { ...original, ...materialized.record,
    id: original.id, materialization_key: original.materialization_key, run_id: original.run_id,
    run_manifest_hash: original.run_manifest_hash, run_cell_id: original.run_cell_id, cell_key: original.cell_key,
    training_task_spec_id: original.training_task_spec_id, training_task_spec_hash: original.training_task_spec_hash,
    redacted_manifest: { ...materialized.record.redacted_manifest, source_binding: {
      ...materialized.record.redacted_manifest.source_binding, run_id: original.run_id, run_manifest_hash: original.run_manifest_hash,
      run_cell_id: original.run_cell_id, cell_key: original.cell_key,
      training_task_spec_id: original.training_task_spec_id, training_task_spec_hash: original.training_task_spec_hash,
    } } };
  const attempt: ExperimentFoundationExecutionAttemptV2Record = { ...start.attempts[0]!,
    execution_mode: 'real_provider', provenance: 'real_provider', provider_payload_hash: payload.payload_hash };
  const created = createExecutionAttemptEventV2Record({ id: `${fixture.prefix}-real-created`, attempt, sequence: 1,
    eventType: 'created', priorState: null, nextState: 'prepared', commandId: null, reasonCode: null,
    observedProviderState: null, occurredAt: attempt.created_at });
  const submit = { ...createProviderCommandV2Record({ id: `${fixture.prefix}-real-submit`, attempt, sequence: 1,
    operation: 'submit', providerIdempotencyKey: attempt.provider_idempotency_key, externalJobRef: null,
    collectionAttemptId: null, cancellationReason: null, now: attempt.created_at }), attempt_count: submitAttemptCount };
  await prisma.experimentFoundationProviderPayloadV2.create({ data: mapExperimentFoundationProviderPayloadV2CreateData(payload) });
  await prisma.experimentFoundationExecutionAttemptV2.create({ data: attemptData(attempt) });
  await prisma.experimentFoundationExecutionAttemptEventV2.create({ data: mapExperimentFoundationExecutionAttemptEventV2CreateData(created) });
  await prisma.experimentFoundationProviderCommandV2.create({ data: mapExperimentFoundationProviderCommandV2CreateData(submit) });

  const issued = await ledger.issue(executionAuthorizationIssueV2({
    business_idempotency_key: `${fixture.prefix}-issue`, implementation_project_id: attempt.implementation_project_id,
  }), EXECUTION_AUTHORIZATION_TEST_NOW);
  const authorizationId = issued.authorization.authorization_id;
  const reservation = await ledger.admitAndReserve({ authorization_id: authorizationId, execution_attempt_id: attempt.id,
    flavor: 'cpu-basic', unit_cost_micro_usd_per_minute: 167, timeout_seconds: 61, now: EXECUTION_AUTHORIZATION_TEST_NOW });
  assert.equal(reservation.reserved_micro_usd, 334);
  await ledger.revoke(authorizationId, { business_idempotency_key: `${fixture.prefix}-revoke`, reason: 'stop new spend' },
    EXECUTION_AUTHORIZATION_TEST_NOW);
  const cancel = async (key: string) => enqueueExecutionAttemptCancelV2({ repository,
    attempt: (await repository.findAttempt(attempt.id))!, businessIdempotencyKey: key,
    now: '2026-10-23T00:05:00.000Z', generateId: (kind) => `${fixture.prefix}-cancel-${kind}`,
  });
  return { repository, ledger, attempt, authorizationId, cancel };
}

test('HF Prisma pre-submit cancel settles the reservation at zero atomically, even after revocation', {
  skip: RUN_REAL_POSTGRES ? false : REAL_POSTGRES_SKIP_REASON, timeout: 90_000,
}, async () => {
  const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'packb');
  try {
    const { repository, ledger, attempt, authorizationId, cancel } = await seedHfPendingSubmitAttempt(prisma, 0);
    const cancelled = await cancel('cancel-1');
    assert.equal(cancelled.lifecycle_state, 'cancelled');
    assert.equal(cancelled.terminal_reason_code, 'operator_cancelled');
    const binding = await ledger.findByExecutionAttempt(attempt.id);
    assert.equal(binding?.reservation.state, 'settled');
    assert.equal(binding?.reservation.settled_micro_usd, 0);
    assert.deepEqual((await ledger.get(authorizationId))?.usage,
      { committed_micro_usd: 0, remaining_micro_usd: 10_000_000_000, active_reservation_count: 0 });
    const commands = await repository.listAttemptCommands(attempt.id);
    assert.deepEqual(commands.map((command) => [command.operation, command.state, command.last_error_code]), [
      ['submit', 'terminal', 'cancelled_before_submit'],
      ['cancel', 'succeeded', null],
    ]);
    assert.deepEqual((await cancel('cancel-1')).lifecycle_state, 'cancelled');
    assert.equal((await repository.listAttemptCommands(attempt.id)).length, 2);
  } finally {
    // The reservation FK restricts Attempt deletion; the disposable database is dropped instead.
    await prisma.$disconnect();
  }
});

test('HF Prisma cancel of a once-dispatched pending submit stays a durable intent and keeps the reservation', {
  skip: RUN_REAL_POSTGRES ? false : REAL_POSTGRES_SKIP_REASON, timeout: 90_000,
}, async () => {
  const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'packb');
  try {
    const { repository, ledger, attempt, cancel } = await seedHfPendingSubmitAttempt(prisma, 1);
    assert.equal((await cancel('cancel-1')).lifecycle_state, 'prepared');
    assert.equal((await ledger.findByExecutionAttempt(attempt.id))?.reservation.state, 'reserved');
    assert.deepEqual((await repository.listAttemptCommands(attempt.id))
      .map((command) => [command.operation, command.state]), [['submit', 'pending'], ['cancel', 'pending']]);
  } finally {
    await prisma.$disconnect();
  }
});
