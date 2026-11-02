import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import {
  EXPERIMENT_FOUNDATION_EVIDENCE_CANDIDATE_QUALIFIED_EVENT_V2,
  EXPERIMENT_FOUNDATION_SCIENTIFIC_VALIDATOR_PROFILE_VERSION_V2,
  type EvidenceCandidateV2,
  type ScientificValidationReportV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-scientific-validation-v2-contracts';
import {
  serverHashExperimentFoundationV2EvidenceCandidate,
  serverHashExperimentFoundationV2ScientificValidation,
  serverHashExperimentV2EventPayload,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';

import type {
  EvidenceCandidateQualifiedEventV1,
  ExperimentFoundationScientificValidationV2Repository,
  ExperimentFoundationScientificValidationV2StoredOutcome,
} from '../repositories/experiment-foundation-scientific-validation-v2.repository.js';
import { InMemoryPaperImplementationEvidenceV2Repository } from '../repositories/in-memory-paper-implementation-evidence-v2-repository.js';
import type { PaperImplementationEvidenceV2Authority } from '../repositories/paper-implementation-evidence-v2.repository.js';
import { PaperImplementationEvidenceTrustGatewayService } from './paper-implementation-evidence-trust-gateway-service.js';

const FIXED_NOW = '2026-07-20T12:00:00.000Z';

class ScientificValidationReadStub
implements Pick<ExperimentFoundationScientificValidationV2Repository, 'loadValidationByRunId'> {
  onLoad: (() => void) | null = null;

  constructor(public outcome: ExperimentFoundationScientificValidationV2StoredOutcome | null) {}

  async loadValidationByRunId(runId: string) {
    this.onLoad?.();
    return this.outcome?.report.run_id === runId ? structuredClone(this.outcome) : null;
  }
}

interface Fixture {
  authority: PaperImplementationEvidenceV2Authority;
  event: EvidenceCandidateQualifiedEventV1;
  outcome: ExperimentFoundationScientificValidationV2StoredOutcome;
  repository: InMemoryPaperImplementationEvidenceV2Repository;
  readRepository: ScientificValidationReadStub;
  service: PaperImplementationEvidenceTrustGatewayService;
}

function fixture(): Fixture {
  const authority: PaperImplementationEvidenceV2Authority = {
    implementation_project_id: 'implementation-project-1',
    validation_cycle_id: 'validation-cycle-1',
    branch_id: 'branch-1',
    branch_key: 'primary',
    work_order_revision_id: 'work-order-revision-1',
    work_order_revision_hash: testHash('work-order-revision'),
    branch_revision_sequence: 3,
    cell_plan_hash: testHash('cell-plan'),
    approved_plan_hash: testHash('approved-plan'),
    current_work_order_revision_id: 'work-order-revision-1',
    current_branch_revision_sequence: 3,
    head_work_order_revision_id: 'work-order-revision-1',
    head_branch_revision_sequence: 3,
    head_run_id: 'run-1',
    head_run_manifest_hash: testHash('run-manifest'),
    validation_cycle_closure_id: null,
  };
  const reportWithoutHash: Omit<ScientificValidationReportV2, 'validation_hash'> = {
    report_id: 'validation-report-1',
    schema_version: 'v1',
    run_id: 'run-1',
    run_manifest_hash: testHash('run-manifest'),
    ordered_cell_results: [],
    evaluation_protocol: {
      asset_type: 'EvaluationProtocol',
      logical_id: 'evaluation-protocol-1',
      revision_id: 'evaluation-protocol-revision-1',
      revision_sequence: 2,
      content_hash: testHash('evaluation-protocol-revision'),
    },
    validator_profile_version: EXPERIMENT_FOUNDATION_SCIENTIFIC_VALIDATOR_PROFILE_VERSION_V2,
    validator_profile_hash: testHash('validator-profile'),
    ordered_rule_results: [],
    ordered_comparison_results: [{
      ordinal: 1,
      comparison_key: 'primary-quality',
      rule_hash: testHash('comparison-rule'),
      status: 'passed',
      detail_code: null,
      fact: {
        schema_version: 'ExperimentFoundationScientificComparisonFact@v1',
        comparison_fact_id: 'comparison-fact-1',
        ordinal: 1,
        comparison_key: 'primary-quality',
        evaluation_protocol_revision_hash: testHash('evaluation-protocol-revision'),
        rule_hash: testHash('comparison-rule'),
        rule_projection: {
          effect_kind: 'absolute_difference',
          direction: 'higher_is_support',
          support_min: 0.1,
          contradiction_max: -0.1,
          uncertainty_policy: { kind: 'not_required_by_protocol' },
        },
        left_observation_ref: {
          run_cell_id: 'cell-1', result_id: 'result-1',
          result_content_hash: testHash('result-1'), observation_id: 'observation-1',
          observation_ordinal: 1, observation_key: 'quality',
          observation_hash: testHash('observation-1'),
        },
        right_observation_ref: {
          run_cell_id: 'cell-2', result_id: 'result-2',
          result_content_hash: testHash('result-2'), observation_id: 'observation-2',
          observation_ordinal: 1, observation_key: 'quality',
          observation_hash: testHash('observation-2'),
        },
        raw_effect: { kind: 'absolute_difference', value: 0.2, unit: 'score' },
        raw_effect_interval: null,
        registered_relation: 'supports_registered_expectation',
        relation_reason: 'support_band_met',
        comparison_fact_hash: testHash('comparison-fact'),
      },
    }],
    status: 'passed',
  };
  const report: ScientificValidationReportV2 = {
    ...reportWithoutHash,
    validation_hash: serverHashExperimentFoundationV2ScientificValidation({
      run_id: reportWithoutHash.run_id,
      run_manifest_hash: reportWithoutHash.run_manifest_hash,
      ordered_cell_results: reportWithoutHash.ordered_cell_results,
      evaluation_protocol: reportWithoutHash.evaluation_protocol,
      validator_profile_version: reportWithoutHash.validator_profile_version,
      validator_profile_hash: reportWithoutHash.validator_profile_hash,
      ordered_rule_results: reportWithoutHash.ordered_rule_results,
      ordered_comparison_results: reportWithoutHash.ordered_comparison_results,
      status: reportWithoutHash.status,
    }),
  };
  const candidateWithoutHash: Omit<EvidenceCandidateV2, 'candidate_id' | 'content_hash'> = {
    schema_version: 'v1',
    run_id: report.run_id,
    run_manifest_hash: report.run_manifest_hash,
    validation_report_id: report.report_id,
    validation_hash: report.validation_hash,
  };
  const candidateHash = serverHashExperimentFoundationV2EvidenceCandidate({
    run_id: candidateWithoutHash.run_id,
    run_manifest_hash: candidateWithoutHash.run_manifest_hash,
    validation_report_id: candidateWithoutHash.validation_report_id,
    validation_hash: candidateWithoutHash.validation_hash,
  });
  const candidate: EvidenceCandidateV2 = {
    candidate_id: 'evidence-candidate-1',
    ...candidateWithoutHash,
    content_hash: candidateHash,
  };
  const outcome: ExperimentFoundationScientificValidationV2StoredOutcome = {
    report,
    evidence_candidate: candidate,
    idempotency_key: 'ef-validation-key-1',
  };
  const event = buildEvent(authority, outcome);
  const repository = new InMemoryPaperImplementationEvidenceV2Repository({
    authorities: [authority],
  });
  const readRepository = new ScientificValidationReadStub(outcome);
  const service = new PaperImplementationEvidenceTrustGatewayService({
    repository,
    scientificValidationReadRepository: readRepository,
    now: () => FIXED_NOW,
  });
  return { authority, event, outcome, repository, readRepository, service };
}

function buildEvent(
  authority: PaperImplementationEvidenceV2Authority,
  outcome: ExperimentFoundationScientificValidationV2StoredOutcome,
  overrides: Partial<Pick<EvidenceCandidateQualifiedEventV1, 'event_id' | 'business_idempotency_key'>> = {},
): EvidenceCandidateQualifiedEventV1 {
  const candidate = outcome.evidence_candidate;
  assert.ok(candidate);
  const payload = {
    event_schema: EXPERIMENT_FOUNDATION_EVIDENCE_CANDIDATE_QUALIFIED_EVENT_V2,
    candidate_id: candidate.candidate_id,
    candidate_content_hash: candidate.content_hash,
    validation_report_id: outcome.report.report_id,
    validation_hash: outcome.report.validation_hash,
    run_id: outcome.report.run_id,
    run_manifest_hash: outcome.report.run_manifest_hash,
    evaluation_protocol_revision_id: outcome.report.evaluation_protocol.revision_id,
    evaluation_protocol_content_hash: outcome.report.evaluation_protocol.content_hash,
  };
  return {
    event_id: overrides.event_id ?? 'qualified-event-1',
    event_type: 'EvidenceCandidateQualified',
    schema_version: 'v1',
    producer_domain: 'ExperimentFoundation',
    occurred_at: '2026-07-20T11:59:00.000Z',
    correlation_id: 'correlation-1',
    causation_id: 'validation-event-1',
    business_idempotency_key: overrides.business_idempotency_key ?? 'pi-ingest-key-1',
    implementation_project_id: authority.implementation_project_id,
    validation_cycle_id: authority.validation_cycle_id,
    branch_id: authority.branch_id,
    branch_key: authority.branch_key,
    work_order_revision_id: authority.work_order_revision_id,
    work_order_revision_hash: authority.work_order_revision_hash,
    branch_revision_sequence: authority.branch_revision_sequence,
    cell_plan_hash: authority.cell_plan_hash,
    approved_plan_hash: authority.approved_plan_hash,
    payload_hash: serverHashExperimentV2EventPayload(
      'EvidenceCandidateQualified',
      'v1',
      payload,
    ),
    payload,
  };
}

function testHash(value: string): string {
  return `sha256:${createHash('sha256').update(value).digest('hex')}`;
}

test('evaluation-protocol provenance mismatch records provenance rejection', async () => {
  const context = fixture();
  const event = structuredClone(context.event);
  event.payload.evaluation_protocol_revision_id = 'foreign-protocol-revision';
  event.payload_hash = serverHashExperimentV2EventPayload(
    event.event_type,
    event.schema_version,
    event.payload,
  );

  const result = await context.service.consume(event);
  assert.equal(result.inbox.reason_code, 'EVIDENCE_PROVENANCE_REJECTED');
  assert.equal(context.repository.snapshot().run_evidence_units.length, 0);
});
