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
import { PaperImplementationSemanticCandidateV2Service } from './paper-implementation-semantic-candidate-v2-service.js';
import { PaperImplementationScientificHandoffReader } from './paper-implementation-scientific-handoff-reader.js';
import { PaperImplementationScientificContinuationOwnerStateReader } from './paper-implementation-scientific-continuation-owner-state-reader.js';
import Fastify from 'fastify';
import { PaperImplementationScientificContinuationService } from './paper-implementation-scientific-continuation-service.js';
import { InMemoryPaperImplementationValidationRepository } from '../repositories/in-memory-paper-implementation-validation-repository.js';
import { InMemoryExperimentFoundationExecutionAuthorizationV2Repository } from '../repositories/in-memory-experiment-foundation-execution-authorization-v2-repository.js';
import { ExperimentFoundationRealProviderIntakeV2Service } from './experiment-foundation-real-provider-intake-v2-service.js';
import { createHfJobsExecutionFixture, issueHfJobsTestAuthorization } from './experiment-foundation-hf-jobs-v1-test-fixture.js';
import { PaperImplementationExperimentV2Controller } from '../controllers/paper-implementation-experiment-v2-controller.js';
import { registerPaperImplementationExperimentV2Routes } from '../routes/paper-implementation-experiment-v2-routes.js';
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

  // Preparation continuation MUST check retirement BEFORE preparations.advance or scientificFinalizer.finalize runs (zero side effects),
  // while read-only inspect remains available.
  let advanceCalls = 0;
  let finalizeCalls = 0;
  const retiredPrepReceipt = {
    preparation_id: 'prep_retired_branch_1',
    completed_branch_id: 'branch_b',
    completed_revision_id: 'rev_b_1',
    last_error_code: null,
  };
  const continuationService = new PaperImplementationScientificContinuationService({
    ownerStateReader: continuationReader,
    coordinator: { advance: async () => undefined },
    preparations: {
      get: async () => retiredPrepReceipt,
      advance: async () => {
        advanceCalls += 1;
        return { receipt: retiredPrepReceipt, blocker: null };
      },
    } as never,
    scientificFinalizer: {
      finalize: async () => {
        finalizeCalls += 1;
        return { blocker: null };
      },
    } as never,
  });
  await assert.rejects(
    continuationService.continue({
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: CYCLE_ID,
      preparation_id: 'prep_retired_branch_1',
    }),
    (error) => error instanceof AppError && error.details?.reason_code === 'BRANCH_RETIRED',
  );
  assert.equal(advanceCalls, 0, 'Retired branch must block before preparations.advance executes');
  assert.equal(finalizeCalls, 0, 'Retired branch must block before scientificFinalizer.finalize executes');

  // Pending preparation (completed_branch_id === null, branch_key === 'stale') targeting a retired branch
  // MUST also block BEFORE preparations.advance executes (Astra Pass 2 finding #5).
  const pendingRetiredPrepReceipt = {
    preparation_id: 'prep_pending_retired_branch_key',
    branch_key: 'stale',
    completed_branch_id: null,
    completed_revision_id: null,
    last_error_code: null,
  };
  let pendingAdvanceCalls = 0;
  const pendingContinuationService = new PaperImplementationScientificContinuationService({
    ownerStateReader: continuationReader,
    coordinator: { advance: async () => undefined },
    preparations: {
      get: async () => pendingRetiredPrepReceipt,
      advance: async () => {
        pendingAdvanceCalls += 1;
        return { receipt: pendingRetiredPrepReceipt, blocker: null };
      },
    } as never,
    scientificFinalizer: {
      finalize: async () => ({ blocker: null }),
    } as never,
  });
  await assert.rejects(
    pendingContinuationService.continue({
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: CYCLE_ID,
      preparation_id: 'prep_pending_retired_branch_key',
    }),
    (error) => error instanceof AppError && error.details?.reason_code === 'BRANCH_RETIRED',
  );
  assert.equal(
    pendingAdvanceCalls,
    0,
    'Pending preparation targeting a retired branch_key must block before preparations.advance executes',
  );

  const inspected = await continuationService.inspect({
    implementation_project_id: PROJECT_ID,
    validation_cycle_id: CYCLE_ID,
    preparation_id: 'prep_retired_branch_1',
  });
  assert.ok(inspected.status);
});

