import type {
  DebateDispositionStatus,
  DebateFindingSeverity,
  HumanEscalationReason,
  PaperWritingReviewerRole,
  PaperWritingReviewVerdict,
  PaperWritingVenueId,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';
import type {
  CompiledSealedNumericRow,
  CompiledWritingKnowledgeBundle,
  KnowledgeQueryHit,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-knowledge-contracts';

export type PillTone = 'ok' | 'accent' | 'warn' | 'neutral';

export const VENUE_OPTIONS: ReadonlyArray<{ value: PaperWritingVenueId; label: string }> = [
  { value: 'sigir', label: 'SIGIR（9 页正文）' },
  { value: 'acl', label: 'ACL / EMNLP（8 页正文）' },
  { value: 'vldb', label: 'VLDB（12 页正文）' },
  { value: 'www', label: 'WWW（9 页正文）' },
  { value: 'neurips', label: 'NeurIPS（9 页正文）' },
  { value: 'custom', label: '其他英文顶会（10 页正文）' },
];

export function formatVenueShortLabel(venueId: PaperWritingVenueId): string {
  switch (venueId) {
    case 'sigir':
      return 'SIGIR';
    case 'acl':
      return 'ACL / EMNLP';
    case 'vldb':
      return 'VLDB';
    case 'www':
      return 'WWW';
    case 'neurips':
      return 'NeurIPS';
    default:
      return '英文顶会';
  }
}

export function formatReviewerRoleLabel(role: PaperWritingReviewerRole): string {
  switch (role) {
    case 'theory_math_referee':
      return '理论与证明';
    case 'code_table_auditor':
      return '实验与数据';
    case 'venue_area_chair':
      return '顶会综合评议';
    case 'layout_blind_inspector':
      return '排版与双盲';
  }
}

export function formatVerdictBadge(
  verdict: PaperWritingReviewVerdict,
): { label: string; tone: PillTone } {
  switch (verdict) {
    case 'strong_accept':
      return { label: '强烈推荐', tone: 'ok' };
    case 'weak_accept':
      return { label: '建议接收', tone: 'ok' };
    case 'borderline':
      return { label: '待完善', tone: 'warn' };
    case 'weak_reject':
    case 'reject':
      return { label: '需大修', tone: 'warn' };
  }
}

export function formatIssueSeverityBadge(
  severity: DebateFindingSeverity,
  disposition: DebateDispositionStatus | null,
): { label: string; tone: PillTone } {
  if (disposition === 'rejected_with_evidence') {
    return { label: '已驳回', tone: 'neutral' };
  }
  if (severity === 'P0' || severity === 'P1') {
    return { label: '主要问题', tone: 'warn' };
  }
  return { label: '排版建议', tone: 'accent' };
}

export function formatDispositionBadge(
  disposition: DebateDispositionStatus | null,
  roundConverged: boolean,
): { label: string; tone: PillTone } {
  if (!disposition) {
    return { label: '待处理', tone: 'warn' };
  }
  if (disposition === 'rejected_with_evidence') {
    return { label: '经核查不成立', tone: 'neutral' };
  }
  return {
    label: roundConverged ? '已修正并通过' : '已修正',
    tone: 'ok',
  };
}

export function formatEscalationHeadline(reason: HumanEscalationReason): string {
  switch (reason) {
    case 'human_scope_decision_required':
      return '需要你确认一项论文范围抉择';
    case 'round_cap_with_open_p0_p1':
      return '多轮评审已达上限，仍有关键问题需你拍板';
    case 'deterministic_gate_blocked':
      return '投稿格式或双盲检查未通过，需你处理';
    case 'runner_panel_unavailable':
      return '本轮评审未完整返回，需你决定下一步';
    case 'invalid_disposition_coverage':
      return '评审意见核查未闭环，需你确认处理方式';
  }
}

export function formatNumericMetricLabel(rowKey: string): string {
  const normalized = rowKey.trim();
  const knownTokens: Record<string, string> = {
    base: '基线',
    baseline: '基线',
    delta: '差值',
    diff: '差值',
    gain: '提升',
    em10: 'EM@10',
    ndcg10: 'nDCG@10',
    rbo10: 'RBO@10',
    mrr: 'MRR',
    map: 'MAP',
    f1: 'F1',
    auc: 'AUC',
    p50: 'P50',
    p95: 'P95',
    bm25: 'BM25',
  };

  const parts = normalized.split(/[_\-]+/).filter(Boolean);
  if (parts.length === 0) return normalized;
  return parts
    .map((part) => {
      const lower = part.toLowerCase();
      if (knownTokens[lower]) return knownTokens[lower];
      if (/^r\d+$/i.test(part)) return `第 ${part.slice(1)} 轮`;
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(' ');
}

export function formatNumericDisplayValue(row: CompiledSealedNumericRow): string {
  const raw = row.display_value.trim();
  if (row.display_unit === 'percent') {
    return raw.endsWith('%') ? raw : `${raw}%`;
  }
  if (row.display_unit === 'percentage_points') {
    return raw.toLowerCase().endsWith('pp') ? raw : `${raw} pp`;
  }
  return raw;
}

export function collectWritingBoundaries(bundle: CompiledWritingKnowledgeBundle | null): string[] {
  if (!bundle) return [];
  const seen = new Set<string>();
  const items: string[] = [];

  const pushUnique = (text: string) => {
    const cleaned = text.trim();
    if (!cleaned || seen.has(cleaned)) return;
    seen.add(cleaned);
    items.push(cleaned);
  };

  for (const item of bundle.global_forbidden_overclaims) {
    pushUnique(item);
  }
  for (const neg of bundle.negative_results_and_limitations) {
    pushUnique(neg.summary);
  }
  for (const risk of bundle.prior_risks_and_conflicts) {
    pushUnique(risk.mitigation_or_rationale || risk.detail || risk.title);
  }

  return items.slice(0, 6);
}

export function formatKnowledgeHitForDisplay(hit: KnowledgeQueryHit): {
  id: string;
  heading: string;
  description: string;
} {
  const payload = hit.payload ?? {};
  if (hit.section === 'literature') {
    const authors = Array.isArray(payload.authors)
      ? payload.authors.filter((a): a is string => typeof a === 'string')
      : [];
    const year = typeof payload.year === 'number' ? String(payload.year) : null;
    const venue = typeof payload.venue === 'string' && payload.venue.trim()
      ? payload.venue.trim()
      : null;
    const firstAuthor = authors[0]?.split(',')[0]?.trim() || hit.title;
    const authorPart = authors.length > 1 ? `${firstAuthor} et al.` : firstAuthor;
    const metaPart = [venue, year].filter(Boolean).join(' ');
    const heading = metaPart ? `${authorPart}（${metaPart}）` : hit.title;
    const digest = typeof payload.key_content_digest === 'string' && payload.key_content_digest.trim()
      ? payload.key_content_digest.trim()
      : hit.title;
    return {
      id: `${hit.section}:${hit.id}`,
      heading,
      description: digest.length > 110 ? `${digest.slice(0, 110)}…` : digest,
    };
  }

  if (hit.section === 'risks_conflicts') {
    return {
      id: `${hit.section}:${hit.id}`,
      heading: `前期研究备忘 · ${hit.title}`,
      description: hit.snippet.length > 110 ? `${hit.snippet.slice(0, 110)}…` : hit.snippet,
    };
  }

  return {
    id: `${hit.section}:${hit.id}`,
    heading: hit.title,
    description: hit.snippet.length > 110 ? `${hit.snippet.slice(0, 110)}…` : hit.snippet,
  };
}
