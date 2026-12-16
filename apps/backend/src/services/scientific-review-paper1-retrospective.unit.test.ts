import assert from 'node:assert/strict';
import test from 'node:test';

import type { ReleaseReviewPayload } from '@paper-engineering-assistant/shared/research-lifecycle/paper-project-contracts';
import type {
  ScientificReviewFinding,
  SubmissionArtifactEvidence,
  VenueProfile,
} from '@paper-engineering-assistant/shared/research-lifecycle/scientific-review-obligations-contracts';
import { AppError } from '../errors/app-error.js';
import { InMemoryResearchLifecycleRepository } from '../repositories/in-memory-research-lifecycle-repository.js';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { InMemoryTopicSelectionResearchCheckpointRepository } from '../repositories/in-memory-topic-selection-research-checkpoint-repository.js';
import {
  NOW, PROJECT_ID, ref, setup, storedClosure, validClaimRequest, validDossierRequest,
} from './paper-implementation-result-claim-dossier-test-fixtures.js';
import { ResearchLifecycleService } from './research-lifecycle-service.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import { coverageAssessment, coverageRow, evidenceMap, evidenceUnit } from './topic-selection-evidence-landscape-test-fixtures.js';
import { TopicSelectionResearchCheckpointService } from './topic-selection-research-checkpoint-service.js';

const SIGIR_2027: VenueProfile = {
  venue: 'SIGIR',
  year: 2027,
  track: 'Full Papers',
  contribution_style: 'theory_and_empirical',
  max_nonreference_pages: 9,
  appendix_after_limit_allowed: false,
  anonymous_submission: true,
  open_license_required: false,
};

const PAPER_1_V10: SubmissionArtifactEvidence = {
  reviewed_pdf_sha256: 'a'.repeat(64),
  current_pdf_sha256: 'a'.repeat(64),
  nonreference_page_count: 9,
  has_appendix_after_limit: false,
  anonymity_verified: true,
  central_theorem_proof_status: 'motivated_certificate_in_body',
  dataset_licenses: [{ dataset_id: 'paper-1-benchmark', redistributable: true, license_tag: 'CC-BY-4.0' }],
};

const releasePayload = {
  decision: 'approve',
  reviewers: ['paper-1-reviewer'],
  risk_flags: [],
  label_policy: 'sigir-2027',
} satisfies ReleaseReviewPayload;

const openFinding: ScientificReviewFinding = {
  finding_id: 'prior-art-1',
  dimension: 'prior_art_coverage',
  severity: 'blocking',
  summary: 'Adjacent formulation coverage is still open.',
  disposition: 'open',
};

function gateFailure(error: unknown, status = 409): error is AppError {
  return error instanceof AppError
    && error.statusCode === status
    && error.errorCode === 'GATE_CONSTRAINT_FAILED';
}

async function setupRelease() {
  const repository = new InMemoryResearchLifecycleRepository();
  const service = new ResearchLifecycleService(repository);
  const { paper_id } = await service.createPaperProject({
    title_card_id: 'paper-1-retrospective',
    title: 'Paper 1',
    created_by: 'human',
    initial_context: { literature_evidence_ids: ['LIT-PAPER-1'] },
  });
  return { service, repository, review: (payload: ReleaseReviewPayload) => service.reviewReleaseGate(paper_id, payload), paper_id };
}

