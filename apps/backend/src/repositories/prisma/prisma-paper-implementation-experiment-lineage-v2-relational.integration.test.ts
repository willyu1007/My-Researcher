import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import type {
  Prisma,
  PrismaClient,
} from '@prisma/client';
import type {
  PaperImplementationExperimentV2AdmissionRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-v2-contracts';

import {
  openVerifiedDisposablePostgresTestDatabase,
} from '../../test-support/disposable-postgres-test-database.js';
import {
  buildExperimentFoundationD19TypedFixture,
} from '../../services/experiment-foundation-d19-fixture.js';
import {
  ExperimentFoundationV2AcknowledgementService,
} from '../../services/experiment-foundation-v2-acknowledgement-service.js';
import {
  ExperimentFoundationV2MaterializationService,
} from '../../services/experiment-foundation-v2-materialization-service.js';
import {
  ExperimentFoundationV2Service,
} from '../../services/experiment-foundation-v2-service.js';
import {
  ExperimentV2IntegrationRelayService,
} from '../../services/experiment-v2-integration-relay-service.js';
import {
  PaperImplementationExperimentV2AdmissionService,
} from '../../services/paper-implementation-experiment-v2-admission-service.js';
import {
  PaperImplementationExperimentV2HeadService,
} from '../../services/paper-implementation-experiment-v2-head-service.js';
import {
  PrismaExperimentFoundationSpineV2Repository,
} from './prisma-experiment-foundation-spine-v2-repository.js';
import {
  PrismaExperimentFoundationV2Repository,
} from './prisma-experiment-foundation-v2-repository.js';
import {
  PrismaPaperImplementationExperimentLineageV2Repository,
} from './prisma-paper-implementation-experiment-lineage-v2-repository.js';
import {
  PrismaPaperImplementationExperimentSpineV2Repository,
} from './prisma-paper-implementation-experiment-spine-v2-repository.js';
import {
  PrismaPaperImplementationValidationRepository,
} from './prisma-paper-implementation-validation-repository.js';
import {
  PrismaPaperImplementationCycleReadinessV2Repository,
} from './prisma-paper-implementation-cycle-readiness-v2-repository.js';
import {
  PrismaExperimentFoundationExecutionV2Repository,
} from './prisma-experiment-foundation-execution-v2-repository.js';
import {
  ExperimentSpineV2RepositoryConstraintError,
} from '../experiment-spine-v2.repository.js';
import {
  ExperimentFoundationExecutionV2ConstraintError,
} from '../experiment-foundation-execution-v2.repository.js';
import { AppError } from '../../errors/app-error.js';
import {
  serverHashExperimentV2SemanticContent,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';

const RUN_REAL_POSTGRES =
  process.env.PAPER_IMPLEMENTATION_EXPERIMENT_LINEAGE_V2_RELATIONAL_PRISMA === '1';
const REAL_POSTGRES_SKIP_REASON =
  'set PAPER_IMPLEMENTATION_EXPERIMENT_LINEAGE_V2_RELATIONAL_PRISMA=1 with EXPERIMENT_V2_TEST_DATABASE_URL and the randomized disposable database identity variables';
const FIXED_NOW = '2026-07-24T08:00:00.000Z';
const OPEN_CYCLE_LOOKUP = {
  async isCycleClosed() {
    return false;
  },
};

let sharedD19Fixture:
  | Awaited<ReturnType<typeof buildExperimentFoundationD19TypedFixture>>
  | null = null;

async function ensureD19Fixture(
  foundationService: ExperimentFoundationV2Service,
): Promise<Awaited<ReturnType<typeof buildExperimentFoundationD19TypedFixture>>> {
  if (!sharedD19Fixture) {
    sharedD19Fixture = await buildExperimentFoundationD19TypedFixture(foundationService);
  }
  return sharedD19Fixture;
}

interface SeededProjectLineage {
  implementationProjectId: string;
  validationCycleId: string;
  branchId: string;
  revisionIds: [string, string];
  runIds: [string, string];
}

test(
  'Prisma M5-A1 lineage reads isolate overlapping projects and preserve superseded revisions',
  {
    skip: RUN_REAL_POSTGRES ? false : REAL_POSTGRES_SKIP_REASON,
    timeout: 180_000,
  },
  async () => {
    const { prisma } = await openVerifiedDisposablePostgresTestDatabase(
      process.env,
      'd19',
    );
    try {
      const foundationService = new ExperimentFoundationV2Service(
        new PrismaExperimentFoundationV2Repository(prisma),
      );
      const foundationFixture = await ensureD19Fixture(foundationService);
      const projectA = await seedProjectLineage(
        prisma,
        foundationService,
        foundationFixture,
        'project-a',
      );
      const projectB = await seedProjectLineage(
        prisma,
        foundationService,
        foundationFixture,
        'project-b',
      );
      const repository = new PrismaPaperImplementationExperimentLineageV2Repository(
        prisma,
      );

      const projectCycles = await repository.listProjectValidationCycles(
        projectA.implementationProjectId,
      );
      assert.ok(projectCycles);
      assert.deepEqual(
        projectCycles.cycles.map((cycle) => cycle.validation_cycle_id),
        [projectA.validationCycleId],
      );
      assert.equal(projectCycles.cycles[0]?.branch_count, 1);
      assert.equal(projectCycles.cycles[0]?.admitted_branch_count, 1);
      assert.equal(projectCycles.cycles[0]?.total_run_count, 2);
      assert.equal(
        JSON.stringify(projectCycles).includes(projectB.validationCycleId),
        false,
      );

      const cycleLineage = await repository.findValidationCycleExperimentLineage(
        projectA.implementationProjectId,
        projectA.validationCycleId,
      );
      assert.ok(cycleLineage);
      assert.deepEqual(
        cycleLineage.branches.map((branch) => branch.branch_id),
        [projectA.branchId],
      );
      assert.equal(cycleLineage.branches[0]?.head_run?.run_id, projectA.runIds[1]);
      assert.equal(
        JSON.stringify(cycleLineage).includes(projectB.branchId),
        false,
      );
      assert.equal(
        await repository.findValidationCycleExperimentLineage(
          projectB.implementationProjectId,
          projectA.validationCycleId,
        ),
        null,
      );

      const semanticSnapshot = await repository.findProjectSemanticLineageSnapshot(
        projectA.implementationProjectId,
      );
      assert.ok(semanticSnapshot);
      assert.deepEqual(
        semanticSnapshot.project_cycles.cycles.map((cycle) => cycle.validation_cycle_id),
        [projectA.validationCycleId],
      );
      assert.deepEqual(
        semanticSnapshot.cycle_lineages.map((cycle) => cycle.validation_cycle_id),
        [projectA.validationCycleId],
      );
      assert.equal(
        semanticSnapshot.cycle_lineages[0]?.branches[0]?.head_run?.run_id,
        projectA.runIds[1],
      );
      assert.equal(JSON.stringify(semanticSnapshot).includes(projectB.branchId), false);

      const history = await repository.findWorkOrderBranchRevisionHistory(
        projectA.implementationProjectId,
        projectA.branchId,
      );
      assert.ok(history);
      assert.deepEqual(
        history.revisions.map((revision) => revision.work_order_revision_id),
        projectA.revisionIds,
      );
      assert.deepEqual(
        history.revisions.map((revision) => revision.run?.run_id),
        projectA.runIds,
      );
      assert.equal(
        JSON.stringify(history).includes(projectB.revisionIds[0]),
        false,
      );
      assert.equal(
        await repository.findWorkOrderBranchRevisionHistory(
          projectB.implementationProjectId,
          projectA.branchId,
        ),
        null,
      );
    } finally {
      await prisma.$disconnect();
    }
  },
);

test(
  'Prisma Slice 2A enforces DB-unique supersedesCycleId, submitted-attempt & last-branch retirement fences, readiness filtering, and in-tx execution-start BRANCH_RETIRED',
  {
    skip: RUN_REAL_POSTGRES ? false : REAL_POSTGRES_SKIP_REASON,
    timeout: 180_000,
  },
  async () => {
    const { prisma } = await openVerifiedDisposablePostgresTestDatabase(
      process.env,
      'd19',
    );
    try {
      const namespace = `t159-slice2a-${randomUUID()}`;
      const projectId = `${namespace}:project`;
      const cycle1Id = `${namespace}:cycle-1`;
      const cycle2Id = `${namespace}:cycle-2`;
      const hashA = `sha256:${'a'.repeat(64)}`;
      const nowDate = new Date(FIXED_NOW);
      await prisma.paperImplementationProject.create({
        data: projectData(projectId, namespace),
      });

      const validationRepo = new PrismaPaperImplementationValidationRepository(prisma);
      const makeCycleDraft = (id: string, supersedesCycleId: string | null) => ({
        input_snapshot: {
          input_snapshot_id: `${namespace}:snap:${id}`,
          implementation_project_id: projectId,
          context_policy_version_id: 'v1',
          included_refs: {
            motive_version_refs: [],
            board_version_refs: [],
            evidence_refs: [],
            route_refs: [],
            work_order_refs: [],
            result_packet_refs: [],
            experiment_plan_light_refs: [],
          },
          excluded_context_notes: [],
          input_snapshot_hash: hashA,
          created_by: 'system' as const,
          created_at: FIXED_NOW,
        },
        validation_cycle: {
          validation_cycle_id: id,
          implementation_project_id: projectId,
          input_snapshot_id: `${namespace}:snap:${id}`,
          target: { target_type: 'core_motive_version' as const, target_id: 'm1', target_version_id: '1' },
          trigger: { trigger_type: 'human_request' as const, trigger_refs: [] },
          cycle_type: 'route_feasibility' as const,
          validation_frame: {
            validation_question: 'Slice 2A PG check',
            assumptions_under_test: [],
            assertions_under_test: [],
            decision_if_pass: 'p',
            decision_if_fail: 'f',
            decision_if_inconclusive: 'i',
            expected_information_gain: 'medium' as const,
            why_this_cycle_now: 'now',
          },
          context: {
            input_snapshot_id: `${namespace}:snap:${id}`,
            implementation_project_id: projectId,
            context_policy_version_id: 'v1',
            included_refs: {
              motive_version_refs: [],
              board_version_refs: [],
              evidence_refs: [],
              route_refs: [],
              work_order_refs: [],
              result_packet_refs: [],
              experiment_plan_light_refs: [],
            },
            excluded_context_notes: [],
            input_snapshot_hash: hashA,
            created_by: 'system' as const,
            created_at: FIXED_NOW,
          },
          criteria: {
            pass_conditions: [],
            fail_conditions: [],
            inconclusive_conditions: [],
            stop_conditions: [],
            minimum_artifacts_required: [],
          },
          budget: { budget_id: 'b1', retry_budget: 1 },
          lifecycle_status: 'admitted' as const,
          execution_status: 'not_started' as const,
          outputs: {
            evidence_unit_refs: [],
            evidence_binding_refs: [],
            board_update_refs: [],
            route_update_refs: [],
            work_order_result_refs: [],
            result_interpretation_packet_refs: [],
            quality_signal_refs: [],
            recommended_evolution_decision_refs: [],
          },
          confirmation_level: 'not_required' as const,
          supersedes_cycle_id: supersedesCycleId,
          created_by: 'system' as const,
          created_at: FIXED_NOW,
          updated_at: FIXED_NOW,
        },
      });

      await validationRepo.createValidationCycleDraft(makeCycleDraft(cycle1Id, null));
      await validationRepo.createValidationCycleDraft({
        ...makeCycleDraft(cycle2Id, cycle1Id),
        mark_superseded_cycle: true,
      });
      assert.equal(
        (await validationRepo.findValidationCycleById(projectId, cycle1Id))?.lifecycle_status,
        'superseded',
      );
      await assert.rejects(
        validationRepo.createValidationCycleDraft(makeCycleDraft(`${namespace}:fork`, cycle1Id)),
        (err) => err instanceof AppError
          && err.statusCode === 409
          && err.details?.reason_code === 'CYCLE_ALREADY_SUPERSEDED',
      );

      // Admit 2 branches on cycle2Id and relay through EF materialization + head ack
      const foundationService = new ExperimentFoundationV2Service(
        new PrismaExperimentFoundationV2Repository(prisma),
      );
      const fixture = await ensureD19Fixture(foundationService);
      const piRepo = new PrismaPaperImplementationExperimentSpineV2Repository(prisma);
      const efRepo = new PrismaExperimentFoundationSpineV2Repository(prisma);
      let idSeq = 0;
      const admissionService = new PaperImplementationExperimentV2AdmissionService({
        repository: piRepo,
        scopeReader: {
          async resolveExactScope(p, c) {
            return p === projectId && c === cycle2Id
              ? {
                implementation_project_id: projectId,
                implementation_project_lifecycle_status: 'active',
                validation_cycle_id: cycle2Id,
                validation_cycle_lifecycle_status: 'admitted',
              }
              : null;
          },
        },
        admissionEnabled: () => true,
        cycleClosureLookup: OPEN_CYCLE_LOOKUP,
        serverActorId: 'system:m5-a1-relational',
        idFactory: (prefix) => `${namespace}:${prefix}:${idSeq += 1}`,
        now: () => FIXED_NOW,
      });
      const materializer = new ExperimentFoundationV2MaterializationService({
        repository: efRepo,
        cycleClosureLookup: OPEN_CYCLE_LOOKUP,
        readinessResolver: exactReadinessResolver(foundationService),
        now: () => FIXED_NOW,
      });
      const relay = new ExperimentV2IntegrationRelayService({
        paperImplementationRepository: piRepo,
        experimentFoundationRepository: efRepo,
        materializationConsumer: materializer,
        headConsumer: new PaperImplementationExperimentV2HeadService({
          repository: piRepo,
          cycleClosureLookup: OPEN_CYCLE_LOOKUP,
          now: () => FIXED_NOW,
        }),
        acknowledgementConsumer: new ExperimentFoundationV2AcknowledgementService({
          repository: efRepo,
          now: () => FIXED_NOW,
        }),
        evidenceTrustGatewayConsumer: { async consume() {} },
        runEvidenceProjectionConsumer: { async consume() {} },
        validationCycleClosedProjectionConsumer: { async consume() {} },
        workerId: `${namespace}:relay`,
        now: () => FIXED_NOW,
      });

      const baseReq = admissionRequestFromD19(fixture, namespace);
      const branchA = await admitAndDrain(
        admissionService,
        relay,
        efRepo,
        projectId,
        cycle2Id,
        { ...baseReq, branch_key: 'branch-a', business_idempotency_key: `${namespace}:a` },
      );
      const branchB = await admitAndDrain(
        admissionService,
        relay,
        efRepo,
        projectId,
        cycle2Id,
        { ...baseReq, branch_key: 'branch-b', business_idempotency_key: `${namespace}:b` },
      );

      // Seed a 'submitted' real attempt on branchB and prove retirement is rejected (P1-1)
      const brBRun = await prisma.experimentFoundationRunV2.findFirstOrThrow({
        where: { id: branchB.runId },
        include: { cells: { include: { trainingTaskSpec: true } } },
      });
      const cellB = brBRun.cells[0]!;
      const taskSpecHash = cellB.trainingTaskSpec.taskSpecHash;
      const execRepo = new PrismaExperimentFoundationExecutionV2Repository(prisma);
      const prereq = await execRepo.resolveRunPrerequisite(brBRun.id);
      assert.ok(prereq);
      const payloadHash = serverHashExperimentV2SemanticContent({
        record_kind: 'Slice2ATestPayload',
        schema_version: 'v1',
        hash_profile: 'ef-asset-semantic-json@v1',
        content: { namespace },
      });
      await prisma.experimentFoundationProviderPayloadV2.create({
        data: {
          id: `${namespace}:pp_sub`,
          materializationKey: `${namespace}:pmk_sub`,
          runId: brBRun.id,
          runManifestHash: brBRun.runManifestHash,
          runCellId: cellB.id,
          cellKey: cellB.cellKey,
          trainingTaskSpecId: cellB.trainingTaskSpecId,
          trainingTaskSpecHash: taskSpecHash,
          payloadSchemaVersion: 'LocalProcessRunPayload@v1',
          adapterIdentity: 'local_process_runner@v1',
          executionMode: 'real_provider',
          provenance: 'real_provider',
          providerProfileVersion: 'v1',
          redactedManifestVersion: 'v1',
          redactedManifestJson: {},
          payloadHash,
          payloadByteSize: 2,
          createdAt: nowDate,
        },
      });
      await prisma.experimentFoundationExecutionAttemptV2.create({
        data: {
          id: `${namespace}:att_sub`,
          runId: brBRun.id,
          runManifestHash: brBRun.runManifestHash,
          runCellId: cellB.id,
          cellKey: cellB.cellKey,
          externalPiImplementationProjectId: projectId,
          externalPiValidationCycleId: cycle2Id,
          externalPiBranchId: branchB.branchId,
          externalPiWorkOrderRevisionId: branchB.revisionId,
          externalPiWorkOrderRevisionHash: brBRun.externalPiWorkOrderRevisionHash,
          externalPiRevisionSequence: 1,
          trainingTaskSpecId: cellB.trainingTaskSpecId,
          trainingTaskSpecHash: taskSpecHash,
          providerPayloadId: `${namespace}:pp_sub`,
          providerPayloadHash: payloadHash,
          headAcknowledgementInboxId: prereq.head_acknowledgement.inbox_id,
          attemptSequence: 1,
          workflowBusinessKey: `${namespace}:wk_sub`,
          workflowRequestHash: payloadHash,
          executionMode: 'real_provider',
          provenance: 'real_provider',
          providerIdempotencyKey: `${namespace}:pik_sub`,
          lifecycleState: 'submitted',
          stateVersion: 1,
          createdAt: nowDate,
          updatedAt: nowDate,
        },
      });

      await assert.rejects(
        piRepo.retireBranch({
          implementation_project_id: projectId,
          validation_cycle_id: cycle2Id,
          branch_id: branchB.branchId,
          reason: 'Retire while submitted',
          actor_type: 'human',
          actor_id: 'u1',
          confirmation_record_id: null,
          retired_at: FIXED_NOW,
        }),
        (err) => err instanceof ExperimentSpineV2RepositoryConstraintError
          && err.reasonCode === 'BRANCH_ACTIVE_EXECUTION_IN_FLIGHT',
      );

      // Fail attempt -> retire branchB succeeds
      await prisma.experimentFoundationExecutionAttemptV2.update({
        where: { id: `${namespace}:att_sub` },
        data: { lifecycleState: 'failed', terminalReasonCode: 'real_provider_failed', terminalAt: nowDate },
      });
      const retiredB = await piRepo.retireBranch({
        implementation_project_id: projectId,
        validation_cycle_id: cycle2Id,
        branch_id: branchB.branchId,
        reason: 'Retired failed branch',
        actor_type: 'human',
        actor_id: 'u1',
        confirmation_record_id: null,
        retired_at: FIXED_NOW,
      });
      assert.equal(retiredB?.replayed, false);
      assert.equal(retiredB?.branch.retired_reason, 'Retired failed branch');

      // Readiness filters retired branch; lineage retains history with admitted_branch_count = 1
      const readinessRepo = new PrismaPaperImplementationCycleReadinessV2Repository(prisma);
      assert.deepEqual(
        (await readinessRepo.listAdmittedBranches(cycle2Id)).map((item) => item.branch_id),
        [branchA.branchId],
      );
      const lineageRepo = new PrismaPaperImplementationExperimentLineageV2Repository(prisma);
      const cyclesSummary = await lineageRepo.listProjectValidationCycles(projectId);
      const vc2Summary = cyclesSummary?.cycles.find((c) => c.validation_cycle_id === cycle2Id);
      assert.equal(vc2Summary?.supersedes_cycle_id, cycle1Id);
      assert.equal(vc2Summary?.branch_count, 2);
      assert.equal(vc2Summary?.admitted_branch_count, 1);

      // In-tx execution-start rejects retired branch atomically (P1-2)
      await assert.rejects(
        execRepo.startWorkflowSimulation({
          run_id: brBRun.id,
          business_idempotency_key: `${namespace}:start_after_retire`,
          request_hash: payloadHash,
          expected_run_manifest_hash: brBRun.runManifestHash,
          expected_head_acknowledgement_inbox_id: prereq.head_acknowledgement.inbox_id,
          expected_head_acknowledgement_payload_hash: prereq.head_acknowledgement.event_payload_hash,
          expected_readiness_attestation_id: prereq.readiness.readiness_attestation_id,
          expected_readiness_attestation_hash: prereq.readiness.readiness_attestation_hash,
          payloads: [],
          attempts: [],
          events: [],
          commands: [],
        }),
        (err) => err instanceof ExperimentFoundationExecutionV2ConstraintError
          && err.reasonCode === 'BRANCH_RETIRED',
      );

      // Last admitted branch cannot be retired atomically (P2-2)
      await assert.rejects(
        piRepo.retireBranch({
          implementation_project_id: projectId,
          validation_cycle_id: cycle2Id,
          branch_id: branchA.branchId,
          reason: 'Try retire last remaining branch',
          actor_type: 'human',
          actor_id: 'u1',
          confirmation_record_id: null,
          retired_at: FIXED_NOW,
        }),
        (err) => err instanceof ExperimentSpineV2RepositoryConstraintError
          && err.reasonCode === 'CANNOT_RETIRE_LAST_ADMITTED_BRANCH',
      );

      // Concurrent competing mark_superseded_cycle:true under Serializable isolation -> 1 wins, 1 gets 409 CYCLE_ALREADY_SUPERSEDED (zero 500 P2034!)
      const racePredId = `${namespace}:vc_race_pred`;
      const baseRacePredDraft = makeCycleDraft(racePredId, null);
      const racePredDraft = {
        ...baseRacePredDraft,
        validation_cycle: {
          ...baseRacePredDraft.validation_cycle,
          lifecycle_status: 'proposed' as const,
        },
      };
      await validationRepo.createValidationCycleDraft(racePredDraft);
      const [compA, compB] = await Promise.allSettled([
        validationRepo.createValidationCycleDraft({
          ...makeCycleDraft(`${namespace}:vc_race_succ_a`, racePredId),
          mark_superseded_cycle: true,
        }),
        validationRepo.createValidationCycleDraft({
          ...makeCycleDraft(`${namespace}:vc_race_succ_b`, racePredId),
          mark_superseded_cycle: true,
        }),
      ]);
      const raceFulfilled = [compA, compB].filter((r) => r.status === 'fulfilled');
      const raceRejected = [compA, compB].filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      assert.equal(raceFulfilled.length, 1, 'Exactly one competing successor must win');
      assert.equal(raceRejected.length, 1, 'Loser must reject cleanly');
      assert.ok(raceRejected[0]!.reason instanceof AppError);
      assert.equal(raceRejected[0]!.reason.statusCode, 409);
      assert.equal(raceRejected[0]!.reason.details?.reason_code, 'CYCLE_ALREADY_SUPERSEDED');

      // Conditional admission update cannot revive a superseded predecessor (P2)
      await assert.rejects(
        validationRepo.updateValidationCycle(
          { ...racePredDraft.validation_cycle, lifecycle_status: 'admitted' },
          { expectedLifecycleStatus: 'proposed' },
        ),
        (err) => err instanceof AppError
          && err.statusCode === 409
          && err.details?.reason_code === 'CYCLE_SUPERSEDED',
      );
      assert.equal(
        (await validationRepo.findValidationCycleById(projectId, racePredId))?.lifecycle_status,
        'superseded',
      );

      // In-tx execution-start rejects a superseded cycle atomically (P1)
      await prisma.paperImplementationValidationCycle.update({
        where: { id: cycle2Id },
        data: { cycleStatus: 'superseded' },
      });
      await assert.rejects(
        execRepo.startWorkflowSimulation({
          run_id: brBRun.id,
          business_idempotency_key: `${namespace}:start_after_supersede`,
          request_hash: payloadHash,
          expected_run_manifest_hash: brBRun.runManifestHash,
          expected_head_acknowledgement_inbox_id: prereq.head_acknowledgement.inbox_id,
          expected_head_acknowledgement_payload_hash: prereq.head_acknowledgement.event_payload_hash,
          expected_readiness_attestation_id: prereq.readiness.readiness_attestation_id,
          expected_readiness_attestation_hash: prereq.readiness.readiness_attestation_hash,
          payloads: [],
          attempts: [],
          events: [],
          commands: [],
        }),
        (err) => err instanceof ExperimentFoundationExecutionV2ConstraintError
          && err.reasonCode === 'CYCLE_SUPERSEDED',
      );
    } finally {
      await prisma.$disconnect();
    }
  },
);

async function seedProjectLineage(
  prisma: PrismaClient,
  foundationService: ExperimentFoundationV2Service,
  foundationFixture: Awaited<ReturnType<typeof buildExperimentFoundationD19TypedFixture>>,
  label: string,
): Promise<SeededProjectLineage> {
  const namespace = `m5-a1-${label}-${randomUUID()}`;
  const implementationProjectId = `${namespace}:project`;
  const validationCycleId = `${namespace}:cycle`;
  await prisma.paperImplementationProject.create({
    data: projectData(implementationProjectId, namespace),
  });
  await prisma.paperImplementationValidationCycle.create({
    data: validationCycleData(implementationProjectId, validationCycleId),
  });

  const piRepository = new PrismaPaperImplementationExperimentSpineV2Repository(prisma);
  const efRepository = new PrismaExperimentFoundationSpineV2Repository(prisma);
  let idSequence = 0;
  const admissionService = new PaperImplementationExperimentV2AdmissionService({
    repository: piRepository,
    scopeReader: {
      async resolveExactScope(projectId, cycleId) {
        return projectId === implementationProjectId && cycleId === validationCycleId
          ? {
            implementation_project_id: implementationProjectId,
            implementation_project_lifecycle_status: 'active',
            validation_cycle_id: validationCycleId,
            validation_cycle_lifecycle_status: 'admitted',
          }
          : null;
      },
    },
    admissionEnabled: () => true,
    cycleClosureLookup: OPEN_CYCLE_LOOKUP,
    serverActorId: 'system:m5-a1-relational',
    idFactory: (prefix) => `${namespace}:${prefix}:${idSequence += 1}`,
    now: () => FIXED_NOW,
  });
  const materializer = new ExperimentFoundationV2MaterializationService({
    repository: efRepository,
    cycleClosureLookup: OPEN_CYCLE_LOOKUP,
    readinessResolver: exactReadinessResolver(foundationService),
    now: () => FIXED_NOW,
  });
  const relay = new ExperimentV2IntegrationRelayService({
    paperImplementationRepository: piRepository,
    experimentFoundationRepository: efRepository,
    materializationConsumer: materializer,
    headConsumer: new PaperImplementationExperimentV2HeadService({
      repository: piRepository,
      cycleClosureLookup: OPEN_CYCLE_LOOKUP,
      now: () => FIXED_NOW,
    }),
    acknowledgementConsumer: new ExperimentFoundationV2AcknowledgementService({
      repository: efRepository,
      now: () => FIXED_NOW,
    }),
    evidenceTrustGatewayConsumer: { async consume() {} },
    runEvidenceProjectionConsumer: { async consume() {} },
    validationCycleClosedProjectionConsumer: { async consume() {} },
    workerId: `${namespace}:relay`,
    now: () => FIXED_NOW,
  });

  const baseRequest = admissionRequestFromD19(foundationFixture, namespace);
  const first = await admitAndDrain(
    admissionService,
    relay,
    efRepository,
    implementationProjectId,
    validationCycleId,
    baseRequest,
  );
  const second = await admitAndDrain(
    admissionService,
    relay,
    efRepository,
    implementationProjectId,
    validationCycleId,
    revisionRequest(baseRequest, namespace),
  );
  assert.equal(first.branchId, second.branchId);
  return {
    implementationProjectId,
    validationCycleId,
    branchId: second.branchId,
    revisionIds: [first.revisionId, second.revisionId],
    runIds: [first.runId, second.runId],
  };
}

async function admitAndDrain(
  admissionService: PaperImplementationExperimentV2AdmissionService,
  relay: ExperimentV2IntegrationRelayService,
  efRepository: PrismaExperimentFoundationSpineV2Repository,
  implementationProjectId: string,
  validationCycleId: string,
  request: PaperImplementationExperimentV2AdmissionRequest,
) {
  const admitted = await admissionService.admit({
    implementation_project_id: implementationProjectId,
    validation_cycle_id: validationCycleId,
    request,
    admitted_by: 'system:m5-a1-relational',
  });
  const drained = await relay.drainUntilIdle({ max_passes: 8 });
  assert.equal(drained.idle, true);
  assert.deepEqual(
    drained.failures.filter((failure) => (
      failure.event_type === 'WorkOrderRevisionAdmitted'
      || failure.event_type === 'RunManifestFrozen'
      || failure.event_type === 'BranchHeadAdvanced'
    )),
    [],
  );
  const materialization = await efRepository.findMaterializationByRevision(
    admitted.revision.work_order_revision_id,
  );
  assert.ok(materialization);
  return {
    branchId: admitted.branch.branch_id,
    revisionId: admitted.revision.work_order_revision_id,
    runId: materialization.run.run_id,
  };
}

function exactReadinessResolver(service: ExperimentFoundationV2Service) {
  return {
    async resolvePassedExactReadiness(input: {
      readiness_attestation_id: string;
      readiness_attestation_hash: string;
      target: Parameters<ExperimentFoundationV2Service['revalidateReadiness']>[0]['target'];
      ordered_dependencies:
        Parameters<ExperimentFoundationV2Service['revalidateReadiness']>[0]['expected_dependencies'];
    }) {
      const resolved = await service.revalidateReadiness({
        target: input.target,
        readiness_attestation_id: input.readiness_attestation_id,
        expected_dependencies: input.ordered_dependencies,
      });
      return resolved.attestation.attestation_hash === input.readiness_attestation_hash
        ? {
          attestation: resolved.attestation,
          ordered_dependencies: resolved.dependencies.map((row) => row.dependency),
        }
        : null;
    },
  };
}

function admissionRequestFromD19(
  fixture: Awaited<ReturnType<typeof buildExperimentFoundationD19TypedFixture>>,
  namespace: string,
): PaperImplementationExperimentV2AdmissionRequest {
  const readiness = fixture.evaluation_protocol_readiness;
  const metric = fixture.metric_definitions[0]!;
  assert.equal(metric.asset_type, 'MetricDefinition');
  return {
    branch_key: 'main',
    branch_frame: {
      frame_schema_version: 'v1',
      display_name: 'Shared-key M5-A1 relational branch',
      scientific_intent: 'Prove project-scoped experiment lineage isolation.',
      comparison_role: 'primary',
      parent_branch_key: null,
    },
    work_order_revision: {
      work_order_schema_version: 'v1',
      title: 'M5-A1 lineage revision 1',
      objective: 'Materialize a complete project-scoped lineage.',
      readiness_attestation_id: readiness.attestation.readiness_attestation_id,
      readiness_attestation_hash: readiness.attestation.attestation_hash,
      asset_dependencies: [
        ...readiness.dependencies.map((row) => row.dependency),
        readiness.attestation.target,
      ],
      run_policy: {
        max_attempts_per_cell: 1,
        timeout_seconds: 60,
      },
    },
    exact_cells: [1, 2].map((ordinal) => ({
      cell_key: `shared-cell-${ordinal}`,
      seed: ordinal,
      repeat_index: ordinal - 1,
      parameters: [{ name: 'ordinal', value: ordinal }],
      required_result_contract: {
        metrics: [{
          metric_definition: {
            ...metric,
            asset_type: 'MetricDefinition' as const,
          },
          required_cardinality: 1,
        }],
        artifacts: [{
          artifact_kind: 'text_pipeline_stats',
          required_cardinality: 1,
        }],
      },
    })),
    business_idempotency_key: `${namespace}:admit:1`,
  };
}

function revisionRequest(
  base: PaperImplementationExperimentV2AdmissionRequest,
  namespace: string,
): PaperImplementationExperimentV2AdmissionRequest {
  return {
    ...structuredClone(base),
    work_order_revision: {
      ...structuredClone(base.work_order_revision),
      title: 'M5-A1 lineage revision 2',
    },
    exact_cells: base.exact_cells.map((cell) => ({
      ...structuredClone(cell),
      seed: cell.seed + 100,
    })),
    business_idempotency_key: `${namespace}:admit:2`,
  };
}

function projectData(
  implementationProjectId: string,
  namespace: string,
): Prisma.PaperImplementationProjectUncheckedCreateInput {
  return {
    id: implementationProjectId,
    intakeSnapshotId: `${namespace}:intake`,
    titleCardId: `${namespace}:title-card`,
    paperProjectBridgeId: `${namespace}:bridge`,
    bridgePayloadHash: hash('a'),
    lifecycleStatus: 'active',
    freshnessStatus: 'fresh',
    sourceStatus: 'active',
    versionNumber: 1,
    createdBy: 'm5-a1-relational-test',
    createdAt: new Date(FIXED_NOW),
    updatedAt: new Date(FIXED_NOW),
  };
}

function validationCycleData(
  implementationProjectId: string,
  validationCycleId: string,
): Prisma.PaperImplementationValidationCycleUncheckedCreateInput {
  return {
    id: validationCycleId,
    implementationProjectId,
    inputSnapshotId: `${validationCycleId}:input`,
    targetRefType: 'paper_project',
    targetRefId: 'shared-target',
    targetVersionId: 'shared-version',
    target: {},
    triggerType: 'integration_test',
    trigger: {},
    cycleType: 'experiment',
    validationQuestion: 'Does M5-A1 isolate project lineage reads?',
    validationFrame: {},
    context: {},
    criteria: {},
    budgetId: `${validationCycleId}:budget`,
    budget: {},
    expectedInformationGain: 'medium',
    cycleStatus: 'admitted',
    executionStatus: 'not_started',
    outputs: {},
    confirmationLevel: 'confirmed',
    createdBy: 'm5-a1-relational-test',
    createdAt: new Date(FIXED_NOW),
    updatedAt: new Date(FIXED_NOW),
    admittedAt: new Date(FIXED_NOW),
  };
}

function hash(character: string): string {
  return `sha256:${character.repeat(64)}`;
}
