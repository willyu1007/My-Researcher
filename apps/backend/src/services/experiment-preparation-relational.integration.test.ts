import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { scientificWritingDeliverySchema, type ScientificWritingDelivery } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-writing-delivery-contracts';
import { seedPreparationDesign } from '../test-support/experiment-preparation-design-fixture.js';
import { AppError } from '../errors/app-error.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import Fastify from 'fastify';
import { buildApp } from '../app.js';
import { getPrismaClient } from '../repositories/prisma/prisma-client.js';
import type { PaperImplementationWritingEntryPacket, ResultInterpretationPacket, ClaimCandidate, ImplementationDossier } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import type { TraceManifest, TraceGateResult, ClaimTracePacket } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-trace-contracts';
import type { PaperImplementationResultAnalysisRuntimeResult } from './paper-implementation-result-analysis-runtime-service.js';
import { registerExperimentPreparationRoutes } from '../routes/experiment-preparation-routes.js';
import type { Prisma, PrismaClient } from '@prisma/client';
import { n7QuestionReviewV2Fixture } from './test-fixtures/n7-question-review-v2.fixture.js';
import { toIntakeSnapshot } from '../repositories/prisma/prisma-paper-implementation-repository.js';
import { hashImplementationIntakeSnapshot } from './paper-implementation-intake-bootstrap-service.js';
import { Ajv } from 'ajv';
import { paperImplementationScientificContinuationResponseSchema } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-contracts';
import { validationCycleAvailableActionsV2ResponseSchema } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-closure-preparation-v2-contracts';
import { runPaperImplementationResultAnalysisRuntimeRequestSchema } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import { canonicalizeExperimentV2Json, serverHashPaperImplementationExperimentV2WorkOrderRevision } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import { ExperimentPreparationService } from './experiment-preparation-service.js';
import { ExperimentPreparationMaterializer } from './experiment-preparation-materializer.js';
import { ExperimentFoundationV2Service } from './experiment-foundation-v2-service.js';
import { ExperimentFoundationExecutionBundleV2Service } from './experiment-foundation-execution-bundle-v2-service.js';
import { PaperImplementationExperimentV2AdmissionService } from './paper-implementation-experiment-v2-admission-service.js';
import { PrismaExperimentPreparationRepository, readPreparationContext } from '../repositories/prisma/prisma-experiment-preparation-repository.js';
import { createN7DeferredCatalogue } from './n7-deferred-obligation-service.js';
import { hashN7QueueReview, n7QueueAuthorizationRef, readN7QueueNativeSource } from './n7-queue-receipt-snapshot.js';
import type { N7QueueDeferredReview } from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';
import { PrismaExperimentFoundationV2Repository } from '../repositories/prisma/prisma-experiment-foundation-v2-repository.js';
import { PrismaExperimentFoundationExecutionBundleV2Repository } from '../repositories/prisma/prisma-experiment-foundation-execution-bundle-v2-repository.js';
import { PrismaPaperImplementationExperimentSpineV2Repository } from '../repositories/prisma/prisma-paper-implementation-experiment-spine-v2-repository.js';
import { openVerifiedDisposablePostgresTestDatabase } from '../test-support/disposable-postgres-test-database.js';
import { preparationIntent, diagnosticPreparationIntent } from '../test-support/experiment-preparation-fixture.js';
import type { ExperimentPreparationPreview } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import { ExperimentScientificFinalizationService } from './experiment-scientific-finalization-service.js';
import { PrismaExperimentScientificFinalizationReader } from '../repositories/prisma/prisma-experiment-scientific-finalization-reader.js';
import { PrismaPaperImplementationExperimentLineageV2Repository } from '../repositories/prisma/prisma-paper-implementation-experiment-lineage-v2-repository.js';
import { PrismaExperimentFoundationScientificValidationV2Repository } from '../repositories/prisma/prisma-experiment-foundation-scientific-validation-v2-repository.js';
import { ExperimentFoundationV2ScientificValidationService } from './experiment-foundation-v2-scientific-validation-service.js';
import { PrismaExperimentFoundationSpineV2Repository } from '../repositories/prisma/prisma-experiment-foundation-spine-v2-repository.js';
import { ExperimentFoundationV2MaterializationService } from './experiment-foundation-v2-materialization-service.js';
import { PaperImplementationExperimentV2HeadService } from './paper-implementation-experiment-v2-head-service.js';
import { ExperimentFoundationV2AcknowledgementService } from './experiment-foundation-v2-acknowledgement-service.js';
import { ExperimentV2IntegrationRelayService } from './experiment-v2-integration-relay-service.js';
import { PaperImplementationEvidenceTrustGatewayService } from './paper-implementation-evidence-trust-gateway-service.js';
import { PrismaPaperImplementationEvidenceV2Repository } from '../repositories/prisma/prisma-paper-implementation-evidence-v2-repository.js';
import { PaperImplementationProjectionFeedV2Consumer } from './paper-implementation-projection-feed-v2-consumer.js';
import { PrismaExperimentFoundationExecutionV2Repository } from '../repositories/prisma/prisma-experiment-foundation-execution-v2-repository.js';
import { PrismaExperimentFoundationExecutionAuthorizationV2Repository } from '../repositories/prisma/prisma-experiment-foundation-execution-authorization-v2-repository.js';
import { ExperimentFoundationRealProviderIntakeV2Service, type ExperimentFoundationRealProviderIntakeV2ServiceOptions } from './experiment-foundation-real-provider-intake-v2-service.js';
import { ExperimentFoundationRealProviderCommandV2Worker } from './experiment-foundation-real-provider-command-v2-worker.js';
import { ExperimentFoundationScientificSourcePreparationServiceV1 } from './experiment-foundation-scientific-source-v1-service.js';
import { HfJobsHttpFake } from '../test-support/experiment-foundation-hf-jobs-http-fake.js';
import { ExperimentFoundationHfJobsTransportV1 } from './experiment-foundation-hf-jobs-transport-v1.js';
import { createHfJobsExecutionFixture } from './experiment-foundation-hf-jobs-v1-test-fixture.js';
import { scientificInterpretationFixture } from '../test-support/scientific-interpretation-fixture.js';
import { PrismaScientificInterpretationInvocationRepository } from '../repositories/prisma/prisma-scientific-interpretation-invocation-repository.js';
import { PrismaPaperImplementationRepository } from '../repositories/prisma/prisma-paper-implementation-repository.js';
import { PrismaPaperImplementationRuntimeRepository } from '../repositories/prisma/prisma-paper-implementation-runtime-repository.js';
import { PrismaPaperImplementationRuntimeTelemetryRepository } from '../repositories/prisma/prisma-paper-implementation-runtime-telemetry-repository.js';
import { PrismaPaperImplementationValidationCycleClosureV2Repository } from '../repositories/prisma/prisma-paper-implementation-validation-cycle-closure-v2-repository.js';
import { PaperImplementationRuntimeAdmissionService } from './paper-implementation-runtime-admission-service.js';
import { PaperImplementationRuntimeTelemetryService } from './paper-implementation-runtime-telemetry-service.js';
import { PaperImplementationResultAnalysisRuntimeService } from './paper-implementation-result-analysis-runtime-service.js';
import { PaperImplementationScientificClosureContextService } from './paper-implementation-scientific-closure-context-service.js';
import { PaperImplementationCycleReadinessV2Service } from './paper-implementation-cycle-readiness-v2-service.js';
import { TopicSelectionAgentOrchestratorService } from './topic-selection-agent-orchestrator-service.js';
import { BackendLlmGateway } from './llm-gateway.js';
import type { LiteratureContentProcessingSettingsService } from './literature-content-processing-settings-service.js';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';
import { PaperImplementationTraceKernelService } from './paper-implementation-trace-kernel-service.js';
import { PrismaPaperImplementationTraceRepository } from '../repositories/prisma/prisma-paper-implementation-trace-repository.js';
import { PrismaPaperImplementationResultClaimDossierRepository } from '../repositories/prisma/prisma-paper-implementation-result-claim-dossier-repository.js';
import { PaperImplementationResultPacketV2Materializer, PaperImplementationValidationCycleClosedCompositeConsumer } from './paper-implementation-result-packet-v2-materializer.js';
import { PaperImplementationValidationCycleClosureV2Service } from './paper-implementation-validation-cycle-closure-v2-service.js';
import { PaperImplementationScientificHandoffReader } from './paper-implementation-scientific-handoff-reader.js';
import { PaperImplementationScientificContinuationOwnerStateReader } from './paper-implementation-scientific-continuation-owner-state-reader.js';
import { PaperImplementationScientificContinuationService } from './paper-implementation-scientific-continuation-service.js';
import { PrismaPaperImplementationMotiveRepository } from '../repositories/prisma/prisma-paper-implementation-motive-repository.js';
import { PrismaPaperImplementationValidationRepository } from '../repositories/prisma/prisma-paper-implementation-validation-repository.js';
import { PaperImplementationAgentActionsV2Service } from './paper-implementation-agent-actions-v2-service.js';
import { PaperImplementationExperimentLineageV2Service } from './paper-implementation-experiment-lineage-v2-service.js';

const enabled = process.env.PAPER_IMPLEMENTATION_EXPERIMENT_PREPARATION_RELATIONAL_PRISMA === '1';
const skip = enabled ? false : 'requires explicitly marked randomized disposable PostgreSQL';

function compose(prisma: PrismaClient, fail?: () => void, enabled: () => boolean = () => true) {
  const assets = new PrismaExperimentFoundationV2Repository(prisma);
  // Seed original non-N7 preparation approvals; this helper does not qualify fresh v2 admission.
  const repository = new PrismaExperimentPreparationRepository(prisma, { questionContractPolicy: 'topic-selection-question-contract@v1' });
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
  return { repository, admission, service: new ExperimentPreparationService({ repository, admission, enabled,
    startWhenReady: async () => { assert.ok(enabled(), 'disabled preparation cannot invoke the HF start callback'); },
    materializer: new ExperimentPreparationMaterializer({ assetRepository: assets, assets: new ExperimentFoundationV2Service(assets),
      bundles: new ExperimentFoundationExecutionBundleV2Service({ repository: new PrismaExperimentFoundationExecutionBundleV2Repository(prisma) }) }) }) };
}