test('R1 proxy_validity blocks has_pmid as an unsupported, unbounded control, or deployment surrogate', async () => {
  const { service } = await setup();
  const request = validClaimRequest();
  request.claim_statement = 'The has_pmid feature improves retrieval in deployment.';
  for (const proxy_class of ['unsupported_proxy', 'negative_control', 'controlled_surrogate'] as const) {
    request.boundary.scientific_review = { proxy_class };
    await assert.rejects(service.createClaimCandidate(PROJECT_ID, request),
      (error) => gateFailure(error) && error.details?.dimension === 'proxy_validity');
  }
  request.scope.excluded_scope_notes = ['Only English documents were evaluated.'];
  request.boundary.scientific_review = { proxy_class: 'controlled_surrogate' };
  await assert.rejects(service.createClaimCandidate(PROJECT_ID, request),
    (error) => gateFailure(error) && error.details?.dimension === 'proxy_validity');
  request.claim_statement = 'The has_pmid surrogate isolates metadata effects on the admitted benchmark only.';
  request.scope.excluded_scope_notes = [];
  await assert.rejects(service.createClaimCandidate(PROJECT_ID, request),
    (error) => gateFailure(error) && error.details?.dimension === 'proxy_validity');
  request.scope.excluded_scope_notes = ['Production retrieval is outside the surrogate scope.'];
  assert.equal((await service.createClaimCandidate(PROJECT_ID, request)).claim_status, 'supported');
});

test('R2 proxy_validity admits has_pmid as a bounded negative_result_claim', async () => {
  const { service } = await setup();
  const request = validClaimRequest();
  request.claim_type = 'negative_result_claim';
  request.claim_statement = 'The has_pmid negative control failed to establish a retrieval benefit.';
  request.scope.negative_scope_notes = ['Metadata-only negative control on the admitted benchmark.'];
  request.boundary.scientific_review = { proxy_class: 'negative_control' };
  const claim = await service.createClaimCandidate(PROJECT_ID, request);
  assert.equal(claim.claim_type, 'negative_result_claim');
  assert.equal(claim.boundary.scientific_review?.proxy_class, 'negative_control');
});

test('R3 baseline_adequacy blocks first-stage fusion with the over-fetching baseline still open', async () => {
  const { service } = await setup();
  const claim = validClaimRequest();
  claim.claim_statement = 'First-stage fusion improves the primary metric on the admitted benchmark.';
  claim.boundary.scientific_review = { baseline_disposition: 'open' };
  await service.createClaimCandidate(PROJECT_ID, claim);
  const dossier = validDossierRequest();
  await assert.rejects(service.createImplementationDossier(PROJECT_ID, dossier),
    (error) => gateFailure(error) && error.details?.dimension === 'baseline_adequacy');
  dossier.readiness.scientific_review = {
    baseline_disposition: 'open',
    baseline_rationale: 'Over-fetching plus exact post-filtering is still unassessed.',
  };
  await assert.rejects(service.createImplementationDossier(PROJECT_ID, dossier),
    (error) => gateFailure(error) && error.details?.dimension === 'baseline_adequacy');
  dossier.readiness.scientific_review = { baseline_disposition: 'not_applicable_with_reason', baseline_rationale: ' ' };
  await assert.rejects(service.createImplementationDossier(PROJECT_ID, dossier), gateFailure);
});

test('R4 baseline_adequacy admits the pure-theory gamma_2 claim with a reasoned baseline exemption', async () => {
  const { service } = await setup();
  const claim = validClaimRequest();
  claim.claim_type = 'analysis_claim';
  claim.claim_statement = 'The gamma_2 capacity bound holds for the stated class of matrices.';
  await service.createClaimCandidate(PROJECT_ID, claim);
  const dossier = validDossierRequest();
  dossier.readiness.scientific_review = {
    venue_profile: { ...SIGIR_2027, contribution_style: 'pure_theory' },
    baseline_disposition: 'not_applicable_with_reason',
    baseline_rationale: 'The bound is proved for a matrix class and makes no operational comparison.',
    proof_status: 'self_contained_in_body',
  };
  assert.equal((await service.createImplementationDossier(PROJECT_ID, dossier)).dossier_status, 'ready_for_writing');
});

