import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  CP4_MANUSCRIPT_COLD_READ_CHECK_TO_WRITING_LEAF,
  type AuditCheckpointRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-audit-checkpoint-contracts';
import type { ImplementationProject } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-contracts';
import type { ExperimentPreparationReceipt } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import type {
  ImplementationDossier,
  PaperImplementationWritingEntryPacket,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import type { ValidationCycle } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-validation-contracts';
import type { PaperWorkspaceRecord } from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import {
  SCIENTIFIC_WRITING_DELIVERY_VERSION,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-writing-delivery-contracts';
import {
  EXPERIMENT_FOUNDATION_SCIENTIFIC_SOURCE_MANIFEST_SCHEMA_V1,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-scientific-source-v1-contracts';
import {
  serverHashExperimentFoundationExecutionAttemptEventV2,
  serverHashExperimentFoundationProviderControlV2Semantic,
  serverHashExperimentV2SemanticContent,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import { sha256Text, stableStringify } from './literature-content-processing-utils.js';
import type { TopicSelectionFunctionalRef } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type { N7QueueNativeSource } from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';

import { buildApp } from '../app.js';
import { AppError } from '../errors/app-error.js';
import { InMemoryExperimentFoundationExecutionAuthorizationV2Repository } from '../repositories/in-memory-experiment-foundation-execution-authorization-v2-repository.js';
import { InMemoryExperimentFoundationExecutionV2Repository } from '../repositories/in-memory-experiment-foundation-execution-v2-repository.js';
import { InMemoryPaperImplementationAuditCheckpointRepository } from '../repositories/in-memory-paper-implementation-audit-checkpoint-repository.js';
import { InMemoryPaperImplementationHumanConfirmationRepository } from '../repositories/in-memory-paper-implementation-human-confirmation-repository.js';
import { InMemoryPaperImplementationRepository } from '../repositories/in-memory-paper-implementation-repository.js';
import { InMemoryPaperImplementationResultClaimDossierRepository } from '../repositories/in-memory-paper-implementation-result-claim-dossier-repository.js';
import { InMemoryPaperWorkspaceRepository } from '../repositories/in-memory-paper-workspace-repository.js';
import {
  createHfJobsExecutionFixture,
  issueHfJobsTestAuthorization,
} from './experiment-foundation-hf-jobs-v1-test-fixture.js';
import { ExperimentFoundationRealProviderIntakeV2Service } from './experiment-foundation-real-provider-intake-v2-service.js';
import { createN7QueueReceiptSnapshot } from './n7-queue-receipt-snapshot.js';
import {
  computeExpectedCp1InputManifest,
  evaluateCp1AuditGate,
  PaperImplementationAuditCheckpointService,
} from './paper-implementation-audit-checkpoint-service.js';
import { preparationTemplateHash } from './experiment-preparation-template.js';
import { buildPaperWorkspaceAuditCheckpointProjection } from './paper-workspace-audit-checkpoint-projection.js';
import { readScientificWritingDelivery } from './paper-implementation-writing-delivery-service.js';
import { PaperWorkspaceProjectionService } from './paper-workspace-projection-service.js';
import { preparationIntent } from '../test-support/experiment-preparation-fixture.js';
import { n7ActionReviewSourceFixture } from './test-fixtures/n7-question-review-v2.fixture.js';

const PROJECT_ID = 'impl_proj_p3_001';
const TITLE_CARD_ID = 'tc_p3_001';
const CYCLE_ID = 'vc_p3_001';
const PREP_ID = 'prep_p3_001';
const NOW = '2026-12-05T16:00:00.000Z';

function h(char: string): string {
  return `sha256:${char.repeat(64)}`;
}

function ref(
  refType: string,
  refId: string,
  versionId: string | null = null,
): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: TITLE_CARD_ID,
    version_id: versionId,
  };
}

function makeProject(): ImplementationProject {
  return {
    implementation_project_id: PROJECT_ID,
    intake_snapshot_id: 'intake_p3_001',
    workspace_id: 'ws_p3_001',
    title_card_id: TITLE_CARD_ID,
    paper_project_bridge_id: 'bridge_p3_001',
    bridge_payload_hash: h('1'),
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
}

function makePreparationReceipt(
  overrides: Partial<ExperimentPreparationReceipt> = {},
): ExperimentPreparationReceipt {
  const intent = preparationIntent();
  const design =
    intent.source.kind === 'human_authored'
      ? intent.source.design
      : { title: 't', objective: 'o', scientific_intent: 's' };
  return {
    preparation_id: PREP_ID,
    implementation_project_id: PROJECT_ID,
    validation_cycle_id: CYCLE_ID,
    branch_key: intent.branch_key,
    business_idempotency_key: 'prep-key-p3-001',
    command_hash: h('6'),
    confirmation_record_id: 'hc_prep_001',
    preview: {
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: CYCLE_ID,
      intent,
      design,
      source_hash: h('5'),
      template_hash: preparationTemplateHash(intent.template_id),
      preview_hash: h('4'),
      limitations: [],
      semantic_plan: { hash: h('9'), graph: {} },
    },
    completed_branch_id: 'br_p3_001',
    completed_revision_id: 'rev_p3_001',
    lease_owner: null,
    lease_version: 0,
    lease_expires_at: null,
    last_error_code: null,
    accepted_at: NOW,
    ...overrides,
  };
}

function makeScientificWritingPacket(
  packetId: string,
  packetStatus: 'current' | 'stale' | 'blocked' = 'current',
  variantDigit = '2',
): { packet: PaperImplementationWritingEntryPacket; deliveryHash: string } {
  const intent = preparationIntent();
  const design =
    intent.source.kind === 'human_authored'
      ? intent.source.design
      : { title: 't', objective: 'o', scientific_intent: 's' };

  const dossier: ImplementationDossier = {
    dossier_id: `dossier_${variantDigit}`,
    implementation_project_id: PROJECT_ID,
    dossier_version: 1,
    dossier_status: 'ready_for_writing',
    dossier_trace_status: 'complete',
    source: {
      result_interpretation_packet_refs: [
        ref('result_interpretation_packet', 'rip_1', h(variantDigit)),
      ],
      claim_candidate_refs: [ref('claim_candidate', 'claim_1', '1')],
      claim_trace_packet_refs: [ref('claim_trace_packet', 'ctp_1', '1')],
      run_evidence_refs: [ref('run_evidence_unit', 'reu_1', h('1'))],
      validation_cycle_refs: [ref('validation_cycle', CYCLE_ID, '1')],
      trace_manifest_refs: [ref('trace_manifest', 'tm_1', '1')],
      closed_validation_cycle_snapshot_refs: [
        {
          validation_cycle_id: CYCLE_ID,
          closure_id: 'closure_p3_001',
          closure_snapshot_hash: h('f'),
        },
      ],
    },
    experiment_section: {
      failed_run_refs: [],
      inconclusive_run_refs: [],
      negative_result_refs: [],
      excluded_stale_or_invalidated_evidence_refs: [],
      experiment_limitations: ['Bounded subset only.'],
    },
    claim_section: {
      admitted_claim_refs: [ref('claim_candidate', 'claim_1', '1')],
      rejected_claim_refs: [],
      forbidden_overclaims: ['Do not extrapolate beyond bounded subset.'],
      claim_ceiling: 'moderate',
    },
    readiness: {
      readiness_gate_result_id: 'rg_1',
      human_confirmation_ref: null,
      blocker_refs: [],
      warning_refs: [],
      readiness_notes: ['Ready for bounded writing.'],
    },
    trace_manifest_ref: ref('trace_manifest', 'tm_1'),
    trace_manifest_id: 'tm_1',
    failed_run_count: 0,
    forbidden_overclaim_count: 1,
    readiness_gate_result_id: 'rg_1',
    projection_policy_version_id: 'writing_projection_policy_v1',
    dossier_hash: h(variantDigit),
    reopen_condition: null,
    abandon_reason: null,
    policy_version_id: 'policy_v1',
    created_by: 'system',
    created_at: NOW,
  };

  const makeObs = (id: string, value: number) => ({
    observation_id: id,
    ordinal: 1,
    observation_key: 'accuracy@test',
    metric_key: 'accuracy',
    split_key: 'test',
    value,
    value_type: 'number',
    unit: 'ppm',
    statistic: { kind: 'quantile', sample_size: 1, probability: 0.5 },
    uncertainty: { kind: 'none', reason: 'not_required_by_protocol' },
  });

  const makeSource = (cellKey: string, ordinal: number, value: number, digit: string) => ({
    result: {
      result_id: `res_${cellKey}`,
      schema_version: 'v2',
      run_id: 'run_1',
      run_manifest_hash: h('a'),
      run_cell_id: `rc_${cellKey}`,
      cell_key: cellKey,
      training_task_spec_id: `tts_${cellKey}`,
      training_task_spec_hash: h(digit),
      execution_attempt_id: `att_${cellKey}`,
      collection_attempt_id: `col_${cellKey}`,
      source_output_id: `out_${cellKey}`,
      source_output_hash: h(digit),
      source_output_kind: 'scientific_result_manifest',
      source_output_class: 'scientific_source',
      parser_profile_version: 'v1',
      parser_profile_hash: h('b'),
      evaluation_protocol: {
        asset_type: 'EvaluationProtocol',
        logical_id: 'proto_1',
        revision_id: 'proto_rev_1',
        revision_sequence: 1,
        content_hash: h('c'),
      },
      provenance: 'real_provider',
      metric_observations: [makeObs(`obs_${cellKey}`, value)],
      artifact_observations: [],
      derivation_hash: h(digit),
      content_hash: h(digit),
    },
    manifest: {
      manifest_schema_version: EXPERIMENT_FOUNDATION_SCIENTIFIC_SOURCE_MANIFEST_SCHEMA_V1,
      output_kind: 'scientific_result_manifest',
      output_class: 'scientific_source',
      authority: {
        collection_attempt_id: `col_${cellKey}`,
        execution_attempt_id: `att_${cellKey}`,
        provenance: 'real_provider',
      },
      execution_lineage: {
        execution_bundle_revision_id: 'ebr_1',
        execution_bundle_revision_hash: h('d'),
        run_id: 'run_1',
        run_manifest_hash: h('a'),
        run_cell_id: `rc_${cellKey}`,
        cell_key: cellKey,
        cell_ordinal: ordinal,
        training_task_spec_id: `tts_${cellKey}`,
        training_task_spec_hash: h(digit),
      },
      evaluation_protocol: {
        evaluation_protocol_id: 'proto_1',
        revision_id: 'proto_rev_1',
        revision_sequence: 1,
        content_hash: h('c'),
      },
      interpretation_binding: {
        provider_result_envelope_schema: 'env@v1',
        parser_profile_version: 'v1',
        parser_profile_hash: h('b'),
        scientific_result_schema_version: 'v1',
        scientific_result_schema_hash: h('e'),
      },
      upstream: { provider_result_manifest_hash: h(digit) },
      ordered_observations: [makeObs(`obs_${cellKey}`, value)],
      ordered_artifacts: [],
    },
    provider_result_locator: `result-manifest://${h(digit)}`,
  });

  const obsRefLeft = {
    run_cell_id: 'rc_base',
    result_id: 'res_base',
    result_content_hash: h('2'),
    observation_id: 'obs_base',
    observation_ordinal: 1,
    observation_key: 'accuracy@test',
    observation_hash: h('2'),
  };
  const obsRefRight = {
    run_cell_id: 'rc_cand',
    result_id: 'res_cand',
    result_content_hash: h('3'),
    observation_id: 'obs_cand',
    observation_ordinal: 1,
    observation_key: 'accuracy@test',
    observation_hash: h('3'),
  };

  const deliveryContent = {
    schema_version: SCIENTIFIC_WRITING_DELIVERY_VERSION,
    writing_entry_packet_id: packetId,
    dossier,
    preparation_binding: {
      schema_version: 'preparation_binding@v1',
      preparation_id: PREP_ID,
      confirmation_record_id: 'hc_prep_001',
      preview_hash: h('4'),
      source_hash: h('5'),
      resolved_materials_hash: h('7'),
    },
    accepted_preview: {
      implementation_project_id: PROJECT_ID,
      validation_cycle_id: CYCLE_ID,
      intent,
      design,
      source_hash: h('5'),
      template_hash: preparationTemplateHash(intent.template_id),
      preview_hash: h('4'),
      limitations: [],
      semantic_plan: { hash: h('8'), graph: {} },
    },
    closure: {
      closure_id: 'closure_p3_001',
      schema_version: 'v1',
      validation_cycle_id: CYCLE_ID,
      cycle_version_at_closure: 1,
      closure_kind: 'scientific_evidence_assessed',
      scientific_disposition: 'positive',
      selected_exit_key: 'continue-to-claim',
      accepted_proposal_id: 'prop_1',
      accepted_proposal_hash: '8'.repeat(64),
      scientific_authority: {
        schema_version: 'PaperImplementationValidationCycleScientificAuthority@v1',
        evaluation_protocol_revision_id: 'proto_rev_1',
        evaluation_protocol_content_hash: h('c'),
        primary_comparison_fact_id: 'cf_1',
        primary_comparison_fact_hash: h('6'),
        primary_comparison_key: 'primary',
        registered_relation: 'supports_registered_expectation',
      },
      closure_watermark: {
        schema_version: 'v1',
        validation_cycle_id: CYCLE_ID,
        expected_cycle_version: 1,
        ordered_branches: [
          {
            ordinal: 1,
            branch_id: 'br_p3_001',
            branch_key: 'classification',
            current_admitted_revision_id: 'rev_p3_001',
            current_admitted_revision_hash: h('d'),
            branch_revision_sequence: 1,
            effective_head_run_id: 'run_1',
            effective_head_run_manifest_hash: h('a'),
            head_blocker: null,
            ordered_cells: [],
            eligible_run_evidence_unit_refs: [],
          },
        ],
        active_real_attempt_count: 0,
        closure_input_hash: h('9'),
      },
      closure_snapshot_hash: h('f'),
    },
    result_packet_ref: ref('result_interpretation_packet', 'rip_1', h(variantDigit)),
    validation_report_ref: ref('scientific_validation_report', 'report_1', h('7')),
    invocation: {
      receipt_id: 'inv_1',
      input_hash: h('8'),
      watermark_hash: h('9'),
      model_option_id: 'model_1',
      proposal_id: 'prop_1',
      proposal_hash: h('8'),
    },
    sources: [
      makeSource('base', 1, 700000, variantDigit),
      makeSource('cand', 2, 720000, '3'),
    ],
    comparison: {
      schema_version: 'ExperimentFoundationScientificComparisonFact@v1',
      comparison_fact_id: 'cf_1',
      ordinal: 1,
      comparison_key: 'primary',
      evaluation_protocol_revision_hash: h('c'),
      rule_hash: h('6'),
      rule_projection: {
        effect_kind: 'absolute_difference',
        direction: 'higher_is_support',
        support_min: 1,
        contradiction_max: -1,
        uncertainty_policy: { kind: 'not_required_by_protocol' },
      },
      left_observation_ref: obsRefLeft,
      right_observation_ref: obsRefRight,
      raw_effect: { kind: 'absolute_difference', value: 20000, unit: 'ppm' },
      raw_effect_interval: null,
      registered_relation: 'supports_registered_expectation',
      relation_reason: 'support_band_met',
      comparison_fact_hash: h('6'),
    },
    rows: [
      {
        row_key: 'base',
        value: 700000,
        unit: 'ppm',
        display_value: '70.0000',
        display_unit: 'percent',
        observation_refs: [obsRefLeft],
      },
      {
        row_key: 'cand',
        value: 720000,
        unit: 'ppm',
        display_value: '72.0000',
        display_unit: 'percent',
        observation_refs: [obsRefRight],
      },
      {
        row_key: 'difference',
        value: 20000,
        unit: 'ppm',
        display_value: '2.0000',
        display_unit: 'percentage_points',
        observation_refs: [obsRefLeft, obsRefRight],
      },
    ],
    generator: {
      version: 'protocol-scientific-writing@v1',
      profile_hash: h('a'),
      selection_rule: 'exact',
      conversion_rule: 'ppm',
      decimal_places: 4,
    },
  };

  const deliveryHash = serverHashExperimentV2SemanticContent({
    record_kind: 'PaperImplementationScientificWritingDelivery',
    schema_version: SCIENTIFIC_WRITING_DELIVERY_VERSION,
    hash_profile: 'pi-scientific-writing-json@v1',
    content: deliveryContent,
  });

  const packet: PaperImplementationWritingEntryPacket = {
    writing_entry_packet_id: packetId,
    implementation_project_id: PROJECT_ID,
    dossier_id: dossier.dossier_id,
    dossier_version: dossier.dossier_version,
    dossier_hash: dossier.dossier_hash,
    dossier_status: 'ready_for_writing',
    readiness_gate_result_id: dossier.readiness_gate_result_id ?? 'rg_1',
    trace_manifest_ref: dossier.trace_manifest_ref,
    trace_manifest_id: dossier.trace_manifest_id,
    projection_policy_version_id: 'writing_projection_policy_v1',
    packet_status: packetStatus,
    writing_target_ref: null,
    packet_payload: {
      scientific_delivery: { ...deliveryContent, content_hash: deliveryHash },
    },
    created_by: 'system',
    created_at: NOW,
  };

  // Sanity check that our fixture passes the production reader.
  assert.equal(readScientificWritingDelivery(packet).content_hash, deliveryHash);
  return { packet, deliveryHash };
}

function makeWorkspace(): PaperWorkspaceRecord {
  return {
    id: 'ws_p3_001',
    display_title: 'Phase 3 Audit Workspace',
    workspace_dir: '/tmp/ws_p3_001',
    shelf_status: 'active',
    lineage_kind: 'promoted_bridge',
    title_card_id: TITLE_CARD_ID,
    literature_topic_id: null,
    accepted_bridge_id: 'bridge_p3_001',
    paper_project_id: 'paper_p3_001',
    implementation_project_id: PROJECT_ID,
    adopted_waiting_workflow_run_id: null,
    default_provider: 'codex',
    default_autonomy_mode: 'stop_at_human_gates',
    last_active_thread_id: null,
    archived_at: null,
    created_at: NOW,
    updated_at: NOW,
  };
}

function createAuditHarness() {
  const project = makeProject();
  const receipt = makePreparationReceipt();
  const confirmations = new InMemoryPaperImplementationHumanConfirmationRepository();
  const auditRepo = new InMemoryPaperImplementationAuditCheckpointRepository({
    confirmationRepository: confirmations,
  });
  const dossierRepo = new InMemoryPaperImplementationResultClaimDossierRepository();
  let tick = 0;
  const service = new PaperImplementationAuditCheckpointService({
    projectRepository: {
      findProjectById: async (id) => (id === PROJECT_ID ? project : null),
    },
    auditCheckpointRepository: auditRepo,
    validationRepository: {
      findValidationCycleById: async (projectId, cycleId) =>
        projectId === PROJECT_ID && cycleId === CYCLE_ID
          ? ({ validation_cycle_id: CYCLE_ID, implementation_project_id: PROJECT_ID } as ValidationCycle)
          : null,
    },
    preparationRepository: {
      find: async (id) => (id === PREP_ID ? receipt : null),
    },
    resultClaimDossierRepository: dossierRepo,
    now: () => {
      tick += 1;
      return `2026-12-05T16:00:${String(tick).padStart(2, '0')}.000Z`;
    },
  });

  const createSignOffConfirmation = async (
    checkpoint: AuditCheckpointRecord,
    overrides: {
      confirmation_record_id?: string;
      confirmation_scope?: 'audit_checkpoint_signoff' | 'work_order_admission';
      confirmed_by_actor_type?: 'human' | 'llm';
      source_hash?: string;
    } = {},
  ) => {
    const id = overrides.confirmation_record_id ?? `hc_signoff_${tick + 1}_${Math.random().toString(16).slice(2, 6)}`;
    await confirmations.createHumanConfirmationRecord({
      confirmation_record_id: id,
      implementation_project_id: PROJECT_ID,
      confirmation_scope: overrides.confirmation_scope ?? 'audit_checkpoint_signoff',
      target_refs: [
        {
          ref_type: 'audit_checkpoint',
          ref_id: checkpoint.audit_checkpoint_id,
          version_id: checkpoint.record_content_hash,
          title_card_id: TITLE_CARD_ID,
        },
      ],
      reviewed_sources: [
        {
          source_ref: {
            ref_type: 'audit_checkpoint',
            ref_id: checkpoint.audit_checkpoint_id,
            title_card_id: TITLE_CARD_ID,
          },
          source_hash: overrides.source_hash ?? checkpoint.record_content_hash,
        },
      ],
      confirmed_by_actor_type: overrides.confirmed_by_actor_type ?? 'human',
      confirmed_by_actor_id: 'researcher_1',
      gate_result_refs: [],
      rationale: 'Reviewed audit evidence and verified digests.',
      status: 'active',
      consumed_at: null,
      consumed_by_ref: null,
      policy_version_id: 'policy_v1',
      created_at: NOW,
      updated_at: NOW,
    });
    return id;
  };

  return { project, receipt, confirmations, auditRepo, dossierRepo, service, createSignOffConfirmation };
}

describe('T-159 Phase 3: AuditCheckpointService, shared CP-1 execution guard, and Writing projection promotion', () => {
  it('binds CP-1 subject manifest strictly to preparationTemplateBindings, enforces template-mandatory checks, and prevents blocker clearing via omission or downgrade', async () => {
    const { receipt, service } = createAuditHarness();
    const expected = computeExpectedCp1InputManifest(receipt.preview.intent);

    // 1. Forged manifest digest is rejected with CP1_SUBJECT_MANIFEST_MISMATCH
    await assert.rejects(
      service.createAuditCheckpointRecord(PROJECT_ID, {
        checkpoint_kind: 'data_vocab',
        business_idempotency_key: 'cp1-forged',
        validation_cycle_id: CYCLE_ID,
        preparation_id: PREP_ID,
        preparation_preview_hash: receipt.preview.preview_hash,
        preparation_source_hash: receipt.preview.source_hash,
        auditor_actor_type: 'system',
        subject_artifacts: [
          {
            artifact_role: 'dataset_or_vocab_manifest',
            artifact_ref_or_path: 'manifests/ag_news.json',
            sha256_digest: h('0'),
          },
        ],
        checks: [
          { check_code: 'label_leakage_hygiene', status: 'passed', blocking: true, summary: 'ok' },
          { check_code: 'dataset_digest_integrity', status: 'passed', blocking: true, summary: 'ok' },
          { check_code: 'split_protocol_alignment', status: 'passed', blocking: true, summary: 'ok' },
        ],
        summary: 'Forged digest check',
      }),
      (err) => err instanceof AppError && err.statusCode === 409 && err.details?.reason_code === 'CP1_SUBJECT_MANIFEST_MISMATCH',
    );

    // 2. Marking a template-mandatory check as not_applicable is rejected
    await assert.rejects(
      service.createAuditCheckpointRecord(PROJECT_ID, {
        checkpoint_kind: 'data_vocab',
        business_idempotency_key: 'cp1-missing-mandatory',
        validation_cycle_id: CYCLE_ID,
        preparation_id: PREP_ID,
        preparation_preview_hash: receipt.preview.preview_hash,
        preparation_source_hash: receipt.preview.source_hash,
        auditor_actor_type: 'system',
        subject_artifacts: [
          {
            artifact_role: 'dataset_or_vocab_manifest',
            artifact_ref_or_path: 'manifests/ag_news.json',
            sha256_digest: expected.expected_manifest_digest,
          },
        ],
        checks: [
          { check_code: 'label_leakage_hygiene', status: 'not_applicable', blocking: true, summary: 'skip' },
          { check_code: 'dataset_digest_integrity', status: 'passed', blocking: true, summary: 'ok' },
          { check_code: 'split_protocol_alignment', status: 'passed', blocking: true, summary: 'ok' },
        ],
        summary: 'Missing mandatory check',
      }),
      (err) => err instanceof AppError && err.statusCode === 400 && err.details?.reason_code === 'CP1_REQUIRED_CHECK_MISSING_OR_INAPPLICABLE',
    );

    // 3. Per-component checksum artifacts (training_manifest + evaluation_manifest) are accepted and record a custom blocking failure
    const blockedRes = await service.createAuditCheckpointRecord(PROJECT_ID, {
      checkpoint_kind: 'data_vocab',
      business_idempotency_key: 'cp1-round-1-blocked',
      validation_cycle_id: CYCLE_ID,
      preparation_id: PREP_ID,
      preparation_preview_hash: receipt.preview.preview_hash,
      preparation_source_hash: receipt.preview.source_hash,
      auditor_actor_type: 'llm',
      auditor_actor_id: 'data_auditor',
      subject_artifacts: [
        {
          artifact_role: 'training_manifest',
          artifact_ref_or_path: 'data/train.parquet',
          sha256_digest: expected.required_component_digests.training_manifest!,
        },
        {
          artifact_role: 'evaluation_manifest',
          artifact_ref_or_path: 'data/test.parquet',
          sha256_digest: expected.required_component_digests.evaluation_manifest!,
        },
      ],
      checks: [
        { check_code: 'label_leakage_hygiene', status: 'passed', blocking: true, summary: 'No leakage' },
        { check_code: 'dataset_digest_integrity', status: 'passed', blocking: true, summary: 'Exact match' },
        { check_code: 'split_protocol_alignment', status: 'passed', blocking: true, summary: 'Split locked' },
        { check_code: 'custom_encoding_check', status: 'failed', blocking: true, summary: 'UTF-8 BOM collision' },
      ],
      summary: 'Blocked by custom encoding collision',
    });
    assert.equal(blockedRes.replayed, false);
    assert.equal(blockedRes.checkpoint.machine_verdict, 'blocked');
    assert.equal(blockedRes.checkpoint.primary_subject_digest, expected.expected_manifest_digest);

    // 4. Subsequent CP-1 cannot clear `custom_encoding_check` by omitting it, marking not_applicable, or flipping blocking:false
    for (const badChecks of [
      [
        { check_code: 'label_leakage_hygiene', status: 'passed' as const, blocking: true, summary: 'ok' },
        { check_code: 'dataset_digest_integrity', status: 'passed' as const, blocking: true, summary: 'ok' },
        { check_code: 'split_protocol_alignment', status: 'passed' as const, blocking: true, summary: 'ok' },
      ],
      [
        { check_code: 'label_leakage_hygiene', status: 'passed' as const, blocking: true, summary: 'ok' },
        { check_code: 'dataset_digest_integrity', status: 'passed' as const, blocking: true, summary: 'ok' },
        { check_code: 'split_protocol_alignment', status: 'passed' as const, blocking: true, summary: 'ok' },
        { check_code: 'custom_encoding_check', status: 'not_applicable' as const, blocking: true, summary: 'n/a' },
      ],
      [
        { check_code: 'label_leakage_hygiene', status: 'passed' as const, blocking: true, summary: 'ok' },
        { check_code: 'dataset_digest_integrity', status: 'passed' as const, blocking: true, summary: 'ok' },
        { check_code: 'split_protocol_alignment', status: 'passed' as const, blocking: true, summary: 'ok' },
        { check_code: 'custom_encoding_check', status: 'failed' as const, blocking: false, summary: 'downgraded' },
      ],
    ]) {
      await assert.rejects(
        service.createAuditCheckpointRecord(PROJECT_ID, {
          checkpoint_kind: 'data_vocab',
          business_idempotency_key: `cp1-bypass-${Math.random()}`,
          validation_cycle_id: CYCLE_ID,
          preparation_id: PREP_ID,
          preparation_preview_hash: receipt.preview.preview_hash,
          preparation_source_hash: receipt.preview.source_hash,
          auditor_actor_type: 'llm',
          subject_artifacts: [
            {
              artifact_role: 'dataset_or_vocab_manifest',
              artifact_ref_or_path: 'manifests/ag_news.json',
              sha256_digest: expected.expected_manifest_digest,
            },
          ],
          checks: badChecks,
          summary: 'Attempted bypass',
        }),
        (err) => err instanceof AppError && err.statusCode === 409 && err.details?.reason_code === 'CP1_UNRESOLVED_BLOCKER_RECHECK_REQUIRED',
      );
    }

    // 5. Explicitly passing `custom_encoding_check` clears the blocker
    const passedRes = await service.createAuditCheckpointRecord(PROJECT_ID, {
      checkpoint_kind: 'data_vocab',
      business_idempotency_key: 'cp1-round-2-passed',
      validation_cycle_id: CYCLE_ID,
      preparation_id: PREP_ID,
      preparation_preview_hash: receipt.preview.preview_hash,
      preparation_source_hash: receipt.preview.source_hash,
      auditor_actor_type: 'llm',
      subject_artifacts: [
        {
          artifact_role: 'dataset_or_vocab_manifest',
          artifact_ref_or_path: 'manifests/ag_news.json',
          sha256_digest: expected.expected_manifest_digest,
        },
      ],
      checks: [
        { check_code: 'label_leakage_hygiene', status: 'passed', blocking: true, summary: 'ok' },
        { check_code: 'dataset_digest_integrity', status: 'passed', blocking: true, summary: 'ok' },
        { check_code: 'split_protocol_alignment', status: 'passed', blocking: true, summary: 'ok' },
        { check_code: 'custom_encoding_check', status: 'passed', blocking: true, summary: 'BOM stripped and verified' },
      ],
      summary: 'All CP-1 checks passed',
    });
    assert.equal(passedRes.checkpoint.machine_verdict, 'passed');

    // 6. Exact idempotent replay on round-1 key still returns round-1 record cleanly
    const replayedRound1 = await service.createAuditCheckpointRecord(PROJECT_ID, {
      checkpoint_kind: 'data_vocab',
      business_idempotency_key: 'cp1-round-1-blocked',
      validation_cycle_id: CYCLE_ID,
      preparation_id: PREP_ID,
      preparation_preview_hash: receipt.preview.preview_hash,
      preparation_source_hash: receipt.preview.source_hash,
      auditor_actor_type: 'llm',
      auditor_actor_id: 'data_auditor',
      subject_artifacts: [
        {
          artifact_role: 'training_manifest',
          artifact_ref_or_path: 'data/train.parquet',
          sha256_digest: expected.required_component_digests.training_manifest!,
        },
        {
          artifact_role: 'evaluation_manifest',
          artifact_ref_or_path: 'data/test.parquet',
          sha256_digest: expected.required_component_digests.evaluation_manifest!,
        },
      ],
      checks: [
        { check_code: 'label_leakage_hygiene', status: 'passed', blocking: true, summary: 'No leakage' },
        { check_code: 'dataset_digest_integrity', status: 'passed', blocking: true, summary: 'Exact match' },
        { check_code: 'split_protocol_alignment', status: 'passed', blocking: true, summary: 'Split locked' },
        { check_code: 'custom_encoding_check', status: 'failed', blocking: true, summary: 'UTF-8 BOM collision' },
      ],
      summary: 'Blocked by custom encoding collision',
    });
    assert.equal(replayedRound1.replayed, true);
    assert.equal(replayedRound1.checkpoint.audit_checkpoint_id, blockedRes.checkpoint.audit_checkpoint_id);
  });

  it('enforces strict-human sign-off invariants and rejects signing off blocked checkpoints without burning confirmations', async () => {
    const { receipt, confirmations, service, createSignOffConfirmation } = createAuditHarness();
    const expected = computeExpectedCp1InputManifest(receipt.preview.intent);

    const blockedCp = (await service.createAuditCheckpointRecord(PROJECT_ID, {
      checkpoint_kind: 'data_vocab',
      business_idempotency_key: 'cp1-signoff-blocked',
      validation_cycle_id: CYCLE_ID,
      preparation_id: PREP_ID,
      preparation_preview_hash: receipt.preview.preview_hash,
      preparation_source_hash: receipt.preview.source_hash,
      auditor_actor_type: 'system',
      subject_artifacts: [
        {
          artifact_role: 'dataset_or_vocab_manifest',
          artifact_ref_or_path: 'manifests/ag_news.json',
          sha256_digest: expected.expected_manifest_digest,
        },
      ],
      checks: [
        { check_code: 'label_leakage_hygiene', status: 'failed', blocking: true, summary: 'Leakage detected' },
        { check_code: 'dataset_digest_integrity', status: 'passed', blocking: true, summary: 'ok' },
        { check_code: 'split_protocol_alignment', status: 'passed', blocking: true, summary: 'ok' },
      ],
      summary: 'Blocked CP-1',
    })).checkpoint;

    const blockedHcId = await createSignOffConfirmation(blockedCp);
    await assert.rejects(
      service.signOffAuditCheckpoint(PROJECT_ID, blockedCp.audit_checkpoint_id, {
        confirmation_record_id: blockedHcId,
      }),
      (err) => err instanceof AppError && err.statusCode === 409 && err.details?.reason_code === 'AUDIT_CHECKPOINT_BLOCKED',
    );
    // Confirmation must remain active and unconsumed (unburned)
    const unburned = await confirmations.findHumanConfirmationRecordById(PROJECT_ID, blockedHcId);
    assert.equal(unburned?.status, 'active');
    assert.equal(unburned?.consumed_at, null);

    // Create a signable CP-2 theory/proof checkpoint
    const cp2 = (await service.createAuditCheckpointRecord(PROJECT_ID, {
      checkpoint_kind: 'theory_proof',
      business_idempotency_key: 'cp2-proof-1',
      validation_cycle_id: CYCLE_ID,
      auditor_actor_type: 'llm',
      auditor_profile: 'cold-read-math-referee',
      subject_artifacts: [
        {
          artifact_role: 'proof_manuscript',
          artifact_ref_or_path: 'proofs/theorem1.tex',
          sha256_digest: h('7'),
        },
      ],
      checks: [
        { check_code: 'proof_completeness_check', status: 'passed', blocking: true, summary: 'All lemmas checked' },
      ],
      summary: 'Theorem 1 proof verified',
    })).checkpoint;

    // Reject non-human actor
    const agentHc = await createSignOffConfirmation(cp2, { confirmed_by_actor_type: 'llm' });
    await assert.rejects(
      service.signOffAuditCheckpoint(PROJECT_ID, cp2.audit_checkpoint_id, { confirmation_record_id: agentHc }),
      (err) => err instanceof AppError && err.details?.reason_code === 'AUDIT_CHECKPOINT_HUMAN_REQUIRED',
    );

    // Reject wrong scope
    const wrongScopeHc = await createSignOffConfirmation(cp2, { confirmation_scope: 'work_order_admission' });
    await assert.rejects(
      service.signOffAuditCheckpoint(PROJECT_ID, cp2.audit_checkpoint_id, { confirmation_record_id: wrongScopeHc }),
      (err) => err instanceof AppError && err.details?.reason_code === 'AUDIT_CHECKPOINT_CONFIRMATION_SCOPE_INVALID',
    );

    // Reject wrong record_content_hash
    const wrongHashHc = await createSignOffConfirmation(cp2, { source_hash: h('0') });
    await assert.rejects(
      service.signOffAuditCheckpoint(PROJECT_ID, cp2.audit_checkpoint_id, { confirmation_record_id: wrongHashHc }),
      (err) => err instanceof AppError && err.details?.reason_code === 'AUDIT_CHECKPOINT_CONFIRMATION_HASH_MISMATCH',
    );

    // Valid strict-human sign-off succeeds, consumes confirmation, and exact replay is idempotent
    const validHc1 = await createSignOffConfirmation(cp2);
    const signed = await service.signOffAuditCheckpoint(PROJECT_ID, cp2.audit_checkpoint_id, {
      confirmation_record_id: validHc1,
    });
    assert.equal(signed.replayed, false);
    assert.equal(signed.checkpoint.confirmation_record_id, validHc1);
    assert.ok(signed.checkpoint.signed_off_at);
    const consumedRecord = await confirmations.findHumanConfirmationRecordById(PROJECT_ID, validHc1);
    assert.ok(consumedRecord?.consumed_at);
    assert.equal(consumedRecord?.consumed_by_ref?.ref_type, 'audit_checkpoint');
    assert.equal(consumedRecord?.consumed_by_ref?.ref_id, cp2.audit_checkpoint_id);

    const replayedSignOff = await service.signOffAuditCheckpoint(PROJECT_ID, cp2.audit_checkpoint_id, {
      confirmation_record_id: validHc1,
    });
    assert.equal(replayedSignOff.replayed, true);
    assert.equal(replayedSignOff.checkpoint.confirmation_record_id, validHc1);

    // Second distinct confirmation cannot overwrite existing sign-off and remains unburned
    const validHc2 = await createSignOffConfirmation(cp2);
    await assert.rejects(
      service.signOffAuditCheckpoint(PROJECT_ID, cp2.audit_checkpoint_id, { confirmation_record_id: validHc2 }),
      (err) => err instanceof AppError && err.details?.reason_code === 'AUDIT_CHECKPOINT_ALREADY_SIGNED_OFF',
    );
    const unburned2 = await confirmations.findHumanConfirmationRecordById(PROJECT_ID, validHc2);
    assert.equal(unburned2?.status, 'active');
    assert.equal(unburned2?.consumed_at, null);
  });

  it('enforces Option A shared CP-1 execution guard across inspectStart, startForApi, run_when_ready start, opt-in strict mode, exact replay, and repo fence', async () => {
    const hf = createHfJobsExecutionFixture();
    const projectId = hf.prerequisite.implementation_project_id;
    const cycleId = hf.prerequisite.validation_cycle_id;
    const runId = hf.prerequisite.run.run_id;
    const prepId = 'prep_guard_001';

    const confirmations = new InMemoryPaperImplementationHumanConfirmationRepository();
    const auditRepo = new InMemoryPaperImplementationAuditCheckpointRepository({
      confirmationRepository: confirmations,
    });
    const receipt = makePreparationReceipt({
      preparation_id: prepId,
      implementation_project_id: projectId,
      validation_cycle_id: cycleId,
    });
    const expected = computeExpectedCp1InputManifest(receipt.preview.intent);
    const auditService = new PaperImplementationAuditCheckpointService({
      projectRepository: {
        findProjectById: async (id) =>
          id === projectId ? { ...makeProject(), implementation_project_id: projectId } : null,
      },
      auditCheckpointRepository: auditRepo,
      validationRepository: {
        findValidationCycleById: async (p, c) =>
          p === projectId && c === cycleId
            ? ({ validation_cycle_id: cycleId, implementation_project_id: projectId } as ValidationCycle)
            : null,
      },
      preparationRepository: { find: async (id) => (id === prepId ? receipt : null) },
    });

    const authRepo = new InMemoryExperimentFoundationExecutionAuthorizationV2Repository();
    await issueHfJobsTestAuthorization(authRepo, projectId, NOW);

    const checkCp1FenceSync = (input: {
      implementation_project_id: string;
      preparation_id: string | null;
      require_cp1_data_vocab_audit: boolean;
    }) => {
      const latest = input.preparation_id
        ? auditRepo.findLatestCp1AuditForPreparationSync(input.implementation_project_id, input.preparation_id)
        : null;
      const evaluated = evaluateCp1AuditGate(latest, {
        preparationId: input.preparation_id,
        requireCp1DataVocabAudit: input.require_cp1_data_vocab_audit,
      });
      return evaluated.allowed
        ? { allowed: true as const }
        : { allowed: false as const, reason_code: evaluated.reason_code, message: evaluated.message };
    };

    const executionRepo = new InMemoryExperimentFoundationExecutionV2Repository({
      authorizationRepository: authRepo,
      realProviderPrerequisites: [hf.prerequisite],
      checkCp1AuditFence: checkCp1FenceSync,
      checkCp1AuditFenceSync: checkCp1FenceSync,
    });

    const source: N7QueueNativeSource = n7ActionReviewSourceFixture(
      {
        contract: { ref_id: 'tqc_guard', version_id: 'v2' },
        confirmed_snapshot_hash: h('a'),
        promotion_snapshot_hash: h('b'),
        answerability_plan_id: 'plan_guard',
        deferred: {
          open_dependencies: [],
          known_gaps: [],
          dependency_risks: [],
          early_check_obligations: [],
        },
        preparation_id: prepId,
        preparation_source_hash: h('c'),
      },
      {},
    );

    const intakeService = new ExperimentFoundationRealProviderIntakeV2Service({
      repository: executionRepo,
      authorizationRepository: authRepo,
      cycleClosureLookup: { isCycleClosed: async () => false },
      executionBundleResolver: { resolveActiveReadyExact: async () => ({ revision: hf.bundle }) },
      profileResolver: async () => hf.profile,
      priceSource: async () => 100,
      canStartSource: async () => source,
      checkCp1Audit: async (input) => {
        const latest = await auditRepo.findLatestCp1AuditForPreparation(input.implementation_project_id, prepId);
        const evaluated = evaluateCp1AuditGate(latest, {
          preparationId: prepId,
          requireCp1DataVocabAudit: Boolean(input.require_cp1_data_vocab_audit),
        });
        return evaluated.allowed
          ? { allowed: true as const, preparation_id: prepId }
          : {
              allowed: false as const,
              preparation_id: prepId,
              reason_code: evaluated.reason_code,
              message: evaluated.message,
            };
      },
      n7QueueReview: { confirmations },
      intakeEnabled: () => true,
      controlEnabled: () => true,
      now: () => NOW,
    });

    // 1. Default compatibility: zero CP-1 records -> inspectStart is available
    assert.deepEqual(await intakeService.inspectStart(runId), { available: true, reason_code: null });

    // 2. Opt-in strict mode with zero CP-1 records -> blocked with CP1_DATA_VOCAB_AUDIT_REQUIRED
    await assert.rejects(
      intakeService.startForApi(runId, {
        business_idempotency_key: 'start-opt-in-missing',
        require_cp1_data_vocab_audit: true,
      }),
      (err) => err instanceof AppError && err.statusCode === 409 && err.details?.reason_code === 'CP1_DATA_VOCAB_AUDIT_REQUIRED',
    );

    // 3. Record a blocked CP-1 -> inspectStart, startForApi, and run_when_ready (`start`) all block with CP1_DATA_VOCAB_AUDIT_BLOCKED
    await auditService.createAuditCheckpointRecord(projectId, {
      checkpoint_kind: 'data_vocab',
      business_idempotency_key: 'guard-cp1-blocked',
      validation_cycle_id: cycleId,
      preparation_id: prepId,
      preparation_preview_hash: receipt.preview.preview_hash,
      preparation_source_hash: receipt.preview.source_hash,
      auditor_actor_type: 'system',
      subject_artifacts: [
        {
          artifact_role: 'dataset_or_vocab_manifest',
          artifact_ref_or_path: 'manifests/ag_news.json',
          sha256_digest: expected.expected_manifest_digest,
        },
      ],
      checks: [
        { check_code: 'label_leakage_hygiene', status: 'failed', blocking: true, summary: 'Leakage' },
        { check_code: 'dataset_digest_integrity', status: 'passed', blocking: true, summary: 'ok' },
        { check_code: 'split_protocol_alignment', status: 'passed', blocking: true, summary: 'ok' },
      ],
      summary: 'Blocked CP-1',
    });

    assert.deepEqual(await intakeService.inspectStart(runId), {
      available: false,
      reason_code: 'CP1_DATA_VOCAB_AUDIT_BLOCKED',
    });
    await assert.rejects(
      intakeService.startForApi(runId, { business_idempotency_key: 'start-while-blocked' }),
      (err) => err instanceof AppError && err.statusCode === 409 && err.details?.reason_code === 'CP1_DATA_VOCAB_AUDIT_BLOCKED',
    );
    await assert.rejects(
      intakeService.start(runId, `preparation:${prepId}:initial`),
      (err) => err instanceof AppError && err.statusCode === 409 && err.details?.reason_code === 'CP1_DATA_VOCAB_AUDIT_BLOCKED',
    );

    // 4. Record a passing CP-1 (unsigned) -> all 3 paths block with CP1_DATA_VOCAB_SIGNOFF_REQUIRED
    const passedCp1 = (await auditService.createAuditCheckpointRecord(projectId, {
      checkpoint_kind: 'data_vocab',
      business_idempotency_key: 'guard-cp1-passed',
      validation_cycle_id: cycleId,
      preparation_id: prepId,
      preparation_preview_hash: receipt.preview.preview_hash,
      preparation_source_hash: receipt.preview.source_hash,
      auditor_actor_type: 'system',
      subject_artifacts: [
        {
          artifact_role: 'dataset_or_vocab_manifest',
          artifact_ref_or_path: 'manifests/ag_news.json',
          sha256_digest: expected.expected_manifest_digest,
        },
      ],
      checks: [
        { check_code: 'label_leakage_hygiene', status: 'passed', blocking: true, summary: 'clean' },
        { check_code: 'dataset_digest_integrity', status: 'passed', blocking: true, summary: 'ok' },
        { check_code: 'split_protocol_alignment', status: 'passed', blocking: true, summary: 'ok' },
      ],
      summary: 'Passed CP-1 awaiting human sign-off',
    })).checkpoint;

    assert.deepEqual(await intakeService.inspectStart(runId), {
      available: false,
      reason_code: 'CP1_DATA_VOCAB_SIGNOFF_REQUIRED',
    });
    await assert.rejects(
      intakeService.start(runId, `preparation:${prepId}:initial`),
      (err) => err instanceof AppError && err.statusCode === 409 && err.details?.reason_code === 'CP1_DATA_VOCAB_SIGNOFF_REQUIRED',
    );

    // 5. Sign off CP-1 -> inspectStart and opt-in strict startForApi both succeed
    const hcId = 'hc_guard_signoff_1';
    await confirmations.createHumanConfirmationRecord({
      confirmation_record_id: hcId,
      implementation_project_id: projectId,
      confirmation_scope: 'audit_checkpoint_signoff',
      target_refs: [
        {
          ref_type: 'audit_checkpoint',
          ref_id: passedCp1.audit_checkpoint_id,
          version_id: passedCp1.record_content_hash,
          title_card_id: TITLE_CARD_ID,
        },
      ],
      reviewed_sources: [
        {
          source_ref: {
            ref_type: 'audit_checkpoint',
            ref_id: passedCp1.audit_checkpoint_id,
            title_card_id: TITLE_CARD_ID,
          },
          source_hash: passedCp1.record_content_hash,
        },
      ],
      confirmed_by_actor_type: 'human',
      confirmed_by_actor_id: 'researcher_1',
      gate_result_refs: [],
      rationale: 'Verified clean corpus/vocab.',
      status: 'active',
      consumed_at: null,
      consumed_by_ref: null,
      policy_version_id: 'policy_v1',
      created_at: NOW,
      updated_at: NOW,
    });
    await auditService.signOffAuditCheckpoint(projectId, passedCp1.audit_checkpoint_id, {
      confirmation_record_id: hcId,
    });

    assert.deepEqual(await intakeService.inspectStart(runId), { available: true, reason_code: null });
    const started = await intakeService.startForApi(runId, {
      business_idempotency_key: 'start-after-signoff',
      require_cp1_data_vocab_audit: true,
    });
    assert.equal(started.replayed, false);
    assert.equal(started.execution_attempts.length, 2);

    // 6. Exact replay of already-started key still succeeds even if a later CP-1 audit becomes blocked
    await auditService.createAuditCheckpointRecord(projectId, {
      checkpoint_kind: 'data_vocab',
      business_idempotency_key: 'guard-cp1-later-blocked',
      validation_cycle_id: cycleId,
      preparation_id: prepId,
      preparation_preview_hash: receipt.preview.preview_hash,
      preparation_source_hash: receipt.preview.source_hash,
      auditor_actor_type: 'system',
      subject_artifacts: [
        {
          artifact_role: 'dataset_or_vocab_manifest',
          artifact_ref_or_path: 'manifests/ag_news.json',
          sha256_digest: expected.expected_manifest_digest,
        },
      ],
      checks: [
        { check_code: 'label_leakage_hygiene', status: 'failed', blocking: true, summary: 'Post-hoc finding' },
        { check_code: 'dataset_digest_integrity', status: 'passed', blocking: true, summary: 'ok' },
        { check_code: 'split_protocol_alignment', status: 'passed', blocking: true, summary: 'ok' },
      ],
      summary: 'Post-hoc blocked CP-1',
    });
    const replayedStart = await intakeService.startForApi(runId, {
      business_idempotency_key: 'start-after-signoff',
      require_cp1_data_vocab_audit: true,
    });
    assert.equal(replayedStart.replayed, true);
    assert.equal(replayedStart.execution_attempts.length, 2);

    // 7. Replaying the same business key with a changed `require_cp1_data_vocab_audit` flag conflicts
    await assert.rejects(
      intakeService.startForApi(runId, {
        business_idempotency_key: 'start-after-signoff',
        require_cp1_data_vocab_audit: false,
      }),
      (err) => err instanceof AppError && err.statusCode === 409 && err.details?.reason_code === 'EXECUTION_ATTEMPT_IDEMPOTENCY_CONFLICT',
    );

    // 8. Legacy pre-upgrade start (omitted `require_cp1_data_vocab_audit` from request hash):
    //    ordinary replay (`false`/omitted) succeeds, while strict replay (`true`) rejects with 409.
    const legacyRepo = new InMemoryExperimentFoundationExecutionV2Repository({
      authorizationRepository: authRepo,
      realProviderPrerequisites: [hf.prerequisite],
    });
    const legacyKey = 'legacy-omitted-flag-start';
    const legacyIntake = new ExperimentFoundationRealProviderIntakeV2Service({
      repository: legacyRepo,
      authorizationRepository: authRepo,
      cycleClosureLookup: { isCycleClosed: async () => false },
      executionBundleResolver: { resolveActiveReadyExact: async () => ({ revision: hf.bundle }) },
      profileResolver: async () => hf.profile,
      priceSource: async () => 100,
      canStartSource: async () => source,
      n7QueueReview: { confirmations },
      intakeEnabled: () => true,
      controlEnabled: () => true,
      now: () => NOW,
    });
    const freshFalseStart = await legacyIntake.startForApi(runId, { business_idempotency_key: legacyKey });
    assert.equal(freshFalseStart.replayed, false);
    // Replaying an explicit-false start with `false`/omitted succeeds; replaying with `true` conflicts.
    assert.equal((await legacyIntake.startForApi(runId, { business_idempotency_key: legacyKey })).replayed, true);
    await assert.rejects(
      legacyIntake.startForApi(runId, { business_idempotency_key: legacyKey, require_cp1_data_vocab_audit: true }),
      (err) => err instanceof AppError && err.statusCode === 409 && err.details?.reason_code === 'EXECUTION_ATTEMPT_IDEMPOTENCY_CONFLICT',
    );
    // Simulate a pre-upgrade legacy receipt whose workflow_request_hash omitted `require_cp1_data_vocab_audit`
    const legacyHash = serverHashExperimentFoundationProviderControlV2Semantic(
      'ExperimentFoundationRealProviderStartRequestV2',
      {
        business_idempotency_key: legacyKey,
        run_id: hf.prerequisite.run.run_id,
        run_manifest_hash: hf.prerequisite.run.run_manifest_hash,
        head_acknowledgement_inbox_id: hf.prerequisite.head_acknowledgement.inbox_id,
        head_acknowledgement_payload_hash: hf.prerequisite.head_acknowledgement.event_payload_hash,
        readiness_attestation_id: hf.prerequisite.readiness.readiness_attestation_id,
        readiness_attestation_hash: hf.prerequisite.readiness.readiness_attestation_hash,
        execution_bundle: hf.prerequisite.cells[0]!.task_spec.execution_bundle,
        provider_profile_schema: 'HfJobsRealProviderProfile@v1',
      },
    );
    const legacyReplayReader = Object.assign(
      Object.create(Object.getPrototypeOf(legacyRepo)),
      legacyRepo,
      {
        findRealProviderExecutionStart: async (rId: string, key: string) => {
          const found = await legacyRepo.findRealProviderExecutionStart(rId, key);
          if (!found) return null;
          const legacyAttempts = found.attempts.map((a) => ({ ...a, workflow_request_hash: legacyHash }));
          const legacyEvents = found.events.map((event) => {
            if (!Object.hasOwn(event.event_snapshot, 'n7_queue_receipt')) return event;
            const prevReceipt = event.event_snapshot.n7_queue_receipt as {
              receipts: Array<{ source: Parameters<typeof createN7QueueReceiptSnapshot>[1] }>;
              native_review?: Parameters<typeof createN7QueueReceiptSnapshot>[4];
            };
            const rebasedReceipt = createN7QueueReceiptSnapshot(
              { prerequisite: found.prerequisite, payloads: found.payloads, attempts: legacyAttempts },
              prevReceipt.receipts[0]!.source,
              key,
              event.occurred_at,
              prevReceipt.native_review,
            );
            const nextSnapshot = { ...event.event_snapshot, n7_queue_receipt: rebasedReceipt };
            return {
              ...event,
              event_snapshot: nextSnapshot,
              event_hash: serverHashExperimentFoundationExecutionAttemptEventV2({
                execution_attempt_id: event.execution_attempt_id,
                event_sequence: event.event_sequence,
                event_type: event.event_type,
                prior_state: event.prior_state,
                next_state: event.next_state,
                provider_command_id: event.provider_command_id,
                payload_hash: event.payload_hash,
                external_job_ref: event.external_job_ref,
                external_job_ref_hash: event.external_job_ref_hash,
                event_snapshot: nextSnapshot,
                occurred_at: event.occurred_at,
              }),
            };
          });
          return {
            ...found,
            attempts: legacyAttempts,
            events: legacyEvents,
          };
        },
      },
    );
    const legacyReplayIntake = new ExperimentFoundationRealProviderIntakeV2Service({
      repository: legacyReplayReader,
      authorizationRepository: authRepo,
      cycleClosureLookup: { isCycleClosed: async () => false },
      executionBundleResolver: { resolveActiveReadyExact: async () => ({ revision: hf.bundle }) },
      profileResolver: async () => hf.profile,
      priceSource: async () => 100,
      canStartSource: async () => source,
      n7QueueReview: { confirmations },
      intakeEnabled: () => true,
      controlEnabled: () => true,
      now: () => NOW,
    });
    assert.equal((await legacyReplayIntake.startForApi(runId, { business_idempotency_key: legacyKey })).replayed, true);
    await assert.rejects(
      legacyReplayIntake.startForApi(runId, { business_idempotency_key: legacyKey, require_cp1_data_vocab_audit: true }),
      (err) => err instanceof AppError && err.statusCode === 409 && err.details?.reason_code === 'EXECUTION_ATTEMPT_IDEMPOTENCY_CONFLICT',
    );
  });

  it('promotes Writing leaves per-leaf with multi-round same-digest aggregation, non-blocking/not_applicable supersession, digest & packet invalidation, and safe error fallback', async () => {
    const { auditRepo, dossierRepo, service, createSignOffConfirmation } = createAuditHarness();
    const workspaceRepo = new InMemoryPaperWorkspaceRepository();
    const workspace = makeWorkspace();
    await workspaceRepo.createWorkspace({ ...workspace, now: NOW });

    const { packet: packet1, deliveryHash: deliveryHash1 } = makeScientificWritingPacket('wep_p3_1', 'current', '2');
    await dossierRepo.createWritingEntryPacket(packet1);

    const projectionService = new PaperWorkspaceProjectionService({
      workspaceRepo,
      piDossierRepo: dossierRepo,
      piAuditCheckpointRepo: auditRepo,
    });

    const getWritingPhase = (proj: Awaited<ReturnType<typeof projectionService.projectWorkspace>>) =>
      proj.phases.find((p) => p.key === 'writing')!;
    const getLeaf = (proj: Awaited<ReturnType<typeof projectionService.projectWorkspace>>, key: string) =>
      getWritingPhase(proj).steps.flatMap((s) => s.leaves).find((l) => l.key === key)!;

    // 1. Zero audit checkpoints -> exact P507/P513 backward compatibility
    const baseline = await projectionService.projectWorkspace(workspace);
    assert.deepEqual(baseline.alerts, []);
    assert.equal(baseline.active_gate.gate_kind, 'none');
    assert.equal(baseline.audit_checkpoints?.cp1_data_vocab.status, 'not_recorded');
    assert.equal(baseline.audit_checkpoints?.cp2_theory_proof.status, 'not_recorded');
    assert.equal(baseline.audit_checkpoints?.cp4_manuscript_cold_read.status, 'not_recorded');
    for (const leafKey of Object.values(CP4_MANUSCRIPT_COLD_READ_CHECK_TO_WRITING_LEAF)) {
      const leaf = getLeaf(baseline, leafKey);
      assert.equal(leaf.status, 'todo');
      assert.equal(leaf.authority, 'local_unmanaged');
    }

    // 2. Partial CP-4 audit (only `evidence_number_crosscheck` passed) on manuscript digest M1
    const digestM1 = h('a');
    const cp4Numbers = (await service.createAuditCheckpointRecord(PROJECT_ID, {
      checkpoint_kind: 'manuscript_cold_read',
      business_idempotency_key: 'cp4-m1-numbers',
      writing_entry_packet_id: packet1.writing_entry_packet_id,
      writing_delivery_hash: deliveryHash1,
      auditor_actor_type: 'system',
      auditor_profile: 'deterministic-number-crosschecker',
      subject_artifacts: [
        { artifact_role: 'manuscript_source', artifact_ref_or_path: 'paper/main.tex', sha256_digest: digestM1 },
      ],
      checks: [
        { check_code: 'evidence_number_crosscheck', status: 'passed', blocking: true, summary: 'All 12 numbers match delivery CSV' },
      ],
      summary: 'Automated number crosscheck passed',
    })).checkpoint;

    const afterUnsignedNumbers = await projectionService.projectWorkspace(workspace);
    assert.equal(getLeaf(afterUnsignedNumbers, 'w_local_numbers_audit').status, 'waiting_human');
    assert.equal(getLeaf(afterUnsignedNumbers, 'w_local_numbers_audit').authority, 'backend_proven');
    assert.equal(getLeaf(afterUnsignedNumbers, 'w_local_overclaim_check').status, 'todo');
    assert.equal(getLeaf(afterUnsignedNumbers, 'w_local_overclaim_check').authority, 'local_unmanaged');
    assert.equal(afterUnsignedNumbers.active_gate.gate_kind, 'audit_checkpoint_signoff');
    assert.equal(afterUnsignedNumbers.active_gate.checkpoint_id, cp4Numbers.audit_checkpoint_id);
    assert.equal(afterUnsignedNumbers.audit_checkpoints?.cp4_manuscript_cold_read.bound_manuscript_digest, digestM1);

    // Sign off automated numbers check -> promotes ONLY `w_local_numbers_audit` to `done`
    await service.signOffAuditCheckpoint(PROJECT_ID, cp4Numbers.audit_checkpoint_id, {
      confirmation_record_id: await createSignOffConfirmation(cp4Numbers),
    });
    const afterSignedNumbers = await projectionService.projectWorkspace(workspace);
    assert.equal(getLeaf(afterSignedNumbers, 'w_local_numbers_audit').status, 'done');
    assert.equal(getLeaf(afterSignedNumbers, 'w_local_numbers_audit').authority, 'backend_proven');
    const boundaryStep = getWritingPhase(afterSignedNumbers).steps.find((s) => s.key === 'w_boundary_audit')!;
    assert.equal(boundaryStep.authority, 'backend_proven');
    assert.equal(boundaryStep.completed_count, 1);
    const outlineStep = getWritingPhase(afterSignedNumbers).steps.find((s) => s.key === 'w_outline_citations')!;
    assert.equal(outlineStep.authority, 'local_unmanaged');

    // 3. Blocked cold-read round on SAME digest M1 with a passing sibling check:
    //    `w_local_overclaim_check` -> `blocked`, passing sibling `w_local_outline_claims` -> `active` (NEVER `waiting_human`),
    //    `w_local_numbers_audit` stays `done` from round 1, and `active_gate` is NOT `audit_checkpoint_signoff`.
    await service.createAuditCheckpointRecord(PROJECT_ID, {
      checkpoint_kind: 'manuscript_cold_read',
      business_idempotency_key: 'cp4-m1-blocked-referee',
      writing_entry_packet_id: packet1.writing_entry_packet_id,
      writing_delivery_hash: deliveryHash1,
      auditor_actor_type: 'llm',
      auditor_profile: 'cold-read-sigir-referee',
      subject_artifacts: [
        { artifact_role: 'manuscript_source', artifact_ref_or_path: 'paper/main.tex', sha256_digest: digestM1 },
      ],
      checks: [
        { check_code: 'outline_claim_mapping', status: 'passed', blocking: true, summary: 'Outline aligned' },
        { check_code: 'overclaim_and_submission_hygiene', status: 'failed', blocking: true, summary: 'Abstract overclaims generalization' },
      ],
      summary: 'Referee blocked on overclaim',
    });
    const afterBlockedReferee = await projectionService.projectWorkspace(workspace);
    assert.equal(getLeaf(afterBlockedReferee, 'w_local_numbers_audit').status, 'done');
    assert.equal(getLeaf(afterBlockedReferee, 'w_local_overclaim_check').status, 'blocked');
    assert.equal(getLeaf(afterBlockedReferee, 'w_local_outline_claims').status, 'active');
    assert.equal(afterBlockedReferee.active_gate.gate_kind, 'none');
    assert.equal(afterBlockedReferee.audit_checkpoints?.cp4_manuscript_cold_read.status, 'blocked');

    // 4. Non-blocking failure AND not_applicable supersede prior `passed` on same digest M1
    const cp4WarnAndNa = (await service.createAuditCheckpointRecord(PROJECT_ID, {
      checkpoint_kind: 'manuscript_cold_read',
      business_idempotency_key: 'cp4-m1-warn-and-na',
      writing_entry_packet_id: packet1.writing_entry_packet_id,
      writing_delivery_hash: deliveryHash1,
      auditor_actor_type: 'llm',
      subject_artifacts: [
        { artifact_role: 'manuscript_source', artifact_ref_or_path: 'paper/main.tex', sha256_digest: digestM1 },
      ],
      checks: [
        { check_code: 'overclaim_and_submission_hygiene', status: 'passed', blocking: true, summary: 'Re-checked ok' },
        { check_code: 'evidence_number_crosscheck', status: 'failed', blocking: false, summary: 'Minor rounding warning' },
        { check_code: 'outline_claim_mapping', status: 'not_applicable', blocking: false, summary: 'Short workshop format' },
      ],
      summary: 'Supersedes earlier passed checks with warning + not_applicable',
    })).checkpoint;
    assert.equal(cp4WarnAndNa.machine_verdict, 'passed_with_warnings');
    const beforeWarnSignOff = await projectionService.projectWorkspace(workspace);
    assert.equal(getLeaf(beforeWarnSignOff, 'w_local_numbers_audit').status, 'waiting_human');
    assert.equal(getLeaf(beforeWarnSignOff, 'w_local_outline_claims').status, 'todo');
    assert.equal(getLeaf(beforeWarnSignOff, 'w_local_outline_claims').authority, 'local_unmanaged');

    await service.signOffAuditCheckpoint(PROJECT_ID, cp4WarnAndNa.audit_checkpoint_id, {
      confirmation_record_id: await createSignOffConfirmation(cp4WarnAndNa),
    });
    const afterWarnSignOff = await projectionService.projectWorkspace(workspace);
    // Even after sign-off, non-blocking failed stays `active` (NEVER `done`)
    assert.equal(getLeaf(afterWarnSignOff, 'w_local_numbers_audit').status, 'active');
    assert.equal(getLeaf(afterWarnSignOff, 'w_local_overclaim_check').status, 'done');

    // 5. Revised manuscript digest M2 invalidates all M1 leaves and re-anchors `bound_manuscript_digest`
    const digestM2 = h('b');
    const cp4M2Part1 = (await service.createAuditCheckpointRecord(PROJECT_ID, {
      checkpoint_kind: 'manuscript_cold_read',
      business_idempotency_key: 'cp4-m2-part1',
      writing_entry_packet_id: packet1.writing_entry_packet_id,
      writing_delivery_hash: deliveryHash1,
      auditor_actor_type: 'system',
      subject_artifacts: [
        { artifact_role: 'manuscript_source', artifact_ref_or_path: 'paper/main.tex', sha256_digest: digestM2 },
      ],
      checks: [
        { check_code: 'evidence_number_crosscheck', status: 'passed', blocking: true, summary: 'M2 numbers verified' },
      ],
      summary: 'M2 automated numbers check',
    })).checkpoint;
    const afterM2Part1 = await projectionService.projectWorkspace(workspace);
    assert.equal(afterM2Part1.audit_checkpoints?.cp4_manuscript_cold_read.bound_manuscript_digest, digestM2);
    // Previous M1 `w_local_overclaim_check: done` was invalidated!
    assert.equal(getLeaf(afterM2Part1, 'w_local_overclaim_check').status, 'todo');
    assert.equal(getLeaf(afterM2Part1, 'w_local_overclaim_check').authority, 'local_unmanaged');

    // Compose remaining 5 checks on same digest M2 + sign off both -> 6/6 leaves done, Writing phase `done` (`已收口`)
    await service.signOffAuditCheckpoint(PROJECT_ID, cp4M2Part1.audit_checkpoint_id, {
      confirmation_record_id: await createSignOffConfirmation(cp4M2Part1),
    });
    const cp4M2Part2 = (await service.createAuditCheckpointRecord(PROJECT_ID, {
      checkpoint_kind: 'manuscript_cold_read',
      business_idempotency_key: 'cp4-m2-part2',
      writing_entry_packet_id: packet1.writing_entry_packet_id,
      writing_delivery_hash: deliveryHash1,
      auditor_actor_type: 'llm',
      subject_artifacts: [
        { artifact_role: 'manuscript_source', artifact_ref_or_path: 'paper/main.tex', sha256_digest: digestM2 },
      ],
      checks: [
        { check_code: 'outline_claim_mapping', status: 'passed', blocking: true, summary: 'ok' },
        { check_code: 'citation_boundary_hygiene', status: 'passed', blocking: true, summary: 'ok' },
        { check_code: 'method_experiment_draft_check', status: 'passed', blocking: true, summary: 'ok' },
        { check_code: 'limitations_discussion_check', status: 'passed', blocking: true, summary: 'ok' },
        { check_code: 'overclaim_and_submission_hygiene', status: 'passed', blocking: true, summary: 'ok' },
      ],
      summary: 'M2 full cold-read referee pass',
    })).checkpoint;
    await service.signOffAuditCheckpoint(PROJECT_ID, cp4M2Part2.audit_checkpoint_id, {
      confirmation_record_id: await createSignOffConfirmation(cp4M2Part2),
    });
    const fullyClosed = await projectionService.projectWorkspace(workspace);
    const writingPhase = getWritingPhase(fullyClosed);
    assert.equal(writingPhase.completed_count, 8);
    assert.equal(writingPhase.total_count, 8);
    assert.equal(writingPhase.status, 'done');
    assert.equal(writingPhase.status_tag, '已收口');
    assert.equal(fullyClosed.status_badge, '写作已收口');

    // 6. When current WritingEntryPacket changes to a new delivery hash or becomes stale, all promoted leaves invalidate
    const dossierRepoV2 = new InMemoryPaperImplementationResultClaimDossierRepository();
    const { packet: supersededPacket1 } = makeScientificWritingPacket('wep_p3_1', 'stale', '2');
    const { packet: currentPacket2, deliveryHash: deliveryHash2 } = makeScientificWritingPacket('wep_p3_2', 'current', '4');
    await dossierRepoV2.createWritingEntryPacket(supersededPacket1);
    await dossierRepoV2.createWritingEntryPacket(currentPacket2);
    assert.notEqual(deliveryHash1, deliveryHash2);

    const invalidatedProj = await new PaperWorkspaceProjectionService({
      workspaceRepo,
      piDossierRepo: dossierRepoV2,
      piAuditCheckpointRepo: auditRepo,
    }).projectWorkspace(workspace);
    for (const leafKey of Object.values(CP4_MANUSCRIPT_COLD_READ_CHECK_TO_WRITING_LEAF)) {
      const leaf = invalidatedProj.phases
        .find((p) => p.key === 'writing')!
        .steps.flatMap((s) => s.leaves)
        .find((l) => l.key === leafKey)!;
      assert.equal(leaf.status, 'todo');
      assert.equal(leaf.authority, 'local_unmanaged');
    }

    // Also test CP-4 creation rejects non-current packet and mismatched writing_delivery_hash
    const serviceWithSuperseded = new PaperImplementationAuditCheckpointService({
      projectRepository: { findProjectById: async (id) => (id === PROJECT_ID ? makeProject() : null) },
      auditCheckpointRepository: auditRepo,
      resultClaimDossierRepository: dossierRepoV2,
    });
    await assert.rejects(
      serviceWithSuperseded.createAuditCheckpointRecord(PROJECT_ID, {
        checkpoint_kind: 'manuscript_cold_read',
        business_idempotency_key: 'cp4-superseded-reject',
        writing_entry_packet_id: supersededPacket1.writing_entry_packet_id,
        writing_delivery_hash: deliveryHash1,
        auditor_actor_type: 'llm',
        subject_artifacts: [
          { artifact_role: 'manuscript_source', artifact_ref_or_path: 'paper/main.tex', sha256_digest: digestM2 },
        ],
        checks: [{ check_code: 'evidence_number_crosscheck', status: 'passed', blocking: true, summary: 'ok' }],
        summary: 'Must reject superseded packet',
      }),
      (err) => err instanceof AppError && err.statusCode === 409 && err.details?.reason_code === 'WRITING_ENTRY_PACKET_NOT_CURRENT',
    );
    await assert.rejects(
      serviceWithSuperseded.createAuditCheckpointRecord(PROJECT_ID, {
        checkpoint_kind: 'manuscript_cold_read',
        business_idempotency_key: 'cp4-bad-delivery-hash',
        writing_entry_packet_id: currentPacket2.writing_entry_packet_id,
        writing_delivery_hash: deliveryHash1,
        auditor_actor_type: 'llm',
        subject_artifacts: [
          { artifact_role: 'manuscript_source', artifact_ref_or_path: 'paper/main.tex', sha256_digest: digestM2 },
        ],
        checks: [{ check_code: 'evidence_number_crosscheck', status: 'passed', blocking: true, summary: 'ok' }],
        summary: 'Must reject mismatched delivery hash',
      }),
      (err) => err instanceof AppError && err.statusCode === 409 && err.details?.reason_code === 'WRITING_DELIVERY_HASH_MISMATCH',
    );

    // 7. Repository read failure degrades safely with sanitized AUDIT_CHECKPOINTS_UNAVAILABLE warning
    const degradedProj = await new PaperWorkspaceProjectionService({
      workspaceRepo,
      piDossierRepo: dossierRepo,
      piAuditCheckpointRepo: {
        listAuditCheckpointRecords: async () => {
          throw new Error('FATAL: secret-postgres-connection-string-leaked');
        },
      },
    }).projectWorkspace(workspace);
    assert.equal(degradedProj.audit_checkpoints, null);
    const unavailableAlert = degradedProj.alerts.find((a) => a.code === 'AUDIT_CHECKPOINTS_UNAVAILABLE');
    assert.ok(unavailableAlert);
    assert.equal(unavailableAlert.severity, 'warning');
    assert.ok(!unavailableAlert.message.includes('secret-postgres-connection-string-leaked'));
  });

  it('serves all four /audit-checkpoints HTTP routes with exact status codes and idempotency', async () => {
    const project = makeProject();
    const basePiRepo = new InMemoryPaperImplementationRepository();
    const piRepo: typeof basePiRepo = Object.assign(
      Object.create(Object.getPrototypeOf(basePiRepo)),
      basePiRepo,
      {
        findProjectById: async (id: string) => (id === PROJECT_ID ? project : null),
      },
    );
    const confirmations = new InMemoryPaperImplementationHumanConfirmationRepository();
    const auditRepo = new InMemoryPaperImplementationAuditCheckpointRepository({
      confirmationRepository: confirmations,
    });
    const app = buildApp({
      backgroundWorkEnabled: false,
      paperImplementationRepository: piRepo,
      paperImplementationHumanConfirmationRepository: confirmations,
      paperImplementationAuditCheckpointRepository: auditRepo,
    });

    try {
      const createPayload = {
        checkpoint_kind: 'theory_proof' as const,
        business_idempotency_key: 'http-cp2-1',
        auditor_actor_type: 'llm' as const,
        auditor_profile: 'math-referee',
        subject_artifacts: [
          {
            artifact_role: 'theorem_ledger' as const,
            artifact_ref_or_path: 'proofs/ledger.md',
            sha256_digest: h('e'),
          },
        ],
        checks: [
          {
            check_code: 'counterexample_boundary_check',
            status: 'passed' as const,
            blocking: true,
            summary: 'Boundary conditions hold',
          },
        ],
        summary: 'HTTP CP-2 theorem ledger audit',
      };

      const createdRes = await app.inject({
        method: 'POST',
        url: `/paper-implementation/projects/${PROJECT_ID}/audit-checkpoints`,
        payload: createPayload,
      });
      assert.equal(createdRes.statusCode, 201);
      const createdBody = createdRes.json<{ checkpoint: AuditCheckpointRecord; replayed: boolean }>();
      assert.equal(createdBody.replayed, false);
      const cpId = createdBody.checkpoint.audit_checkpoint_id;

      const replayRes = await app.inject({
        method: 'POST',
        url: `/paper-implementation/projects/${PROJECT_ID}/audit-checkpoints`,
        payload: createPayload,
      });
      assert.equal(replayRes.statusCode, 200);
      assert.equal(replayRes.json<{ replayed: boolean }>().replayed, true);

      const listRes = await app.inject({
        method: 'GET',
        url: `/paper-implementation/projects/${PROJECT_ID}/audit-checkpoints?checkpoint_kind=theory_proof`,
      });
      assert.equal(listRes.statusCode, 200);
      assert.equal(listRes.json<{ items: AuditCheckpointRecord[] }>().items.length, 1);

      const getRes = await app.inject({
        method: 'GET',
        url: `/paper-implementation/projects/${PROJECT_ID}/audit-checkpoints/${cpId}`,
      });
      assert.equal(getRes.statusCode, 200);
      assert.equal(getRes.json<{ record: AuditCheckpointRecord }>().record.audit_checkpoint_id, cpId);

      // Create strict-human confirmation and sign off via HTTP
      const hcRes = await app.inject({
        method: 'POST',
        url: `/paper-implementation/projects/${PROJECT_ID}/human-confirmations`,
        payload: {
          confirmation_scope: 'audit_checkpoint_signoff',
          target_refs: [
            {
              ref_type: 'audit_checkpoint',
              ref_id: cpId,
              version_id: createdBody.checkpoint.record_content_hash,
            },
          ],
          reviewed_sources: [
            {
              source_ref: { ref_type: 'audit_checkpoint', ref_id: cpId },
              source_hash: createdBody.checkpoint.record_content_hash,
            },
          ],
          confirmed_by_actor_type: 'human',
          confirmed_by_actor_id: 'researcher_http',
          rationale: 'Approved theorem ledger check.',
        },
      });
      assert.equal(hcRes.statusCode, 201);
      const confirmationId = hcRes.json<{ confirmation_record_id: string }>().confirmation_record_id;

      const signOffRes = await app.inject({
        method: 'POST',
        url: `/paper-implementation/projects/${PROJECT_ID}/audit-checkpoints/${cpId}/sign-off`,
        payload: { confirmation_record_id: confirmationId },
      });
      assert.equal(signOffRes.statusCode, 200);
      const signedBody = signOffRes.json<{ checkpoint: AuditCheckpointRecord; replayed: boolean }>();
    assert.equal(signedBody.replayed, false);
      assert.equal(signedBody.checkpoint.confirmation_record_id, confirmationId);
    } finally {
      await app.close();
    }
  });

  it('enforces Astra Pass 1 concurrency, append-order, replay-before-currency, inactive-project, custom-blocker, and excluded-cycle invariants', async () => {
    const { confirmations, auditRepo, dossierRepo, service, createSignOffConfirmation } = createAuditHarness();

    // 1. In-memory concurrent sign-off race with two distinct confirmations serializes cleanly (0 burned confirmations)
    const cp2 = (await service.createAuditCheckpointRecord(PROJECT_ID, {
      checkpoint_kind: 'theory_proof',
      business_idempotency_key: 'astra-mem-race-cp2',
      auditor_actor_type: 'llm',
      subject_artifacts: [{ artifact_role: 'proof_manuscript', artifact_ref_or_path: 'p.tex', sha256_digest: h('a') }],
      checks: [{ check_code: 'proof_completeness_check', status: 'passed', blocking: true, summary: 'ok' }],
      summary: 'Concurrent sign-off target',
    })).checkpoint;
    const raceHc1 = await createSignOffConfirmation(cp2);
    const raceHc2 = await createSignOffConfirmation(cp2);
    const raceSettled = await Promise.allSettled([
      service.signOffAuditCheckpoint(PROJECT_ID, cp2.audit_checkpoint_id, { confirmation_record_id: raceHc1 }),
      service.signOffAuditCheckpoint(PROJECT_ID, cp2.audit_checkpoint_id, { confirmation_record_id: raceHc2 }),
    ]);
    assert.equal(raceSettled.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(raceSettled.filter((r) => r.status === 'rejected').length, 1);
    const winnerId = (raceSettled.find((r) => r.status === 'fulfilled') as PromiseFulfilledResult<{ checkpoint: AuditCheckpointRecord }>).value.checkpoint.confirmation_record_id;
    const loserId = winnerId === raceHc1 ? raceHc2 : raceHc1;
    assert.equal((await confirmations.findHumanConfirmationRecordById(PROJECT_ID, loserId))?.consumed_at, null);

    // 2. Append-sequence ordering wins even when two checkpoints share identical `created_at` timestamps
    const fixedClockService = new PaperImplementationAuditCheckpointService({
      projectRepository: { findProjectById: async (id) => (id === PROJECT_ID ? makeProject() : null) },
      auditCheckpointRepository: auditRepo,
      validationRepository: {
        findValidationCycleById: async (p, c) =>
          p === PROJECT_ID && c === CYCLE_ID
            ? ({ validation_cycle_id: CYCLE_ID, implementation_project_id: PROJECT_ID } as ValidationCycle)
            : null,
      },
      preparationRepository: { find: async (id) => (id === PREP_ID ? makePreparationReceipt() : null) },
      now: () => NOW,
    });
    const receipt = makePreparationReceipt();
    const expected = computeExpectedCp1InputManifest(receipt.preview.intent);
    const cp1First = (await fixedClockService.createAuditCheckpointRecord(PROJECT_ID, {
      audit_checkpoint_id: 'cp_zzz_first',
      checkpoint_kind: 'data_vocab',
      business_idempotency_key: 'same-ms-1',
      validation_cycle_id: CYCLE_ID,
      preparation_id: PREP_ID,
      preparation_preview_hash: receipt.preview.preview_hash,
      preparation_source_hash: receipt.preview.source_hash,
      auditor_actor_type: 'system',
      subject_artifacts: [{ artifact_role: 'dataset_or_vocab_manifest', artifact_ref_or_path: 'm.json', sha256_digest: expected.expected_manifest_digest }],
      checks: [
        { check_code: 'label_leakage_hygiene', status: 'passed', blocking: true, summary: 'ok' },
        { check_code: 'dataset_digest_integrity', status: 'passed', blocking: true, summary: 'ok' },
        { check_code: 'split_protocol_alignment', status: 'passed', blocking: true, summary: 'ok' },
      ],
      summary: 'First same-ms pass',
    })).checkpoint;
    const cp1Second = (await fixedClockService.createAuditCheckpointRecord(PROJECT_ID, {
      audit_checkpoint_id: 'cp_aaa_second',
      checkpoint_kind: 'data_vocab',
      business_idempotency_key: 'same-ms-2',
      validation_cycle_id: CYCLE_ID,
      preparation_id: PREP_ID,
      preparation_preview_hash: receipt.preview.preview_hash,
      preparation_source_hash: receipt.preview.source_hash,
      auditor_actor_type: 'system',
      subject_artifacts: [{ artifact_role: 'dataset_or_vocab_manifest', artifact_ref_or_path: 'm.json', sha256_digest: expected.expected_manifest_digest }],
      checks: [
        { check_code: 'label_leakage_hygiene', status: 'failed', blocking: true, summary: 'Late blocker' },
        { check_code: 'dataset_digest_integrity', status: 'passed', blocking: true, summary: 'ok' },
        { check_code: 'split_protocol_alignment', status: 'passed', blocking: true, summary: 'ok' },
      ],
      summary: 'Second same-ms blocker',
    })).checkpoint;
    assert.ok((cp1Second.append_sequence ?? 0) > (cp1First.append_sequence ?? 0));
    const latestCp1 = await auditRepo.findLatestCp1AuditForPreparation(PROJECT_ID, PREP_ID);
    assert.equal(latestCp1?.audit_checkpoint_id, 'cp_aaa_second');
    assert.equal(latestCp1?.machine_verdict, 'blocked');

    // 3. Template drift rejects CP-1 creation
    const driftedReceipt = makePreparationReceipt({
      preview: { ...receipt.preview, template_hash: h('0') },
    });
    const driftedService = new PaperImplementationAuditCheckpointService({
      projectRepository: { findProjectById: async (id) => (id === PROJECT_ID ? makeProject() : null) },
      auditCheckpointRepository: auditRepo,
      preparationRepository: { find: async () => driftedReceipt },
    });
    await assert.rejects(
      driftedService.createAuditCheckpointRecord(PROJECT_ID, {
        checkpoint_kind: 'data_vocab',
        business_idempotency_key: 'cp1-drifted-template',
        validation_cycle_id: CYCLE_ID,
        preparation_id: PREP_ID,
        preparation_preview_hash: driftedReceipt.preview.preview_hash,
        preparation_source_hash: driftedReceipt.preview.source_hash,
        auditor_actor_type: 'system',
        subject_artifacts: [{ artifact_role: 'dataset_or_vocab_manifest', artifact_ref_or_path: 'm.json', sha256_digest: expected.expected_manifest_digest }],
        checks: [
          { check_code: 'label_leakage_hygiene', status: 'passed', blocking: true, summary: 'ok' },
          { check_code: 'dataset_digest_integrity', status: 'passed', blocking: true, summary: 'ok' },
          { check_code: 'split_protocol_alignment', status: 'passed', blocking: true, summary: 'ok' },
        ],
        summary: 'Must reject drifted template',
      }),
      (err) => err instanceof AppError && err.statusCode === 409 && err.details?.reason_code === 'PREPARATION_SOURCE_DRIFT',
    );

    // 4. Exact replay of CP-4 succeeds after packet turns stale AND after project turns inactive, while fresh writes reject on inactive projects
    const { packet: p1, deliveryHash: dh1 } = makeScientificWritingPacket('wep_replay_1', 'current', '2');
    await dossierRepo.createWritingEntryPacket(p1);
    const cp4Req = {
      checkpoint_kind: 'manuscript_cold_read' as const,
      business_idempotency_key: 'cp4-replay-after-stale',
      writing_entry_packet_id: p1.writing_entry_packet_id,
      writing_delivery_hash: dh1,
      auditor_actor_type: 'llm' as const,
      subject_artifacts: [{ artifact_role: 'manuscript_source' as const, artifact_ref_or_path: 'main.tex', sha256_digest: h('d') }],
      checks: [{ check_code: 'evidence_number_crosscheck', status: 'passed' as const, blocking: true, summary: 'ok' }],
      summary: 'Initial CP-4 record',
    };
    const createdCp4 = await service.createAuditCheckpointRecord(PROJECT_ID, cp4Req);
    assert.equal(createdCp4.replayed, false);

    const staleDossierRepo = new InMemoryPaperImplementationResultClaimDossierRepository();
    const { packet: staleP1 } = makeScientificWritingPacket('wep_replay_1', 'stale', '2');
    await staleDossierRepo.createWritingEntryPacket(staleP1);
    const inactiveProjectService = new PaperImplementationAuditCheckpointService({
      projectRepository: {
        findProjectById: async (id) =>
          id === PROJECT_ID ? { ...makeProject(), lifecycle_status: 'archived' } : null,
      },
      auditCheckpointRepository: auditRepo,
      resultClaimDossierRepository: staleDossierRepo,
    });
    const replayedAfterStaleAndArchive = await inactiveProjectService.createAuditCheckpointRecord(PROJECT_ID, cp4Req);
    assert.equal(replayedAfterStaleAndArchive.replayed, true);
    assert.equal(replayedAfterStaleAndArchive.checkpoint.audit_checkpoint_id, createdCp4.checkpoint.audit_checkpoint_id);

    await assert.rejects(
      inactiveProjectService.createAuditCheckpointRecord(PROJECT_ID, {
        ...cp4Req,
        business_idempotency_key: 'cp4-fresh-on-archived',
      }),
      (err) => err instanceof AppError && err.statusCode === 409 && err.details?.reason_code === 'PROJECT_NOT_ACTIVE',
    );

    // 5. Projection invariants: newest-current packet selection (independent of list order),
    //    custom CP-4 blocker keeps Writing open, separate signable round stays actionable,
    //    and excluded cycles (null active cycle/prep) do not reactivate cycle-scoped CP-1/CP-2 gates.
    const { packet: olderCurrent, deliveryHash: olderDh } = makeScientificWritingPacket('wep_cur_1', 'current', '2');
    const { packet: newerCurrent, deliveryHash: newerDh } = makeScientificWritingPacket('wep_cur_2', 'current', '5');
    olderCurrent.created_at = '2026-12-05T10:00:00.000Z';
    newerCurrent.created_at = '2026-12-05T12:00:00.000Z';

    const projRepo = new InMemoryPaperImplementationAuditCheckpointRepository({
      confirmationRepository: confirmations,
    });
    const projDossier = new InMemoryPaperImplementationResultClaimDossierRepository();
    await projDossier.createWritingEntryPacket(olderCurrent);
    await projDossier.createWritingEntryPacket(newerCurrent);
    const projAuditSvc = new PaperImplementationAuditCheckpointService({
      projectRepository: { findProjectById: async (id) => (id === PROJECT_ID ? makeProject() : null) },
      auditCheckpointRepository: projRepo,
      resultClaimDossierRepository: projDossier,
    });
    // Record + sign off all 6 mapped leaves on NEWER current packet, then add a custom blocking CP-4 check + separate unsigned passing round
    const allSix = (await projAuditSvc.createAuditCheckpointRecord(PROJECT_ID, {
      checkpoint_kind: 'manuscript_cold_read',
      business_idempotency_key: 'p5-all-six',
      writing_entry_packet_id: newerCurrent.writing_entry_packet_id,
      writing_delivery_hash: newerDh,
      auditor_actor_type: 'llm',
      subject_artifacts: [{ artifact_role: 'manuscript_source', artifact_ref_or_path: 'main.tex', sha256_digest: h('c') }],
      checks: Object.keys(CP4_MANUSCRIPT_COLD_READ_CHECK_TO_WRITING_LEAF).map((code) => ({
        check_code: code,
        status: 'passed' as const,
        blocking: true,
        summary: 'ok',
      })),
      summary: 'All 6 canonical checks passed',
    })).checkpoint;
    await projAuditSvc.signOffAuditCheckpoint(PROJECT_ID, allSix.audit_checkpoint_id, {
      confirmation_record_id: await createSignOffConfirmation(allSix),
    });
    // Custom blocking check on same digest keeps Writing blocked even though all 6 mapped leaves are done
    await projAuditSvc.createAuditCheckpointRecord(PROJECT_ID, {
      checkpoint_kind: 'manuscript_cold_read',
      business_idempotency_key: 'p5-custom-blocker',
      writing_entry_packet_id: newerCurrent.writing_entry_packet_id,
      writing_delivery_hash: newerDh,
      auditor_actor_type: 'llm',
      subject_artifacts: [{ artifact_role: 'manuscript_source', artifact_ref_or_path: 'main.tex', sha256_digest: h('c') }],
      checks: [{ check_code: 'ethics_checklist_custom', status: 'failed', blocking: true, summary: 'Missing ethics statement' }],
      summary: 'Blocked by custom ethics check',
    });
    // Separate signable round on same digest stays signable (active_gate exposed)
    const signableExtra = (await projAuditSvc.createAuditCheckpointRecord(PROJECT_ID, {
      checkpoint_kind: 'manuscript_cold_read',
      business_idempotency_key: 'p5-separate-signable',
      writing_entry_packet_id: newerCurrent.writing_entry_packet_id,
      writing_delivery_hash: newerDh,
      auditor_actor_type: 'system',
      subject_artifacts: [{ artifact_role: 'manuscript_source', artifact_ref_or_path: 'main.tex', sha256_digest: h('c') }],
      checks: [{ check_code: 'evidence_number_crosscheck', status: 'passed', blocking: true, summary: 'Re-verified' }],
      summary: 'Separate signable round',
    })).checkpoint;

    const wsRepo2 = new InMemoryPaperWorkspaceRepository();
    const ws2 = makeWorkspace();
    await wsRepo2.createWorkspace({ ...ws2, now: NOW });
    const projResult = await new PaperWorkspaceProjectionService({
      workspaceRepo: wsRepo2,
      piDossierRepo: projDossier,
      piAuditCheckpointRepo: projRepo,
    }).projectWorkspace(ws2);
    // Selected newest current packet (not olderCurrent inserted first!)
    assert.equal(projResult.audit_checkpoints?.cp4_manuscript_cold_read.bound_writing_entry_packet_id, newerCurrent.writing_entry_packet_id);
    assert.equal(projResult.audit_checkpoints?.cp4_manuscript_cold_read.bound_writing_delivery_hash, newerDh);
    assert.notEqual(olderDh, newerDh);
    // Writing stays blocked due to custom blocker, while separate signable round exposes sign-off gate
    const wPhase = projResult.phases.find((p) => p.key === 'writing')!;
    assert.equal(wPhase.status, 'blocked');
    assert.equal(wPhase.status_tag, '审计阻塞');
    assert.equal(projResult.active_gate.gate_kind, 'audit_checkpoint_signoff');
    assert.equal(projResult.active_gate.checkpoint_id, signableExtra.audit_checkpoint_id);

    // Excluded-cycle test: when activeValidationCycleId === null and activePreparationId === null,
    // cycle-scoped CP-1 and CP-2 records are NOT surfaced as active gates, while project-level CP-2 IS.
    const excludedCycleProjection = buildPaperWorkspaceAuditCheckpointProjection({
      records: [
        cp1First, // cycle-scoped CP-1
        {
          ...cp2,
          audit_checkpoint_id: 'cp2_excluded_cycle',
          validation_cycle_id: 'vc_aborted',
          confirmation_record_id: null,
          signed_off_at: null,
        },
      ],
      activeValidationCycleId: null,
      activePreparationId: null,
      writingPackets: [],
    });
    assert.equal(excludedCycleProjection.summary.cp1_data_vocab.status, 'not_recorded');
    assert.equal(excludedCycleProjection.summary.cp2_theory_proof.status, 'not_recorded');
    assert.equal(excludedCycleProjection.pendingSignOffGate, null);

    // 6. Fresh non-CP-1 writes reject `resolved_materials_hash` explicitly; retrying a fresh null-digest
    //    record with an added `resolved_materials_hash` rejects with 409 AUDIT_CHECKPOINT_IDEMPOTENCY_CONFLICT;
    //    a legacy record that hashed the digest while leaving the column null still replays exactly.
    await assert.rejects(
      service.createAuditCheckpointRecord(PROJECT_ID, {
        checkpoint_kind: 'theory_proof',
        business_idempotency_key: 'cp2-fresh-materials-reject',
        resolved_materials_hash: h('7'),
        auditor_actor_type: 'llm',
        subject_artifacts: [{ artifact_role: 'proof_manuscript', artifact_ref_or_path: 'p.tex', sha256_digest: h('a') }],
        checks: [{ check_code: 'proof_completeness_check', status: 'passed', blocking: true, summary: 'ok' }],
        summary: 'Fresh CP-2 with materials hash must reject',
      }),
      (err) => err instanceof AppError && err.statusCode === 400 && err.details?.reason_code === 'RESOLVED_MATERIALS_HASH_CP1_ONLY',
    );
    const freshNullCp2Key = 'cp2-fresh-null-materials-conflict';
    const freshNullCp2Base = {
      checkpoint_kind: 'theory_proof' as const,
      business_idempotency_key: freshNullCp2Key,
      auditor_actor_type: 'llm' as const,
      subject_artifacts: [{ artifact_role: 'proof_manuscript' as const, artifact_ref_or_path: 'p.tex', sha256_digest: h('a') }],
      checks: [{ check_code: 'proof_completeness_check', status: 'passed' as const, blocking: true, summary: 'ok' }],
      summary: 'Fresh CP-2 without materials hash',
    };
    const createdNullCp2 = await service.createAuditCheckpointRecord(PROJECT_ID, freshNullCp2Base);
    assert.equal(createdNullCp2.replayed, false);
    assert.equal((await service.createAuditCheckpointRecord(PROJECT_ID, freshNullCp2Base)).replayed, true);
    await assert.rejects(
      service.createAuditCheckpointRecord(PROJECT_ID, {
        ...freshNullCp2Base,
        resolved_materials_hash: h('7'),
      }),
      (err) => err instanceof AppError && err.statusCode === 409 && err.details?.reason_code === 'AUDIT_CHECKPOINT_IDEMPOTENCY_CONFLICT',
    );

    const legacyKey = 'cp2-legacy-materials-included';
    const legacyPayload = {
      checkpoint_kind: 'theory_proof' as const,
      business_idempotency_key: legacyKey,
      resolved_materials_hash: h('7'),
      auditor_actor_type: 'llm' as const,
      subject_artifacts: [{ artifact_role: 'proof_manuscript' as const, artifact_ref_or_path: 'p.tex', sha256_digest: h('a') }],
      checks: [{ check_code: 'proof_completeness_check', status: 'passed' as const, blocking: true, summary: 'ok' }],
      summary: 'Legacy CP-2 (hash included digest, stored column null)',
    };
    const expectedHash = `sha256:${sha256Text(stableStringify({
      schema_version: 'PaperImplementationAuditCheckpointRecord@v1',
      implementation_project_id: PROJECT_ID,
      checkpoint_kind: 'theory_proof',
      validation_cycle_id: null,
      preparation_id: null,
      preparation_preview_hash: null,
      preparation_source_hash: null,
      resolved_materials_hash: h('7'),
      writing_entry_packet_id: null,
      writing_delivery_hash: null,
      primary_subject_digest: h('a'),
      auditor_actor_type: 'llm',
      auditor_actor_id: null,
      auditor_profile: null,
      subject_artifacts: legacyPayload.subject_artifacts,
      checks: legacyPayload.checks,
      machine_verdict: 'passed',
      summary: legacyPayload.summary,
    }))}`;
    await auditRepo.createAuditCheckpointRecord({
      audit_checkpoint_id: 'cp_legacy_included',
      implementation_project_id: PROJECT_ID,
      checkpoint_kind: 'theory_proof',
      validation_cycle_id: null,
      preparation_id: null,
      preparation_preview_hash: null,
      preparation_source_hash: null,
      resolved_materials_hash: null,
      writing_entry_packet_id: null,
      writing_delivery_hash: null,
      primary_subject_digest: h('a'),
      business_idempotency_key: legacyKey,
      auditor_actor_type: 'llm',
      auditor_actor_id: null,
      auditor_profile: null,
      subject_artifacts: legacyPayload.subject_artifacts,
      checks: legacyPayload.checks,
      machine_verdict: 'passed',
      summary: legacyPayload.summary,
      record_content_hash: expectedHash,
      confirmation_record_id: null,
      signed_off_at: null,
      created_at: NOW,
      updated_at: NOW,
    });
    const replayed = await service.createAuditCheckpointRecord(PROJECT_ID, legacyPayload);
    assert.equal(replayed.replayed, true);
    assert.equal(replayed.checkpoint.audit_checkpoint_id, 'cp_legacy_included');
  });
});
