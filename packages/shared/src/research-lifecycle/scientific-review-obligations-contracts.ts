import {
  topicSelectionFunctionalRefSchema,
  type TopicSelectionFunctionalRef,
} from './topic-selection-control-plane-contracts.js';

export const SCIENTIFIC_REVIEW_DIMENSIONS = [
  'proxy_validity',
  'baseline_adequacy',
  'venue_alignment',
  'proof_self_containedness',
  'prior_art_coverage',
] as const;
export type ScientificReviewDimension = (typeof SCIENTIFIC_REVIEW_DIMENSIONS)[number];

export const PROXY_OPERATIONALIZATION_CLASSES = [
  'direct_measurement',
  'validated_proxy',
  'controlled_surrogate',
  'negative_control',
  'unsupported_proxy',
] as const;
export type ProxyOperationalizationClass = (typeof PROXY_OPERATIONALIZATION_CLASSES)[number];

export const BASELINE_ADEQUACY_DISPOSITIONS = [
  'included',
  'falsified_regime',
  'not_applicable_with_reason',
  'open',
] as const;
export type BaselineAdequacyDisposition = (typeof BASELINE_ADEQUACY_DISPOSITIONS)[number];

export const PROOF_SELF_CONTAINEDNESS_STATUSES = [
  'self_contained_in_body',
  'motivated_certificate_in_body',
  'external_only_central_proof',
  'unmotivated_cas_constant',
  'not_applicable',
] as const;
export type ProofSelfContainednessStatus = (typeof PROOF_SELF_CONTAINEDNESS_STATUSES)[number];

export const VENUE_CONTRIBUTION_STYLES = [
  'theory_and_empirical',
  'pure_theory',
  'empirical_systems',
  'benchmark_resource',
] as const;

export interface VenueProfile {
  venue: string;
  year: number;
  track: string;
  contribution_style: (typeof VENUE_CONTRIBUTION_STYLES)[number];
  max_nonreference_pages: number;
  appendix_after_limit_allowed: boolean;
  anonymous_submission: boolean;
  open_license_required: boolean;
}

export interface SubmissionArtifactEvidence {
  reviewed_pdf_sha256: string;
  current_pdf_sha256?: string | null;
  nonreference_page_count: number;
  has_appendix_after_limit: boolean;
  anonymity_verified: boolean;
  anonymous_artifact_url?: string | null;
  central_theorem_proof_status: ProofSelfContainednessStatus;
  dataset_licenses: Array<{ dataset_id: string; redistributable: boolean; license_tag: string }>;
  dataset_free_submission?: boolean;
}

export interface ScientificReviewFinding {
  finding_id: string;
  dimension: ScientificReviewDimension;
  severity: 'blocking' | 'warning' | 'info';
  summary: string;
  disposition: 'resolved' | 'bounded_scope' | 'negative_control_only' | 'not_applicable_with_reason' | 'open';
  proxy_class?: ProxyOperationalizationClass | null;
  baseline_disposition?: BaselineAdequacyDisposition | null;
  proof_status?: ProofSelfContainednessStatus | null;
  adjacent_communities_searched?: string[];
  rationale?: string | null;
  evidence_refs?: TopicSelectionFunctionalRef[];
}

const nonEmptyString = { type: 'string', minLength: 1 } as const;
const nullableString = { type: ['string', 'null'] } as const;
const positiveInteger = { type: 'integer', minimum: 1 } as const;
const boolean = { type: 'boolean' } as const;
const sha256 = { ...nonEmptyString, minLength: 64, maxLength: 64, pattern: '^[a-fA-F0-9]{64}$' } as const;

export const proxyOperationalizationClassSchema = { enum: PROXY_OPERATIONALIZATION_CLASSES } as const;
export const baselineAdequacyDispositionSchema = { enum: BASELINE_ADEQUACY_DISPOSITIONS } as const;
export const proofSelfContainednessStatusSchema = { enum: PROOF_SELF_CONTAINEDNESS_STATUSES } as const;

export const venueProfileSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'venue', 'year', 'track', 'contribution_style', 'max_nonreference_pages',
    'appendix_after_limit_allowed', 'anonymous_submission', 'open_license_required',
  ],
  properties: {
    venue: nonEmptyString,
    year: positiveInteger,
    track: nonEmptyString,
    contribution_style: { enum: VENUE_CONTRIBUTION_STYLES },
    max_nonreference_pages: positiveInteger,
    appendix_after_limit_allowed: boolean,
    anonymous_submission: boolean,
    open_license_required: boolean,
  },
} as const;

