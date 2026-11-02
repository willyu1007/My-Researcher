import { seedPreparationDesign } from '../test-support/experiment-preparation-design-fixture.js';
import { AppError } from '../errors/app-error.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import { serverHashPaperImplementationExperimentV2WorkOrderRevision } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import { ExperimentPreparationService } from './experiment-preparation-service.js';
import { ExperimentPreparationMaterializer } from './experiment-preparation-materializer.js';
import { ExperimentFoundationV2Service } from './experiment-foundation-v2-service.js';
import { ExperimentFoundationExecutionBundleV2Service } from './experiment-foundation-execution-bundle-v2-service.js';
import { PaperImplementationExperimentV2AdmissionService } from './paper-implementation-experiment-v2-admission-service.js';
import { PrismaExperimentPreparationRepository } from '../repositories/prisma/prisma-experiment-preparation-repository.js';
import { PrismaExperimentFoundationV2Repository } from '../repositories/prisma/prisma-experiment-foundation-v2-repository.js';
import { PrismaExperimentFoundationExecutionBundleV2Repository } from '../repositories/prisma/prisma-experiment-foundation-execution-bundle-v2-repository.js';
import { PrismaPaperImplementationExperimentSpineV2Repository } from '../repositories/prisma/prisma-paper-implementation-experiment-spine-v2-repository.js';
import { openVerifiedDisposablePostgresTestDatabase } from '../test-support/disposable-postgres-test-database.js';
import { preparationIntent } from '../test-support/experiment-preparation-fixture.js';
import type { ExperimentPreparationPreview } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';

const enabled = process.env.PAPER_IMPLEMENTATION_EXPERIMENT_PREPARATION_RELATIONAL_PRISMA === '1';
const skip = enabled ? false : 'requires explicitly marked randomized disposable PostgreSQL';

function compose(prisma: PrismaClient, fail?: () => void) {
  const assets = new PrismaExperimentFoundationV2Repository(prisma);
  const repository = new PrismaExperimentPreparationRepository(prisma);
  const admission = new PaperImplementationExperimentV2AdmissionService({
    repository: new PrismaPaperImplementationExperimentSpineV2Repository(prisma, { preparationFailpoint: fail }),
    admissionEnabled: () => true,
    cycleClosureLookup: { isCycleClosed: async (id) => !!(await prisma.paperImplementationValidationCycleClosureV2.findUnique({ where: { validationCycleId: id } })) },
    scopeReader: { async resolveExactScope(project, cycle) {
      const row = await prisma.paperImplementationValidationCycle.findFirst({ where: { id: cycle, implementationProjectId: project } });
      return row ? { implementation_project_id: project, validation_cycle_id: cycle,
        implementation_project_lifecycle_status: 'active', validation_cycle_lifecycle_status: 'admitted' } : null;
    } },
  });
  return { repository, admission, service: new ExperimentPreparationService({ repository, admission, enabled: () => true,
    materializer: new ExperimentPreparationMaterializer({ assetRepository: assets, assets: new ExperimentFoundationV2Service(assets),
      bundles: new ExperimentFoundationExecutionBundleV2Service({ repository: new PrismaExperimentFoundationExecutionBundleV2Repository(prisma) }) }) }) };
}