async function scope(prisma: PrismaClient, existingProject?: string, diagnostic = false) {
  const project = existingProject ?? `prep-project-${randomUUID()}`; const cycle = `prep-cycle-${randomUUID()}`;
  const intent = diagnostic ? diagnosticPreparationIntent() : preparationIntent(); intent.assertion_refs[0]!.ref_id = `assertion-${randomUUID()}`;
  const now = new Date();
  if (!existingProject) await prisma.paperImplementationProject.create({ data: { id: project, intakeSnapshotId: project, titleCardId: project,
    paperProjectBridgeId: project, bridgePayloadHash: `sha256:${'a'.repeat(64)}`, lifecycleStatus: 'active',
    freshnessStatus: 'fresh', sourceStatus: 'active', versionNumber: 1, createdBy: 'test', createdAt: now, updatedAt: now } });
  await prisma.paperImplementationMotiveAssertion.create({ data: { id: intent.assertion_refs[0]!.ref_id,
    implementationProjectId: project, motiveId: 'motive', coreMotiveVersionId: 'motive-v1', assertionType: 'mechanism',
    assertionText: 'A bounded comparison', importanceRole: 'central', mustHoldForMotiveToContinue: true,
    minimumSupportLevel: 'preliminary', status: 'active', createdBy: 'test', createdAt: now } });
  if (!existingProject) await prisma.paperImplementationCoreMotiveSet.create({ data: { id: `${project}.motives`, implementationProjectId: project,
    activeMotiveIds: ['motive'], primaryMotiveIds: ['motive'], activeMotiveCount: 1, maxActiveMotives: 3,
    maxPrimaryMotives: 1, maxParallelRoutes: 2, createdAt: now, updatedAt: now } });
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

for (const diagnostic of [false, true]) {
test(`durable ${diagnostic ? 'diagnostic' : 'science'} acceptance, admission rollback and restart converge on one source-bound executable plan`, { skip, timeout: 120000 }, async () => {
  const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'd19');
  try {
    const { project, cycle, intent } = await scope(prisma, undefined, diagnostic);
    const crash = compose(prisma, () => { throw new Error('injected transaction rollback'); });
    const before = await prisma.paperImplementationExperimentPreparationReceipt.count();
    const preview = await crash.service.preview(project, cycle, intent);
    if (diagnostic) {
      const api = Fastify();
      try {
        await registerExperimentPreparationRoutes(api, crash.service, () => true);
        const url = `/paper-implementation/projects/${project}/validation-cycles/${cycle}/experiment-preparations/preview`;
        const response = await api.inject({ method: 'POST', url, payload: intent });
        assert.equal(response.statusCode, 200, response.body);
        assert.deepEqual(response.json(), preview);
        assert.equal((await api.inject({ method: 'POST', url, payload: { ...intent, command: 'unreviewed' } })).statusCode, 400);
      } finally { await api.close(); }
    }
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
    assert.equal(snapshot.resource_snapshot?.execution_flavor, diagnostic ? 'cpu-basic' : 't4-small');
    const { preparation_binding: _binding, ...legacy } = snapshot;
    const hash = serverHashPaperImplementationExperimentV2WorkOrderRevision(legacy);
    assert.notEqual(hash, serverHashPaperImplementationExperimentV2WorkOrderRevision(snapshot), 'source binding participates in the native hash');
    await assert.rejects(fresh.admission.admit({ implementation_project_id: project, validation_cycle_id: cycle,
      admitted_by: 'system:paper-implementation-experiment-v2-admission', request: {
        ...preview.semantic_plan.graph.admission as Parameters<typeof fresh.admission.admit>[0]['request'], work_order_revision: snapshot,
      } }), /server-owned/);
    assert.equal(await prisma.experimentFoundationExecutionAttemptV2.count({ where: { externalPiImplementationProjectId: project } }), 0, 'prepare_only never creates an Attempt');
    const pendingIntent = structuredClone(intent); pendingIntent.branch_key = 'drift';
    const pendingPreview = await fresh.service.preview(project, cycle, pendingIntent);
    const pendingConfirmation = await confirmation(prisma, pendingPreview);
    const pending = await fresh.repository.accept(pendingPreview, 'drift', pendingConfirmation.id);
    await prisma.paperImplementationMotiveAssertion.update({ where: { id: intent.assertion_refs[0]!.ref_id }, data: { assertionText: 'Changed research assertion' } });
    assert.equal((await fresh.service.resume(project, cycle, pending.preparation_id)).blocker?.code, 'PREPARATION_SOURCE_DRIFT');
    assert.equal((await fresh.repository.find(pending.preparation_id))?.completed_revision_id, null);
    const disabled = compose(prisma, undefined, () => false).service;
    const pendingHistory = await disabled.get(project, cycle, pending.preparation_id);
    await assert.rejects(disabled.resume(project, cycle, pending.preparation_id), /blocked/);
    assert.equal((await disabled.get(project, cycle, pending.preparation_id)).lease_version, pendingHistory.lease_version);
  } finally { await prisma.$disconnect(); }
});
}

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
    const disabled = compose(prisma, undefined, () => false).service;
    assert.equal((await disabled.advance(project, cycle, accepted.preparation.preparation_id)).preparation.completed_revision_id,
      accepted.preparation.completed_revision_id, 'a completed run_when_ready command replays without invoking HF start');
    await assert.rejects(service.assertExecutionSource(replay.preparation), /blocked/, 'closure still forbids a new first execution');
  } finally { await prisma.$disconnect(); }
});

