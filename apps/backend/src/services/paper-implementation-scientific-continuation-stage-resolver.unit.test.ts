import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolvePaperImplementationScientificContinuationStage,
  type PaperImplementationScientificContinuationOwnerState,
} from './paper-implementation-scientific-continuation-stage-resolver.js';

function ownerState(
  overrides: Partial<PaperImplementationScientificContinuationOwnerState> = {},
): PaperImplementationScientificContinuationOwnerState {
  return {
    implementation_project_id: 'implementation_project_001',
    project_lifecycle_status: 'active',
    has_admitted_motive: true,
    coordinator_runs: [],
    active_validation_cycle_count: 1,
    validation_cycle_id: 'validation_cycle_001',
    validation_cycle_status: 'admitted',
    experiment: {
      admitted_branch_count: 1,
      branch_id: 'branch_001',
      work_order_revision_id: 'revision_001',
      supported_envelope: true,
      run_id: 'run_001',
      cell_count: 2,
      attempt_count: 2,
      active_attempt_count: 0,
      successful_cell_count: 2,
      failed_cell_count: 0,
      scientific_result_ids: ['result_001', 'result_002'],
      scientific_validation_report_id: 'report_001',
    },
    closure_id: 'closure_001',
    result_packet_id: 'packet_001',
    claim_id: 'claim_001',
    claim_requires_human_confirmation: false,
    dossier_id: 'dossier_001',
    dossier_status: 'ready_for_writing',
    dossier_trace_status: 'complete',
    ...overrides,
  };
}

test('bound scientific handoff exposes deterministic waiting, paid interpretation and explicit review without automatic actions', () => {
  const state = ownerState({ closure_id: null, result_packet_id: null, claim_id: null, dossier_id: null, dossier_status: null,
    dossier_trace_status: null, scientific_handoff: { state: 'collecting_facts', enabled: true, expected_cycle_version: 0,
      expected_closure_watermark_hash: `sha256:${'a'.repeat(64)}`, interpretation_request: null, invocations: [], blocker_code: 'SCIENTIFIC_FINALIZATION_PENDING' } });
  state.experiment!.scientific_result_ids = []; state.experiment!.scientific_validation_report_id = null;
  let resolved = resolvePaperImplementationScientificContinuationStage(state);
  assert.equal(resolved.response.blocker?.code, 'SCIENTIFIC_FINALIZATION_PENDING');
  assert.equal(resolved.response.next_action.action, 'repeat_continuation'); assert.equal(resolved.automatic_action, null);
  state.scientific_handoff!.enabled = false;
  resolved = resolvePaperImplementationScientificContinuationStage(state);
  assert.equal(resolved.response.blocker?.code, 'EXPERIMENT_CONTINUITY_DISABLED');
  assert.equal(resolved.response.blocker?.retryable, false);
  state.scientific_handoff!.enabled = true;
  state.scientific_handoff!.state = 'blocked'; state.scientific_handoff!.blocker_code = 'BRANCH_HEAD_NOT_FROZEN';
  resolved = resolvePaperImplementationScientificContinuationStage(state);
  assert.equal(resolved.response.status, 'blocked'); assert.equal(resolved.response.blocker?.code, 'BRANCH_HEAD_NOT_FROZEN');
  state.scientific_handoff!.state = 'awaiting_evidence_relay';
  assert.equal(resolvePaperImplementationScientificContinuationStage(state).response.status, 'waiting_for_evidence_relay');
  state.scientific_handoff!.state = 'interpretation_ready';
  resolved = resolvePaperImplementationScientificContinuationStage(state);
  assert.equal(resolved.response.status, 'ready_for_scientific_interpretation');
  assert.equal(resolved.response.next_action.requires_paid_authorization, true); assert.equal(resolved.automatic_action, null);
  state.scientific_handoff!.state = 'proposal_pending_review';
  resolved = resolvePaperImplementationScientificContinuationStage(state);
  assert.equal(resolved.response.status, 'waiting_for_interpretation_review');
  assert.equal(resolved.response.next_action.requires_human_confirmation, true); assert.equal(resolved.automatic_action, null);
});
