import assert from 'node:assert/strict';
import test from 'node:test';

import type {
  CreateClaimCandidateRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import { AppError } from '../errors/app-error.js';
import { sha256Text } from './literature-content-processing-utils.js';
import {
  NOW,
  PROJECT_ID,
  VALIDATION_CYCLE_ID,
  RUN_EVIDENCE_ID,
  RUN_EVIDENCE_CONTENT_HASH,
  CLOSURE_ID,
  CLOSURE_SNAPSHOT_HASH,
  ref,
  makeV2RunEvidenceUnit,
  storedClosure,
  validResultRequest,
  validClaimRequest,
  validDossierRequest,
  setup,
} from './paper-implementation-result-claim-dossier-test-fixtures.js';

test('direct ResultInterpretationPacket materialization remains closed with ValidationCycleClosed as sole trigger', async () => {
  const { service } = await setup();
  await assert.rejects(
    service.createResultInterpretationPacket(PROJECT_ID, validResultRequest()),
    (error) => error instanceof AppError
      && error.errorCode === 'GATE_CONSTRAINT_FAILED'
      && error.details?.reason_code === 'RESULT_INTERPRETATION_PACKET_MATERIALIZATION_CLOSED',
  );
});

test('closure-bound packet, claim, closed-Cycle dossier, and writing packet preserve the downstream ready path', async () => {
  const { service } = await setup();
  const claim = await service.createClaimCandidate(PROJECT_ID, validClaimRequest());
  assert.equal(claim.claim_trace_packet_id, 'claim_trace_packet_001');
  assert.equal(claim.claim_status, 'supported');
  assert.equal(
    claim.result_interpretation_packet_refs[0]?.version_id,
    'sha256:test-packet-content-001',
  );

  const dossier = await service.createImplementationDossier(PROJECT_ID, {
    dossier_id: 'implementation_dossier_001',
    dossier_status: 'ready_for_writing',
    result_interpretation_packet_ids: ['result_interpretation_packet_001'],
    claim_candidate_ids: ['claim_candidate_001'],
    claim_trace_packet_ids: ['claim_trace_packet_001'],
    closed_validation_cycle_snapshot_refs: [{
      validation_cycle_id: VALIDATION_CYCLE_ID,
      closure_id: CLOSURE_ID,
      closure_snapshot_hash: CLOSURE_SNAPSHOT_HASH,
    }],
    experiment_section: {
      failed_run_refs: [ref('run_evidence_unit', RUN_EVIDENCE_ID)],
      inconclusive_run_refs: [],
      negative_result_refs: [],
      excluded_stale_or_invalidated_evidence_refs: [],
      experiment_limitations: ['One failed run is retained as boundary evidence.'],
    },
    claim_section: {
      admitted_claim_refs: [ref('claim_candidate', 'claim_candidate_001')],
      rejected_claim_refs: [],
      forbidden_overclaims: ['broad generalization'],
      claim_ceiling: 'moderate',
    },
    readiness: {
      readiness_gate_result_id: 'dossier_readiness_gate_001',
      blocker_refs: [],
      warning_refs: [],
      readiness_notes: [],
    },
    trace_manifest_id: 'trace_manifest_dossier_001',
    projection_policy_version_id: 'writing_projection_policy_v1',
  });
  assert.equal(dossier.dossier_status, 'ready_for_writing');
  assert.equal(dossier.failed_run_count, 1);
  assert.equal(
    dossier.source.result_interpretation_packet_refs[0]?.version_id,
    'sha256:test-packet-content-001',
  );
  assert.deepEqual(dossier.source.closed_validation_cycle_snapshot_refs, [{
    validation_cycle_id: VALIDATION_CYCLE_ID,
    closure_id: CLOSURE_ID,
    closure_snapshot_hash: CLOSURE_SNAPSHOT_HASH,
  }]);

  const packet = await service.createWritingEntryPacket(PROJECT_ID, dossier.dossier_id, {
    projection_policy_version_id: 'writing_projection_policy_v1',
  });
  assert.equal(packet.dossier_hash, dossier.dossier_hash);
  assert.equal(packet.packet_status, 'current');
});

test('claim boundary blocks interpretation refs as support and forbidden overclaims', async () => {
  const { service } = await setup();

  const memoSupport = validClaimRequest();
  memoSupport.support_refs = [ref('result_interpretation_packet', 'result_interpretation_packet_001')];
  await assert.rejects(
    service.createClaimCandidate(PROJECT_ID, memoSupport),
    (error) => error instanceof AppError && error.message.includes('interpretation refs as evidence'),
  );

  const unsupportedSupport = validClaimRequest();
  unsupportedSupport.support_refs = [ref('validation_cycle', VALIDATION_CYCLE_ID)];
  await assert.rejects(
    service.createClaimCandidate(PROJECT_ID, unsupportedSupport),
    (error) => error instanceof AppError && error.message.includes('support must point'),
  );

  for (const refType of ['literature_ref', 'source_ref', 'evidence_unit']) {
    const broadContextSupport = validClaimRequest();
    broadContextSupport.support_refs = [ref(refType, `${refType}_001`)];
    await assert.rejects(
      service.createClaimCandidate(PROJECT_ID, broadContextSupport),
      (error) => error instanceof AppError && error.message.includes('support must point'),
    );
  }

  const overclaim = validClaimRequest();
  overclaim.claim_statement = 'The method gives broad generalization across all tasks.';
  await assert.rejects(
    service.createClaimCandidate(PROJECT_ID, overclaim),
    (error) => error instanceof AppError && error.message.includes('forbidden overclaim'),
  );

  const paraphraseOverclaim = validClaimRequest();
  paraphraseOverclaim.claim_statement = 'The method is universally reliable and globally superior across all datasets.';
  await assert.rejects(
    service.createClaimCandidate(PROJECT_ID, paraphraseOverclaim),
    (error) => error instanceof AppError && error.message.includes('forbidden overclaim'),
  );
});

test('closed interpretation view claim ceiling bounds downstream claim strength', async () => {
  const { service } = await setup(undefined, undefined, 'tentative');
  await assert.rejects(
    service.createClaimCandidate(PROJECT_ID, validClaimRequest()),
    (error) => error instanceof AppError
      && error.message.includes('exceeds the accepted ResultAnalysis claim ceiling'),
  );
});

test('claim support accepts an exact v2 REU only after its ValidationCycle is closed', async () => {
  const { service } = await setup();
  const claim = await service.createClaimCandidate(PROJECT_ID, validClaimRequest());
  assert.equal(claim.support_refs[0]?.ref_id, RUN_EVIDENCE_ID);
  assert.equal(claim.support_refs[0]?.version_id, RUN_EVIDENCE_CONTENT_HASH);
});

test('claim run evidence support must preserve the exact included Packet binding', async () => {
  const { service } = await setup();
  const request = validClaimRequest();
  request.support_refs = [ref('run_evidence_unit', RUN_EVIDENCE_ID)];
  await assert.rejects(
    service.createClaimCandidate(PROJECT_ID, request),
    (error) => error instanceof AppError
      && error.message.includes('exactly bound to an included closed Packet'),
  );
});

test('claim support rejects a v2 REU from an open ValidationCycle', async () => {
  const { service } = await setup(storedClosure(), {
    status: 'v2_open',
    run_evidence_unit: makeV2RunEvidenceUnit(),
  });
  await assert.rejects(
    service.createClaimCandidate(PROJECT_ID, validClaimRequest()),
    (error) => error instanceof AppError
      && error.statusCode === 409
      && error.errorCode === 'GATE_CONSTRAINT_FAILED'
      && error.message.includes('requires a v2 ValidationCycle closure'),
  );
});

test('claim support explicitly rejects a legacy-only REU with stable cutover semantics', async () => {
  const { service } = await setup(storedClosure(), {
    status: 'legacy_record_not_eligible',
  });
  await assert.rejects(
    service.createClaimCandidate(PROJECT_ID, validClaimRequest()),
    (error) => error instanceof AppError
      && error.statusCode === 409
      && error.errorCode === 'GATE_CONSTRAINT_FAILED'
      && error.details?.reason_code === 'LEGACY_RECORD_NOT_ELIGIBLE',
  );
});

test('claim support rejects an exact v2 REU content-hash mismatch', async () => {
  const { service } = await setup(storedClosure(), {
    status: 'v2_content_hash_mismatch',
    run_evidence_unit: makeV2RunEvidenceUnit(),
  });
  const request = validClaimRequest();
  request.support_refs = [ref('run_evidence_unit', RUN_EVIDENCE_ID, 'sha256:wrong-content')];
  await assert.rejects(
    service.createClaimCandidate(PROJECT_ID, request),
    (error) => error instanceof AppError
      && error.statusCode === 409
      && error.message.includes('content hash does not match'),
  );
});

test('claim without claim trace stays pending and cannot be admitted to ready dossier', async () => {
  const { service } = await setup();

  const pendingRequest = validClaimRequest();
  delete (pendingRequest as Partial<CreateClaimCandidateRequest>).claim_trace_packet_id;
  const pending = await service.createClaimCandidate(PROJECT_ID, pendingRequest);
  assert.equal(pending.claim_status, 'support_pending_trace');
  assert.equal(pending.claim_trace_packet_id, null);

  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, validDossierRequest()),
    (error) => error instanceof AppError && error.message.includes('supported trace-ready status'),
  );
});