type ScientificHttp = (method: 'GET' | 'POST', path: string, payload?: object) => Promise<{ statusCode: number; body: string; json<T>(): T }>;
const scientificTestProfileResolver: ExperimentFoundationRealProviderIntakeV2ServiceOptions['profileResolver'] = async (prerequisite, auth) => ({
  ...createHfJobsExecutionFixture().profile, namespace: auth.provider_namespace,
  flavor: prerequisite.cells[0]!.task_spec.resource_snapshot.execution_flavor!,
  timeout_seconds: prerequisite.cells[0]!.task_spec.retry_snapshot.timeout_seconds,
});
async function readyScientificPreparation(prisma: PrismaClient, options: { finalize?: boolean; loraValue?: number; http?: ScientificHttp; projectId?: string; exerciseWriterRecovery?: boolean } = {}) {
  const { project, cycle, intent } = await scope(prisma, options.projectId);
  if (options.http && !await prisma.paperImplementationIntakeSnapshot.findUnique({ where: { implementationProjectId: project } })) {
    // The HTTP consumer uses current N7 policy; legacy service fixtures above do not qualify it.
    // Fixed test materials have no pending execution obligations; effect direction stays unknown.
    const f = n7QuestionReviewV2Fixture('action_review_required', { pendingActionObligations: false });
    const now = new Date();
    const inputId = `${f.checkpoint.id}.input`;
    await prisma.topicSelectionInputSnapshot.upsert({ where: { id: inputId }, update: {}, create: {
      id: inputId, titleCardId: f.intake.titleCardId, targetRefType: f.ref.ref_type, targetRefId: f.ref.ref_id,
      snapshotHash: f.checkpoint.packetHash, payload: f.frozen.payload, createdBy: 'test', createdAt: now,
    } });
    await prisma.topicSelectionResearchCheckpoint.upsert({ where: { id: f.checkpoint.id }, update: {}, create: {
      ...f.checkpoint, checkpointKey: f.checkpoint.id, inputSnapshotId: inputId,
      contractVersion: 'v1', createdAt: now, updatedAt: now, decidedAt: now,
    } });
    await prisma.topicSelectionResearchCheckpointDecision.upsert({ where: { id: f.decision.id }, update: {}, create: {
      ...f.decision, reviewPayload: f.decision.reviewPayload as unknown as Prisma.InputJsonValue,
      decisionKey: f.decision.id, humanConfirmedDecisionId: `${f.decision.id}.human`,
      decisionKind: 'topic_question_confirmation', rationale: 'Controlled current-source consumer fixture.', createdAt: now,
    } });
    const { riskFindingRefs: _risks, artifactRefs: _artifacts, ...promotion } = f.promotion;
    await prisma.topicSelectionPromotionInputSnapshot.upsert({ where: { id: f.intake.promotionInputSnapshotId }, update: {}, create: {
      ...promotion, checkDetails: promotion.checkDetails as unknown as Prisma.InputJsonValue,
      id: f.intake.promotionInputSnapshotId, v1bToV1cInputBundleId: 'bounded-http-source-bundle',
      createdBy: 'test', createdAt: now,
    } });
    const { targetPaperProjectRef: _target, ...intake } = { ...f.intake, id: `${project}.intake`,
      implementationProjectId: project, paperProjectBridgeId: project,
      paperProjectBridgeRef: { ref_type: 'paper_project_bridge', ref_id: project } };
    const row = { ...intake, targetPaperProjectRef: null };
    await prisma.paperImplementationIntakeSnapshot.create({ data: {
      ...intake, intakeSnapshotHash: hashImplementationIntakeSnapshot(toIntakeSnapshot(row)),
    } });
    await prisma.paperImplementationProject.update({ where: { id: project }, data: {
      intakeSnapshotId: intake.id, titleCardId: intake.titleCardId,
      bridgePayloadHash: intake.bridgePayloadHash,
    } });
  }
  let continuityEnabled = true;
  const { service } = compose(prisma, undefined, () => continuityEnabled);
  const base = `/paper-implementation/projects/${project}`;
  const prepPath = `${base}/validation-cycles/${cycle}/experiment-preparations`;
  const post = async <T>(path: string, payload: object, expected = 201) => {
    const response = await options.http!('POST', path, payload);
    assert.equal(response.statusCode, expected, response.body.slice(0, 1000)); return response.json<T>();
  };
  const preview = options.http ? await post<ExperimentPreparationPreview>(`${prepPath}/preview`, intent, 200) : await service.preview(project, cycle, intent);
  const reviewed = options.http ? await post<{ confirmation_record_id: string }>(`${base}/human-confirmations`, {
    confirmation_scope: 'work_order_admission', target_refs: [{ ref_type: 'validation_cycle', ref_id: cycle },
      { ref_type: 'experiment_preparation_preview', ref_id: preview.preview_hash }],
    reviewed_sources: [{ source_ref: { ref_type: 'experiment_preparation_preview', ref_id: preview.preview_hash }, source_hash: preview.preview_hash },
      { source_ref: { ref_type: 'experiment_preparation_source', ref_id: cycle }, source_hash: preview.source_hash }],
    rationale: 'Human reviewed the exact bounded plan', confirmed_by_actor_type: 'human',
  }) : { confirmation_record_id: (await confirmation(prisma, preview)).id };
  const acceptRequest = { intent, expected_preview_hash: preview.preview_hash,
    confirmation_record_id: reviewed.confirmation_record_id, business_idempotency_key: 'scientific' };
  const accepted = options.http ? await post<Awaited<ReturnType<typeof service.accept>>>(prepPath, acceptRequest) : await service.accept(project, cycle, acceptRequest);
  assert.equal(accepted.blocker, null);
  const pi = new PrismaPaperImplementationExperimentSpineV2Repository(prisma);
  const ef = new PrismaExperimentFoundationSpineV2Repository(prisma);
  const closureRepository = new PrismaPaperImplementationValidationCycleClosureV2Repository(prisma);
  const packetRepository = new PrismaPaperImplementationResultClaimDossierRepository(prisma);
  const packetMaterializer = () => new PaperImplementationResultPacketV2Materializer(closureRepository, packetRepository);
  const scientificRepository = new PrismaExperimentFoundationScientificValidationV2Repository(prisma);
  const assets = new ExperimentFoundationV2Service(new PrismaExperimentFoundationV2Repository(prisma));
  const bundles = new PrismaExperimentFoundationExecutionBundleV2Repository(prisma);
  const resolver = { async resolveActiveReadyExact(input: { execution_bundle_revision_id: string; content_hash: string }) {
    const found = await bundles.findActiveReadyExact(input.execution_bundle_revision_id, input.content_hash);
    assert.ok(found); return { revision: found.revision };
  } };
  const cycleLookup = { async isCycleClosed() { return false; } };
  const relay = (now?: () => string) => new ExperimentV2IntegrationRelayService({ paperImplementationRepository: pi, experimentFoundationRepository: ef, now,
    materializationConsumer: new ExperimentFoundationV2MaterializationService({ repository: ef, cycleClosureLookup: cycleLookup,
      executionBundleResolver: resolver, readinessResolver: { async resolvePassedExactReadiness(input) {
        const ready = await assets.revalidateReadiness({ target: input.target, readiness_attestation_id: input.readiness_attestation_id,
          expected_dependencies: input.ordered_dependencies });
        return { attestation: ready.attestation, ordered_dependencies: ready.dependencies.map((row) => row.dependency) };
      } } }),
    headConsumer: new PaperImplementationExperimentV2HeadService({ repository: pi, cycleClosureLookup: cycleLookup }),
    acknowledgementConsumer: new ExperimentFoundationV2AcknowledgementService({ repository: ef }),
    evidenceTrustGatewayConsumer: new PaperImplementationEvidenceTrustGatewayService({
      repository: new PrismaPaperImplementationEvidenceV2Repository(prisma), scientificValidationReadRepository: scientificRepository }),
    runEvidenceProjectionConsumer: new PaperImplementationProjectionFeedV2Consumer({ repository: pi }),
    validationCycleClosedProjectionConsumer: new PaperImplementationValidationCycleClosedCompositeConsumer(
      new PaperImplementationProjectionFeedV2Consumer({ repository: pi }), packetMaterializer()),
  });
  assert.equal((await relay().drainUntilIdle()).failures.length, 0);
  const reader = new PrismaExperimentScientificFinalizationReader(prisma,
    new PrismaPaperImplementationExperimentLineageV2Repository(prisma), pi);
  const invocations = new PrismaScientificInterpretationInvocationRepository(prisma);
  const context = new PaperImplementationScientificClosureContextService(closureRepository);
  const handoff = () => new PaperImplementationScientificHandoffReader({ invocations, context,
    readiness: { evaluate: (id) => closureRepository.withTransaction((tx) => new PaperImplementationCycleReadinessV2Service({ repository: tx }).evaluate(id)) },
    lineage: new PrismaPaperImplementationExperimentLineageV2Repository(prisma), scientific: scientificRepository,
    closure: { findStoredClosureByCycle: (id) => closureRepository.withTransaction((tx) => tx.findStoredClosureByCycle(id)) },
    packets: packetRepository, enabled: () => continuityEnabled });
  const finalizer = () => new ExperimentScientificFinalizationService({ reader, repository: scientificRepository,
    recoverClosedPacket: (scope) => packetMaterializer().recoverClosedCycle(scope.implementation_project_id, scope.validation_cycle_id),
    scientific: new ExperimentFoundationV2ScientificValidationService({ repository: scientificRepository, enabled: () => true }), enabled: () => continuityEnabled });
  const prepId = accepted.preparation.preparation_id;
  const run = await reader.readPreparationRun(prepId);
  assert.equal((await finalizer().finalize(prepId)).blocker?.code, 'SCIENTIFIC_SOURCE_PENDING');
  const execution = new PrismaExperimentFoundationExecutionV2Repository(prisma);
  const authorization = new PrismaExperimentFoundationExecutionAuthorizationV2Repository(prisma);
  const now = new Date().toISOString();
  const authorizationRequest = { business_idempotency_key: `test-auth:${project}`, implementation_project_id: project,
    provider_namespace: 'owner', spend_ceiling_micro_usd: 2_000_000, allowed_flavors: [intent.resources.execution_flavor],
    max_concurrency: 2, max_timeout_seconds: intent.resources.timeout_seconds,
    expires_at: new Date(Date.parse(now) + 86400000).toISOString() };
  const profileResolver = scientificTestProfileResolver;
  const readCurrentQueueSource = async () => {
    const current = await readPreparationContext(prisma, project, cycle, intent, { requireN7Source: true });
    assert.equal(current.source_hash, preview.source_hash);
    return readN7QueueNativeSource({ ...current.n7Source,
      preparation_id: prepId, preparation_source_hash: current.source_hash });
  };
  if (options.http) {
    const statePath = `${base}/scientific-state?validation_cycle_id=${cycle}&preparation_id=${prepId}`;
    const source = await readCurrentQueueSource();
    const catalogue = createN7DeferredCatalogue(source);
    const prerequisite = await execution.resolveRealProviderRunPrerequisite(run.run_id);
    assert.ok(prerequisite);
    const nativeRun = prerequisite.run;
    assert.ok(catalogue.items.every((item) => ['known_gaps', 'early_check_obligations'].includes(item.source_field)));
    const review: N7QueueDeferredReview = { confirmation_record_id: `${prepId}.queue-review`, mapping: {
      schema_version: 'n7_deferred_mapping@v1', catalogue_hash: catalogue.catalogue_hash,
      entries: catalogue.items.map((item) => item.source_field === 'known_gaps'
        ? { item_id: item.item_id, disposition: 'research_unknown',
          rationale: 'Effect direction is the measurement target, not an execution prerequisite.' }
        : { item_id: item.item_id, disposition: 'deferred_spec',
          rationale: 'Freeze the exact Run confirmation before any provider access.',
          bindings: [{ category: 'D1', action: 'queue_execution',
            target_ref: { ref_type: 'experiment_run', ref_id: nativeRun.run_id, version_id: nativeRun.run_manifest_hash },
            required_evidence_refs: [{ ref_type: 'work_order_revision', ref_id: nativeRun.external_pi_work_order_revision_id,
              version_id: nativeRun.external_pi_work_order_revision_hash }] }] }),
    } };
    const executionPath = `/experiment-foundation/v2/runs/${run.run_id}/real-provider-executions`;
    const blocked = await options.http('POST', executionPath, {
      business_idempotency_key: 'no-standing-budget', n7_deferred_review: review });
    assert.equal(blocked.statusCode, 422, blocked.body); assert.ok(blocked.body.includes('EXECUTION_AUTHORIZATION'), blocked.body);
    await post('/experiment-foundation/v2/execution-authorizations', authorizationRequest);
    const [issued] = await authorization.listByImplementationProject(project);
    assert.ok(issued);
    const reviewedHash = hashN7QueueReview(nativeRun, 'explicit-test-start', { source, review,
      authorization_ref: n7QueueAuthorizationRef(issued.authorization) });
    const queueConfirmation = await post<{ confirmation_record_id: string }>(`${base}/human-confirmations`, {
      confirmation_record_id: review.confirmation_record_id, confirmation_scope: 'work_order_admission',
      target_refs: [{ ref_type: 'experiment_run', ref_id: run.run_id, version_id: run.run_manifest_hash }],
      reviewed_sources: [{ source_ref: { ref_type: 'n7_queue_execution', ref_id: run.run_id }, source_hash: reviewedHash }],
      rationale: 'Reviewed the fixed test Run, unknown effect mapping and exact budget.', confirmed_by_actor_type: 'human',
    });
    assert.equal(queueConfirmation.confirmation_record_id, review.confirmation_record_id);
    assert.equal((await options.http('GET', statePath)).statusCode, 200);
    await post(executionPath, { business_idempotency_key: 'explicit-test-start', n7_deferred_review: review });
  } else {
    if (!options.projectId) await authorization.issue(authorizationRequest, now);
    await new ExperimentFoundationRealProviderIntakeV2Service({ repository: execution, authorizationRepository: authorization,
      priceSource: async () => 167, cycleClosureLookup: cycleLookup, executionBundleResolver: resolver,
      profileResolver, intakeEnabled: () => true }).start(run.run_id, 'explicit-test-start');
  }
  const hf = new HfJobsHttpFake();
  const makeTransport = () => new ExperimentFoundationHfJobsTransportV1({ tokenProvider: hf.tokenProvider, writerTokenProvider: hf.writerTokenProvider, fetch: async (url, init) => {
    const response = await hf.fetch(url, init);
    if (String(url).includes('/resolve/')) {
      const envelope = await response.json() as Record<string, unknown>;
      return new Response(canonicalizeExperimentV2Json({ ...envelope, outputs: { scientific_result: { schema_version: 'ExperimentFoundationScientificResultPayload@v1',
        observations: [{ observation_key: 'ag_news_test_exact_match_accuracy_ppm', metric_key: 'exact_match_accuracy_ppm', split_key: 'test',
          value: envelope.cell_key === 'lora-r8' ? options.loraValue ?? 800000 : 700000, value_type: 'number', unit: 'ppm',
          statistic: { kind: 'proportion', sample_size: 100 }, uncertainty: { kind: 'none', reason: 'not_required_by_protocol' } }], artifacts: [] } } }));
    }
    return response;
  } });
  let workerTime = new Date().toISOString();
  const makeWorker = () => new ExperimentFoundationRealProviderCommandV2Worker({
    repository: execution, authorizationRepository: authorization,
    executionBundleResolver: resolver, profileResolver, transport: makeTransport(),
    controlDrainEnabled: () => true, now: () => workerTime,
    canSubmitSource: options.http ? readCurrentQueueSource : undefined,
    scientificSourcePreparationService: new ExperimentFoundationScientificSourcePreparationServiceV1({
      protocolResolver: (runId) => scientificRepository.resolveEvaluationProtocol(runId) }) });
  if (options.exerciseWriterRecovery) {
    hf.writerAvailable = false;
    assert.equal((await makeWorker().runOnce()).released_count, 2);
    assert.equal(hf.createCount, 0);
    const attempts = await prisma.experimentFoundationExecutionAttemptV2.findMany({ where: { runId: run.run_id } });
    const submits = () => prisma.experimentFoundationProviderCommandV2.findMany({
      where: { executionAttemptId: { in: attempts.map((attempt) => attempt.id) }, operation: 'submit' },
      orderBy: { id: 'asc' },
    });
    const before = await submits();
    assert.equal(before.length, 2);
    assert.ok(before.every((command) => command.commandState === 'pending' && command.attemptCount === 0));
    hf.writerAvailable = true;
    hf.loseCreateResponse = true;
    hf.visibleAfterListCount = Number.MAX_SAFE_INTEGER;
    workerTime = new Date(Date.parse(workerTime) + 2_000).toISOString();
    assert.equal((await makeWorker().runOnce()).released_count, 2);
    assert.equal(hf.createCount, 2);
    hf.visibleAfterListCount = 0;
    workerTime = new Date(Date.parse(workerTime) + 2_000).toISOString();
    assert.equal((await makeWorker().runOnce()).completed_count, 2);
    assert.equal(hf.createCount, 2);
    const after = await submits();
    assert.deepEqual(after.map((command) => command.id), before.map((command) => command.id));
    assert.deepEqual(after.map((command) => command.executionAttemptId), before.map((command) => command.executionAttemptId));
    assert.deepEqual(after.map((command) => command.providerPayloadHash), before.map((command) => command.providerPayloadHash));
    const payloads = await prisma.experimentFoundationProviderPayloadV2.findMany({ where: { runId: run.run_id } });
    assert.equal(payloads.length, 2);
    assert.doesNotMatch(JSON.stringify({ before, after, attempts, payloads }), /hf_TEST_ONLY|hf_TEST_WRITER/u);
  }
  const worker = makeWorker();
  if (!options.exerciseWriterRecovery) await worker.runOnce();
  hf.succeedAll();
  await worker.runOnce();
  await worker.runOnce();
  assert.equal(hf.createCount, 2);
  const sources = await reader.listSourceOutputs(run.run_id);
  assert.equal(sources.length, 2);
  if (options.http) {
    const pending = await options.http('GET', `${base}/scientific-state?validation_cycle_id=${cycle}&preparation_id=${prepId}`);
    assert.equal(pending.statusCode, 200);
    await post('/paper-implementation/scientific-continuations', { implementation_project_id: project, validation_cycle_id: cycle, preparation_id: prepId }, 200);
    assert.equal((await relay().drainUntilIdle()).failures.length, 0);
  } else if (options.finalize !== false) {
    // Interrupt after one Result commits; restart from domain records, not a finalizer checkpoint.
    const scientific = new ExperimentFoundationV2ScientificValidationService({ repository: scientificRepository, enabled: () => true });
    await scientific.generateExperimentResult({ run_cell_id: sources[0]!.run_cell_id, scientific_source_output_id: sources[0]!.source_output_id,
      idempotency_key: `${sources[0]!.source_output_id}:generate-scientific-result@v1` });
    await prisma.$executeRawUnsafe(`CREATE FUNCTION t156_fail_scientific_outbox() RETURNS trigger AS $$
      BEGIN IF NEW."eventType" = 'EvidenceCandidateQualified' THEN RAISE EXCEPTION 'T156_TEST_INTERRUPTION'; END IF; RETURN NEW; END;
      $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t156_fail_scientific_outbox BEFORE INSERT ON "ExperimentFoundationIntegrationOutboxV2"
      FOR EACH ROW EXECUTE FUNCTION t156_fail_scientific_outbox()`);
    try {
      assert.equal((await finalizer().finalize(prepId)).blocker?.code, 'SCIENTIFIC_FINALIZATION_RETRYABLE');
      assert.equal((await scientificRepository.loadSourceBoundRunResults(run.run_id)).length, 2);
      assert.equal(await scientificRepository.loadValidationByRunId(run.run_id), null, 'report and candidate roll back with outbox');
    } finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER t156_fail_scientific_outbox ON "ExperimentFoundationIntegrationOutboxV2"');
      await prisma.$executeRawUnsafe('DROP FUNCTION t156_fail_scientific_outbox()');
    }
    const [finished, concurrent] = await Promise.all([finalizer().finalize(prepId), finalizer().finalize(prepId)]);
    assert.equal(finished.blocker, null);
    assert.equal(concurrent.report_id, finished.report_id);
    assert.equal(finished.validation_status, 'passed');
    assert.equal((await handoff().read(project, cycle))?.state, 'awaiting_evidence_relay');
    const before = { creates: hf.createCount, tokens: hf.tokenReads };
    assert.equal((await relay().drainUntilIdle()).failures.length, 0);
    assert.equal((await finalizer().finalize(prepId)).report_id, finished.report_id);
    await relay().drainUntilIdle();
    assert.deepEqual({ creates: hf.createCount, tokens: hf.tokenReads }, before);
    assert.equal((await scientificRepository.loadSourceBoundRunResults(run.run_id)).length, 2);
    assert.equal(await prisma.paperImplementationRunEvidenceUnitV2.count({ where: { validationCycleId: cycle } }), 1);
    assert.equal(await prisma.experimentFoundationScientificValidationReportV2.count({ where: { runId: run.run_id } }), 1);
  }
  return { project, cycle, intent, service, pi, closureRepository, packetRepository, packetMaterializer, scientificRepository, relay, reader, invocations, context, handoff, finalizer, prepId, run, hf, setContinuityEnabled(value: boolean) { continuityEnabled = value; } };
}

