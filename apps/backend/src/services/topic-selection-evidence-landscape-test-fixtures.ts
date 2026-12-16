import type {
  TopicSelectionEvidenceMapRecord,
  TopicSelectionEvidenceUnitRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-evidence-map-contracts';
import type {
  TopicSelectionCoverageAssessmentRecord,
  TopicSelectionCoverageRowIntentRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-search-resource-contracts';

const NOW = '2026-08-25T10:00:00.000Z';

export function evidenceMap(): TopicSelectionEvidenceMapRecord {
  return {
    evidence_map_id: 'evidence_map_1',
    workspace_id: null,
    title_card_id: 'title_1',
    evidence_map_version: 'v1',
    status: 'ready',
    review_status: 'machine_checked',
    freshness_status: 'current',
    search_run_ref: { ref_type: 'search_run', ref_id: 'search_run_1', title_card_id: 'title_1' },
    search_plan_ref: { ref_type: 'search_plan', ref_id: 'search_plan_1', title_card_id: 'title_1' },
    literature_snapshot_ref: { ref_type: 'literature_snapshot', ref_id: 'snapshot_1', title_card_id: 'title_1' },
    unit_count: 3,
    support_unit_count: 1,
    challenge_unit_count: 1,
    baseline_unit_count: 1,
    context_unit_count: 0,
    digest_payload: {},
    stale_reason_codes: [],
    artifact_refs: [],
    created_by: 'system',
    created_at: NOW,
  };
}

export function coverageRow(id: string, role: 'support' | 'challenge' | 'baseline'): TopicSelectionCoverageRowIntentRecord {
  return {
    coverage_row_intent_id: id,
    search_plan_id: 'search_plan_1',
    workspace_id: null,
    title_card_id: 'title_1',
    coverage_key: id,
    intent_type: role,
    query: `${role} query`,
    rationale: `${role} coverage`,
    required: true,
    priority: 1,
    target_source_types: ['paper'],
    expected_evidence_role: role,
    refs: [],
    created_at: NOW,
  };
}

export function coverageAssessment(
  id: string,
  rowId: string,
  verdict: TopicSelectionCoverageAssessmentRecord['verdict'],
  createdAt: string,
): TopicSelectionCoverageAssessmentRecord {
  return {
    coverage_assessment_id: id,
    search_plan_id: 'search_plan_1',
    coverage_row_intent_id: rowId,
    verdict,
    issue_codes: verdict === 'missing' ? ['NO_DIRECT_EVIDENCE'] : [],
    confidence: 0.9,
    assessed_by: 'system',
    created_at: createdAt,
  };
}

export function evidenceUnit(
  id: string,
  role: 'support' | 'challenge' | 'baseline' | 'context',
  abstractOnly = false,
): TopicSelectionEvidenceUnitRecord {
  return {
    evidence_unit_id: id,
    workspace_id: null,
    title_card_id: 'title_1',
    evidence_map_id: 'evidence_map_1',
    evidence_map_version: 'v1',
    search_run_ref: { ref_type: 'search_run', ref_id: 'search_run_1', title_card_id: 'title_1' },
    search_plan_ref: { ref_type: 'search_plan', ref_id: 'search_plan_1', title_card_id: 'title_1' },
    literature_snapshot_ref: { ref_type: 'literature_snapshot', ref_id: 'snapshot_1', title_card_id: 'title_1' },
    coverage_row_intent_ref: { ref_type: 'coverage_row_intent', ref_id: `coverage_${role}`, title_card_id: 'title_1' },
    literature_ref: { ref_type: 'literature_record', ref_id: `paper_${id}` },
    source_refs: [{ ref_type: 'literature_fulltext', ref_id: `source_${id}` }],
    locator: {
      locator_type: abstractOnly ? 'abstract' : 'section',
      locator_ref: { ref_type: abstractOnly ? 'literature_abstract' : 'literature_section', ref_id: `locator_${id}` },
      literature_ref: { ref_type: 'literature_record', ref_id: `paper_${id}` },
      source_ref: { ref_type: 'literature_source', ref_id: `source_${id}` },
      document_ref: abstractOnly ? null : { ref_type: 'literature_document', ref_id: `document_${id}` },
      section_ref: abstractOnly ? null : { ref_type: 'literature_section', ref_id: `section_${id}` },
    },
    evidence_role: role,
    source_attribution_kind: role === 'challenge' ? 'counter_evidence' : 'source_claim',
    source_statement: `${role} claim`,
    normalized_statement: null,
    interpretation_payload: {},
    extraction_confidence: 0.9,
    abstract_only: abstractOnly,
    review_status: 'machine_checked',
    freshness_status: 'current',
    issue_codes: abstractOnly ? ['ABSTRACT_ONLY_SUPPORT'] : [],
    created_by: 'system',
    created_at: NOW,
  };
}