test('Phase 2 Astra hardening: semantic cycle-header parity with successor cycle, conditional admission vs supersession, in-tx CYCLE_SUPERSEDED fence, and HTTP retirement CAS fence', async () => {
  // 1. Semantic cycle-header parity succeeds when a project contains a successor cycle carrying supersedes_cycle_id.
  const lineageRepo = new InMemoryPaperImplementationExperimentLineageV2Repository({
    projects: [PROJECT_ID],
    project_cycles: [{
      implementation_project_id: PROJECT_ID,
      cycles: [
        {
          validation_cycle_id: 'vc_pred_1',
          lifecycle_status: 'superseded',
          target_ref_type: 'core_motive_version',
          target_ref_id: 'cmv_1',
          target_version_id: 'v1',
          created_at: '2026-12-05T09:00:00.000Z',
          closure: { closed: false, kind: null, disposition: null, closed_at: null },
          branch_count: 0,
          admitted_branch_count: 0,
          total_run_count: 0,
          active_real_attempt_count: 0,
        },
        {
          validation_cycle_id: 'vc_succ_2',
          lifecycle_status: 'admitted',
          supersedes_cycle_id: 'vc_pred_1',
          target_ref_type: 'core_motive_version',
          target_ref_id: 'cmv_1',
          target_version_id: 'v1',
          created_at: NOW,
          closure: { closed: false, kind: null, disposition: null, closed_at: null },
          branch_count: 0,
          admitted_branch_count: 0,
          total_run_count: 0,
          active_real_attempt_count: 0,
        },
      ],
    }],
    cycle_lineages: [
      {
        implementation_project_id: PROJECT_ID,
        validation_cycle_id: 'vc_pred_1',
        lifecycle_status: 'superseded',
        target_ref_type: 'core_motive_version',
        target_ref_id: 'cmv_1',
        target_version_id: 'v1',
        created_at: '2026-12-05T09:00:00.000Z',
        closure: { closed: false, kind: null, disposition: null, closed_at: null },
        branches: [],
      },
      {
        implementation_project_id: PROJECT_ID,
        validation_cycle_id: 'vc_succ_2',
        lifecycle_status: 'admitted',
        supersedes_cycle_id: 'vc_pred_1',
        target_ref_type: 'core_motive_version',
        target_ref_id: 'cmv_1',
        target_version_id: 'v1',
        created_at: NOW,
        closure: { closed: false, kind: null, disposition: null, closed_at: null },
        branches: [],
      },
    ],
  });
  const lineageService = new PaperImplementationExperimentLineageV2Service({ repository: lineageRepo });
  const semanticService = new PaperImplementationSemanticCandidateV2Service({
    structuredLineageReader: lineageService,
  });
  const docs = await semanticService.listAuthorizedDocuments(PROJECT_ID);
  assert.equal(docs.length, 2);
  const succDoc = docs.find((doc) => (
    doc.content.source_type === 'validation_cycle'
    && doc.content.validation_cycle.validation_cycle_id === 'vc_succ_2'
  ));
  assert.ok(succDoc);
  assert.equal(
    succDoc.content.source_type === 'validation_cycle' ? succDoc.content.validation_cycle.supersedes_cycle_id : undefined,
    'vc_pred_1',
  );

  // 2. Conditional admission update cannot revive a proposed predecessor that was concurrently superseded.
  const validationRepo = new InMemoryPaperImplementationValidationRepository();
  const emptyIncludedRefs = {
    motive_version_refs: [],
    board_version_refs: [],
    evidence_refs: [],
    route_refs: [],
    work_order_refs: [],
    result_packet_refs: [],
    experiment_plan_light_refs: [],
  };
  const predSnapshot = {
    input_snapshot_id: 'snap_pred',
    implementation_project_id: PROJECT_ID,
    included_refs: emptyIncludedRefs,
    excluded_context_notes: [],
    created_by: 'system' as const,
    created_at: NOW,
  };
  const succSnapshot = {
    input_snapshot_id: 'snap_succ',
    implementation_project_id: PROJECT_ID,
    included_refs: emptyIncludedRefs,
    excluded_context_notes: [],
    created_by: 'system' as const,
    created_at: NOW,
  };
  const baseCycle = {
    validation_cycle_id: 'vc_race_pred',
    implementation_project_id: PROJECT_ID,
    input_snapshot_id: 'snap_pred',
    target: { target_type: 'core_motive_version' as const, target_id: 'cmv_1', target_version_id: 'v1' },
    trigger: { trigger_type: 'human_request' as const, trigger_refs: [] },
    cycle_type: 'assertion_validation' as const,
    validation_frame: {
      validation_question: 'Test conditional admission?',
      assumptions_under_test: ['a1'],
      assertions_under_test: [],
      decision_if_pass: 'advance',
      decision_if_fail: 'replan',
      decision_if_inconclusive: 'gather',
      expected_information_gain: 'high' as const,
      why_this_cycle_now: 'Tests race fence',
    },
    context: predSnapshot,
    criteria: {
      pass_conditions: ['pass'],
      fail_conditions: ['fail'],
      inconclusive_conditions: ['inc'],
      stop_conditions: ['stop'],
      minimum_artifacts_required: ['report'],
    },
    budget: { budget_id: 'b_1', retry_budget: 1 },
    lifecycle_status: 'proposed' as const,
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
    confirmation_level: 'human_confirmed' as const,
    created_by: 'system' as const,
    created_at: NOW,
    updated_at: NOW,
  };
  await validationRepo.createValidationCycleDraft({
    input_snapshot: predSnapshot,
    validation_cycle: baseCycle,
  });
  await validationRepo.createValidationCycleDraft({
    input_snapshot: succSnapshot,
    validation_cycle: {
      ...baseCycle,
      validation_cycle_id: 'vc_race_succ',
      input_snapshot_id: 'snap_succ',
      supersedes_cycle_id: 'vc_race_pred',
      context: succSnapshot,
    },
    mark_superseded_cycle: true,
  });
  await assert.rejects(
    validationRepo.updateValidationCycle(
      { ...baseCycle, lifecycle_status: 'admitted' },
      { expectedLifecycleStatus: 'proposed' },
    ),
    (error) => error instanceof AppError && error.details?.reason_code === 'CYCLE_SUPERSEDED',
  );
  const stillSuperseded = await validationRepo.findValidationCycleById(PROJECT_ID, 'vc_race_pred');
  assert.equal(stillSuperseded?.lifecycle_status, 'superseded');

  // 3. In-tx CYCLE_SUPERSEDED fence rejects execution start on a superseded cycle.
  const execRepo = new InMemoryExperimentFoundationExecutionV2Repository({
    isCycleSuperseded: (projectId, cycleId) => validationRepo.isValidationCycleSupersededSync(projectId, cycleId),
    isCycleSupersededSync: (projectId, cycleId) => validationRepo.isValidationCycleSupersededSync(projectId, cycleId),
    realProviderPrerequisiteResolver: async (runId) => ({
      run: {
        run_id: runId,
        run_manifest_hash: HASH_D,
        external_pi_implementation_project_id: PROJECT_ID,
        external_pi_validation_cycle_id: 'vc_race_pred',
        external_pi_branch_id: 'branch_superseded_1',
        external_pi_branch_key: 'main',
        external_pi_work_order_revision_id: 'rev_superseded_1',
        external_pi_work_order_revision_hash: HASH_A,
        external_pi_branch_revision_sequence: 1,
        run_recipe_id: 'recipe_1',
        version_lock_id: 'lock_1',
        cell_count: 1,
        frozen_at: NOW,
      },
      run_recipe_id: 'recipe_1',
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: 'vc_race_pred',
      external_pi_branch_id: 'branch_superseded_1',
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
        validation_cycle_id: 'vc_race_pred',
        branch_id: 'branch_superseded_1',
        work_order_revision_id: 'rev_superseded_1',
        work_order_revision_hash: HASH_A,
        revision_sequence: 1,
        run_id: runId,
        run_manifest_hash: HASH_D,
        processed_at: NOW,
      },
      latest_branch_head_acknowledgement: {
        inbox_id: 'inbox_1',
        event_id: 'evt_1',
        event_payload_hash: HASH_A,
        implementation_project_id: PROJECT_ID,
        validation_cycle_id: 'vc_race_pred',
        branch_id: 'branch_superseded_1',
        work_order_revision_id: 'rev_superseded_1',
        work_order_revision_hash: HASH_A,
        revision_sequence: 1,
        run_id: runId,
        run_manifest_hash: HASH_D,
        processed_at: NOW,
      },
      cells: [],
    }),
  });
  await assert.rejects(
    execRepo.startRealProviderExecution({
      run_id: 'run_on_superseded_cycle',
      business_idempotency_key: 'start_superseded_1',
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
      && error.reasonCode === 'CYCLE_SUPERSEDED',
  );

  // 4. HTTP retirement endpoint enforces documented expected_branch_state_version (409 on stale version, 200 on current version)
  // AND in-memory spine + execution repos serialize active-attempt retirement vs execution start atomically!
  const authRepo = new InMemoryExperimentFoundationExecutionAuthorizationV2Repository();
  const hfFixture = createHfJobsExecutionFixture();
  let spineRepo!: InMemoryPaperImplementationExperimentSpineV2Repository;
  const composedExecRepo = new InMemoryExperimentFoundationExecutionV2Repository({
    authorizationRepository: authRepo,
    realProviderPrerequisiteResolver: async (runId) => (
      runId === hfFixture.prerequisite.run.run_id ? structuredClone(hfFixture.prerequisite) : null
    ),
    isBranchRetired: (branchId) => spineRepo.isBranchRetiredSync(branchId),
    isBranchRetiredSync: (branchId) => spineRepo.isBranchRetiredSync(branchId),
    isCycleSuperseded: (projectId, cycleId) => validationRepo.isValidationCycleSupersededSync(projectId, cycleId),
    isCycleSupersededSync: (projectId, cycleId) => validationRepo.isValidationCycleSupersededSync(projectId, cycleId),
  });
  spineRepo = new InMemoryPaperImplementationExperimentSpineV2Repository({
    hasActiveRealAttemptsForBranch: (branchId) => composedExecRepo.hasActiveRealAttemptsForBranchSync(branchId),
    hasActiveRealAttemptsForBranchSync: (branchId) => composedExecRepo.hasActiveRealAttemptsForBranchSync(branchId),
  });
  let routeIdSeq = 0;
  const routeAdmissionService = new PaperImplementationExperimentV2AdmissionService({
    repository: spineRepo,
    scopeReader: {
      resolveExactScope: async (projectId, cycleId) => ({
        implementation_project_id: projectId,
        implementation_project_lifecycle_status: 'active',
        validation_cycle_id: cycleId,
        validation_cycle_lifecycle_status: 'admitted',
      }),
    },
    admissionEnabled: () => true,
    cycleClosureLookup: { isCycleClosed: async () => false },
    idFactory: (prefix) => `${prefix}_http_${++routeIdSeq}`,
    now: () => NOW,
  });
  const app = Fastify();
  await registerPaperImplementationExperimentV2Routes(
    app,
    new PaperImplementationExperimentV2Controller(routeAdmissionService, {
      close: async () => {
        throw new Error('unused');
      },
    }),
  );
  try {
    const admitA = await app.inject({
      method: 'POST',
      url: `/paper-implementation/projects/${PROJECT_ID}/validation-cycles/vc_race_succ/experiment-work-orders/v2/admissions`,
      payload: admissionRequest('primary', 'http_admit_a'),
    });
    assert.equal(admitA.statusCode, 201, admitA.body);
    const admitB = await app.inject({
      method: 'POST',
      url: `/paper-implementation/projects/${PROJECT_ID}/validation-cycles/vc_race_succ/experiment-work-orders/v2/admissions`,
      payload: admissionRequest('secondary', 'http_admit_b'),
    });
    assert.equal(admitB.statusCode, 201, admitB.body);
    const branchB = admitB.json().branch as { branch_id: string; state_version: number };

    // Bind an active real-provider attempt to branchB in composedExecRepo -> wired retirement fence MUST reject with 409!
    hfFixture.prerequisite.implementation_project_id = PROJECT_ID;
    hfFixture.prerequisite.validation_cycle_id = 'vc_race_succ';
    hfFixture.prerequisite.external_pi_branch_id = branchB.branch_id;
    hfFixture.prerequisite.head_acknowledgement.implementation_project_id = PROJECT_ID;
    hfFixture.prerequisite.head_acknowledgement.validation_cycle_id = 'vc_race_succ';
    hfFixture.prerequisite.head_acknowledgement.branch_id = branchB.branch_id;
    hfFixture.prerequisite.latest_branch_head_acknowledgement.implementation_project_id = PROJECT_ID;
    hfFixture.prerequisite.latest_branch_head_acknowledgement.validation_cycle_id = 'vc_race_succ';
    hfFixture.prerequisite.latest_branch_head_acknowledgement.branch_id = branchB.branch_id;
    await issueHfJobsTestAuthorization(authRepo, PROJECT_ID, NOW);
    const intake = new ExperimentFoundationRealProviderIntakeV2Service({
      repository: composedExecRepo,
      authorizationRepository: authRepo,
      priceSource: async () => 10_000,
      cycleClosureLookup: { isCycleClosed: async () => false },
      executionBundleResolver: { resolveActiveReadyExact: async () => ({ revision: hfFixture.bundle }) },
      profileResolver: async () => hfFixture.profile,
      intakeEnabled: () => true,
      now: () => NOW,
    });
    const activeLaunch = await intake.startForApi(hfFixture.prerequisite.run.run_id, {
      business_idempotency_key: 'active_attempt_on_branch_b',
    });
    assert.equal(activeLaunch.execution_attempts.length, 2);

    const activeAttemptRetire = await app.inject({
      method: 'POST',
      url: `/paper-implementation/projects/${PROJECT_ID}/validation-cycles/vc_race_succ/workorder-branches/${branchB.branch_id}/retire`,
      payload: {
        expected_branch_state_version: branchB.state_version,
        reason: 'Attempt to retire branch with active real attempt',
        actor_type: 'human',
      },
    });
    assert.equal(activeAttemptRetire.statusCode, 409, activeAttemptRetire.body);
    assert.equal(
      activeAttemptRetire.json().error.details.reason_code,
      'BRANCH_ACTIVE_EXECUTION_IN_FLIGHT',
    );

    // Admit branchC (no active attempts) to test stale CAS 409 and clean 200 retirement via documented OpenAPI payload.
    const admitC = await app.inject({
      method: 'POST',
      url: `/paper-implementation/projects/${PROJECT_ID}/validation-cycles/vc_race_succ/experiment-work-orders/v2/admissions`,
      payload: admissionRequest('tertiary', 'http_admit_c'),
    });
    assert.equal(admitC.statusCode, 201, admitC.body);
    const branchC = admitC.json().branch as { branch_id: string; state_version: number };

    // Stale expected_branch_state_version sent using the documented OpenAPI contract MUST get 409, never 200!
    const staleRetire = await app.inject({
      method: 'POST',
      url: `/paper-implementation/projects/${PROJECT_ID}/validation-cycles/vc_race_succ/workorder-branches/${branchC.branch_id}/retire`,
      payload: {
        expected_branch_state_version: branchC.state_version + 10,
        reason: 'Stale version retire attempt',
        actor_type: 'human',
      },
    });
    assert.equal(staleRetire.statusCode, 409, staleRetire.body);
    assert.equal(staleRetire.json().error.details.reason_code, 'BRANCH_CURRENT_REVISION_CAS_CONFLICT');

    // Exact expected_branch_state_version succeeds with 200 and increments state_version.
    const okRetire = await app.inject({
      method: 'POST',
      url: `/paper-implementation/projects/${PROJECT_ID}/validation-cycles/vc_race_succ/workorder-branches/${branchC.branch_id}/retire`,
      payload: {
        expected_branch_state_version: branchC.state_version,
        reason: 'Retire superseded tertiary branch via HTTP contract',
        actor_type: 'human',
      },
    });
    assert.equal(okRetire.statusCode, 200, okRetire.body);
    assert.equal(okRetire.json().branch.state_version, branchC.state_version + 1);
    assert.ok(okRetire.json().branch.retired_at);

    // 5. Concurrent retireBranch vs startForApi on branchD allows AT MOST ONE winner (commit-time sync fences).
    const admitD = await app.inject({
      method: 'POST',
      url: `/paper-implementation/projects/${PROJECT_ID}/validation-cycles/vc_race_succ/experiment-work-orders/v2/admissions`,
      payload: admissionRequest('quaternary', 'http_admit_d'),
    });
    assert.equal(admitD.statusCode, 201, admitD.body);
    const branchD = admitD.json().branch as { branch_id: string; state_version: number };
    const hfRace = createHfJobsExecutionFixture();
    hfRace.prerequisite.run.run_id = 'run_race_branch_d';
    hfRace.prerequisite.implementation_project_id = PROJECT_ID;
    hfRace.prerequisite.validation_cycle_id = 'vc_race_succ';
    hfRace.prerequisite.external_pi_branch_id = branchD.branch_id;
    hfRace.prerequisite.head_acknowledgement.run_id = 'run_race_branch_d';
    hfRace.prerequisite.head_acknowledgement.implementation_project_id = PROJECT_ID;
    hfRace.prerequisite.head_acknowledgement.validation_cycle_id = 'vc_race_succ';
    hfRace.prerequisite.head_acknowledgement.branch_id = branchD.branch_id;
    hfRace.prerequisite.latest_branch_head_acknowledgement.run_id = 'run_race_branch_d';
    hfRace.prerequisite.latest_branch_head_acknowledgement.implementation_project_id = PROJECT_ID;
    hfRace.prerequisite.latest_branch_head_acknowledgement.validation_cycle_id = 'vc_race_succ';
    hfRace.prerequisite.latest_branch_head_acknowledgement.branch_id = branchD.branch_id;
    for (const cell of hfRace.prerequisite.cells) {
      cell.run_cell.run_id = 'run_race_branch_d';
      cell.run_cell.run_cell_id = `${cell.run_cell.run_cell_id}_race_d`;
    }
    let raceSpine!: InMemoryPaperImplementationExperimentSpineV2Repository;
    const raceExecRepo = new InMemoryExperimentFoundationExecutionV2Repository({
      authorizationRepository: authRepo,
      realProviderPrerequisiteResolver: async (runId) => (
        runId === hfRace.prerequisite.run.run_id ? structuredClone(hfRace.prerequisite) : null
      ),
      isBranchRetired: (branchId) => raceSpine.isBranchRetiredSync(branchId),
      isBranchRetiredSync: (branchId) => raceSpine.isBranchRetiredSync(branchId),
    });
    raceSpine = new InMemoryPaperImplementationExperimentSpineV2Repository({
      hasActiveRealAttemptsForBranch: (branchId) => raceExecRepo.hasActiveRealAttemptsForBranchSync(branchId),
      hasActiveRealAttemptsForBranchSync: (branchId) => raceExecRepo.hasActiveRealAttemptsForBranchSync(branchId),
    });
    const raceAdmission = new PaperImplementationExperimentV2AdmissionService({
      repository: raceSpine,
      scopeReader: {
        resolveExactScope: async (projectId, cycleId) => ({
          implementation_project_id: projectId,
          implementation_project_lifecycle_status: 'active',
          validation_cycle_id: cycleId,
          validation_cycle_lifecycle_status: 'admitted',
        }),
      },
      admissionEnabled: () => true,
      cycleClosureLookup: { isCycleClosed: async () => false },
      idFactory: (prefix) => `${prefix}_race_${++routeIdSeq}`,
      now: () => NOW,
    });
    await raceAdmission.admit({
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: 'vc_race_succ',
      request: admissionRequest('race-anchor', 'race_anchor'),
      admitted_by: 'system:paper-implementation-experiment-v2-admission',
    });
    const raceTarget = await raceAdmission.admit({
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: 'vc_race_succ',
      request: admissionRequest('race-target', 'race_target'),
      admitted_by: 'system:paper-implementation-experiment-v2-admission',
    });
    hfRace.prerequisite.external_pi_branch_id = raceTarget.branch.branch_id;
    hfRace.prerequisite.head_acknowledgement.branch_id = raceTarget.branch.branch_id;
    hfRace.prerequisite.latest_branch_head_acknowledgement.branch_id = raceTarget.branch.branch_id;
    const raceIntake = new ExperimentFoundationRealProviderIntakeV2Service({
      repository: raceExecRepo,
      authorizationRepository: authRepo,
      priceSource: async () => 10_000,
      cycleClosureLookup: { isCycleClosed: async () => false },
      executionBundleResolver: { resolveActiveReadyExact: async () => ({ revision: hfRace.bundle }) },
      profileResolver: async () => hfRace.profile,
      intakeEnabled: () => true,
      now: () => NOW,
    });
    const [retireRaceRes, startRaceRes] = await Promise.allSettled([
      raceAdmission.retireBranch({
        implementation_project_id: PROJECT_ID,
        validation_cycle_id: 'vc_race_succ',
        branch_id: raceTarget.branch.branch_id,
        request: {
          expected_branch_state_version: raceTarget.branch.state_version,
          reason: 'Concurrent retirement',
          actor_type: 'human',
        },
      }),
      raceIntake.startForApi(hfRace.prerequisite.run.run_id, {
        business_idempotency_key: 'concurrent_start_on_race_target',
      }),
    ]);
    const succeededCount = [retireRaceRes, startRaceRes].filter((r) => r.status === 'fulfilled').length;
    assert.equal(succeededCount, 1, 'Exactly one of concurrent retireBranch vs startForApi must succeed');
    const retiredFinal = raceSpine.isBranchRetiredSync(raceTarget.branch.branch_id);
    const activeFinal = raceExecRepo.hasActiveRealAttemptsForBranchSync(raceTarget.branch.branch_id);
    assert.notEqual(
      retiredFinal,
      activeFinal,
      'Branch cannot end both retired and with an active real attempt',
    );

    // 6. Pass-2 Astra hardening: in-memory createValidationCycleDraft({ mark_superseded_cycle: true })
    // checks hasActiveRealAttemptsForCycleSync and fails closed with 409 CYCLE_ACTIVE_REAL_ATTEMPT
    // when an active real attempt exists on the predecessor cycle.
    const fencedValidationRepo = new InMemoryPaperImplementationValidationRepository({
      hasActiveRealAttemptsForCycleSync: (projectId, cycleId) =>
        composedExecRepo.hasActiveRealAttemptsForCycleSync(projectId, cycleId),
    });
    assert.equal(
      composedExecRepo.hasActiveRealAttemptsForCycleSync(PROJECT_ID, 'vc_race_succ'),
      true,
      'composedExecRepo must report active real attempts on vc_race_succ',
    );
    await fencedValidationRepo.createValidationCycleDraft({
      input_snapshot: { ...predSnapshot, input_snapshot_id: 'snap_active_pred' },
      validation_cycle: {
        ...baseCycle,
        validation_cycle_id: 'vc_race_succ',
        input_snapshot_id: 'snap_active_pred',
        lifecycle_status: 'admitted',
      },
    });
    await assert.rejects(
      fencedValidationRepo.createValidationCycleDraft({
        input_snapshot: { ...succSnapshot, input_snapshot_id: 'snap_active_succ' },
        validation_cycle: {
          ...baseCycle,
          validation_cycle_id: 'vc_active_succ',
          input_snapshot_id: 'snap_active_succ',
          supersedes_cycle_id: 'vc_race_succ',
          lifecycle_status: 'proposed',
        },
        mark_superseded_cycle: true,
      }),
      (error) => error instanceof AppError
        && error.statusCode === 409
        && error.details?.reason_code === 'CYCLE_ACTIVE_REAL_ATTEMPT',
    );
    assert.equal(
      (await fencedValidationRepo.findValidationCycleById(PROJECT_ID, 'vc_race_succ'))?.lifecycle_status,
      'admitted',
      'Predecessor cycle with active real attempt must remain admitted after rejected supersession',
    );

    // 7. Pass-2 Astra hardening: InMemoryPaperImplementationExperimentSpineV2Repository must NOT invoke
    // an async hasActiveRealAttemptsForBranch predicate unawaited during synchronous beforeCommit.
    let asyncPredicateCalls = 0;
    const asyncOnlySpine = new InMemoryPaperImplementationExperimentSpineV2Repository({
      hasActiveRealAttemptsForBranch: async () => {
        asyncPredicateCalls += 1;
        return false;
      },
    });
    const asyncAdmission = new PaperImplementationExperimentV2AdmissionService({
      repository: asyncOnlySpine,
      scopeReader: {
        resolveExactScope: async (projectId, cycleId) => ({
          implementation_project_id: projectId,
          implementation_project_lifecycle_status: 'active',
          validation_cycle_id: cycleId,
          validation_cycle_lifecycle_status: 'admitted',
        }),
      },
      admissionEnabled: () => true,
      cycleClosureLookup: { isCycleClosed: async () => false },
      idFactory: (prefix) => `${prefix}_async_${++routeIdSeq}`,
      now: () => NOW,
    });
    await asyncAdmission.admit({
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: 'vc_async_only',
      request: admissionRequest('async-a', 'async_a'),
      admitted_by: 'system:paper-implementation-experiment-v2-admission',
    });
    const asyncB = await asyncAdmission.admit({
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: 'vc_async_only',
      request: admissionRequest('async-b', 'async_b'),
      admitted_by: 'system:paper-implementation-experiment-v2-admission',
    });
    await asyncAdmission.retireBranch({
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: 'vc_async_only',
      branch_id: asyncB.branch.branch_id,
      request: {
        expected_branch_state_version: asyncB.branch.state_version,
        reason: 'Retire with async-only predicate',
        actor_type: 'human',
      },
    });
    assert.equal(
      asyncPredicateCalls,
      1,
      'Async hasActiveRealAttemptsForBranch must be awaited exactly once inside transact, never called unawaited in beforeCommit',
    );
  } finally {
    await app.close();
  }
});