function scientificRuntime(prisma: PrismaClient, context: PaperImplementationScientificClosureContextService,
  invocations: PrismaScientificInterpretationInvocationRepository, fetchImpl: typeof fetch, enabled: () => boolean = () => true) {
  const projectRepository = new PrismaPaperImplementationRepository(prisma);
  return new PaperImplementationResultAnalysisRuntimeService({ projectRepository,
    traceKernel: new PaperImplementationTraceKernelService({ projectRepository, traceRepository: new PrismaPaperImplementationTraceRepository(prisma) }),
    runtimeAdmission: new PaperImplementationRuntimeAdmissionService({ repository: new PrismaPaperImplementationRuntimeRepository(prisma) }),
    scientificClosureContextResolver: context, scientificInvocations: invocations, scientificContinuityEnabled: enabled,
    telemetryCollector: new PaperImplementationRuntimeTelemetryService({ repository: new PrismaPaperImplementationRuntimeTelemetryRepository(prisma) }),
    agentOrchestrator: new TopicSelectionAgentOrchestratorService({ llmGateway: new BackendLlmGateway({
      settingsService: { resolveOpenAIProviderApiKey: async () => 'sk_TEST_ONLY' } as unknown as LiteratureContentProcessingSettingsService,
      defaultMaxRetries: 4, fetchImpl,
    }) }),
  });
}