test('R5 proof_self_containedness blocks an external-only central proof at both gates', async () => {
  const proof_status = 'external_only_central_proof';
  const { service } = await setup();
  const claim = validClaimRequest();
  claim.boundary.scientific_review = { proof_status };
  await service.createClaimCandidate(PROJECT_ID, claim);
  const dossier = validDossierRequest();
  dossier.readiness.scientific_review = { venue_profile: SIGIR_2027, proof_status };
  await assert.rejects(service.createImplementationDossier(PROJECT_ID, dossier),
    (error) => gateFailure(error) && error.details?.dimension === 'proof_self_containedness');
  dossier.readiness.scientific_review = { venue_profile: SIGIR_2027 };
  await assert.rejects(service.createImplementationDossier(PROJECT_ID, dossier),
    (error) => gateFailure(error) && error.details?.dimension === 'proof_self_containedness');

  const { review } = await setupRelease();
  await assert.rejects(review({
    ...releasePayload,
    venue_profile: SIGIR_2027,
    submission_readiness: { ...PAPER_1_V10, central_theorem_proof_status: proof_status },
  }), (error) => gateFailure(error, 422) && Array.isArray(error.details?.blocking_reasons));
});

test('R6 proof_self_containedness admits the motivated primal-dual quartic certificate', async () => {
  const { service } = await setup();
  const claim = validClaimRequest();
  claim.claim_type = 'analysis_claim';
  claim.claim_statement = 'The primal-dual quartic certificate follows from primal contact geometry and complementary slackness.';
  claim.boundary.scientific_review = { proof_status: 'unmotivated_cas_constant' };
  await assert.rejects(service.createClaimCandidate(PROJECT_ID, claim),
    (error) => gateFailure(error) && error.details?.dimension === 'proof_self_containedness');
  claim.boundary.scientific_review = { proof_status: 'motivated_certificate_in_body' };
  await service.createClaimCandidate(PROJECT_ID, claim);
  const dossier = validDossierRequest();
  dossier.readiness.scientific_review = { venue_profile: SIGIR_2027, proof_status: 'unmotivated_cas_constant' };
  await assert.rejects(service.createImplementationDossier(PROJECT_ID, dossier),
    (error) => gateFailure(error) && error.details?.dimension === 'proof_self_containedness');
  dossier.readiness.scientific_review.proof_status = 'motivated_certificate_in_body';
  assert.equal((await service.createImplementationDossier(PROJECT_ID, dossier)).dossier_status, 'ready_for_writing');
});

test('R7 prior_art_coverage blocks IR-only search and admits assessed IR, DB and TCS formulations', async () => {
  const service = new TopicSelectionResearchCheckpointService(
    new InMemoryTopicSelectionResearchCheckpointRepository(),
    new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository()),
  );
  const irRows = [
    { ...coverageRow('coverage_support', 'support'), research_community: 'IR' },
    { ...coverageRow('coverage_challenge', 'challenge'), research_community: 'ir ' },
    { ...coverageRow('coverage_baseline', 'baseline'), research_community: 'IR' },
  ];
  const dbRow = {
    ...coverageRow('coverage_db', 'baseline'),
    required: false,
    query: 'DB filtered vector search NHQ UNG ACORN',
    research_community: 'DB',
  };
  const tcsRow = {
    ...coverageRow('coverage_tcs', 'baseline'),
    required: false,
    query: 'TCS gamma_2 factorization',
    research_community: 'TCS',
  };
  const assessments = [...irRows, dbRow, tcsRow].map(({ coverage_row_intent_id: id }) =>
    coverageAssessment(`assessment-${id}`, id, 'satisfied', NOW));
  const input = {
    evidence_map: evidenceMap(),
    evidence_units: [evidenceUnit('support', 'support'), evidenceUnit('challenge', 'challenge'), evidenceUnit('baseline', 'baseline')],
    conflict_sets: [],
    coverage_row_intents: irRows,
    coverage_assessments: assessments.slice(0, irRows.length),
    scientific_coverage_policy: { require_cross_community_formulation_coverage: true },
  };
  const blocked = await service.materializeEvidenceLandscapeCheckpoint(input);
  assert.equal(blocked.allowed_actions.includes('advance'), false);
  const blockedPacket = await service.getPacket(blocked.research_checkpoint_id);
  assert.deepEqual(blockedPacket.packet_payload.policy_issues, [{
    code: 'PRIOR_ART_CROSS_COMMUNITY_COVERAGE_REQUIRED',
    message: 'Prior-art coverage requires satisfied formulation search intents spanning at least two research communities.',
    refs: [],
  }]);

  const covered = await service.materializeEvidenceLandscapeCheckpoint({
    ...input,
    coverage_row_intents: [...irRows, dbRow, tcsRow],
    coverage_assessments: assessments,
  });
  assert.equal(covered.allowed_actions.includes('advance'), true);
  assert.deepEqual((await service.getPacket(covered.research_checkpoint_id)).packet_payload.prior_art_coverage,
    { ok: true, communities: ['db', 'ir', 'tcs'] });

  const equivalent = await service.materializeEvidenceLandscapeCheckpoint({
    ...input,
    coverage_row_intents: [
      { ...irRows[0]!, formulation_equivalence_communities: ['IR', 'DB'] },
      ...irRows.slice(1),
    ],
  });
  assert.equal(equivalent.allowed_actions.includes('advance'), true);
});