async function scope(prisma: PrismaClient) {
  const project = `prep-project-${randomUUID()}`; const cycle = `prep-cycle-${randomUUID()}`;
  const intent = preparationIntent(); intent.assertion_refs[0]!.ref_id = `assertion-${randomUUID()}`;
  const now = new Date();
  await prisma.paperImplementationProject.create({ data: { id: project, intakeSnapshotId: project, titleCardId: project,
    paperProjectBridgeId: project, bridgePayloadHash: `sha256:${'a'.repeat(64)}`, lifecycleStatus: 'active',
    freshnessStatus: 'fresh', sourceStatus: 'active', versionNumber: 1, createdBy: 'test', createdAt: now, updatedAt: now } });
  await prisma.paperImplementationMotiveAssertion.create({ data: { id: intent.assertion_refs[0]!.ref_id,
    implementationProjectId: project, motiveId: 'motive', coreMotiveVersionId: 'motive-v1', assertionType: 'mechanism',
    assertionText: 'A bounded comparison', importanceRole: 'central', mustHoldForMotiveToContinue: true,
    minimumSupportLevel: 'preliminary', status: 'active', createdBy: 'test', createdAt: now } });
  await prisma.paperImplementationValidationCycle.create({ data: { id: cycle, implementationProjectId: project,
    inputSnapshotId: cycle, targetRefType: 'motive_assertion', targetRefId: intent.assertion_refs[0]!.ref_id, triggerType: 'human',
    cycleType: 'experiment', validationQuestion: 'Does this bounded LoRA comparison support the assertion?',
    validationFrame: { validation_question: 'Does LoRA change subset accuracy?', assumptions_under_test: ['Bounded subsets only'],
      assertions_under_test: intent.assertion_refs.map((ref) => ({ ref_type: ref.ref_type, ref_id: ref.ref_id, version_id: ref.version_id ?? null })), decision_if_pass: 'Assess support', decision_if_fail: 'Assess counterevidence',
      decision_if_inconclusive: 'Keep uncertain', expected_information_gain: 'medium', why_this_cycle_now: 'Exercise the evidence chain' },
    budgetId: cycle, expectedInformationGain: 'medium', cycleStatus: 'admitted', executionStatus: 'not_started',
    confirmationLevel: 'confirmed', createdBy: 'test', createdAt: now, updatedAt: now } });
  return { project, cycle, intent };
}
async function confirmation(prisma: PrismaClient, preview: ExperimentPreparationPreview, matched = true) {
  return prisma.paperImplementationHumanConfirmationRecord.create({ data: { id: `confirmation-${randomUUID()}`,
    implementationProjectId: preview.implementation_project_id, confirmationScope: 'work_order_admission',
    targetRefs: [{ ref_type: 'validation_cycle', ref_id: preview.validation_cycle_id },
      { ref_type: 'experiment_preparation_preview', ref_id: preview.preview_hash }],
    reviewedSources: [{ source_ref: { ref_type: 'experiment_preparation_preview', ref_id: preview.preview_hash }, source_hash: preview.preview_hash },
      { source_ref: { ref_type: 'experiment_preparation_source', ref_id: preview.validation_cycle_id }, source_hash: matched ? preview.source_hash : 'wrong' }],
    rationale: 'Reviewed this exact bounded plan', confirmedByActorType: 'human', status: 'active', createdAt: new Date() } });
}

