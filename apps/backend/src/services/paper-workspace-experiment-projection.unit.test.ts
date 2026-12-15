import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  ExperimentFoundationExecutionAuthorizationV2,
  ExperimentFoundationExecutionAuthorizationV2ReadResponse,
  ExperimentFoundationExecutionReservationV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-authorization-v2-contracts';
import {
  buildExperimentAndWritingProjection,
  type ExperimentAndWritingProjectionDeps,
} from './paper-workspace-experiment-projection.js';

function makeAuthWithUsage(
  overrides: Partial<ExperimentFoundationExecutionAuthorizationV2>,
  usage: ExperimentFoundationExecutionAuthorizationV2ReadResponse['usage'],
): ExperimentFoundationExecutionAuthorizationV2ReadResponse {
  const provider = overrides.provider ?? 'local_process';
  const isLocal = provider === 'local_process';
  const authorization: ExperimentFoundationExecutionAuthorizationV2 = {
    authorization_id: 'auth_1',
    implementation_project_id: 'impl_1',
    provider,
    provider_namespace: isLocal ? 'local-workstation' : 'hf-org',
    spend_ceiling_micro_usd: isLocal ? 0 : 1_000_000,
    allowed_flavors: isLocal ? ['local-cpu', 'local-mps'] : ['cpu-basic', 't4-small'],
    max_concurrency: 2,
    max_timeout_seconds: 3600,
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    issued_at: new Date().toISOString(),
    revoked_at: null,
    revocation_reason: null,
    state_version: 1,
    ...overrides,
  };
  return { authorization, usage };
}

function makeReservation(
  overrides: Partial<ExperimentFoundationExecutionReservationV2>,
): ExperimentFoundationExecutionReservationV2 {
  return {
    reservation_id: 'res_1',
    authorization_id: 'auth_1',
    execution_attempt_id: 'att_1',
    flavor: 'local-cpu',
    timeout_seconds: 300,
    unit_cost_micro_usd_per_minute: 0,
    reserved_micro_usd: 0,
    settled_micro_usd: null,
    state: 'reserved',
    created_at: new Date().toISOString(),
    settled_at: null,
    ...overrides,
  };
}