export const submissionArtifactEvidenceSchema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'reviewed_pdf_sha256', 'nonreference_page_count', 'has_appendix_after_limit',
    'anonymity_verified', 'central_theorem_proof_status', 'dataset_licenses',
  ],
  properties: {
    reviewed_pdf_sha256: sha256,
    current_pdf_sha256: { anyOf: [sha256, { type: 'null' }] },
    nonreference_page_count: { type: 'integer', minimum: 0 },
    has_appendix_after_limit: boolean,
    anonymity_verified: boolean,
    anonymous_artifact_url: nullableString,
    central_theorem_proof_status: proofSelfContainednessStatusSchema,
    dataset_licenses: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['dataset_id', 'redistributable', 'license_tag'],
        properties: { dataset_id: nonEmptyString, redistributable: boolean, license_tag: nonEmptyString },
      },
    },
    dataset_free_submission: boolean,
  },
} as const;

export const scientificReviewFindingSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['finding_id', 'dimension', 'severity', 'summary', 'disposition'],
  properties: {
    finding_id: nonEmptyString,
    dimension: { enum: SCIENTIFIC_REVIEW_DIMENSIONS },
    severity: { enum: ['blocking', 'warning', 'info'] },
    summary: nonEmptyString,
    disposition: { enum: ['resolved', 'bounded_scope', 'negative_control_only', 'not_applicable_with_reason', 'open'] },
    proxy_class: { anyOf: [proxyOperationalizationClassSchema, { type: 'null' }] },
    baseline_disposition: { anyOf: [baselineAdequacyDispositionSchema, { type: 'null' }] },
    proof_status: { anyOf: [proofSelfContainednessStatusSchema, { type: 'null' }] },
    adjacent_communities_searched: { type: 'array', items: nonEmptyString },
    rationale: nullableString,
    evidence_refs: { type: 'array', items: topicSelectionFunctionalRefSchema },
  },
} as const;

export const scientificReviewFindingsSchema = { type: 'array', items: scientificReviewFindingSchema } as const;

export function unresolvedBlockingScientificFindings(
  findings: readonly ScientificReviewFinding[] = [],
): ScientificReviewFinding[] {
  return findings.filter((finding) => finding.severity === 'blocking' && finding.disposition === 'open');
}

export function evaluateSubmissionReadiness(input: {
  venue_profile: VenueProfile;
  submission_readiness: SubmissionArtifactEvidence;
  scientific_findings?: ScientificReviewFinding[];
}): { ok: boolean; status: 'verified' | 'invalidated'; blocking_reasons: string[] } {
  const { venue_profile: venue, submission_readiness: evidence } = input;
  const blocking_reasons: string[] = [];
  const isSha256 = (value: string): boolean => value.length === 64 && /^[a-fA-F0-9]{64}$/u.test(value);
  const reviewedHash = evidence.reviewed_pdf_sha256;
  const currentHash = evidence.current_pdf_sha256;
  if (!isSha256(reviewedHash)) {
    blocking_reasons.push('reviewed_pdf_sha256 must be a SHA-256 hex digest.');
  }
  if (currentHash != null) {
    if (!isSha256(currentHash)) {
      blocking_reasons.push('current_pdf_sha256 must be a SHA-256 hex digest.');
    } else if (isSha256(reviewedHash) && currentHash.toLowerCase() !== reviewedHash.toLowerCase()) {
      blocking_reasons.push('Current PDF SHA-256 differs from the reviewed PDF SHA-256.');
    }
  }
  if (evidence.nonreference_page_count > venue.max_nonreference_pages) {
    blocking_reasons.push(`Non-reference page count ${evidence.nonreference_page_count} exceeds the venue limit of ${venue.max_nonreference_pages}.`);
  }
  if (evidence.has_appendix_after_limit && !venue.appendix_after_limit_allowed) {
    blocking_reasons.push('The venue forbids an appendix after the page limit.');
  }
  if (venue.anonymous_submission && !evidence.anonymity_verified) {
    blocking_reasons.push('The venue requires verified submission anonymity.');
  }
  if (evidence.central_theorem_proof_status === 'unmotivated_cas_constant') {
    blocking_reasons.push('A central proof depends on an unmotivated computer-algebra constant.');
  }
  if (!venue.appendix_after_limit_allowed && evidence.central_theorem_proof_status === 'external_only_central_proof') {
    blocking_reasons.push('The central theorem proof must be self-contained in the manuscript body for this venue.');
  }
  if (venue.open_license_required || venue.contribution_style === 'benchmark_resource') {
    if (evidence.dataset_licenses.length === 0 && !evidence.dataset_free_submission) {
      blocking_reasons.push('Open-license or benchmark-resource submissions must declare dataset_licenses (or set dataset_free_submission).');
    }
    for (const dataset of evidence.dataset_licenses) {
      if (!dataset.redistributable) {
        blocking_reasons.push(`Dataset ${dataset.dataset_id} is not redistributable under ${dataset.license_tag}.`);
      }
    }
  }
  for (const finding of unresolvedBlockingScientificFindings(input.scientific_findings)) {
    blocking_reasons.push(`${finding.dimension} (${finding.finding_id}): ${finding.summary}`);
  }
  const ok = blocking_reasons.length === 0;
  return { ok, status: ok ? 'verified' : 'invalidated', blocking_reasons };
}