test('durable acceptance, admission rollback and restart converge on one source-bound executable plan', { skip, timeout: 120000 }, async () => {
  const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'd19');
  try {
    const { project, cycle, intent } = await scope(prisma);
    const crash = compose(prisma, () => { throw new Error('injected transaction rollback'); });
    const before = await prisma.paperImplementationExperimentPreparationReceipt.count();
    const preview = await crash.service.preview(project, cycle, intent);
    assert.equal(await prisma.paperImplementationExperimentPreparationReceipt.count(), before, 'preview is read only');
    assert.equal(preview.semantic_plan.graph.assets instanceof Array, true);
    const wrong = await confirmation(prisma, preview, false);
    await assert.rejects(crash.service.accept(project, cycle, { intent, expected_preview_hash: preview.preview_hash,
      business_idempotency_key: 'accept', confirmation_record_id: wrong.id }), /blocked/);
    assert.equal((await prisma.paperImplementationHumanConfirmationRecord.findUniqueOrThrow({ where: { id: wrong.id } })).consumedAt, null);
    const reviewed = await confirmation(prisma, preview);
    const request = { intent, expected_preview_hash: preview.preview_hash, business_idempotency_key: 'accept', confirmation_record_id: reviewed.id };
    const interrupted = await crash.service.accept(project, cycle, request);
    assert.equal(interrupted.blocker?.code, 'PREPARATION_RETRYABLE');
    assert.equal(interrupted.preparation.completed_revision_id, null);
    assert.ok((await prisma.paperImplementationHumanConfirmationRecord.findUniqueOrThrow({ where: { id: reviewed.id } })).consumedAt);
    assert.equal(await prisma.paperImplementationExperimentWorkOrderAdmissionV2.count({ where: { branch: { implementationProjectId: project } } }), 0);
    const fresh = compose(prisma);
    const recovered = await fresh.service.accept(project, cycle, request);
    assert.equal(recovered.blocker, null);
    assert.ok(recovered.preparation.completed_revision_id);
    assert.equal((await fresh.service.accept(project, cycle, request)).preparation.completed_revision_id, recovered.preparation.completed_revision_id);
    const bundle = await new PrismaPaperImplementationExperimentSpineV2Repository(prisma).findRevisionBundle(
      recovered.preparation.completed_branch_id!, recovered.preparation.completed_revision_id!);
    assert.ok(bundle);
    const snapshot = bundle.revision.work_order_revision;
    assert.equal(snapshot.work_order_schema_version, 'v2');
    if (snapshot.work_order_schema_version !== 'v2') throw new Error('v2 required');
    assert.equal(snapshot.preparation_binding?.preview_hash, preview.preview_hash);
    assert.equal(snapshot.preparation_binding?.source_hash, preview.source_hash);
    assert.equal(bundle.cells.length, 2);
    const { preparation_binding: _binding, ...legacy } = snapshot;
    const hash = serverHashPaperImplementationExperimentV2WorkOrderRevision(legacy);
    assert.notEqual(hash, serverHashPaperImplementationExperimentV2WorkOrderRevision(snapshot), 'source binding participates in the native hash');
    await assert.rejects(fresh.admission.admit({ implementation_project_id: project, validation_cycle_id: cycle,
      admitted_by: 'system:paper-implementation-experiment-v2-admission', request: {
        ...preview.semantic_plan.graph.admission as Parameters<typeof fresh.admission.admit>[0]['request'], work_order_revision: snapshot,
      } }), /server-owned/);
    assert.equal(await prisma.experimentFoundationExecutionAttemptV2.count(), 0, 'prepare_only never creates an Attempt');
    const pendingIntent = structuredClone(intent); pendingIntent.branch_key = 'drift';
    const pendingPreview = await fresh.service.preview(project, cycle, pendingIntent);
    const pendingConfirmation = await confirmation(prisma, pendingPreview);
    const pending = await fresh.repository.accept(pendingPreview, 'drift', pendingConfirmation.id);
    await prisma.paperImplementationMotiveAssertion.update({ where: { id: intent.assertion_refs[0]!.ref_id }, data: { assertionText: 'Changed research assertion' } });
    assert.equal((await fresh.service.resume(project, cycle, pending.preparation_id)).blocker?.code, 'PREPARATION_SOURCE_DRIFT');
    assert.equal((await fresh.repository.find(pending.preparation_id))?.completed_revision_id, null);
  } finally { await prisma.$disconnect(); }
});

test('one human confirmation cannot accept competing commands; expired workers are fenced', { skip, timeout: 120000 }, async () => {
  const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'd19');
  try {
    const { project, cycle, intent } = await scope(prisma); const { service, repository } = compose(prisma);
    const preview = await service.preview(project, cycle, intent); const reviewed = await confirmation(prisma, preview);
    const outcomes = await Promise.allSettled([repository.accept(preview, 'left', reviewed.id), repository.accept(preview, 'right', reviewed.id)]);
    assert.equal(outcomes.filter((outcome) => outcome.status === 'fulfilled').length, 1);
    const winner = outcomes.find((outcome) => outcome.status === 'fulfilled'); assert.ok(winner?.status === 'fulfilled');
    const old = await repository.claim(winner.value.preparation_id, 'worker-old', '2026-01-01T00:00:00Z');
    const current = await repository.claim(winner.value.preparation_id, 'worker-new', new Date().toISOString());
    await assert.rejects(repository.assertLease({ preparation_id: old.preparation_id, lease_owner: old.lease_owner!,
      lease_version: old.lease_version, source_hash: old.preview.source_hash }, new Date().toISOString()), /blocked/);
    assert.ok(current.lease_version > old.lease_version);
  } finally { await prisma.$disconnect(); }
});