test('prepare_only explicitly run later recovers sealed scientific facts through the native relay without more HF effects', { skip, timeout: 120000 }, async () => {
  const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'd19');
  try {
    const { project, cycle, intent, service, pi, closureRepository, packetRepository, scientificRepository, relay, invocations, context, handoff, finalizer, prepId, hf, setContinuityEnabled } = await readyScientificPreparation(prisma, { exerciseWriterRecovery: true });
    const readiness = await closureRepository.withTransaction((tx) => new PaperImplementationCycleReadinessV2Service({ repository: tx }).evaluate(cycle));
    assert.equal(readiness.status, 'ready_with_evidence');
    const resolution = await context.resolve({ implementation_project_id: project, validation_cycle_id: cycle,
      expected_closure_watermark_hash: readiness.watermark.closure_input_hash, title_card_id: null });
    const readyHandoff = await handoff().read(project, cycle);
    assert.equal(readyHandoff?.state, 'interpretation_ready');
    const cycleReadiness = { evaluate: (id: string) => closureRepository.withTransaction((tx) => new PaperImplementationCycleReadinessV2Service({ repository: tx }).evaluate(id)) };
    const actions = new PaperImplementationAgentActionsV2Service({ scientificHandoff: handoff(), readiness: cycleReadiness,
      lineage: new PaperImplementationExperimentLineageV2Service({ repository: new PrismaPaperImplementationExperimentLineageV2Repository(prisma) }) });
    const readyActions = await actions.listValidationCycleAvailableActions(project, cycle);
    assert.ok(new Ajv({ strict: false }).compile(validationCycleAvailableActionsV2ResponseSchema)(readyActions));
    assert.ok(readyActions.actions.some((action) => action.action_kind === 'run_scientific_interpretation'));
    assert.ok(!readyActions.actions.some((action) => action.action_kind === 'close_validation_cycle'));
    const interpretation = { ...scientificInterpretationFixture(cycle, intent.assertion_refs[0]!.ref_id, resolution),
      request: readyHandoff!.interpretation_request! };
    let modelSends = 0; let loseResponse = false; let returnBadSchema = false;
    let sendBarrier: Promise<void> | null = null;
    let onSend: (() => void) | null = null;
    const runtime = () => scientificRuntime(prisma, context, invocations, async () => { modelSends += 1;
          onSend?.(); if (sendBarrier) await sendBarrier;
          if (loseResponse) throw new TypeError('fetch failed');
          return Response.json({ output_text: JSON.stringify(returnBadSchema ? { ...interpretation.output, role_slot_id: 'wrong-role-slot' } : interpretation.output),
            usage: { input_tokens: 11, output_tokens: 20, total_tokens: 31 } });
        });
    const continuation = () => new PaperImplementationScientificContinuationService({ preparations: service, scientificFinalizer: finalizer(),
      ownerStateReader: new PaperImplementationScientificContinuationOwnerStateReader({ scientificHandoff: handoff(),
        projectRepository: new PrismaPaperImplementationRepository(prisma), motiveRepository: new PrismaPaperImplementationMotiveRepository(prisma),
        validationRepository: new PrismaPaperImplementationValidationRepository(prisma), experimentSpineRepository: pi,
        experimentLineageRepository: new PrismaPaperImplementationExperimentLineageV2Repository(prisma), scientificValidationRepository: scientificRepository,
        closureReader: { findStoredClosureByCycle: (id) => closureRepository.withTransaction((tx) => tx.findStoredClosureByCycle(id)) },
        resultClaimDossierRepository: packetRepository,
        coordinatorReader: { async listCoordinatorRunsByProject(id) {
          assert.equal(await prisma.paperImplementationCoordinatorRun.count({ where: { implementationProjectId: id } }), 0); return [];
        } }, supportsEnvelope: async () => { throw new Error('Historical science must not consult the current preparation template'); },
        executionCapability: async () => { throw new Error('Historical science must not inspect a new HF start'); },
      }), coordinator: { async advance() { throw new Error('An exact scientific continuation must not invoke a coordinator'); } } });
    const continueRequest = { implementation_project_id: project, validation_cycle_id: cycle, preparation_id: prepId };
    assert.equal((await continuation().continue(continueRequest)).status, 'ready_for_scientific_interpretation');
    assert.equal(modelSends, 0); assert.equal(hf.createCount, 2);
    await assert.rejects(runtime().runInterpretationScenarios(project, { ...interpretation.request, scientific_closure_intent: undefined }),
      (error: unknown) => error instanceof AppError && error.details?.reason_code === 'SCIENTIFIC_INTERPRETATION_INTENT_REQUIRED');
    assert.equal(modelSends, 0);
    // Crash after the provider response is durable, before the role artifact commits.
    await prisma.$executeRawUnsafe(`CREATE FUNCTION t156_fail_interpretation_role() RETURNS trigger AS $$
      BEGIN IF NEW."slotId" = 'result_analysis.interpretation_scenarios' THEN RAISE EXCEPTION 'T156_ROLE_INTERRUPTION'; END IF; RETURN NEW; END;
      $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t156_fail_interpretation_role BEFORE INSERT ON "PaperImplementationRuntimeArtifact"
      FOR EACH ROW EXECUTE FUNCTION t156_fail_interpretation_role()`);
    try { await assert.rejects(runtime().runInterpretationScenarios(project, interpretation.request), /T156_ROLE_INTERRUPTION/); }
    finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER t156_fail_interpretation_role ON "PaperImplementationRuntimeArtifact"');
      await prisma.$executeRawUnsafe('DROP FUNCTION t156_fail_interpretation_role()');
    }
    assert.equal(modelSends, 1);
    assert.equal((await handoff().read(project, cycle))?.state, 'local_recovery_ready');
    const recovered = await runtime().runInterpretationScenarios(project, { ...interpretation.request, run_id: 'changed-trace-after-restart' });
    assert.equal(recovered.status, 'passed');
    assert.equal(recovered.final_admission_record?.admission_status, 'admitted');
    assert.equal(modelSends, 1);
    assert.equal((await handoff().read(project, cycle))?.state, 'proposal_pending_review');
    assert.equal((await continuation().continue(continueRequest)).status, 'waiting_for_interpretation_review');
    assert.equal(await closureRepository.isCycleClosed(cycle), false); assert.equal(modelSends, 1);
    assert.ok((await actions.listValidationCycleAvailableActions(project, cycle)).actions.some((action) => action.action_kind === 'close_validation_cycle'));
    const receiptId = recovered.scientific_interpretation!.receipt_id;
    const originalInvocation = await prisma.paperImplementationScientificInterpretationInvocationReceipt.findUniqueOrThrow({ where: { id: receiptId } });
    assert.ok(originalInvocation.requestHash);
    assert.equal(await prisma.paperImplementationRuntimeTelemetryRecord.count({ where: { runId: recovered.run_id } }), 1);
    assert.equal(await prisma.paperImplementationRuntimeArtifact.count({ where: { implementationProjectId: project } }), 2);
    assert.deepEqual(await runtime().runInterpretationScenarios(project, interpretation.request), recovered);
    const invalidModelRequest = { ...interpretation.request, model_option_id: `${interpretation.request.model_profile_id}.missing`,
      scientific_closure_intent: { ...interpretation.request.scientific_closure_intent!, new_execution: {
        previous_receipt_id: receiptId, business_idempotency_key: 'invalid-model-zero-send' } } };
    await assert.rejects(runtime().runInterpretationScenarios(project, invalidModelRequest));
    assert.equal(modelSends, 1);
    const invalidModelReceipt = (await invocations.listByCycle(project, cycle)).find((item) => item.execution_sequence === 2)!;
    assert.equal(invalidModelReceipt.dispatched_at, null); assert.ok(invalidModelReceipt.last_error_code);
    loseResponse = true;
    const retryRequest = { ...interpretation.request, scientific_closure_intent: { ...interpretation.request.scientific_closure_intent!,
      new_execution: { previous_receipt_id: invalidModelReceipt.id, business_idempotency_key: 'explicit-new-fee' } } };
    await assert.rejects(runtime().runInterpretationScenarios(project, retryRequest),
      (error: unknown) => error instanceof AppError && error.details?.reason_code === 'SCIENTIFIC_INTERPRETATION_AMBIGUOUS_EXTERNAL_EFFECT');
    assert.equal(modelSends, 2, 'the explicit second execution still sends once despite configured gateway/runtime retry');
    await assert.rejects(runtime().runInterpretationScenarios(project, { ...retryRequest, run_id: 'cannot-bypass-dispatch' }));
    assert.equal(modelSends, 2);
    const ambiguous = (await invocations.listByCycle(project, cycle)).find((item) => item.execution_sequence === 3)!;
    assert.ok(ambiguous.dispatched_at); assert.equal(ambiguous.invocation, null);
    await assert.rejects(invocations.claim(ambiguous.id, 'replacement-worker'));
    loseResponse = false;
    let previousId = ambiguous.id;
    const nextRequest = (key: string) => ({ ...interpretation.request, scientific_closure_intent: {
      ...interpretation.request.scientific_closure_intent!, new_execution: { previous_receipt_id: previousId, business_idempotency_key: key } } });
    // An expired pre-dispatch lease may transfer, but the stale holder cannot dispatch.
    const leaseRequest = nextRequest('lease-recovery');
    const { run_id: _trace, ...leaseInput } = leaseRequest;
    const leaseSubject = { implementation_project_id: project, validation_cycle_id: cycle,
      watermark_hash: readiness.watermark.closure_input_hash, new_execution: leaseRequest.scientific_closure_intent.new_execution };
    const leased = await invocations.accept(leaseSubject, [prepId], leaseInput, sha256Text(stableStringify(leaseInput)));
    assert.equal((await handoff().read(project, cycle))?.state, 'local_recovery_ready', 'an accepted successor survives restart before claim');
    assert.ok((await actions.listValidationCycleAvailableActions(project, cycle)).actions.some((action) => action.action_kind === 'resume_scientific_interpretation'));
    const stale = await invocations.claim(leased.id, 'old-holder');
    const originalReceipt = (await invocations.listByCycle(project, cycle)).find((item) => item.id === receiptId)!;
    const frozen = { ...originalReceipt.snapshot!, request: { ...originalReceipt.snapshot!.request,
      scientific_closure_intent: leaseRequest.scientific_closure_intent }, runtime_base: { ...originalReceipt.snapshot!.runtime_base,
      runId: stale.runtime_run_id, scientificCommand: { receipt_id: stale.id, accepted_at: stale.accepted_at } } };
    await invocations.saveSnapshot(stale, frozen); stale.snapshot = frozen;
    const replacement = await new PrismaScientificInterpretationInvocationRepository(prisma, () => new Date(Date.now() + 180000)).claim(leased.id, 'new-holder');
    await assert.rejects(invocations.dispatch(stale, originalInvocation.requestJson as unknown as import('./llm-gateway.js').LlmSingleRequestSnapshot));
    assert.equal(modelSends, 2);
    await invocations.release(replacement, null);
    let releaseSend!: () => void; let entered!: () => void;
    sendBarrier = new Promise<void>((resolve) => { releaseSend = resolve; });
    const sending = new Promise<void>((resolve) => { entered = resolve; }); onSend = entered;
    const racing = runtime().runInterpretationScenarios(project, leaseRequest);
    await sending;
    await assert.rejects(runtime().runInterpretationScenarios(project, { ...leaseRequest, run_id: 'concurrent-trace' }));
    releaseSend(); sendBarrier = null; onSend = null;
    const one = await racing; assert.equal(one.status, 'passed'); assert.equal(modelSends, 3);
    previousId = one.scientific_interpretation!.receipt_id;
    // Real database commits are interrupted at each durable boundary, then owners restart.
    const faults = [
      { key: 'dispatch', table: 'PaperImplementationScientificInterpretationInvocationReceipt', event: 'UPDATE', condition: 'NEW."dispatchedAt" IS NOT NULL AND OLD."dispatchedAt" IS NULL', ambiguous: false, sends: 0 },
      { key: 'role-admission', table: 'PaperImplementationRuntimeAdmissionRecord', event: 'INSERT', condition: `NEW."admissionScope" = 'role'`, ambiguous: false, sends: 1 },
      { key: 'final-admission', table: 'PaperImplementationRuntimeAdmissionRecord', event: 'INSERT', condition: `NEW."admissionScope" = 'final'`, ambiguous: false, sends: 1 },
      { key: 'completion', table: 'PaperImplementationScientificInterpretationInvocationReceipt', event: 'UPDATE', condition: 'NEW."resultHash" IS NOT NULL AND OLD."resultHash" IS NULL', ambiguous: false, sends: 1 },
      { key: 'response', table: 'PaperImplementationScientificInterpretationInvocationReceipt', event: 'UPDATE', condition: 'NEW."invocationHash" IS NOT NULL AND OLD."invocationHash" IS NULL', ambiguous: true, sends: 1 },
    ];
    for (const fault of faults) {
      const command = nextRequest(`fault-${fault.key}`); const sentBefore: number = modelSends;
      await prisma.$executeRawUnsafe(`CREATE FUNCTION t156_invocation_fault() RETURNS trigger AS $$
        BEGIN IF ${fault.condition} THEN RAISE EXCEPTION 'T156_BOUNDARY_INTERRUPTION'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql`);
      await prisma.$executeRawUnsafe(`CREATE TRIGGER t156_invocation_fault BEFORE ${fault.event} ON "${fault.table}"
        FOR EACH ROW EXECUTE FUNCTION t156_invocation_fault()`);
      try { await assert.rejects(runtime().runInterpretationScenarios(project, command)); }
      finally {
        await prisma.$executeRawUnsafe(`DROP TRIGGER t156_invocation_fault ON "${fault.table}"`);
        await prisma.$executeRawUnsafe('DROP FUNCTION t156_invocation_fault()');
      }
      assert.equal(modelSends, sentBefore + fault.sends, `${fault.key} sends before recovery`);
      const rows = await invocations.listByCycle(project, cycle);
      const current = rows.find((item) => item.command_input.scientific_closure_intent?.new_execution?.business_idempotency_key === `fault-${fault.key}`)!;
      previousId = current.id;
      if (fault.ambiguous) {
        await assert.rejects(runtime().runInterpretationScenarios(project, command));
        assert.equal(modelSends, sentBefore + 1);
      } else {
        const resumed = await runtime().runInterpretationScenarios(project, command);
        assert.equal(resumed.status, 'passed');
        assert.equal(modelSends, sentBefore + 1, `${fault.key} recovery has one total provider request`);
        assert.equal(await prisma.paperImplementationRuntimeTelemetryRecord.count({ where: { runId: resumed.run_id } }), 1);
      }
    }
    const foreign = await scope(prisma);
    await assert.rejects(prisma.paperImplementationScientificInterpretationInvocationReceipt.update({ where: { id: previousId },
      data: { implementationProjectId: foreign.project, validationCycleId: foreign.cycle } }), /pi_scientific_invocation_(preparation|role|final)/);
    await assert.rejects(prisma.paperImplementationScientificInterpretationInvocationReceipt.update({ where: { id: receiptId },
      data: { requestHash: null } }), /pi_scientific_invocation_payload_check/);
    returnBadSchema = true;
    const malformedRequest = nextRequest('known-invalid-structured-response');
    const malformed = await runtime().runInterpretationScenarios(project, malformedRequest);
    assert.equal(malformed.status, 'failed_runtime');
    assert.equal(malformed.final_runtime_artifact, null);
    assert.equal(modelSends, 9, 'schema failure does not invoke repair or a technical retry');
    assert.deepEqual(await runtime().runInterpretationScenarios(project, malformedRequest), malformed);
    const closureService = () => new PaperImplementationValidationCycleClosureV2Service({ repository: closureRepository, enabled: () => true });
    const selected = recovered.final_runtime_artifact!;
    const closeRequest = { validation_cycle_id: cycle, expected_cycle_version: readiness.watermark.expected_cycle_version,
      expected_closure_input_hash: readiness.watermark.closure_input_hash, closure_kind: 'scientific_evidence_assessed' as const,
      accepted_proposal_id: selected.runtime_artifact_id, expected_proposal_hash: selected.final_artifact_hash,
      idempotency_key: `explicit-research-acceptance:${cycle}` };
    await assert.rejects(closureService().close({ ...closeRequest, expected_closure_input_hash: `sha256:${'0'.repeat(64)}` }));
    assert.equal(await closureRepository.isCycleClosed(cycle), false, 'proposals never accept themselves');
    await prisma.$executeRawUnsafe(`CREATE FUNCTION t156_closure_fault() RETURNS trigger AS $$
      BEGIN IF NEW."eventType" = 'ValidationCycleClosed@v1' THEN RAISE EXCEPTION 'T156_CLOSURE_INTERRUPTION'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t156_closure_fault BEFORE INSERT ON "PaperImplementationExperimentIntegrationOutboxV2"
      FOR EACH ROW EXECUTE FUNCTION t156_closure_fault()`);
    try { await assert.rejects(closureService().close(closeRequest)); }
    finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER t156_closure_fault ON "PaperImplementationExperimentIntegrationOutboxV2"');
      await prisma.$executeRawUnsafe('DROP FUNCTION t156_closure_fault()');
    }
    assert.equal(await closureRepository.isCycleClosed(cycle), false);
    const closed = await closureService().close(closeRequest);
    assert.equal(closed.closure.scientific_disposition, 'positive');
    assert.equal(closed.closure.accepted_proposal_id, selected.runtime_artifact_id, 'the researcher explicitly selects a proposal; no latest-proposal shortcut');
    assert.equal((await packetRepository.listResultInterpretationPackets(project)).length, 0);
    assert.equal((await handoff().read(project, cycle))?.state, 'packet_projection_pending');
    await prisma.paperImplementationProject.update({ where: { id: project }, data: { policyVersionId: 'policy-after-closure' } });
    await prisma.$executeRawUnsafe(`CREATE FUNCTION t156_packet_fault() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'T156_PACKET_INTERRUPTION'; END; $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t156_packet_fault AFTER INSERT ON "PaperImplementationResultInterpretationPacket"
      FOR EACH ROW EXECUTE FUNCTION t156_packet_fault()`);
    try { assert.equal((await relay().drainUntilIdle()).failures.length, 1); }
    finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER t156_packet_fault ON "PaperImplementationResultInterpretationPacket"');
      await prisma.$executeRawUnsafe('DROP FUNCTION t156_packet_fault()');
    }
    assert.equal((await packetRepository.listResultInterpretationPackets(project)).length, 0);
    assert.equal((await finalizer().finalize(prepId)).blocker, null, 'closed-Cycle recovery reuses Closure and original Packet materializer');
    const packets = await packetRepository.listResultInterpretationPackets(project);
    assert.equal(packets.length, 1);
    assert.equal(packets[0]!.policy_version_id, null, 'recovery preserves the original policy snapshot');
    const closedView = await new PaperImplementationResultPacketV2Materializer(closureRepository, packetRepository)
      .findClosedInterpretationPacketView(project, packets[0]!.result_interpretation_packet_id);
    assert.ok(closedView, 'the native Claim/Dossier reader accepts the exact Closure-bound Packet');
    assert.equal(closedView.packet.claim_implications.allowed_claim_ceiling, closedView.accepted_proposal.claim_ceiling);
    assert.deepEqual(closedView.packet.claim_implications.forbidden_overclaims, interpretation.output.claim_implications!.forbidden_overclaims);
    await prisma.$executeRawUnsafe(`CREATE FUNCTION t156_packet_replay_guard() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'T156_EXISTING_PACKET_MUST_NOT_BE_REINSERTED'; END; $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t156_packet_replay_guard BEFORE INSERT ON "PaperImplementationResultInterpretationPacket"
      FOR EACH ROW EXECUTE FUNCTION t156_packet_replay_guard()`);
    try { assert.equal((await finalizer().finalize(prepId)).blocker, null); }
    finally {
      await prisma.$executeRawUnsafe('DROP TRIGGER t156_packet_replay_guard ON "PaperImplementationResultInterpretationPacket"');
      await prisma.$executeRawUnsafe('DROP FUNCTION t156_packet_replay_guard()');
    }
    assert.deepEqual(await closureService().close(closeRequest), closed);
    assert.equal((await relay(() => new Date(Date.now() + 60000).toISOString()).drainUntilIdle()).failures.length, 0);
    assert.equal((await packetRepository.listResultInterpretationPackets(project)).length, 1);
    assert.equal((await handoff().read(project, cycle))?.state, 'historical_complete');
    const deliveredState = await continuation().continue(continueRequest);
    assert.ok(new Ajv({ strict: false }).compile(paperImplementationScientificContinuationResponseSchema)(deliveredState));
    const commandValidator = new Ajv({ strict: false }).compile(runPaperImplementationResultAnalysisRuntimeRequestSchema);
    for (const invocation of deliveredState.scientific_handoff!.invocations) assert.ok(commandValidator(invocation.replay_request));
    assert.equal(deliveredState.scientific_handoff?.state, 'historical_complete');
    assert.equal(deliveredState.lineage.result_packet_id, packets[0]!.result_interpretation_packet_id);
    setContinuityEnabled(false);
    const historyApp = Fastify();
    await registerExperimentPreparationRoutes(historyApp, service, () => false);
    try {
      const path = `/paper-implementation/projects/${project}/validation-cycles/${cycle}/experiment-preparations`;
      const history = await historyApp.inject({ method: 'GET', url: `${path}/${prepId}` });
      assert.equal(history.statusCode, 200, 'disabling new effects must preserve the original preparation receipt');
      assert.equal(history.json().preparation_id, prepId);
      assert.equal((await historyApp.inject({ method: 'GET', url: `${path}/${prepId}`.replace(project, 'another-project') })).statusCode, 404);
      const receipt = await service.get(project, cycle, prepId);
      const replay = { intent, expected_preview_hash: receipt.preview.preview_hash,
        confirmation_record_id: receipt.confirmation_record_id, business_idempotency_key: 'scientific' };
      const receiptCount = await prisma.paperImplementationExperimentPreparationReceipt.count();
      const acceptedHistory = await historyApp.inject({ method: 'POST', url: path, payload: replay });
      assert.equal(acceptedHistory.statusCode, 201, 'the original completed command replays without new effects');
      assert.equal(acceptedHistory.json().preparation.preparation_id, prepId);
      assert.equal((await historyApp.inject({ method: 'POST', url: path, payload: { ...replay, business_idempotency_key: 'new-disabled-command' } })).statusCode, 409);
      assert.equal(await prisma.paperImplementationExperimentPreparationReceipt.count(), receiptCount);
      const disabledContinuation = await continuation().continue(continueRequest);
      assert.equal(disabledContinuation.scientific_handoff?.state, 'historical_complete');
      assert.equal(disabledContinuation.lineage.result_packet_id, packets[0]!.result_interpretation_packet_id);
      assert.equal(hf.createCount, 2);
    } finally { await historyApp.close(); }
    assert.equal((await handoff().read(project, cycle))?.state, 'historical_complete');
    assert.deepEqual(await runtime().runInterpretationScenarios(project, interpretation.request), recovered, 'completed history precedes current Cycle validation');
    assert.equal(modelSends, 9);
  } finally { await prisma.$disconnect(); }
});