test('ready dossier rejects blockers and unresolved admitted claim disposition', async () => {
  const { service } = await setup();
  await service.createClaimCandidate(PROJECT_ID, validClaimRequest());

  const blocked = validDossierRequest();
  blocked.readiness.blocker_refs = [ref('gate_result', 'unresolved_blocker_001')];
  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, blocked),
    (error) => error instanceof AppError && error.message.includes('blocker_refs'),
  );

  const emptyAdmitted = validDossierRequest();
  emptyAdmitted.claim_section.admitted_claim_refs = [];
  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, emptyAdmitted),
    (error) => error instanceof AppError && error.message.includes('admitted claim ref'),
  );

  const mismatchedAdmitted = validDossierRequest();
  mismatchedAdmitted.claim_section.admitted_claim_refs = [ref('claim_candidate', 'claim_candidate_missing')];
  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, mismatchedAdmitted),
    (error) => error instanceof AppError && error.message.includes('included ClaimCandidate'),
  );
});

test('ready dossier preserves Packet lineage, claim ceilings, and forbidden overclaims', async () => {
  const { service, resultClaimRepository } = await setup();
  const claim = await service.createClaimCandidate(PROJECT_ID, validClaimRequest());

  const unboundClaim = {
    ...claim,
    claim_candidate_id: 'claim_candidate_unbound',
    result_interpretation_packet_refs: [ref(
      'result_interpretation_packet',
      'result_interpretation_packet_other',
    )],
  };
  await resultClaimRepository.createClaimCandidate(unboundClaim);
  const unboundDossier = validDossierRequest();
  unboundDossier.claim_candidate_ids = [unboundClaim.claim_candidate_id];
  unboundDossier.claim_section.admitted_claim_refs = [
    ref('claim_candidate', unboundClaim.claim_candidate_id),
  ];
  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, unboundDossier),
    (error) => error instanceof AppError
      && error.message.includes('lineage must be fully covered'),
  );

  const excessiveCeiling = validDossierRequest();
  excessiveCeiling.claim_section.claim_ceiling = 'strong';
  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, excessiveCeiling),
    (error) => error instanceof AppError
      && error.message.includes('exceeds an included closed Packet ceiling'),
  );

  const insufficientCeiling = validDossierRequest();
  insufficientCeiling.claim_section.claim_ceiling = 'tentative';
  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, insufficientCeiling),
    (error) => error instanceof AppError
      && error.message.includes('lower than an admitted ClaimCandidate strength'),
  );

  const missingBoundary = validDossierRequest();
  missingBoundary.claim_section.forbidden_overclaims = ['different boundary'];
  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, missingBoundary),
    (error) => error instanceof AppError
      && error.message.includes('preserve every Packet and ClaimCandidate forbidden overclaim'),
  );
});

