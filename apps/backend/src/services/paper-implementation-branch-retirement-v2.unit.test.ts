import assert from 'node:assert/strict';
import test from 'node:test';

import {
  serverHashPaperImplementationExperimentV2WorkOrderRevision,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import type {
  PaperImplementationExperimentV2AdmissionRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-v2-contracts';

import { AppError } from '../errors/app-error.js';
import {
  InMemoryPaperImplementationExperimentSpineV2Repository,
} from '../repositories/in-memory-experiment-spine-v2-repository.js';
import {
  InMemoryExperimentFoundationExecutionV2Repository,
} from '../repositories/in-memory-experiment-foundation-execution-v2-repository.js';
import {
  InMemoryPaperImplementationCycleReadinessV2Repository,
  type PaperImplementationCycleReadinessV2Branch,
} from '../repositories/paper-implementation-cycle-readiness-v2.repository.js';
import {
  InMemoryPaperImplementationExperimentLineageV2Repository,
} from '../repositories/in-memory-paper-implementation-experiment-lineage-v2-repository.js';
import { PaperImplementationExperimentV2AdmissionService } from './paper-implementation-experiment-v2-admission-service.js';
import { PaperImplementationCycleReadinessV2Service } from './paper-implementation-cycle-readiness-v2-service.js';
import { PaperImplementationExperimentLineageV2Service } from './paper-implementation-experiment-lineage-v2-service.js';
import { PaperImplementationScientificHandoffReader } from './paper-implementation-scientific-handoff-reader.js';
import { PaperImplementationScientificContinuationOwnerStateReader } from './paper-implementation-scientific-continuation-owner-state-reader.js';
import { ExperimentFoundationExecutionV2ConstraintError } from '../repositories/experiment-foundation-execution-v2.repository.js';

const NOW = '2026-12-05T10:00:00.000Z';
const PROJECT_ID = 'pi_proj_retire_01';
const CYCLE_ID = 'vc_retire_01';
const HASH_A = `sha256:${'a'.repeat(64)}`;
const HASH_B = `sha256:${'b'.repeat(64)}`;
const HASH_C = `sha256:${'c'.repeat(64)}`;
const HASH_D = `sha256:${'d'.repeat(64)}`;

function admissionRequest(branchKey: string, businessKey: string): PaperImplementationExperimentV2AdmissionRequest {
  return {
    branch_key: branchKey,
    branch_frame: {
      frame_schema_version: 'v1',
      display_name: `Branch ${branchKey}`,
      scientific_intent: 'Test branch retirement invariants',
      comparison_role: branchKey === 'primary' ? 'primary' : 'baseline',
      parent_branch_key: null,
    },
    work_order_revision: {
      work_order_schema_version: 'v1',
      title: `Work order ${branchKey}`,
      objective: 'Verify branch retirement behavior',
      readiness_attestation_id: 'ra_01',
      readiness_attestation_hash: HASH_A,
      asset_dependencies: [
        {
          asset_type: 'EvaluationProtocol',
          logical_id: 'ep_01',
          revision_id: 'ep_rev_01',
          revision_sequence: 1,
          content_hash: HASH_B,
        },
        {
          asset_type: 'MetricDefinition',
          logical_id: 'metric_acc',
          revision_id: 'metric_acc_rev_1',
          revision_sequence: 1,
          content_hash: HASH_C,
        },
      ],
      run_policy: { max_attempts_per_cell: 2, timeout_seconds: 600 },
    },
    exact_cells: [
      {
        cell_key: 'cell-a',
        seed: 1,
        repeat_index: 0,
        parameters: [{ name: 'lr', value: 0.01 }],
        required_result_contract: {
          metrics: [
            {
              metric_definition: {
                asset_type: 'MetricDefinition',
                logical_id: 'metric_acc',
                revision_id: 'metric_acc_rev_1',
                revision_sequence: 1,
                content_hash: HASH_C,
              },
              required_cardinality: 1,
            },
          ],
          artifacts: [],
        },
      },
    ],
    business_idempotency_key: businessKey,
  };
}

test('branch retirement fences last-branch, active execution, closed cycle, CAS, replay, and blocks future admission & execution-start', async () => {
  let cycleClosed = false;
  const activeAttemptBranches = new Set<string>();
  const spine = new InMemoryPaperImplementationExperimentSpineV2Repository({
    isCycleClosed: () => cycleClosed,
    hasActiveRealAttemptsForBranch: (branchId) => activeAttemptBranches.has(branchId),
  });
  let seq = 0;
  const service = new PaperImplementationExperimentV2AdmissionService({
    repository: spine,
    scopeReader: {
      async resolveExactScope(projectId, cycleId) {
        if (projectId !== PROJECT_ID || cycleId !== CYCLE_ID) return null;
        return {
          implementation_project_id: PROJECT_ID,
          implementation_project_lifecycle_status: 'active',
          validation_cycle_id: CYCLE_ID,
          validation_cycle_lifecycle_status: 'admitted',
        };
      },
    },
    admissionEnabled: () => true,
    cycleClosureLookup: { isCycleClosed: async () => cycleClosed },
    idFactory: (prefix) => `${prefix}_${++seq}`,
    now: () => NOW,
  });

  // 1. Admit branch A; retiring sole remaining admitted branch must fail atomically
  const admittedA = await service.admit({
    implementation_project_id: PROJECT_ID,
    validation_cycle_id: CYCLE_ID,
    request: admissionRequest('primary', 'key_a_1'),
    admitted_by: 'system:paper-implementation-experiment-v2-admission',
  });
  await assert.rejects(
    service.retireBranch({
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: CYCLE_ID,
      branch_id: admittedA.branch.branch_id,
      request: { reason: 'Attempt to retire sole branch' },
    }),
    (error) => error instanceof AppError
      && error.statusCode === 409
      && error.details?.reason_code === 'CANNOT_RETIRE_LAST_ADMITTED_BRANCH',
  );

  // 2. Admit branch B; retiring branch B while active real attempt is in flight fails
  const admittedB = await service.admit({
    implementation_project_id: PROJECT_ID,
    validation_cycle_id: CYCLE_ID,
    request: admissionRequest('stale-candidate', 'key_b_1'),
    admitted_by: 'system:paper-implementation-experiment-v2-admission',
  });
  activeAttemptBranches.add(admittedB.branch.branch_id);
  await assert.rejects(
    service.retireBranch({
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: CYCLE_ID,
      branch_id: admittedB.branch.branch_id,
      request: { reason: 'Retire while submitted attempt active' },
    }),
    (error) => error instanceof AppError
      && error.statusCode === 409
      && error.details?.reason_code === 'BRANCH_ACTIVE_EXECUTION_IN_FLIGHT',
  );
  activeAttemptBranches.clear();

  // 3. Wrong expected_branch_state_version fails CAS
  await assert.rejects(
    service.retireBranch({
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: CYCLE_ID,
      branch_id: admittedB.branch.branch_id,
      request: {
        reason: 'Superseded by primary branch',
        expected_branch_state_version: admittedB.branch.state_version + 99,
      },
    }),
    (error) => error instanceof AppError
      && error.statusCode === 409
      && error.details?.reason_code === 'BRANCH_CURRENT_REVISION_CAS_CONFLICT',
  );

  // 4. Retiring branch B succeeds, increments state_version, supports exact replay, rejects divergent replay
  const retired = await service.retireBranch({
    implementation_project_id: PROJECT_ID,
    validation_cycle_id: CYCLE_ID,
    branch_id: admittedB.branch.branch_id,
    request: {
      reason: 'Superseded by primary branch',
      expected_branch_state_version: admittedB.branch.state_version,
      actor_type: 'human',
      actor_id: 'researcher_1',
    },
  });
  assert.equal(retired.replayed, false);
  assert.equal(retired.branch.state_version, admittedB.branch.state_version + 1);
  assert.equal(retired.branch.retired_at, NOW);
  assert.equal(retired.branch.retired_reason, 'Superseded by primary branch');

  const replayed = await service.retireBranch({
    implementation_project_id: PROJECT_ID,
    validation_cycle_id: CYCLE_ID,
    branch_id: admittedB.branch.branch_id,
    request: {
      reason: 'Superseded by primary branch',
      actor_type: 'human',
      actor_id: 'researcher_1',
    },
  });
  assert.equal(replayed.replayed, true);

  await assert.rejects(
    service.retireBranch({
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: CYCLE_ID,
      branch_id: admittedB.branch.branch_id,
      request: { reason: 'Different reason' },
    }),
    (error) => error instanceof AppError
      && error.statusCode === 409
      && error.details?.reason_code === 'BRANCH_ALREADY_RETIRED',
  );

  // 5. New admission on retired branch fails with BRANCH_RETIRED (while exact replay still succeeds)
  const exactOldAdmissionReplay = await service.admit({
    implementation_project_id: PROJECT_ID,
    validation_cycle_id: CYCLE_ID,
    request: admissionRequest('stale-candidate', 'key_b_1'),
    admitted_by: 'system:paper-implementation-experiment-v2-admission',
  });
  assert.equal(exactOldAdmissionReplay.replayed, true);

  await assert.rejects(
    service.admit({
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: CYCLE_ID,
      request: admissionRequest('stale-candidate', 'key_b_new_after_retire'),
      admitted_by: 'system:paper-implementation-experiment-v2-admission',
    }),
    (error) => error instanceof AppError
      && error.statusCode === 409
      && error.details?.reason_code === 'BRANCH_RETIRED',
  );

  // 6. Execution-start repository transaction atomically rechecks BRANCH_RETIRED
  const executionRepo = new InMemoryExperimentFoundationExecutionV2Repository({
    isBranchRetired: async (branchId) => Boolean((await spine.findBranchById(branchId))?.retired_at),
    realProviderPrerequisiteResolver: async () => ({
      run: {
        run_id: 'run_retired_branch_1',
        run_manifest_hash: HASH_D,
        external_pi_implementation_project_id: PROJECT_ID,
        external_pi_validation_cycle_id: CYCLE_ID,
        external_pi_branch_id: admittedB.branch.branch_id,
        external_pi_branch_key: 'stale-candidate',
        external_pi_work_order_revision_id: admittedB.revision.work_order_revision_id,
        external_pi_work_order_revision_hash: admittedB.revision.content_hash,
        external_pi_branch_revision_sequence: 1,
        run_recipe_id: 'recipe_1',
        version_lock_id: 'lock_1',
        cell_count: 1,
        frozen_at: NOW,
      },
      run_recipe_id: 'recipe_1',
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: CYCLE_ID,
      external_pi_branch_id: admittedB.branch.branch_id,
      readiness: {
        readiness_attestation_id: 'ra_01',
        readiness_attestation_hash: HASH_A,
        target: { asset_type: 'EvaluationProtocol', logical_id: 'ep_01', revision_id: 'ep_rev_01', revision_sequence: 1, content_hash: HASH_B },
        ordered_dependencies: [],
        evaluator_profile_version: 'v1',
        evaluator_profile_hash: HASH_A,
        dependency_manifest_hash: HASH_A,
        outcome: 'ready',
      },
      head_acknowledgement: {
        inbox_id: 'inbox_1',
        event_id: 'evt_1',
        event_payload_hash: HASH_A,
        implementation_project_id: PROJECT_ID,
        validation_cycle_id: CYCLE_ID,
        branch_id: admittedB.branch.branch_id,
        work_order_revision_id: admittedB.revision.work_order_revision_id,
        work_order_revision_hash: admittedB.revision.content_hash,
        revision_sequence: 1,
        run_id: 'run_retired_branch_1',
        run_manifest_hash: HASH_D,
        processed_at: NOW,
      },
      latest_branch_head_acknowledgement: {
        inbox_id: 'inbox_1',
        event_id: 'evt_1',
        event_payload_hash: HASH_A,
        implementation_project_id: PROJECT_ID,
        validation_cycle_id: CYCLE_ID,
        branch_id: admittedB.branch.branch_id,
        work_order_revision_id: admittedB.revision.work_order_revision_id,
        work_order_revision_hash: admittedB.revision.content_hash,
        revision_sequence: 1,
        run_id: 'run_retired_branch_1',
        run_manifest_hash: HASH_D,
        processed_at: NOW,
      },
      cells: [],
    }),
  });
  await assert.rejects(
    executionRepo.startRealProviderExecution({
      run_id: 'run_retired_branch_1',
      business_idempotency_key: 'start_after_retire_1',
      request_hash: HASH_A,
      expected_run_manifest_hash: HASH_D,
      expected_head_acknowledgement_inbox_id: 'inbox_1',
      expected_head_acknowledgement_payload_hash: HASH_A,
      expected_readiness_attestation_id: 'ra_01',
      expected_readiness_attestation_hash: HASH_A,
      payloads: [],
      attempts: [],
      events: [],
      commands: [],
    }),
    (error) => error instanceof ExperimentFoundationExecutionV2ConstraintError
      && error.reasonCode === 'BRANCH_RETIRED',
  );

  // 7. Closed cycle rejects branch retirement
  cycleClosed = true;
  await assert.rejects(
    service.retireBranch({
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: CYCLE_ID,
      branch_id: admittedA.branch.branch_id,
      request: { reason: 'Retire on closed cycle' },
    }),
    (error) => error instanceof AppError
      && error.statusCode === 409
      && error.details?.reason_code === 'CYCLE_ALREADY_CLOSED',
  );
});

test('retiring 1 of 2 branches invalidates stale closure watermark and excludes retired history from handoff, lineage action context, and continuation', async () => {
  const branchA: PaperImplementationCycleReadinessV2Branch = {
    branch_id: 'branch_a',
    branch_key: 'primary',
    current_admitted_revision_id: 'rev_a_1',
    current_admitted_revision_hash: HASH_A,
    current_admitted_revision_sequence: 1,
    head_revision_id: 'rev_a_1',
    head_revision_sequence: 1,
    head_run_id: 'run_a_1',
    head_run_manifest_hash: HASH_B,
  };
  const branchB: PaperImplementationCycleReadinessV2Branch = {
    branch_id: 'branch_b',
    branch_key: 'stale',
    current_admitted_revision_id: 'rev_b_1',
    current_admitted_revision_hash: HASH_C,
    current_admitted_revision_sequence: 1,
    head_revision_id: 'rev_b_1',
    head_revision_sequence: 1,
    head_run_id: 'run_b_1',
    head_run_manifest_hash: HASH_D,
  };

  const makeReadiness = (retiredB: boolean) => new PaperImplementationCycleReadinessV2Service({
    repository: new InMemoryPaperImplementationCycleReadinessV2Repository({
      cycles: [{
        validation_cycle_id: CYCLE_ID,
        implementation_project_id: PROJECT_ID,
        lifecycle_status: 'admitted',
        expected_cycle_version: 0,
      }],
      branches: {
        [CYCLE_ID]: [
          branchA,
          { ...branchB, ...(retiredB ? { retired_at: NOW } : {}) },
        ],
      },
      runs: [
        {
          validation_cycle_id: CYCLE_ID,
          run_id: 'run_a_1',
          run_manifest_hash: HASH_B,
          external_pi_branch_id: 'branch_a',
          external_pi_work_order_revision_id: 'rev_a_1',
          external_pi_work_order_revision_hash: HASH_A,
          external_pi_revision_sequence: 1,
          head_acknowledged: true,
          cells: [{
            ordinal: 1,
            run_cell_id: 'cell_a_1',
            cell_key: 'c1',
            attempts: [{
              execution_attempt_id: 'att_a_1',
              attempt_sequence: 1,
              lifecycle_state: 'succeeded',
              execution_mode: 'real_provider',
              provenance: 'real_provider',
            }],
            complete_result: {
              result_id: 'res_a_1',
              result_content_hash: HASH_A,
              execution_attempt_id: 'att_a_1',
              provenance: 'real_provider',
            },
          }],
        },
        {
          validation_cycle_id: CYCLE_ID,
          run_id: 'run_b_1',
          run_manifest_hash: HASH_D,
          external_pi_branch_id: 'branch_b',
          external_pi_work_order_revision_id: 'rev_b_1',
          external_pi_work_order_revision_hash: HASH_C,
          external_pi_revision_sequence: 1,
          head_acknowledged: true,
          cells: [{
            ordinal: 1,
            run_cell_id: 'cell_b_1',
            cell_key: 'c1',
            attempts: [{
              execution_attempt_id: 'att_b_1',
              attempt_sequence: 1,
              lifecycle_state: 'failed',
              execution_mode: 'real_provider',
              provenance: 'real_provider',
            }],
            complete_result: null,
          }],
        },
      ],
      evidence_units: [{
        validation_cycle_id: CYCLE_ID,
        branch_id: 'branch_a',
        work_order_revision_id: 'rev_a_1',
        work_order_revision_hash: HASH_A,
        branch_revision_sequence: 1,
        run_id: 'run_a_1',
        run_manifest_hash: HASH_B,
        run_evidence_unit_id: 'reu_a_1',
        content_hash: HASH_A,
      }],
    }),
  });

  const before = await makeReadiness(false).evaluate(CYCLE_ID);
  const after = await makeReadiness(true).evaluate(CYCLE_ID);
  assert.equal(before.watermark.ordered_branches.length, 2);
  assert.equal(after.watermark.ordered_branches.length, 1);
  assert.equal(after.watermark.ordered_branches[0]?.branch_id, 'branch_a');
  assert.notEqual(
    before.watermark.closure_input_hash,
    after.watermark.closure_input_hash,
    'Retiring a branch must change closure_input_hash and invalidate stale pre-retirement closure proposals',
  );
  assert.equal(after.status, 'ready_with_evidence');

  // Read-only lineage keeps retired branch history while action context, handoff, and continuation exclude it
  const lineageRepo = new InMemoryPaperImplementationExperimentLineageV2Repository({
    projects: [PROJECT_ID],
    project_cycles: [{
      implementation_project_id: PROJECT_ID,
      cycles: [{
        validation_cycle_id: CYCLE_ID,
        lifecycle_status: 'admitted',
        supersedes_cycle_id: 'vc_prev_00',
        target_ref_type: 'motive_assertion',
        target_ref_id: 'assert_1',
        target_version_id: null,
        created_at: NOW,
        closure: { closed: false, kind: null, disposition: null, closed_at: null },
        branch_count: 2,
        admitted_branch_count: 1,
        total_run_count: 2,
        active_real_attempt_count: 0,
      }],
    }],
    cycle_lineages: [{
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: CYCLE_ID,
      lifecycle_status: 'admitted',
      supersedes_cycle_id: 'vc_prev_00',
      target_ref_type: 'motive_assertion',
      target_ref_id: 'assert_1',
      target_version_id: null,
      created_at: NOW,
      closure: { closed: false, kind: null, disposition: null, closed_at: null },
      branches: [
        {
          branch_id: 'branch_a',
          branch_key: 'primary',
          parent_branch_key: null,
          current_admitted_revision_id: 'rev_a_1',
          current_admitted_revision_hash: HASH_A,
          current_admitted_revision_sequence: 1,
          head_revision_id: 'rev_a_1',
          head_revision_sequence: 1,
          head_run_id: 'run_a_1',
          head_run_manifest_hash: HASH_B,
          head_run: {
            run_id: 'run_a_1',
            run_manifest_hash: HASH_B,
            external_pi_branch_id: 'branch_a',
            external_pi_work_order_revision_id: 'rev_a_1',
            external_pi_work_order_revision_hash: HASH_A,
            external_pi_revision_sequence: 1,
            head_acknowledged: true,
            cells: [{
              run_cell_id: 'cell_a_1',
              ordinal: 1,
              cell_key: 'c1',
              training_task_spec_id: 'spec_a_1',
              training_task_spec_hash: HASH_A,
            }],
            attempts: [{
              execution_attempt_id: 'att_a_1',
              run_cell_id: 'cell_a_1',
              attempt_sequence: 1,
              execution_mode: 'real_provider',
              lifecycle_state: 'succeeded',
              terminal_reason_code: null,
              updated_at: NOW,
              collection: { collection_state: 'collected', output_kinds: ['scientific_result_manifest'] },
            }],
          },
        },
        {
          branch_id: 'branch_b',
          branch_key: 'stale',
          parent_branch_key: null,
          retired_at: NOW,
          retired_reason: 'Failed smoke run; replaced by primary',
          current_admitted_revision_id: 'rev_b_1',
          current_admitted_revision_hash: HASH_C,
          current_admitted_revision_sequence: 1,
          head_revision_id: 'rev_b_1',
          head_revision_sequence: 1,
          head_run_id: 'run_b_1',
          head_run_manifest_hash: HASH_D,
          head_run: {
            run_id: 'run_b_1',
            run_manifest_hash: HASH_D,
            external_pi_branch_id: 'branch_b',
            external_pi_work_order_revision_id: 'rev_b_1',
            external_pi_work_order_revision_hash: HASH_C,
            external_pi_revision_sequence: 1,
            head_acknowledged: true,
            cells: [{
              run_cell_id: 'cell_b_1',
              ordinal: 1,
              cell_key: 'c1',
              training_task_spec_id: 'spec_b_1',
              training_task_spec_hash: HASH_C,
            }],
            attempts: [{
              execution_attempt_id: 'att_b_1',
              run_cell_id: 'cell_b_1',
              attempt_sequence: 1,
              execution_mode: 'real_provider',
              lifecycle_state: 'failed',
              terminal_reason_code: 'execution_failed',
              updated_at: NOW,
              collection: null,
            }],
          },
        },
      ],
    }],
  });

  const lineageService = new PaperImplementationExperimentLineageV2Service({ repository: lineageRepo });
  const lineageView = await lineageService.getValidationCycleExperimentLineage(PROJECT_ID, CYCLE_ID);
  assert.equal(lineageView.validation_cycle.supersedes_cycle_id, 'vc_prev_00');
  assert.equal(lineageView.branches.length, 2, 'Read-only lineage preserves retired branch history');
  assert.equal(lineageView.branches.find((b) => b.branch_id === 'branch_b')?.retired_at, NOW);

  const actionContext = await lineageService.getValidationCycleActionContext(PROJECT_ID, CYCLE_ID);
  assert.deepEqual(
    actionContext.effective_heads.map((head) => head.branch_id),
    ['branch_a'],
    'Action context excludes retired branches',
  );

  // Handoff reader ignores retired branch_b even though its validation report failed
  const handoffReader = new PaperImplementationScientificHandoffReader({
    invocations: {
      listPreparationIds: async () => ['prep_1'],
      listByCycle: async () => [],
    } as never,
    readiness: makeReadiness(true),
    context: {
      resolve: async () => ({
        context: { schema_version: 'test' },
        authoritative_sources: [{
          source_ref: { ref_type: 'run_evidence_unit', ref_id: 'reu_a_1', title_card_id: null, version_id: HASH_A },
          source_hash: HASH_A,
        }],
      }),
    } as never,
    lineage: lineageRepo,
    scientific: {
      loadValidationByRunId: async (runId) => ({
        report: {
          status: runId === 'run_a_1' ? 'passed' : 'failed',
        },
      }) as never,
      loadSourceBoundRunResults: async () => [],
      resolveEvaluationProtocol: async () => ({} as never),
    },
    closure: {
      findStoredClosureByCycle: async () => null,
    } as never,
    packets: {
      listResultInterpretationPackets: async () => [],
    },
    enabled: () => true,
  });
  const handoff = await handoffReader.read(PROJECT_ID, CYCLE_ID);
  assert.equal(handoff?.state, 'interpretation_ready', 'Retired failed branch must not cause scientific_validation_failed');
  assert.equal(handoff?.expected_closure_watermark_hash, after.watermark.closure_input_hash);

  // Continuation owner-state reader sees 1 active branch (no AMBIGUOUS_EXPERIMENT_BRANCH)
  const continuationReader = new PaperImplementationScientificContinuationOwnerStateReader({
    projectRepository: {
      findProjectById: async () => ({ implementation_project_id: PROJECT_ID, lifecycle_status: 'active' }),
    } as never,
    motiveRepository: {
      findMotiveSet: async () => ({ active_motive_count: 1 }),
    } as never,
    coordinatorReader: {
      listCoordinatorRunsByProject: async () => [],
    },
    validationRepository: {
      listValidationCycles: async () => [{
        validation_cycle_id: CYCLE_ID,
        implementation_project_id: PROJECT_ID,
        lifecycle_status: 'admitted',
        created_at: NOW,
        updated_at: NOW,
      }] as never,
    },
    experimentLineageRepository: lineageRepo,
    experimentSpineRepository: {
      findRevisionBundle: async (branchId) => ({
        branch: { branch_id: branchId },
        revision: {
          work_order_revision_id: 'rev_a_1',
          work_order_revision: {
            work_order_schema_version: 'v1',
            title: 'x',
            objective: 'y',
            readiness_attestation_id: 'ra_01',
            readiness_attestation_hash: HASH_A,
            asset_dependencies: [],
            run_policy: { max_attempts_per_cell: 1, timeout_seconds: 60 },
          },
          content_hash: serverHashPaperImplementationExperimentV2WorkOrderRevision({
            work_order_schema_version: 'v1',
            title: 'x',
            objective: 'y',
            readiness_attestation_id: 'ra_01',
            readiness_attestation_hash: HASH_A,
            asset_dependencies: [],
            run_policy: { max_attempts_per_cell: 1, timeout_seconds: 60 },
          }),
        },
      }) as never,
    },
    closureReader: { findStoredClosureByCycle: async () => null } as never,
    resultClaimDossierRepository: {
      listResultInterpretationPackets: async () => [],
      listClaimCandidates: async () => [],
      listImplementationDossiers: async () => [],
    },
    scientificValidationRepository: {
      loadValidationByRunId: async () => null,
      loadSourceBoundRunResults: async () => [],
    } as never,
    executionCapability: async () => ({ available: false, reason_code: null }),
  });

  const ownerState = await continuationReader.read(PROJECT_ID);
  assert.equal(ownerState.experiment?.admitted_branch_count, 1, 'Continuation reader counts only non-retired branches');
  assert.equal(ownerState.experiment?.branch_id, 'branch_a');

  await assert.rejects(
    continuationReader.read(PROJECT_ID, { validation_cycle_id: CYCLE_ID, experiment_branch_id: 'branch_b' }),
    (error) => error instanceof AppError && error.details?.reason_code === 'BRANCH_RETIRED',
  );
});
