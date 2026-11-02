import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import { PrismaClient } from '@prisma/client';
import type {
  ImplementationFeedbackEvent,
  ImplementationIntakeSnapshot,
  ImplementationProject,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-contracts';
import type {
  ScientificValidationReportV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-scientific-validation-v2-contracts';
import type {
  ExperimentFoundationV2EvaluationProtocolRevisionContentV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-v2-contracts';
import type {
  PaperImplementationCrossBoardAnchor,
  PaperImplementationP1RuntimeReviewRoleOutput,
  PaperImplementationResultAnalysisRoleOutput,
  PaperImplementationRuntimeAdmissionRecord,
  PaperImplementationRuntimeArtifactEnvelope,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import {
  PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID,
  PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID,
  PAPER_IMPLEMENTATION_CROSS_BOARD_SYNTHESIS_PROFILE_ID,
  PAPER_IMPLEMENTATION_CROSS_BOARD_SYNTHESIS_SLOT_ID,
  PAPER_IMPLEMENTATION_EVIDENCE_BOARD_CURATION_PROFILE_ID,
  PAPER_IMPLEMENTATION_EVIDENCE_BOARD_CURATION_SLOT_ID,
  PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
  PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID,
  PAPER_IMPLEMENTATION_EXPERIMENT_CRITIQUE_PROFILE_ID,
  PAPER_IMPLEMENTATION_EXPERIMENT_CRITIQUE_SLOT_ID,
  PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_PROFILE_ID,
  PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_SLOT_ID,
  PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_PROFILE_ID,
  PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_SLOT_ID,
  PAPER_IMPLEMENTATION_MOTIVE_DECOMPOSITION_PROFILE_ID,
  PAPER_IMPLEMENTATION_MOTIVE_DECOMPOSITION_SLOT_ID,
  PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_PROFILE_ID,
  PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_SLOT_ID,
  PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_REVIEW_PROFILE_ID,
  PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_REVIEW_SLOT_ID,
  PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_PROFILE_ID,
  PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_SLOT_ID,
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROFILE_ID,
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_ROLE_SLOT_ID,
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SCENARIO_KINDS,
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SCIENTIFIC_CLOSURE_OUTPUT_SCHEMA_ID,
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
  PAPER_IMPLEMENTATION_TRACE_INTEGRITY_BOUNDARY_DEBATE_SLOT_ID,
  PAPER_IMPLEMENTATION_TRACE_INTEGRITY_DEBATE_PROFILE_ID,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';

import {
  buildApp as buildBackendApp,
  type BuildAppOptions,
} from '../app.js';
import type {
  LlmCallTelemetry,
  LlmStructuredOutputRequest,
  LlmStructuredOutputResponse,
} from '../services/llm-gateway.js';
import {
  BackendLlmGateway,
} from '../services/llm-gateway.js';
import { PaperImplementationRuntimeAdmissionService } from '../services/paper-implementation-runtime-admission-service.js';
import {
  buildClaimCandidateProposal,
  buildDossierReadinessProposal,
} from '../services/paper-implementation-p1-proposal-test-fixtures.js';
import {
  seedAdmittedRoutePlanningLineage,
  seedAdmittedValidationPlanningLineage,
  type PaperImplementationSeededRouteLineage,
  type PaperImplementationSeededValidationLineage,
} from '../services/paper-implementation-runtime-chain-lineage-fixtures.js';
import { InMemoryPaperImplementationRuntimeRepository } from '../repositories/in-memory-paper-implementation-runtime-repository.js';
import { InMemoryPaperImplementationEvidenceV2Repository } from '../repositories/in-memory-paper-implementation-evidence-v2-repository.js';
import { InMemoryPaperImplementationCycleReadinessV2Repository } from '../repositories/paper-implementation-cycle-readiness-v2.repository.js';
import {
  InMemoryPaperImplementationValidationCycleClosureV2Repository,
  type PaperImplementationScientificClosureEvidenceAuthorityV1,
} from '../repositories/paper-implementation-validation-cycle-closure-v2.repository.js';
import type {
  PaperImplementationClaimSupportRunEvidenceUnitV2ReadInput,
  PaperImplementationClaimSupportRunEvidenceUnitV2Resolution,
} from '../repositories/paper-implementation-evidence-v2.repository.js';
import type {
  PaperImplementationBootstrapPersistence,
  PaperImplementationBootstrapResult,
  PaperImplementationRepository,
} from '../repositories/paper-implementation.repository.js';
import type {
  PaperImplementationRuntimeOperationalTelemetry,
} from '../services/paper-implementation-runtime-operational-telemetry.js';
import { PaperImplementationCycleReadinessV2Service } from '../services/paper-implementation-cycle-readiness-v2-service.js';

// R10: process-unique so persistent-schema (prisma) runs never cross-pollute
// each other's project-scoped listings across suite invocations.
const PROJECT_ID = `implementation-project-http-${process.pid}-${Date.now()}`;
const TITLE_CARD_ID = 'title-card-http-1';
const NOW = '2026-06-03T00:00:00.000Z';
const RESULT_PACKET_ID = 'result-packet-http-1';
const RESULT_VALIDATION_CYCLE_ID = 'validation-cycle-http-1';
const RESULT_RUN_EVIDENCE_UNIT_ID = 'run-evidence-unit-http-1';
const RESULT_VALIDATION_REPORT_ID = 'result-validation-report-http-1';
const RESULT_METRIC_ID = 'metric-http-1';
const RESULT_TRACE_MANIFEST_ID = 'trace-manifest-result-http-1';

class StubP1RuntimeGateway {
  readonly calls: LlmStructuredOutputRequest[] = [];

  async createStructuredOutput<T>(
    request: LlmStructuredOutputRequest,
  ): Promise<LlmStructuredOutputResponse<T>> {
    this.calls.push(request);
    // T-124 S3 复审 F5-1 (narrowed by G4.6): provider_llm validates against the
    // P1 wire schema — the stubbed provider emits the scenario_output_jsons
    // carrier plus the typed proposal blocks; the service canonicalizes the
    // carrier and ASSEMBLES the domain_gate_request from the request context.
    const output = p1WireReviewRoleOutput(request.executionContext.operation);
    return {
      parsed: output as T,
      raw: { redacted_stub: true },
      telemetry: telemetry(request),
    };
  }
}

class StubResultAnalysisGateway {
  readonly calls: LlmStructuredOutputRequest[] = [];

  constructor(
    private readonly outputs: PaperImplementationResultAnalysisRoleOutput[] = [],
  ) {}

  async createStructuredOutput<T>(
    request: LlmStructuredOutputRequest,
  ): Promise<LlmStructuredOutputResponse<T>> {
    this.calls.push(request);
    const output = this.outputs.shift() ?? resultAnalysisRoleOutput();
    return {
      // T-124 G4.6: provider_llm validates against the single canonical
      // result-analysis schema (typed semantic blocks — no wire carrier).
      parsed: output as T,
      raw: { redacted_stub: true },
      telemetry: telemetry(request),
    };
  }
}

class StaticProjectRepository implements PaperImplementationRepository {
  readonly project: ImplementationProject = {
    implementation_project_id: PROJECT_ID,
    intake_snapshot_id: `${PROJECT_ID}-intake-snapshot`,
    workspace_id: 'workspace-http-1',
    title_card_id: TITLE_CARD_ID,
    paper_project_bridge_id: `${PROJECT_ID}-paper-project-bridge`,
    bridge_payload_hash: hash('bridge-payload-http-1'),
    target_paper_project_ref: null,
    lifecycle_status: 'active',
    freshness_status: 'fresh',
    source_status: 'active',
    version_number: 1,
    policy_version_id: 'policy-v1',
    created_by: 'system',
    created_at: NOW,
    updated_at: NOW,
  };

  async createBootstrap(
    persistence: PaperImplementationBootstrapPersistence,
  ): Promise<PaperImplementationBootstrapResult> {
    return { ...structuredClone(persistence), created: true };
  }

  async findProjectById(implementationProjectId: string): Promise<ImplementationProject | null> {
    return implementationProjectId === PROJECT_ID ? structuredClone(this.project) : null;
  }

  async findProjectByBridgeId(): Promise<ImplementationProject | null> {
    return structuredClone(this.project);
  }

  async findIntakeSnapshotById(): Promise<ImplementationIntakeSnapshot | null> {
    return null;
  }

  async findIntakeSnapshotByProjectId(): Promise<ImplementationIntakeSnapshot | null> {
    return null;
  }

  async createFeedbackEvent(event: ImplementationFeedbackEvent): Promise<ImplementationFeedbackEvent> {
    return structuredClone(event);
  }
}

class ClosedClaimSupportEvidenceV2Repository
extends InMemoryPaperImplementationEvidenceV2Repository {
  override async resolveClaimSupportRunEvidenceUnit(
    input: PaperImplementationClaimSupportRunEvidenceUnitV2ReadInput,
  ): Promise<PaperImplementationClaimSupportRunEvidenceUnitV2Resolution> {
    return {
      status: 'v2_closed',
      run_evidence_unit: {
        run_evidence_unit_id: input.run_evidence_unit_id,
        implementation_project_id: input.implementation_project_id,
        validation_cycle_id: RESULT_VALIDATION_CYCLE_ID,
        content_hash: input.expected_content_hash ?? hash(input.run_evidence_unit_id),
      },
      closure_id: `closure-${RESULT_VALIDATION_CYCLE_ID}`,
    };
  }
}

function buildApp(options: BuildAppOptions = {}): ReturnType<typeof buildBackendApp> {
  return buildBackendApp({
    paperImplementationRepository: new StaticProjectRepository(),
    paperImplementationEvidenceV2Repository: new ClosedClaimSupportEvidenceV2Repository(),
    ...options,
  });
}

function httpLineageSeedOptions(runtimeRepository: InMemoryPaperImplementationRuntimeRepository) {
  return {
    projectRepository: new StaticProjectRepository(),
    runtimeAdmission: new PaperImplementationRuntimeAdmissionService({ repository: runtimeRepository }),
    implementationProjectId: PROJECT_ID,
    titleCardId: TITLE_CARD_ID,
    runIdPrefix: 'http_lineage_seed',
    reviewedRouteCandidateKey: 'exploratory-route-candidate',
    reviewedCycleCandidateKey: 'exploratory-cycle-candidate',
  };
}

async function seedHttpRouteLineage(
  runtimeRepository: InMemoryPaperImplementationRuntimeRepository,
): Promise<PaperImplementationSeededRouteLineage> {
  return seedAdmittedRoutePlanningLineage(httpLineageSeedOptions(runtimeRepository));
}

async function seedHttpValidationLineage(
  runtimeRepository: InMemoryPaperImplementationRuntimeRepository,
): Promise<PaperImplementationSeededValidationLineage> {
  return seedAdmittedValidationPlanningLineage(httpLineageSeedOptions(runtimeRepository));
}

test('PaperImplementation scientific ResultAnalysis intent uses the production authoritative context path', async () => {
  const scientificFixture = await scientificClosureHttpFixture();
  const runtimeRepository = new InMemoryPaperImplementationRuntimeRepository();
  const gateway = new StubResultAnalysisGateway();
  const app = buildApp({
    paperImplementationRuntimeRepository: runtimeRepository,
    paperImplementationValidationCycleClosureV2Repository: scientificFixture.closureRepository,
    paperImplementationResultAnalysisLlmGateway: gateway,
  });
  try {
    const response = await app.inject({
      method: 'POST',
      url: `/paper-implementation/projects/${encodeURIComponent(PROJECT_ID)}/runtime-slots/result-analysis-scenarios/run`,
      payload: {
        ...resultAnalysisRunPayload(),
        run_id: 'result-analysis-scientific-http-run-1',
        target_ref: {
          ...ref('Validation-Cycle', RESULT_VALIDATION_CYCLE_ID),
          version_id: 'cycle-domain-version-7',
        },
        target_version_id: 'runtime-input-snapshot-version-13',
        scientific_closure_intent: {
          schema_version: 'PaperImplementationScientificClosureIntent@v1',
          expected_closure_watermark_hash: scientificFixture.closureWatermarkHash,
        },
      },
    });

    assert.equal(response.statusCode, 201);
    const body = response.json() as {
      status: string;
      provider_call_count: number;
      final_runtime_artifact: PaperImplementationRuntimeArtifactEnvelope | null;
      final_admission_record: PaperImplementationRuntimeAdmissionRecord | null;
    };
    assert.equal(body.status, 'passed');
    assert.equal(body.provider_call_count, 1);
    assert.equal(gateway.calls.length, 1);
    assert.equal(
      body.final_runtime_artifact?.output_schema_id,
      PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SCIENTIFIC_CLOSURE_OUTPUT_SCHEMA_ID,
    );
    assert.equal(body.final_runtime_artifact?.target_ref.ref_type, 'validation_cycle');
    assert.equal(body.final_runtime_artifact?.target_ref.version_id, 'cycle-domain-version-7');
    assert.equal(
      body.final_runtime_artifact?.target_version_id,
      'runtime-input-snapshot-version-13',
    );
    assert.equal(body.final_admission_record?.admission_status, 'admitted');
    assert.equal(body.final_admission_record?.target_ref.ref_type, 'validation_cycle');
    assert.equal(
      (body.final_runtime_artifact?.artifact_payload.scientific_closure_proposal as {
        closure_watermark_hash?: string;
      } | undefined)?.closure_watermark_hash,
      scientificFixture.closureWatermarkHash,
    );
  } finally {
    await app.close();
  }
});

test(
  'PaperImplementation trace-integrity live provider canary uses the configured gateway',
  {
    skip: shouldRunLiveTraceIntegrityCanary()
      ? false
      : 'set T114_TRACE_INTEGRITY_PROVIDER_CANARY_LIVE=1, BACKEND_TEST_PRESERVE_REAL_ENV=1, provider id/key to run',
    timeout: 900_000,
  },
  async () => {
    const providerId = liveProviderId();
    const app = buildApp({
      paperImplementationRuntimeRepository: new InMemoryPaperImplementationRuntimeRepository(),
      paperImplementationTraceIntegrityDebateLlmGateway: new BackendLlmGateway({
        defaultTimeoutMs: 300_000,
        defaultMaxRetries: 0,
      }),
    });
    try {
      const response = await app.inject({
        method: 'POST',
        url: `/paper-implementation/projects/${encodeURIComponent(PROJECT_ID)}/runtime-slots/trace-integrity-boundary-debate/run`,
        payload: traceIntegrityRunPayload(providerId),
      });

      assert.equal(response.statusCode, 201);
      const body = response.json() as {
        status: string;
        provider_call_count: number;
        runtime_artifacts: PaperImplementationRuntimeArtifactEnvelope[];
        admission_records: PaperImplementationRuntimeAdmissionRecord[];
        final_admission_record: PaperImplementationRuntimeAdmissionRecord | null;
      };
      assert.notEqual(body.status, 'failed_runtime');
      assert.equal(body.provider_call_count, 4);
      assert.equal(body.runtime_artifacts.length, 5);
      assert.equal(
        body.runtime_artifacts.some((artifact) => artifact.runtime_status === 'failed_runtime'),
        false,
      );
      assert.equal(body.admission_records.every((record) => record.admission_status === 'admitted'), true);
      assert.equal(body.final_admission_record?.admission_status, 'admitted');
    } finally {
      await app.close();
    }
  },
);

test(
  'PaperImplementation live provider fail-closed canary rejects provider auth or availability failures without fallback',
  {
    skip: shouldRunLiveProviderFailClosedCanary()
      ? false
      : 'set T114_PROVIDER_FAIL_CLOSED_CANARY_LIVE=1 and BACKEND_TEST_PRESERVE_REAL_ENV=1 to run the live fail-closed provider canary',
    timeout: 240_000,
  },
  async () => {
    const providerId = liveProviderId();
    const previousEnv = installInvalidProviderKey(providerId);
    try {
      await assertLiveProviderRuntimeRouteFailsClosed({
        appOptions: {
          paperImplementationRuntimeRepository: new InMemoryPaperImplementationRuntimeRepository(),
          paperImplementationTraceIntegrityDebateLlmGateway: liveFailClosedGateway(),
        },
        url: `/paper-implementation/projects/${encodeURIComponent(PROJECT_ID)}/runtime-slots/trace-integrity-boundary-debate/run`,
        payload: {
          ...traceIntegrityRunPayload(providerId),
          run_id: `trace-integrity-http-live-fail-closed-${Date.now()}`,
        },
        expectedSlotId: PAPER_IMPLEMENTATION_TRACE_INTEGRITY_BOUNDARY_DEBATE_SLOT_ID,
      });

      await assertLiveProviderRuntimeRouteFailsClosed({
        appOptions: {
          paperImplementationRuntimeRepository: new InMemoryPaperImplementationRuntimeRepository(),
          paperImplementationP1RuntimeReviewLlmGateway: liveFailClosedGateway(),
        },
        url: `/paper-implementation/projects/${encodeURIComponent(PROJECT_ID)}/runtime-slots/claim-boundary-debate/run`,
        payload: {
          ...p1RunPayload('claim', providerId),
          run_id: `claim-boundary-http-live-fail-closed-${Date.now()}`,
        },
        expectedSlotId: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID,
      });

      await assertLiveProviderRuntimeRouteFailsClosed({
        appOptions: {
          paperImplementationRuntimeRepository: new InMemoryPaperImplementationRuntimeRepository(),
          paperImplementationP1RuntimeReviewLlmGateway: liveFailClosedGateway(),
        },
        url: `/paper-implementation/projects/${encodeURIComponent(PROJECT_ID)}/runtime-slots/dossier-readiness-audit/run`,
        payload: {
          ...p1RunPayload('dossier', providerId),
          run_id: `dossier-readiness-http-live-fail-closed-${Date.now()}`,
        },
        expectedSlotId: PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID,
      });

      await assertLiveProviderRuntimeRouteFailsClosed({
        appOptions: {
          paperImplementationRuntimeRepository: new InMemoryPaperImplementationRuntimeRepository(),
          paperImplementationResultAnalysisLlmGateway: liveFailClosedGateway(),
        },
        url: `/paper-implementation/projects/${encodeURIComponent(PROJECT_ID)}/runtime-slots/result-analysis-scenarios/run`,
        payload: {
          ...resultAnalysisRunPayload(providerId),
          run_id: `result-analysis-http-live-fail-closed-${Date.now()}`,
        },
        expectedSlotId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
      });

      await assertLiveProviderRuntimeRouteFailsClosed({
        appOptions: {
          paperImplementationRuntimeRepository: new InMemoryPaperImplementationRuntimeRepository(),
          paperImplementationExperimentPlanningLlmGateway: liveFailClosedGateway(),
        },
        url: `/paper-implementation/projects/${encodeURIComponent(PROJECT_ID)}/runtime-slots/experiment-design-work-order-draft/run`,
        payload: {
          ...experimentPlanningRunPayload('design', providerId),
          run_id: `experiment-design-http-live-fail-closed-${Date.now()}`,
        },
        expectedSlotId: PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_SLOT_ID,
      });

      await assertLiveProviderRuntimeRouteFailsClosed({
        appOptions: {
          paperImplementationRuntimeRepository: new InMemoryPaperImplementationRuntimeRepository(),
          paperImplementationExperimentPlanningLlmGateway: liveFailClosedGateway(),
        },
        url: `/paper-implementation/projects/${encodeURIComponent(PROJECT_ID)}/runtime-slots/experiment-critique-plan-critique/run`,
        payload: {
          ...experimentPlanningRunPayload('critique', providerId),
          run_id: `experiment-critique-http-live-fail-closed-${Date.now()}`,
        },
        expectedSlotId: PAPER_IMPLEMENTATION_EXPERIMENT_CRITIQUE_SLOT_ID,
      });

      await assertLiveProviderRuntimeRouteFailsClosed({
        appOptions: {
          paperImplementationRuntimeRepository: new InMemoryPaperImplementationRuntimeRepository(),
          paperImplementationRoutePlanningLlmGateway: liveFailClosedGateway(),
        },
        url: `/paper-implementation/projects/${encodeURIComponent(PROJECT_ID)}/runtime-slots/route-architecture-route-candidates/run`,
        payload: {
          ...routePlanningRunPayload('architecture', providerId),
          run_id: `route-architecture-http-live-fail-closed-${Date.now()}`,
        },
        expectedSlotId: PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_SLOT_ID,
      });

      const liveSkepticRepository = new InMemoryPaperImplementationRuntimeRepository();
      const liveSkepticLineage = await seedHttpRouteLineage(liveSkepticRepository);
      await assertLiveProviderRuntimeRouteFailsClosed({
        appOptions: {
          paperImplementationRuntimeRepository: liveSkepticRepository,
          paperImplementationRoutePlanningLlmGateway: liveFailClosedGateway(),
        },
        url: `/paper-implementation/projects/${encodeURIComponent(PROJECT_ID)}/runtime-slots/route-skeptic-review-route-risk-critique/run`,
        payload: {
          ...routePlanningRunPayload('skeptic', providerId, {
            ref: liveSkepticLineage.routeProposalRef,
            hash: liveSkepticLineage.routeProposalHash,
          }),
          run_id: `route-skeptic-http-live-fail-closed-${Date.now()}`,
        },
        expectedSlotId: PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_REVIEW_SLOT_ID,
      });

      const liveCycleRepository = new InMemoryPaperImplementationRuntimeRepository();
      const liveCycleLineage = await seedHttpRouteLineage(liveCycleRepository);
      await assertLiveProviderRuntimeRouteFailsClosed({
        appOptions: {
          paperImplementationRuntimeRepository: liveCycleRepository,
          paperImplementationValidationCyclePlanningLlmGateway: liveFailClosedGateway(),
        },
        url: `/paper-implementation/projects/${encodeURIComponent(PROJECT_ID)}/runtime-slots/validation-cycle-planning-cycle-candidates/run`,
        payload: {
          ...validationCyclePlanningRunPayload(providerId, liveCycleLineage),
          run_id: `validation-cycle-planning-http-live-fail-closed-${Date.now()}`,
        },
        expectedSlotId: PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_SLOT_ID,
      });

      const liveFeasibilityRepository = new InMemoryPaperImplementationRuntimeRepository();
      const liveFeasibilityLineage = await seedHttpValidationLineage(liveFeasibilityRepository);
      await assertLiveProviderRuntimeRouteFailsClosed({
        appOptions: {
          paperImplementationRuntimeRepository: liveFeasibilityRepository,
          paperImplementationFeasibilityPlanningLlmGateway: liveFailClosedGateway(),
        },
        url: `/paper-implementation/projects/${encodeURIComponent(PROJECT_ID)}/runtime-slots/feasibility-planning-probe-plan-candidates/run`,
        payload: {
          ...feasibilityPlanningRunPayload(providerId, liveFeasibilityLineage),
          run_id: `feasibility-planning-http-live-fail-closed-${Date.now()}`,
        },
        expectedSlotId: PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_SLOT_ID,
      });

      await assertLiveProviderRuntimeRouteFailsClosed({
        appOptions: {
          paperImplementationRuntimeRepository: new InMemoryPaperImplementationRuntimeRepository(),
          paperImplementationCrossBoardSynthesisLlmGateway: liveFailClosedGateway(),
        },
        url: `/paper-implementation/projects/${encodeURIComponent(PROJECT_ID)}/runtime-slots/cross-board-synthesis-merge-split-reuse-scenarios/run`,
        payload: {
          ...crossBoardSynthesisRunPayload(providerId),
          run_id: `cross-board-synthesis-http-live-fail-closed-${Date.now()}`,
        },
        expectedSlotId: PAPER_IMPLEMENTATION_CROSS_BOARD_SYNTHESIS_SLOT_ID,
      });

      await assertLiveProviderRuntimeRouteFailsClosed({
        appOptions: {
          paperImplementationRuntimeRepository: new InMemoryPaperImplementationRuntimeRepository(),
          paperImplementationEvidenceBoardCurationLlmGateway: liveFailClosedGateway(),
        },
        url: `/paper-implementation/projects/${encodeURIComponent(PROJECT_ID)}/runtime-slots/evidence-board-curation-binding-gap-candidates/run`,
        payload: {
          ...evidenceBoardCurationRunPayload(providerId),
          run_id: `evidence-board-curation-http-live-fail-closed-${Date.now()}`,
        },
        expectedSlotId: PAPER_IMPLEMENTATION_EVIDENCE_BOARD_CURATION_SLOT_ID,
      });

      await assertLiveProviderRuntimeRouteFailsClosed({
        appOptions: {
          paperImplementationRuntimeRepository: new InMemoryPaperImplementationRuntimeRepository(),
          paperImplementationMotiveDecompositionLlmGateway: liveFailClosedGateway(),
        },
        url: `/paper-implementation/projects/${encodeURIComponent(PROJECT_ID)}/runtime-slots/motive-decomposition-draft-assertion-candidates/run`,
        payload: {
          ...motiveDecompositionRunPayload(providerId),
          run_id: `motive-decomposition-http-live-fail-closed-${Date.now()}`,
        },
        expectedSlotId: PAPER_IMPLEMENTATION_MOTIVE_DECOMPOSITION_SLOT_ID,
      });
    } finally {
      restoreEnv(previousEnv);
    }
  },
);

test(
  'T-114 Prisma runtime HTTP smoke persists P1 runtime and admission rows',
  {
    skip: shouldRunRuntimePrismaSmoke()
      ? false
      : 'set T114_RUNTIME_PRISMA_SMOKE=1 with DATABASE_URL and repo migrations applied',
    timeout: 120_000,
  },
  async () => {
    await assertRuntimePrismaSmokeDatabaseReady();
    const previousEnv = {
      PAPER_IMPLEMENTATION_REPOSITORY: process.env.PAPER_IMPLEMENTATION_REPOSITORY,
      AUTO_PULL_SCHEDULER_ENABLED: process.env.AUTO_PULL_SCHEDULER_ENABLED,
    };
    process.env.PAPER_IMPLEMENTATION_REPOSITORY = 'prisma';
    process.env.AUTO_PULL_SCHEDULER_ENABLED = 'false';

    const app = buildApp({
      paperImplementationP1RuntimeReviewLlmGateway: new StubP1RuntimeGateway(),
    });
    try {
      const response = await app.inject({
        method: 'POST',
        url: `/paper-implementation/projects/${encodeURIComponent(PROJECT_ID)}/runtime-slots/claim-boundary-debate/run`,
        payload: {
          ...p1RunPayload('claim'),
          run_id: `claim-boundary-prisma-smoke-${Date.now()}`,
        },
      });
      assert.equal(response.statusCode, 201);
      const body = response.json() as {
        runtime_artifacts: PaperImplementationRuntimeArtifactEnvelope[];
        final_runtime_artifact: PaperImplementationRuntimeArtifactEnvelope | null;
        final_admission_record: PaperImplementationRuntimeAdmissionRecord | null;
      };
      assert.ok(body.final_runtime_artifact);
      assert.equal(body.final_admission_record?.admission_status, 'admitted');

      const finalArtifacts = await app.inject({
        method: 'GET',
        url: `/paper-implementation/projects/${encodeURIComponent(PROJECT_ID)}/runtime-artifacts?slot_id=${encodeURIComponent(
          PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID,
        )}&artifact_scope=final`,
      });
      assert.equal(finalArtifacts.statusCode, 200);
      const artifactBody = finalArtifacts.json() as { items: PaperImplementationRuntimeArtifactEnvelope[] };
      assert.equal(
        artifactBody.items.some((artifact) =>
          artifact.runtime_artifact_id === body.final_runtime_artifact?.runtime_artifact_id),
        true,
      );

      const admissionRecords = await app.inject({
        method: 'GET',
        url: `/paper-implementation/projects/${encodeURIComponent(PROJECT_ID)}/runtime-admission-records?runtime_artifact_id=${encodeURIComponent(
          body.final_runtime_artifact.runtime_artifact_id,
        )}&admission_scope=final`,
      });
      assert.equal(admissionRecords.statusCode, 200);
      const admissionBody = admissionRecords.json() as { items: PaperImplementationRuntimeAdmissionRecord[] };
      assert.equal(
        admissionBody.items.some((record) =>
          record.admission_record_id === body.final_admission_record?.admission_record_id),
        true,
      );
    } finally {
      await app.close();
      restoreEnv(previousEnv);
    }
  },
);

async function assertLiveProviderRuntimeRouteFailsClosed(options: {
  appOptions: Parameters<typeof buildApp>[0];
  url: string;
  payload: Record<string, unknown>;
  expectedSlotId: string;
}): Promise<void> {
  const app = buildApp(options.appOptions);
  try {
    const response = await app.inject({
      method: 'POST',
      url: options.url,
      payload: options.payload,
    });

    assert.equal(response.statusCode, 201);
    const body = response.json() as {
      status: string;
      provider_call_count: number;
      runtime_artifacts: PaperImplementationRuntimeArtifactEnvelope[];
      admission_records: PaperImplementationRuntimeAdmissionRecord[];
      final_runtime_artifact: PaperImplementationRuntimeArtifactEnvelope | null;
      final_admission_record: PaperImplementationRuntimeAdmissionRecord | null;
      operational_telemetry: PaperImplementationRuntimeOperationalTelemetry;
    };
    assert.equal(body.status, 'failed_runtime');
    assert.equal(body.runtime_artifacts.length, 1);
    assert.equal(body.final_runtime_artifact, null);
    assert.equal(body.final_admission_record, null);
    assert.equal(JSON.stringify(body).includes('domain_gate_request'), false);
    const artifact = body.runtime_artifacts[0];
    assert.ok(artifact);
    assert.equal(artifact.slot_id, options.expectedSlotId);
    assert.equal(artifact.execution_mode, 'provider_llm');
    assert.equal(artifact.runtime_status, 'failed_runtime');
    assertLiveProviderFailureCode(artifact.runtime_failure_code);
    assert.equal(Number.isInteger(artifact.provider_call_count), true);
    assert.equal(artifact.provider_call_count >= 0, true);
    assert.equal(artifact.provider_call_count <= 2, true);
    assert.equal(body.provider_call_count, artifact.provider_call_count);
    assert.equal(body.operational_telemetry.status, 'failed_runtime');
    assert.equal(body.operational_telemetry.provider_call_count, artifact.provider_call_count);
    assert.equal(body.operational_telemetry.role_provider_call_count, artifact.provider_call_count);
    assert.equal(body.operational_telemetry.final_provider_call_count, 0);
    assert.equal(body.operational_telemetry.provider_call_count_consistent, true);
    assert.equal(body.operational_telemetry.runtime_artifact_count, 1);
    assert.equal(body.operational_telemetry.role_artifact_count, 1);
    assert.equal(body.operational_telemetry.final_artifact_count, 0);
    assert.equal(body.operational_telemetry.final_artifact_present, false);
    assert.equal(body.operational_telemetry.final_admission_present, false);
    assert.equal(body.operational_telemetry.rejected_admission_count, 1);
    assert.equal(body.operational_telemetry.non_provider_artifact_count, 0);
    assert.deepEqual(body.operational_telemetry.runtime_failure_codes, [artifact.runtime_failure_code]);
    assert.deepEqual(body.operational_telemetry.admission_issue_codes, ['RUNTIME_STATUS_FAILED_RUNTIME']);
    assert.equal(
      body.runtime_artifacts.some((item) =>
        item.execution_mode === 'mocked_llm' || item.execution_mode === 'codex_assisted'),
      false,
    );
    assert.equal(body.admission_records.length, 1);
    assert.equal(body.admission_records[0]?.admission_status, 'rejected');
    assert.deepEqual(body.admission_records[0]?.issue_codes, ['RUNTIME_STATUS_FAILED_RUNTIME']);
  } finally {
    await app.close();
  }
}

function assertLiveProviderFailureCode(code: string | null): void {
  assert.ok(code, 'expected a live provider failure code');
  assert.equal(
    [
      'AuthError',
      'TimeoutError',
      'TransientError',
      'RateLimitError',
      'UpstreamError',
      'InvalidRequestError',
    ].includes(code),
    true,
    `unexpected live provider failure code: ${code}`,
  );
}

async function scientificClosureHttpFixture() {
  const branchId = 'scientific-branch-http-1';
  const revisionId = 'scientific-revision-http-1';
  const runId = 'scientific-run-http-1';
  const runManifestHash = scientificHash('scientific-run-manifest-http-1');
  const evidenceContentHash = scientificHash('scientific-run-evidence-http-1');
  const readinessRepository = new InMemoryPaperImplementationCycleReadinessV2Repository({
    cycles: [{
      validation_cycle_id: RESULT_VALIDATION_CYCLE_ID,
      implementation_project_id: PROJECT_ID,
      lifecycle_status: 'admitted',
      expected_cycle_version: 0,
    }],
    branches: {
      [RESULT_VALIDATION_CYCLE_ID]: [{
        branch_id: branchId,
        branch_key: 'scientific-primary',
        current_admitted_revision_id: revisionId,
        current_admitted_revision_hash: scientificHash('scientific-revision-http-1'),
        current_admitted_revision_sequence: 1,
        head_revision_id: revisionId,
        head_revision_sequence: 1,
        head_run_id: runId,
        head_run_manifest_hash: runManifestHash,
      }],
    },
    runs: [{
      validation_cycle_id: RESULT_VALIDATION_CYCLE_ID,
      run_id: runId,
      run_manifest_hash: runManifestHash,
      external_pi_branch_id: branchId,
      external_pi_work_order_revision_id: revisionId,
      external_pi_work_order_revision_hash: scientificHash('scientific-revision-http-1'),
      external_pi_revision_sequence: 1,
      head_acknowledged: true,
      cells: [{
        ordinal: 1,
        run_cell_id: 'scientific-cell-http-1',
        cell_key: 'scientific-primary-cell',
        attempts: [{
          execution_attempt_id: 'scientific-attempt-http-1',
          attempt_sequence: 1,
          lifecycle_state: 'succeeded',
          execution_mode: 'real_provider',
          provenance: 'real_provider',
        }],
        complete_result: {
          result_id: 'scientific-result-http-1',
          result_content_hash: scientificHash('scientific-result-http-1'),
          execution_attempt_id: 'scientific-attempt-http-1',
          provenance: 'real_provider',
        },
      }],
    }],
    evidence_units: [{
      validation_cycle_id: RESULT_VALIDATION_CYCLE_ID,
      branch_id: branchId,
      work_order_revision_id: revisionId,
      work_order_revision_hash: scientificHash('scientific-revision-http-1'),
      branch_revision_sequence: 1,
      run_id: runId,
      run_manifest_hash: runManifestHash,
      run_evidence_unit_id: RESULT_RUN_EVIDENCE_UNIT_ID,
      content_hash: evidenceContentHash,
    }],
  });
  const authorities: PaperImplementationScientificClosureEvidenceAuthorityV1[] = [{
    run_evidence_unit_id: RESULT_RUN_EVIDENCE_UNIT_ID,
    content_hash: evidenceContentHash,
    validation_report_id: RESULT_VALIDATION_REPORT_ID,
    validation_hash: scientificHash('scientific-validation-report-http-1'),
    evaluation_protocol_revision_id: 'scientific-protocol-revision-http-1',
    evaluation_protocol_content_hash: scientificHash('scientific-protocol-revision-http-1'),
    primary_comparison_key: 'registered-primary',
    decision_if_positive: 'continue-positive',
    decision_if_negative: 'continue-negative',
    decision_if_inconclusive: 'continue-inconclusive',
    validation_report: {
      run_id: runId,
      status: 'passed',
    } as unknown as ScientificValidationReportV2,
    evaluation_protocol: {
      schema_version: 'v2',
      scientific_contract: { primary_comparison_key: 'registered-primary' },
    } as unknown as ExperimentFoundationV2EvaluationProtocolRevisionContentV2,
    primary_facts: [{
      comparison_fact_id: 'scientific-primary-fact-http-1',
      comparison_fact_hash: scientificHash('scientific-primary-fact-http-1'),
      comparison_key: 'registered-primary',
      registered_relation: 'supports_registered_expectation',
    }],
  }];
  const closureRepository = new InMemoryPaperImplementationValidationCycleClosureV2Repository({
    readinessRepository,
    scientific_evidence_authorities: authorities,
  });
  const readiness = await new PaperImplementationCycleReadinessV2Service({
    repository: readinessRepository,
  }).evaluate(RESULT_VALIDATION_CYCLE_ID);
  assert.equal(readiness.status, 'ready_with_evidence');
  return {
    closureRepository,
    closureWatermarkHash: readiness.watermark.closure_input_hash,
  };
}

function traceIntegrityRunPayload(providerId: 'openai' | 'dashscope' = 'openai') {
  return {
    run_id: 'trace-integrity-http-run-1',
    run_mode: 'product',
    execution_mode: 'provider_llm',
    model_profile_id: PAPER_IMPLEMENTATION_TRACE_INTEGRITY_DEBATE_PROFILE_ID,
    model_option_id: providerModelOptionId(PAPER_IMPLEMENTATION_TRACE_INTEGRITY_DEBATE_PROFILE_ID, providerId),
    target_ref: ref('claim_candidate', 'claim-candidate-http-1'),
    target_version_id: 'claim-candidate-http-1@v1',
    input_snapshot_ref: ref('implementation_input_snapshot', 'input-snapshot-http-1'),
    input_snapshot_hash: hash('input-snapshot-http-1'),
    reviewed_statement_packet_ref: ref('trace_reviewed_statement_packet', 'statement-packet-http-1'),
    reviewed_statement_packet_hash: hash('statement-packet-http-1'),
    reviewed_statement_refs: [ref('reviewed_statement', 'statement-http-1')],
    reviewed_statement_packets: [{
      statement_ref: ref('reviewed_statement', 'statement-http-1'),
      statement_hash: hash('statement-http-1-text'),
      statement_text: 'HTTP canary claim links benchmark evidence to the implementation result.',
      semantic_role: 'result_claim',
    }],
    // D2-core: three source refs pin this HTTP fixture (incl. the live canary)
    // to the STANDARD tier, keeping the historical four-role assertions exact.
    source_refs: [
      ref('run_evidence_unit', 'run-evidence-unit-http-1'),
      ref('claim_trace_packet', 'claim-trace-packet-http-1'),
      ref('result_interpretation_packet', 'result-packet-http-1'),
    ],
    source_hashes: [
      hash('run-evidence-unit-http-1'),
      hash('claim-trace-packet-http-1'),
      hash('result-packet-http-1'),
    ],
    source_packets: [{
      source_ref: ref('run_evidence_unit', 'run-evidence-unit-http-1'),
      source_hash: hash('run-evidence-unit-http-1'),
      source_family: 'run_evidence',
      freshness_status: 'fresh',
      evidence_role: 'primary_result',
      content_summary: 'HTTP route fixture evidence supports the benchmark result claim.',
      source_excerpt: 'benchmark evidence supports the result claim',
    }, {
      source_ref: ref('claim_trace_packet', 'claim-trace-packet-http-1'),
      source_hash: hash('claim-trace-packet-http-1'),
      source_family: 'claim_trace_packet',
      freshness_status: 'fresh',
      evidence_role: 'lineage',
      content_summary: 'Claim trace packet carries the claim-to-run lineage.',
      source_excerpt: 'claim lineage includes the benchmark validation runs',
    }, {
      source_ref: ref('result_interpretation_packet', 'result-packet-http-1'),
      source_hash: hash('result-packet-http-1'),
      source_family: 'result_packet',
      freshness_status: 'fresh',
      evidence_role: 'non_primary_interpretation',
      content_summary: 'Result interpretation packet, labeled non-primary evidence.',
      source_excerpt: 'interpretation: the benchmark gain is attributed to the method',
    }],
    preflight_blocker_codes: [],
  };
}

function shouldRunLiveTraceIntegrityCanary(): boolean {
  return shouldRunLiveProviderCanary('T114_TRACE_INTEGRITY_PROVIDER_CANARY_LIVE');
}

function shouldRunLiveProviderCanary(flagName: string): boolean {
  if (
    process.env[flagName] !== '1'
    || process.env.BACKEND_TEST_PRESERVE_REAL_ENV !== '1'
  ) {
    return false;
  }
  const providerId = liveProviderId();
  return providerId === 'dashscope'
    ? Boolean(process.env.DASHSCOPE_API_KEY?.trim())
    : Boolean(process.env.OPENAI_API_KEY?.trim());
}

function shouldRunLiveProviderFailClosedCanary(): boolean {
  return process.env.T114_PROVIDER_FAIL_CLOSED_CANARY_LIVE === '1'
    && process.env.BACKEND_TEST_PRESERVE_REAL_ENV === '1';
}

function shouldRunRuntimePrismaSmoke(): boolean {
  return process.env.T114_RUNTIME_PRISMA_SMOKE === '1'
    && Boolean(process.env.DATABASE_URL?.trim());
}

async function assertRuntimePrismaSmokeDatabaseReady(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  assert.ok(databaseUrl, 'DATABASE_URL is required for T-114 Prisma runtime HTTP smoke.');
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    await prisma.$queryRaw`SELECT 1`;
    await prisma.$queryRaw`SELECT 1 FROM "PaperImplementationRuntimeArtifact" LIMIT 1`;
    await prisma.$queryRaw`SELECT 1 FROM "PaperImplementationRuntimeAdmissionRecord" LIMIT 1`;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    assert.fail([
      'DATABASE_URL for T-114 Prisma runtime HTTP smoke must point at a reachable Postgres database with repo migrations applied.',
      `Underlying Prisma error: ${message}`,
    ].join(' '));
  } finally {
    await prisma.$disconnect();
  }
}

function liveProviderId(): 'openai' | 'dashscope' {
  return process.env.PAPER_IMPLEMENTATION_PROVIDER_CANARY_PROVIDER_ID === 'dashscope'
    ? 'dashscope'
    : 'openai';
}

function liveFailClosedGateway(): BackendLlmGateway {
  return new BackendLlmGateway({
    defaultTimeoutMs: 10_000,
    defaultMaxRetries: 0,
  });
}

function installInvalidProviderKey(
  providerId: 'openai' | 'dashscope',
): Record<string, string | undefined> {
  const previousEnv = {
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    DASHSCOPE_API_KEY: process.env.DASHSCOPE_API_KEY,
  };
  if (providerId === 'dashscope') {
    process.env.DASHSCOPE_API_KEY = 't114-invalid-dashscope-provider-key';
    return previousEnv;
  }
  process.env.OPENAI_API_KEY = 'sk-t114-invalid-openai-provider-key';
  return previousEnv;
}

function p1RunPayload(kind: 'claim' | 'dossier', providerId: 'openai' | 'dashscope' = 'openai') {
  const claim = kind === 'claim';
  const profileId = claim
    ? PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID
    : PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID;
  return {
    run_id: claim ? 'claim-boundary-http-run-1' : 'dossier-readiness-http-run-1',
    run_mode: 'product',
    execution_mode: 'provider_llm',
    model_profile_id: profileId,
    model_option_id: providerModelOptionId(profileId, providerId),
    target_ref: claim
      ? ref('result_interpretation_packet', 'result-packet-http-1')
      : ref('implementation_dossier', 'dossier-http-1'),
    target_version_id: 'target-http-1@v1',
    input_snapshot_ref: ref('implementation_input_snapshot', 'input-snapshot-http-1'),
    input_snapshot_hash: hash('input-snapshot-http-1'),
    // T-124 G4.6 structural context: every id the service assembles into the
    // Create*Request is a declared source ref.
    source_refs: claim
      ? [
        ref('result_interpretation_packet', 'result-packet-http-1'),
        ref('claim_trace_packet', 'claim-trace-packet-http-1'),
        ref('claim_candidate', 'claim-candidate-http-1'),
        ref('trace_manifest', 'trace-manifest-http-claim-1'),
        // T-124 G5 FIX-A items 2/3/4: the strong claim's evidence support REU and
        // its human confirmation must be DECLARED source refs — the slot prechecks
        // fence proposal refs to the declared set and require a confirmation ref
        // for claim_strength=strong.
        ref('run_evidence_unit', 'run-evidence-unit-http-1'),
        ref('human_confirmation_record', 'human-confirmation-http-1'),
      ]
      : [
        ref('claim_candidate', 'claim-candidate-http-1'),
        ref('claim_trace_packet', 'claim-trace-packet-http-1'),
        ref('result_interpretation_packet', 'result-packet-http-1'),
        ref('trace_manifest', 'trace-manifest-http-dossier-1'),
        // T-124 G5 FIX-A item 2: a ready_for_writing dossier requires a declared
        // readiness gate_result source ref.
        ref('gate_result', 'gate-result-http-1'),
      ],
    source_hashes: claim
      ? [
        hash('result-packet-http-1'),
        hash('claim-trace-packet-http-1'),
        hash('claim-candidate-http-1'),
        hash('trace-manifest-http-claim-1'),
        hash('run-evidence-unit-http-1'),
        hash('human-confirmation-http-1'),
      ]
      : [
        hash('claim-candidate-http-1'),
        hash('claim-trace-packet-http-1'),
        hash('result-packet-http-1'),
        hash('trace-manifest-http-dossier-1'),
        hash('gate-result-http-1'),
      ],
    preflight_blocker_codes: [],
  };
}

function resultAnalysisRunPayload(providerId: 'openai' | 'dashscope' = 'openai') {
  return {
    run_id: 'result-analysis-http-run-1',
    run_mode: 'product',
    execution_mode: 'provider_llm',
    model_profile_id: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROFILE_ID,
    model_option_id: providerModelOptionId(PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROFILE_ID, providerId),
    target_ref: ref('validation_cycle', 'validation-cycle-http-1'),
    target_version_id: 'validation-cycle-http-1@v1',
    input_snapshot_ref: ref('implementation_input_snapshot', 'input-snapshot-http-1'),
    input_snapshot_hash: hash('input-snapshot-http-1'),
    // T-124 G4.6 structural context refs (service-assembled Create request).
    source_refs: [
      ref('run_evidence_unit', 'run-evidence-unit-http-1'),
      ref('result_validation_report', 'result-validation-report-http-1'),
      ref('result_interpretation_packet', RESULT_PACKET_ID),
      ref('trace_manifest', RESULT_TRACE_MANIFEST_ID),
      ref('metric', RESULT_METRIC_ID),
    ],
    source_hashes: [
      hash('run-evidence-unit-http-1'),
      hash('result-validation-report-http-1'),
      hash(RESULT_PACKET_ID),
      hash(RESULT_TRACE_MANIFEST_ID),
      hash(RESULT_METRIC_ID),
    ],
    preflight_blocker_codes: [],
  };
}

function routePlanningRunPayload(
  kind: 'architecture' | 'skeptic',
  providerId: 'openai' | 'dashscope' = 'openai',
  admittedRouteProposal?: { ref: TopicSelectionFunctionalRef; hash: string },
) {
  const architecture = kind === 'architecture';
  const profileId = architecture
    ? PAPER_IMPLEMENTATION_ROUTE_ARCHITECTURE_PROFILE_ID
    : PAPER_IMPLEMENTATION_ROUTE_SKEPTIC_REVIEW_PROFILE_ID;
  return {
    run_id: architecture ? 'route-architecture-http-run-1' : 'route-skeptic-http-run-1',
    run_mode: 'product',
    execution_mode: 'provider_llm',
    model_profile_id: profileId,
    model_option_id: providerModelOptionId(profileId, providerId),
    target_ref: ref('implementation_input_snapshot', 'input-snapshot-http-1'),
    target_version_id: 'input-snapshot-http-1@v1',
    input_snapshot_ref: ref('implementation_input_snapshot', 'input-snapshot-http-1'),
    input_snapshot_hash: hash('input-snapshot-http-1'),
    source_refs: [
      ref('implementation_input_snapshot', 'input-snapshot-http-1'),
      ref('trace_manifest', 'trace-manifest-route-http-1'),
      ref('literature_evidence', 'literature-evidence-route-http-1'),
    ],
    source_hashes: [
      hash('input-snapshot-http-1'),
      hash('trace-manifest-route-http-1'),
      hash('literature-evidence-route-http-1'),
    ],
    admitted_route_proposal_artifact_ref: architecture
      ? null
      : admittedRouteProposal?.ref ?? ref('route_architecture_runtime_artifact', 'route-architecture-final-http-1'),
    admitted_route_proposal_artifact_hash: architecture
      ? null
      : admittedRouteProposal?.hash ?? hash('route-architecture-final-http-1'),
    reviewed_candidate_keys: architecture ? [] : ['exploratory-route-candidate'],
    secondary_route_candidate_refs: architecture
      ? []
      : [ref('technical_route_candidate', 'technical-route-secondary-http-1')],
    preflight_blocker_codes: [],
  };
}

function validationCyclePlanningRunPayload(
  providerId: 'openai' | 'dashscope' = 'openai',
  lineage?: PaperImplementationSeededRouteLineage,
) {
  return {
    run_id: 'validation-cycle-planning-http-run-1',
    run_mode: 'product',
    execution_mode: 'provider_llm',
    model_profile_id: PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_PROFILE_ID,
    model_option_id: providerModelOptionId(PAPER_IMPLEMENTATION_VALIDATION_CYCLE_PLANNING_PROFILE_ID, providerId),
    target_ref: ref('technical_route_candidate', 'technical-route-candidate-http-1'),
    target_version_id: 'technical-route-candidate-http-1@v1',
    input_snapshot_ref: ref('implementation_input_snapshot', 'input-snapshot-http-1'),
    input_snapshot_hash: hash('input-snapshot-http-1'),
    source_refs: [
      ref('route_architecture_runtime_artifact', 'route-architecture-final-http-1'),
      ref('route_skeptic_review_runtime_artifact', 'route-skeptic-final-http-1'),
      ref('trace_manifest', 'trace-manifest-route-http-1'),
    ],
    source_hashes: [
      hash('route-architecture-final-http-1'),
      hash('route-skeptic-final-http-1'),
      hash('trace-manifest-route-http-1'),
    ],
    admitted_route_proposal_artifact_ref: lineage?.routeProposalRef
      ?? ref('route_architecture_runtime_artifact', 'route-architecture-final-http-1'),
    admitted_route_proposal_artifact_hash: lineage?.routeProposalHash ?? hash('route-architecture-final-http-1'),
    admitted_route_skeptic_artifact_ref: lineage?.routeSkepticRef
      ?? ref('route_skeptic_review_runtime_artifact', 'route-skeptic-final-http-1'),
    admitted_route_skeptic_artifact_hash: lineage?.routeSkepticHash ?? hash('route-skeptic-final-http-1'),
    reviewed_candidate_keys: ['exploratory-route-candidate'],
    secondary_route_candidate_refs: [ref('technical_route_candidate', 'technical-route-secondary-http-1')],
    preflight_blocker_codes: [],
  };
}

function feasibilityPlanningRunPayload(
  providerId: 'openai' | 'dashscope' = 'openai',
  lineage?: PaperImplementationSeededValidationLineage,
) {
  return {
    run_id: 'feasibility-planning-http-run-1',
    run_mode: 'product',
    execution_mode: 'provider_llm',
    model_profile_id: PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_PROFILE_ID,
    model_option_id: providerModelOptionId(PAPER_IMPLEMENTATION_FEASIBILITY_PLANNING_PROFILE_ID, providerId),
    target_ref: ref('validation_cycle_candidate', 'validation-cycle-candidate-http-1'),
    target_version_id: 'validation-cycle-candidate-http-1@v1',
    input_snapshot_ref: ref('implementation_input_snapshot', 'input-snapshot-http-1'),
    input_snapshot_hash: hash('input-snapshot-http-1'),
    source_refs: [
      ref('validation_cycle_planning_runtime_artifact', 'validation-cycle-final-http-1'),
      ref('route_architecture_runtime_artifact', 'route-architecture-final-http-1'),
      ref('route_skeptic_review_runtime_artifact', 'route-skeptic-final-http-1'),
      ref('trace_manifest', 'trace-manifest-feasibility-http-1'),
    ],
    source_hashes: [
      hash('validation-cycle-final-http-1'),
      hash('route-architecture-final-http-1'),
      hash('route-skeptic-final-http-1'),
      hash('trace-manifest-feasibility-http-1'),
    ],
    admitted_validation_cycle_artifact_ref: lineage?.validationCycleRef
      ?? ref('validation_cycle_planning_runtime_artifact', 'validation-cycle-final-http-1'),
    admitted_validation_cycle_artifact_hash: lineage?.validationCycleHash ?? hash('validation-cycle-final-http-1'),
    admitted_route_proposal_artifact_ref: lineage?.routeProposalRef
      ?? ref('route_architecture_runtime_artifact', 'route-architecture-final-http-1'),
    admitted_route_proposal_artifact_hash: lineage?.routeProposalHash ?? hash('route-architecture-final-http-1'),
    admitted_route_skeptic_artifact_ref: lineage?.routeSkepticRef
      ?? ref('route_skeptic_review_runtime_artifact', 'route-skeptic-final-http-1'),
    admitted_route_skeptic_artifact_hash: lineage?.routeSkepticHash ?? hash('route-skeptic-final-http-1'),
    reviewed_cycle_candidate_keys: ['exploratory-cycle-candidate'],
    reviewed_route_candidate_keys: ['exploratory-route-candidate'],
    secondary_route_candidate_refs: [ref('technical_route_candidate', 'technical-route-secondary-http-1')],
    secondary_validation_cycle_refs: [ref('validation_cycle', 'validation-cycle-secondary-http-1')],
    secondary_feasibility_probe_refs: [],
    preflight_blocker_codes: [],
  };
}

function crossBoardSynthesisRunPayload(providerId: 'openai' | 'dashscope' = 'openai') {
  return {
    run_id: 'cross-board-synthesis-http-run-1',
    run_mode: 'product',
    execution_mode: 'provider_llm',
    model_profile_id: PAPER_IMPLEMENTATION_CROSS_BOARD_SYNTHESIS_PROFILE_ID,
    model_option_id: providerModelOptionId(PAPER_IMPLEMENTATION_CROSS_BOARD_SYNTHESIS_PROFILE_ID, providerId),
    target_ref: ref('motive_evidence_board_version', 'board-version-http-1'),
    target_version_id: 'board-version-http-1@v1',
    input_snapshot_ref: ref('implementation_input_snapshot', 'input-snapshot-http-1'),
    input_snapshot_hash: hash('input-snapshot-http-1'),
    source_refs: [
      ref('motive_evidence_board_version', 'board-version-http-1'),
      ref('motive_evidence_board_version', 'board-version-http-2'),
      ref('trace_manifest', 'trace-manifest-cross-board-http-1'),
    ],
    source_hashes: [
      hash('board-version-http-1'),
      hash('board-version-http-2'),
      hash('trace-manifest-cross-board-http-1'),
    ],
    board_anchors: [
      crossBoardAnchor('1'),
      crossBoardAnchor('2'),
    ],
    reviewed_board_version_refs: [
      ref('motive_evidence_board_version', 'board-version-http-1'),
      ref('motive_evidence_board_version', 'board-version-http-2'),
    ],
    reviewed_conflict_refs: [ref('motive_board_conflict', 'conflict-http-1')],
    reviewed_challenge_refs: [ref('motive_board_challenge', 'challenge-http-1')],
    evidence_transfer_binding_refs: [ref('evidence_transfer_binding', 'transfer-binding-http-1')],
    reuse_policy: {
      require_transfer_binding_for_viable_reuse: true,
      allow_blocked_reuse_without_transfer_binding: true,
    },
    secondary_cross_board_review_refs: [ref('cross_board_review', 'cross-board-review-http-1')],
    secondary_evidence_transfer_binding_refs: [ref('evidence_transfer_binding', 'transfer-binding-http-1')],
    secondary_motive_assertion_refs: [ref('motive_assertion', 'motive-assertion-http-1')],
    secondary_evidence_binding_refs: [ref('evidence_binding', 'evidence-binding-http-1')],
    secondary_route_refs: [ref('technical_route_candidate', 'technical-route-http-1')],
    secondary_experiment_refs: [ref('experiment_run', 'experiment-run-http-1')],
    preflight_blocker_codes: [],
  };
}

function evidenceBoardCurationRunPayload(providerId: 'openai' | 'dashscope' = 'openai') {
  return {
    run_id: 'evidence-board-curation-http-run-1',
    run_mode: 'product',
    execution_mode: 'provider_llm',
    model_profile_id: PAPER_IMPLEMENTATION_EVIDENCE_BOARD_CURATION_PROFILE_ID,
    model_option_id: providerModelOptionId(PAPER_IMPLEMENTATION_EVIDENCE_BOARD_CURATION_PROFILE_ID, providerId),
    curation_mode: 'curate_existing_board',
    target_ref: ref('motive_evidence_board_version', 'board-version-http-1'),
    target_version_id: 'board-version-http-1@v1',
    target_motive_ref: ref('core_motive', 'core-motive-http-1'),
    target_core_motive_version_ref: ref('core_motive_version', 'core-motive-version-http-1'),
    target_board_ref: ref('motive_evidence_board_version', 'board-version-http-1'),
    target_board_hash: hash('board-version-http-1'),
    target_assertion_refs: [ref('motive_assertion', 'assertion-http-1')],
    input_snapshot_ref: ref('implementation_input_snapshot', 'input-snapshot-http-1'),
    input_snapshot_hash: hash('input-snapshot-http-1'),
    source_refs: [
      ref('source_locator', 'source-locator-http-1'),
      ref('citation_candidate', 'citation-candidate-http-1'),
      ref('evidence_unit', 'evidence-http-1'),
    ],
    source_hashes: [
      hash('source-locator-http-1'),
      hash('citation-candidate-http-1'),
      hash('evidence-http-1'),
    ],
    source_context_packets: [{
      packet_ref: ref('source_context_packet', 'source-context-packet-http-1'),
      packet_hash: hash('source-context-packet-http-1'),
      source_ref: ref('source_locator', 'source-locator-http-1'),
      source_hash: hash('source-locator-http-1'),
      evidence_kind: 'source_locator',
      content_summary: 'HTTP fixture locator points to a concrete paper section and line range.',
      key_facts: [
        'The source locator is primary review material only.',
        'The runtime cannot create evidence bindings.',
      ],
      covered_evidence_refs: [],
      covered_source_locator_refs: [ref('source_locator', 'source-locator-http-1')],
      covered_citation_candidate_refs: [],
      covered_trace_manifest_refs: [],
    }],
    trace_manifest_refs: [ref('trace_manifest', 'trace-manifest-evidence-board-http-1')],
    trace_manifest_hashes: [hash('trace-manifest-evidence-board-http-1')],
    source_locator_refs: [ref('source_locator', 'source-locator-http-1')],
    citation_candidate_refs: [ref('citation_candidate', 'citation-candidate-http-1')],
    reviewed_citation_candidate_refs: [ref('citation_candidate', 'citation-candidate-http-1')],
    evidence_refs: [
      ref('evidence_unit', 'evidence-http-1'),
      ref('evidence_unit', 'existing-bound-evidence-http-1'),
    ],
    existing_evidence_binding_refs: [ref('evidence_binding', 'existing-binding-http-1')],
    existing_bound_evidence_refs: [ref('evidence_unit', 'existing-bound-evidence-http-1')],
    accepted_risk_refs: [ref('accepted_risk', 'accepted-risk-http-1')],
    freshness_policy: {
      stale_evidence_requires_gap_candidate: true,
      unreviewed_citation_requires_gap_candidate: true,
      duplicate_existing_binding_requires_gap_candidate: true,
    },
    secondary_evidence_transfer_binding_refs: [ref('evidence_transfer_binding', 'transfer-binding-http-1')],
    secondary_cross_board_review_refs: [ref('cross_board_review', 'cross-board-review-http-1')],
    secondary_trace_repair_queue_refs: [],
    preflight_blocker_codes: [],
  };
}

function motiveDecompositionRunPayload(providerId: 'openai' | 'dashscope' = 'openai') {
  return {
    run_id: 'motive-decomposition-http-run-1',
    run_mode: 'product',
    execution_mode: 'provider_llm',
    model_profile_id: PAPER_IMPLEMENTATION_MOTIVE_DECOMPOSITION_PROFILE_ID,
    model_option_id: providerModelOptionId(PAPER_IMPLEMENTATION_MOTIVE_DECOMPOSITION_PROFILE_ID, providerId),
    decomposition_mode: 'decompose_existing_assertions',
    target_ref: ref('core_motive_version', 'core-motive-version-http-1'),
    target_version_id: 'core-motive-version-http-1@v1',
    target_motive_ref: ref('core_motive', 'core-motive-http-1'),
    target_core_motive_version_ref: ref('core_motive_version', 'core-motive-version-http-1'),
    target_assertion_refs: [ref('motive_assertion', 'assertion-http-1')],
    input_snapshot_ref: ref('implementation_input_snapshot', 'input-snapshot-http-1'),
    input_snapshot_hash: hash('input-snapshot-http-1'),
    source_refs: [
      ref('source_locator', 'source-locator-motive-decomposition-http-1'),
      ref('citation_candidate', 'citation-candidate-motive-decomposition-http-1'),
      ref('evidence_unit', 'evidence-motive-decomposition-http-1'),
    ],
    source_hashes: [
      hash('source-locator-motive-decomposition-http-1'),
      hash('citation-candidate-motive-decomposition-http-1'),
      hash('evidence-motive-decomposition-http-1'),
    ],
    assertion_context_packets: [{
      packet_ref: ref('assertion_context_packet', 'assertion-context-packet-motive-decomposition-http-1'),
      packet_hash: hash('assertion-context-packet-motive-decomposition-http-1'),
      assertion_ref: ref('motive_assertion', 'assertion-http-1'),
      assertion_hash: hash('assertion-http-1'),
      assertion_text: 'The retrieval grounding component reduces unsupported generated claims.',
      scope_boundary_summary: 'Scope is limited to source-backed retrieval grounding behavior.',
      covered_evidence_refs: [ref('evidence_unit', 'evidence-motive-decomposition-http-1')],
      covered_trace_manifest_refs: [ref('trace_manifest', 'trace-manifest-motive-decomposition-http-1')],
      covered_source_refs: [ref('source_locator', 'source-locator-motive-decomposition-http-1')],
    }],
    trace_manifest_refs: [ref('trace_manifest', 'trace-manifest-motive-decomposition-http-1')],
    trace_manifest_hashes: [hash('trace-manifest-motive-decomposition-http-1')],
    source_locator_refs: [ref('source_locator', 'source-locator-motive-decomposition-http-1')],
    citation_candidate_refs: [ref('citation_candidate', 'citation-candidate-motive-decomposition-http-1')],
    evidence_refs: [ref('evidence_unit', 'evidence-motive-decomposition-http-1')],
    accepted_risk_refs: [ref('accepted_risk', 'accepted-risk-motive-decomposition-http-1')],
    admitted_upstream_artifact_refs: [
      ref('paper_implementation_runtime_artifact', 'evidence-board-final-motive-decomposition-http-1'),
    ],
    admitted_upstream_artifact_hashes: [hash('evidence-board-final-motive-decomposition-http-1')],
    preflight_blocker_codes: [],
  };
}

function experimentPlanningRunPayload(kind: 'design' | 'critique', providerId: 'openai' | 'dashscope' = 'openai') {
  const design = kind === 'design';
  const profileId = design
    ? PAPER_IMPLEMENTATION_EXPERIMENT_DESIGN_PROFILE_ID
    : PAPER_IMPLEMENTATION_EXPERIMENT_CRITIQUE_PROFILE_ID;
  return {
    run_id: design ? 'experiment-design-http-run-1' : 'experiment-critique-http-run-1',
    run_mode: 'product',
    execution_mode: 'provider_llm',
    model_profile_id: profileId,
    model_option_id: providerModelOptionId(profileId, providerId),
    target_ref: ref('validation_cycle', 'validation-cycle-http-1'),
    target_version_id: 'validation-cycle-http-1@v1',
    input_snapshot_ref: ref('implementation_input_snapshot', 'input-snapshot-http-1'),
    input_snapshot_hash: hash('input-snapshot-http-1'),
    source_refs: [
      ref('technical_route_candidate', 'route-candidate-http-1'),
      ref('feasibility_probe', 'feasibility-probe-http-1'),
      ref('experiment_plan_light', 'experiment-plan-light-http-1'),
    ],
    source_hashes: [
      hash('route-candidate-http-1'),
      hash('feasibility-probe-http-1'),
      hash('experiment-plan-light-http-1'),
    ],
    source_context_packets: experimentPlanningSourceContextPackets(),
    preflight_blocker_codes: [],
  };
}

function experimentPlanningSourceContextPackets() {
  return [
    {
      source_ref: ref('technical_route_candidate', 'route-candidate-http-1'),
      evidence_kind: 'technical_route_candidate',
      content_summary: 'HTTP fixture route uses a bounded RAG runtime evaluation with separated confirmatory and exploratory branches.',
      key_facts: [
        'Confirmatory branch evaluates a frozen validation split against a baseline.',
        'Exploratory branch is advisory and cannot alter confirmatory pass/fail.',
      ],
    },
    {
      source_ref: ref('experiment_plan_light', 'experiment-plan-light-http-1'),
      evidence_kind: 'experiment_plan_light',
      content_summary: 'HTTP fixture plan includes dataset, baseline, code, config, metric, budget, and stop-condition references.',
      key_facts: [
        'The plan has no WorkOrder creation side effect.',
        'The critique may approve when all required dimensions are covered.',
      ],
    },
  ];
}

function providerModelOptionId(profileId: string, providerId: 'openai' | 'dashscope'): string {
  return providerId === 'dashscope'
    ? `${profileId}.dashscope-thinking-budget`
    : `${profileId}.openai-balanced`;
}

function p1ReviewRoleOutput(roleSlotId: string): PaperImplementationP1RuntimeReviewRoleOutput {
  const claim = roleSlotId.startsWith('claim_boundary_review');
  const final = roleSlotId.endsWith('final');
  return {
    role_slot_id: roleSlotId as PaperImplementationP1RuntimeReviewRoleOutput['role_slot_id'],
    role_status: 'passed',
    summary: `HTTP P1 runtime role output for ${roleSlotId}.`,
    cited_source_refs: claim
      ? [ref('result_interpretation_packet', 'result-packet-http-1')]
      : [ref('claim_candidate', 'claim-candidate-http-1')],
    blocker_codes: [],
    warning_codes: [],
    // T-124 G4.6: the final adjudicator emits its typed SEMANTIC proposal; the
    // runtime service assembles the Create*Request from the request context.
    claim_proposal: final && claim ? httpClaimProposal() : null,
    dossier_proposal: final && !claim ? httpDossierProposal() : null,
    scenario_outputs: final && !claim
      ? [{ scenario_id: 'ready_for_writing', disposition: 'preferred' }]
      : [],
  };
}

/** The HTTP claim adjudicator's typed semantic proposal (assembly input). */
function httpClaimProposal(): NonNullable<PaperImplementationP1RuntimeReviewRoleOutput['claim_proposal']> {
  return buildClaimCandidateProposal({
    claim_statement: 'Bounded HTTP parity claim within the probed scale and committed task set.',
    support_refs: [ref('run_evidence_unit', 'run-evidence-unit-http-1')],
    scope: {
      population_scope: 'HTTP downstream adaptation of a Transformer language model.',
      method_scope: 'Parameter-efficient adaptation vs reproduced full fine-tuning.',
      dataset_scope: 'Committed HTTP benchmark subset.',
      metric_scope: 'Per-task primary metric, trainable parameter count, inference latency.',
      negative_scope_notes: [],
      excluded_scope_notes: ['No claim beyond the probed setting.'],
    },
  });
}

/** The HTTP dossier adjudicator's typed semantic proposal (assembly input). */
function httpDossierProposal(): NonNullable<PaperImplementationP1RuntimeReviewRoleOutput['dossier_proposal']> {
  return buildDossierReadinessProposal({
    experiment_limitations: ['Results at the probed scale on the committed tasks only.'],
    admitted_claim_refs: [ref('claim_candidate', 'claim-candidate-http-1')],
  });
}

/**
 * T-124 S3 复审 F5-1 (narrowed by G4.6): the provider wire shape of a P1 role
 * output — canonical output with `scenario_outputs` replaced by its JSON-string
 * carrier. The typed proposal blocks ride the wire directly; the runtime
 * service canonicalizes the scenario carrier back before recording.
 */
function p1WireReviewRoleOutput(roleSlotId: string): Record<string, unknown> {
  const { scenario_outputs: scenarios, ...rest } = p1ReviewRoleOutput(roleSlotId);
  return {
    ...rest,
    scenario_output_jsons: (scenarios ?? []).map((scenario) => JSON.stringify(scenario)),
  };
}

function resultAnalysisRoleOutput(
  overrides: Partial<PaperImplementationResultAnalysisRoleOutput> = {},
): PaperImplementationResultAnalysisRoleOutput {
  return {
    role_slot_id: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_ROLE_SLOT_ID,
    role_status: 'passed',
    summary: 'HTTP result analysis runtime produced bounded interpretation scenarios.',
    cited_source_refs: [
      ref('run_evidence_unit', RESULT_RUN_EVIDENCE_UNIT_ID),
      ref('result_validation_report', RESULT_VALIDATION_REPORT_ID),
    ],
    blocker_codes: [],
    warning_codes: [],
    scenario_outputs: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SCENARIO_KINDS.map((kind) => ({
      scenario_id: `${kind}_scenario_http_1`,
      scenario_kind: kind,
      summary: `${kind} interpretation scenario with bounded claim implications.`,
      support_refs: [ref('run_evidence_unit', RESULT_RUN_EVIDENCE_UNIT_ID)],
      challenge_refs: [ref('result_validation_report', RESULT_VALIDATION_REPORT_ID)],
      limitation_refs: [ref('limitation', 'limitation-http-1')],
      forbidden_overclaims: ['broad generalization'],
      recommended_claim_refs: [ref('claim_candidate', `${kind}-claim-candidate-http-1`)],
      required_followup_refs: [ref('validation_feedback_item', `${kind}-followup-http-1`)],
    })),
    // T-124 G4.6: typed SEMANTIC blocks; the runtime service assembles the
    // CreateResultInterpretationPacketRequest from the request context.
    interpretation: {
      result_summary: 'The trusted run supports the bounded assertion.',
      supports_assertion_refs: [ref('motive_assertion', 'motive-assertion-http-1')],
      challenges_assertion_refs: [],
      unexpected_findings: [],
      failed_run_refs: [],
      inconclusive_run_refs: [],
      stale_or_invalidated_evidence_refs: [],
      failed_runs_accounted_for: true,
      inconclusive_runs_accounted_for: true,
      exploratory_confirmatory_separated: true,
    },
    reliability: {
      failed_runs_retained: true,
      confound_refs: [],
      limitation_refs: [ref('limitation', 'limitation-http-1')],
      reliability_notes: [],
    },
    claim_implications: {
      allowed_claim_ceiling: 'moderate',
      forbidden_overclaims: ['broad generalization'],
      recommended_claim_refs: [],
      required_followup_refs: [],
    },
    ...overrides,
  };
}

function crossBoardAnchor(id: '1' | '2'): PaperImplementationCrossBoardAnchor {
  return {
    board_version_ref: ref('motive_evidence_board_version', `board-version-http-${id}`),
    board_version_hash: hash(`board-version-http-${id}`),
    motive_ref: ref('core_motive', `core-motive-http-${id}`),
    core_motive_version_ref: ref('core_motive_version', `core-motive-version-http-${id}`),
    trace_manifest_ref: ref('trace_manifest', `trace-manifest-cross-board-http-${id}`),
    trace_manifest_hash: hash(`trace-manifest-cross-board-http-${id}`),
    evidence_binding_refs: [ref('evidence_binding', `evidence-binding-http-${id}`)],
    source_locator_refs: [ref('source_locator', `source-locator-http-${id}`)],
    conflict_refs: id === '1' ? [ref('motive_board_conflict', 'conflict-http-1')] : [],
    challenge_refs: id === '1' ? [ref('motive_board_challenge', 'challenge-http-1')] : [],
    freshness_status: 'fresh',
  };
}

function restoreEnv(previousEnv: Record<string, string | undefined>): void {
  for (const [key, value] of Object.entries(previousEnv)) {
    if (value === undefined) {
      delete process.env[key];
      continue;
    }
    process.env[key] = value;
  }
}

function telemetry(request: LlmStructuredOutputRequest): LlmCallTelemetry {
  return {
    provider_id: request.model.providerId,
    model_id: request.model.modelId,
    profile_id: request.model.profileId ?? null,
    prompt_template_id: request.prompt.promptTemplateId,
    prompt_template_version: request.prompt.version,
    elapsed_ms: 10,
    request_count: 1,
    retry_count: 0,
    timeout_count: 0,
    rate_limit_count: 0,
    input_tokens: null,
    output_tokens: null,
    embedding_input_tokens: null,
    total_tokens: null,
    cost_usd: null,
    provider_side_cache_hit: null,
    provider_side_cache_read_tokens: null,
    provider_side_cache_write_tokens: null,
  };
}

function ref(refType: string, refId: string): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    version_id: `${refId}@v1`,
    title_card_id: TITLE_CARD_ID,
  };
}

function hash(seed: string): string {
  return createHash('sha256').update(seed).digest('hex');
}

function scientificHash(seed: string): string {
  return `sha256:${hash(seed)}`;
}
