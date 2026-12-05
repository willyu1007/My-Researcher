import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

import type {
  AuditCheckpointRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-audit-checkpoint-contracts';

import { AppError } from '../../errors/app-error.js';
import { ExperimentFoundationExecutionV2ConstraintError } from '../experiment-foundation-execution-v2.repository.js';
import { PrismaExperimentFoundationExecutionBundleV2Repository } from './prisma-experiment-foundation-execution-bundle-v2-repository.js';
import { PrismaExperimentFoundationExecutionV2Repository } from './prisma-experiment-foundation-execution-v2-repository.js';
import { PrismaExperimentFoundationScientificValidationV2Repository } from './prisma-experiment-foundation-scientific-validation-v2-repository.js';
import { PrismaExperimentFoundationSpineV2Repository } from './prisma-experiment-foundation-spine-v2-repository.js';
import { PrismaExperimentFoundationV2Repository } from './prisma-experiment-foundation-v2-repository.js';
import { PrismaExperimentPreparationRepository } from './prisma-experiment-preparation-repository.js';
import { PrismaPaperImplementationAuditCheckpointRepository } from './prisma-paper-implementation-audit-checkpoint-repository.js';
import { PrismaPaperImplementationEvidenceV2Repository } from './prisma-paper-implementation-evidence-v2-repository.js';
import { PrismaPaperImplementationExperimentSpineV2Repository } from './prisma-paper-implementation-experiment-spine-v2-repository.js';
import { PrismaPaperImplementationResultClaimDossierRepository } from './prisma-paper-implementation-result-claim-dossier-repository.js';
import { PrismaPaperImplementationValidationCycleClosureV2Repository } from './prisma-paper-implementation-validation-cycle-closure-v2-repository.js';
import { ExperimentFoundationExecutionBundleV2Service } from '../../services/experiment-foundation-execution-bundle-v2-service.js';
import { ExperimentFoundationV2AcknowledgementService } from '../../services/experiment-foundation-v2-acknowledgement-service.js';
import { ExperimentFoundationV2MaterializationService } from '../../services/experiment-foundation-v2-materialization-service.js';
import { ExperimentFoundationV2Service } from '../../services/experiment-foundation-v2-service.js';
import { ExperimentPreparationMaterializer } from '../../services/experiment-preparation-materializer.js';
import { ExperimentPreparationService } from '../../services/experiment-preparation-service.js';
import { ExperimentV2IntegrationRelayService } from '../../services/experiment-v2-integration-relay-service.js';
import { PaperImplementationEvidenceTrustGatewayService } from '../../services/paper-implementation-evidence-trust-gateway-service.js';
import { PaperImplementationExperimentV2AdmissionService } from '../../services/paper-implementation-experiment-v2-admission-service.js';
import { PaperImplementationExperimentV2HeadService } from '../../services/paper-implementation-experiment-v2-head-service.js';
import { PaperImplementationProjectionFeedV2Consumer } from '../../services/paper-implementation-projection-feed-v2-consumer.js';
import {
  PaperImplementationResultPacketV2Materializer,
  PaperImplementationValidationCycleClosedCompositeConsumer,
} from '../../services/paper-implementation-result-packet-v2-materializer.js';
import { openVerifiedDisposablePostgresTestDatabase } from '../../test-support/disposable-postgres-test-database.js';
import { preparationIntent } from '../../test-support/experiment-preparation-fixture.js';

const ENABLED = process.env.PAPER_IMPLEMENTATION_AUDIT_CHECKPOINT_RELATIONAL_PRISMA === '1';
const SKIP_REASON =
  'set PAPER_IMPLEMENTATION_AUDIT_CHECKPOINT_RELATIONAL_PRISMA=1 with EXPERIMENT_V2_TEST_DATABASE_URL and randomized disposable PostgreSQL variables';

const NOW = new Date('2026-12-06T07:00:00.000Z');
const h = (c: string) => `sha256:${c.repeat(64)}`;

test(
  'Prisma AuditCheckpointRecord enforces composite FKs, concurrent sign-off atomicity, in-tx CP-1 fence, monotonic appendSequence, and observed 40001 retry',
  { skip: ENABLED ? false : SKIP_REASON, timeout: 120_000 },
  async () => {
    const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'd19');
    try {
      const auditRepo = new PrismaPaperImplementationAuditCheckpointRepository(prisma);
      const execRepo = new PrismaExperimentFoundationExecutionV2Repository(prisma);
      const runTag = randomUUID().slice(0, 8);

      const seedProjectScope = async (suffix: string, projectId: string, cycleId: string) => {
        await prisma.paperImplementationProject.create({
          data: {
            id: projectId,
            intakeSnapshotId: `intake_${suffix}`,
            titleCardId: `tc_${suffix}`,
            paperProjectBridgeId: `bridge_${suffix}`,
            bridgePayloadHash: h('1'),
            lifecycleStatus: 'active',
            freshnessStatus: 'fresh',
            sourceStatus: 'active',
            versionNumber: 1,
            createdBy: 'system',
            createdAt: NOW,
            updatedAt: NOW,
          },
        });
        await prisma.paperImplementationValidationCycle.create({
          data: {
            id: cycleId,
            implementationProjectId: projectId,
            inputSnapshotId: `in_${suffix}`,
            targetRefType: 'core_motive_version',
            targetRefId: `cmv_${suffix}`,
            triggerType: 'board_gap',
            cycleType: 'probe_execution',
            validationQuestion: 'Q?',
            budgetId: `b_${suffix}`,
            expectedInformationGain: 'high',
            cycleStatus: 'admitted',
            executionStatus: 'running',
            confirmationLevel: 'human_confirmed',
            confirmedBy: 'human',
            createdBy: 'system',
            createdAt: NOW,
            updatedAt: NOW,
          },
        });
        await prisma.paperImplementationHumanConfirmationRecord.create({
          data: {
            id: `hc_prep_${suffix}`,
            implementationProjectId: projectId,
            confirmationScope: 'work_order_admission',
            rationale: 'prep',
            confirmedByActorType: 'human',
            status: 'active',
            createdAt: NOW,
          },
        });
        await prisma.paperImplementationExperimentPreparationReceipt.create({
          data: {
            id: `prep_${suffix}`,
            implementationProjectId: projectId,
            validationCycleId: cycleId,
            branchKey: 'main',
            businessIdempotencyKey: `bkey_prep_${suffix}`,
            commandHash: h('2'),
            confirmationRecordId: `hc_prep_${suffix}`,
            previewJson: {},
            sourceHash: h('3'),
            acceptedAt: NOW,
          },
        });
        await prisma.paperImplementationWritingEntryPacket.create({
          data: {
            id: `wep_${suffix}`,
            implementationProjectId: projectId,
            dossierId: `dos_${suffix}`,
            dossierVersion: 1,
            dossierHash: h('4'),
            dossierStatus: 'ready_for_writing',
            readinessGateResultId: `rg_${suffix}`,
            traceManifestId: `tm_${suffix}`,
            projectionPolicyVersionId: 'v1',
            packetStatus: 'current',
            packetPayload: {},
            createdBy: 'system',
            createdAt: NOW,
          },
        });
      };

      const projA = `proj_a_${runTag}`;
      const projB = `proj_b_${runTag}`;
      const vcA = `vc_a_${runTag}`;
      const vcB = `vc_b_${runTag}`;
      await seedProjectScope(`a_${runTag}`, projA, vcA);
      await seedProjectScope(`b_${runTag}`, projB, vcB);

      const baseCheckpoint = (overrides: Partial<AuditCheckpointRecord>): AuditCheckpointRecord => ({
        audit_checkpoint_id: `cp_${randomUUID()}`,
        implementation_project_id: projA,
        checkpoint_kind: 'theory_proof',
        validation_cycle_id: vcA,
        preparation_id: null,
        preparation_preview_hash: null,
        preparation_source_hash: null,
        resolved_materials_hash: null,
        writing_entry_packet_id: null,
        writing_delivery_hash: null,
        primary_subject_digest: h('a'),
        business_idempotency_key: `bkey_${randomUUID()}`,
        auditor_actor_type: 'llm',
        auditor_actor_id: 'referee',
        auditor_profile: 'cold-read',
        subject_artifacts: [
          { artifact_role: 'proof_manuscript', artifact_ref_or_path: 'proof.tex', sha256_digest: h('a') },
        ],
        checks: [{ check_code: 'proof_completeness_check', status: 'passed', blocking: true, summary: 'ok' }],
        machine_verdict: 'passed',
        summary: 'ok',
        record_content_hash: h('e'),
        confirmation_record_id: null,
        signed_off_at: null,
        created_at: NOW.toISOString(),
        updated_at: NOW.toISOString(),
        ...overrides,
      });

      // 1. Persisted PostgreSQL composite FK cross-project rejections (P2003 on all 4 composite FKs:
      //    pi_audit_cp_cycle_fkey, pi_audit_cp_prep_fkey, pi_audit_cp_writing_fkey, pi_audit_cp_confirmation_fkey)
      //    plus repository-level cross-project anchor rejection.
      const isForeignKeyError = (err: unknown): boolean =>
        Boolean(err && typeof err === 'object' && 'code' in err && (err as { code: string }).code === 'P2003');
      const directFkBase = (idSuffix: string) => ({
        id: `cp_fk_${idSuffix}_${runTag}`,
        implementationProjectId: projA,
        checkpointKind: 'theory_proof' as const,
        primarySubjectDigest: h('a'),
        businessIdempotencyKey: `direct-fk-${idSuffix}-${runTag}`,
        auditorActorType: 'llm' as const,
        subjectArtifacts: [],
        checks: [],
        machineVerdict: 'passed' as const,
        summary: 'direct composite fk check',
        recordContentHash: h('e'),
        createdAt: NOW,
        updatedAt: NOW,
      });
      await assert.rejects(
        prisma.paperImplementationAuditCheckpointRecord.create({
          data: { ...directFkBase('cycle'), validationCycleId: vcB },
        }),
        isForeignKeyError,
        'Expected PostgreSQL P2003 from pi_audit_cp_cycle_fkey',
      );
      await assert.rejects(
        prisma.paperImplementationAuditCheckpointRecord.create({
          data: {
            ...directFkBase('prep'),
            checkpointKind: 'data_vocab',
            validationCycleId: vcA,
            preparationId: `prep_b_${runTag}`,
            preparationPreviewHash: h('4'),
            preparationSourceHash: h('3'),
          },
        }),
        isForeignKeyError,
        'Expected PostgreSQL P2003 from pi_audit_cp_prep_fkey',
      );
      await assert.rejects(
        prisma.paperImplementationAuditCheckpointRecord.create({
          data: {
            ...directFkBase('writing'),
            checkpointKind: 'manuscript_cold_read',
            writingEntryPacketId: `wep_b_${runTag}`,
            writingDeliveryHash: h('5'),
          },
        }),
        isForeignKeyError,
        'Expected PostgreSQL P2003 from pi_audit_cp_writing_fkey',
      );
      await assert.rejects(
        prisma.paperImplementationAuditCheckpointRecord.create({
          data: { ...directFkBase('conf'), confirmationRecordId: `hc_prep_b_${runTag}` },
        }),
        isForeignKeyError,
        'Expected PostgreSQL P2003 from pi_audit_cp_confirmation_fkey',
      );
      await assert.rejects(
        auditRepo.createAuditCheckpointRecord(baseCheckpoint({ validation_cycle_id: vcB })),
        (err) => err instanceof AppError && err.statusCode === 409 && err.details?.reason_code === 'AUDIT_CHECKPOINT_ANCHOR_INVALID',
      );
      await assert.rejects(
        auditRepo.createAuditCheckpointRecord(baseCheckpoint({
          checkpoint_kind: 'manuscript_cold_read',
          validation_cycle_id: null,
          writing_entry_packet_id: `wep_b_${runTag}`,
          writing_delivery_hash: h('5'),
        })),
        (err) => err instanceof AppError && err.statusCode === 409 && err.details?.reason_code === 'AUDIT_CHECKPOINT_ANCHOR_INVALID',
      );
      await assert.rejects(
        auditRepo.createAuditCheckpointRecord(baseCheckpoint({
          checkpoint_kind: 'data_vocab',
          validation_cycle_id: vcA,
          preparation_id: `prep_b_${runTag}`,
          preparation_preview_hash: h('4'),
          preparation_source_hash: h('3'),
        })),
        (err) => err instanceof AppError && err.statusCode === 409 && err.details?.reason_code === 'AUDIT_CHECKPOINT_ANCHOR_INVALID',
      );

      const seedHumanConf = async (id: string, cp: AuditCheckpointRecord) => {
        await prisma.paperImplementationHumanConfirmationRecord.create({
          data: {
            id,
            implementationProjectId: cp.implementation_project_id,
            confirmationScope: 'audit_checkpoint_signoff',
            targetRefs: [{ ref_type: 'audit_checkpoint', ref_id: cp.audit_checkpoint_id, version_id: cp.record_content_hash }],
            reviewedSources: [{ source_ref: { ref_type: 'audit_checkpoint', ref_id: cp.audit_checkpoint_id }, source_hash: cp.record_content_hash }],
            gateResultRefs: [],
            rationale: 'Verified in PostgreSQL concurrency test',
            confirmedByActorType: 'human',
            confirmedByActorId: 'researcher_pg',
            status: 'active',
            createdAt: NOW,
            updatedAt: NOW,
          },
        });
      };

      // 2. 5 rounds of concurrent sign-off races with TWO DIFFERENT confirmations -> 1 win, 1 409, 0 burned confirmations
      for (let round = 1; round <= 5; round += 1) {
        const cp = (await auditRepo.createAuditCheckpointRecord(baseCheckpoint({
          audit_checkpoint_id: `cp_race_diff_${runTag}_${round}`,
          business_idempotency_key: `bkey_race_diff_${runTag}_${round}`,
          record_content_hash: h(String(round)),
        }))).checkpoint;
        const hc1 = `hc_diff_${runTag}_${round}_1`;
        const hc2 = `hc_diff_${runTag}_${round}_2`;
        await seedHumanConf(hc1, cp);
        await seedHumanConf(hc2, cp);

        const settled = await Promise.allSettled([
          auditRepo.bindHumanConfirmationSignOff({
            implementation_project_id: projA,
            audit_checkpoint_id: cp.audit_checkpoint_id,
            confirmation_record_id: hc1,
            expected_title_card_id: `tc_a_${runTag}`,
            signed_off_at: NOW.toISOString(),
          }),
          auditRepo.bindHumanConfirmationSignOff({
            implementation_project_id: projA,
            audit_checkpoint_id: cp.audit_checkpoint_id,
            confirmation_record_id: hc2,
            expected_title_card_id: `tc_a_${runTag}`,
            signed_off_at: NOW.toISOString(),
          }),
        ]);
        const fulfilled = settled.filter((r) => r.status === 'fulfilled');
        const rejected = settled.filter((r) => r.status === 'rejected');
        assert.equal(fulfilled.length, 1, `Round ${round}: expected strictly 1 winner`);
        assert.equal(rejected.length, 1, `Round ${round}: expected strictly 1 conflict`);
        const err = (rejected[0] as PromiseRejectedResult).reason;
        assert.ok(err instanceof AppError && err.statusCode === 409, `Round ${round}: expected 409 AppError`);

        const winnerId = (fulfilled[0] as PromiseFulfilledResult<{ checkpoint: AuditCheckpointRecord }>).value.checkpoint.confirmation_record_id;
        assert.ok(winnerId === hc1 || winnerId === hc2, `Round ${round}: unexpected winner confirmation ${String(winnerId)}`);
        const loserId = winnerId === hc1 ? hc2 : hc1;
        const [winnerRow, loserRow, persistedCp] = await Promise.all([
          prisma.paperImplementationHumanConfirmationRecord.findUniqueOrThrow({ where: { id: winnerId } }),
          prisma.paperImplementationHumanConfirmationRecord.findUniqueOrThrow({ where: { id: loserId } }),
          prisma.paperImplementationAuditCheckpointRecord.findUniqueOrThrow({ where: { id: cp.audit_checkpoint_id } }),
        ]);
        assert.ok(winnerRow.consumedAt !== null, `Round ${round}: winning confirmation ${winnerId} must be consumed`);
        assert.deepEqual(winnerRow.consumedByRef, {
          ref_type: 'audit_checkpoint',
          ref_id: cp.audit_checkpoint_id,
          version_id: cp.record_content_hash,
        });
        assert.equal(loserRow.consumedAt, null, `Round ${round}: losing confirmation ${loserId} was burned`);
        assert.equal(loserRow.consumedByRef, null, `Round ${round}: losing confirmation ${loserId} must not record consumedByRef`);
        assert.equal(persistedCp.confirmationRecordId, winnerId);
        assert.ok(persistedCp.signedOffAt !== null);
      }

      // 3. 5 rounds of concurrent sign-off races with the SAME confirmation -> 1 fresh + 1 replayed
      for (let round = 1; round <= 5; round += 1) {
        const cp = (await auditRepo.createAuditCheckpointRecord(baseCheckpoint({
          audit_checkpoint_id: `cp_race_same_${runTag}_${round}`,
          business_idempotency_key: `bkey_race_same_${runTag}_${round}`,
          record_content_hash: h(String(round + 4)),
        }))).checkpoint;
        const hcSame = `hc_same_${runTag}_${round}`;
        await seedHumanConf(hcSame, cp);

        const results = await Promise.all([
          auditRepo.bindHumanConfirmationSignOff({
            implementation_project_id: projA,
            audit_checkpoint_id: cp.audit_checkpoint_id,
            confirmation_record_id: hcSame,
            expected_title_card_id: `tc_a_${runTag}`,
            signed_off_at: NOW.toISOString(),
          }),
          auditRepo.bindHumanConfirmationSignOff({
            implementation_project_id: projA,
            audit_checkpoint_id: cp.audit_checkpoint_id,
            confirmation_record_id: hcSame,
            expected_title_card_id: `tc_a_${runTag}`,
            signed_off_at: NOW.toISOString(),
          }),
        ]);
        assert.equal(results.filter((r) => !r.replayed).length, 1);
        assert.equal(results.filter((r) => r.replayed).length, 1);
        const [sameConfRow, sameCpRow] = await Promise.all([
          prisma.paperImplementationHumanConfirmationRecord.findUniqueOrThrow({ where: { id: hcSame } }),
          prisma.paperImplementationAuditCheckpointRecord.findUniqueOrThrow({ where: { id: cp.audit_checkpoint_id } }),
        ]);
        assert.ok(sameConfRow.consumedAt !== null, `Same-conf round ${round}: confirmation must be consumed`);
        assert.deepEqual(sameConfRow.consumedByRef, {
          ref_type: 'audit_checkpoint',
          ref_id: cp.audit_checkpoint_id,
          version_id: cp.record_content_hash,
        });
        assert.equal(sameCpRow.confirmationRecordId, hcSame);
        assert.ok(sameCpRow.signedOffAt !== null);
      }

      // 4. Real PostgreSQL in-tx CP-1 fence inside PrismaExperimentFoundationExecutionV2Repository.startRealProviderExecution
      const efProjectId = `proj_ef_${runTag}`;
      const efCycleId = `vc_ef_${runTag}`;
      const intent = preparationIntent();
      intent.assertion_refs[0]!.ref_id = `assertion_${runTag}`;
      await prisma.paperImplementationProject.create({
        data: {
          id: efProjectId,
          intakeSnapshotId: efProjectId,
          titleCardId: `tc_ef_${runTag}`,
          paperProjectBridgeId: efProjectId,
          bridgePayloadHash: h('1'),
          lifecycleStatus: 'active',
          freshnessStatus: 'fresh',
          sourceStatus: 'active',
          versionNumber: 1,
          createdBy: 'system',
          createdAt: NOW,
          updatedAt: NOW,
        },
      });
      await prisma.paperImplementationMotiveAssertion.create({
        data: {
          id: intent.assertion_refs[0]!.ref_id,
          implementationProjectId: efProjectId,
          motiveId: 'motive',
          coreMotiveVersionId: 'motive-v1',
          assertionType: 'mechanism',
          assertionText: 'Bounded comparison',
          importanceRole: 'central',
          mustHoldForMotiveToContinue: true,
          minimumSupportLevel: 'preliminary',
          status: 'active',
          createdBy: 'system',
          createdAt: NOW,
        },
      });
      await prisma.paperImplementationCoreMotiveSet.create({
        data: {
          id: `${efProjectId}.motives`,
          implementationProjectId: efProjectId,
          activeMotiveIds: ['motive'],
          primaryMotiveIds: ['motive'],
          activeMotiveCount: 1,
          maxActiveMotives: 3,
          maxPrimaryMotives: 1,
          maxParallelRoutes: 2,
          createdAt: NOW,
          updatedAt: NOW,
        },
      });
      await prisma.paperImplementationValidationCycle.create({
        data: {
          id: efCycleId,
          implementationProjectId: efProjectId,
          inputSnapshotId: efCycleId,
          targetRefType: 'motive_assertion',
          targetRefId: intent.assertion_refs[0]!.ref_id,
          triggerType: 'human',
          cycleType: 'experiment',
          validationQuestion: 'EF CP-1 fence?',
          validationFrame: {
            validation_question: 'EF CP-1 fence?',
            assumptions_under_test: ['Bounded subsets only'],
            assertions_under_test: intent.assertion_refs.map((r) => ({
              ref_type: r.ref_type,
              ref_id: r.ref_id,
              version_id: r.version_id ?? null,
            })),
            decision_if_pass: 'Pass',
            decision_if_fail: 'Fail',
            decision_if_inconclusive: 'Inconclusive',
            expected_information_gain: 'medium',
            why_this_cycle_now: 'Verify CP-1 fence',
          },
          budgetId: efCycleId,
          expectedInformationGain: 'medium',
          cycleStatus: 'admitted',
          executionStatus: 'not_started',
          confirmationLevel: 'confirmed',
          createdBy: 'system',
          createdAt: NOW,
          updatedAt: NOW,
        },
      });

      const efAssetsRepo = new PrismaExperimentFoundationV2Repository(prisma);
      const efAssetsService = new ExperimentFoundationV2Service(efAssetsRepo);
      const efBundleRepo = new PrismaExperimentFoundationExecutionBundleV2Repository(prisma);
      const prepRepo = new PrismaExperimentPreparationRepository(prisma, {
        questionContractPolicy: 'topic-selection-question-contract@v1',
      });
      const piSpine = new PrismaPaperImplementationExperimentSpineV2Repository(prisma);
      const efSpine = new PrismaExperimentFoundationSpineV2Repository(prisma);
      const cycleLookup = { isCycleClosed: async () => false };
      const admissionService = new PaperImplementationExperimentV2AdmissionService({
        repository: piSpine,
        admissionEnabled: () => true,
        cycleClosureLookup: cycleLookup,
        scopeReader: {
          resolveExactScope: async (projectId, cycleId) => ({
            implementation_project_id: projectId,
            validation_cycle_id: cycleId,
            implementation_project_lifecycle_status: 'active',
            validation_cycle_lifecycle_status: 'admitted',
          }),
        },
      });
      const prepService = new ExperimentPreparationService({
        repository: prepRepo,
        admission: admissionService,
        enabled: () => true,
        materializer: new ExperimentPreparationMaterializer({
          assetRepository: efAssetsRepo,
          assets: efAssetsService,
          bundles: new ExperimentFoundationExecutionBundleV2Service({ repository: efBundleRepo }),
        }),
      });

      const preview = await prepService.preview(efProjectId, efCycleId, intent);
      const prepConf = await prisma.paperImplementationHumanConfirmationRecord.create({
        data: {
          id: `hc_prep_ef_${runTag}`,
          implementationProjectId: efProjectId,
          confirmationScope: 'work_order_admission',
          targetRefs: [
            { ref_type: 'validation_cycle', ref_id: efCycleId },
            { ref_type: 'experiment_preparation_preview', ref_id: preview.preview_hash },
          ],
          reviewedSources: [
            { source_ref: { ref_type: 'experiment_preparation_preview', ref_id: preview.preview_hash }, source_hash: preview.preview_hash },
            { source_ref: { ref_type: 'experiment_preparation_source', ref_id: efCycleId }, source_hash: preview.source_hash },
          ],
          rationale: 'Accept preparation for CP-1 fence test',
          confirmedByActorType: 'human',
          status: 'active',
          createdAt: NOW,
        },
      });
      const accepted = await prepService.accept(efProjectId, efCycleId, {
        intent,
        expected_preview_hash: preview.preview_hash,
        confirmation_record_id: prepConf.id,
        business_idempotency_key: `prep-cp1-fence-${runTag}`,
      });
      assert.equal(accepted.blocker, null);
      const efPrepId = accepted.preparation.preparation_id;

      const closureRepo = new PrismaPaperImplementationValidationCycleClosureV2Repository(prisma);
      const dossierRepo = new PrismaPaperImplementationResultClaimDossierRepository(prisma);
      const sciRepo = new PrismaExperimentFoundationScientificValidationV2Repository(prisma);
      const relay = new ExperimentV2IntegrationRelayService({
        paperImplementationRepository: piSpine,
        experimentFoundationRepository: efSpine,
        materializationConsumer: new ExperimentFoundationV2MaterializationService({
          repository: efSpine,
          cycleClosureLookup: cycleLookup,
          executionBundleResolver: {
            resolveActiveReadyExact: async (req) => {
              const found = await efBundleRepo.findActiveReadyExact(req.execution_bundle_revision_id, req.content_hash);
              assert.ok(found);
              return { revision: found.revision };
            },
          },
          readinessResolver: {
            resolvePassedExactReadiness: async (req) => {
              const ready = await efAssetsService.revalidateReadiness({
                target: req.target,
                readiness_attestation_id: req.readiness_attestation_id,
                expected_dependencies: req.ordered_dependencies,
              });
              return { attestation: ready.attestation, ordered_dependencies: ready.dependencies.map((d) => d.dependency) };
            },
          },
        }),
        headConsumer: new PaperImplementationExperimentV2HeadService({ repository: piSpine, cycleClosureLookup: cycleLookup }),
        acknowledgementConsumer: new ExperimentFoundationV2AcknowledgementService({ repository: efSpine }),
        evidenceTrustGatewayConsumer: new PaperImplementationEvidenceTrustGatewayService({
          repository: new PrismaPaperImplementationEvidenceV2Repository(prisma),
          scientificValidationReadRepository: sciRepo,
        }),
        runEvidenceProjectionConsumer: new PaperImplementationProjectionFeedV2Consumer({ repository: piSpine }),
        validationCycleClosedProjectionConsumer: new PaperImplementationValidationCycleClosedCompositeConsumer(
          new PaperImplementationProjectionFeedV2Consumer({ repository: piSpine }),
          new PaperImplementationResultPacketV2Materializer(closureRepo, dossierRepo),
        ),
      });
      assert.equal((await relay.drainUntilIdle()).failures.length, 0);

      const runRow = await prisma.experimentFoundationRunV2.findFirstOrThrow({
        where: { externalPiWorkOrderRevisionId: accepted.preparation.completed_revision_id! },
      });
      const prereq = await execRepo.resolveRealProviderRunPrerequisite(runRow.id);
      assert.ok(prereq, 'Real-provider v2 Run prerequisite must resolve');

      const baseStart = {
        run_id: prereq.run.run_id,
        business_idempotency_key: `tx-cp1-fence-${runTag}`,
        request_hash: h('f'),
        expected_run_manifest_hash: prereq.run.run_manifest_hash,
        expected_head_acknowledgement_inbox_id: prereq.head_acknowledgement.inbox_id,
        expected_head_acknowledgement_payload_hash: prereq.head_acknowledgement.event_payload_hash,
        expected_readiness_attestation_id: prereq.readiness.readiness_attestation_id,
        expected_readiness_attestation_hash: prereq.readiness.readiness_attestation_hash,
        payloads: [],
        attempts: [],
        events: [],
        commands: [],
      };

      // 4a. Stale caller preparation_id hint rejected with EXECUTION_SCOPE_DRIFT
      await assert.rejects(
        execRepo.startRealProviderExecution({
          ...baseStart,
          cp1_audit_fence: { preparation_id: 'prep_unrelated_stale', require_cp1_data_vocab_audit: false },
        }),
        (err) => err instanceof ExperimentFoundationExecutionV2ConstraintError && err.reasonCode === 'EXECUTION_SCOPE_DRIFT',
      );

      // 4b. Opt-in require_cp1_data_vocab_audit with 0 CP-1 rows -> CP1_DATA_VOCAB_AUDIT_REQUIRED
      await assert.rejects(
        execRepo.startRealProviderExecution({
          ...baseStart,
          cp1_audit_fence: { preparation_id: null, require_cp1_data_vocab_audit: true },
        }),
        (err) => err instanceof ExperimentFoundationExecutionV2ConstraintError && err.reasonCode === 'CP1_DATA_VOCAB_AUDIT_REQUIRED',
      );

      // 4c. Blocked CP-1 -> CP1_DATA_VOCAB_AUDIT_BLOCKED even when cp1_audit_fence is omitted
      await auditRepo.createAuditCheckpointRecord(baseCheckpoint({
        audit_checkpoint_id: `cp1_ef_blocked_${runTag}`,
        implementation_project_id: efProjectId,
        checkpoint_kind: 'data_vocab',
        validation_cycle_id: efCycleId,
        preparation_id: efPrepId,
        preparation_preview_hash: h('4'),
        preparation_source_hash: h('3'),
        machine_verdict: 'blocked',
        checks: [{ check_code: 'label_leakage_hygiene', status: 'failed', blocking: true, summary: 'bad' }],
      }));
      await assert.rejects(
        execRepo.startRealProviderExecution({ ...baseStart }),
        (err) => err instanceof ExperimentFoundationExecutionV2ConstraintError && err.reasonCode === 'CP1_DATA_VOCAB_AUDIT_BLOCKED',
      );

      // 4d. Newer unsigned passing CP-1 -> CP1_DATA_VOCAB_SIGNOFF_REQUIRED
      const cp1Passed = (await auditRepo.createAuditCheckpointRecord(baseCheckpoint({
        audit_checkpoint_id: `cp1_ef_passed_${runTag}`,
        implementation_project_id: efProjectId,
        checkpoint_kind: 'data_vocab',
        validation_cycle_id: efCycleId,
        preparation_id: efPrepId,
        preparation_preview_hash: h('4'),
        preparation_source_hash: h('3'),
        machine_verdict: 'passed',
        checks: [{ check_code: 'label_leakage_hygiene', status: 'passed', blocking: true, summary: 'clean' }],
        record_content_hash: h('c'),
      }))).checkpoint;
      await assert.rejects(
        execRepo.startRealProviderExecution({ ...baseStart }),
        (err) => err instanceof ExperimentFoundationExecutionV2ConstraintError && err.reasonCode === 'CP1_DATA_VOCAB_SIGNOFF_REQUIRED',
      );

      // 4e. Signed off CP-1 -> in-tx CP-1 fence PASSES
      await seedHumanConf(`hc_ef_cp1_signoff_${runTag}`, cp1Passed);
      await auditRepo.bindHumanConfirmationSignOff({
        implementation_project_id: efProjectId,
        audit_checkpoint_id: cp1Passed.audit_checkpoint_id,
        confirmation_record_id: `hc_ef_cp1_signoff_${runTag}`,
        expected_title_card_id: `tc_ef_${runTag}`,
        signed_off_at: NOW.toISOString(),
      });
      await assert.rejects(
        execRepo.startRealProviderExecution({
          ...baseStart,
          cp1_audit_fence: { preparation_id: efPrepId, require_cp1_data_vocab_audit: true },
        }),
        (err) =>
          err instanceof ExperimentFoundationExecutionV2ConstraintError
          && err.reasonCode === 'EXECUTION_SCOPE_DRIFT'
          && err.message.includes('E1 records differ from exact initial/retry subset'),
      );

      // 5. Concurrent CP-1 create serialization on shared preparation row lock
      const concurrentCp1Settled = await Promise.allSettled([
        auditRepo.createAuditCheckpointRecord(
          baseCheckpoint({
            audit_checkpoint_id: `cp1_ef_conc_blocker_${runTag}`,
            implementation_project_id: efProjectId,
            checkpoint_kind: 'data_vocab',
            validation_cycle_id: efCycleId,
            preparation_id: efPrepId,
            preparation_preview_hash: h('4'),
            preparation_source_hash: h('3'),
            machine_verdict: 'blocked',
            checks: [{ check_code: 'conc_blocker_code', status: 'failed', blocking: true, summary: 'Concurrent blocker' }],
            record_content_hash: h('9'),
          }),
        ),
        auditRepo.createAuditCheckpointRecord(
          baseCheckpoint({
            audit_checkpoint_id: `cp1_ef_conc_omitter_${runTag}`,
            implementation_project_id: efProjectId,
            checkpoint_kind: 'data_vocab',
            validation_cycle_id: efCycleId,
            preparation_id: efPrepId,
            preparation_preview_hash: h('4'),
            preparation_source_hash: h('3'),
            machine_verdict: 'passed',
            checks: [{ check_code: 'label_leakage_hygiene', status: 'passed', blocking: true, summary: 'omitted blocker' }],
            record_content_hash: h('8'),
          }),
          {
            assertBeforeInsert: (priorDesc) => {
              const hasUnresolvedConcBlocker = priorDesc.some((r) =>
                r.checks.some((c) => c.check_code === 'conc_blocker_code' && c.status === 'failed' && c.blocking),
              );
              if (hasUnresolvedConcBlocker) {
                throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Blocker must be rechecked', {
                  reason_code: 'CP1_UNRESOLVED_BLOCKER_RECHECK_REQUIRED',
                });
              }
            },
          },
        ),
      ]);
      assert.equal(concurrentCp1Settled[0].status, 'fulfilled');
      if (concurrentCp1Settled[1].status === 'rejected') {
        assert.ok(
          concurrentCp1Settled[1].reason instanceof AppError
            && concurrentCp1Settled[1].reason.statusCode === 409
            && concurrentCp1Settled[1].reason.details?.reason_code === 'CP1_UNRESOLVED_BLOCKER_RECHECK_REQUIRED',
          `Unexpected concurrent omitter error: ${String(concurrentCp1Settled[1].reason)}`,
        );
      }
      const latestAfterConcurrentCp1 = await auditRepo.findLatestCp1AuditForPreparation(efProjectId, efPrepId);
      assert.equal(latestAfterConcurrentCp1?.audit_checkpoint_id, `cp1_ef_conc_blocker_${runTag}`);
      assert.equal(latestAfterConcurrentCp1?.machine_verdict, 'blocked');

      // 6. Same-millisecond monotonic appendSequence drives latest selection even when
      //    lexical ID ordering disagrees (first ID 'cp_seq_zzz_...' > second ID 'cp_seq_aaa_...').
      const seqFirstId = `cp_seq_zzz_first_${runTag}`;
      const seqSecondId = `cp_seq_aaa_second_${runTag}`;
      assert.ok(seqFirstId > seqSecondId, 'First row ID must sort lexically after second row ID');
      const seqRow1 = (await auditRepo.createAuditCheckpointRecord(
        baseCheckpoint({
          audit_checkpoint_id: seqFirstId,
          implementation_project_id: projA,
          checkpoint_kind: 'data_vocab',
          validation_cycle_id: vcA,
          preparation_id: `prep_a_${runTag}`,
          primary_subject_digest: h('1'),
          business_idempotency_key: `bkey_seq_first_${runTag}`,
          checks: [{ check_code: 'label_leakage_hygiene', status: 'passed', blocking: true, summary: 'first pass' }],
          machine_verdict: 'passed',
          summary: 'first pass',
          record_content_hash: h('1'),
          created_at: '2026-12-06T07:00:00.000Z',
          updated_at: '2026-12-06T07:00:00.000Z',
        }),
      )).checkpoint;
      const seqRow2 = (await auditRepo.createAuditCheckpointRecord(
        baseCheckpoint({
          audit_checkpoint_id: seqSecondId,
          implementation_project_id: projA,
          checkpoint_kind: 'data_vocab',
          validation_cycle_id: vcA,
          preparation_id: `prep_a_${runTag}`,
          primary_subject_digest: h('1'),
          business_idempotency_key: `bkey_seq_second_${runTag}`,
          checks: [{ check_code: 'label_leakage_hygiene', status: 'failed', blocking: true, summary: 'second blocked' }],
          machine_verdict: 'blocked',
          summary: 'second blocked',
          record_content_hash: h('2'),
          created_at: '2026-12-06T07:00:00.000Z',
          updated_at: '2026-12-06T07:00:00.000Z',
        }),
      )).checkpoint;
      assert.ok(seqRow1.append_sequence !== undefined && seqRow2.append_sequence !== undefined);
      assert.ok(seqRow2.append_sequence > seqRow1.append_sequence);
      const latestAfterSameMs = await auditRepo.findLatestCp1AuditForPreparation(projA, `prep_a_${runTag}`);
      assert.equal(latestAfterSameMs?.audit_checkpoint_id, seqSecondId);

      // 7. Observed real PostgreSQL SQLSTATE 40001 (Prisma P2010) retry on BOTH repositories
      //    plus "40001" substring immunity on domain errors!
      const seqName = `t159_40001_attempts_${runTag}`;
      const fnName = `t159_inject_40001_${runTag}`;
      const trgName = `t159_trg_40001_${runTag}`;
      await prisma.$executeRawUnsafe(`CREATE SEQUENCE "${seqName}" START 1`);
      await prisma.$executeRawUnsafe(`
        CREATE FUNCTION "${fnName}"() RETURNS trigger AS $$
        DECLARE attempt_no bigint;
        BEGIN
          attempt_no := nextval('"${seqName}"');
          IF attempt_no = 1 THEN
            RAISE EXCEPTION 'Simulated PostgreSQL serialization failure on preparation row fence'
              USING ERRCODE = '40001';
          END IF;
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
      `);
      await prisma.$executeRawUnsafe(`
        CREATE TRIGGER "${trgName}"
        BEFORE UPDATE ON "PaperImplementationExperimentPreparationReceipt"
        FOR EACH ROW
        WHEN (OLD.id = '${efPrepId}')
        EXECUTE FUNCTION "${fnName}"()
      `);
      try {
        // 7a. Audit checkpoint create hits SQLSTATE 40001 on attempt 1, retries, and succeeds on attempt 2!
        const retriedCp = await auditRepo.createAuditCheckpointRecord(
          baseCheckpoint({
            audit_checkpoint_id: `cp1_ef_40001_race_${runTag}`,
            implementation_project_id: efProjectId,
            checkpoint_kind: 'data_vocab',
            validation_cycle_id: efCycleId,
            preparation_id: efPrepId,
            preparation_preview_hash: h('4'),
            preparation_source_hash: h('3'),
            machine_verdict: 'blocked',
            checks: [{ check_code: 'conc_blocker_code', status: 'failed', blocking: true, summary: '40001 observed retry' }],
            record_content_hash: h('7'),
          }),
        );
        assert.equal(retriedCp.replayed, false);
        const [{ last_value: cpAttempts }] = await prisma.$queryRawUnsafe<Array<{ last_value: bigint }>>(
          `SELECT last_value FROM "${seqName}"`,
        );
        assert.equal(Number(cpAttempts), 2, 'Expected observed 40001 retry (strictly 2 transaction attempts) on createAuditCheckpointRecord');

        // 7b. Reset sequence to 1 -> startRealProviderExecution hits SQLSTATE 40001 on attempt 1, retries,
        //     and surfaces CP1_DATA_VOCAB_AUDIT_BLOCKED (containing "40001" in audit_checkpoint_id!) on attempt 2
        //     WITHOUT triggering a spurious 3rd retry due to the "40001" substring!
        await prisma.$executeRawUnsafe(`ALTER SEQUENCE "${seqName}" RESTART WITH 1`);
        await assert.rejects(
          execRepo.startRealProviderExecution({
            ...baseStart,
            business_idempotency_key: `tx-cp1-40001-observed-${runTag}`,
          }),
          (err) =>
            err instanceof ExperimentFoundationExecutionV2ConstraintError
            && err.reasonCode === 'CP1_DATA_VOCAB_AUDIT_BLOCKED',
        );
        const [{ last_value: execAttempts }] = await prisma.$queryRawUnsafe<Array<{ last_value: bigint }>>(
          `SELECT last_value FROM "${seqName}"`,
        );
        assert.equal(
          Number(execAttempts),
          2,
          'Expected strictly 2 attempts: 1 real 40001 retry + immediate stop on CP1 domain error containing "40001" substring',
        );
      } finally {
        await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS "${trgName}" ON "PaperImplementationExperimentPreparationReceipt"`);
        await prisma.$executeRawUnsafe(`DROP FUNCTION IF EXISTS "${fnName}"()`);
        await prisma.$executeRawUnsafe(`DROP SEQUENCE IF EXISTS "${seqName}"`);
      }
    } finally {
      await prisma.$disconnect();
    }
  },
);