test('an admitted design candidate still needs exact Human acceptance before preparation', { skip, timeout: 120000 }, async () => {
  const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'd19');
  try {
    const { project, cycle, intent } = await scope(prisma); const { service } = compose(prisma);
    intent.source = await seedPreparationDesign(prisma, project, cycle, intent);
    const preview = await service.preview(project, cycle, intent);
    const request = { intent, expected_preview_hash: preview.preview_hash, business_idempotency_key: 'runtime-design', confirmation_record_id: 'absent' };
    await assert.rejects(service.accept(project, cycle, request), /blocked/);
    const reviewed = await confirmation(prisma, preview);
    const accepted = await service.accept(project, cycle, { ...request, confirmation_record_id: reviewed.id });
    assert.equal(accepted.blocker, null);
    assert.ok(accepted.preparation.completed_revision_id);
    const changed = structuredClone(intent);
    if (changed.source.kind !== 'admitted_experiment_design') throw new Error('runtime source required');
    changed.source.artifact_hash = '0'.repeat(64);
    await assert.rejects(service.preview(project, cycle, changed), /hash drifted/);
  } finally { await prisma.$disconnect(); }
});

test('a local CAS loser remains pending and recovers on the existing drain tick', { skip, timeout: 120000 }, async () => {
  const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'd19');
  try {
    const { project, cycle, intent } = await scope(prisma);
    const interrupted = compose(prisma, () => { throw new AppError(409, 'CONCURRENT_ADVANCE', 'Asset concurrently activated', { reason_code: 'ASSET_LIFECYCLE_PROJECTION_CAS_CONFLICT' }); });
    const preview = await interrupted.service.preview(project, cycle, intent); const reviewed = await confirmation(prisma, preview);
    const result = await interrupted.service.accept(project, cycle, { intent, expected_preview_hash: preview.preview_hash,
      confirmation_record_id: reviewed.id, business_idempotency_key: 'cas-loser' });
    assert.equal(result.blocker?.retryable, true);
    const fresh = compose(prisma);
    await fresh.service.drainPending();
    assert.ok((await fresh.repository.find(result.preparation.preparation_id))?.completed_revision_id);
  } finally { await prisma.$disconnect(); }
});

test('a completed accepted preparation remains replayable after the Cycle closes', { skip, timeout: 120000 }, async () => {
  const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'd19');
  try {
    const { project, cycle, intent } = await scope(prisma); intent.execution_intent = 'run_when_ready';
    const { service } = compose(prisma); const preview = await service.preview(project, cycle, intent);
    const reviewed = await confirmation(prisma, preview);
    const accepted = await service.accept(project, cycle, { intent, expected_preview_hash: preview.preview_hash,
      confirmation_record_id: reviewed.id, business_idempotency_key: 'completed-replay' });
    assert.equal(accepted.blocker, null);
    await prisma.paperImplementationValidationCycle.update({ where: { id: cycle }, data: { cycleStatus: 'completed' } });
    const replay = await service.advance(project, cycle, accepted.preparation.preparation_id);
    assert.equal(replay.blocker, null);
    assert.equal(replay.preparation.completed_revision_id, accepted.preparation.completed_revision_id);
    await assert.rejects(service.assertExecutionSource(replay.preparation), /blocked/, 'closure still forbids a new first execution');
  } finally { await prisma.$disconnect(); }
});