test('R8 venue_alignment rejects hash, layout, anonymity, and license drift and verifies Paper 1 V10', async () => {
  const { review, repository, paper_id, service } = await setupRelease();
  const valid = { ...releasePayload, venue_profile: SIGIR_2027, submission_readiness: PAPER_1_V10 };
  assert.equal((await review(valid)).gate_result.submission_readiness_status, 'verified');
  assert.notEqual((await service.getArtifactBundle(paper_id)).artifact_bundle.review_url, null);
  const saved = await repository.listReleaseReviewsByPaperId(paper_id);
  assert.deepEqual(saved[0]?.submissionReview?.submission_readiness, PAPER_1_V10);

  const restricted = [{ dataset_id: 'restricted', redistributable: false, license_tag: 'research-only' }];
  const cases = [
    { venue: SIGIR_2027, evidence: { current_pdf_sha256: 'b'.repeat(64) }, reason: /differs/ },
    { venue: SIGIR_2027, evidence: { reviewed_pdf_sha256: 'invalid' }, reason: /hex digest/ },
    { venue: SIGIR_2027, evidence: { nonreference_page_count: 10 }, reason: /exceeds/ },
    { venue: SIGIR_2027, evidence: { has_appendix_after_limit: true }, reason: /appendix/ },
    { venue: SIGIR_2027, evidence: { anonymity_verified: false }, reason: /anonymity/ },
    { venue: { ...SIGIR_2027, open_license_required: true }, evidence: { dataset_licenses: restricted }, reason: /redistributable/ },
    { venue: { ...SIGIR_2027, open_license_required: true }, evidence: { dataset_licenses: [] }, reason: /dataset_licenses/ },
    { venue: { ...SIGIR_2027, contribution_style: 'benchmark_resource' as const }, evidence: { dataset_licenses: restricted }, reason: /redistributable/ },
  ];
  for (const { venue, evidence, reason } of cases) {
    await assert.rejects(review({
      ...valid,
      venue_profile: venue,
      submission_readiness: { ...PAPER_1_V10, ...evidence },
    }), (error) => gateFailure(error, 422)
      && Array.isArray(error.details?.blocking_reasons)
      && error.details.blocking_reasons.some((message: string) => reason.test(message)));
  }
  assert.equal((await service.getArtifactBundle(paper_id)).artifact_bundle.review_url, null);
  assert.equal((await repository.listReleaseReviewsByPaperId(paper_id)).length, 1);

  const held = await review({
    ...valid,
    decision: 'hold',
    submission_readiness: { ...PAPER_1_V10, nonreference_page_count: 10 },
  });
  assert.equal(held.gate_result.submission_readiness_status, 'invalidated');
  assert.equal(held.gate_result.blocking_reasons?.length, 1);
  assert.equal((await review(releasePayload)).gate_result.submission_readiness_status, 'unverified');
  await assert.rejects(review({ ...releasePayload, venue_profile: SIGIR_2027 }),
    (error) => error instanceof AppError && error.statusCode === 400 && error.errorCode === 'INVALID_PAYLOAD');
  await assert.rejects(review({ ...valid, scientific_findings: [openFinding] }),
    (error) => gateFailure(error, 422) && Array.isArray(error.details?.blocking_reasons));
});