test('ready dossier consumes only declared closed snapshots without consulting legacy REU diagnostics', async () => {
  const { service } = await setup();
  await service.createClaimCandidate(PROJECT_ID, validClaimRequest());
  const dossier = await service.createImplementationDossier(PROJECT_ID, validDossierRequest());
  assert.equal(dossier.dossier_status, 'ready_for_writing');
  assert.deepEqual(dossier.source.closed_validation_cycle_snapshot_refs, [{
    validation_cycle_id: VALIDATION_CYCLE_ID,
    closure_id: CLOSURE_ID,
    closure_snapshot_hash: CLOSURE_SNAPSHOT_HASH,
  }]);
});

test('ready dossier must preserve a negative Closure primary comparison fact', async () => {
  const negativeClosure = storedClosure();
  negativeClosure.closure.scientific_disposition = 'negative';
  negativeClosure.closure.selected_exit_key = 'revise-or-abandon';
  negativeClosure.closure.scientific_authority!.registered_relation =
    'contradicts_registered_expectation';
  const { service } = await setup(negativeClosure);
  await service.createClaimCandidate(PROJECT_ID, validClaimRequest());
  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, validDossierRequest()),
    (error) => error instanceof AppError
      && error.message.includes('preserve the negative primary comparison fact'),
  );
  const request = validDossierRequest();
  request.experiment_section.negative_result_refs = [ref(
    'scientific_comparison_fact',
    'comparison-fact-001',
    'sha256:comparison-fact-001',
  )];
  const dossier = await service.createImplementationDossier(PROJECT_ID, request);
  assert.equal(dossier.dossier_status, 'ready_for_writing');
});

