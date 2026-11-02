import assert from 'node:assert/strict';
import test from 'node:test';

import type {
  ExperimentFoundationReadinessAttestationV2,
  ExperimentFoundationV2AssetType,
  ExperimentFoundationV2ExactAssetRevisionRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-v2-contracts';
import {
  serverHashExperimentV2SemanticContent,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import type {
  PaperImplementationExperimentV2AdmissionRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-v2-contracts';

import { AppError } from '../errors/app-error.js';
import {
  InMemoryExperimentFoundationExperimentSpineV2Repository,
  InMemoryPaperImplementationExperimentSpineV2Repository,
} from '../repositories/in-memory-experiment-spine-v2-repository.js';
import {
  ExperimentFoundationV2AcknowledgementService,
  ACKNOWLEDGEMENT_CONSUMER,
} from './experiment-foundation-v2-acknowledgement-service.js';
import {
  ExperimentFoundationV2MaterializationService,
  type ExperimentFoundationV2ExactReadinessResolution,
} from './experiment-foundation-v2-materialization-service.js';
import { ExperimentV2IntegrationRelayService } from './experiment-v2-integration-relay-service.js';
import {
  PaperImplementationExperimentV2AdmissionService,
  type PaperImplementationExperimentV2ScopeReader,
} from './paper-implementation-experiment-v2-admission-service.js';
import { PaperImplementationExperimentV2HeadService } from './paper-implementation-experiment-v2-head-service.js';

const PROJECT_ID = 'implementation-project-d19';
const CYCLE_ID = 'validation-cycle-d19';
const SERVER_ACTOR = 'system:paper-implementation-experiment-v2-admission';
const BASE_TIME = '2026-07-13T12:00:00.000Z';
const OPEN_CYCLE_LOOKUP = {
  async isCycleClosed() {
    return false;
  },
};

function hash(label: string): string {
  return serverHashExperimentV2SemanticContent({
    record_kind: 'D19TestFixture',
    schema_version: 'v1',
    hash_profile: 'ef-asset-semantic-json@v1',
    content: { label },
  });
}

function ids(namespace: string) {
  let sequence = 0;
  return (prefix: string) => `${namespace}_${prefix}_${++sequence}`;
}

function asset(
  assetType: ExperimentFoundationV2AssetType,
  ordinal: number,
): ExperimentFoundationV2ExactAssetRevisionRef {
  return {
    asset_type: assetType,
    logical_id: `${assetType.toLowerCase()}-${ordinal}`,
    revision_id: `${assetType.toLowerCase()}-revision-${ordinal}`,
    revision_sequence: 1,
    content_hash: hash(`${assetType}-${ordinal}`),
  };
}

function dependencies(): ExperimentFoundationV2ExactAssetRevisionRef[] {
  return [
    asset('Dataset', 1),
    asset('Dataset', 2),
    asset('DataPolicy', 1),
    asset('DataPolicy', 2),
    ...Array.from({ length: 17 }, (_, index) => asset('MetricDefinition', index + 1)),
    asset('Benchmark', 1),
    asset('EvaluationProtocol', 1),
  ];
}

function readinessFor(
  orderedDependencies: ExperimentFoundationV2ExactAssetRevisionRef[],
): ExperimentFoundationV2ExactReadinessResolution {
  const target = orderedDependencies.find(
    (dependency) => dependency.asset_type === 'EvaluationProtocol',
  )!;
  const transitiveDependencies = orderedDependencies.filter(
    (dependency) => dependency.asset_type !== 'EvaluationProtocol',
  );
  const dependencyManifestHash = serverHashExperimentV2SemanticContent({
    record_kind: 'ExperimentFoundationReadinessDependencyManifestV2',
    schema_version: 'v1',
    hash_profile: 'ef-readiness-dependency-manifest-json@v1',
    content: transitiveDependencies,
  });
  const attestation: ExperimentFoundationReadinessAttestationV2 = {
    readiness_attestation_id: 'readiness-attestation-d19',
    target,
    status: 'passed',
    evaluator_profile_version: 'd19-v1',
    evaluator_profile_hash: hash('evaluator-profile'),
    dependency_manifest_hash: dependencyManifestHash,
    qualification_snapshot: {
      target_lifecycle_sequence: 2,
      dependency_count: 22,
      all_dependencies_active: true,
      all_required_rules_supported: true,
    },
    blockers: [],
    attestation_hash: hash('readiness-attestation'),
    created_at: BASE_TIME,
  };
  return { attestation, ordered_dependencies: transitiveDependencies };
}

function admissionRequest(
  readiness: ExperimentFoundationV2ExactReadinessResolution,
  overrides: Partial<PaperImplementationExperimentV2AdmissionRequest> = {},
): PaperImplementationExperimentV2AdmissionRequest {
  const metric = readiness.ordered_dependencies.find(
    (dependency): dependency is ExperimentFoundationV2ExactAssetRevisionRef & {
      asset_type: 'MetricDefinition';
    } => dependency.asset_type === 'MetricDefinition',
  )!;
  return {
    branch_key: 'ragperf-primary',
    branch_frame: {
      frame_schema_version: 'v1',
      display_name: 'RAGPerf primary',
      scientific_intent: 'Measure the exact two-cell RAG workload.',
      comparison_role: 'primary',
      parent_branch_key: null,
    },
    work_order_revision: {
      work_order_schema_version: 'v1',
      title: 'D-19 two-cell WorkOrder',
      objective: 'Prove exact PI to EF to PI authority.',
      readiness_attestation_id: readiness.attestation.readiness_attestation_id,
      readiness_attestation_hash: readiness.attestation.attestation_hash,
      asset_dependencies: [...readiness.ordered_dependencies, readiness.attestation.target],
      run_policy: { max_attempts_per_cell: 2, timeout_seconds: 300 },
    },
    exact_cells: [
      {
        cell_key: 'cell-a',
        seed: 11,
        repeat_index: 0,
        parameters: [{ name: 'top_k', value: 5 }],
        required_result_contract: {
          metrics: [{ metric_definition: metric, required_cardinality: 1 }],
          artifacts: [{ artifact_kind: 'text_pipeline_stats', required_cardinality: 1 }],
        },
      },
      {
        cell_key: 'cell-b',
        seed: 22,
        repeat_index: 1,
        parameters: [{ name: 'top_k', value: 10 }],
        required_result_contract: {
          metrics: [{ metric_definition: metric, required_cardinality: 1 }],
          artifacts: [{ artifact_kind: 'text_pipeline_stats', required_cardinality: 1 }],
        },
      },
    ],
    business_idempotency_key: 'admit-d19-v1',
    ...overrides,
  };
}

function scopeReader(counter?: { calls: number }): PaperImplementationExperimentV2ScopeReader {
  return {
    async resolveExactScope(projectId, cycleId) {
      if (counter) {
        counter.calls += 1;
      }
      return projectId === PROJECT_ID && cycleId === CYCLE_ID
        ? {
          implementation_project_id: PROJECT_ID,
          implementation_project_lifecycle_status: 'active',
          validation_cycle_id: CYCLE_ID,
          validation_cycle_lifecycle_status: 'admitted',
        }
        : null;
    },
  };
}

function makeServices(input: {
  pi?: InMemoryPaperImplementationExperimentSpineV2Repository;
  ef?: InMemoryExperimentFoundationExperimentSpineV2Repository;
  enabled?: () => boolean;
  cycleClosureLookup?: typeof OPEN_CYCLE_LOOKUP;
  now?: () => string;
}) {
  const pi = input.pi ?? new InMemoryPaperImplementationExperimentSpineV2Repository();
  const ef = input.ef ?? new InMemoryExperimentFoundationExperimentSpineV2Repository();
  const orderedDependencies = dependencies();
  const readiness = readinessFor(orderedDependencies);
  const admission = new PaperImplementationExperimentV2AdmissionService({
    repository: pi,
    cycleClosureLookup: input.cycleClosureLookup ?? OPEN_CYCLE_LOOKUP,
    scopeReader: scopeReader(),
    admissionEnabled: input.enabled ?? (() => true),
    serverActorId: SERVER_ACTOR,
    idFactory: ids('admission'),
    now: input.now ?? (() => BASE_TIME),
  });
  const materialization = new ExperimentFoundationV2MaterializationService({
    repository: ef,
    cycleClosureLookup: input.cycleClosureLookup ?? OPEN_CYCLE_LOOKUP,
    readinessResolver: {
      async resolvePassedExactReadiness(request) {
        return request.readiness_attestation_id === readiness.attestation.readiness_attestation_id
          && request.readiness_attestation_hash === readiness.attestation.attestation_hash
          ? readiness
          : null;
      },
    },
    idFactory: ids('materialization'),
    now: input.now ?? (() => BASE_TIME),
  });
  const head = new PaperImplementationExperimentV2HeadService({
    repository: pi,
    cycleClosureLookup: input.cycleClosureLookup ?? OPEN_CYCLE_LOOKUP,
    idFactory: ids('head'),
    now: input.now ?? (() => BASE_TIME),
  });
  const acknowledgement = new ExperimentFoundationV2AcknowledgementService({
    repository: ef,
    idFactory: ids('ack'),
    now: input.now ?? (() => BASE_TIME),
  });
  return { pi, ef, readiness, admission, materialization, head, acknowledgement };
}

async function admit(
  service: PaperImplementationExperimentV2AdmissionService,
  request: PaperImplementationExperimentV2AdmissionRequest,
) {
  return service.admit({
    implementation_project_id: PROJECT_ID,
    validation_cycle_id: CYCLE_ID,
    request,
    admitted_by: SERVER_ACTOR,
  });
}

test('relay terminalizes invalid integration poison without retrying or minting an acknowledgement', async () => {
  const services = makeServices({});
  await admit(services.admission, admissionRequest(services.readiness));
  const relay = new ExperimentV2IntegrationRelayService({
    paperImplementationRepository: services.pi,
    experimentFoundationRepository: services.ef,
    materializationConsumer: {
      async consume() {
        throw new AppError(400, 'INVALID_PAYLOAD', 'terminal poison', {
          reason_code: 'INTEGRATION_EVENT_VERSION_UNSUPPORTED',
        });
      },
    },
    headConsumer: services.head,
    acknowledgementConsumer: services.acknowledgement,
    evidenceTrustGatewayConsumer: { async consume() {} },
    runEvidenceProjectionConsumer: { async consume() {} },
    validationCycleClosedProjectionConsumer: { async consume() {} },
    workerId: 'terminal-relay-test',
    retryDelayMs: 0,
  });

  const first = await relay.drainOnce();
  assert.equal(first.claimed, 1);
  assert.equal(first.released, 0);
  assert.equal(first.terminalized, 1);
  assert.equal(first.failures[0]?.disposition, 'terminal');
  assert.equal(services.pi.snapshot().outboxes[0]?.status, 'terminal');
  assert.equal(services.ef.snapshot().inboxes.length, 0);

  const replay = await relay.drainOnce();
  assert.equal(replay.claimed, 0);
  assert.equal(services.ef.snapshot().inboxes.length, 0);
});

test('relay converges consumer-committed marker failure through closure and exact redelivery without terminalization', async () => {
  let capabilityEnabled = true;
  let cycleClosed = false;
  let nowMs = Date.parse(BASE_TIME);
  const now = () => new Date(nowMs).toISOString();
  const services = makeServices({
    enabled: () => capabilityEnabled,
    cycleClosureLookup: { async isCycleClosed() { return cycleClosed; } },
    now,
  });
  await admit(services.admission, admissionRequest(services.readiness));
  capabilityEnabled = false;

  const relay = new ExperimentV2IntegrationRelayService({
    paperImplementationRepository: services.pi,
    experimentFoundationRepository: services.ef,
    materializationConsumer: services.materialization,
    headConsumer: services.head,
    acknowledgementConsumer: services.acknowledgement,
    evidenceTrustGatewayConsumer: { async consume() {} },
    runEvidenceProjectionConsumer: { async consume() {} },
    validationCycleClosedProjectionConsumer: { async consume() {} },
    workerId: 'relay-test',
    now,
    retryDelayMs: 1_000,
  });
  const materialized = await relay.drainOnce();
  assert.equal(materialized.delivered, 1);
  assert.equal(materialized.terminalized, 0);

  services.ef.failNext('markOutboxDelivered');
  const failedMarker = await relay.drainOnce();
  assert.equal(failedMarker.claimed, 1);
  assert.equal(failedMarker.delivered, 0);
  assert.equal(failedMarker.released, 1);
  assert.equal(failedMarker.terminalized, 0);
  assert.equal(services.pi.snapshot().branches[0]!.head_run_id !== null, true,
    'head consumer committed before marker');

  cycleClosed = true;
  nowMs += 2_000;
  const drained = await relay.drainUntilIdle();
  assert.equal(drained.idle, true);
  assert.equal(drained.failures.length, 0);
  assert.equal(drained.terminalized, 0);
  assert.equal(services.ef.snapshot().materializations.length, 1);
  assert.equal(services.ef.snapshot().materializations[0]!.task_specs.length, 2);
  assert.equal(services.pi.snapshot().branches[0]!.head_run_id !== null, true);
  const acknowledgements = services.ef.snapshot().inboxes.filter(
    (inbox) => inbox.consumer_name === ACKNOWLEDGEMENT_CONSUMER,
  );
  assert.equal(acknowledgements.length, 1);
  assert.equal(acknowledgements[0]!.outcome, 'processed');
  assert.equal(services.pi.snapshot().outboxes.length, 2);
  assert.equal(services.ef.snapshot().outboxes.length, 1);
  assert.equal(
    [...services.pi.snapshot().outboxes, ...services.ef.snapshot().outboxes]
      .every((record) => record.status === 'delivered'),
    true,
  );
});
