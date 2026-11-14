import { createN7DeferredCatalogue } from './n7-deferred-obligation-service.js';
import { n7ActionReviewSourceFixture } from './test-fixtures/n7-question-review-v2.fixture.js';
import assert from 'node:assert/strict';
import test from 'node:test';

import type {
  ImplementationIntakeSnapshot,
  ImplementationProject,
  ImplementationFeedbackEvent,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-contracts';
import type {
  CreateHumanConfirmationRecordRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-human-confirmation-contracts';

import { AppError } from '../errors/app-error.js';
import {
  InMemoryPaperImplementationHumanConfirmationRepository,
} from '../repositories/in-memory-paper-implementation-human-confirmation-repository.js';
import type {
  PaperImplementationBootstrapPersistence,
  PaperImplementationBootstrapResult,
  PaperImplementationRepository,
} from '../repositories/paper-implementation.repository.js';
import {
  PaperImplementationHumanConfirmationService,
} from './paper-implementation-human-confirmation-service.js';

const PROJECT_ID = 'implementation_project_confirmation_001';
const NOW = '2026-07-10T12:00:00.000Z';

class StaticProjectRepository implements PaperImplementationRepository {
  lifecycleStatus: ImplementationProject['lifecycle_status'] = 'active';

  private get project(): ImplementationProject {
    return {
      implementation_project_id: PROJECT_ID,
      intake_snapshot_id: 'intake_snapshot_001',
      workspace_id: 'workspace_001',
      title_card_id: 'title_card_001',
      paper_project_bridge_id: 'paper_project_bridge_001',
      bridge_payload_hash: 'bridge_hash_001',
      target_paper_project_ref: null,
      lifecycle_status: this.lifecycleStatus,
      freshness_status: 'fresh',
      source_status: 'active',
      version_number: 1,
      policy_version_id: 'policy_v1',
      created_by: 'system',
      created_at: NOW,
      updated_at: NOW,
    };
  }

  async createBootstrap(
    persistence: PaperImplementationBootstrapPersistence,
  ): Promise<PaperImplementationBootstrapResult> {
    return { ...persistence, created: true };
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
    return event;
  }
}

function serviceFixture(options: Partial<ConstructorParameters<typeof PaperImplementationHumanConfirmationService>[0]> = {}) {
  const projectRepository = new StaticProjectRepository();
  const confirmationRepository = new InMemoryPaperImplementationHumanConfirmationRepository();
  const service = new PaperImplementationHumanConfirmationService({
    projectRepository,
    confirmationRepository,
    idFactory: (prefix) => `${prefix}_fixed_001`,
    now: () => NOW,
    ...options,
  });
  return { service, projectRepository, confirmationRepository };
}

function validRequest(): CreateHumanConfirmationRecordRequest {
  return {
    confirmation_scope: 'strong_claim_acceptance',
    target_refs: [
      {
        ref_type: 'claim_candidate',
        ref_id: 'claim_candidate_001',
        title_card_id: 'title_card_001',
        version_id: null,
      },
    ],
    rationale: 'Reviewed the run evidence and claim boundary before accepting the strong claim.',
    confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'reviewer_001',
  };
}

test('human confirmation service rejects non-human actors and missing projects', async () => {
  const { service } = serviceFixture();

  await assert.rejects(
    () => service.createHumanConfirmationRecord(PROJECT_ID, {
      ...validRequest(),
      confirmed_by_actor_type: 'llm',
    }),
    /must be confirmed by a human actor/,
  );

  await assert.rejects(
    () => service.createHumanConfirmationRecord('implementation_project_missing', validRequest()),
    /not found/,
  );
});

function consumedByRef() {
  return {
    ref_type: 'claim_candidate',
    ref_id: 'claim_candidate_001',
    title_card_id: 'title_card_001',
    version_id: null,
  };
}

test('in-memory repository lets exactly one of two racing consumers win', async () => {
  const { service, confirmationRepository } = serviceFixture();
  const record = await service.createHumanConfirmationRecord(PROJECT_ID, validRequest());
  const results = await Promise.allSettled([
    confirmationRepository.consumeHumanConfirmationRecord(
      PROJECT_ID,
      record.confirmation_record_id,
      { consumed_at: NOW, consumed_by_ref: consumedByRef() },
    ),
    confirmationRepository.consumeHumanConfirmationRecord(
      PROJECT_ID,
      record.confirmation_record_id,
      { consumed_at: NOW, consumed_by_ref: consumedByRef() },
    ),
  ]);
  const fulfilled = results.filter((result) => result.status === 'fulfilled');
  const rejected = results.filter((result) => result.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  const failure = (rejected[0] as PromiseRejectedResult).reason;
  assert.ok(failure instanceof AppError);
  assert.equal(failure.statusCode, 409);
  assert.equal(failure.errorCode, 'VERSION_CONFLICT');
});

for (const refType of ['n7_access_protocol', 'n7_confirmation_result']) {
test(`new managed ${refType} approval requires current v2 while old records remain readable`, async () => {
  const legacy = { contract: { ref_id: 'question', version_id: 'v1' }, confirmed_snapshot_hash: 'legacy',
    promotion_snapshot_hash: 'promotion', answerability_plan_id: 'plan',
    deferred: { open_dependencies: [], known_gaps: [], dependency_risks: [], early_check_obligations: [] } };
  let catalogue = createN7DeferredCatalogue(legacy);
  const { projectRepository, confirmationRepository } = serviceFixture();
  const historical = new PaperImplementationHumanConfirmationService({ projectRepository, confirmationRepository,
    questionContractPolicy: 'topic-selection-question-contract@v1', now: () => NOW });
  const request: CreateHumanConfirmationRecordRequest = { ...validRequest(), confirmation_record_id: 'prior-managed',
    confirmation_scope: 'work_order_admission', target_refs: [{ ref_type: refType, ref_id: 'protocol' }],
    reviewed_sources: [{ source_ref: { ref_type: refType, ref_id: 'protocol' }, source_hash: 'original-protocol-hash' }] };
  const prior = await historical.createHumanConfirmationRecord(PROJECT_ID, request);
  const current = new PaperImplementationHumanConfirmationService({ projectRepository, confirmationRepository,
    questionContractPolicy: 'topic-selection-question-contract@v2', now: () => NOW,
    readN7DeferredCatalogue: async () => catalogue });
  await assert.rejects(current.createHumanConfirmationRecord(PROJECT_ID, { ...request, confirmation_record_id: 'new-legacy' }),
    (error: unknown) => error instanceof AppError && error.details?.reason_code === 'N7_CURRENT_REVIEW_REQUIRED');
  assert.deepEqual(await current.listHumanConfirmationRecords(PROJECT_ID), [prior]);
  catalogue = createN7DeferredCatalogue(n7ActionReviewSourceFixture(legacy, {}));
  await assert.rejects(current.createHumanConfirmationRecord(PROJECT_ID, { ...request, confirmation_record_id: 'spoofed-policy',
    policy_version_id: 'topic-selection-question-contract@v1' }),
    (error: unknown) => error instanceof AppError && error.details?.reason_code === 'N7_CURRENT_REVIEW_REQUIRED');
  const approved = await current.createHumanConfirmationRecord(PROJECT_ID, { ...request, confirmation_record_id: 'new-v2' });
  assert.equal(approved.confirmation_record_id, 'new-v2');
  assert.equal(approved.policy_version_id, 'topic-selection-question-contract@v2');
  const unavailable = new PaperImplementationHumanConfirmationService({ projectRepository, confirmationRepository,
    questionContractPolicy: 'topic-selection-question-contract@v2' });
  await assert.rejects(unavailable.createHumanConfirmationRecord(PROJECT_ID, { ...request, confirmation_record_id: 'missing-owner' }),
    (error: unknown) => error instanceof AppError && error.details?.reason_code === 'N7_CURRENT_REVIEW_REQUIRED');
});
}