test('ready dossier fails closed when a declared ValidationCycle has no v2 closure', async () => {
  const { service } = await setup(null);
  await service.createClaimCandidate(PROJECT_ID, validClaimRequest());
  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, validDossierRequest()),
    (error) => error instanceof AppError
      && error.errorCode === 'GATE_CONSTRAINT_FAILED'
      && error.message.includes('must resolve to closed ValidationCycle v2 authority'),
  );
});

test('ready dossier rejects tampered closure identity and snapshot hash', async () => {
  const { service } = await setup();
  await service.createClaimCandidate(PROJECT_ID, validClaimRequest());
  for (const drift of [
    { closure_id: 'closure_tampered', closure_snapshot_hash: CLOSURE_SNAPSHOT_HASH },
    { closure_id: CLOSURE_ID, closure_snapshot_hash: 'sha256:tampered' },
  ]) {
    const request = validDossierRequest();
    request.closed_validation_cycle_snapshot_refs = [{
      validation_cycle_id: VALIDATION_CYCLE_ID,
      ...drift,
    }];
    await assert.rejects(
      service.createImplementationDossier(PROJECT_ID, request),
      (error) => error instanceof AppError
        && error.errorCode === 'GATE_CONSTRAINT_FAILED'
        && error.message.includes('preserve every Packet exact Closure snapshot'),
    );
  }
});

test('ready dossier rejects a closed snapshot owned by another project', async () => {
  const { service } = await setup(storedClosure('foreign_project'));
  await service.createClaimCandidate(PROJECT_ID, validClaimRequest());
  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, validDossierRequest()),
    (error) => error instanceof AppError
      && error.errorCode === 'GATE_CONSTRAINT_FAILED'
      && error.message.includes('different project'),
  );
});

test('strong claim requires explicit human confirmation', async () => {
  const { service } = await setup();
  const strongClaim = validClaimRequest();
  strongClaim.claim_strength = 'strong';
  await assert.rejects(
    service.createClaimCandidate(PROJECT_ID, strongClaim),
    (error) => error instanceof AppError && error.message.includes('human confirmation'),
  );
});