function makeDeps(input: {
  auth: ExperimentFoundationExecutionAuthorizationV2ReadResponse;
  reservations: ExperimentFoundationExecutionReservationV2[];
  templateId: 'paper1-clef-tar-order-preservation@v2' | 'paper2-musique-cycle1-audit@v2' | 'hf-ag-news-lora@v1';
  runnableCellCount?: number;
}): ExperimentAndWritingProjectionDeps {
  const cellCount = input.runnableCellCount ?? 1;
  const isLocal = input.templateId !== 'hf-ag-news-lora@v1';
  const cells = Array.from({ length: cellCount }, (_, index) => ({
    run_cell: { run_cell_id: `rc_${index + 1}` },
    cell_key: `cell-${index + 1}`,
    retry_ceiling: 1,
    task_spec: {
      resource_snapshot: { execution_flavor: isLocal ? 'local-cpu' : 't4-small' },
      retry_snapshot: { timeout_seconds: 600, max_attempts_per_cell: 1 },
    },
  }));
  return {
    efAuthRepo: {
      async listByImplementationProject() {
        return [input.auth];
      },
      async findByExecutionAttempt() {
        return null;
      },
      async listReservationsByAuthorizationId() {
        return input.reservations;
      },
    },
    piExperimentLineageV2Repo: {
      async listProjectValidationCycles() {
        return {
          implementation_project_id: 'impl_1',
          cycles: [
            {
              validation_cycle_id: 'vc_1',
              created_at: '2026-12-05T00:00:00.000Z',
            },
          ],
        } as unknown as Awaited<
          ReturnType<
            NonNullable<ExperimentAndWritingProjectionDeps['piExperimentLineageV2Repo']>['listProjectValidationCycles']
          >
        >;
      },
      async findValidationCycleExperimentLineage() {
        return {
          branches: [
            {
              branch_id: 'br_1',
              branch_key: 'main',
              current_admitted_revision_id: 'rev_1',
              current_admitted_revision_sequence: 1,
              head_run_id: 'run_1',
              head_run: {
                run_id: 'run_1',
                run_manifest_hash: 'sha256:0000000000000000000000000000000000000000000000000000000000000001',
                cells: cells.map((cell) => ({ run_cell_id: cell.run_cell.run_cell_id, cell_key: cell.cell_key })),
              },
            },
          ],
        } as unknown as Awaited<
          ReturnType<
            NonNullable<
              NonNullable<ExperimentAndWritingProjectionDeps['piExperimentLineageV2Repo']>['findValidationCycleExperimentLineage']
            >
          >
        >;
      },
    },
    piExperimentSpineV2Repo: {
      async findRevisionBundle() {
        return {
          revision: {
            work_order_revision: {
              work_order_schema_version: 'v2',
              preparation_binding: { preparation_id: 'prep_1' },
            },
          },
        } as unknown as Awaited<
          ReturnType<
            NonNullable<ExperimentAndWritingProjectionDeps['piExperimentSpineV2Repo']>['findRevisionBundle']
          >
        >;
      },
    },
    experimentPreparationRepo: {
      async find() {
        return {
          preparation_id: 'prep_1',
          accepted_at: '2026-12-05T00:00:00.000Z',
          preview: {
            intent: {
              template_id: input.templateId,
              resources: {
                execution_flavor: isLocal ? 'local-cpu' : 't4-small',
                timeout_seconds: 600,
              },
            },
          },
        } as unknown as Awaited<
          ReturnType<
            NonNullable<ExperimentAndWritingProjectionDeps['experimentPreparationRepo']>['find']
          >
        >;
      },
    },
    efExecutionV2Repo: {
      async resolveRealProviderRunPrerequisite() {
        return { cells } as unknown as Awaited<
          ReturnType<
            NonNullable<
              NonNullable<ExperimentAndWritingProjectionDeps['efExecutionV2Repo']>['resolveRealProviderRunPrerequisite']
            >
          >
        >;
      },
      async listRunAttempts() {
        return [];
      },
    },
  };
}

test('zero-USD local_process authorization stays usable when idle with settled zero spend', async () => {
  const deps = makeDeps({
    templateId: 'paper1-clef-tar-order-preservation@v2',
    runnableCellCount: 1,
    auth: makeAuthWithUsage(
      { provider: 'local_process', spend_ceiling_micro_usd: 0, max_concurrency: 2 },
      { committed_micro_usd: 0, remaining_micro_usd: 0, active_reservation_count: 0 },
    ),
    reservations: [
      makeReservation({ state: 'settled', settled_micro_usd: 0, settled_at: new Date().toISOString() }),
    ],
  });

  const { experiment } = await buildExperimentAndWritingProjection(deps, 'impl_1', []);
  assert.ok(experiment);
  assert.equal(experiment.authorization_state.flow_state, 'single_usable_pending_identity');
  assert.deepEqual(experiment.authorization_state.active_authorizations[0]?.static_issues, []);
});

test('zero-USD local_process authorization stays usable in flight while spare concurrency exists', async () => {
  const deps = makeDeps({
    templateId: 'paper1-clef-tar-order-preservation@v2',
    runnableCellCount: 2,
    auth: makeAuthWithUsage(
      { provider: 'local_process', spend_ceiling_micro_usd: 0, max_concurrency: 4 },
      { committed_micro_usd: 0, remaining_micro_usd: 0, active_reservation_count: 1 },
    ),
    reservations: [makeReservation({ state: 'reserved', reserved_micro_usd: 0 })],
  });

  const { experiment } = await buildExperimentAndWritingProjection(deps, 'impl_1', []);
  assert.ok(experiment);
  assert.equal(experiment.authorization_state.flow_state, 'single_usable_pending_identity');
  assert.deepEqual(experiment.authorization_state.active_authorizations[0]?.static_issues, []);
});

