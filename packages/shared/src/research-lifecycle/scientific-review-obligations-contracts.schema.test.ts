import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';

import {
  claimBoundaryAssessmentSchema,
  evaluateSubmissionReadiness,
  implementationDossierReadinessSchema,
  releaseReviewRequestSchema,
  type ScientificReviewFinding,
  type SubmissionArtifactEvidence,
  type VenueProfile,
} from './index.js';

const venue: VenueProfile = {
  venue: 'SIGIR',
  year: 2027,
  track: 'Full Papers',
  contribution_style: 'theory_and_empirical',
  max_nonreference_pages: 9,
  appendix_after_limit_allowed: false,
  anonymous_submission: true,
  open_license_required: false,
};

const artifact: SubmissionArtifactEvidence = {
  reviewed_pdf_sha256: 'a'.repeat(64),
  current_pdf_sha256: 'A'.repeat(64),
  nonreference_page_count: 9,
  has_appendix_after_limit: false,
  anonymity_verified: true,
  anonymous_artifact_url: null,
  central_theorem_proof_status: 'motivated_certificate_in_body',
  dataset_licenses: [{ dataset_id: 'benchmark', redistributable: true, license_tag: 'CC-BY-4.0' }],
};

const finding: ScientificReviewFinding = {
  finding_id: 'baseline-finding',
  dimension: 'baseline_adequacy',
  severity: 'blocking',
  summary: 'An operational baseline is missing.',
  disposition: 'open',
  baseline_disposition: 'open',
  evidence_refs: [{ ref_type: 'run_evidence_unit', ref_id: 'baseline-run' }],
};

test('scientific review schemas accept legacy and structured payloads and reject invalid supplied fields', async (t) => {
  const app = Fastify({ ajv: { customOptions: { removeAdditional: false, coerceTypes: false } } });
  t.after(() => app.close());
  app.post('/release', { schema: { body: releaseReviewRequestSchema } }, async () => ({ ok: true }));
  app.post('/claim', { schema: { body: claimBoundaryAssessmentSchema } }, async () => ({ ok: true }));
  app.post('/dossier', { schema: { body: implementationDossierReadinessSchema } }, async () => ({ ok: true }));

  const status = async (url: string, payload: object) =>
    (await app.inject({ method: 'POST', url, payload })).statusCode;
  const release = { reviewers: ['reviewer'], decision: 'approve', risk_flags: [], label_policy: 'SIGIR-2027' };
  const boundary = { rationale: 'Bounded evidence.', forbidden_overclaims: [], hidden_counter_evidence_refs: [], required_followup_refs: [] };
  const readiness = { blocker_refs: [], warning_refs: [], readiness_notes: [] };

  assert.equal(await status('/release', release), 200);
  assert.equal(await status('/claim', boundary), 200);
  assert.equal(await status('/dossier', readiness), 200);
  assert.equal(await status('/claim', { ...boundary, scientific_review: null }), 200);
  assert.equal(await status('/dossier', { ...readiness, scientific_review: null }), 200);

  assert.equal(await status('/release', {
    ...release, venue_profile: venue, submission_readiness: artifact, scientific_findings: [finding],
  }), 200);
  assert.equal(await status('/claim', {
    ...boundary, scientific_review: { proxy_class: 'controlled_surrogate', findings: [finding] },
  }), 200);
  assert.equal(await status('/dossier', {
    ...readiness, scientific_review: { venue_profile: venue, require_negative_result_confirmation: true, findings: [finding] },
  }), 200);

  assert.equal(await status('/release', { ...release, venue_profile: { ...venue, max_nonreference_pages: 9.5 } }), 400);
  assert.equal(await status('/release', { ...release, submission_readiness: { ...artifact, reviewed_pdf_sha256: 'invalid' } }), 400);
  assert.equal(await status('/release', { ...release, scientific_findings: [{ ...finding, disposition: 'waived' }] }), 400);
  assert.equal(await status('/claim', { ...boundary, scientific_review: { proxy_class: 'unknown' } }), 400);
  assert.equal(await status('/claim', { ...boundary, scientific_review: { unexpected: true } }), 400);
  assert.equal(await status('/dossier', { ...readiness, scientific_review: { require_negative_result_confirmation: 'true' } }), 400);
  assert.equal(await status('/dossier', { ...readiness, scientific_review: { proof_status: 'external' } }), 400);
});

test('submission readiness accumulates blocking reasons and accepts bounded findings and a matching PDF digest', () => {
  const compliant = evaluateSubmissionReadiness({
    venue_profile: venue,
    submission_readiness: artifact,
    scientific_findings: [{ ...finding, disposition: 'bounded_scope' }],
  });
  assert.deepEqual(compliant, { ok: true, status: 'verified', blocking_reasons: [] });

  const invalid = evaluateSubmissionReadiness({
    venue_profile: { ...venue, contribution_style: 'benchmark_resource' },
    submission_readiness: {
      ...artifact,
      current_pdf_sha256: 'b'.repeat(64),
      nonreference_page_count: 10,
      has_appendix_after_limit: true,
      anonymity_verified: false,
      central_theorem_proof_status: 'unmotivated_cas_constant',
      dataset_licenses: [{ dataset_id: 'benchmark', redistributable: false, license_tag: 'restricted' }],
    },
    scientific_findings: [finding, { ...finding, severity: 'warning' }],
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.status, 'invalidated');
  assert.equal(invalid.blocking_reasons.length, 7);
});