test('T-124 G5 FIX-A item 3: a claim run_evidence support ref must resolve to a project v2 RunEvidenceUnit', async () => {
  const { service } = await setup();
  const phantomSupport = validClaimRequest();
  phantomSupport.support_refs = [ref('run_evidence_unit', 'run_evidence_unit_phantom')];
  await assert.rejects(
    service.createClaimCandidate(PROJECT_ID, phantomSupport),
    (error) => error instanceof AppError
      && error.errorCode === 'GATE_CONSTRAINT_FAILED'
      && error.message.includes('must resolve to v2 RunEvidenceUnit objects in this project'),
  );
  // The declared project REU still passes (positive control).
  const ok = await service.createClaimCandidate(PROJECT_ID, validClaimRequest());
  assert.equal(ok.claim_candidate_id, 'claim_candidate_001');
});

test('T-124 G5 FIX-A item 9: strong claim confirmation reviewed_claim_statement_hash binds to the claim statement', async () => {
  const { service, confirmationRepository } = await setup(undefined, undefined, 'strong');

  const baseConfirmation = {
    implementation_project_id: PROJECT_ID,
    confirmation_scope: 'strong_claim_acceptance' as const,
    target_refs: [ref('claim_candidate', 'claim_candidate_001')],
    reviewed_sources: [],
    transition_attempt_ref: null,
    gate_result_refs: [],
    rationale: 'Reviewed the exact claim wording.',
    confirmed_by_actor_type: 'human' as const,
    confirmed_by_actor_id: 'reviewer_001',
    policy_version_id: null,
    status: 'active' as const,
    status_reason: null,
    created_at: NOW,
    updated_at: null,
  };

  // (a) A confirmation whose hash does not match the claim statement is rejected.
  await confirmationRepository.createHumanConfirmationRecord({
    ...baseConfirmation,
    confirmation_record_id: 'pi_human_confirmation_hash_mismatch',
    reviewed_claim_statement_hash: sha256Text('A different claim statement than the one being written.'),
  });
  const mismatched = validClaimRequest();
  mismatched.claim_strength = 'strong';
  mismatched.boundary = {
    ...mismatched.boundary,
    human_confirmation_ref: ref('human_confirmation_record', 'pi_human_confirmation_hash_mismatch'),
  };
  await assert.rejects(
    service.createClaimCandidate(PROJECT_ID, mismatched),
    (error) => error instanceof AppError
      && error.errorCode === 'GATE_CONSTRAINT_FAILED'
      && error.message.includes('reviewed_claim_statement_hash does not match'),
  );

  // (b) A confirmation whose hash matches the exact claim statement passes.
  await confirmationRepository.createHumanConfirmationRecord({
    ...baseConfirmation,
    confirmation_record_id: 'pi_human_confirmation_hash_match',
    reviewed_claim_statement_hash: sha256Text('The method improves the admitted benchmark metric.'),
  });
  const matched = validClaimRequest();
  matched.claim_strength = 'strong';
  matched.boundary = {
    ...matched.boundary,
    human_confirmation_ref: ref('human_confirmation_record', 'pi_human_confirmation_hash_match'),
  };
  const created = await service.createClaimCandidate(PROJECT_ID, matched);
  assert.equal(created.claim_strength, 'strong');
});

test('writing packet cannot be projected from a non-ready dossier', async () => {
  const { service } = await setup();
  const dossier = await service.createImplementationDossier(PROJECT_ID, {
    dossier_id: 'implementation_dossier_001',
    dossier_status: 'draft',
    result_interpretation_packet_ids: ['result_interpretation_packet_001'],
    claim_candidate_ids: [],
    claim_trace_packet_ids: [],
    closed_validation_cycle_snapshot_refs: [{
      validation_cycle_id: VALIDATION_CYCLE_ID,
      closure_id: CLOSURE_ID,
      closure_snapshot_hash: CLOSURE_SNAPSHOT_HASH,
    }],
    experiment_section: {
      failed_run_refs: [],
      inconclusive_run_refs: [],
      negative_result_refs: [],
      excluded_stale_or_invalidated_evidence_refs: [],
      experiment_limitations: [],
    },
    claim_section: {
      admitted_claim_refs: [],
      rejected_claim_refs: [],
      forbidden_overclaims: [],
      claim_ceiling: 'tentative',
    },
    readiness: {
      blocker_refs: [],
      warning_refs: [],
      readiness_notes: [],
    },
    trace_manifest_id: 'trace_manifest_dossier_001',
  });
  await assert.rejects(
    service.createWritingEntryPacket(PROJECT_ID, dossier.dossier_id, {}),
    (error) => error instanceof AppError && error.message.includes('ready_for_writing'),
  );
});