test('zero-USD local_process authorization enters single_wait_in_flight when concurrency is genuinely full', async () => {
  const deps = makeDeps({
    templateId: 'paper1-clef-tar-order-preservation@v2',
    runnableCellCount: 2,
    auth: makeAuthWithUsage(
      { provider: 'local_process', spend_ceiling_micro_usd: 0, max_concurrency: 2 },
      { committed_micro_usd: 0, remaining_micro_usd: 0, active_reservation_count: 1 },
    ),
    reservations: [makeReservation({ state: 'reserved', reserved_micro_usd: 0 })],
  });

  const { experiment } = await buildExperimentAndWritingProjection(deps, 'impl_1', []);
  assert.ok(experiment);
  assert.equal(experiment.authorization_state.flow_state, 'single_wait_in_flight');
  assert.deepEqual(experiment.authorization_state.active_authorizations[0]?.static_issues, []);
});

test('paid hf_jobs authorization preserves strict permanent and in-flight spend exhaustion checks', async () => {
  const permanentlyExhausted = await buildExperimentAndWritingProjection(
    makeDeps({
      templateId: 'hf-ag-news-lora@v1',
      runnableCellCount: 1,
      auth: makeAuthWithUsage(
        { provider: 'hf_jobs', spend_ceiling_micro_usd: 1_000_000, max_concurrency: 2 },
        { committed_micro_usd: 1_000_000, remaining_micro_usd: 0, active_reservation_count: 0 },
      ),
      reservations: [
        makeReservation({
          flavor: 't4-small',
          unit_cost_micro_usd_per_minute: 100_000,
          reserved_micro_usd: 1_000_000,
          settled_micro_usd: 1_000_000,
          state: 'settled',
          settled_at: new Date().toISOString(),
        }),
      ],
    }),
    'impl_1',
    [],
  );
  assert.equal(
    permanentlyExhausted.experiment?.authorization_state.flow_state,
    'single_invalid_replace',
  );
  assert.deepEqual(
    permanentlyExhausted.experiment?.authorization_state.active_authorizations[0]?.static_issues,
    ['SPEND_CEILING_PERMANENTLY_EXHAUSTED'],
  );

  const inFlightExhausted = await buildExperimentAndWritingProjection(
    makeDeps({
      templateId: 'hf-ag-news-lora@v1',
      runnableCellCount: 1,
      auth: makeAuthWithUsage(
        { provider: 'hf_jobs', spend_ceiling_micro_usd: 1_000_000, max_concurrency: 4 },
        { committed_micro_usd: 1_000_000, remaining_micro_usd: 0, active_reservation_count: 1 },
      ),
      reservations: [
        makeReservation({
          flavor: 't4-small',
          unit_cost_micro_usd_per_minute: 100_000,
          reserved_micro_usd: 1_000_000,
          state: 'reserved',
        }),
      ],
    }),
    'impl_1',
    [],
  );
  assert.equal(
    inFlightExhausted.experiment?.authorization_state.flow_state,
    'single_wait_in_flight',
  );
  assert.deepEqual(
    inFlightExhausted.experiment?.authorization_state.active_authorizations[0]?.static_issues,
    [],
  );
});

test('Paper 2 replay classifies only local process authorizations for its CPU cells', async () => {
  const deps = makeDeps({
    templateId: 'paper2-musique-cycle1-audit@v2', runnableCellCount: 2,
    auth: makeAuthWithUsage({ provider: 'local_process' },
      { committed_micro_usd: 0, remaining_micro_usd: 0, active_reservation_count: 0 }),
    reservations: [],
  });
  const { experiment } = await buildExperimentAndWritingProjection(deps, 'impl_1', []);
  assert.equal(experiment?.authorization_state.flow_state, 'single_usable_pending_identity');
  assert.equal(experiment?.authorization_state.active_authorizations.length, 1);
});