async function replacePreparationHead(prisma: PrismaClient, fixture: Awaited<ReturnType<typeof readyScientificPreparation>>) {
  const intent = structuredClone(fixture.intent);
  assert.equal(intent.source.kind, 'human_authored');
  intent.source.design.objective = 'A newly accepted bounded objective supersedes the previous design.';
  const preview = await fixture.service.preview(fixture.project, fixture.cycle, intent);
  const reviewed = await confirmation(prisma, preview);
  const accepted = await fixture.service.accept(fixture.project, fixture.cycle, { intent, expected_preview_hash: preview.preview_hash,
    confirmation_record_id: reviewed.id, business_idempotency_key: 'explicit-revised-design' });
  assert.equal(accepted.blocker, null);
  assert.notEqual(accepted.preparation.completed_revision_id, (await fixture.service.get(fixture.project, fixture.cycle, fixture.prepId)).completed_revision_id);
  assert.equal((await fixture.relay().drainUntilIdle()).failures.length, 0);
  return accepted.preparation;
}

test('a head change after selection retains historical Result/report but cannot register current evidence', { skip, timeout: 120000 }, async () => {
  const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'd19');
  try {
    const fixture = await readyScientificPreparation(prisma, { finalize: false });
    assert.equal((await fixture.handoff().read(fixture.project, fixture.cycle))?.state, 'collecting_facts');
    const selectedReader = { listCompletedPreparationIds: fixture.reader.listCompletedPreparationIds.bind(fixture.reader),
      listSourceOutputs: fixture.reader.listSourceOutputs.bind(fixture.reader), async readPreparationRun(id: string) {
        const selected = await fixture.reader.readPreparationRun(id);
        await replacePreparationHead(prisma, fixture); return selected;
      } };
    const outcome = await new ExperimentScientificFinalizationService({ reader: selectedReader, repository: fixture.scientificRepository,
      scientific: new ExperimentFoundationV2ScientificValidationService({ repository: fixture.scientificRepository, enabled: () => true }), enabled: () => true,
    }).finalize(fixture.prepId);
    assert.equal(outcome.validation_status, 'passed');
    await fixture.relay().drainUntilIdle();
    assert.equal(await prisma.paperImplementationRunEvidenceUnitV2.count({ where: { validationCycleId: fixture.cycle } }), 0);
    assert.equal((await fixture.scientificRepository.loadValidationByRunId(fixture.run.run_id))?.report.report_id, outcome.report_id);
    assert.equal((await fixture.finalizer().finalize(fixture.prepId)).blocker?.code, 'PREPARATION_HEAD_DRIFT');
    assert.equal(fixture.hf.createCount, 2, 'no new HF execution was inferred from the head change');
  } finally { await prisma.$disconnect(); }
});

test('a watermark change during interpretation preserves the paid proposal as history and rejects current acceptance', { skip, timeout: 120000 }, async () => {
  const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'd19');
  try {
    const fixture = await readyScientificPreparation(prisma);
    const ready = (await fixture.handoff().read(fixture.project, fixture.cycle))!;
    const request = ready.interpretation_request!;
    const resolution = await fixture.context.resolve({ implementation_project_id: fixture.project, validation_cycle_id: fixture.cycle,
      expected_closure_watermark_hash: ready.expected_closure_watermark_hash!, title_card_id: null });
    const output = scientificInterpretationFixture(fixture.cycle, fixture.intent.assertion_refs[0]!.ref_id, resolution).output;
    let sends = 0;
    const runtime = scientificRuntime(prisma, fixture.context, fixture.invocations, async () => {
      sends += 1; await replacePreparationHead(prisma, fixture);
      return Response.json({ output_text: JSON.stringify(output), usage: { input_tokens: 11, output_tokens: 20, total_tokens: 31 } });
    });
    const result = await runtime.runInterpretationScenarios(fixture.project, request);
    assert.equal(result.status, 'passed'); assert.equal(sends, 1);
    const after = await fixture.handoff().read(fixture.project, fixture.cycle);
    assert.equal(after?.invocations[0]?.current, false);
    const proposal = result.final_runtime_artifact!;
    await assert.rejects(new PaperImplementationValidationCycleClosureV2Service({ repository: fixture.closureRepository, enabled: () => true }).close({
      validation_cycle_id: fixture.cycle, expected_cycle_version: ready.expected_cycle_version!, expected_closure_input_hash: ready.expected_closure_watermark_hash!,
      closure_kind: 'scientific_evidence_assessed', accepted_proposal_id: proposal.runtime_artifact_id,
      expected_proposal_hash: proposal.final_artifact_hash, idempotency_key: 'must-not-accept-stale-proposal',
    }));
    const disabled = scientificRuntime(prisma, fixture.context, fixture.invocations, async () => { throw new Error('No second send'); }, () => false);
    assert.deepEqual(await disabled.runInterpretationScenarios(fixture.project, request), result);
    assert.equal(sends, 1); assert.equal(await fixture.closureRepository.isCycleClosed(fixture.cycle), false);
  } finally { await prisma.$disconnect(); }
});

for (const example of [{ disposition: 'negative', value: 600000 }, { disposition: 'inconclusive', value: 710000 }] as const) {
  test(`protocol-qualified ${example.disposition} results retain their native disposition through explicit Closure and Packet`, { skip, timeout: 120000 }, async () => {
    const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'd19');
    try {
      const fixture = await readyScientificPreparation(prisma, { loraValue: example.value });
      const ready = (await fixture.handoff().read(fixture.project, fixture.cycle))!;
      const request = ready.interpretation_request!;
      const resolution = await fixture.context.resolve({ implementation_project_id: fixture.project, validation_cycle_id: fixture.cycle,
        expected_closure_watermark_hash: ready.expected_closure_watermark_hash!, title_card_id: null });
      const output = scientificInterpretationFixture(fixture.cycle, fixture.intent.assertion_refs[0]!.ref_id, resolution).output;
      output.interpretation!.supports_assertion_refs = [];
      output.interpretation!.challenges_assertion_refs = example.disposition === 'negative'
        ? [{ ref_type: 'motive_assertion', ref_id: fixture.intent.assertion_refs[0]!.ref_id }] : [];
      output.interpretation!.result_summary = `Retain this bounded ${example.disposition} result.`;
      let sends = 0;
      const result = await scientificRuntime(prisma, fixture.context, fixture.invocations, async () => {
        sends += 1; return Response.json({ output_text: JSON.stringify(output), usage: { input_tokens: 11, output_tokens: 20, total_tokens: 31 } });
      }).runInterpretationScenarios(fixture.project, request);
      assert.equal(result.status, 'passed');
      const proposal = result.final_runtime_artifact!;
      const closed = await new PaperImplementationValidationCycleClosureV2Service({ repository: fixture.closureRepository, enabled: () => true }).close({
        validation_cycle_id: fixture.cycle, expected_cycle_version: ready.expected_cycle_version!,
        expected_closure_input_hash: ready.expected_closure_watermark_hash!, closure_kind: 'scientific_evidence_assessed',
        accepted_proposal_id: proposal.runtime_artifact_id, expected_proposal_hash: proposal.final_artifact_hash, idempotency_key: `explicit-result-review:${fixture.cycle}`,
      });
      assert.equal(closed.closure.scientific_disposition, example.disposition);
      assert.equal((await fixture.relay().drainUntilIdle()).failures.length, 0);
      const packet = (await fixture.packetRepository.listResultInterpretationPackets(fixture.project))[0]!;
      assert.equal(packet.interpretation_gate_status, 'passed_with_risk');
      assert.ok(packet.claim_implications.forbidden_overclaims.length > 0);
      if (example.disposition === 'inconclusive') assert.equal(packet.source.inconclusive_run_refs.length, 1);
      assert.equal(sends, 1);
    } finally { await prisma.$disconnect(); }
  });
}