test('result claim feedback delegates to T-093 implementation feedback authority', async () => {
  const { service, feedbackRecorder } = await setup();
  const result = await service.recordResultClaimFeedbackEvent(PROJECT_ID, {
    feedback_trigger: 'lower_claim_ceiling',
    severity: 'warning',
    summary: 'Result evidence lowers the claim ceiling.',
  });
  assert.equal(result.feedback_event.feedback_type, 'lower_claim_ceiling');
  assert.equal(feedbackRecorder.calls[0]?.recommended_upstream_action, 'recheck_topic_selection');
});

test('strong claim confirmation ref must resolve to an active strong-claim-scope record', async () => {
  const { service, confirmationRepository } = await setup(undefined, undefined, 'strong');
  const strongClaim = validClaimRequest();
  strongClaim.claim_strength = 'strong';
  strongClaim.boundary = {
    ...strongClaim.boundary,
    human_confirmation_ref: ref('human_confirmation_record', 'pi_human_confirmation_fabricated'),
  };
  await assert.rejects(
    service.createClaimCandidate(PROJECT_ID, strongClaim),
    (error) => error instanceof AppError
      && error.message.includes('must resolve to an existing HumanConfirmationRecord'),
  );

  await confirmationRepository.createHumanConfirmationRecord({
    confirmation_record_id: 'pi_human_confirmation_wrong_scope',
    implementation_project_id: PROJECT_ID,
    confirmation_scope: 'motive_portfolio_decision',
    target_refs: [ref('claim_candidate', 'claim_candidate_001')],
    reviewed_sources: [],
    transition_attempt_ref: null,
    gate_result_refs: [],
    rationale: 'Reviewed the portfolio impact.',
    confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'reviewer_001',
    policy_version_id: null,
    status: 'active',
    status_reason: null,
    created_at: NOW,
    updated_at: null,
  });
  strongClaim.boundary = {
    ...strongClaim.boundary,
    human_confirmation_ref: ref('human_confirmation_record', 'pi_human_confirmation_wrong_scope'),
  };
  await assert.rejects(
    service.createClaimCandidate(PROJECT_ID, strongClaim),
    (error) => error instanceof AppError
      && error.message.includes('scope strong_claim_acceptance'),
  );

  await confirmationRepository.createHumanConfirmationRecord({
    confirmation_record_id: 'pi_human_confirmation_strong_001',
    implementation_project_id: PROJECT_ID,
    confirmation_scope: 'strong_claim_acceptance',
    target_refs: [ref('claim_candidate', 'claim_candidate_001')],
    reviewed_sources: [],
    transition_attempt_ref: null,
    gate_result_refs: [],
    rationale: 'Reviewed run evidence and boundary before accepting the strong claim.',
    confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'reviewer_001',
    policy_version_id: null,
    status: 'active',
    status_reason: null,
    created_at: NOW,
    updated_at: null,
  });
  strongClaim.boundary = {
    ...strongClaim.boundary,
    human_confirmation_ref: ref('human_confirmation_record', 'pi_human_confirmation_strong_001'),
  };
  const created = await service.createClaimCandidate(PROJECT_ID, strongClaim);
  assert.equal(created.claim_strength, 'strong');
  assert.equal(created.human_confirmation_required, true);
});

