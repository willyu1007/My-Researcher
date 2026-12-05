import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import type { Prisma, PrismaClient } from '@prisma/client';
import {
  CP4_MANUSCRIPT_COLD_READ_CHECK_TO_WRITING_LEAF,
  type AuditCheckpointRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-audit-checkpoint-contracts';
import type {
  ExperimentFoundationExecutionAuthorizationV2CommandResponse,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-authorization-v2-contracts';
import type {
  ValidationCycleAvailableActionsV2Response,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-closure-preparation-v2-contracts';
import type {
  ValidationCycleClosureV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-evidence-v2-contracts';
import type {
  ExperimentPreparationPreview,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import type {
  ValidationCycleExperimentLineageV2Response,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-lineage-v2-contracts';
import type {
  ClaimCandidate,
  ImplementationDossier,
  PaperImplementationWritingEntryPacket,
  ResultInterpretationPacket,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import {
  PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID,
  PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_REVIEW_ROLE_SLOT_IDS,
  PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
  PAPER_IMPLEMENTATION_DOSSIER_READINESS_REVIEW_ROLE_SLOT_IDS,
  type PaperImplementationP1RuntimeReviewRoleOutput,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import type {
  ClaimTracePacket,
  TraceGateResult,
  TraceManifest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-trace-contracts';
import type {
  ValidationCycle,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-validation-contracts';
import type {
  ScientificWritingDelivery,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-writing-delivery-contracts';
import {
  PAPER_WORKSPACE_TOTAL_LEAF_COUNT,
  type PaperWorkspaceProjection,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import {
  canonicalizeExperimentV2Json,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';

import { buildApp } from '../app.js';
import { getPrismaClient } from '../repositories/prisma/prisma-client.js';
import { PrismaExperimentFoundationExecutionAuthorizationV2Repository } from '../repositories/prisma/prisma-experiment-foundation-execution-authorization-v2-repository.js';
import { PrismaExperimentFoundationExecutionBundleV2Repository } from '../repositories/prisma/prisma-experiment-foundation-execution-bundle-v2-repository.js';
import { PrismaExperimentFoundationExecutionV2Repository } from '../repositories/prisma/prisma-experiment-foundation-execution-v2-repository.js';
import { PrismaExperimentFoundationScientificValidationV2Repository } from '../repositories/prisma/prisma-experiment-foundation-scientific-validation-v2-repository.js';
import { readPreparationContext } from '../repositories/prisma/prisma-experiment-preparation-repository.js';
import { toIntakeSnapshot } from '../repositories/prisma/prisma-paper-implementation-repository.js';
import { PrismaPaperImplementationValidationCycleClosureV2Repository } from '../repositories/prisma/prisma-paper-implementation-validation-cycle-closure-v2-repository.js';
import { ExperimentFoundationHfJobsTransportV1 } from './experiment-foundation-hf-jobs-transport-v1.js';
import { createHfJobsExecutionFixture } from './experiment-foundation-hf-jobs-v1-test-fixture.js';
import { ExperimentFoundationRealProviderCommandV2Worker } from './experiment-foundation-real-provider-command-v2-worker.js';
import type { ExperimentFoundationRealProviderIntakeV2ServiceOptions } from './experiment-foundation-real-provider-intake-v2-service.js';
import { ExperimentFoundationScientificSourcePreparationServiceV1 } from './experiment-foundation-scientific-source-v1-service.js';
import type { ExperimentV2IntegrationRelayService } from './experiment-v2-integration-relay-service.js';
import { BackendLlmGateway } from './llm-gateway.js';
import type { LiteratureContentProcessingSettingsService } from './literature-content-processing-settings-service.js';
import { sha256Text } from './literature-content-processing-utils.js';
import { readN7QueueNativeSource } from './n7-queue-receipt-snapshot.js';
import { computeExpectedCp1InputManifest } from './paper-implementation-audit-checkpoint-service.js';
import { hashImplementationIntakeSnapshot } from './paper-implementation-intake-bootstrap-service.js';
import type { PaperImplementationResultAnalysisRuntimeResult } from './paper-implementation-result-analysis-runtime-service.js';
import { hashPersistedClaimCandidateForP1Binding } from './paper-implementation-result-claim-dossier-service.js';
import { PaperImplementationScientificClosureContextService } from './paper-implementation-scientific-closure-context-service.js';
import { openVerifiedDisposablePostgresTestDatabase } from '../test-support/disposable-postgres-test-database.js';
import { HfJobsHttpFake } from '../test-support/experiment-foundation-hf-jobs-http-fake.js';
import {
  diagnosticPreparationIntent,
  preparationIntent,
} from '../test-support/experiment-preparation-fixture.js';
import { scientificInterpretationFixture } from '../test-support/scientific-interpretation-fixture.js';
import { n7QuestionReviewV2Fixture } from './test-fixtures/n7-question-review-v2.fixture.js';

const ENABLED = process.env.PAPER_IMPLEMENTATION_T159_HARDENED_FLOW_RELATIONAL_PRISMA === '1';
const SKIP_REASON =
  'set PAPER_IMPLEMENTATION_T159_HARDENED_FLOW_RELATIONAL_PRISMA=1 with EXPERIMENT_V2_TEST_DATABASE_URL and randomized disposable PostgreSQL variables';

const scientificTestProfileResolver: ExperimentFoundationRealProviderIntakeV2ServiceOptions['profileResolver'] = async (
  prerequisite,
  auth,
) => ({
  ...createHfJobsExecutionFixture().profile,
  namespace: auth.provider_namespace,
  flavor: prerequisite.cells[0]!.task_spec.resource_snapshot.execution_flavor!,
  timeout_seconds: prerequisite.cells[0]!.task_spec.retry_snapshot.timeout_seconds,
});

function sha(ch: string): string {
  return `sha256:${ch.repeat(64)}`;
}

type HttpResponse = {
  statusCode: number;
  body: string;
  json<T>(): T;
};

type HttpClient = (
  method: 'GET' | 'POST',
  urlPath: string,
  payload?: object,
) => Promise<HttpResponse>;

type AppWithRelay = ReturnType<typeof buildApp> & {
  experimentV2IntegrationRelayService: ExperimentV2IntegrationRelayService;
};

async function seedProjectWithN7AndMotive(
  prisma: PrismaClient,
  workspaceRoot: string,
  suffix: string,
  assertionId: string,
) {
  const now = new Date('2026-12-06T07:00:00.000Z');
  const projectId = `t159_proj_${suffix}`;
  const motiveId = `motive_${suffix}`;
  const versionId = `cmv_${suffix}`;
  const boardId = `board_${suffix}`;
  const wsDir = path.join(workspaceRoot, `ws-${suffix}`);
  await fs.mkdir(wsDir, { recursive: true });

  const f = n7QuestionReviewV2Fixture('action_review_required', { pendingActionObligations: false });
  const titleCardId = f.intake.titleCardId;
  const inputId = `${f.checkpoint.id}.input`;
  const checkpointId = f.checkpoint.id;
  const decisionId = f.decision.id;
  const promotionId = f.intake.promotionInputSnapshotId;
  const intakeId = `${projectId}.intake`;

  await prisma.paperImplementationProject.create({
    data: {
      id: projectId,
      intakeSnapshotId: intakeId,
      titleCardId,
      paperProjectBridgeId: projectId,
      bridgePayloadHash: sha('a'),
      lifecycleStatus: 'active',
      freshnessStatus: 'fresh',
      sourceStatus: 'active',
      versionNumber: 1,
      createdBy: 't159-replay',
      createdAt: now,
      updatedAt: now,
    },
  });

  await prisma.topicSelectionInputSnapshot.upsert({
    where: { id: inputId },
    update: {},
    create: {
      id: inputId,
      titleCardId,
      targetRefType: f.ref.ref_type,
      targetRefId: f.ref.ref_id,
      snapshotHash: f.checkpoint.packetHash,
      payload: f.frozen.payload,
      createdBy: 't159-replay',
      createdAt: now,
    },
  });
  await prisma.topicSelectionResearchCheckpoint.upsert({
    where: { id: checkpointId },
    update: {},
    create: {
      ...f.checkpoint,
      checkpointKey: checkpointId,
      inputSnapshotId: inputId,
      contractVersion: 'v1',
      createdAt: now,
      updatedAt: now,
      decidedAt: now,
    },
  });
  await prisma.topicSelectionResearchCheckpointDecision.upsert({
    where: { id: decisionId },
    update: {},
    create: {
      ...f.decision,
      researchCheckpointId: checkpointId,
      reviewPayload: f.decision.reviewPayload as unknown as Prisma.InputJsonValue,
      decisionKey: decisionId,
      humanConfirmedDecisionId: `${decisionId}.human`,
      decisionKind: 'topic_question_confirmation',
      rationale: 'Controlled current-source N7 fixture for T-159 hardened flow.',
      createdAt: now,
    },
  });
  const { riskFindingRefs: _risks, artifactRefs: _artifacts, ...promotion } = f.promotion;
  await prisma.topicSelectionPromotionInputSnapshot.upsert({
    where: { id: promotionId },
    update: {},
    create: {
      ...promotion,
      id: promotionId,
      checkDetails: promotion.checkDetails as unknown as Prisma.InputJsonValue,
      v1bToV1cInputBundleId: `bundle-${suffix}`,
      createdBy: 't159-replay',
      createdAt: now,
    },
  });

  const { targetPaperProjectRef: _target, ...intakeBase } = {
    ...f.intake,
    id: intakeId,
    titleCardId,
    promotionInputSnapshotId: promotionId,
    implementationProjectId: projectId,
    paperProjectBridgeId: projectId,
    paperProjectBridgeRef: { ref_type: 'paper_project_bridge', ref_id: projectId },
    earlyCheckObligations: [],
  };
  const intakeRow = { ...intakeBase, targetPaperProjectRef: null };
  await prisma.paperImplementationIntakeSnapshot.create({
    data: {
      ...intakeBase,
      intakeSnapshotHash: hashImplementationIntakeSnapshot(toIntakeSnapshot(intakeRow)),
    },
  });
  await prisma.paperImplementationProject.update({
    where: { id: projectId },
    data: {
      intakeSnapshotId: intakeId,
      titleCardId,
      bridgePayloadHash: intakeBase.bridgePayloadHash,
    },
  });

  // Seed CoreMotiveSet + CoreMotiveVersion + Board + TraceManifests so HTTP validation-cycle draft creation works end-to-end.
  await prisma.paperImplementationCoreMotiveSet.create({
    data: {
      id: `${projectId}.motives`,
      implementationProjectId: projectId,
      activeMotiveIds: [motiveId],
      primaryMotiveIds: [motiveId],
      activeMotiveCount: 1,
      maxActiveMotives: 3,
      maxPrimaryMotives: 1,
      maxParallelRoutes: 2,
      createdAt: now,
      updatedAt: now,
    },
  });
  const emptyTraceLineage = {
    literature: { literature_evidence_refs: [], source_locator_refs: [], citation_candidate_refs: [] },
    experiment: {
      experiment_plan_refs: [],
      work_order_refs: [],
      run_refs: [],
      run_evidence_refs: [],
      result_packet_refs: [],
      metric_refs: [],
    },
    artifact: {
      dataset_refs: [],
      baseline_refs: [],
      code_version_refs: [],
      model_checkpoint_refs: [],
      config_refs: [],
      log_artifact_refs: [],
    },
    decision: {
      validation_cycle_refs: [],
      motive_evolution_decision_refs: [],
      gate_result_refs: [],
      human_decision_refs: [],
      accepted_risk_refs: [],
    },
    internal_interpretation: {
      result_interpretation_refs: [],
      llm_rationale_refs: [],
      board_summary_refs: [],
      non_citable_refs: [],
    },
  };
  const emptyIntegrity = {
    missing_refs: [],
    broken_refs: [],
    stale_refs: [],
    invalidated_refs: [],
    non_citable_refs: [],
    partial_refs: [],
  };
  await prisma.paperImplementationTraceManifest.create({
    data: {
      id: `tm_cmv_${suffix}`,
      implementationProjectId: projectId,
      targetRefType: 'core_motive_version',
      targetRefId: versionId,
      targetRef: { ref_type: 'core_motive_version', ref_id: versionId, title_card_id: titleCardId },
      literatureLineage: emptyTraceLineage.literature,
      experimentLineage: emptyTraceLineage.experiment,
      artifactLineage: emptyTraceLineage.artifact,
      decisionLineage: emptyTraceLineage.decision,
      internalInterpretationLineage: emptyTraceLineage.internal_interpretation,
      integrity: emptyIntegrity,
      traceStatus: 'complete',
      brokenRefCount: 0,
      staleRefCount: 0,
      missingRefCount: 0,
      nonCitableRefCount: 0,
      tracePolicyVersionId: 'trace_policy_v1',
      createdBy: 't159-replay',
      createdAt: now,
    },
  });
  await prisma.paperImplementationTraceManifest.create({
    data: {
      id: `tm_board_${suffix}`,
      implementationProjectId: projectId,
      targetRefType: 'motive_evidence_board_version',
      targetRefId: boardId,
      targetRef: { ref_type: 'motive_evidence_board_version', ref_id: boardId, title_card_id: titleCardId },
      literatureLineage: emptyTraceLineage.literature,
      experimentLineage: emptyTraceLineage.experiment,
      artifactLineage: emptyTraceLineage.artifact,
      decisionLineage: emptyTraceLineage.decision,
      internalInterpretationLineage: emptyTraceLineage.internal_interpretation,
      integrity: emptyIntegrity,
      traceStatus: 'complete',
      brokenRefCount: 0,
      staleRefCount: 0,
      missingRefCount: 0,
      nonCitableRefCount: 0,
      tracePolicyVersionId: 'trace_policy_v1',
      createdBy: 't159-replay',
      createdAt: now,
    },
  });
  await prisma.paperImplementationCoreMotiveIdentity.create({
    data: {
      id: motiveId,
      implementationProjectId: projectId,
      currentVersionId: versionId,
      origin: { origin_type: 'initial_decomposition' },
      portfolioRole: 'primary',
      roleSince: now,
      lifecycleStatus: 'active',
      lineage: { parent_motive_ids: [], merged_from_motive_ids: [] },
      control: { freeze_status: 'open' },
      policyVersionId: 'policy_v1',
      createdBy: 't159-replay',
      createdAt: now,
      updatedAt: now,
    },
  });
  await prisma.paperImplementationCoreMotiveVersion.create({
    data: {
      id: versionId,
      implementationProjectId: projectId,
      motiveId,
      versionNumber: 1,
      versionStatus: 'admitted',
      versionOrigin: { origin_type: 'initial_decomposition' },
      motiveContract: {
        title: 'Bounded LoRA Order-Preservation Motive',
        motive_statement: 'Fixed-subset adaptation changes exact-match accuracy.',
      },
      scopeContract: {
        target_claim_boundaries: ['Registered fixed subset only'],
        key_assumptions: ['Pinned dataset split'],
      },
      boundaryToUpstream: { title_card_id: titleCardId },
      falsificationContract: {
        falsification_conditions: ['Lower accuracy than zero-shot base'],
      },
      claimBoundary: { forbidden_overclaims: ['Generalization beyond pinned subset'] },
      routeInterface: {},
      traceManifestId: `tm_cmv_${suffix}`,
      traceManifestRef: { ref_type: 'trace_manifest', ref_id: `tm_cmv_${suffix}`, title_card_id: titleCardId },
      hypothesisOnly: false,
      policyVersionId: 'policy_v1',
      createdBy: 't159-replay',
      createdAt: now,
      admittedAt: now,
    },
  });
  await prisma.paperImplementationMotiveEvidenceBoardVersion.create({
    data: {
      id: boardId,
      implementationProjectId: projectId,
      motiveId,
      coreMotiveVersionId: versionId,
      assertionRefs: [{ ref_type: 'motive_assertion', ref_id: assertionId, title_card_id: titleCardId }],
      evidenceBindingRefs: [],
      boardSummary: {
        summary: 'Evidence board for T-159 two-cycle replay.',
        readiness_notes: ['Ready for bounded validation cycle'],
      },
      readinessStatus: 'ready_for_validation',
      blockerStatus: 'clear',
      freshnessStatus: 'fresh',
      supportState: 'preliminary',
      challengeStatus: 'none',
      acceptedRiskRefs: [],
      traceManifestId: `tm_board_${suffix}`,
      traceManifestRef: { ref_type: 'trace_manifest', ref_id: `tm_board_${suffix}`, title_card_id: titleCardId },
      createdBy: 't159-replay',
      createdAt: now,
    },
  });
  await prisma.paperImplementationCoreMotiveVersionState.create({
    data: {
      id: `mvs_${suffix}`,
      implementationProjectId: projectId,
      motiveId,
      coreMotiveVersionId: versionId,
      reviewStatus: 'admitted',
      freshnessStatus: 'fresh',
      maturityLevel: 'validated_route',
      boardReadinessStatus: 'ready_for_validation',
      evidenceStatus: 'preliminary',
      feasibilityStatus: 'feasible',
      resultStatus: 'not_started',
      currentBoardVersionId: boardId,
      latestValidationCycleId: null,
      latestEvolutionDecisionId: null,
      blockerRefs: [],
      acceptedRiskRefs: [],
      updatedAt: now,
    },
  });
  await prisma.paperImplementationMotiveAssertion.create({
    data: {
      id: assertionId,
      implementationProjectId: projectId,
      motiveId,
      coreMotiveVersionId: versionId,
      assertionType: 'mechanism',
      assertionText: 'On the pinned AG News subset, bounded LoRA adaptation shifts exact-match accuracy.',
      importanceRole: 'central',
      mustHoldForMotiveToContinue: true,
      minimumSupportLevel: 'preliminary',
      status: 'active',
      createdBy: 't159-replay',
      createdAt: now,
    },
  });

  const workspaceId = `pw_t159_${suffix}`;
  await prisma.paperWorkspace.create({
    data: {
      id: workspaceId,
      displayTitle: `T-159 Hardened Flow (${suffix})`,
      workspaceDir: wsDir,
      shelfStatus: 'active',
      lineageKind: 'topic_selection_bridge',
      titleCardId,
      implementationProjectId: projectId,
      createdAt: now,
      updatedAt: now,
    },
  });

  return {
    projectId,
    titleCardId,
    workspaceId,
    motiveId,
    versionId,
    boardId,
    assertionId,
  };
}

function makeCycleDraftBody(input: {
  validationCycleId: string;
  titleCardId: string;
  versionId: string;
  boardId: string;
  assertionId: string;
  supersedesCycleId?: string | null;
}) {
  const ref = (refType: string, refId: string, versionId: string | null = null): TopicSelectionFunctionalRef => ({
    ref_type: refType,
    ref_id: refId,
    title_card_id: input.titleCardId,
    version_id: versionId,
  });
  return {
    validation_cycle_id: input.validationCycleId,
    ...(input.supersedesCycleId ? { supersedes_cycle_id: input.supersedesCycleId } : {}),
    target: {
      target_type: 'core_motive_version' as const,
      target_id: input.versionId,
      target_version_id: '1',
    },
    trigger: {
      trigger_type: 'board_gap' as const,
      trigger_refs: [ref('motive_evidence_board_version', input.boardId)],
    },
    cycle_type: 'route_feasibility' as const,
    validation_frame: {
      validation_question: 'Does bounded LoRA adaptation improve exact-match accuracy on the pinned AG News test subset?',
      assumptions_under_test: ['Pinned AG News subset only.'],
      assertions_under_test: [ref('motive_assertion', input.assertionId, input.versionId)],
      decision_if_pass: 'Proceed to strong claim review.',
      decision_if_fail: 'Record negative result under explicit Human review.',
      decision_if_inconclusive: 'Retain uncertainty.',
      expected_information_gain: 'medium' as const,
      why_this_cycle_now: 'Exercise T-159 hardened CP-1 through CP-4 flow.',
    },
    context: {
      included_refs: {
        motive_version_refs: [ref('core_motive_version', input.versionId, '1')],
        board_version_refs: [ref('motive_evidence_board_version', input.boardId)],
        evidence_refs: [ref('literature_evidence_unit', 'lit_t159_seed')],
        route_refs: [],
        work_order_refs: [],
        result_packet_refs: [],
        experiment_plan_light_refs: [],
      },
      excluded_context_notes: [],
    },
    criteria: {
      pass_conditions: ['LoRA beats zero-shot base on the pinned subset.'],
      fail_conditions: ['LoRA does not improve on the pinned subset.'],
      inconclusive_conditions: ['Difference falls inside measurement tolerance.'],
      stop_conditions: ['Stop on CP-1 data/vocab blocking failure.'],
      minimum_artifacts_required: ['Pinned AG News manifest + scientific validation report.'],
    },
    budget: {
      budget_id: `budget_${input.validationCycleId}`,
      max_runtime: 'PT4H',
      max_compute: 'cpu-basic',
      max_human_review_count: 2,
      retry_budget: 0,
    },
  };
}

test(
  'T-159 Phase 4: isolated two-cycle CP-1 -> CP-4 hardened replay verifies all 11 PI-GAP repairs end-to-end on real Prisma + buildApp HTTP',
  { skip: SKIP_REASON ? (ENABLED ? false : SKIP_REASON) : false, timeout: 180_000 },
  async () => {
    const { prisma } = await openVerifiedDisposablePostgresTestDatabase(process.env, 'd19');
    const workspaceRoot = await fs.mkdtemp(path.join(os.tmpdir(), 't159-hardened-flow-'));
    const strategyKeys = [
      'TITLE_CARD_REPOSITORY',
      'RESEARCH_LIFECYCLE_REPOSITORY',
      'APPLICATION_SETTINGS_REPOSITORY',
      'AUTO_PULL_REPOSITORY',
      'EXPERIMENT_FOUNDATION_REPOSITORY',
      'PAPER_IMPLEMENTATION_REPOSITORY',
      'PAPER_WORKSPACE_REPOSITORY',
    ] as const;
    const savedStrategies = strategyKeys.map((key) => process.env[key]);
    for (const key of strategyKeys) process.env[key] = 'prisma';

    let app: ReturnType<typeof buildApp> | undefined;
    try {
      let currentInterpretationOutput: ReturnType<typeof scientificInterpretationFixture>['output'] | null = null;
      let resultAnalysisSends = 0;
      let p1Sends = 0;
      let p1RoleQueue: PaperImplementationP1RuntimeReviewRoleOutput[] = [];

      const toP1WireOutput = (roleOut: PaperImplementationP1RuntimeReviewRoleOutput) => {
        const { scenario_outputs: _ignored, claim_proposal, ...rest } = roleOut;
        return {
          ...rest,
          claim_proposal: claim_proposal
            ? {
                ...claim_proposal,
                n7_deferred_mapping_json: null,
                scope_change: null,
                evidence_use: null,
                scope_extension_evidence_refs: null,
              }
            : null,
          scenario_output_jsons: [],
        };
      };

      const nextP1WireOutput = () => {
        const nextQueued = p1RoleQueue.shift();
        assert.ok(nextQueued, 'No P1 role output queued for provider_llm call');
        return toP1WireOutput(nextQueued);
      };

      app = buildApp({
        backgroundWorkEnabled: false,
        runtimeDir: path.join(workspaceRoot, 'runtime'),
        paperImplementationExperimentContinuityEnabled: () => true,
        paperImplementationExperimentV2AdmissionEnabled: () => true,
        experimentFoundationV2AssetAuthoringEnabled: () => true,
        paperImplementationExperimentV2CutoverCommitted: () => true,
        paperImplementationValidationCycleClosureV2Enabled: () => true,
        experimentFoundationV2ScientificValidationEnabled: () => true,
        experimentFoundationV2RealProviderIntakeEnabled: () => true,
        experimentFoundationV2RealProviderControlDrainEnabled: () => true,
        experimentFoundationV2ExecutionAuthorizationEnabled: () => true,
        experimentFoundationV2WorkflowSimulationEnabled: () => true,
        experimentFoundationV2HfJobsIdentityResolver: async () => ({ name: 'owner' }),
        experimentFoundationV2HfJobsPriceSource: async () => 167,
        experimentFoundationV2RealProviderProfileResolver: scientificTestProfileResolver,
        paperImplementationResultAnalysisLlmGateway: new BackendLlmGateway({
          settingsService: {
            resolveOpenAIProviderApiKey: async () => 'sk_TEST_ONLY',
          } as unknown as LiteratureContentProcessingSettingsService,
          fetchImpl: async () => {
            resultAnalysisSends += 1;
            assert.ok(currentInterpretationOutput, 'Interpretation output must be configured before explicit run');
            return Response.json({
              output_text: JSON.stringify(currentInterpretationOutput),
              usage: { input_tokens: 15, output_tokens: 25, total_tokens: 40 },
            });
          },
        }),
        paperImplementationP1RuntimeReviewLlmGateway: new BackendLlmGateway({
          settingsService: {
            resolveOpenAIProviderApiKey: async () => 'sk_TEST_ONLY',
          } as unknown as LiteratureContentProcessingSettingsService,
          fetchImpl: async () => {
            p1Sends += 1;
            return Response.json({
              output_text: JSON.stringify(nextP1WireOutput()),
              usage: { input_tokens: 20, output_tokens: 30, total_tokens: 50 },
            });
          },
        }),
      });

      const origin = await app.listen({ port: 0, host: '127.0.0.1' });
      assert.equal(app.hasDecorator('experimentV2IntegrationRelayService'), true);
      const drainAppRelay = async () => {
        const relay = (app as AppWithRelay).experimentV2IntegrationRelayService;
        const drained = await relay.drainUntilIdle();
        assert.equal(drained.failures.length, 0, `App relay drain failed: ${JSON.stringify(drained.failures)}`);
      };
      const futureAuthExpiry = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const http: HttpClient = async (method, urlPath, payload) => {
        const res = await fetch(`${origin}${urlPath}`, {
          method,
          ...(payload
            ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }
            : {}),
        });
        const body = await res.text();
        return {
          statusCode: res.status,
          body,
          json: <T>() => JSON.parse(body) as T,
        };
      };
      const post = async <T>(urlPath: string, payload: object, expectedStatus = 201): Promise<T> => {
        const res = await http('POST', urlPath, payload);
        assert.equal(res.statusCode, expectedStatus, `POST ${urlPath} failed (${res.statusCode}): ${res.body.slice(0, 1200)}`);
        return res.json<T>();
      };
      const get = async <T>(urlPath: string, expectedStatus = 200): Promise<T> => {
        const res = await http('GET', urlPath);
        assert.equal(res.statusCode, expectedStatus, `GET ${urlPath} failed (${res.statusCode}): ${res.body.slice(0, 1200)}`);
        return res.json<T>();
      };

      const suffix = randomUUID().slice(0, 8);
      const assertionId = `assertion_${suffix}`;
      const seeded = await seedProjectWithN7AndMotive(prisma, workspaceRoot, suffix, assertionId);
      const { projectId, titleCardId, workspaceId, versionId, boardId } = seeded;
      const base = `/paper-implementation/projects/${projectId}`;

      const makeRef = (refType: string, refId: string, versionIdVal: string | null = null): TopicSelectionFunctionalRef => ({
        ref_type: refType,
        ref_id: refId,
        title_card_id: titleCardId,
        version_id: versionIdVal,
      });

      // -----------------------------------------------------------------------
      // 1. PI-GAP-03: Zero-USD local_process execution authorization projection
      //    (verify on an isolated local workspace before paid HF auth on main project)
      // -----------------------------------------------------------------------
      const localNow = new Date('2026-12-06T07:00:00.000Z');
      const localProjId = `t159_loc_proj_${suffix}`;
      const localWsId = `pw_t159_loc_${suffix}`;
      const localWsDir = path.join(workspaceRoot, `ws-loc-${suffix}`);
      await fs.mkdir(localWsDir, { recursive: true });
      await prisma.paperImplementationProject.create({
        data: {
          id: localProjId,
          intakeSnapshotId: `${localProjId}.intake`,
          titleCardId: `tc_loc_${suffix}`,
          paperProjectBridgeId: localProjId,
          bridgePayloadHash: sha('a'),
          lifecycleStatus: 'active',
          freshnessStatus: 'fresh',
          sourceStatus: 'active',
          versionNumber: 1,
          createdBy: 't159-replay',
          createdAt: localNow,
          updatedAt: localNow,
        },
      });
      await prisma.paperWorkspace.create({
        data: {
          id: localWsId,
          displayTitle: `T-159 Zero-USD Local (${suffix})`,
          workspaceDir: localWsDir,
          shelfStatus: 'active',
          lineageKind: 'topic_selection_bridge',
          titleCardId: `tc_loc_${suffix}`,
          implementationProjectId: localProjId,
          createdAt: localNow,
          updatedAt: localNow,
        },
      });
      const localAuthCreated = await post<ExperimentFoundationExecutionAuthorizationV2CommandResponse>(
        '/experiment-foundation/v2/execution-authorizations',
        {
          business_idempotency_key: `local-zero-usd:${localProjId}`,
          implementation_project_id: localProjId,
          provider: 'local_process',
          provider_namespace: 'local-workstation',
          spend_ceiling_micro_usd: 0,
          allowed_flavors: ['local-cpu'],
          max_concurrency: 2,
          max_timeout_seconds: 3600,
          expires_at: futureAuthExpiry,
        },
      );
      const localWsProj = await get<{ projection: PaperWorkspaceProjection }>(`/paper-workspaces/${localWsId}`);
      const localAuthState = localWsProj.projection.experiment?.authorization_state;
      assert.ok(localAuthState, 'Local workspace projection must expose authorization_state');
      assert.equal(
        localAuthState.flow_state,
        'single_usable_pending_identity',
        `PI-GAP-03: zero-USD local_process must project single_usable_pending_identity (${JSON.stringify(localAuthState)})`,
      );
      assert.equal(localAuthState.active_count, 1);
      assert.equal(localAuthState.active_authorizations.length, 1);
      const projectedLocalAuth = localAuthState.active_authorizations[0]!;
      assert.equal(projectedLocalAuth.authorization_id, localAuthCreated.authorization.authorization_id);
      assert.equal(projectedLocalAuth.provider, 'local_process');
      assert.equal(projectedLocalAuth.spend_ceiling_micro_usd, 0);
      assert.deepEqual(
        projectedLocalAuth.static_issues,
        [],
        'PI-GAP-03: zero-USD local_process must not emit SPEND_CEILING_PERMANENTLY_EXHAUSTED or other static issues',
      );

      // -----------------------------------------------------------------------
      // 2. Cycle 1 setup + PI-GAP-07 (Asset family-key collision)
      // -----------------------------------------------------------------------
      const admitCycle = async (cycleId: string) => {
        const tm = await post<TraceManifest>(`${base}/trace-manifests`, {
          target_ref: { ref_type: 'validation_cycle', ref_id: cycleId },
          lineage: {
            literature: { literature_evidence_refs: [{ ref_type: 'literature_evidence', ref_id: 'lit_t159_seed' }], source_locator_refs: [], citation_candidate_refs: [] },
            experiment: { experiment_plan_refs: [], work_order_refs: [], run_refs: [], run_evidence_refs: [], result_packet_refs: [], metric_refs: [] },
            artifact: { dataset_refs: [], baseline_refs: [], code_version_refs: [], model_checkpoint_refs: [], config_refs: [], log_artifact_refs: [] },
            decision: { validation_cycle_refs: [makeRef('validation_cycle', cycleId)], motive_evolution_decision_refs: [], gate_result_refs: [], human_decision_refs: [], accepted_risk_refs: [] },
            internal_interpretation: { result_interpretation_refs: [], llm_rationale_refs: [], board_summary_refs: [], non_citable_refs: [] },
          },
        });
        const gate = await post<TraceGateResult>(`${base}/trace-gates/evaluate`, { trace_manifest_id: tm.trace_manifest_id }, 200);
        await post(`${base}/validation-cycles/${cycleId}/admit`, {
          trace_manifest_id: tm.trace_manifest_id,
          gate_result_id: gate.gate_result_id,
          confirmation_level: 'human_confirmed',
          confirmed_by: 'human',
        }, 200);
      };

      const cycle1Id = `vc_c1_${suffix}`;
      const cycle1Draft = await post<ValidationCycle>(
        `${base}/validation-cycles/drafts`,
        makeCycleDraftBody({
          validationCycleId: cycle1Id,
          titleCardId,
          versionId,
          boardId,
          assertionId,
        }),
      );
      assert.equal(cycle1Draft.validation_cycle_id, cycle1Id);
      await admitCycle(cycle1Id);

      // Seed a colliding DataPolicy sharing family key `ef-diagnostic-fixture` under a different logical_id
      await post('/experiment-foundation/v2/assets/DataPolicy/drafts', {
        logical_id: `foreign-diag-policy-${suffix}`,
        draft_content: {
          schema_version: 'v1',
          policy_key: 'ef-diagnostic-fixture',
          display_name: 'Foreign conflicting policy',
          license_expression: 'LicenseRef-Foreign',
          access_level: 'private',
          source_terms_uri: 'urn:foreign:diag:v1',
          redistribution_allowed: false,
          commercial_use_allowed: false,
          use_constraints: ['Collision fixture only'],
        },
      });
      const diagIntent = diagnosticPreparationIntent();
      diagIntent.assertion_refs[0] = makeRef('motive_assertion', assertionId, versionId);
      diagIntent.branch_key = 'diag-collision';
      const diagPreview = await post<ExperimentPreparationPreview>(
        `${base}/validation-cycles/${cycle1Id}/experiment-preparations/preview`,
        diagIntent,
        200,
      );
      const diagConf = await post<{ confirmation_record_id: string }>(`${base}/human-confirmations`, {
        confirmation_scope: 'work_order_admission',
        target_refs: [
          { ref_type: 'validation_cycle', ref_id: cycle1Id },
          { ref_type: 'experiment_preparation_preview', ref_id: diagPreview.preview_hash },
        ],
        reviewed_sources: [
          { source_ref: { ref_type: 'experiment_preparation_preview', ref_id: diagPreview.preview_hash }, source_hash: diagPreview.preview_hash },
          { source_ref: { ref_type: 'experiment_preparation_source', ref_id: cycle1Id }, source_hash: diagPreview.source_hash },
        ],
        rationale: 'Trigger PI-GAP-07 permanent family-key conflict check.',
        confirmed_by_actor_type: 'human',
        confirmed_by_actor_id: 'researcher_t159',
      });
      const collisionResp = await post<{
        blocker: {
          code: string;
          retryable: boolean;
          details?: {
            asset_type?: string;
            family_key?: string;
            existing_logical_id?: string;
          };
        } | null;
      }>(`${base}/validation-cycles/${cycle1Id}/experiment-preparations`, {
        intent: diagIntent,
        expected_preview_hash: diagPreview.preview_hash,
        confirmation_record_id: diagConf.confirmation_record_id,
        business_idempotency_key: `diag-collision-${suffix}`,
      });
      assert.equal(collisionResp.blocker?.code, 'PREPARATION_ASSET_FAMILY_KEY_CONFLICT');
      assert.equal(collisionResp.blocker?.retryable, false);
      assert.equal(collisionResp.blocker?.details?.asset_type, 'DataPolicy');
      assert.equal(collisionResp.blocker?.details?.family_key, 'ef-diagnostic-fixture');
      assert.equal(collisionResp.blocker?.details?.existing_logical_id, `foreign-diag-policy-${suffix}`);

      // -----------------------------------------------------------------------
      // 3. Cycle 1 two-branch admission + PI-GAP-05 branch retirement & last-branch fence
      // -----------------------------------------------------------------------
      const prepareAndAdmitBranch = async (
        cycleId: string,
        branchKey: string,
        bkey: string,
      ) => {
        const intent = preparationIntent();
        intent.assertion_refs[0] = makeRef('motive_assertion', assertionId, versionId);
        intent.branch_key = branchKey;
        const preview = await post<ExperimentPreparationPreview>(
          `${base}/validation-cycles/${cycleId}/experiment-preparations/preview`,
          intent,
          200,
        );
        const conf = await post<{ confirmation_record_id: string }>(`${base}/human-confirmations`, {
          confirmation_scope: 'work_order_admission',
          target_refs: [
            { ref_type: 'validation_cycle', ref_id: cycleId },
            { ref_type: 'experiment_preparation_preview', ref_id: preview.preview_hash },
          ],
          reviewed_sources: [
            { source_ref: { ref_type: 'experiment_preparation_preview', ref_id: preview.preview_hash }, source_hash: preview.preview_hash },
            { source_ref: { ref_type: 'experiment_preparation_source', ref_id: cycleId }, source_hash: preview.source_hash },
          ],
          rationale: `Human reviewed preparation for ${cycleId}/${branchKey}.`,
          confirmed_by_actor_type: 'human',
          confirmed_by_actor_id: 'researcher_t159',
        });
        const accepted = await post<{
          blocker: unknown;
          preparation: {
            preparation_id: string;
            completed_branch_id: string | null;
            completed_revision_id: string | null;
          };
        }>(`${base}/validation-cycles/${cycleId}/experiment-preparations`, {
          intent,
          expected_preview_hash: preview.preview_hash,
          confirmation_record_id: conf.confirmation_record_id,
          business_idempotency_key: bkey,
        });
        assert.equal(accepted.blocker, null, `Preparation failed: ${JSON.stringify(accepted)}`);
        assert.ok(accepted.preparation.completed_branch_id);
        assert.ok(accepted.preparation.completed_revision_id);
        return {
          intent,
          preview,
          preparationId: accepted.preparation.preparation_id,
          branchId: accepted.preparation.completed_branch_id,
          revisionId: accepted.preparation.completed_revision_id,
        };
      };

      const c1Main = await prepareAndAdmitBranch(cycle1Id, 'main', `prep-c1-main-${suffix}`);
      const c1Explore = await prepareAndAdmitBranch(cycle1Id, 'exploratory-fail', `prep-c1-explore-${suffix}`);
      await drainAppRelay();

      // Retire the exploratory branch -> succeeds, remains in read-only history, leaves 1 active branch.
      const exploreBranchDb = await prisma.paperImplementationExperimentWorkOrderBranchV2.findUniqueOrThrow({
        where: { id: c1Explore.branchId },
      });
      const mainBranchDb = await prisma.paperImplementationExperimentWorkOrderBranchV2.findUniqueOrThrow({
        where: { id: c1Main.branchId },
      });

      const retiredResp = await post<{
        branch: { branch_id: string; retired_at: string | null; retired_reason: string | null };
      }>(
        `${base}/validation-cycles/${cycle1Id}/workorder-branches/${c1Explore.branchId}/retire`,
        {
          expected_branch_state_version: exploreBranchDb.stateVersion,
          reason: 'Exploratory prototype branch retired before formal run.',
          actor_type: 'human',
          actor_id: 'researcher_t159',
        },
        200,
      );
      assert.ok(retiredResp.branch.retired_at);

      // Retiring the sole remaining active branch must fail atomically with 409 CANNOT_RETIRE_LAST_ADMITTED_BRANCH.
      const lastBranchRetire = await http(
        'POST',
        `${base}/validation-cycles/${cycle1Id}/workorder-branches/${c1Main.branchId}/retire`,
        {
          expected_branch_state_version: mainBranchDb.stateVersion,
          reason: 'Should fail on sole remaining active branch.',
          actor_type: 'human',
          actor_id: 'researcher_t159',
        },
      );
      assert.equal(lastBranchRetire.statusCode, 409);
      assert.ok(lastBranchRetire.body.includes('CANNOT_RETIRE_LAST_ADMITTED_BRANCH'), lastBranchRetire.body);

      const lineageAfterRetire = await get<ValidationCycleExperimentLineageV2Response>(
        `${base}/validation-cycles/${cycle1Id}/experiment-lineage`,
      );
      const retiredHistory = lineageAfterRetire.branches.find((b) => b.branch_id === c1Explore.branchId)!;
      assert.ok(retiredHistory.retired_at, 'Retired branch stays visible in read-only lineage history');

      // -----------------------------------------------------------------------
      // 4. PI-GAP-08 (Safe queue preview) + PI-GAP-04 (CP-1 blocked/unsigned/signed-off guard)
      //    + PI-GAP-08 (Simulation endpoint guidance)
      // -----------------------------------------------------------------------
      const run1Row = await prisma.experimentFoundationRunV2.findFirstOrThrow({
        where: { externalPiWorkOrderRevisionId: c1Main.revisionId },
      });
      await post('/experiment-foundation/v2/execution-authorizations', {
        business_idempotency_key: `hf-auth:${projectId}`,
        implementation_project_id: projectId,
        provider_namespace: 'owner',
        spend_ceiling_micro_usd: 5_000_000,
        allowed_flavors: [c1Main.intent.resources.execution_flavor],
        max_concurrency: 4,
        max_timeout_seconds: c1Main.intent.resources.timeout_seconds,
        expires_at: futureAuthExpiry,
      });

      const queuePreview1 = await post<{
        status: string;
        suggested_mapping: Record<string, unknown> | null;
        reviewed_sources: Array<{ source_ref: TopicSelectionFunctionalRef; source_hash: string }>;
        confirmation_request_template: {
          endpoint: string;
          required_human_fields: string[];
          payload: {
            confirmation_scope: string;
            target_refs: TopicSelectionFunctionalRef[];
            reviewed_sources: Array<{ source_ref: TopicSelectionFunctionalRef; source_hash: string }>;
            confirmed_by_actor_type: 'human';
            rationale: null;
          };
        } | null;
      }>(`/experiment-foundation/v2/runs/${run1Row.id}/native-queue-review-preview`, {
        business_idempotency_key: `launch-c1-${suffix}`,
      }, 200);
      assert.equal(queuePreview1.status, 'ready_for_confirmation', JSON.stringify(queuePreview1));
      assert.ok(queuePreview1.suggested_mapping);
      assert.ok(queuePreview1.confirmation_request_template);
      assert.equal(queuePreview1.confirmation_request_template.payload.rationale, null);
      assert.ok(queuePreview1.confirmation_request_template.required_human_fields.includes('rationale'));

      const queueConf1 = await post<{ confirmation_record_id: string }>(`${base}/human-confirmations`, {
        ...queuePreview1.confirmation_request_template.payload,
        rationale: 'Human reviewed Cycle 1 real-provider launch via safe preview template.',
        confirmed_by_actor_id: 'researcher_t159',
      });

      const expectedCp1Manifest = computeExpectedCp1InputManifest(c1Main.intent);
      const cp1SubjectArtifacts = Object.entries(expectedCp1Manifest.required_component_digests).map(
        ([role, digest]) => ({
          artifact_role: role,
          artifact_ref_or_path: `${role}.json`,
          sha256_digest: digest,
        }),
      );

      // 4a. Blocked CP-1 audit blocks real-provider launch AND rejects sign-off without burning confirmation
      const cp1Blocked = await post<{ checkpoint: AuditCheckpointRecord; replayed: boolean }>(
        `${base}/audit-checkpoints`,
        {
          checkpoint_kind: 'data_vocab',
          validation_cycle_id: cycle1Id,
          preparation_id: c1Main.preparationId,
          preparation_preview_hash: c1Main.preview.preview_hash,
          preparation_source_hash: c1Main.preview.source_hash,
          business_idempotency_key: `cp1-c1-blocked-${suffix}`,
          auditor_actor_type: 'system',
          auditor_actor_id: 'cp1-scanner',
          subject_artifacts: cp1SubjectArtifacts,
          checks: [
            { check_code: 'label_leakage_hygiene', status: 'failed', blocking: true, summary: 'Cross-split leakage detected.' },
            { check_code: 'dataset_digest_integrity', status: 'passed', blocking: true, summary: 'Digests verified.' },
            { check_code: 'split_protocol_alignment', status: 'passed', blocking: true, summary: 'Splits aligned.' },
          ],
          summary: 'CP-1 blocked on leakage.',
        },
      );
      assert.equal(cp1Blocked.checkpoint.machine_verdict, 'blocked');

      const blockedLaunchRes = await http('POST', `/experiment-foundation/v2/runs/${run1Row.id}/real-provider-executions`, {
        business_idempotency_key: `launch-c1-${suffix}`,
        n7_deferred_review: {
          confirmation_record_id: queueConf1.confirmation_record_id,
          mapping: queuePreview1.suggested_mapping,
        },
      });
      assert.ok([409, 422].includes(blockedLaunchRes.statusCode), blockedLaunchRes.body);
      assert.ok(blockedLaunchRes.body.includes('CP1_DATA_VOCAB_AUDIT_BLOCKED'), blockedLaunchRes.body);

      const blockedCp1Conf = await post<{ confirmation_record_id: string }>(`${base}/human-confirmations`, {
        confirmation_scope: 'audit_checkpoint_signoff',
        target_refs: [makeRef('audit_checkpoint', cp1Blocked.checkpoint.audit_checkpoint_id, cp1Blocked.checkpoint.record_content_hash)],
        reviewed_sources: [
          {
            source_ref: makeRef('audit_checkpoint', cp1Blocked.checkpoint.audit_checkpoint_id),
            source_hash: cp1Blocked.checkpoint.record_content_hash,
          },
        ],
        rationale: 'Attempted sign-off on blocked CP-1 (must reject without consuming).',
        confirmed_by_actor_type: 'human',
        confirmed_by_actor_id: 'researcher_t159',
      });
      const blockedSignoffRes = await http(
        'POST',
        `${base}/audit-checkpoints/${cp1Blocked.checkpoint.audit_checkpoint_id}/sign-off`,
        { confirmation_record_id: blockedCp1Conf.confirmation_record_id },
      );
      assert.equal(blockedSignoffRes.statusCode, 409);
      assert.ok(blockedSignoffRes.body.includes('AUDIT_CHECKPOINT_BLOCKED'), blockedSignoffRes.body);
      const unburnedConf = await prisma.paperImplementationHumanConfirmationRecord.findUniqueOrThrow({
        where: { id: blockedCp1Conf.confirmation_record_id },
      });
      assert.equal(unburnedConf.consumedAt, null, 'Rejected blocked CP-1 sign-off must not burn confirmation');

      // 4b. Passing CP-1 (unsigned) -> workspace projects active_gate=audit_checkpoint_signoff & launch fails CP1_DATA_VOCAB_SIGNOFF_REQUIRED
      const cp1Passed = await post<{ checkpoint: AuditCheckpointRecord; replayed: boolean }>(
        `${base}/audit-checkpoints`,
        {
          checkpoint_kind: 'data_vocab',
          validation_cycle_id: cycle1Id,
          preparation_id: c1Main.preparationId,
          preparation_preview_hash: c1Main.preview.preview_hash,
          preparation_source_hash: c1Main.preview.source_hash,
          business_idempotency_key: `cp1-c1-passed-${suffix}`,
          auditor_actor_type: 'system',
          auditor_actor_id: 'cp1-scanner',
          subject_artifacts: cp1SubjectArtifacts,
          checks: [
            { check_code: 'label_leakage_hygiene', status: 'passed', blocking: true, summary: 'Leakage remediated & rechecked.' },
            { check_code: 'dataset_digest_integrity', status: 'passed', blocking: true, summary: 'Digests verified.' },
            { check_code: 'split_protocol_alignment', status: 'passed', blocking: true, summary: 'Splits aligned.' },
          ],
          summary: 'CP-1 clean after remediation.',
        },
      );
      assert.equal(cp1Passed.checkpoint.machine_verdict, 'passed');

      const wsUnsignedCp1 = await get<{ projection: PaperWorkspaceProjection }>(`/paper-workspaces/${workspaceId}`);
      assert.equal(wsUnsignedCp1.projection.active_gate.gate_kind, 'audit_checkpoint_signoff');
      assert.equal(wsUnsignedCp1.projection.audit_checkpoints?.cp1_data_vocab.status, 'waiting_human');

      const unsignedLaunchRes = await http('POST', `/experiment-foundation/v2/runs/${run1Row.id}/real-provider-executions`, {
        business_idempotency_key: `launch-c1-${suffix}`,
        n7_deferred_review: {
          confirmation_record_id: queueConf1.confirmation_record_id,
          mapping: queuePreview1.suggested_mapping,
        },
      });
      assert.ok([409, 422].includes(unsignedLaunchRes.statusCode), unsignedLaunchRes.body);
      assert.ok(unsignedLaunchRes.body.includes('CP1_DATA_VOCAB_SIGNOFF_REQUIRED'), unsignedLaunchRes.body);

      // 4c. Sign off CP-1 -> launch succeeds with opt-in require_cp1_data_vocab_audit: true!
      const signOffCp = async (cp: AuditCheckpointRecord, rationale: string) => {
        const conf = await post<{ confirmation_record_id: string }>(`${base}/human-confirmations`, {
          confirmation_scope: 'audit_checkpoint_signoff',
          target_refs: [makeRef('audit_checkpoint', cp.audit_checkpoint_id, cp.record_content_hash)],
          reviewed_sources: [
            {
              source_ref: makeRef('audit_checkpoint', cp.audit_checkpoint_id),
              source_hash: cp.record_content_hash,
            },
          ],
          rationale,
          confirmed_by_actor_type: 'human',
          confirmed_by_actor_id: 'researcher_t159',
        });
        const signed = await post<{ checkpoint: AuditCheckpointRecord; replayed: boolean }>(
          `${base}/audit-checkpoints/${cp.audit_checkpoint_id}/sign-off`,
          { confirmation_record_id: conf.confirmation_record_id },
          200,
        );
        assert.ok(signed.checkpoint.signed_off_at);
        return signed.checkpoint;
      };
      await signOffCp(cp1Passed.checkpoint, 'Human signed off Cycle 1 CP-1 data/vocab audit.');

      const launched1 = await post<{
        execution_attempts: Array<{ execution_attempt_id: string }>;
      }>(`/experiment-foundation/v2/runs/${run1Row.id}/real-provider-executions`, {
        business_idempotency_key: `launch-c1-${suffix}`,
        require_cp1_data_vocab_audit: true,
        n7_deferred_review: {
          confirmation_record_id: queueConf1.confirmation_record_id,
          mapping: queuePreview1.suggested_mapping,
        },
      });
      assert.ok(launched1.execution_attempts.length >= 1);

      // 4d. PI-GAP-08: Calling simulation reconcile endpoint on a known real-provider attempt returns 422 EXECUTION_SCOPE_DRIFT with recommended_routes
      const simReconcileRes = await http(
        'POST',
        `/experiment-foundation/v2/execution-attempts/${launched1.execution_attempts[0]!.execution_attempt_id}/reconcile`,
        {
          provider_state: 'running',
          business_idempotency_key: `sim-wrong-route-${suffix}`,
        },
      );
      assert.equal(simReconcileRes.statusCode, 422, simReconcileRes.body);
      const simReconcileBody = simReconcileRes.json<{
        error?: { details?: { reason_code?: string; recommended_routes?: { cancel?: string; lineage_status?: string } } };
      }>();
      assert.equal(simReconcileBody.error?.details?.reason_code, 'EXECUTION_SCOPE_DRIFT');
      assert.ok(simReconcileBody.error?.details?.recommended_routes?.cancel);
      assert.ok(simReconcileBody.error?.details?.recommended_routes?.lineage_status);

      // Helper to drive real-provider worker + deterministic finalization (zero LLM calls!)
      const driveRealProviderToInterpretationReady = async (
        cycleId: string,
        prepId: string,
        intent: ReturnType<typeof preparationIntent>,
        loraValue: number,
      ) => {
        const hf = new HfJobsHttpFake();
        const bundles = new PrismaExperimentFoundationExecutionBundleV2Repository(prisma);
        const scientificRepo = new PrismaExperimentFoundationScientificValidationV2Repository(prisma);
        const transport = new ExperimentFoundationHfJobsTransportV1({
          tokenProvider: hf.tokenProvider,
          writerTokenProvider: hf.writerTokenProvider,
          fetch: async (url, init) => {
            const response = await hf.fetch(url, init);
            if (String(url).includes('/resolve/')) {
              const envelope = (await response.json()) as Record<string, unknown>;
              return new Response(
                canonicalizeExperimentV2Json({
                  ...envelope,
                  outputs: {
                    scientific_result: {
                      schema_version: 'ExperimentFoundationScientificResultPayload@v1',
                      observations: [
                        {
                          observation_key: 'ag_news_test_exact_match_accuracy_ppm',
                          metric_key: 'exact_match_accuracy_ppm',
                          split_key: 'test',
                          value: envelope.cell_key === 'lora-r8' ? loraValue : 700000,
                          value_type: 'number',
                          unit: 'ppm',
                          statistic: { kind: 'proportion', sample_size: 100 },
                          uncertainty: { kind: 'none', reason: 'not_required_by_protocol' },
                        },
                      ],
                      artifacts: [],
                    },
                  },
                }),
              );
            }
            return response;
          },
        });
        const worker = new ExperimentFoundationRealProviderCommandV2Worker({
          repository: new PrismaExperimentFoundationExecutionV2Repository(prisma),
          authorizationRepository: new PrismaExperimentFoundationExecutionAuthorizationV2Repository(prisma),
          executionBundleResolver: {
            resolveActiveReadyExact: async (req) => {
              const found = await bundles.findActiveReadyExact(req.execution_bundle_revision_id, req.content_hash);
              assert.ok(found);
              return { revision: found.revision };
            },
          },
          profileResolver: scientificTestProfileResolver,
          transport,
          controlDrainEnabled: () => true,
          canSubmitSource: async () => {
            const current = await readPreparationContext(prisma, projectId, cycleId, intent, { requireN7Source: true });
            return readN7QueueNativeSource({
              ...current.n7Source,
              preparation_id: prepId,
              preparation_source_hash: current.source_hash,
            });
          },
          scientificSourcePreparationService: new ExperimentFoundationScientificSourcePreparationServiceV1({
            protocolResolver: (runId) => scientificRepo.resolveEvaluationProtocol(runId),
          }),
        });
        await worker.runOnce();
        hf.succeedAll();
        await worker.runOnce();
        await worker.runOnce();
        assert.equal(hf.createCount, 2);

        const sendsBeforeFinalize = { resultAnalysisSends, p1Sends };
        const contRes = await post<{ status: string }>(
          '/paper-implementation/scientific-continuations',
          {
            implementation_project_id: projectId,
            validation_cycle_id: cycleId,
            preparation_id: prepId,
          },
          200,
        );
        assert.ok(contRes.status);
        await drainAppRelay();
        // T-156 finalizer purity: deterministic finalization + relay emits ZERO LLM calls!
        assert.deepEqual(
          { resultAnalysisSends, p1Sends },
          sendsBeforeFinalize,
          'T-156: deterministic finalization and relay must dispatch 0 LLM calls',
        );

        const actionsRes = await get<ValidationCycleAvailableActionsV2Response>(
          `${base}/validation-cycles/${cycleId}/available-actions`,
        );
        const handoff = actionsRes.scientific_handoff;
        assert.ok(handoff && handoff.state === 'interpretation_ready', `Expected interpretation_ready, got ${JSON.stringify(handoff)}`);
        return handoff;
      };

      // Finish Cycle 1 positively (loraValue 800000 > base 700000 -> allowed_claim_ceiling: 'strong')
      const c1Handoff = await driveRealProviderToInterpretationReady(cycle1Id, c1Main.preparationId, c1Main.intent, 800000);
      const c1Resolution = await new PaperImplementationScientificClosureContextService(
        new PrismaPaperImplementationValidationCycleClosureV2Repository(prisma),
      ).resolve({
        implementation_project_id: projectId,
        validation_cycle_id: cycle1Id,
        expected_closure_watermark_hash: c1Handoff.expected_closure_watermark_hash!,
        title_card_id: titleCardId,
      });
      currentInterpretationOutput = scientificInterpretationFixture(cycle1Id, assertionId, c1Resolution).output;
      currentInterpretationOutput.claim_implications!.allowed_claim_ceiling = 'strong';
      const c1Interpreted = await post<PaperImplementationResultAnalysisRuntimeResult>(
        `${base}/runtime-slots/result-analysis-scenarios/run`,
        c1Handoff.interpretation_request!,
      );
      assert.equal(c1Interpreted.status, 'passed');
      assert.equal(resultAnalysisSends, 1);

      const c1Closed = await post<{ closure: ValidationCycleClosureV2 }>(
        `/paper-implementation/validation-cycles/${cycle1Id}/closure/v2`,
        {
          expected_cycle_version: c1Handoff.expected_cycle_version,
          expected_closure_input_hash: c1Handoff.expected_closure_watermark_hash,
          closure_kind: 'scientific_evidence_assessed',
          accepted_proposal_id: c1Interpreted.final_runtime_artifact!.runtime_artifact_id,
          expected_proposal_hash: c1Interpreted.final_runtime_artifact!.final_artifact_hash,
          idempotency_key: `close-c1-${suffix}`,
        },
      );
      assert.equal(c1Closed.closure.scientific_disposition, 'positive');
      await drainAppRelay();

      // -----------------------------------------------------------------------
      // 5. PI-GAP-11 (Strong claim gate on Cycle 1 positive packet: separate strong_claim_acceptance
      //    confirmation supplied BEFORE testing missing/fixture P1 rejection -> then real P1 debate passes!)
      // -----------------------------------------------------------------------
      const c1Packets = await get<{ items: ResultInterpretationPacket[] }>(`${base}/result-interpretation-packets`);
      const c1Packet = c1Packets.items.find((p) => p.validation_cycle_id === cycle1Id)!;
      assert.ok(c1Packet);
      const c1Trace = await get<TraceManifest>(`${base}/trace-manifests/${c1Packet.trace_manifest_id}`);
      const c1ClaimLineage = structuredClone(c1Trace.lineage);
      c1ClaimLineage.literature.literature_evidence_refs = [{ ref_type: 'literature_evidence', ref_id: 'accepted-design-c1' }];
      c1ClaimLineage.experiment.result_packet_refs = [
        { ref_type: 'result_interpretation_packet', ref_id: c1Packet.result_interpretation_packet_id, version_id: c1Packet.packet_content_hash },
      ];
      const strongClaimId = `claim_strong_c1_${suffix}`;
      const strongStatement = 'On the pinned AG News test subset, LoRA improves exact-match accuracy over zero-shot base.';
      const strongTraceManifest = await post<TraceManifest>(`${base}/trace-manifests`, {
        target_ref: { ref_type: 'claim_candidate', ref_id: strongClaimId },
        lineage: c1ClaimLineage,
      });
      const strongTracePacket = await post<ClaimTracePacket>(`${base}/claim-trace-packets`, {
        claim_ref: { ref_type: 'claim_candidate', ref_id: strongClaimId },
        claim_statement: strongStatement,
        trace_manifest_id: strongTraceManifest.trace_manifest_id,
        lineage: c1ClaimLineage,
        challenge: { challenging_result_refs: [], counter_evidence_refs: [], unresolved_objections: [] },
        scope: { dataset_scope: 'Pinned AG News subset only.' },
        boundary: {
          forbidden_overclaims: c1Packet.claim_implications.forbidden_overclaims,
          claim_strength: 'strong',
          human_confirmation_required: true,
        },
      });
      const strongClaimConf = await post<{ confirmation_record_id: string }>(`${base}/human-confirmations`, {
        confirmation_scope: 'strong_claim_acceptance',
        target_refs: [makeRef('claim_candidate', strongClaimId)],
        reviewed_sources: [
          { source_ref: makeRef('result_interpretation_packet', c1Packet.result_interpretation_packet_id), source_hash: c1Packet.packet_content_hash },
        ],
        rationale: 'Human signed strong claim acceptance separately before P1 debate gate verification.',
        confirmed_by_actor_type: 'human',
        confirmed_by_actor_id: 'researcher_t159',
      });
      const strongClaimBody = {
        claim_candidate_id: strongClaimId,
        claim_type: 'empirical_finding' as const,
        claim_statement: strongStatement,
        claim_strength: 'strong' as const,
        result_interpretation_packet_ids: [c1Packet.result_interpretation_packet_id],
        support_refs: c1Packet.source.run_evidence_refs,
        scope: {
          population_scope: 'Pinned AG News test subset',
          method_scope: 'Two fixed cells',
          dataset_scope: 'Pinned AG News subset only.',
          metric_scope: 'Exact match ppm',
          negative_scope_notes: ['Not tested outside AG News subset.'],
          excluded_scope_notes: [],
        },
        boundary: {
          rationale: 'Supported by Cycle 1 positive primary comparison.',
          forbidden_overclaims: c1Packet.claim_implications.forbidden_overclaims,
          hidden_counter_evidence_refs: [],
          required_followup_refs: [],
          human_confirmation_ref: makeRef('human_confirmation_record', strongClaimConf.confirmation_record_id),
        },
        trace_manifest_id: strongTraceManifest.trace_manifest_id,
        claim_trace_packet_id: strongTracePacket.claim_trace_packet_id,
      };

      // 5a. With strong_claim_acceptance ALREADY supplied, missing P1 review MUST fail specifically with P1_RUNTIME_REVIEW_REQUIRED!
      const missingP1StrongRes = await http('POST', `${base}/claim-candidates`, strongClaimBody);
      assert.equal(missingP1StrongRes.statusCode, 409, missingP1StrongRes.body);
      assert.ok(missingP1StrongRes.body.includes('P1_RUNTIME_REVIEW_REQUIRED'), missingP1StrongRes.body);

      const [cb1, cb2, cb3] = PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_REVIEW_ROLE_SLOT_IDS;
      const claimDebateRoleOutputs: Record<string, PaperImplementationP1RuntimeReviewRoleOutput> = {
        [cb1]: {
          role_slot_id: cb1,
          role_status: 'passed',
          summary: 'Boundary critic passed.',
          cited_source_refs: [makeRef('result_interpretation_packet', c1Packet.result_interpretation_packet_id, c1Packet.packet_content_hash)],
          blocker_codes: [],
          warning_codes: [],
          claim_proposal: null,
          dossier_proposal: null,
          scenario_outputs: [],
        },
        [cb2]: {
          role_slot_id: cb2,
          role_status: 'passed',
          summary: 'Evidence skeptic passed.',
          cited_source_refs: c1Packet.source.run_evidence_refs,
          blocker_codes: [],
          warning_codes: [],
          claim_proposal: null,
          dossier_proposal: null,
          scenario_outputs: [],
        },
        [cb3]: {
          role_slot_id: cb3,
          role_status: 'passed',
          summary: 'Adjudicator approved strong claim boundary.',
          cited_source_refs: c1Packet.source.run_evidence_refs,
          blocker_codes: [],
          warning_codes: [],
          claim_proposal: {
            claim_type: strongClaimBody.claim_type,
            claim_statement: strongClaimBody.claim_statement,
            claim_strength: strongClaimBody.claim_strength,
            support_refs: strongClaimBody.support_refs,
            challenge_refs: [],
            scope: strongClaimBody.scope,
            boundary_rationale: strongClaimBody.boundary.rationale,
            forbidden_overclaims: strongClaimBody.boundary.forbidden_overclaims,
            hidden_counter_evidence_refs: [],
            required_followup_refs: [],
          },
          dossier_proposal: null,
          scenario_outputs: [],
        },
      };
      const claimDebateSourceRefs: TopicSelectionFunctionalRef[] = [
        makeRef('claim_candidate', strongClaimId),
        makeRef('result_interpretation_packet', c1Packet.result_interpretation_packet_id, c1Packet.packet_content_hash),
        makeRef('trace_manifest', strongTraceManifest.trace_manifest_id),
        makeRef('claim_trace_packet', strongTracePacket.claim_trace_packet_id),
        ...c1Packet.source.run_evidence_refs,
        makeRef('human_confirmation_record', strongClaimConf.confirmation_record_id),
      ];
      const c1PacketHash = c1Packet.packet_content_hash!;
      const claimDebateSourceHashes = [
        sha256Text(strongClaimId),
        c1PacketHash.replace(/^sha256:/, ''),
        sha256Text(strongTraceManifest.trace_manifest_id),
        sha256Text(strongTracePacket.claim_trace_packet_id),
        ...c1Packet.source.run_evidence_refs.map((r) => (r.version_id ? r.version_id.replace(/^sha256:/, '') : sha256Text(r.ref_id))),
        sha256Text(strongClaimConf.confirmation_record_id),
      ];

      // 5b. Admitted mocked_llm fixture P1 review MUST be rejected with P1_RUNTIME_REVIEW_FIXTURE_NOT_ALLOWED!
      const mockDebateRun = await post<{
        status: string;
        final_runtime_artifact: { runtime_artifact_id: string; final_artifact_hash: string } | null;
      }>(`${base}/runtime-slots/claim-boundary-debate/run`, {
        run_mode: 'mock',
        execution_mode: 'mocked_llm',
        model_profile_id: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID,
        target_ref: makeRef('result_interpretation_packet', c1Packet.result_interpretation_packet_id, c1Packet.packet_content_hash),
        input_snapshot_ref: makeRef('implementation_input_snapshot', `snap_cb_mock_${suffix}`),
        input_snapshot_hash: sha256Text(`snap_cb_mock_${suffix}`),
        source_refs: claimDebateSourceRefs,
        source_hashes: claimDebateSourceHashes,
        mocked_role_outputs: claimDebateRoleOutputs,
      });
      assert.equal(mockDebateRun.status, 'passed');
      const fixtureRejectRes = await http('POST', `${base}/claim-candidates`, {
        ...strongClaimBody,
        p1_review_artifact_ref: makeRef(
          'paper_implementation_runtime_artifact',
          mockDebateRun.final_runtime_artifact!.runtime_artifact_id,
          mockDebateRun.final_runtime_artifact!.final_artifact_hash,
        ),
      });
      assert.equal(fixtureRejectRes.statusCode, 409, fixtureRejectRes.body);
      assert.ok(fixtureRejectRes.body.includes('P1_RUNTIME_REVIEW_FIXTURE_NOT_ALLOWED'), fixtureRejectRes.body);

      // 5c. Real provider_llm P1 claim-boundary debate -> strong claim creation SUCCEEDS!
      p1RoleQueue = [claimDebateRoleOutputs[cb1]!, claimDebateRoleOutputs[cb2]!, claimDebateRoleOutputs[cb3]!];
      const realDebateRun = await post<{
        status: string;
        final_runtime_artifact: { runtime_artifact_id: string; final_artifact_hash: string } | null;
      }>(`${base}/runtime-slots/claim-boundary-debate/run`, {
        run_mode: 'product',
        execution_mode: 'provider_llm',
        model_profile_id: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID,
        model_option_id: `${PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID}.openai-balanced`,
        target_ref: makeRef('result_interpretation_packet', c1Packet.result_interpretation_packet_id, c1Packet.packet_content_hash),
        input_snapshot_ref: makeRef('implementation_input_snapshot', `snap_cb_real_${suffix}`),
        input_snapshot_hash: sha256Text(`snap_cb_real_${suffix}`),
        source_refs: claimDebateSourceRefs,
        source_hashes: claimDebateSourceHashes,
      });
      assert.equal(realDebateRun.status, 'passed', JSON.stringify(realDebateRun));
      assert.equal(p1Sends, 3);
      const createdStrongClaim = await post<ClaimCandidate>(`${base}/claim-candidates`, {
        ...strongClaimBody,
        p1_review_artifact_ref: makeRef(
          'paper_implementation_runtime_artifact',
          realDebateRun.final_runtime_artifact!.runtime_artifact_id,
          realDebateRun.final_runtime_artifact!.final_artifact_hash,
        ),
      });
      assert.equal(createdStrongClaim.claim_candidate_id, strongClaimId);

      // -----------------------------------------------------------------------
      // 6. Cycle 2 rollover (`supersedes_cycle_id`, PI-GAP-05) + CP-2 (PI-GAP-06)
      //    + Cycle 2's OWN CP-1-signed-off receipted launch + risky negative closure (PI-GAP-09, T-156, T-157)
      // -----------------------------------------------------------------------
      const cycle2Id = `vc_c2_${suffix}`;
      const cycle2Draft = await post<ValidationCycle>(
        `${base}/validation-cycles/drafts`,
        makeCycleDraftBody({
          validationCycleId: cycle2Id,
          titleCardId,
          versionId,
          boardId,
          assertionId,
          supersedesCycleId: cycle1Id,
        }),
      );
      assert.equal(cycle2Draft.supersedes_cycle_id, cycle1Id);
      await admitCycle(cycle2Id);

      // Verify Cycle 1 stayed immutable (`completed`) and workspace switched active cycle to Cycle 2!
      const c1AfterRollover = await prisma.paperImplementationValidationCycle.findUniqueOrThrow({ where: { id: cycle1Id } });
      assert.equal(c1AfterRollover.cycleStatus, 'completed', 'Closed Cycle 1 must remain immutable');
      const wsAfterRollover = await get<{ projection: PaperWorkspaceProjection }>(`/paper-workspaces/${workspaceId}`);
      assert.equal(wsAfterRollover.projection.experiment?.active_validation_cycle_id, cycle2Id);

      // Optional CP-2 (`theory_proof`) audit checkpoint + Human sign-off on Cycle 2 (`PI-GAP-06`)
      const cp2Created = await post<{ checkpoint: AuditCheckpointRecord }>(`${base}/audit-checkpoints`, {
        checkpoint_kind: 'theory_proof',
        validation_cycle_id: cycle2Id,
        business_idempotency_key: `cp2-c2-${suffix}`,
        auditor_actor_type: 'llm',
        auditor_actor_id: 'cold-read-referee',
        subject_artifacts: [
          { artifact_role: 'proof_manuscript', artifact_ref_or_path: 'proofs/main.tex', sha256_digest: sha('b') },
        ],
        checks: [
          { check_code: 'counterexample_boundary_check', status: 'passed', blocking: true, summary: 'Boundary conditions hold.' },
          { check_code: 'proof_completeness_check', status: 'passed', blocking: true, summary: 'No missing steps.' },
        ],
        summary: 'CP-2 cold-read theorem audit passed.',
      });
      await signOffCp(cp2Created.checkpoint, 'Human signed off Cycle 2 optional CP-2 theorem audit.');
      const wsAfterCp2 = await get<{ projection: PaperWorkspaceProjection }>(`/paper-workspaces/${workspaceId}`);
      assert.equal(wsAfterCp2.projection.audit_checkpoints?.cp2_theory_proof.status, 'signed_off');

      // Prepare Cycle 2, sign off Cycle 2's OWN CP-1, preview & launch Cycle 2's OWN receipted run (negative loraValue 600000 < 700000)
      const c2Main = await prepareAndAdmitBranch(cycle2Id, 'main', `prep-c2-main-${suffix}`);
      await drainAppRelay();
      const run2Row = await prisma.experimentFoundationRunV2.findFirstOrThrow({
        where: { externalPiWorkOrderRevisionId: c2Main.revisionId },
      });

      const cp1C2 = await post<{ checkpoint: AuditCheckpointRecord }>(`${base}/audit-checkpoints`, {
        checkpoint_kind: 'data_vocab',
        validation_cycle_id: cycle2Id,
        preparation_id: c2Main.preparationId,
        preparation_preview_hash: c2Main.preview.preview_hash,
        preparation_source_hash: c2Main.preview.source_hash,
        business_idempotency_key: `cp1-c2-passed-${suffix}`,
        auditor_actor_type: 'system',
        auditor_actor_id: 'cp1-scanner',
        subject_artifacts: cp1SubjectArtifacts,
        checks: [
          { check_code: 'label_leakage_hygiene', status: 'passed', blocking: true, summary: 'Clean.' },
          { check_code: 'dataset_digest_integrity', status: 'passed', blocking: true, summary: 'Clean.' },
          { check_code: 'split_protocol_alignment', status: 'passed', blocking: true, summary: 'Clean.' },
        ],
        summary: 'Cycle 2 CP-1 clean.',
      });
      await signOffCp(cp1C2.checkpoint, 'Human signed off Cycle 2 CP-1 audit.');

      const c2LaunchKey = `launch-c2-${suffix}`;
      const queuePreview2 = await post<{
        status: string;
        suggested_mapping: Record<string, unknown>;
        confirmation_request_template: {
          endpoint: string;
          required_human_fields: string[];
          payload: {
            confirmation_scope: string;
            target_refs: TopicSelectionFunctionalRef[];
            reviewed_sources: Array<{ source_ref: TopicSelectionFunctionalRef; source_hash: string }>;
            confirmed_by_actor_type: 'human';
            rationale: null;
          };
        };
      }>(`/experiment-foundation/v2/runs/${run2Row.id}/native-queue-review-preview`, {
        business_idempotency_key: c2LaunchKey,
      }, 200);
      assert.equal(queuePreview2.status, 'ready_for_confirmation');
      const queueConf2 = await post<{ confirmation_record_id: string }>(`${base}/human-confirmations`, {
        ...queuePreview2.confirmation_request_template.payload,
        rationale: 'Human reviewed Cycle 2 real-provider launch.',
        confirmed_by_actor_id: 'researcher_t159',
      });
      const c2Launched = await post<{
        recorded_obligation_receipt?: {
          receipt_ref: TopicSelectionFunctionalRef;
        };
      }>(`/experiment-foundation/v2/runs/${run2Row.id}/real-provider-executions`, {
        business_idempotency_key: c2LaunchKey,
        require_cp1_data_vocab_audit: true,
        n7_deferred_review: {
          confirmation_record_id: queueConf2.confirmation_record_id,
          mapping: queuePreview2.suggested_mapping,
        },
      });
      const c2LaunchedReceiptRef = c2Launched.recorded_obligation_receipt?.receipt_ref;
      assert.ok(c2LaunchedReceiptRef, 'Cycle 2 real-provider launch must return recorded_obligation_receipt.receipt_ref');

      // Drive Cycle 2 with loraValue = 600000 (< 700000 -> negative primary comparison!)
      const c2Handoff = await driveRealProviderToInterpretationReady(cycle2Id, c2Main.preparationId, c2Main.intent, 600000);
      const c2Resolution = await new PaperImplementationScientificClosureContextService(
        new PrismaPaperImplementationValidationCycleClosureV2Repository(prisma),
      ).resolve({
        implementation_project_id: projectId,
        validation_cycle_id: cycle2Id,
        expected_closure_watermark_hash: c2Handoff.expected_closure_watermark_hash!,
        title_card_id: titleCardId,
      });
      currentInterpretationOutput = scientificInterpretationFixture(cycle2Id, assertionId, c2Resolution).output;
      currentInterpretationOutput.interpretation!.supports_assertion_refs = [];
      currentInterpretationOutput.interpretation!.challenges_assertion_refs = [
        { ref_type: 'motive_assertion', ref_id: assertionId },
      ];
      const c2Interpreted = await post<PaperImplementationResultAnalysisRuntimeResult>(
        `${base}/runtime-slots/result-analysis-scenarios/run`,
        c2Handoff.interpretation_request!,
      );
      assert.equal(c2Interpreted.status, 'passed');
      assert.equal(resultAnalysisSends, 2);

      const c2Closed = await post<{ closure: ValidationCycleClosureV2 }>(
        `/paper-implementation/validation-cycles/${cycle2Id}/closure/v2`,
        {
          expected_cycle_version: c2Handoff.expected_cycle_version,
          expected_closure_input_hash: c2Handoff.expected_closure_watermark_hash,
          closure_kind: 'scientific_evidence_assessed',
          accepted_proposal_id: c2Interpreted.final_runtime_artifact!.runtime_artifact_id,
          expected_proposal_hash: c2Interpreted.final_runtime_artifact!.final_artifact_hash,
          idempotency_key: `close-c2-${suffix}`,
        },
      );
      assert.equal(c2Closed.closure.scientific_disposition, 'negative');
      assert.equal(c2Closed.closure.scientific_authority?.n7_confirmation_qualification, 'not_established');
      await drainAppRelay();

      // Verify Cycle 2 lineage & workspace projection surface Cycle 2's full launch receipt + runtime_slot_coverage (52 leaves unchanged!)
      const c2Lineage = await get<ValidationCycleExperimentLineageV2Response>(
        `${base}/validation-cycles/${cycle2Id}/experiment-lineage`,
      );
      const c2BranchWithHead = c2Lineage.branches.find(
        (b) => b.effective_head_run?.run_id === run2Row.id,
      );
      const c2RunReceipts = c2BranchWithHead?.effective_head_run?.queue_obligation_receipts ?? [];
      assert.equal(c2RunReceipts.length, 1);
      const c2LineageReceipt = c2RunReceipts[0]!;
      assert.equal(c2LineageReceipt.business_idempotency_key, c2LaunchKey);
      assert.equal(c2LineageReceipt.confirmed_by_record_id, queueConf2.confirmation_record_id);
      assert.equal(c2LineageReceipt.receipt_ref.ref_type, 'n7_queue_obligation_receipt');
      assert.equal(c2LineageReceipt.receipt_ref.ref_id, run2Row.id);
      assert.deepEqual(
        c2LineageReceipt.receipt_ref,
        c2LaunchedReceiptRef,
        'Cycle 2 lineage receipt_ref must exactly match the recorded_obligation_receipt returned at launch',
      );
      assert.match(
        c2LineageReceipt.receipt_ref.version_id ?? '',
        /^[0-9a-f]{64}$/,
        'Cycle 2 lineage receipt must pin a 64-hex sha256 snapshot digest in version_id',
      );

      const sendsBeforeReadOnlyProj = { resultAnalysisSends, p1Sends };
      const wsBeforeDossier = await get<{ projection: PaperWorkspaceProjection }>(`/paper-workspaces/${workspaceId}`);
      assert.deepEqual({ resultAnalysisSends, p1Sends }, sendsBeforeReadOnlyProj, 'Workspace projection dispatches 0 LLM calls');
      const totalLeaves = wsBeforeDossier.projection.phases.flatMap((p) => p.steps.flatMap((s) => s.leaves)).length;
      assert.equal(totalLeaves, PAPER_WORKSPACE_TOTAL_LEAF_COUNT, '52 domain leaves remain unchanged');
      assert.ok(wsBeforeDossier.projection.runtime_slot_coverage, 'PI-GAP-11: runtime_slot_coverage present alongside 52 leaves');
      const wsC2Receipt = wsBeforeDossier.projection.experiment?.latest_run?.queue_obligation_receipts?.[0];
      assert.ok(wsC2Receipt, 'Workspace projection must surface Cycle 2 queue obligation receipt');
      assert.equal(wsC2Receipt.business_idempotency_key, c2LaunchKey);
      assert.equal(wsC2Receipt.confirmed_by_record_id, queueConf2.confirmation_record_id);
      assert.deepEqual(wsC2Receipt.receipt_ref, c2LineageReceipt.receipt_ref);

      const allPackets = await get<{ items: ResultInterpretationPacket[] }>(`${base}/result-interpretation-packets`);
      const c2Packet = allPackets.items.find((p) => p.validation_cycle_id === cycle2Id)!;
      assert.ok(c2Packet);

      // Verify real HTTP available-actions exposes read-only scientific_handoff.recommended_p1_reviews
      // referencing Cycle 2's packet and closure with 0 LLM calls.
      const c2PostClosureActions = await get<ValidationCycleAvailableActionsV2Response>(
        `${base}/validation-cycles/${cycle2Id}/available-actions`,
      );
      const recommendedReviews = c2PostClosureActions.scientific_handoff?.recommended_p1_reviews ?? [];
      const dossierRec = recommendedReviews.find((r) => r.slot_id === 'dossier_readiness_prep.readiness_audit');
      assert.ok(dossierRec, `Expected dossier_readiness_prep.readiness_audit recommendation in available-actions, got ${JSON.stringify(recommendedReviews)}`);
      assert.equal(dossierRec.result_interpretation_packet_ref.ref_id, c2Packet.result_interpretation_packet_id);
      assert.equal(dossierRec.closure_ref.validation_cycle_id, cycle2Id);
      assert.equal(dossierRec.closure_ref.closure_id, c2Closed.closure.closure_id);
      assert.deepEqual({ resultAnalysisSends, p1Sends }, sendsBeforeReadOnlyProj);

      // -----------------------------------------------------------------------
      // 7. Cycle 2 empirical-only claim (0 CitationCandidates -> PI-GAP-02)
      //    + Risky ready_for_writing dossier (PI-GAP-01 + PI-GAP-11 post-closure P1 readiness audit)
      //    + WritingEntryPacket & 8-column CSV bound to Cycle 2's queue receipt (PI-GAP-09)
      // -----------------------------------------------------------------------
      const c2Trace = await get<TraceManifest>(`${base}/trace-manifests/${c2Packet.trace_manifest_id}`);
      const c2ClaimLineage = structuredClone(c2Trace.lineage);
      c2ClaimLineage.literature.literature_evidence_refs = [{ ref_type: 'literature_evidence', ref_id: 'accepted-design-c2' }];
      c2ClaimLineage.experiment.result_packet_refs = [
        { ref_type: 'result_interpretation_packet', ref_id: c2Packet.result_interpretation_packet_id, version_id: c2Packet.packet_content_hash },
      ];
      // Explicitly 0 citation_candidate_refs (empirical-only claim)
      assert.equal(c2ClaimLineage.literature.citation_candidate_refs.length, 0);

      const modClaimId = `claim_neg_c2_${suffix}`;
      const modStatement = 'On the pinned AG News test subset, LoRA accuracy is lower than the zero-shot base.';
      const modTraceManifest = await post<TraceManifest>(`${base}/trace-manifests`, {
        target_ref: { ref_type: 'claim_candidate', ref_id: modClaimId },
        lineage: c2ClaimLineage,
      });
      const modTracePacket = await post<ClaimTracePacket>(`${base}/claim-trace-packets`, {
        claim_ref: { ref_type: 'claim_candidate', ref_id: modClaimId },
        claim_statement: modStatement,
        trace_manifest_id: modTraceManifest.trace_manifest_id,
        lineage: c2ClaimLineage,
        challenge: { challenging_result_refs: [], counter_evidence_refs: [], unresolved_objections: [] },
        scope: { dataset_scope: 'Pinned AG News subset only.' },
        boundary: {
          forbidden_overclaims: c2Packet.claim_implications.forbidden_overclaims,
          claim_strength: 'moderate',
          human_confirmation_required: false,
        },
      });
      const modClaim = await post<ClaimCandidate>(`${base}/claim-candidates`, {
        claim_candidate_id: modClaimId,
        claim_type: 'empirical_finding',
        claim_statement: modStatement,
        claim_strength: 'moderate',
        result_interpretation_packet_ids: [c2Packet.result_interpretation_packet_id],
        support_refs: c2Packet.source.run_evidence_refs,
        scope: {
          population_scope: 'Pinned AG News test subset',
          method_scope: 'Two fixed cells',
          dataset_scope: 'Pinned AG News subset only.',
          metric_scope: 'Exact match ppm',
          negative_scope_notes: ['Measured negative comparison on pinned subset.'],
          excluded_scope_notes: [],
        },
        boundary: {
          rationale: 'Bounded moderate negative observation.',
          forbidden_overclaims: c2Packet.claim_implications.forbidden_overclaims,
          hidden_counter_evidence_refs: [],
          required_followup_refs: [],
        },
        trace_manifest_id: modTraceManifest.trace_manifest_id,
        claim_trace_packet_id: modTracePacket.claim_trace_packet_id,
      });
      assert.equal(modClaim.claim_strength, 'moderate');

      // PI-GAP-02: Empirical-only claim (0 CitationCandidates) MUST still promote pi_claim_trace_pack to `done`!
      const wsAfterClaim = await get<{ projection: PaperWorkspaceProjection }>(`/paper-workspaces/${workspaceId}`);
      const piPhaseAfterClaim = wsAfterClaim.projection.phases.find((p) => p.key === 'paper_implementation')!;
      const claimTraceLeaf = piPhaseAfterClaim.steps.flatMap((s) => s.leaves).find((l) => l.key === 'pi_claim_trace_pack')!;
      assert.equal(claimTraceLeaf.status, 'done', 'PI-GAP-02: empirical-only ClaimTracePacket promotes pi_claim_trace_pack without dummy citations');

      const dossierId = `dossier_c2_${suffix}`;
      const dossierTrace = await post<TraceManifest>(`${base}/trace-manifests`, {
        target_ref: { ref_type: 'implementation_dossier', ref_id: dossierId },
        lineage: c2ClaimLineage,
      });
      const dossierGate = await post<TraceGateResult>(`${base}/trace-gates/evaluate`, {
        trace_manifest_id: dossierTrace.trace_manifest_id,
      }, 200);
      const authority2 = c2Closed.closure.scientific_authority!;
      const dossierPayloadBase = {
        dossier_id: dossierId,
        dossier_status: 'ready_for_writing' as const,
        result_interpretation_packet_ids: [c2Packet.result_interpretation_packet_id],
        claim_candidate_ids: [modClaim.claim_candidate_id],
        claim_trace_packet_ids: [modTracePacket.claim_trace_packet_id],
        closed_validation_cycle_snapshot_refs: [
          {
            validation_cycle_id: cycle2Id,
            closure_id: c2Closed.closure.closure_id,
            closure_snapshot_hash: c2Closed.closure.closure_snapshot_hash,
          },
        ],
        experiment_section: {
          failed_run_refs: c2Packet.source.failed_run_refs,
          inconclusive_run_refs: c2Packet.source.inconclusive_run_refs,
          negative_result_refs: [
            {
              ref_type: 'scientific_comparison_fact',
              ref_id: authority2.primary_comparison_fact_id,
              version_id: authority2.primary_comparison_fact_hash,
            },
          ],
          excluded_stale_or_invalidated_evidence_refs: c2Packet.source.stale_or_invalidated_evidence_refs,
          experiment_limitations: ['Negative comparison on pinned AG News subset.'],
        },
        claim_section: {
          admitted_claim_refs: [makeRef('claim_candidate', modClaimId)],
          rejected_claim_refs: [],
          forbidden_overclaims: c2Packet.claim_implications.forbidden_overclaims,
          claim_ceiling: 'moderate' as const,
        },
        readiness: {
          readiness_gate_result_id: dossierGate.gate_result_id,
          blocker_refs: [],
          warning_refs: [],
          readiness_notes: ['Post-closure audit verified negative comparison and Cycle 2 snapshot.'],
        },
        trace_manifest_id: dossierTrace.trace_manifest_id,
        projection_policy_version_id: 'writing@v1',
      };

      // 7a. PI-GAP-01: Negative ready_for_writing dossier fails closed without dossier_export Human confirmation
      const deniedNoRiskConf = await http('POST', `${base}/implementation-dossiers`, dossierPayloadBase);
      assert.equal(deniedNoRiskConf.statusCode, 409, deniedNoRiskConf.body);
      assert.ok(deniedNoRiskConf.body.includes('RISKY_RESULT_HUMAN_CONFIRMATION_REQUIRED'), deniedNoRiskConf.body);

      const dossierExportConf = await post<{ confirmation_record_id: string }>(`${base}/human-confirmations`, {
        confirmation_scope: 'dossier_export',
        target_refs: [makeRef('implementation_dossier', dossierId)],
        reviewed_sources: [
          { source_ref: makeRef('result_interpretation_packet', c2Packet.result_interpretation_packet_id), source_hash: c2Packet.packet_content_hash },
          { source_ref: makeRef('validation_cycle_closure', c2Closed.closure.closure_id), source_hash: c2Closed.closure.closure_snapshot_hash },
        ],
        rationale: 'Human reviewed Cycle 2 negative result for bounded Writing export.',
        confirmed_by_actor_type: 'human',
        confirmed_by_actor_id: 'researcher_t159',
      });

      // 7b. PI-GAP-11: With dossier_export confirmation supplied, missing post-closure P1 audit fails with P1_RUNTIME_REVIEW_REQUIRED!
      const deniedNoP1Dossier = await http('POST', `${base}/implementation-dossiers`, {
        ...dossierPayloadBase,
        readiness: {
          ...dossierPayloadBase.readiness,
          human_confirmation_ref: makeRef('human_confirmation_record', dossierExportConf.confirmation_record_id),
        },
      });
      assert.equal(deniedNoP1Dossier.statusCode, 409, deniedNoP1Dossier.body);
      assert.ok(deniedNoP1Dossier.body.includes('P1_RUNTIME_REVIEW_REQUIRED'), deniedNoP1Dossier.body);

      // 7c. Run real post-closure P1 dossier-readiness-audit (`closedPacketViewReader` resolves closure snapshot + negative primary fact ref!)
      const [dr1, dr2, dr3] = PAPER_IMPLEMENTATION_DOSSIER_READINESS_REVIEW_ROLE_SLOT_IDS;
      const dossierAuditRoleOutputs: Record<string, PaperImplementationP1RuntimeReviewRoleOutput> = {
        [dr1]: {
          role_slot_id: dr1,
          role_status: 'passed',
          summary: 'Dossier auditor verified negative comparison coverage.',
          cited_source_refs: [makeRef('result_interpretation_packet', c2Packet.result_interpretation_packet_id, c2Packet.packet_content_hash)],
          blocker_codes: [],
          warning_codes: [],
          claim_proposal: null,
          dossier_proposal: null,
          scenario_outputs: [],
        },
        [dr2]: {
          role_slot_id: dr2,
          role_status: 'passed',
          summary: 'Trace skeptic verified claim trace packet.',
          cited_source_refs: [makeRef('claim_candidate', modClaimId)],
          blocker_codes: [],
          warning_codes: [],
          claim_proposal: null,
          dossier_proposal: null,
          scenario_outputs: [],
        },
        [dr3]: {
          role_slot_id: dr3,
          role_status: 'passed',
          summary: 'Readiness adjudicator approved ready_for_writing dossier.',
          cited_source_refs: [makeRef('result_interpretation_packet', c2Packet.result_interpretation_packet_id, c2Packet.packet_content_hash)],
          blocker_codes: [],
          warning_codes: [],
          claim_proposal: null,
          dossier_proposal: {
            dossier_status: 'ready_for_writing',
            failed_run_refs: [],
            inconclusive_run_refs: [],
            negative_result_refs: [],
            excluded_stale_or_invalidated_evidence_refs: [],
            experiment_limitations: ['Negative comparison on pinned AG News subset.'],
            admitted_claim_refs: [makeRef('claim_candidate', modClaimId)],
            rejected_claim_refs: [],
            forbidden_overclaims: c2Packet.claim_implications.forbidden_overclaims,
            claim_ceiling: 'moderate',
            readiness_blocker_refs: [],
            readiness_warning_refs: [],
            readiness_notes: ['Post-closure audit verified negative comparison and Cycle 2 snapshot.'],
            reopen_condition: null,
            abandon_reason: null,
          },
          scenario_outputs: [],
        },
      };
      p1RoleQueue = [dossierAuditRoleOutputs[dr1]!, dossierAuditRoleOutputs[dr2]!, dossierAuditRoleOutputs[dr3]!];
      const persistedModClaimHash = hashPersistedClaimCandidateForP1Binding(modClaim);
      const dossierAuditRun = await post<{
        status: string;
        final_runtime_artifact: {
          runtime_artifact_id: string;
          final_artifact_hash: string;
          artifact_payload: {
            domain_gate_request?: {
              closed_validation_cycle_snapshot_refs?: Array<{ validation_cycle_id: string; closure_id: string }>;
              claim_section: {
                forbidden_overclaims: string[];
                [key: string]: unknown;
              };
              [key: string]: unknown;
            };
          };
        } | null;
      }>(`${base}/runtime-slots/dossier-readiness-audit/run`, {
        run_mode: 'product',
        execution_mode: 'provider_llm',
        model_profile_id: PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
        model_option_id: `${PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID}.openai-balanced`,
        target_ref: makeRef('implementation_dossier', dossierId),
        input_snapshot_ref: makeRef('implementation_input_snapshot', `snap_dr_${suffix}`),
        input_snapshot_hash: sha256Text(`snap_dr_${suffix}`),
        source_refs: [
          makeRef('result_interpretation_packet', c2Packet.result_interpretation_packet_id, c2Packet.packet_content_hash),
          makeRef('claim_candidate', modClaimId),
          makeRef('claim_trace_packet', modTracePacket.claim_trace_packet_id),
          makeRef('trace_manifest', dossierTrace.trace_manifest_id),
          makeRef('gate_result', dossierGate.gate_result_id),
          makeRef('human_confirmation_record', dossierExportConf.confirmation_record_id),
        ],
        source_hashes: [
          c2Packet.packet_content_hash!.replace(/^sha256:/, ''),
          persistedModClaimHash,
          sha256Text(modTracePacket.claim_trace_packet_id),
          sha256Text(dossierTrace.trace_manifest_id),
          sha256Text(dossierGate.gate_result_id),
          sha256Text(dossierExportConf.confirmation_record_id),
        ],
      });
      assert.equal(dossierAuditRun.status, 'passed');
      assert.equal(p1Sends, 6);
      const assembledDossierRequest = dossierAuditRun.final_runtime_artifact?.artifact_payload.domain_gate_request;
      assert.ok(assembledDossierRequest, 'Post-closure P1 dossier audit must emit assembled domain_gate_request');
      assert.equal(
        assembledDossierRequest.closed_validation_cycle_snapshot_refs?.[0]?.closure_id,
        c2Closed.closure.closure_id,
      );

      const dossierP1ArtifactRef = makeRef(
        'paper_implementation_runtime_artifact',
        dossierAuditRun.final_runtime_artifact!.runtime_artifact_id,
        dossierAuditRun.final_runtime_artifact!.final_artifact_hash,
      );
      // Tampering a reviewed field with the same P1 artifact + confirmation must fail closed
      // with 409 P1_RUNTIME_REVIEW_CONTENT_MISMATCH and leave the confirmation unburned!
      const mismatchedDossierRes = await http('POST', `${base}/implementation-dossiers`, {
        ...assembledDossierRequest,
        claim_section: {
          ...assembledDossierRequest.claim_section,
          forbidden_overclaims: [
            ...assembledDossierRequest.claim_section.forbidden_overclaims,
            'tampered-claim-scope-after-p1-review',
          ],
        },
        projection_policy_version_id: 'writing@v1',
        p1_review_artifact_ref: dossierP1ArtifactRef,
      });
      assert.equal(mismatchedDossierRes.statusCode, 409);
      assert.equal(
        mismatchedDossierRes.json<{ error?: { details?: { reason_code?: string } } }>().error?.details?.reason_code,
        'P1_RUNTIME_REVIEW_CONTENT_MISMATCH',
      );

      const dossier = await post<ImplementationDossier>(`${base}/implementation-dossiers`, {
        ...assembledDossierRequest,
        projection_policy_version_id: 'writing@v1',
        p1_review_artifact_ref: dossierP1ArtifactRef,
      });
      assert.equal(dossier.dossier_status, 'ready_for_writing');

      // Export WritingEntryPacket & verify ScientificWritingDelivery + 8-column CSV carry Cycle 2's full receipt_ref!
      const writingPacket = await post<PaperImplementationWritingEntryPacket>(
        `${base}/implementation-dossiers/${dossier.dossier_id}/writing-entry-packets`,
        { scientific_delivery: { validation_cycle_id: cycle2Id } },
      );
      const deliveryPath = `${base}/writing-entry-packets/${writingPacket.writing_entry_packet_id}/delivery`;
      const delivery = await get<ScientificWritingDelivery>(deliveryPath);
      assert.equal(delivery.closure.scientific_authority?.n7_confirmation_qualification, 'not_established');
      assert.equal(delivery.queue_obligation_receipt_refs?.length, 1);
      assert.deepEqual(
        delivery.queue_obligation_receipt_refs?.[0],
        {
          ref_type: c2LineageReceipt.receipt_ref.ref_type,
          ref_id: c2LineageReceipt.receipt_ref.ref_id,
          version_id: c2LineageReceipt.receipt_ref.version_id,
        },
        'PI-GAP-09: delivery queue_obligation_receipt_refs must match Cycle 2 full receipt_ref (ref_type, ref_id, version_id)',
      );
      const csvRes = await http('GET', `${deliveryPath}?format=csv`);
      assert.equal(csvRes.statusCode, 200);
      const parseCsvRow = (line: string): string[] => {
        const fields: string[] = [];
        let cur = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i += 1) {
          const ch = line[i]!;
          if (inQuotes) {
            if (ch === '"' && line[i + 1] === '"') {
              cur += '"';
              i += 1;
            } else if (ch === '"') {
              inQuotes = false;
            } else {
              cur += ch;
            }
          } else if (ch === '"') {
            inQuotes = true;
          } else if (ch === ',') {
            fields.push(cur);
            cur = '';
          } else {
            cur += ch;
          }
        }
        fields.push(cur);
        return fields;
      };
      const csvLines = csvRes.body.trim().split(/\r?\n/);
      const csvColumns = parseCsvRow(csvLines[0]!);
      assert.equal(csvColumns.length, 8, `Expected 8 CSV columns, got: ${csvLines[0]}`);
      assert.equal(csvColumns[7], 'n7_queue_obligation_receipt_refs');
      const expectedFormattedReceipt =
        `${c2LineageReceipt.receipt_ref.ref_type}:${c2LineageReceipt.receipt_ref.ref_id}@${c2LineageReceipt.receipt_ref.version_id}`;
      assert.ok(csvLines.length >= 2, 'Expected at least 1 data row in CSV delivery');
      for (const dataLine of csvLines.slice(1)) {
        const cols = parseCsvRow(dataLine);
        assert.equal(cols.length, 8, `Expected 8 columns on CSV row: ${dataLine}`);
        assert.equal(
          cols[7],
          expectedFormattedReceipt,
          'PI-GAP-09: 8th CSV column must carry exact formatted Cycle 2 receipt_ref',
        );
      }

      // -----------------------------------------------------------------------
      // 8. PI-GAP-10: CP-4 Manuscript Cold-Read Audit -> Per-Leaf Writing Promotion & Invalidation
      // -----------------------------------------------------------------------
      const readWritingLeaves = async () => {
        const res = await get<{ projection: PaperWorkspaceProjection }>(`/paper-workspaces/${workspaceId}`);
        const writingPhase = res.projection.phases.find((p) => p.key === 'writing')!;
        const leafByKey = new Map(writingPhase.steps.flatMap((s) => s.leaves).map((l) => [l.key, l]));
        return { proj: res.projection, writingPhase, leafByKey };
      };

      // 8a. Before CP-4: Writing is active (2/8), all 6 w_local_* leaves are todo/local_unmanaged
      const beforeCp4 = await readWritingLeaves();
      assert.equal(beforeCp4.writingPhase.status, 'active');
      assert.equal(beforeCp4.writingPhase.completed_count, 2);
      assert.equal(beforeCp4.writingPhase.total_count, 8);
      for (const leafKey of Object.values(CP4_MANUSCRIPT_COLD_READ_CHECK_TO_WRITING_LEAF)) {
        assert.equal(beforeCp4.leafByKey.get(leafKey)?.status, 'todo');
        assert.equal(beforeCp4.leafByKey.get(leafKey)?.authority, 'local_unmanaged');
      }

      // 8b. Partial blocked CP-4 round on manuscriptDigestV1:
      //     failed -> blocked, passing sibling -> active (NEVER un-signable waiting_human), unchecked -> todo/local_unmanaged
      const manuscriptDigestV1 = sha('d');
      const cp4Blocked = await post<{ checkpoint: AuditCheckpointRecord }>(`${base}/audit-checkpoints`, {
        checkpoint_kind: 'manuscript_cold_read',
        writing_entry_packet_id: writingPacket.writing_entry_packet_id,
        writing_delivery_hash: delivery.content_hash,
        business_idempotency_key: `cp4-r1-blocked-${suffix}`,
        auditor_actor_type: 'llm',
        auditor_actor_id: 'cold-read-sigir-referee',
        subject_artifacts: [
          { artifact_role: 'manuscript_source', artifact_ref_or_path: 'paper/main.tex', sha256_digest: manuscriptDigestV1 },
        ],
        checks: [
          { check_code: 'evidence_number_crosscheck', status: 'passed', blocking: true, summary: 'Numbers match JSON.' },
          { check_code: 'overclaim_and_submission_hygiene', status: 'failed', blocking: true, summary: 'Literal markdown found.' },
        ],
        summary: 'CP-4 round 1 blocked on submission hygiene.',
      });
      assert.equal(cp4Blocked.checkpoint.machine_verdict, 'blocked');

      const cp4BlockedConf = await post<{ confirmation_record_id: string }>(`${base}/human-confirmations`, {
        confirmation_scope: 'audit_checkpoint_signoff',
        target_refs: [makeRef('audit_checkpoint', cp4Blocked.checkpoint.audit_checkpoint_id, cp4Blocked.checkpoint.record_content_hash)],
        reviewed_sources: [
          { source_ref: makeRef('audit_checkpoint', cp4Blocked.checkpoint.audit_checkpoint_id), source_hash: cp4Blocked.checkpoint.record_content_hash },
        ],
        rationale: 'Attempt sign-off on blocked CP-4 (must fail 409).',
        confirmed_by_actor_type: 'human',
        confirmed_by_actor_id: 'researcher_t159',
      });
      const cp4BlockedSignRes = await http(
        'POST',
        `${base}/audit-checkpoints/${cp4Blocked.checkpoint.audit_checkpoint_id}/sign-off`,
        { confirmation_record_id: cp4BlockedConf.confirmation_record_id },
      );
      assert.equal(cp4BlockedSignRes.statusCode, 409);
      assert.ok(cp4BlockedSignRes.body.includes('AUDIT_CHECKPOINT_BLOCKED'));

      const afterCp4Blocked = await readWritingLeaves();
      assert.equal(afterCp4Blocked.leafByKey.get('w_local_overclaim_check')?.status, 'blocked');
      assert.equal(afterCp4Blocked.leafByKey.get('w_local_overclaim_check')?.authority, 'backend_proven');
      assert.equal(afterCp4Blocked.leafByKey.get('w_local_numbers_audit')?.status, 'active');
      assert.equal(afterCp4Blocked.leafByKey.get('w_local_numbers_audit')?.authority, 'backend_proven');
      assert.equal(afterCp4Blocked.leafByKey.get('w_local_outline_claims')?.status, 'todo');
      assert.equal(afterCp4Blocked.leafByKey.get('w_local_outline_claims')?.authority, 'local_unmanaged');

      // 8c. Multi-round same-digest signed-off CP-4 covering all 6 canonical checks -> Writing 8/8 (`done`)!
      const cp4Round2 = await post<{ checkpoint: AuditCheckpointRecord }>(`${base}/audit-checkpoints`, {
        checkpoint_kind: 'manuscript_cold_read',
        writing_entry_packet_id: writingPacket.writing_entry_packet_id,
        writing_delivery_hash: delivery.content_hash,
        business_idempotency_key: `cp4-r2-pass-${suffix}`,
        auditor_actor_type: 'llm',
        auditor_actor_id: 'cold-read-sigir-referee',
        subject_artifacts: [
          { artifact_role: 'manuscript_source', artifact_ref_or_path: 'paper/main.tex', sha256_digest: manuscriptDigestV1 },
        ],
        checks: [
          { check_code: 'outline_claim_mapping', status: 'passed', blocking: true, summary: 'Outline mapped to claims.' },
          { check_code: 'citation_boundary_hygiene', status: 'passed', blocking: true, summary: 'Citations verified.' },
          { check_code: 'evidence_number_crosscheck', status: 'passed', blocking: true, summary: 'Numbers verified.' },
          { check_code: 'overclaim_and_submission_hygiene', status: 'passed', blocking: true, summary: 'Hygiene fixed.' },
        ],
        summary: 'CP-4 round 2 (4/6 checks passed).',
      });
      await signOffCp(cp4Round2.checkpoint, 'Human signed off CP-4 round 2.');

      const cp4Round3 = await post<{ checkpoint: AuditCheckpointRecord }>(`${base}/audit-checkpoints`, {
        checkpoint_kind: 'manuscript_cold_read',
        writing_entry_packet_id: writingPacket.writing_entry_packet_id,
        writing_delivery_hash: delivery.content_hash,
        business_idempotency_key: `cp4-r3-pass-${suffix}`,
        auditor_actor_type: 'llm',
        auditor_actor_id: 'cold-read-sigir-referee',
        subject_artifacts: [
          { artifact_role: 'manuscript_source', artifact_ref_or_path: 'paper/main.tex', sha256_digest: manuscriptDigestV1 },
        ],
        checks: [
          { check_code: 'method_experiment_draft_check', status: 'passed', blocking: true, summary: 'Method/experiment draft aligned.' },
          { check_code: 'limitations_discussion_check', status: 'passed', blocking: true, summary: 'Limitations explicit.' },
        ],
        summary: 'CP-4 round 3 (remaining 2/6 checks passed on exact same digest).',
      });
      await signOffCp(cp4Round3.checkpoint, 'Human signed off CP-4 round 3.');

      const afterCp4Complete = await readWritingLeaves();
      assert.equal(afterCp4Complete.writingPhase.status, 'done');
      assert.equal(afterCp4Complete.writingPhase.completed_count, 8);
      assert.equal(afterCp4Complete.writingPhase.total_count, 8);
      assert.equal(
        afterCp4Complete.proj.audit_checkpoints?.cp4_manuscript_cold_read.bound_manuscript_digest,
        manuscriptDigestV1,
      );
      for (const leafKey of Object.values(CP4_MANUSCRIPT_COLD_READ_CHECK_TO_WRITING_LEAF)) {
        assert.equal(afterCp4Complete.leafByKey.get(leafKey)?.status, 'done');
        assert.equal(afterCp4Complete.leafByKey.get(leafKey)?.authority, 'backend_proven');
      }

      // 8d. Newer CP-4 checkpoint with changed `primary_subject_digest` invalidates prior promoted leaves!
      const manuscriptDigestV2 = sha('e');
      await post<{ checkpoint: AuditCheckpointRecord }>(`${base}/audit-checkpoints`, {
        checkpoint_kind: 'manuscript_cold_read',
        writing_entry_packet_id: writingPacket.writing_entry_packet_id,
        writing_delivery_hash: delivery.content_hash,
        business_idempotency_key: `cp4-r4-new-digest-${suffix}`,
        auditor_actor_type: 'system',
        auditor_actor_id: 'numbers-crosscheck',
        subject_artifacts: [
          { artifact_role: 'manuscript_source', artifact_ref_or_path: 'paper/main.tex', sha256_digest: manuscriptDigestV2 },
        ],
        checks: [
          { check_code: 'evidence_number_crosscheck', status: 'passed', blocking: true, summary: 'Numbers rechecked on v2.' },
        ],
        summary: 'New manuscript digest invalidates prior v1 promotions.',
      });

      const afterCp4Invalidated = await readWritingLeaves();
      assert.equal(afterCp4Invalidated.writingPhase.status, 'waiting_human');
      assert.equal(afterCp4Invalidated.writingPhase.completed_count, 2);
      assert.equal(afterCp4Invalidated.proj.active_gate.gate_kind, 'audit_checkpoint_signoff');
      assert.equal(
        afterCp4Invalidated.proj.audit_checkpoints?.cp4_manuscript_cold_read.bound_manuscript_digest,
        manuscriptDigestV2,
      );
      assert.equal(afterCp4Invalidated.leafByKey.get('w_local_numbers_audit')?.status, 'waiting_human');
      for (const leafKey of [
        'w_local_outline_claims',
        'w_local_citations_bounds',
        'w_local_method_exp_draft',
        'w_local_limitations_rev',
        'w_local_overclaim_check',
      ] as const) {
        assert.equal(afterCp4Invalidated.leafByKey.get(leafKey)?.status, 'todo');
        assert.equal(afterCp4Invalidated.leafByKey.get(leafKey)?.authority, 'local_unmanaged');
      }
    } finally {
      await app?.close();
      await getPrismaClient().$disconnect();
      await prisma.$disconnect();
      strategyKeys.forEach((key, index) => {
        if (savedStrategies[index] === undefined) delete process.env[key];
        else process.env[key] = savedStrategies[index];
      });
      await fs.rm(workspaceRoot, { recursive: true, force: true }).catch(() => {});
    }
  },
);
