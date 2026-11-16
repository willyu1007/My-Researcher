import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { RunPaperImplementationResultAnalysisRuntimeRequest } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import { PaperImplementationAgentActionsV2Controller } from '../controllers/paper-implementation-agent-actions-v2-controller.js';
import { registerPaperImplementationAgentActionsV2Routes } from '../routes/paper-implementation-agent-actions-v2-routes.js';

import type {
  ValidationCycleReadinessEvaluationV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-evidence-v2-contracts';

import {
  InMemoryPaperImplementationExperimentLineageV2Repository,
} from '../repositories/in-memory-paper-implementation-experiment-lineage-v2-repository.js';
import {
  PaperImplementationAgentActionsV2Service,
  type PaperImplementationAgentActionsV2ServiceOptions,
} from './paper-implementation-agent-actions-v2-service.js';
import {
  PaperImplementationExperimentLineageV2Service,
} from './paper-implementation-experiment-lineage-v2-service.js';

const PROJECT_ID = 'project-actions';
const CYCLE_ID = 'cycle-actions';
const BRANCH_ID = 'branch-actions';
const RUN_ID = 'run-actions';
const RUN_CELL_ID = 'run-cell-actions';
const HASH = `sha256:${'a'.repeat(64)}`;
const OPEN_CLOSURE = {
  closed: false,
  kind: null,
  disposition: null,
  closed_at: null,
} as const;

test('available-actions HTTP preserves the exact scientific command and recovery body', async () => {
  const request: RunPaperImplementationResultAnalysisRuntimeRequest = {
    run_mode: 'product', execution_mode: 'provider_llm',
    target_ref: { ref_type: 'validation_cycle', ref_id: CYCLE_ID },
    input_snapshot_ref: { ref_type: 'implementation_input_snapshot', ref_id: 'frozen-input' },
    input_snapshot_hash: 'b'.repeat(64),
    source_refs: [{ ref_type: 'run_evidence_unit', ref_id: 'qualified-evidence' }],
    source_hashes: ['c'.repeat(64)],
    scientific_closure_intent: { schema_version: 'PaperImplementationScientificClosureIntent@v1', expected_closure_watermark_hash: HASH },
  };
  const service = createService({ scientificHandoff: { async read() { return {
    state: 'interpretation_ready', enabled: true, expected_cycle_version: 4,
    expected_closure_watermark_hash: HASH, interpretation_request: request,
    invocations: [{ receipt_id: 'invocation', execution_sequence: 1, state: 'prepared',
      watermark_hash: HASH, current: true, proposal_id: null, proposal_hash: null, replay_request: request }],
    blocker_code: null,
  }; } } });
  const app = Fastify();
  try {
    await registerPaperImplementationAgentActionsV2Routes(app, new PaperImplementationAgentActionsV2Controller(service));
    const response = await app.inject(`/paper-implementation/projects/${PROJECT_ID}/validation-cycles/${CYCLE_ID}/available-actions`);
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.deepEqual(body.scientific_handoff.interpretation_request, request);
    assert.deepEqual(body.scientific_handoff.invocations[0].replay_request, request);
  } finally { await app.close(); }
});

function readiness(
  overrides: Partial<ValidationCycleReadinessEvaluationV2> = {},
): ValidationCycleReadinessEvaluationV2 {
  return {
    schema_version: 'v1',
    validation_cycle_id: CYCLE_ID,
    status: 'ready_no_evidence',
    ordered_blockers: [],
    watermark: {
      schema_version: 'v1',
      validation_cycle_id: CYCLE_ID,
      expected_cycle_version: 4,
      ordered_branches: [{
        ordinal: 1,
        branch_id: BRANCH_ID,
        branch_key: 'main',
        current_admitted_revision_id: 'revision-actions',
        current_admitted_revision_hash: HASH,
        branch_revision_sequence: 1,
        effective_head_run_id: RUN_ID,
        effective_head_run_manifest_hash: HASH,
        head_blocker: null,
        ordered_cells: [{
          ordinal: 1,
          run_cell_id: RUN_CELL_ID,
          cell_key: 'cell-actions',
          ordered_attempts: [],
          complete_result_ref: null,
          eligibility_code: 'SCIENTIFIC_EXECUTION_NOT_STARTED',
        }],
        eligible_run_evidence_unit_refs: [],
      }],
      active_real_attempt_count: 0,
      closure_input_hash: HASH,
    },
    eligible_run_evidence_unit_count: 0,
    ...overrides,
  };
}

function createService(options: {
  scientificHandoff?: PaperImplementationAgentActionsV2ServiceOptions['scientificHandoff'];
  lifecycle_status?: string;
  closure?: typeof OPEN_CLOSURE | {
    closed: true;
    kind: 'control_flow_validated_no_paper_evidence';
    disposition: null;
    closed_at: string;
  };
  attempts?: Array<{
    execution_attempt_id: string;
    lifecycle_state: string;
    execution_mode?: 'simulation' | 'real_provider';
  }>;
  readiness?: ValidationCycleReadinessEvaluationV2;
  executionCapability?: (runId: string) => Promise<{ available: boolean; reason_code: string | null }>;
  simulationEnabled?: () => boolean;
}) {
  const closure = options.closure ?? OPEN_CLOSURE;
  const repository = new InMemoryPaperImplementationExperimentLineageV2Repository({
    projects: [PROJECT_ID, 'project-other'],
    cycle_lineages: [{
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: CYCLE_ID,
      lifecycle_status: options.lifecycle_status ?? 'admitted',
      target_ref_type: 'paper_project',
      target_ref_id: 'paper-actions',
      target_version_id: null,
      created_at: '2026-07-24T00:00:00.000Z',
      closure,
      branches: [{
        branch_id: BRANCH_ID,
        branch_key: 'main',
        parent_branch_key: null,
        current_admitted_revision_id: 'revision-actions',
        current_admitted_revision_hash: HASH,
        current_admitted_revision_sequence: 1,
        head_revision_id: 'revision-actions',
        head_revision_sequence: 1,
        head_run_id: RUN_ID,
        head_run_manifest_hash: HASH,
        head_run: {
          run_id: RUN_ID,
          run_manifest_hash: HASH,
          external_pi_branch_id: BRANCH_ID,
          external_pi_work_order_revision_id: 'revision-actions',
          external_pi_work_order_revision_hash: HASH,
          external_pi_revision_sequence: 1,
          head_acknowledged: true,
          cells: [{
            run_cell_id: RUN_CELL_ID,
            ordinal: 1,
            cell_key: 'cell-actions',
            training_task_spec_id: 'task-actions',
            training_task_spec_hash: HASH,
          }],
          attempts: (options.attempts ?? []).map((attempt, index) => ({
            execution_attempt_id: attempt.execution_attempt_id,
            run_cell_id: RUN_CELL_ID,
            attempt_sequence: index + 1,
            execution_mode: attempt.execution_mode ?? 'real_provider',
            lifecycle_state: attempt.lifecycle_state,
            terminal_reason_code: attempt.lifecycle_state === 'succeeded'
              ? 'real_provider_succeeded'
              : null,
            updated_at: `2026-07-24T00:00:0${index}.000Z`,
            collection: null,
          })),
        },
      }],
    }],
  });
  return new PaperImplementationAgentActionsV2Service({
    scientificHandoff: options.scientificHandoff,
    executionCapability: options.executionCapability,
    simulationEnabled: options.simulationEnabled,
    lineage: new PaperImplementationExperimentLineageV2Service({ repository }),
    readiness: {
      async evaluate(validationCycleId) {
        assert.equal(validationCycleId, CYCLE_ID);
        return structuredClone(options.readiness ?? readiness());
      },
    },
  });
}

test('an unavailable scientific projection cannot hide cancellation of an existing paid Attempt', async () => {
  const service = createService({ attempts: [{ execution_attempt_id: 'paid-active', lifecycle_state: 'running' }],
    scientificHandoff: { async read() { throw new Error('Invocation receipt table unavailable'); } } });
  const result = await service.listValidationCycleAvailableActions(PROJECT_ID, CYCLE_ID);
  assert.ok(result.actions.some((action) => action.action_kind === 'cancel_execution_attempt'));
  assert.equal(result.scientific_handoff?.blocker_code, 'SCIENTIFIC_HANDOFF_UNAVAILABLE');
  assert.equal(result.actions.some((action) => action.action_kind === 'close_validation_cycle' || action.action_kind.includes('scientific_interpretation')), false);
});
