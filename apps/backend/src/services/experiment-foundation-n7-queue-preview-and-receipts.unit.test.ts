import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Ajv } from 'ajv';

import {
  createHumanConfirmationRecordRequestSchema,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-human-confirmation-contracts';
import type { N7QueueNativeSource } from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';
import type { PaperImplementationWritingEntryPacket } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import type { ScientificWritingDelivery } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-writing-delivery-contracts';
import {
  serverHashExperimentV2SemanticContent,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import { AppError } from '../errors/app-error.js';
import {
  ExperimentFoundationExecutionV2ConstraintError,
} from '../repositories/experiment-foundation-execution-v2.repository.js';
import { InMemoryExperimentFoundationExecutionAuthorizationV2Repository } from '../repositories/in-memory-experiment-foundation-execution-authorization-v2-repository.js';
import { InMemoryExperimentFoundationExecutionV2Repository } from '../repositories/in-memory-experiment-foundation-execution-v2-repository.js';
import { InMemoryPaperImplementationHumanConfirmationRepository } from '../repositories/in-memory-paper-implementation-human-confirmation-repository.js';
import { ExperimentFoundationRealProviderCommandV2Worker } from './experiment-foundation-real-provider-command-v2-worker.js';
import { ExperimentFoundationHfJobsTransportV1 } from './experiment-foundation-hf-jobs-transport-v1.js';
import { ExperimentFoundationScientificSourcePreparationServiceV1 } from './experiment-foundation-scientific-source-v1-service.js';
import { HfJobsHttpFake } from '../test-support/experiment-foundation-hf-jobs-http-fake.js';
import { ExperimentFoundationExecutionV2Service } from './experiment-foundation-execution-v2-service.js';
import { ExperimentFoundationRealProviderIntakeV2Service } from './experiment-foundation-real-provider-intake-v2-service.js';
import { createHfJobsExecutionFixture, issueHfJobsTestAuthorization } from './experiment-foundation-hf-jobs-v1-test-fixture.js';
import {
  resolveVerifiedRunN7QueueReceipts,
  type RunN7QueueReceiptReader,
} from './n7-queue-receipt-snapshot.js';
import { PaperImplementationExperimentLineageV2Service } from './paper-implementation-experiment-lineage-v2-service.js';
import {
  PaperImplementationWritingDeliveryService,
  readScientificWritingDelivery,
  scientificWritingDeliveryCsv,
} from './paper-implementation-writing-delivery-service.js';
import { buildExperimentAndWritingProjection } from './paper-workspace-experiment-projection.js';
import {
  n7ActionReviewSourceFixture,
  n7QuestionReviewV2Fixture,
} from './test-fixtures/n7-question-review-v2.fixture.js';

const NOW = '2026-12-05T10:30:00.000Z';

function baseQueueNativeSource(deferred: N7QueueNativeSource['deferred']): N7QueueNativeSource {
  return {
    contract: {
      ref_id: 'tqc_phase2b',
      version_id: 'v2',
    },
    confirmed_snapshot_hash: `sha256:${'a'.repeat(64)}`,
    promotion_snapshot_hash: `sha256:${'b'.repeat(64)}`,
    answerability_plan_id: 'plan_phase2b',
    deferred,
    preparation_id: 'prep_phase2b',
    preparation_source_hash: `sha256:${'c'.repeat(64)}`,
  };
}

function buildIntakeFixture(
  source: N7QueueNativeSource,
  options: {
    questionContractPolicy?: 'topic-selection-question-contract@v1' | 'topic-selection-question-contract@v2';
    maxAttempts?: number;
  } = {},
) {
  const hf = createHfJobsExecutionFixture();
  if (options.maxAttempts && options.maxAttempts > 1) {
    hf.prerequisite = {
      ...hf.prerequisite,
      cells: hf.prerequisite.cells.map((cell) => ({
        ...cell,
        retry_ceiling: options.maxAttempts!,
        task_spec: {
          ...cell.task_spec,
          retry_snapshot: {
            ...cell.task_spec.retry_snapshot,
            max_attempts: options.maxAttempts!,
          },
        },
      })),
    };
  }
  const authRepo = new InMemoryExperimentFoundationExecutionAuthorizationV2Repository();
  const executionRepo = new InMemoryExperimentFoundationExecutionV2Repository({
    authorizationRepository: authRepo,
    realProviderPrerequisites: [hf.prerequisite],
  });
  const confirmations = new InMemoryPaperImplementationHumanConfirmationRepository();
  const service = new ExperimentFoundationRealProviderIntakeV2Service({
    repository: executionRepo,
    authorizationRepository: authRepo,
    cycleClosureLookup: { isCycleClosed: async () => false },
    executionBundleResolver: {
      resolveActiveReadyExact: async () => ({ revision: hf.bundle }),
    },
    profileResolver: async () => hf.profile,
    priceSource: async () => 100,
    canStartSource: async () => source,
    questionContractPolicy: options.questionContractPolicy,
    n7QueueReview: { confirmations },
    intakeEnabled: () => true,
    controlEnabled: () => true,
    now: () => NOW,
  });
  return { hf, executionRepo, authRepo, confirmations, service };
}

describe('T-159 Phase 2B: previewNativeQueueReview, Pack B scope drift guidance, and verified N7 queue receipts', () => {
  it('returns ready_for_confirmation shortcut for unambiguous v2 D1/D3 + research_unknown items and starts cleanly after fresh Human confirmation', async () => {
    const v2Source = n7ActionReviewSourceFixture(
      baseQueueNativeSource({
        open_dependencies: ['Pin model revision before queueing.'],
        known_gaps: ['Direction of accuracy change remains open.'],
        dependency_risks: ['Bound spend ceiling before launch.'],
        early_check_obligations: [],
      }),
      {
        open_dependencies: { category: 'D1', action: 'queue_execution' },
        dependency_risks: { category: 'D3', action: 'queue_execution' },
      },
    );
    const { hf, executionRepo, authRepo, confirmations, service } = buildIntakeFixture(v2Source);
    await issueHfJobsTestAuthorization(authRepo, hf.prerequisite.implementation_project_id, NOW);

    const runId = hf.prerequisite.run.run_id;
    const businessKey = 'launch-phase2b-ready-1';

    const preview = await service.previewNativeQueueReview(runId, {
      business_idempotency_key: businessKey,
    });
    assert.equal(preview.status, 'ready_for_confirmation');
    assert.ok(preview.suggested_mapping);
    assert.equal(preview.suggested_mapping.entries.length, 3);
    assert.ok(preview.reviewed_hash);
    assert.ok(preview.reviewed_sources);
    assert.equal(preview.reviewed_sources.length, 1);
    assert.equal(preview.reviewed_sources[0]!.source_hash, preview.reviewed_hash);
    assert.deepEqual(preview.unresolved_item_ids, []);
    assert.deepEqual(preview.required_managed_receipt_categories, []);
    assert.ok(preview.confirmation_request_template);
    assert.equal(
      preview.confirmation_request_template.endpoint,
      `/paper-implementation/projects/${encodeURIComponent(hf.prerequisite.implementation_project_id)}/human-confirmations`,
    );
    assert.deepEqual(preview.confirmation_request_template.required_human_fields, ['rationale']);
    assert.equal(preview.confirmation_request_template.payload.confirmation_scope, 'work_order_admission');
    assert.equal(preview.confirmation_request_template.payload.confirmed_by_actor_type, 'human');
    assert.equal(preview.confirmation_request_template.payload.rationale, null);
    assert.deepEqual(
      preview.confirmation_request_template.payload.reviewed_sources,
      preview.reviewed_sources,
    );
    // Supplying the required Human-authored rationale makes the template payload schema-valid at /human-confirmations.
    const validateConfirmationRequest = new Ajv({ strict: false }).compile(
      createHumanConfirmationRecordRequestSchema,
    );
    assert.equal(
      validateConfirmationRequest(preview.confirmation_request_template.payload),
      false,
      'Unfilled template with null rationale must not bypass Human rationale validation',
    );
    assert.equal(
      validateConfirmationRequest({
        ...preview.confirmation_request_template.payload,
        rationale: 'Human reviewed unambiguous D1/D3 native queue shortcut.',
      }),
      true,
    );

    // Preview must remain strictly read-only (zero attempts created).
    assert.equal((await executionRepo.listRunAttempts(runId)).length, 0);

    // Human signs the confirmation record built from the preview template and launches real-provider execution.
    await confirmations.createHumanConfirmationRecord({
      confirmation_record_id: 'hc_phase2b_1',
      implementation_project_id: hf.prerequisite.implementation_project_id,
      confirmation_scope: preview.confirmation_request_template.payload.confirmation_scope,
      target_refs: preview.confirmation_request_template.payload.target_refs,
      reviewed_sources: preview.confirmation_request_template.payload.reviewed_sources,
      gate_result_refs: [],
      rationale: 'Human reviewed unambiguous D1/D3 native queue shortcut.',
      confirmed_by_actor_type: 'human',
      confirmed_by_actor_id: 'researcher_1',
      status: 'active',
      created_at: NOW,
    });

    const started = await service.startForApi(runId, {
      business_idempotency_key: businessKey,
      n7_deferred_review: {
        mapping: preview.suggested_mapping,
        confirmation_record_id: 'hc_phase2b_1',
      },
    });
    assert.ok(started.recorded_obligation_receipt);
    assert.equal(started.recorded_obligation_receipt.receipt_ref.ref_type, 'n7_queue_obligation_receipt');

    // Verify per-launch receipt resolver reproduces the exact verified receipt ref.
    const verified = await resolveVerifiedRunN7QueueReceipts(runId, executionRepo);
    assert.equal(verified.length, 1);
    assert.equal(verified[0]!.business_idempotency_key, businessKey);
    assert.deepEqual(verified[0]!.receipt_ref, started.recorded_obligation_receipt.receipt_ref);
    assert.deepEqual(verified[0]!.categories, ['D1', 'D3']);
    assert.equal(verified[0]!.confirmed_by_record_id, 'hc_phase2b_1');

    // Verify Lineage surfaces verified queue_obligation_receipts on effective_head_run.
    const lineageService = new PaperImplementationExperimentLineageV2Service({
      repository: {
        listProjectValidationCycles: async () => null,
        findProjectSemanticLineageSnapshot: async () => null,
        findWorkOrderBranchRevisionHistory: async () => null,
        findValidationCycleExperimentLineage: async () => ({
          implementation_project_id: hf.prerequisite.implementation_project_id,
          validation_cycle_id: hf.prerequisite.validation_cycle_id,
          lifecycle_status: 'running',
          target_ref_type: 'experiment_design',
          target_ref_id: 'ed_1',
          target_version_id: 'v1',
          created_at: NOW,
          closure: { closed: false, kind: null, disposition: null, closed_at: null },
          branches: [
            {
              branch_id: hf.prerequisite.external_pi_branch_id,
              branch_key: 'main',
              parent_branch_key: null,
              current_admitted_revision_id: hf.prerequisite.run.external_pi_work_order_revision_id,
              current_admitted_revision_hash: hf.prerequisite.run.external_pi_work_order_revision_hash,
              current_admitted_revision_sequence: hf.prerequisite.run.external_pi_branch_revision_sequence,
              head_revision_id: hf.prerequisite.run.external_pi_work_order_revision_id,
              head_revision_sequence: hf.prerequisite.run.external_pi_branch_revision_sequence,
              head_run_id: runId,
              head_run_manifest_hash: hf.prerequisite.run.run_manifest_hash,
              head_run: {
                run_id: runId,
                run_manifest_hash: hf.prerequisite.run.run_manifest_hash,
                head_acknowledged: true,
                external_pi_branch_id: hf.prerequisite.external_pi_branch_id,
                external_pi_work_order_revision_id: hf.prerequisite.run.external_pi_work_order_revision_id,
                external_pi_work_order_revision_hash: hf.prerequisite.run.external_pi_work_order_revision_hash,
                external_pi_revision_sequence: hf.prerequisite.run.external_pi_branch_revision_sequence,
                cells: hf.prerequisite.cells.map((cell) => ({
                  ordinal: cell.run_cell.ordinal,
                  run_cell_id: cell.run_cell.run_cell_id,
                  cell_key: cell.run_cell.cell_key,
                  training_task_spec_id: cell.task_spec.training_task_spec_id,
                  training_task_spec_hash: cell.task_spec.task_spec_hash,
                })),
                attempts: started.execution_attempts.map((attempt) => ({
                  execution_attempt_id: attempt.execution_attempt_id,
                  run_cell_id: attempt.run_cell_id,
                  attempt_sequence: attempt.attempt_sequence,
                  execution_mode: attempt.execution_mode,
                  lifecycle_state: attempt.lifecycle_state,
                  terminal_reason_code: attempt.terminal_reason_code,
                  updated_at: attempt.updated_at,
                  collection: null,
                })),
              },
            },
          ],
        }),
      },
      readRunQueueReceipts: (id, options) => resolveVerifiedRunN7QueueReceipts(id, executionRepo, options),
    });

    const lineage = await lineageService.getValidationCycleExperimentLineage(
      hf.prerequisite.implementation_project_id,
      hf.prerequisite.validation_cycle_id,
    );
    const headRun = lineage.branches[0]!.effective_head_run;
    assert.ok(headRun);
    assert.deepEqual(headRun.queue_obligation_receipts, verified);

    // Verify Workspace experiment projection surfaces verified queue_obligation_receipts on latest_run.
    const workspaceProj = await buildExperimentAndWritingProjection(
      {
        efAuthRepo: authRepo,
        efExecutionV2Repo: executionRepo,
        piExperimentLineageV2Repo: {
          listProjectValidationCycles: async () => ({
            implementation_project_id: hf.prerequisite.implementation_project_id,
            cycles: [
              {
                validation_cycle_id: hf.prerequisite.validation_cycle_id,
                lifecycle_status: 'running',
                target_ref_type: 'experiment_design',
                target_ref_id: 'ed_1',
                target_version_id: 'v1',
                created_at: NOW,
                closure: { closed: false, kind: null, disposition: null, closed_at: null },
                branch_count: 1,
                admitted_branch_count: 1,
                total_run_count: 1,
                active_real_attempt_count: started.execution_attempts.length,
              },
            ],
          }),
          findValidationCycleExperimentLineage: async () => ({
            implementation_project_id: hf.prerequisite.implementation_project_id,
            validation_cycle_id: hf.prerequisite.validation_cycle_id,
            lifecycle_status: 'running',
            target_ref_type: 'experiment_design',
            target_ref_id: 'ed_1',
            target_version_id: 'v1',
            created_at: NOW,
            closure: { closed: false, kind: null, disposition: null, closed_at: null },
            branches: [
              {
                branch_id: hf.prerequisite.external_pi_branch_id,
                branch_key: 'main',
                parent_branch_key: null,
                current_admitted_revision_id: hf.prerequisite.run.external_pi_work_order_revision_id,
                current_admitted_revision_hash: hf.prerequisite.run.external_pi_work_order_revision_hash,
                current_admitted_revision_sequence: hf.prerequisite.run.external_pi_branch_revision_sequence,
                head_revision_id: hf.prerequisite.run.external_pi_work_order_revision_id,
                head_revision_sequence: hf.prerequisite.run.external_pi_branch_revision_sequence,
                head_run_id: runId,
                head_run_manifest_hash: hf.prerequisite.run.run_manifest_hash,
                head_run: {
                  run_id: runId,
                  run_manifest_hash: hf.prerequisite.run.run_manifest_hash,
                  head_acknowledged: true,
                  external_pi_branch_id: hf.prerequisite.external_pi_branch_id,
                  external_pi_work_order_revision_id: hf.prerequisite.run.external_pi_work_order_revision_id,
                  external_pi_work_order_revision_hash: hf.prerequisite.run.external_pi_work_order_revision_hash,
                  external_pi_revision_sequence: hf.prerequisite.run.external_pi_branch_revision_sequence,
                  cells: hf.prerequisite.cells.map((cell) => ({
                    ordinal: cell.run_cell.ordinal,
                    run_cell_id: cell.run_cell.run_cell_id,
                    cell_key: cell.run_cell.cell_key,
                    training_task_spec_id: cell.task_spec.training_task_spec_id,
                    training_task_spec_hash: cell.task_spec.task_spec_hash,
                  })),
                  attempts: started.execution_attempts.map((attempt) => ({
                    execution_attempt_id: attempt.execution_attempt_id,
                    run_cell_id: attempt.run_cell_id,
                    attempt_sequence: attempt.attempt_sequence,
                    execution_mode: attempt.execution_mode,
                    lifecycle_state: attempt.lifecycle_state,
                    terminal_reason_code: attempt.terminal_reason_code,
                    updated_at: attempt.updated_at,
                    collection: null,
                  })),
                },
              },
            ],
          }),
        },
      },
      hf.prerequisite.implementation_project_id,
      [],
    );
    assert.deepEqual(workspaceProj.experiment?.latest_run?.queue_obligation_receipts, verified);
  });

  it('returns ready_for_confirmation for an empty non-pending catalogue and mapping_required when D2 managed receipt, pairing_pending, or v1 unclassified items exist', async () => {
    // 1. Empty non-pending catalogue -> ready_for_confirmation
    const emptyV2 = n7ActionReviewSourceFixture(
      baseQueueNativeSource({
        open_dependencies: [],
        known_gaps: [],
        dependency_risks: [],
        early_check_obligations: [],
      }),
      {},
    );
    const emptyCtx = buildIntakeFixture(emptyV2);
    await issueHfJobsTestAuthorization(emptyCtx.authRepo, emptyCtx.hf.prerequisite.implementation_project_id, NOW);
    const emptyPreview = await emptyCtx.service.previewNativeQueueReview(
      emptyCtx.hf.prerequisite.run.run_id,
      { business_idempotency_key: 'launch-empty' },
    );
    assert.equal(emptyPreview.status, 'ready_for_confirmation');
    assert.deepEqual(emptyPreview.suggested_mapping?.entries, []);
    assert.deepEqual(emptyPreview.unresolved_item_ids, []);
    assert.deepEqual(emptyPreview.required_managed_receipt_categories, []);

    // 2. D2 managed receipt required on queue_execution -> mapping_required with unresolved_item_ids + required_managed_receipt_categories
    const managedD2 = n7ActionReviewSourceFixture(
      baseQueueNativeSource({
        open_dependencies: ['Pin model revision.'],
        known_gaps: [],
        dependency_risks: ['Supply D2 offline measurement managed receipt before queueing.'],
        early_check_obligations: [],
      }),
      {
        open_dependencies: { category: 'D1', action: 'queue_execution' },
        dependency_risks: { category: 'D2', action: 'queue_execution' },
      },
    );
    const d2Ctx = buildIntakeFixture(managedD2);
    await issueHfJobsTestAuthorization(d2Ctx.authRepo, d2Ctx.hf.prerequisite.implementation_project_id, NOW);
    const d2Preview = await d2Ctx.service.previewNativeQueueReview(
      d2Ctx.hf.prerequisite.run.run_id,
      { business_idempotency_key: 'launch-d2' },
    );
    assert.equal(d2Preview.status, 'mapping_required');
    assert.equal(d2Preview.suggested_mapping, null);
    assert.equal(d2Preview.reviewed_hash, null);
    assert.equal(d2Preview.confirmation_request_template, null);
    assert.equal(d2Preview.unresolved_item_ids.length, 1);
    assert.deepEqual(d2Preview.required_managed_receipt_categories, ['D2']);

    // 3. pairing_pending -> read-only preview without mapping returns mapping_required (no approval digest),
    // while supplying mapping still enforces the strict fresh-action 409 N7_V2_PAIRING_PENDING gate.
    const pendingFixture = n7QuestionReviewV2Fixture('pairing_pending');
    const pendingSource: N7QueueNativeSource = {
      schema_version: 'n7_native_deferred_source@v2',
      contract: {
        ref_id: pendingFixture.ref.ref_id,
        version_id: pendingFixture.ref.version_id,
      },
      confirmed_snapshot_hash: pendingFixture.checkpoint.targetSnapshotHash,
      promotion_snapshot_hash: `sha256:${'b'.repeat(64)}`,
      answerability_plan_id: pendingFixture.plan.topic_question_answerability_plan_id,
      deferred: {
        open_dependencies: pendingFixture.plan.open_dependencies,
        known_gaps: pendingFixture.plan.known_gaps,
        dependency_risks: pendingFixture.plan.dependency_risks,
        early_check_obligations: [],
      },
      question_review: pendingFixture.binding,
      preparation_id: 'prep_pending',
      preparation_source_hash: `sha256:${'d'.repeat(64)}`,
    };
    const pendingCtx = buildIntakeFixture(pendingSource);
    await issueHfJobsTestAuthorization(pendingCtx.authRepo, pendingCtx.hf.prerequisite.implementation_project_id, NOW);
    const pendingPreview = await pendingCtx.service.previewNativeQueueReview(
      pendingCtx.hf.prerequisite.run.run_id,
      { business_idempotency_key: 'launch-pending' },
    );
    assert.equal(pendingPreview.status, 'mapping_required');
    assert.equal(pendingPreview.reviewed_hash, null);
    assert.equal(pendingPreview.confirmation_request_template, null);
    assert.equal(pendingPreview.unresolved_item_ids.length, pendingPreview.catalogue.items.length);
    await assert.rejects(
      () => pendingCtx.service.previewNativeQueueReview(
        pendingCtx.hf.prerequisite.run.run_id,
        {
          business_idempotency_key: 'launch-pending',
          mapping: {
            schema_version: 'n7_deferred_mapping@v1',
            catalogue_hash: pendingPreview.catalogue_hash,
            entries: [],
          },
        },
      ),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.statusCode, 409);
        assert.equal(error.details?.reason_code, 'N7_V2_PAIRING_PENDING');
        return true;
      },
    );

    // 3b. non-queue_execution binding (offline_measurement) -> mapping_required (never invents external target refs)
    const nonQueueV2 = n7ActionReviewSourceFixture(
      baseQueueNativeSource({
        open_dependencies: ['Pin model revision.'],
        known_gaps: [],
        dependency_risks: ['Complete offline measurement check.'],
        early_check_obligations: [],
      }),
      {
        open_dependencies: { category: 'D1', action: 'queue_execution' },
        dependency_risks: { category: 'D2', action: 'offline_measurement' },
      },
    );
    const nonQueueCtx = buildIntakeFixture(nonQueueV2);
    await issueHfJobsTestAuthorization(nonQueueCtx.authRepo, nonQueueCtx.hf.prerequisite.implementation_project_id, NOW);
    const nonQueuePreview = await nonQueueCtx.service.previewNativeQueueReview(
      nonQueueCtx.hf.prerequisite.run.run_id,
      { business_idempotency_key: 'launch-non-queue' },
    );
    assert.equal(nonQueuePreview.status, 'mapping_required');
    assert.equal(nonQueuePreview.suggested_mapping, null);
    assert.equal(nonQueuePreview.unresolved_item_ids.length, 1);
    assert.deepEqual(nonQueuePreview.required_managed_receipt_categories, []);

    // 4. v1 unclassified non-empty catalogue under DEFAULT v2 policy -> read-only preview returns mapping_required
    // without throwing 409, while supplying mapping to obtain an approval digest still fails 409.
    const v1Source = baseQueueNativeSource({
      open_dependencies: ['Unclassified v1 dependency.'],
      known_gaps: [],
      dependency_risks: [],
      early_check_obligations: [],
    });
    const v1DefaultPolicyCtx = buildIntakeFixture(v1Source);
    await issueHfJobsTestAuthorization(
      v1DefaultPolicyCtx.authRepo,
      v1DefaultPolicyCtx.hf.prerequisite.implementation_project_id,
      NOW,
    );
    const v1Preview = await v1DefaultPolicyCtx.service.previewNativeQueueReview(
      v1DefaultPolicyCtx.hf.prerequisite.run.run_id,
      { business_idempotency_key: 'launch-v1' },
    );
    assert.equal(v1Preview.status, 'mapping_required');
    assert.equal(v1Preview.reviewed_hash, null);
    assert.equal(v1Preview.confirmation_request_template, null);
    assert.equal(v1Preview.unresolved_item_ids.length, 1);
    assert.deepEqual(v1Preview.required_managed_receipt_categories, []);
    await assert.rejects(
      () => v1DefaultPolicyCtx.service.previewNativeQueueReview(
        v1DefaultPolicyCtx.hf.prerequisite.run.run_id,
        {
          business_idempotency_key: 'launch-v1',
          mapping: {
            schema_version: 'n7_deferred_mapping@v1',
            catalogue_hash: v1Preview.catalogue_hash,
            entries: [],
          },
        },
      ),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.statusCode, 409);
        return true;
      },
    );

    // 5. inspectStart checks branch retirement BEFORE source validation (so retired branch returns BRANCH_RETIRED even when canStartSource returns false).
    const retiredHf = createHfJobsExecutionFixture();
    const retiredAuth = new InMemoryExperimentFoundationExecutionAuthorizationV2Repository();
    const retiredExec = new InMemoryExperimentFoundationExecutionV2Repository({
      authorizationRepository: retiredAuth,
      realProviderPrerequisites: [retiredHf.prerequisite],
    });
    const retiredService = new ExperimentFoundationRealProviderIntakeV2Service({
      repository: retiredExec,
      authorizationRepository: retiredAuth,
      priceSource: async () => 10_000,
      cycleClosureLookup: { isCycleClosed: async () => false },
      executionBundleResolver: { resolveActiveReadyExact: async () => ({ revision: retiredHf.bundle }) },
      profileResolver: async () => retiredHf.profile,
      intakeEnabled: () => true,
      isBranchRetired: async () => true,
      canStartSource: async () => false,
      n7QueueReview: { confirmations: new InMemoryPaperImplementationHumanConfirmationRepository() },
      now: () => NOW,
    });
    const readinessOnRetired = await retiredService.inspectStart(retiredHf.prerequisite.run.run_id);
    assert.deepEqual(readinessOnRetired, { available: false, reason_code: 'BRANCH_RETIRED' });
  });

  it('returns actionable 422 EXECUTION_SCOPE_DRIFT recommended_routes when Pack B endpoints are called on a real-provider Attempt', async () => {
    const emptyV2 = n7ActionReviewSourceFixture(
      baseQueueNativeSource({
        open_dependencies: [],
        known_gaps: [],
        dependency_risks: [],
        early_check_obligations: [],
      }),
      {},
    );
    const { hf, executionRepo, authRepo, service: intake } = buildIntakeFixture(emptyV2);
    await issueHfJobsTestAuthorization(authRepo, hf.prerequisite.implementation_project_id, NOW);
    const started = await intake.startForApi(hf.prerequisite.run.run_id, {
      business_idempotency_key: 'launch-scope-drift-1',
    });
    const realAttemptId = started.execution_attempts[0]!.execution_attempt_id;

    const executionV2Service = new ExperimentFoundationExecutionV2Service({
      repository: executionRepo,
      readinessRevalidator: {
        revalidateReadiness: async () => {
          throw new Error('not expected');
        },
      },
      intakeEnabled: () => true,
      cycleClosureLookup: { isCycleClosed: async () => false },
    });

    await assert.rejects(
      () => executionV2Service.getExecutionAttempt(realAttemptId),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.statusCode, 422);
        assert.equal(error.errorCode, 'GATE_CONSTRAINT_FAILED');
        assert.equal(error.details?.reason_code, 'EXECUTION_SCOPE_DRIFT');
        assert.equal(error.details?.attempt_id, realAttemptId);
        assert.equal(error.details?.run_id, hf.prerequisite.run.run_id);
        assert.equal(error.details?.execution_mode, 'real_provider');
        assert.equal(error.details?.provenance, 'real_provider');
        assert.equal(error.details?.next_action, 'use_real_provider_control_or_projection_routes');
        assert.deepEqual(error.details?.recommended_routes, {
          cancel: `/experiment-foundation/v2/execution-attempts/${encodeURIComponent(realAttemptId)}/real-provider-cancel`,
          lineage_status: `/paper-implementation/projects/${encodeURIComponent(hf.prerequisite.implementation_project_id)}/validation-cycles/${encodeURIComponent(hf.prerequisite.validation_cycle_id)}/experiment-lineage`,
        });
        return true;
      },
    );
  });

  it('preserves multiple per-launch verified receipts on partial-cell retry and fails closed on tampered snapshots', async () => {
    const emptyV2 = n7ActionReviewSourceFixture(
      baseQueueNativeSource({
        open_dependencies: [],
        known_gaps: [],
        dependency_risks: [],
        early_check_obligations: [],
      }),
      {},
    );
    const { hf, executionRepo, authRepo, service } = buildIntakeFixture(emptyV2, { maxAttempts: 2 });
    await issueHfJobsTestAuthorization(authRepo, hf.prerequisite.implementation_project_id, NOW);
    const runId = hf.prerequisite.run.run_id;

    // Launch 1 creates attempts for both cells under key-1.
    const launch1 = await service.startForApi(runId, {
      business_idempotency_key: 'launch-multi-1',
    });
    assert.equal(launch1.execution_attempts.length, 2);
    const cell1Attempt = launch1.execution_attempts[0]!;
    const cell2Attempt1 = launch1.execution_attempts[1]!;

    // Cancel cell 2 while prepared, and run cell 1 to succeeded via real worker + fake HF transport,
    // so launch 2 retries ONLY cell 2 under a distinct workflow_business_key.
    await service.cancelForApi(cell2Attempt1.execution_attempt_id, {
      business_idempotency_key: 'cancel-cell2-multi',
    });
    const fakeHf = new HfJobsHttpFake();
    const transport = new ExperimentFoundationHfJobsTransportV1({
      fetch: fakeHf.fetch,
      tokenProvider: fakeHf.tokenProvider,
      writerTokenProvider: fakeHf.writerTokenProvider,
    });
    let workerNowMs = Date.parse(NOW);
    const worker = new ExperimentFoundationRealProviderCommandV2Worker({
      repository: executionRepo,
      transport,
      authorizationRepository: authRepo,
      executionBundleResolver: {
        resolveActiveReadyExact: async () => ({ revision: hf.bundle }),
      },
      profileResolver: async () => hf.profile,
      canSubmitSource: async () => emptyV2,
      scientificSourcePreparationService: new ExperimentFoundationScientificSourcePreparationServiceV1({
        protocolResolver: async () => null,
      }),
      controlDrainEnabled: () => true,
      now: () => new Date(workerNowMs).toISOString(),
    });
    const submitted = await worker.runOnce();
    assert.equal(submitted.completed_count, 1);
    fakeHf.succeedAll();
    workerNowMs += 60_000;
    const reconciled = await worker.runOnce();
    assert.equal(reconciled.completed_count, 1);

    const launch2 = await service.startForApi(runId, {
      business_idempotency_key: 'launch-multi-2',
    });
    assert.equal(launch2.execution_attempts.length, 1);
    const cell2Attempt2 = launch2.execution_attempts[0]!;
    assert.equal(cell2Attempt2.run_cell_id, cell2Attempt1.run_cell_id);

    // Both contributing launches must be preserved (never collapsed to 1 receipt).
    const allContributing = await resolveVerifiedRunN7QueueReceipts(runId, executionRepo);
    assert.equal(allContributing.length, 2);
    assert.deepEqual(
      allContributing.map((item) => item.business_idempotency_key),
      ['launch-multi-1', 'launch-multi-2'],
    );
    assert.deepEqual(
      allContributing.map((item) => item.receipt_ref),
      [launch1.recorded_obligation_receipt!.receipt_ref, launch2.recorded_obligation_receipt!.receipt_ref],
    );

    // Explicitly passing contributingAttemptIds from sources preserves both launches too.
    const bySources = await resolveVerifiedRunN7QueueReceipts(runId, executionRepo, {
      contributingAttemptIds: [cell1Attempt.execution_attempt_id, cell2Attempt2.execution_attempt_id],
    });
    assert.equal(bySources.length, 2);

    // Tampered snapshot must fail closed with 409 N7_RECEIPT_SNAPSHOT_INVALID.
    const tamperedReader: RunN7QueueReceiptReader = {
      listRunAttempts: (id) => executionRepo.listRunAttempts(id),
      findRealProviderExecutionStart: async (id, key) => {
        const outcome = await executionRepo.findRealProviderExecutionStart(id, key);
        if (!outcome) return null;
        const cloned = structuredClone(outcome);
        const anchor = cloned.events.find((e) => Object.hasOwn(e.event_snapshot, 'n7_queue_receipt'))!;
        (anchor.event_snapshot as Record<string, unknown>).n7_queue_receipt = {
          ...(anchor.event_snapshot.n7_queue_receipt as Record<string, unknown>),
          business_idempotency_key: 'tampered-key',
        };
        return cloned;
      },
    };
    await assert.rejects(
      () => resolveVerifiedRunN7QueueReceipts(runId, tamperedReader),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.statusCode, 409);
        assert.equal(error.details?.reason_code, 'N7_RECEIPT_SNAPSHOT_INVALID');
        return true;
      },
    );

    // Committed-launch reconstruction drift (ExperimentFoundationExecutionV2ConstraintError) must NOT be treated as historical absence.
    const driftedReader: RunN7QueueReceiptReader = {
      listRunAttempts: (id) => executionRepo.listRunAttempts(id),
      findRealProviderExecutionStart: async () => {
        throw new ExperimentFoundationExecutionV2ConstraintError(
          'EXECUTION_SCOPE_DRIFT',
          'Committed workflow start has a drifted cell subset.',
        );
      },
    };
    await assert.rejects(
      () => resolveVerifiedRunN7QueueReceipts(runId, driftedReader),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.statusCode, 409);
        assert.equal(error.details?.reason_code, 'N7_RECEIPT_SNAPSHOT_INVALID');
        assert.equal(error.details?.source_reason_code, 'EXECUTION_SCOPE_DRIFT');
        return true;
      },
    );

    // Lineage receipt enrichment must stay pinned to the attempts in the lineage snapshot (not newer retries added afterwards).
    const snapshotLineageService = new PaperImplementationExperimentLineageV2Service({
      repository: {
        listProjectValidationCycles: async () => null,
        findProjectSemanticLineageSnapshot: async () => null,
        findWorkOrderBranchRevisionHistory: async () => null,
        findValidationCycleExperimentLineage: async () => ({
          implementation_project_id: hf.prerequisite.implementation_project_id,
          validation_cycle_id: hf.prerequisite.validation_cycle_id,
          lifecycle_status: 'running',
          target_ref_type: 'experiment_design',
          target_ref_id: 'ed_1',
          target_version_id: 'v1',
          created_at: NOW,
          closure: { closed: false, kind: null, disposition: null, closed_at: null },
          branches: [
            {
              branch_id: hf.prerequisite.external_pi_branch_id,
              branch_key: 'main',
              parent_branch_key: null,
              current_admitted_revision_id: hf.prerequisite.run.external_pi_work_order_revision_id,
              current_admitted_revision_hash: hf.prerequisite.run.external_pi_work_order_revision_hash,
              current_admitted_revision_sequence: hf.prerequisite.run.external_pi_branch_revision_sequence,
              head_revision_id: hf.prerequisite.run.external_pi_work_order_revision_id,
              head_revision_sequence: hf.prerequisite.run.external_pi_branch_revision_sequence,
              head_run_id: hf.prerequisite.run.run_id,
              head_run_manifest_hash: hf.prerequisite.run.run_manifest_hash,
              head_run: {
                run_id: hf.prerequisite.run.run_id,
                run_manifest_hash: hf.prerequisite.run.run_manifest_hash,
                head_acknowledged: true,
                external_pi_branch_id: hf.prerequisite.external_pi_branch_id,
                external_pi_work_order_revision_id: hf.prerequisite.run.external_pi_work_order_revision_id,
                external_pi_work_order_revision_hash: hf.prerequisite.run.external_pi_work_order_revision_hash,
                external_pi_revision_sequence: hf.prerequisite.run.external_pi_branch_revision_sequence,
                cells: hf.prerequisite.cells.map((cell, index) => ({
                  ordinal: index + 1,
                  run_cell_id: cell.run_cell.run_cell_id,
                  cell_key: cell.run_cell.cell_key,
                  training_task_spec_id: cell.task_spec.training_task_spec_id,
                  training_task_spec_hash: cell.task_spec.task_spec_hash,
                })),
                // Snapshot only contains launch-multi-1 attempts (taken before launch-multi-2 existed).
                attempts: launch1.execution_attempts.map((attempt) => ({
                  execution_attempt_id: attempt.execution_attempt_id,
                  run_cell_id: attempt.run_cell_id,
                  attempt_sequence: attempt.attempt_sequence,
                  execution_mode: attempt.execution_mode,
                  lifecycle_state: attempt.lifecycle_state,
                  terminal_reason_code: attempt.terminal_reason_code,
                  updated_at: attempt.updated_at,
                  collection: null,
                })),
              },
            },
          ],
        }),
      },
      readRunQueueReceipts: (id, options) => resolveVerifiedRunN7QueueReceipts(id, executionRepo, options),
    });
    const snapshotLineage = await snapshotLineageService.getValidationCycleExperimentLineage(
      hf.prerequisite.implementation_project_id,
      hf.prerequisite.validation_cycle_id,
    );
    assert.deepEqual(
      snapshotLineage.branches[0]!.effective_head_run?.queue_obligation_receipts?.map(
        (item) => item.business_idempotency_key,
      ),
      ['launch-multi-1'],
      'Lineage receipt enrichment must resolve strictly for the attempts in the lineage snapshot',
    );
  });

  it('keeps historical 7-column CSV byte-exact without queue_obligation_receipt_refs and appends 8th column while keeping n7_confirmation_qualification=not_established when present', () => {
    const baseDelivery = {
      schema_version: 'PaperImplementationScientificWritingDelivery@v1' as const,
      writing_entry_packet_id: 'wep_1',
      dossier: {
        dossier_id: 'dossier_1',
        implementation_project_id: 'impl_1',
        dossier_version: 'v1',
        dossier_status: 'ready_for_writing',
        dossier_hash: `sha256:${'1'.repeat(64)}`,
      } as unknown as ScientificWritingDelivery['dossier'],
      preparation_binding: {} as ScientificWritingDelivery['preparation_binding'],
      accepted_preview: { limitations: [] } as unknown as ScientificWritingDelivery['accepted_preview'],
      closure: {
        scientific_authority: {
          n7_confirmation_qualification: 'not_established',
        },
      } as unknown as ScientificWritingDelivery['closure'],
      result_packet_ref: { ref_type: 'result_interpretation_packet', ref_id: 'rip_1' },
      validation_report_ref: { ref_type: 'scientific_validation_report', ref_id: 'svr_1' },
      invocation: {
        receipt_id: 'inv_1',
        input_hash: 'a'.repeat(64),
        watermark_hash: `sha256:${'2'.repeat(64)}`,
        model_option_id: 'model_1',
        proposal_id: 'prop_1',
        proposal_hash: 'hash_1',
      },
      sources: [],
      comparison: {} as ScientificWritingDelivery['comparison'],
      rows: [
        {
          row_key: 'base-zero-shot',
          value: 500000,
          unit: 'ppm',
          display_value: '50.0000',
          display_unit: 'percent' as const,
          observation_refs: [],
        },
        {
          row_key: 'lora-r8',
          value: 600000,
          unit: 'ppm',
          display_value: '60.0000',
          display_unit: 'percent' as const,
          observation_refs: [],
        },
        {
          row_key: 'difference',
          value: 100000,
          unit: 'ppm',
          display_value: '10.0000',
          display_unit: 'percentage_points' as const,
          observation_refs: [],
        },
      ],
      generator: {
        version: 'protocol-scientific-writing@v1',
        profile_hash: `sha256:${'3'.repeat(64)}`,
        selection_rule: 'rule',
        conversion_rule: 'conv',
        decimal_places: 4,
      },
      content_hash: `sha256:${'4'.repeat(64)}`,
    } satisfies ScientificWritingDelivery;

    // 1. Historical delivery (no queue_obligation_receipt_refs) -> exact 7 columns!
    const historicalCsv = scientificWritingDeliveryCsv(baseDelivery);
    const historicalLines = historicalCsv.trimEnd().split('\r\n');
    assert.equal(
      historicalLines[0],
      '"row","value","unit","display_value","display_unit","delivery_hash","n7_confirmation_qualification"',
    );
    assert.equal(
      historicalLines[1],
      `"base-zero-shot","500000","ppm","50.0000","percent","${baseDelivery.content_hash}","not_established"`,
    );

    // 2. Delivery with verified queue_obligation_receipt_refs -> 8 columns, column 7 STILL "not_established"!
    const withReceipts: ScientificWritingDelivery = {
      ...baseDelivery,
      queue_obligation_receipt_refs: [
        {
          ref_type: 'n7_queue_obligation_receipt',
          ref_id: 'run_1',
          version_id: `sha256:${'5'.repeat(64)}`,
        },
        {
          ref_type: 'n7_queue_obligation_receipt',
          ref_id: 'run_1',
          version_id: `sha256:${'6'.repeat(64)}`,
        },
      ],
    };
    const enhancedCsv = scientificWritingDeliveryCsv(withReceipts);
    const enhancedLines = enhancedCsv.trimEnd().split('\r\n');
    assert.equal(
      enhancedLines[0],
      '"row","value","unit","display_value","display_unit","delivery_hash","n7_confirmation_qualification","n7_queue_obligation_receipt_refs"',
    );
    assert.equal(
      enhancedLines[1],
      `"base-zero-shot","500000","ppm","50.0000","percent","${baseDelivery.content_hash}","not_established","n7_queue_obligation_receipt:run_1@sha256:${'5'.repeat(64)};n7_queue_obligation_receipt:run_1@sha256:${'6'.repeat(64)}"`,
    );

    // Verify helper signatures compile and hash preservation invariant for PaperImplementationWritingDeliveryService export.
    assert.equal(typeof PaperImplementationWritingDeliveryService, 'function');
    assert.equal(typeof readScientificWritingDelivery, 'function');
    assert.ok(
      serverHashExperimentV2SemanticContent({
        record_kind: 'PaperImplementationScientificWritingDelivery',
        schema_version: 'PaperImplementationScientificWritingDelivery@v1',
        hash_profile: 'pi-scientific-writing-json@v1',
        content: { a: 1 },
      }).startsWith('sha256:'),
    );
    const packetStub: Partial<PaperImplementationWritingEntryPacket> = { writing_entry_packet_id: 'wep_1' };
    assert.equal(packetStub.writing_entry_packet_id, 'wep_1');
  });

  it('Pass-2 Astra hardening: separates inspectStartSource for pairing_pending preview and surfaces queue_obligation_receipts_error instead of silent [] on invalid receipts', async () => {
    // 1. When production canStartSource rejects a pairing_pending source (returning false) while inspectStartSource
    // returns the verified pairing_pending source, previewNativeQueueReview MUST return 200 mapping_required
    // while inspectStart remains blocked via canStartSource!
    const pendingFixture = n7QuestionReviewV2Fixture('pairing_pending');
    const pendingSource: N7QueueNativeSource = {
      schema_version: 'n7_native_deferred_source@v2',
      contract: {
        ref_id: pendingFixture.ref.ref_id,
        version_id: pendingFixture.ref.version_id,
      },
      confirmed_snapshot_hash: pendingFixture.checkpoint.targetSnapshotHash,
      promotion_snapshot_hash: `sha256:${'b'.repeat(64)}`,
      answerability_plan_id: pendingFixture.plan.topic_question_answerability_plan_id,
      deferred: {
        open_dependencies: pendingFixture.plan.open_dependencies,
        known_gaps: pendingFixture.plan.known_gaps,
        dependency_risks: pendingFixture.plan.dependency_risks,
        early_check_obligations: [],
      },
      question_review: pendingFixture.binding,
      preparation_id: 'prep_pending_separated',
      preparation_source_hash: `sha256:${'d'.repeat(64)}`,
    };
    const hf = createHfJobsExecutionFixture();
    const authRepo = new InMemoryExperimentFoundationExecutionAuthorizationV2Repository();
    const executionRepo = new InMemoryExperimentFoundationExecutionV2Repository({
      authorizationRepository: authRepo,
      realProviderPrerequisites: [hf.prerequisite],
    });
    const confirmations = new InMemoryPaperImplementationHumanConfirmationRepository();
    await issueHfJobsTestAuthorization(authRepo, hf.prerequisite.implementation_project_id, NOW);

    const separatedService = new ExperimentFoundationRealProviderIntakeV2Service({
      repository: executionRepo,
      authorizationRepository: authRepo,
      cycleClosureLookup: { isCycleClosed: async () => false },
      executionBundleResolver: { resolveActiveReadyExact: async () => ({ revision: hf.bundle }) },
      profileResolver: async () => hf.profile,
      priceSource: async () => 100,
      canStartSource: async () => false,
      inspectStartSource: async () => pendingSource,
      n7QueueReview: { confirmations },
      intakeEnabled: () => true,
      controlEnabled: () => true,
      now: () => NOW,
    });

    const preview = await separatedService.previewNativeQueueReview(hf.prerequisite.run.run_id, {
      business_idempotency_key: 'preview-pairing-pending-separated',
    });
    assert.equal(preview.status, 'mapping_required');
    assert.equal(preview.reviewed_hash, null);
    assert.equal(preview.confirmation_request_template, null);
    assert.equal(preview.unresolved_item_ids.length, preview.catalogue.items.length);

    const startInspection = await separatedService.inspectStart(hf.prerequisite.run.run_id);
    assert.equal(startInspection.available, false);
    assert.equal(startInspection.reason_code, 'EXECUTION_SCOPE_DRIFT');

    // 2. When a verified run's N7 queue receipt snapshot is corrupted, buildExperimentAndWritingProjection
    // MUST expose queue_obligation_receipts_error instead of silently swallowing the error into []!
    const validSource = n7ActionReviewSourceFixture(
      baseQueueNativeSource({
        open_dependencies: ['Pin model revision.'],
        known_gaps: [],
        dependency_risks: [],
        early_check_obligations: [],
      }),
      { open_dependencies: { category: 'D1', action: 'queue_execution' } },
    );
    const validCtx = buildIntakeFixture(validSource);
    await issueHfJobsTestAuthorization(validCtx.authRepo, validCtx.hf.prerequisite.implementation_project_id, NOW);
    const runId = validCtx.hf.prerequisite.run.run_id;
    const ready = await validCtx.service.previewNativeQueueReview(runId, {
      business_idempotency_key: 'launch-corrupted-receipt-test',
    });
    assert.equal(ready.status, 'ready_for_confirmation');
    await validCtx.confirmations.createHumanConfirmationRecord({
      confirmation_record_id: 'hc_corrupt_receipt_1',
      implementation_project_id: validCtx.hf.prerequisite.implementation_project_id,
      confirmation_scope: 'work_order_admission',
      target_refs: ready.target_refs,
      reviewed_sources: ready.reviewed_sources!,
      gate_result_refs: [],
      rationale: 'Approved queue review for projection corruption test.',
      confirmed_by_actor_type: 'human',
      confirmed_by_actor_id: 'researcher_1',
      status: 'active',
      created_at: NOW,
    });
    const launched = await validCtx.service.startForApi(runId, {
      business_idempotency_key: 'launch-corrupted-receipt-test',
      n7_deferred_review: {
        confirmation_record_id: 'hc_corrupt_receipt_1',
        mapping: ready.suggested_mapping!,
      },
    });

    const corruptedProjection = await buildExperimentAndWritingProjection(
      {
        efAuthRepo: validCtx.authRepo,
        efExecutionV2Repo: {
          listRunAttempts: (id) => validCtx.executionRepo.listRunAttempts(id),
          findRealProviderExecutionStart: async () => {
            throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Tampered N7 queue receipt snapshot.', {
              reason_code: 'N7_RECEIPT_SNAPSHOT_INVALID',
            });
          },
          resolveRealProviderRunPrerequisite: (id) => validCtx.executionRepo.resolveRealProviderRunPrerequisite(id),
          readRunProjectionFacts: (id) => validCtx.executionRepo.readRunProjectionFacts(id),
          listAttemptCommands: (id) => validCtx.executionRepo.listAttemptCommands(id),
          listAttemptCollections: (id) => validCtx.executionRepo.listAttemptCollections(id),
          listAttemptProvisionalOutputs: (id) => validCtx.executionRepo.listAttemptProvisionalOutputs(id),
        },
        piExperimentLineageV2Repo: {
          listProjectValidationCycles: async () => ({
            implementation_project_id: validCtx.hf.prerequisite.implementation_project_id,
            cycles: [
              {
                validation_cycle_id: validCtx.hf.prerequisite.validation_cycle_id,
                lifecycle_status: 'running',
                target_ref_type: 'experiment_design',
                target_ref_id: 'ed_1',
                target_version_id: 'v1',
                created_at: NOW,
                closure: { closed: false, kind: null, disposition: null, closed_at: null },
                branch_count: 1,
                admitted_branch_count: 1,
                total_run_count: 1,
                active_real_attempt_count: launched.execution_attempts.length,
              },
            ],
          }),
          findValidationCycleExperimentLineage: async () => ({
            implementation_project_id: validCtx.hf.prerequisite.implementation_project_id,
            validation_cycle_id: validCtx.hf.prerequisite.validation_cycle_id,
            lifecycle_status: 'running',
            target_ref_type: 'experiment_design',
            target_ref_id: 'ed_1',
            target_version_id: 'v1',
            created_at: NOW,
            closure: { closed: false, kind: null, disposition: null, closed_at: null },
            branches: [
              {
                branch_id: validCtx.hf.prerequisite.external_pi_branch_id,
                branch_key: 'main',
                parent_branch_key: null,
                current_admitted_revision_id: validCtx.hf.prerequisite.run.external_pi_work_order_revision_id,
                current_admitted_revision_hash: validCtx.hf.prerequisite.run.external_pi_work_order_revision_hash,
                current_admitted_revision_sequence: validCtx.hf.prerequisite.run.external_pi_branch_revision_sequence,
                head_revision_id: validCtx.hf.prerequisite.run.external_pi_work_order_revision_id,
                head_revision_sequence: validCtx.hf.prerequisite.run.external_pi_branch_revision_sequence,
                head_run_id: runId,
                head_run_manifest_hash: validCtx.hf.prerequisite.run.run_manifest_hash,
                head_run: {
                  run_id: runId,
                  run_manifest_hash: validCtx.hf.prerequisite.run.run_manifest_hash,
                  head_acknowledged: true,
                  external_pi_branch_id: validCtx.hf.prerequisite.external_pi_branch_id,
                  external_pi_work_order_revision_id: validCtx.hf.prerequisite.run.external_pi_work_order_revision_id,
                  external_pi_work_order_revision_hash: validCtx.hf.prerequisite.run.external_pi_work_order_revision_hash,
                  external_pi_revision_sequence: validCtx.hf.prerequisite.run.external_pi_branch_revision_sequence,
                  cells: validCtx.hf.prerequisite.cells.map((cell) => ({
                    ordinal: cell.run_cell.ordinal,
                    run_cell_id: cell.run_cell.run_cell_id,
                    cell_key: cell.run_cell.cell_key,
                    training_task_spec_id: cell.task_spec.training_task_spec_id,
                    training_task_spec_hash: cell.task_spec.task_spec_hash,
                  })),
                  attempts: launched.execution_attempts.map((attempt) => ({
                    execution_attempt_id: attempt.execution_attempt_id,
                    run_cell_id: attempt.run_cell_id,
                    attempt_sequence: attempt.attempt_sequence,
                    execution_mode: attempt.execution_mode,
                    lifecycle_state: attempt.lifecycle_state,
                    terminal_reason_code: attempt.terminal_reason_code,
                    updated_at: attempt.updated_at,
                    collection: null,
                  })),
                },
              },
            ],
          }),
        },
      },
      validCtx.hf.prerequisite.implementation_project_id,
      [],
    );
    assert.equal(corruptedProjection.experiment?.latest_run?.queue_obligation_receipts, undefined);
    assert.match(
      corruptedProjection.experiment?.latest_run?.queue_obligation_receipts_error ?? '',
      /Tampered N7 queue receipt snapshot/,
    );
  });
});