test('P1 receipts must exist, pass, and target the claim trace at claim creation and dossier readiness', async () => {
  const { service, traceRepository } = await setup();
  const claim = validClaimRequest();
  const receipt = {
    gate_result_id: 'boundary-gate',
    implementation_project_id: PROJECT_ID,
    trace_manifest_id: claim.trace_manifest_id,
    gate_status: 'passed' as const,
    trace_status: 'complete' as const,
    blocker_codes: [],
    repair_queue_item_refs: [],
    created_at: NOW,
  };
  await traceRepository.createTraceGateResult({ ...receipt, gate_result_id: 'blocked', gate_status: 'blocked' });
  await traceRepository.createTraceGateResult(receipt);
  for (const gate of ['forged', 'blocked', 'dossier_readiness_gate_001']) {
    claim.boundary.boundary_gate_result_id = gate;
    await assert.rejects(service.createClaimCandidate(PROJECT_ID, claim), gateFailure);
  }
  claim.boundary.boundary_gate_result_id = receipt.gate_result_id;
  await service.createClaimCandidate(PROJECT_ID, claim);
  assert.equal((await service.createImplementationDossier(PROJECT_ID, validDossierRequest())).dossier_status, 'ready_for_writing');

  const legacyClaim = await service.getClaimCandidate(PROJECT_ID, claim.claim_candidate_id);
  const withForgedReceipt = await setup();
  await withForgedReceipt.resultClaimRepository.createClaimCandidate({
    ...legacyClaim,
    boundary: { ...legacyClaim.boundary, boundary_gate_result_id: 'forged' },
  });
  await assert.rejects(withForgedReceipt.service.createImplementationDossier(PROJECT_ID, validDossierRequest()), gateFailure);
});

test('P1 negative closure requires an active dossier-bound human confirmation when requested', async () => {
  const closure = storedClosure();
  closure.closure.scientific_disposition = 'negative';
  closure.closure.scientific_authority!.registered_relation = 'contradicts_registered_expectation';
  const { service, confirmationRepository } = await setup(closure);
  const claim = validClaimRequest();
  claim.boundary.scientific_review = { findings: [openFinding] };
  await assert.rejects(service.createClaimCandidate(PROJECT_ID, claim), gateFailure);
  claim.boundary.scientific_review.findings = [{ ...openFinding, disposition: 'resolved' }];
  await service.createClaimCandidate(PROJECT_ID, claim);

  const dossier = validDossierRequest();
  dossier.experiment_section.negative_result_refs = [ref('scientific_comparison_fact', 'comparison-fact-001', 'sha256:comparison-fact-001')];
  const scientificReview = { require_negative_result_confirmation: true, findings: [openFinding] };
  dossier.readiness.scientific_review = scientificReview;
  await assert.rejects(service.createImplementationDossier(PROJECT_ID, dossier),
    (error) => gateFailure(error) && Array.isArray(error.details?.finding_ids));
  scientificReview.findings = [];
  await assert.rejects(service.createImplementationDossier(PROJECT_ID, dossier), gateFailure);

  const confirmation = {
    confirmation_record_id: 'paper-1-negative-confirmation',
    implementation_project_id: PROJECT_ID,
    confirmation_scope: 'negative_result_confirmation' as const,
    target_refs: [ref('implementation_dossier', dossier.dossier_id)],
    reviewed_sources: [],
    gate_result_refs: [],
    rationale: 'The negative comparison was reviewed and retained.',
    confirmed_by_actor_type: 'human' as const,
    status: 'active' as const,
    created_at: NOW,
  };
  dossier.readiness.scientific_review.negative_results_human_confirmation_ref =
    ref('human_confirmation_record', confirmation.confirmation_record_id);
  await assert.rejects(service.createImplementationDossier(PROJECT_ID, dossier), gateFailure);
  await confirmationRepository.createHumanConfirmationRecord(confirmation);
  assert.equal((await service.createImplementationDossier(PROJECT_ID, dossier)).dossier_status, 'ready_for_writing');
});