test('fixed scientific writing delivery survives HTTP replay and restart without new provider effects', { skip, timeout: 120000 }, async () => {
  const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'd19');
  const keys = ['TITLE_CARD_REPOSITORY', 'RESEARCH_LIFECYCLE_REPOSITORY', 'APPLICATION_SETTINGS_REPOSITORY',
    'AUTO_PULL_REPOSITORY', 'EXPERIMENT_FOUNDATION_REPOSITORY', 'PAPER_IMPLEMENTATION_REPOSITORY'] as const;
  const saved = keys.map((key) => process.env[key]);
  for (const key of keys) process.env[key] = 'prisma';
  let app: ReturnType<typeof buildApp> | undefined;
  try {
    let output: ReturnType<typeof scientificInterpretationFixture>['output'] | undefined;
    let sends = 0; let priceReads = 0; let enabled = true; let loseResponse = false;
    let origin = '';
    const stateCounts = () => Promise.all([
      prisma.paperImplementationExperimentPreparationReceipt.count(), prisma.paperImplementationHumanConfirmationRecord.count({ where: { consumedAt: { not: null } } }),
      prisma.experimentFoundationExecutionAttemptV2.count(), prisma.experimentFoundationExperimentResultV2.count(),
      prisma.experimentFoundationScientificValidationReportV2.count(), prisma.paperImplementationRunEvidenceUnitV2.count(),
      prisma.paperImplementationScientificInterpretationInvocationReceipt.count(), prisma.paperImplementationValidationCycleClosureV2.count(),
      prisma.paperImplementationResultInterpretationPacket.count(), prisma.paperImplementationWritingEntryPacket.count(),
    ]);
    const http: ScientificHttp = async (method, path, payload) => {
      const before = method === 'GET' ? { counts: await stateCounts(), sends, priceReads } : null;
      const response = await fetch(`${origin}${path}`, { method, ...(payload ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) } : {}) });
      const body = await response.text();
      if (before) assert.deepEqual({ counts: await stateCounts(), sends, priceReads }, before, `GET ${path} must have no domain or external effects`);
      return { statusCode: response.status, body, json: <T>() => JSON.parse(body) as T };
    };
    const createApp = () => buildApp({ backgroundWorkEnabled: false,
      paperImplementationExperimentContinuityEnabled: () => enabled,
      paperImplementationExperimentV2AdmissionEnabled: () => true, experimentFoundationV2AssetAuthoringEnabled: () => true,
      paperImplementationExperimentV2CutoverCommitted: () => true, paperImplementationValidationCycleClosureV2Enabled: () => true,
      experimentFoundationV2ScientificValidationEnabled: () => true,
      experimentFoundationV2RealProviderIntakeEnabled: () => true, experimentFoundationV2RealProviderControlDrainEnabled: () => true, experimentFoundationV2ExecutionAuthorizationEnabled: () => true,
      experimentFoundationV2HfJobsIdentityResolver: async () => ({ name: 'owner' }),
      experimentFoundationV2HfJobsPriceSource: async () => { priceReads += 1; return 167; },
      experimentFoundationV2RealProviderProfileResolver: scientificTestProfileResolver,
      paperImplementationResultAnalysisLlmGateway: new BackendLlmGateway({
        settingsService: { resolveOpenAIProviderApiKey: async () => 'sk_TEST_ONLY' } as unknown as LiteratureContentProcessingSettingsService,
        fetchImpl: async () => { sends += 1; if (loseResponse) throw new TypeError('controlled response lost'); return Response.json({ output_text: JSON.stringify(output), usage: { input_tokens: 11, output_tokens: 20, total_tokens: 31 } }); },
      }),
    });
    app = createApp(); origin = await app.listen({ port: 0, host: '127.0.0.1' });
    const fixture = await readyScientificPreparation(prisma, { loraValue: 600000, http });
    const ready = (await fixture.handoff().read(fixture.project, fixture.cycle))!;
    assert.equal(ready.state, 'interpretation_ready');
    const resolution = await fixture.context.resolve({ implementation_project_id: fixture.project,
      validation_cycle_id: fixture.cycle, expected_closure_watermark_hash: ready.expected_closure_watermark_hash!, title_card_id: null });
    output = scientificInterpretationFixture(fixture.cycle, fixture.intent.assertion_refs[0]!.ref_id, resolution).output;
    output.interpretation!.supports_assertion_refs = [];
    output.interpretation!.challenges_assertion_refs = [{ ref_type: 'motive_assertion', ref_id: fixture.intent.assertion_refs[0]!.ref_id }];
    const base = `/paper-implementation/projects/${fixture.project}`;
    const post = async <T>(path: string, payload: object, status = 201): Promise<T> => {
      const response = await http('POST', path, payload);
      assert.equal(response.statusCode, status, `${path}: ${response.body.slice(0, 1200)}`); return response.json<T>();
    };
    assert.equal((await http('GET', `${base}/scientific-state?validation_cycle_id=${fixture.cycle}&preparation_id=foreign-preparation`)).statusCode, 404);
    assert.equal((await http('GET', `${base}/scientific-state?experiment_branch_id=unscoped`)).statusCode, 400);
    const pendingIntent = structuredClone(fixture.intent); pendingIntent.branch_key = 'pending-secondary';
    const pendingPreview = await fixture.service.preview(fixture.project, fixture.cycle, pendingIntent);
    const pendingConfirmation = await confirmation(prisma, pendingPreview);
    const pendingReceipt = await new PrismaExperimentPreparationRepository(prisma, { questionContractPolicy: 'topic-selection-question-contract@v1' }).accept(pendingPreview, 'pending-read-only', pendingConfirmation.id);
    const pendingState = await http('GET', `${base}/scientific-state?validation_cycle_id=${fixture.cycle}&preparation_id=${pendingReceipt.preparation_id}`);
    assert.equal(pendingState.statusCode, 409); assert.ok(pendingState.body.includes('EXPERIMENT_PREPARATION_PENDING'));

    const interpreted = await post<PaperImplementationResultAnalysisRuntimeResult>(`${base}/runtime-slots/result-analysis-scenarios/run`, ready.interpretation_request!, 201);
    assert.equal(interpreted.status, 'passed');
    assert.equal(sends, 1);
    const continuationPath = '/paper-implementation/scientific-continuations';
    const continuationRequest = { implementation_project_id: fixture.project, validation_cycle_id: fixture.cycle, preparation_id: fixture.prepId };
    const waiting = await post<{ status: string }>(continuationPath, continuationRequest, 200);
    assert.equal(waiting.status, 'waiting_for_interpretation_review');
    assert.equal(await fixture.closureRepository.isCycleClosed(fixture.cycle), false, 'ordinary continuation never accepts a research conclusion');
    const proposal = interpreted.final_runtime_artifact!;
    const stale = await http('POST', `/paper-implementation/validation-cycles/${fixture.cycle}/closure/v2`, {
      expected_cycle_version: ready.expected_cycle_version, expected_closure_input_hash: `sha256:${'0'.repeat(64)}`,
      closure_kind: 'scientific_evidence_assessed', accepted_proposal_id: proposal.runtime_artifact_id,
      expected_proposal_hash: proposal.final_artifact_hash, idempotency_key: `stale:${fixture.cycle}` });
    assert.equal(stale.statusCode, 409); assert.ok(stale.body.includes('CYCLE_CLOSURE_SCOPE_DRIFT'));
    const closed = await post<{ closure: import('@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-evidence-v2-contracts').ValidationCycleClosureV2 }>(
      `/paper-implementation/validation-cycles/${fixture.cycle}/closure/v2`, { expected_cycle_version: ready.expected_cycle_version,
        expected_closure_input_hash: ready.expected_closure_watermark_hash, closure_kind: 'scientific_evidence_assessed',
        accepted_proposal_id: proposal.runtime_artifact_id, expected_proposal_hash: proposal.final_artifact_hash, idempotency_key: `explicit-api-review:${fixture.cycle}` });
    assert.equal(closed.closure.scientific_disposition, 'negative');
    await fixture.relay().drainUntilIdle();
    const packets = (await http('GET', `${base}/result-interpretation-packets`)).json<{ items: ResultInterpretationPacket[] }>();
    const packet = packets.items[0]!;
    const originalTrace = (await http('GET', `${base}/trace-manifests/${packet.trace_manifest_id}`)).json<TraceManifest>();
    const lineage = structuredClone(originalTrace.lineage);
    // Accepted research-context input; scientific claim support below is the actual native REU.
    lineage.literature.literature_evidence_refs = [{ ref_type: 'literature_evidence', ref_id: 'accepted-design-context' }];
    lineage.experiment.result_packet_refs = [{ ref_type: 'result_interpretation_packet', ref_id: packet.result_interpretation_packet_id, version_id: packet.packet_content_hash }];
    const claimId = `claim-${fixture.cycle}`, dossierId = `dossier-${fixture.cycle}`;
    const claimTrace = await post<TraceManifest>(`${base}/trace-manifests`, { target_ref: { ref_type: 'claim_candidate', ref_id: claimId }, lineage });
    const statement = 'On the registered fixed test subset, the LoRA metric is lower than the base metric.';
    const forbidden = packet.claim_implications.forbidden_overclaims;
    const tracePacket = await post<ClaimTracePacket>(`${base}/claim-trace-packets`, {
      claim_ref: { ref_type: 'claim_candidate', ref_id: claimId }, claim_statement: statement,
      trace_manifest_id: claimTrace.trace_manifest_id, lineage,
      challenge: { challenging_result_refs: [], counter_evidence_refs: [], unresolved_objections: [] },
      scope: { dataset_scope: 'The fixed registered AG News test subset only.' },
      boundary: { forbidden_overclaims: forbidden, claim_strength: 'moderate', human_confirmation_required: false },
    });
    const claim = await post<ClaimCandidate>(`${base}/claim-candidates`, { claim_candidate_id: claimId,
      claim_type: 'empirical_finding', claim_statement: statement, claim_strength: 'moderate',
      result_interpretation_packet_ids: [packet.result_interpretation_packet_id], support_refs: packet.source.run_evidence_refs,
      scope: { population_scope: 'Registered subset', method_scope: 'Two fixed cells', dataset_scope: 'Pinned AG News',
        metric_scope: 'Exact match ppm', negative_scope_notes: ['No support for improvement'], excluded_scope_notes: [] },
      boundary: { rationale: 'Only the measured negative comparison.', forbidden_overclaims: forbidden,
        hidden_counter_evidence_refs: [], required_followup_refs: [] },
      trace_manifest_id: claimTrace.trace_manifest_id, claim_trace_packet_id: tracePacket.claim_trace_packet_id });
    const dossierTrace = await post<TraceManifest>(`${base}/trace-manifests`, { target_ref: { ref_type: 'implementation_dossier', ref_id: dossierId }, lineage });
    const gate = await post<TraceGateResult>(`${base}/trace-gates/evaluate`, { trace_manifest_id: dossierTrace.trace_manifest_id }, 200);
    const authority = closed.closure.scientific_authority!;
    const dossierPayload = { dossier_id: dossierId,
      dossier_status: 'ready_for_writing' as const, result_interpretation_packet_ids: [packet.result_interpretation_packet_id],
      claim_candidate_ids: [claim.claim_candidate_id], claim_trace_packet_ids: [tracePacket.claim_trace_packet_id],
      closed_validation_cycle_snapshot_refs: [{ validation_cycle_id: fixture.cycle, closure_id: closed.closure.closure_id, closure_snapshot_hash: closed.closure.closure_snapshot_hash }],
      experiment_section: { failed_run_refs: packet.source.failed_run_refs, inconclusive_run_refs: packet.source.inconclusive_run_refs,
        negative_result_refs: [{ ref_type: 'scientific_comparison_fact', ref_id: authority.primary_comparison_fact_id, version_id: authority.primary_comparison_fact_hash }],
        excluded_stale_or_invalidated_evidence_refs: packet.source.stale_or_invalidated_evidence_refs, experiment_limitations: ['One registered aggregate comparison; controlled providers.'] },
      claim_section: { admitted_claim_refs: [{ ref_type: 'claim_candidate', ref_id: claimId }], rejected_claim_refs: [], forbidden_overclaims: forbidden, claim_ceiling: 'moderate' as const },
      readiness: { readiness_gate_result_id: gate.gate_result_id, blocker_refs: [], warning_refs: [], readiness_notes: [] },
      trace_manifest_id: dossierTrace.trace_manifest_id, projection_policy_version_id: 'writing@v1' };
    // Negative closure ready_for_writing dossier must fail closed without bound dossier_export Human confirmation
    const deniedDossier = await http('POST', `${base}/implementation-dossiers`, dossierPayload);
    assert.equal(deniedDossier.statusCode, 409);
    const riskyOnlyConfirmation = await post<{ confirmation_record_id: string }>(`${base}/human-confirmations`, {
      confirmation_scope: 'dossier_export',
      target_refs: [{ ref_type: 'implementation_dossier', ref_id: dossierId }],
      reviewed_sources: [
        { source_ref: { ref_type: 'result_interpretation_packet', ref_id: packet.result_interpretation_packet_id }, source_hash: packet.packet_content_hash },
        { source_ref: { ref_type: 'validation_cycle_closure', ref_id: closed.closure.closure_id }, source_hash: closed.closure.closure_snapshot_hash },
      ],
      rationale: 'Reviewed negative primary comparison without P1 readiness audit override.',
      confirmed_by_actor_type: 'human',
      confirmed_by_actor_id: 'reviewer-relational',
    });
    // Consequential negative-closure ready dossier must also fail closed without an admitted non-fixture P1 audit or bound p1_runtime_review_override.
    const deniedP1Dossier = await http('POST', `${base}/implementation-dossiers`, {
      ...dossierPayload,
      readiness: {
        ...dossierPayload.readiness,
        human_confirmation_ref: { ref_type: 'human_confirmation_record', ref_id: riskyOnlyConfirmation.confirmation_record_id },
      },
    });
    assert.equal(deniedP1Dossier.statusCode, 409);
    const deniedP1Body = deniedP1Dossier.json<{
      error?: { details?: { reason_code?: string; expected_override_source?: { source_ref: { ref_type: string; ref_id: string }; source_hash: string } } };
    }>();
    assert.equal(deniedP1Body.error?.details?.reason_code, 'P1_RUNTIME_REVIEW_REQUIRED');
    const overrideSource = deniedP1Body.error?.details?.expected_override_source;
    assert.ok(overrideSource);
    const dossierConfirmation = await post<{ confirmation_record_id: string }>(`${base}/human-confirmations`, {
      confirmation_scope: 'dossier_export',
      target_refs: [{ ref_type: 'implementation_dossier', ref_id: dossierId }],
      reviewed_sources: [
        { source_ref: { ref_type: 'result_interpretation_packet', ref_id: packet.result_interpretation_packet_id }, source_hash: packet.packet_content_hash },
        { source_ref: { ref_type: 'validation_cycle_closure', ref_id: closed.closure.closure_id }, source_hash: closed.closure.closure_snapshot_hash },
        overrideSource,
      ],
      rationale: 'Reviewed negative primary comparison, bounded writing export, and explicit P1 readiness audit waiver.',
      confirmed_by_actor_type: 'human',
      confirmed_by_actor_id: 'reviewer-relational',
    });
    const dossier = await post<ImplementationDossier>(`${base}/implementation-dossiers`, {
      ...dossierPayload,
      readiness: {
        ...dossierPayload.readiness,
        human_confirmation_ref: { ref_type: 'human_confirmation_record', ref_id: dossierConfirmation.confirmation_record_id },
      },
    });
    const request = { scientific_delivery: { validation_cycle_id: fixture.cycle } };
    const path = `${base}/implementation-dossiers/${dossier.dossier_id}/writing-entry-packets`;
    const [created, concurrent] = await Promise.all([post<PaperImplementationWritingEntryPacket>(path, request), post<PaperImplementationWritingEntryPacket>(path, request)]);
    assert.deepEqual(concurrent, created);
    const delivery = created.packet_payload.scientific_delivery as unknown as ScientificWritingDelivery;
    assert.ok(new Ajv({ strict: false }).compile(scientificWritingDeliverySchema)(delivery));
    assert.deepEqual(delivery.rows.map((row) => [row.row_key, row.value, row.display_value, row.display_unit]), [
      ['base-zero-shot', 700000, '70.0000', 'percent'], ['lora-r8', 600000, '60.0000', 'percent'], ['difference', -100000, '-10.0000', 'percentage_points'],
    ]);
    assert.deepEqual(delivery.dossier, dossier);
    assert.equal(delivery.closure.scientific_disposition, 'negative');
    assert.equal(delivery.comparison.comparison_fact_hash, authority.primary_comparison_fact_hash);
    const report = (await fixture.scientificRepository.loadValidationByRunId(fixture.run.run_id))!.report;
    assert.equal(delivery.validation_report_ref.ref_id, report.report_id);
    assert.equal(delivery.validation_report_ref.version_id, report.validation_hash);
    assert.equal(delivery.invocation.proposal_hash, proposal.final_artifact_hash);
    for (const source of delivery.sources) {
      const row = delivery.rows.find((item) => item.row_key === source.result.cell_key)!;
      assert.equal(row.observation_refs[0]!.result_content_hash, source.result.content_hash);
      assert.ok(source.manifest.ordered_observations.some((observation) => observation.value === row.value));
      assert.equal(source.provider_result_locator, `result-manifest://${source.manifest.upstream.provider_result_manifest_hash}`);
    }
    const deliveryPath = `${base}/writing-entry-packets/${created.writing_entry_packet_id}/delivery`;
    const json = await http('GET', deliveryPath); assert.equal(json.statusCode, 200); assert.deepEqual(json.json(), delivery);
    const csv = await http('GET', `${deliveryPath}?format=csv`); assert.equal(csv.statusCode, 200);
    assert.ok(csv.body.includes('"difference","-100000","ppm","-10.0000","percentage_points"'));
    assert.equal((await http('POST', path, { scientific_delivery: { validation_cycle_id: fixture.cycle, value: 999999 } })).statusCode, 400);
    const missing = await http('POST', path, { scientific_delivery: { validation_cycle_id: 'foreign-cycle' } });
    assert.equal(missing.statusCode, 409); assert.ok(missing.body.includes('WRITING_CYCLE_NOT_IN_DOSSIER'));
    assert.equal((await http('GET', deliveryPath.replace(fixture.project, 'foreign-project'))).statusCode, 404);
    const replayed = await Promise.all([post<PaperImplementationWritingEntryPacket>(path, request), post<PaperImplementationWritingEntryPacket>(path, request)]);
    replayed.forEach((replay) => assert.deepEqual(replay, created));
    // A later native Run and changed authoring input cannot retarget the committed delivery.
    const later = await readyScientificPreparation(prisma, { loraValue: 900000, projectId: fixture.project });
    assert.notEqual(later.run.run_id, fixture.run.run_id);

    const laterReady = (await later.handoff().read(later.project, later.cycle))!;
    const laterPath = `${base}/runtime-slots/result-analysis-scenarios/run`;
    loseResponse = true;
    const ambiguous = await http('POST', laterPath, laterReady.interpretation_request!);
    assert.equal(ambiguous.statusCode, 409); assert.ok(ambiguous.body.includes('SCIENTIFIC_INTERPRETATION_AMBIGUOUS_EXTERNAL_EFFECT'));
    assert.equal((await http('POST', laterPath, laterReady.interpretation_request!)).statusCode, 409);
    assert.equal(sends, 2, 'unknown external results never dispatch again through HTTP replay');
    const ambiguousState = await http('GET', `${base}/scientific-state?validation_cycle_id=${later.cycle}&preparation_id=${later.prepId}`);
    assert.equal(ambiguousState.statusCode, 200); assert.ok(ambiguousState.body.includes('AMBIGUOUS_EXTERNAL_EFFECT'));
    await replacePreparationHead(prisma, later);
    const stalePreparation = await http('GET', `${base}/scientific-state?validation_cycle_id=${later.cycle}&preparation_id=${later.prepId}`);
    assert.equal(stalePreparation.statusCode, 409); assert.ok(stalePreparation.body.includes('PREPARATION_HEAD_DRIFT'));
    await prisma.paperImplementationMotiveAssertion.update({ where: { id: fixture.intent.assertion_refs[0]!.ref_id }, data: { assertionText: 'Later authoring version' } });
    enabled = false;
    await app.close(); await getPrismaClient().$disconnect();
    app = createApp(); origin = await app.listen({ port: 0, host: '127.0.0.1' });
    assert.deepEqual(await post<PaperImplementationWritingEntryPacket>(path, request), created);
    assert.equal((await http('GET', deliveryPath)).body, json.body);
    assert.equal((await http('GET', `${deliveryPath}?format=csv`)).body, csv.body);
    assert.deepEqual((await http('GET', `${base}/writing-entry-packets/${created.writing_entry_packet_id}`)).json(), created);
    const disabled = await http('POST', path, { ...request, packet_payload: { new_projection: true } });
    assert.equal(disabled.statusCode, 409); assert.ok(disabled.body.includes('EXPERIMENT_CONTINUITY_DISABLED'));
    assert.deepEqual(await post<PaperImplementationResultAnalysisRuntimeResult>(`${base}/runtime-slots/result-analysis-scenarios/run`, ready.interpretation_request!), interpreted);
    // Fresh OS process: reconstruct the backend and caller without inherited JS services or caches.
    const script = `
      import {buildApp} from './src/app.ts';
      import {getPrismaClient} from './src/repositories/prisma/prisma-client.ts';
      const app=buildApp({backgroundWorkEnabled:false,paperImplementationExperimentContinuityEnabled:()=>false,
        paperImplementationExperimentV2AdmissionEnabled:()=>true,experimentFoundationV2AssetAuthoringEnabled:()=>true,
        paperImplementationExperimentV2CutoverCommitted:()=>true,paperImplementationValidationCycleClosureV2Enabled:()=>true,
        experimentFoundationV2ScientificValidationEnabled:()=>true});
      try { const origin=await app.listen({port:0,host:'127.0.0.1'}); const results=[];
        for (const command of JSON.parse(process.argv[1])) {
          const response=await fetch(origin+command.path,{method:command.method,
            ...(command.payload?{headers:{'content-type':'application/json'},body:JSON.stringify(command.payload)}:{})});
          results.push({status:response.status,body:await response.text()});
        }
        console.log(JSON.stringify(results));
      } finally {await app.close();await getPrismaClient().$disconnect();}
    `;
    const beforeRestart = { counts: await stateCounts(), sends, tokens: fixture.hf.tokenReads, creates: fixture.hf.createCount };
    const child = await promisify(execFile)(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script, JSON.stringify([
      { method: 'GET', path: deliveryPath }, { method: 'GET', path: `${deliveryPath}?format=csv` }, { method: 'POST', path, payload: request },
    ])], { timeout: 30000, maxBuffer: 2_000_000 });
    const restarted = JSON.parse(child.stdout) as Array<{ status: number; body: string }>;
    assert.equal(restarted[0]!.status, 200); assert.equal(restarted[0]!.body, json.body);
    assert.equal(restarted[1]!.status, 200); assert.equal(restarted[1]!.body, csv.body);
    assert.equal(restarted[2]!.status, 201); assert.deepEqual(JSON.parse(restarted[2]!.body), created);
    assert.deepEqual({ counts: await stateCounts(), sends, tokens: fixture.hf.tokenReads, creates: fixture.hf.createCount }, beforeRestart);
    assert.equal(sends, 2); assert.equal(fixture.hf.createCount, 2);
    assert.equal(await prisma.paperImplementationWritingEntryPacket.count({ where: { implementationProjectId: fixture.project } }), 1);
    assert.equal(await prisma.paperImplementationValidationCycleClosureV2.count({ where: { validationCycleId: fixture.cycle } }), 1);
    assert.equal(await prisma.paperImplementationRunEvidenceUnitV2.count({ where: { validationCycleId: fixture.cycle } }), 1);
  } finally {
    await app?.close(); await getPrismaClient().$disconnect(); await prisma.$disconnect();
    keys.forEach((key, i) => { if (saved[i] === undefined) delete process.env[key]; else process.env[key] = saved[i]; });
  }
});
