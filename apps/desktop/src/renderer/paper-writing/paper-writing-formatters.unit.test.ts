import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectWritingBoundaries,
  formatDispositionBadge,
  formatEscalationHeadline,
  formatIssueSeverityBadge,
  formatKnowledgeHitForDisplay,
  formatNumericDisplayValue,
  formatNumericMetricLabel,
  formatReviewerRoleLabel,
  formatVenueShortLabel,
  formatVerdictBadge,
} from './paper-writing-formatters.js';

test('paper-writing formatters translate internal enums and metrics into calm researcher-facing labels', () => {
  assert.equal(formatVenueShortLabel('sigir'), 'SIGIR');
  assert.equal(formatVenueShortLabel('acl'), 'ACL / EMNLP');

  assert.equal(formatReviewerRoleLabel('theory_math_referee'), '理论与证明');
  assert.equal(formatReviewerRoleLabel('code_table_auditor'), '实验与数据');
  assert.equal(formatReviewerRoleLabel('venue_area_chair'), '顶会综合评议');

  assert.deepEqual(formatVerdictBadge('weak_accept'), { label: '建议接收', tone: 'ok' });
  assert.deepEqual(formatVerdictBadge('borderline'), { label: '待完善', tone: 'warn' });

  assert.deepEqual(formatIssueSeverityBadge('P1', 'scoped_clarify'), {
    label: '主要问题',
    tone: 'warn',
  });
  assert.deepEqual(formatIssueSeverityBadge('P1', 'rejected_with_evidence'), {
    label: '已驳回',
    tone: 'neutral',
  });
  assert.deepEqual(formatDispositionBadge('accepted_fix', true), {
    label: '已修正并通过',
    tone: 'ok',
  });
  assert.deepEqual(formatDispositionBadge('rejected_with_evidence', false), {
    label: '经核查不成立',
    tone: 'neutral',
  });

  assert.equal(formatNumericMetricLabel('base_em10'), '基线 EM@10');
  assert.equal(formatNumericMetricLabel('delta_em10'), '差值 EM@10');
  assert.equal(
    formatNumericDisplayValue({
      row_key: 'base_em10',
      value: 612000,
      unit: 'ppm',
      display_value: '61.2',
      display_unit: 'percent',
      source_locator: 'x',
      observation_hashes: [],
      delivery_content_hash: 'sha256:0',
    }),
    '61.2%',
  );
  assert.equal(
    formatEscalationHeadline('human_scope_decision_required'),
    '需要你确认一项论文范围抉择',
  );
});

test('collectWritingBoundaries and formatKnowledgeHitForDisplay omit internal hashes and IDs', () => {
  const boundaries = collectWritingBoundaries({
    schema_version: 'PaperWritingKnowledgeBundle@v1',
    project_id: 'p1',
    source_mode: 'my_researcher_upstream',
    compiled_at: '2026-12-12T00:00:00Z',
    upstream_anchors: {
      workspace_id: 'ws_1',
      title_card_id: null,
      literature_topic_id: null,
      topic_package_id: null,
      paper_project_id: null,
      implementation_project_id: null,
      dossier_id: null,
      dossier_hash: null,
      writing_entry_packet_id: null,
      scientific_delivery_content_hash: null,
    },
    claim_ceiling: 'moderate',
    global_forbidden_overclaims: ['缺少全语料基线实验前，不声称全库最优'],
    literature_catalog: [],
    fulltext_excerpts: [],
    compiled_bibtex: '',
    motivation_and_problem: [],
    prior_risks_and_conflicts: [
      {
        entry_id: 'ar_01',
        source_kind: 'accepted_risk',
        severity: 'medium',
        title: '预算边界',
        detail: '固定预算不覆盖自适应早停',
        mitigation_or_rationale: '固定预算结论不外推至自适应早停',
        status: 'accepted',
        source_ref: 'topic:ar_01',
      },
    ],
    admitted_claims: [],
    rejected_claim_summaries: [],
    sealed_numeric_rows: [],
    negative_results_and_limitations: [
      {
        entry_id: 'neg_1',
        kind: 'experiment_limitation',
        summary: '保留单跳查询 1.15× 时延开销的局限性说明',
        source_ref: 'exp:1',
      },
    ],
    audit_checkpoints: [],
    bundle_hash: 'sha256:abc',
  });

  assert.deepEqual(boundaries, [
    '缺少全语料基线实验前，不声称全库最优',
    '保留单跳查询 1.15× 时延开销的局限性说明',
    '固定预算结论不外推至自适应早停',
  ]);

  const hit = formatKnowledgeHitForDisplay({
    section: 'literature',
    id: 'lit_1',
    title: 'Reciprocal Rank Fusion outperforms Condorcet',
    snippet: 'RRF baseline',
    provenance_ref: 'doi:10.1145/1571941.1572114',
    sha256: 'sha256:1234',
    payload: {
      authors: ['Gordon V. Cormack', 'Charles L. A. Clarke'],
      year: 2009,
      venue: 'SIGIR',
      key_content_digest: 'Reciprocal Rank Fusion 原始基线方法。',
    },
  });

  assert.equal(hit.heading, 'Gordon V. Cormack et al.（SIGIR 2009）');
  assert.equal(hit.description, 'Reciprocal Rank Fusion 原始基线方法。');
  assert.ok(!hit.heading.includes('doi'));
  assert.ok(!hit.description.includes('sha256'));
});
