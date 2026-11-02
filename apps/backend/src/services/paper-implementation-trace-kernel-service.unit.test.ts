import assert from 'node:assert/strict';
import test from 'node:test';

import type {
  ImplementationFeedbackEvent,
  ImplementationIntakeSnapshot,
  ImplementationProject,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-contracts';
import type {
  CreateCitationCandidateRequest,
  TraceLineageBundle,
  TraceManifest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-trace-contracts';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';

import { AppError } from '../errors/app-error.js';
import { InMemoryPaperImplementationTraceRepository } from '../repositories/in-memory-paper-implementation-trace-repository.js';
import type {
  PaperImplementationBootstrapPersistence,
  PaperImplementationBootstrapResult,
  PaperImplementationRepository,
} from '../repositories/paper-implementation.repository.js';
import { PaperImplementationTraceKernelService } from './paper-implementation-trace-kernel-service.js';

const NOW = '2026-05-20T00:00:00.000Z';

function ref(refType: string, refId: string, versionId: string | null = null): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: 'title_card_001',
    version_id: versionId,
  };
}

function emptyLineage(): TraceLineageBundle {
  return {
    literature: {
      literature_evidence_refs: [],
      source_locator_refs: [],
      citation_candidate_refs: [],
    },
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
}

function lineageWithLiterature(): TraceLineageBundle {
  return {
    ...emptyLineage(),
    literature: {
      literature_evidence_refs: [ref('literature_evidence_unit', 'literature_evidence_unit_001')],
      source_locator_refs: [ref('source_locator', 'source_locator_001')],
      citation_candidate_refs: [],
    },
  };
}

function makeIdFactory() {
  const counts = new Map<string, number>();
  return (prefix: string) => {
    const next = (counts.get(prefix) ?? 0) + 1;
    counts.set(prefix, next);
    return `${prefix}_${String(next).padStart(3, '0')}`;
  };
}

const PROJECT: ImplementationProject = {
  implementation_project_id: 'implementation_project_001',
  intake_snapshot_id: 'implementation_intake_snapshot_001',
  workspace_id: 'workspace_001',
  title_card_id: 'title_card_001',
  paper_project_bridge_id: 'paper_project_bridge_001',
  bridge_payload_hash: 'bridge_payload_hash_001',
  target_paper_project_ref: null,
  lifecycle_status: 'active',
  freshness_status: 'fresh',
  source_status: 'active',
  version_number: 1,
  policy_version_id: 'policy_v1',
  created_by: 'system',
  created_at: NOW,
  updated_at: NOW,
};

class SingleProjectRepository implements PaperImplementationRepository {
  constructor(private readonly project: ImplementationProject | null = PROJECT) {}

  async createBootstrap(
    _persistence: PaperImplementationBootstrapPersistence,
  ): Promise<PaperImplementationBootstrapResult> {
    throw new Error('createBootstrap is not used by trace-kernel tests.');
  }

  async findProjectById(implementationProjectId: string): Promise<ImplementationProject | null> {
    if (this.project?.implementation_project_id !== implementationProjectId) {
      return null;
    }
    return structuredClone(this.project);
  }

  async findProjectByBridgeId(_paperProjectBridgeId: string): Promise<ImplementationProject | null> {
    return null;
  }

  async findIntakeSnapshotById(_intakeSnapshotId: string): Promise<ImplementationIntakeSnapshot | null> {
    return null;
  }

  async findIntakeSnapshotByProjectId(
    _implementationProjectId: string,
  ): Promise<ImplementationIntakeSnapshot | null> {
    return null;
  }

  async createFeedbackEvent(_event: ImplementationFeedbackEvent): Promise<ImplementationFeedbackEvent> {
    throw new Error('createFeedbackEvent is not used by trace-kernel tests.');
  }
}

function makeHarness() {
  const traceRepository = new InMemoryPaperImplementationTraceRepository();
  const service = new PaperImplementationTraceKernelService({
    projectRepository: new SingleProjectRepository(),
    traceRepository,
    idFactory: makeIdFactory(),
    now: () => NOW,
  });
  return { service, traceRepository };
}

async function assertAppError(
  promise: Promise<unknown>,
  statusCode: number,
  errorCode: string,
) {
  await assert.rejects(
    promise,
    (error) => error instanceof AppError
      && error.statusCode === statusCode
      && error.errorCode === errorCode,
  );
}

function validCitationRequest(traceManifest: TraceManifest): CreateCitationCandidateRequest {
  return {
    trace_manifest_id: traceManifest.trace_manifest_id,
    source_kind: 'literature_evidence_unit',
    source_type: 'paper',
    source_id: 'literature_source_001',
    source_evidence_unit_ref: ref('literature_evidence_unit', 'literature_evidence_unit_001'),
    source_locator_id: 'source_locator_001',
    locator_quality: 'exact',
    locator: {
      section: '3.1',
      paragraph: '2',
    },
    cited_for: ['method_prior_art'],
    linked_target_refs: [traceManifest.target_ref],
    normalized_source_statement: 'The prior result provides the comparison point.',
  };
}

test('ensureTraceManifest converges concurrent deterministic writes and rejects semantic drift', async () => {
  const { service, traceRepository } = makeHarness();
  const request = {
    target_ref: ref('core_motive_version', 'core_motive_version_ensure_001', 'v1'),
    lineage: lineageWithLiterature(),
  };
  const results = await Promise.all([
    service.ensureTraceManifest(PROJECT.implementation_project_id, 'trace_manifest_ensure_001', request),
    service.ensureTraceManifest(PROJECT.implementation_project_id, 'trace_manifest_ensure_001', request),
  ]);
  assert.deepEqual(results.map((result) => result.created).sort(), [false, true]);
  assert.equal((await traceRepository.listTraceManifests(PROJECT.implementation_project_id)).length, 1);

  await assertAppError(
    service.ensureTraceManifest(PROJECT.implementation_project_id, 'trace_manifest_ensure_001', {
      ...request,
      target_ref: ref('core_motive_version', 'different_version', 'v1'),
    }),
    409,
    'VERSION_CONFLICT',
  );
});

test('citation candidate accepts citable source with locator and blocks missing or memo source', async () => {
  const { service } = makeHarness();
  const manifest = await service.createTraceManifest(PROJECT.implementation_project_id, {
    target_ref: ref('claim_candidate', 'claim_candidate_001', 'v1'),
    lineage: lineageWithLiterature(),
  });

  const accepted = await service.createCitationCandidate(
    PROJECT.implementation_project_id,
    validCitationRequest(manifest),
  );
  assert.equal(accepted.status, 'candidate');
  assert.equal(accepted.source_locator_id, 'source_locator_001');

  const citableSourceEvidence = await service.createCitationCandidate(
    PROJECT.implementation_project_id,
    {
      ...validCitationRequest(manifest),
      source_kind: 'citable_source_evidence_unit',
      source_evidence_unit_ref: ref('citable_source_evidence_unit', 'citable_source_evidence_unit_001'),
    },
  );
  assert.equal(citableSourceEvidence.source_kind, 'citable_source_evidence_unit');
  assert.equal(citableSourceEvidence.source_evidence_unit_ref.ref_id, 'citable_source_evidence_unit_001');

  await assertAppError(
    service.createCitationCandidate(PROJECT.implementation_project_id, {
      ...validCitationRequest(manifest),
      source_locator_id: 'source_locator_missing',
      locator_quality: 'missing',
    }),
    409,
    'GATE_CONSTRAINT_FAILED',
  );

  await assertAppError(
    service.createCitationCandidate(PROJECT.implementation_project_id, {
      ...validCitationRequest(manifest),
      source_kind: 'llm_summary',
    } as unknown as CreateCitationCandidateRequest),
    409,
    'GATE_CONSTRAINT_FAILED',
  );

  await assertAppError(
    service.createCitationCandidate(PROJECT.implementation_project_id, {
      ...validCitationRequest(manifest),
      linked_target_refs: [ref('claim_candidate', 'different_claim', 'v1')],
    }),
    409,
    'GATE_CONSTRAINT_FAILED',
  );
});

test('reviewed citation projection accepts checked Topic Selection EvidenceUnit and replays exactly once', async () => {
  const { service, traceRepository } = makeHarness();
  const target = ref('core_motive_version', 'core_motive_version_reviewed_001', 'v1');
  const manifest = await service.createTraceManifest(PROJECT.implementation_project_id, {
    target_ref: target,
    lineage: {
      ...emptyLineage(),
      literature: {
        literature_evidence_refs: [ref('evidence_unit', 'evidence_unit_reviewed_001', 'v1')],
        source_locator_refs: [ref('source_locator', 'source_locator_reviewed_001')],
        citation_candidate_refs: [],
      },
    },
  });
  const request: CreateCitationCandidateRequest = {
    ...validCitationRequest(manifest),
    source_evidence_unit_ref: ref('evidence_unit', 'evidence_unit_reviewed_001', 'v1'),
    source_locator_id: 'source_locator_reviewed_001',
    linked_target_refs: [target],
  };

  const first = await service.ensureReviewedCitationCandidate(
    PROJECT.implementation_project_id,
    'citation_candidate_reviewed_001',
    request,
    'machine_checked',
  );
  const replay = await service.ensureReviewedCitationCandidate(
    PROJECT.implementation_project_id,
    'citation_candidate_reviewed_001',
    request,
    'machine_checked',
  );

  assert.equal(first.created, true);
  assert.equal(first.candidate.status, 'reviewed');
  assert.equal(replay.created, false);
  assert.deepEqual(replay.candidate, first.candidate);
  assert.equal((await traceRepository.listCitationCandidates(PROJECT.implementation_project_id)).length, 1);

  await assertAppError(
    service.ensureReviewedCitationCandidate(
      PROJECT.implementation_project_id,
      'citation_candidate_reviewed_001',
      { ...request, normalized_source_statement: 'Semantic drift must not overwrite authority.' },
      'human_reviewed',
    ),
    409,
    'VERSION_CONFLICT',
  );
  await assertAppError(
    service.ensureReviewedCitationCandidate(
      PROJECT.implementation_project_id,
      'citation_candidate_draft_001',
      request,
      'draft' as 'machine_checked',
    ),
    409,
    'GATE_CONSTRAINT_FAILED',
  );
});

test('claim manifests accept experiment-only lineage but stay broken with neither literature nor experiment (D-N8)', async () => {
  const { service } = makeHarness();
  const experimentOnly = await service.createTraceManifest(PROJECT.implementation_project_id, {
    target_ref: ref('claim_candidate', 'claim_candidate_experiment_only', 'v1'),
    lineage: {
      ...emptyLineage(),
      experiment: {
        ...emptyLineage().experiment,
        run_evidence_refs: [ref('run_evidence_unit', 'run_evidence_unit_001')],
      },
    },
  });
  assert.equal(experimentOnly.trace_status, 'complete');

  const neither = await service.createTraceManifest(PROJECT.implementation_project_id, {
    target_ref: ref('claim_candidate', 'claim_candidate_no_support', 'v1'),
    lineage: emptyLineage(),
  });
  assert.equal(neither.trace_status, 'broken');
  assert.equal(neither.missing_ref_count >= 1, true);

  const dossierExperimentOnly = await service.createTraceManifest(PROJECT.implementation_project_id, {
    target_ref: ref('implementation_dossier', 'implementation_dossier_no_literature', 'v1'),
    lineage: {
      ...emptyLineage(),
      experiment: {
        ...emptyLineage().experiment,
        run_evidence_refs: [ref('run_evidence_unit', 'run_evidence_unit_001')],
      },
    },
  });
  assert.equal(dossierExperimentOnly.trace_status, 'broken');
});
