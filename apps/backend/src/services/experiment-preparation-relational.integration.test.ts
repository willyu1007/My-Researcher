import { seedPreparationDesign } from '../test-support/experiment-preparation-design-fixture.js';
import { AppError } from '../errors/app-error.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import { canonicalizeExperimentV2Json, serverHashPaperImplementationExperimentV2WorkOrderRevision } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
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
import { ExperimentFoundationRealProviderIntakeV2Service } from './experiment-foundation-real-provider-intake-v2-service.js';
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
    assert.equal(await prisma.experimentFoundationExecutionAttemptV2.count({ where: { externalPiImplementationProjectId: project } }), 0, 'prepare_only never creates an Attempt');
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

test('prepare_only explicitly run later recovers sealed scientific facts through the native relay without more HF effects', { skip, timeout: 120000 }, async () => {
  const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'd19');
  try {
    const { project, cycle, intent } = await scope(prisma);
    const { service } = compose(prisma);
    const preview = await service.preview(project, cycle, intent);
    const reviewed = await confirmation(prisma, preview);
    const accepted = await service.accept(project, cycle, { intent, expected_preview_hash: preview.preview_hash,
      confirmation_record_id: reviewed.id, business_idempotency_key: 'scientific' });
    assert.equal(accepted.blocker, null);
    const pi = new PrismaPaperImplementationExperimentSpineV2Repository(prisma);
    const ef = new PrismaExperimentFoundationSpineV2Repository(prisma);
    const scientificRepository = new PrismaExperimentFoundationScientificValidationV2Repository(prisma);
    const assets = new ExperimentFoundationV2Service(new PrismaExperimentFoundationV2Repository(prisma));
    const bundles = new PrismaExperimentFoundationExecutionBundleV2Repository(prisma);
    const resolver = { async resolveActiveReadyExact(input: { execution_bundle_revision_id: string; content_hash: string }) {
      const found = await bundles.findActiveReadyExact(input.execution_bundle_revision_id, input.content_hash);
      assert.ok(found); return { revision: found.revision };
    } };
    const cycleLookup = { async isCycleClosed() { return false; } };
    const relay = () => new ExperimentV2IntegrationRelayService({ paperImplementationRepository: pi, experimentFoundationRepository: ef,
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
    });
    assert.equal((await relay().drainUntilIdle()).failures.length, 0);
    const reader = new PrismaExperimentScientificFinalizationReader(prisma,
      new PrismaPaperImplementationExperimentLineageV2Repository(prisma), pi);
    const finalizer = () => new ExperimentScientificFinalizationService({ reader, repository: scientificRepository,
      scientific: new ExperimentFoundationV2ScientificValidationService({ repository: scientificRepository, enabled: () => true }), enabled: () => true });
    const prepId = accepted.preparation.preparation_id;
    const run = await reader.readPreparationRun(prepId);
    assert.equal((await finalizer().finalize(prepId)).blocker?.code, 'SCIENTIFIC_SOURCE_PENDING');
    const execution = new PrismaExperimentFoundationExecutionV2Repository(prisma);
    const authorization = new PrismaExperimentFoundationExecutionAuthorizationV2Repository(prisma);
    const now = new Date().toISOString();
    await authorization.issue({ business_idempotency_key: `test-auth:${project}`, implementation_project_id: project,
      provider_namespace: 'owner', spend_ceiling_micro_usd: 2_000_000, allowed_flavors: [intent.resources.execution_flavor],
      max_concurrency: 2, max_timeout_seconds: intent.resources.timeout_seconds,
      expires_at: new Date(Date.parse(now) + 86400000).toISOString() }, now);
    const profileResolver = async (prerequisite: NonNullable<Awaited<ReturnType<typeof execution.resolveRealProviderRunPrerequisite>>>,
      auth: { provider_namespace: string }) => ({ ...createHfJobsExecutionFixture().profile, namespace: auth.provider_namespace,
        flavor: prerequisite.cells[0]!.task_spec.resource_snapshot.execution_flavor!,
        timeout_seconds: prerequisite.cells[0]!.task_spec.retry_snapshot.timeout_seconds });
    await new ExperimentFoundationRealProviderIntakeV2Service({ repository: execution, authorizationRepository: authorization,
      priceSource: async () => 167, cycleClosureLookup: cycleLookup, executionBundleResolver: resolver,
      profileResolver, intakeEnabled: () => true }).start(run.run_id, 'explicit-test-start');
    const hf = new HfJobsHttpFake();
    const transport = new ExperimentFoundationHfJobsTransportV1({ tokenProvider: hf.tokenProvider, fetch: async (url, init) => {
      const response = await hf.fetch(url, init);
      if (String(url).includes('/resolve/')) {
        const envelope = await response.json() as Record<string, unknown>;
        return new Response(canonicalizeExperimentV2Json({ ...envelope, outputs: { scientific_result: { schema_version: 'ExperimentFoundationScientificResultPayload@v1',
          observations: [{ observation_key: 'ag_news_test_exact_match_accuracy_ppm', metric_key: 'exact_match_accuracy_ppm', split_key: 'test',
            value: envelope.cell_key === 'lora-r8' ? 800000 : 700000, value_type: 'number', unit: 'ppm',
            statistic: { kind: 'proportion', sample_size: 100 }, uncertainty: { kind: 'none', reason: 'not_required_by_protocol' } }], artifacts: [] } } }));
      }
      return response;
    } });
    const worker = new ExperimentFoundationRealProviderCommandV2Worker({ repository: execution, authorizationRepository: authorization,
      executionBundleResolver: resolver, profileResolver, transport, controlDrainEnabled: () => true,
      scientificSourcePreparationService: new ExperimentFoundationScientificSourcePreparationServiceV1({
        protocolResolver: (runId) => scientificRepository.resolveEvaluationProtocol(runId) }) });
    await worker.runOnce(); hf.succeedAll(); await worker.runOnce(); await worker.runOnce();
    assert.equal(hf.createCount, 2);
    const sources = await reader.listSourceOutputs(run.run_id);
    assert.equal(sources.length, 2);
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
    const before = { creates: hf.createCount, tokens: hf.tokenReads };
    assert.equal((await relay().drainUntilIdle()).failures.length, 0);
    assert.equal((await finalizer().finalize(prepId)).report_id, finished.report_id);
    await relay().drainUntilIdle();
    assert.deepEqual({ creates: hf.createCount, tokens: hf.tokenReads }, before);
    assert.equal((await scientificRepository.loadSourceBoundRunResults(run.run_id)).length, 2);
    assert.equal(await prisma.paperImplementationRunEvidenceUnitV2.count({ where: { validationCycleId: cycle } }), 1);
    assert.equal(await prisma.experimentFoundationScientificValidationReportV2.count({ where: { runId: run.run_id } }), 1);
    const closureRepository = new PrismaPaperImplementationValidationCycleClosureV2Repository(prisma);
    const readiness = await closureRepository.withTransaction((tx) => new PaperImplementationCycleReadinessV2Service({ repository: tx }).evaluate(cycle));
    assert.equal(readiness.status, 'ready_with_evidence');
    const context = new PaperImplementationScientificClosureContextService(closureRepository);
    const resolution = await context.resolve({ implementation_project_id: project, validation_cycle_id: cycle,
      expected_closure_watermark_hash: readiness.watermark.closure_input_hash, title_card_id: null });
    const interpretation = scientificInterpretationFixture(cycle, intent.assertion_refs[0]!.ref_id, resolution);
    const invocations = new PrismaScientificInterpretationInvocationRepository(prisma);
    let modelSends = 0; let loseResponse = false; let returnBadSchema = false;
    let sendBarrier: Promise<void> | null = null;
    let onSend: (() => void) | null = null;
    const runtime = () => new PaperImplementationResultAnalysisRuntimeService({ projectRepository: new PrismaPaperImplementationRepository(prisma),
      runtimeAdmission: new PaperImplementationRuntimeAdmissionService({ repository: new PrismaPaperImplementationRuntimeRepository(prisma) }),
      scientificClosureContextResolver: context, scientificInvocations: invocations, scientificContinuityEnabled: () => true,
      telemetryCollector: new PaperImplementationRuntimeTelemetryService({ repository: new PrismaPaperImplementationRuntimeTelemetryRepository(prisma) }),
      agentOrchestrator: new TopicSelectionAgentOrchestratorService({ llmGateway: new BackendLlmGateway({
        settingsService: { resolveOpenAIProviderApiKey: async () => 'sk_TEST_ONLY' } as unknown as LiteratureContentProcessingSettingsService,
        defaultMaxRetries: 4, fetchImpl: async () => { modelSends += 1;
          onSend?.(); if (sendBarrier) await sendBarrier;
          if (loseResponse) throw new TypeError('fetch failed');
          return Response.json({ output_text: JSON.stringify(returnBadSchema ? { ...interpretation.output, role_slot_id: 'wrong-role-slot' } : interpretation.output),
            usage: { input_tokens: 11, output_tokens: 20, total_tokens: 31 } });
        },
      }) }),
    });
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
    const recovered = await runtime().runInterpretationScenarios(project, { ...interpretation.request, run_id: 'changed-trace-after-restart' });
    assert.equal(recovered.status, 'passed');
    assert.equal(recovered.final_admission_record?.admission_status, 'admitted');
    assert.equal(modelSends, 1);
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
    await prisma.paperImplementationValidationCycle.update({ where: { id: cycle }, data: { cycleStatus: 'completed' } });
    assert.deepEqual(await runtime().runInterpretationScenarios(project, interpretation.request), recovered, 'completed history precedes current Cycle validation');
    assert.equal(modelSends, 9);
  } finally { await prisma.$disconnect(); }
});