test('strong claim confirmation is target-bound and consumed exactly once', async () => {
  const { service, confirmationRepository } = await setup(undefined, undefined, 'strong');

  // A record whose target_refs do not cover this claim candidate is rejected.
  await confirmationRepository.createHumanConfirmationRecord({
    confirmation_record_id: 'pi_human_confirmation_other_target',
    implementation_project_id: PROJECT_ID,
    confirmation_scope: 'strong_claim_acceptance',
    target_refs: [ref('claim_candidate', 'claim_candidate_unrelated')],
    reviewed_sources: [],
    transition_attempt_ref: null,
    gate_result_refs: [],
    rationale: 'Reviewed a different claim.',
    confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'reviewer_001',
    policy_version_id: null,
    status: 'active',
    status_reason: null,
    created_at: NOW,
    updated_at: null,
  });
  const strongClaim = validClaimRequest();
  strongClaim.claim_strength = 'strong';
  strongClaim.boundary = {
    ...strongClaim.boundary,
    human_confirmation_ref: ref('human_confirmation_record', 'pi_human_confirmation_other_target'),
  };
  await assert.rejects(
    service.createClaimCandidate(PROJECT_ID, strongClaim),
    (error) => error instanceof AppError
      && error.errorCode === 'GATE_CONSTRAINT_FAILED'
      && error.message.includes('target_refs must cover the authorized object'),
  );

  // A record covering the claim is consumed by the successful create.
  await confirmationRepository.createHumanConfirmationRecord({
    confirmation_record_id: 'pi_human_confirmation_consumable',
    implementation_project_id: PROJECT_ID,
    confirmation_scope: 'strong_claim_acceptance',
    target_refs: [ref('claim_candidate', 'claim_candidate_001')],
    reviewed_sources: [],
    transition_attempt_ref: null,
    gate_result_refs: [],
    rationale: 'Reviewed the strong claim.',
    confirmed_by_actor_type: 'human',
    confirmed_by_actor_id: 'reviewer_001',
    policy_version_id: null,
    status: 'active',
    status_reason: null,
    created_at: NOW,
    updated_at: null,
  });
  strongClaim.boundary = {
    ...strongClaim.boundary,
    human_confirmation_ref: ref('human_confirmation_record', 'pi_human_confirmation_consumable'),
  };
  const created = await service.createClaimCandidate(PROJECT_ID, strongClaim);
  assert.equal(created.claim_strength, 'strong');
  const consumedRecord = await confirmationRepository.findHumanConfirmationRecordById(
    PROJECT_ID,
    'pi_human_confirmation_consumable',
  );
  assert.equal(consumedRecord?.consumed_at, NOW);
  assert.equal(consumedRecord?.consumed_by_ref?.ref_type, 'claim_candidate');
  assert.equal(consumedRecord?.consumed_by_ref?.ref_id, 'claim_candidate_001');

  // Reusing the consumed record for another decision is rejected.
  await assert.rejects(
    service.createClaimCandidate(PROJECT_ID, strongClaim),
    (error) => error instanceof AppError
      && error.errorCode === 'GATE_CONSTRAINT_FAILED'
      && error.message.includes('already been consumed'),
  );
});

test('ready dossier rejects unresolvable readiness gate results', async () => {
  const { service } = await setup();
  await service.createClaimCandidate(PROJECT_ID, validClaimRequest());
  const request = validDossierRequest();
  request.readiness = {
    ...request.readiness,
    readiness_gate_result_id: 'dossier_readiness_gate_missing',
  };
  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, request),
    (error) => error instanceof AppError
      && error.message.includes('must resolve to a persisted TraceGateResult'),
  );
});

test('ready dossier rejects readiness gate results targeting a different trace manifest', async () => {
  const { service, traceRepository } = await setup();
  await service.createClaimCandidate(PROJECT_ID, validClaimRequest());
  await traceRepository.createTraceGateResult({
    gate_result_id: 'dossier_readiness_gate_other_manifest',
    implementation_project_id: PROJECT_ID,
    trace_manifest_id: 'trace_manifest_claim_001',
    gate_status: 'passed',
    trace_status: 'complete',
    blocker_codes: [],
    repair_queue_item_refs: [],
    created_at: NOW,
  });
  const request = validDossierRequest();
  request.readiness = {
    ...request.readiness,
    readiness_gate_result_id: 'dossier_readiness_gate_other_manifest',
  };
  await assert.rejects(
    service.createImplementationDossier(PROJECT_ID, request),
    (error) => error instanceof AppError
      && error.message.includes('must target the expected trace manifest'),
  );
});
