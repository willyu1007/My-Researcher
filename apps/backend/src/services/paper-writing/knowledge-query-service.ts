/**
 * Deterministic read-only Knowledge Query & Prompt Grounding Service (T-160 Phase 2).
 *
 * Allows writers, reviewers, author triage, and CLI `query-knowledge` to inspect verbatim
 * compiled upstream knowledge (literature metadata, fulltext excerpts, motives, admitted claims,
 * sealed ScientificWritingDelivery numeric rows, prior debate risks/conflicts, negative results,
 * and audit checkpoints) with exact provenance refs and SHA-256 digests.
 */

import type {
  CompiledWritingKnowledgeBundle,
  KnowledgeQueryHit,
  KnowledgeQueryRequest,
  KnowledgeQueryResult,
  KnowledgeQuerySection,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-knowledge-contracts';

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 100;

function scoreMatch(haystack: string, queryTokens: readonly string[], exactMatch: boolean): number {
  if (exactMatch) return 1000;
  if (queryTokens.length === 0) return 1;
  const lower = haystack.toLowerCase();
  let matched = 0;
  for (const token of queryTokens) {
    if (lower.includes(token)) matched += 1;
  }
  return matched;
}

function buildAllCandidateHits(bundle: CompiledWritingKnowledgeBundle): KnowledgeQueryHit[] {
  const hits: KnowledgeQueryHit[] = [];

  for (const lit of bundle.literature_catalog) {
    hits.push({
      section: 'literature',
      id: lit.bibtex_key,
      title: `[${lit.bibtex_key}] ${lit.title} (${lit.year ?? 'n.d.'})`,
      snippet: [lit.key_content_digest, lit.abstract_text, lit.venue, lit.doi]
        .filter(Boolean)
        .join(' | ')
        .slice(0, 320),
      provenance_ref: `literature:${lit.literature_id}`,
      sha256: lit.source_sha256,
      payload: lit as unknown as Record<string, unknown>,
    });
  }

  for (const ex of bundle.fulltext_excerpts) {
    hits.push({
      section: 'fulltext_excerpts',
      id: ex.excerpt_id,
      title: `[${ex.bibtex_key}] ${ex.section_title ?? ex.locator}`,
      snippet: ex.text.slice(0, 360),
      provenance_ref: ex.locator,
      sha256: /^sha256:[a-f0-9]{64}$/.test(ex.checksum) ? ex.checksum : null,
      payload: ex as unknown as Record<string, unknown>,
    });
  }

  for (const motive of bundle.motivation_and_problem) {
    hits.push({
      section: 'motives',
      id: motive.motive_id,
      title: `${motive.short_name} (${motive.source_kind})`,
      snippet: [motive.motivation_claim, motive.problem_pressure, motive.maximum_allowed_claim]
        .filter(Boolean)
        .join(' | ')
        .slice(0, 360),
      provenance_ref: motive.source_ref,
      sha256: null,
      payload: motive as unknown as Record<string, unknown>,
    });
  }

  for (const claim of bundle.admitted_claims) {
    hits.push({
      section: 'claims',
      id: claim.claim_id,
      title: `[${claim.claim_id}] (${claim.claim_strength}) ${claim.claim_statement}`,
      snippet: [
        `scope=${claim.dataset_scope}/${claim.metric_scope}`,
        claim.forbidden_overclaims.length > 0
          ? `forbidden_overclaims=${claim.forbidden_overclaims.join('; ')}`
          : null,
      ]
        .filter(Boolean)
        .join(' | ')
        .slice(0, 360),
      provenance_ref: claim.evidence_refs[0]?.locator ?? `claim:${claim.claim_id}`,
      sha256: claim.evidence_refs[0]?.sha256 ?? null,
      payload: claim as unknown as Record<string, unknown>,
    });
  }

  for (const row of bundle.sealed_numeric_rows) {
    hits.push({
      section: 'numeric_rows',
      id: row.row_key,
      title: `${row.row_key} = ${row.display_value} (${row.display_unit})`,
      snippet: `raw=${row.value} ${row.unit}; observations=${row.observation_hashes.length}`,
      provenance_ref: row.source_locator,
      sha256: row.delivery_content_hash,
      payload: row as unknown as Record<string, unknown>,
    });
  }

  for (const risk of bundle.prior_risks_and_conflicts) {
    hits.push({
      section: 'risks_conflicts',
      id: risk.entry_id,
      title: `[${risk.severity}] ${risk.title}`,
      snippet: `${risk.detail} | ${risk.mitigation_or_rationale}`.slice(0, 360),
      provenance_ref: risk.source_ref,
      sha256: null,
      payload: risk as unknown as Record<string, unknown>,
    });
  }

  for (const neg of bundle.negative_results_and_limitations) {
    hits.push({
      section: 'negative_results',
      id: neg.entry_id,
      title: `[${neg.kind}] ${neg.entry_id}`,
      snippet: neg.summary.slice(0, 360),
      provenance_ref: neg.source_ref,
      sha256: null,
      payload: neg as unknown as Record<string, unknown>,
    });
  }

  for (const cp of bundle.audit_checkpoints) {
    hits.push({
      section: 'audit_checkpoints',
      id: cp.audit_checkpoint_id,
      title: `[${cp.checkpoint_kind}] ${cp.machine_verdict} (signed_off=${cp.signed_off})`,
      snippet: cp.summary.slice(0, 360),
      provenance_ref: `audit_checkpoint:${cp.audit_checkpoint_id}`,
      sha256: /^sha256:[a-f0-9]{64}$/.test(cp.record_content_hash) ? cp.record_content_hash : null,
      payload: cp as unknown as Record<string, unknown>,
    });
  }

  return hits;
}

export function queryKnowledgeBundle(
  bundle: CompiledWritingKnowledgeBundle,
  request: KnowledgeQueryRequest,
): KnowledgeQueryResult {
  const section: KnowledgeQuerySection = request.section ?? 'all';
  const limit = Math.max(1, Math.min(MAX_LIMIT, request.limit ?? DEFAULT_LIMIT));
  const normalizedQuery = request.query?.trim() || null;
  const queryTokens = normalizedQuery
    ? normalizedQuery
        .toLowerCase()
        .split(/\s+/)
        .filter((token) => token.length > 0)
    : [];
  const exactId = request.exact_id?.trim() || null;

  const candidates = buildAllCandidateHits(bundle).filter(
    (hit) => section === 'all' || hit.section === section,
  );

  const scored: Array<{ hit: KnowledgeQueryHit; score: number }> = [];
  for (const hit of candidates) {
    if (exactId) {
      const idMatches =
        hit.id === exactId ||
        hit.provenance_ref === exactId ||
        (hit.section === 'literature' && hit.payload.literature_id === exactId);
      if (!idMatches) continue;
      scored.push({ hit, score: 1000 });
      continue;
    }

    const haystack = `${hit.id} ${hit.title} ${hit.snippet} ${hit.provenance_ref} ${JSON.stringify(hit.payload)}`;
    const score = scoreMatch(haystack, queryTokens, false);
    if (queryTokens.length === 0 || score > 0) {
      scored.push({ hit, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.hit.id.localeCompare(b.hit.id));

  return {
    project_id: bundle.project_id,
    bundle_hash: bundle.bundle_hash,
    section,
    query: normalizedQuery,
    total_matches: scored.length,
    hits: scored.slice(0, limit).map((item) => item.hit),
  };
}

export function renderKnowledgePromptDigest(
  bundle: CompiledWritingKnowledgeBundle,
  options: { maxItemsPerSection?: number } = {},
): string {
  const maxItems = options.maxItemsPerSection ?? 12;
  const lines: string[] = [
    `Compiled Writing Knowledge Bundle (${bundle.source_mode}, bundle_hash=${bundle.bundle_hash}):`,
    `- Claim ceiling: ${bundle.claim_ceiling ?? 'unspecified (verify against evidence)'}`,
    `- Anchors: dossier=${bundle.upstream_anchors.dossier_id ?? 'none'} (${bundle.upstream_anchors.dossier_hash ?? 'n/a'}), scientific_delivery_hash=${bundle.upstream_anchors.scientific_delivery_content_hash ?? 'n/a'}`,
  ];

  if (bundle.global_forbidden_overclaims.length > 0) {
    lines.push('- FORBIDDEN OVERCLAIMS (strict boundary — never violate in prose):');
    for (const item of bundle.global_forbidden_overclaims.slice(0, maxItems)) {
      lines.push(`  * ${item}`);
    }
  }

  if (bundle.sealed_numeric_rows.length > 0) {
    lines.push('- SEALED NUMERIC ROWS (verbatim from ScientificWritingDelivery — zero silent drift):');
    for (const row of bundle.sealed_numeric_rows.slice(0, maxItems)) {
      lines.push(
        `  * ${row.row_key}: display=${row.display_value} (${row.display_unit}), raw=${row.value} ${row.unit} [${row.source_locator}]`,
      );
    }
  }

  if (bundle.negative_results_and_limitations.length > 0) {
    lines.push('- NEGATIVE RESULTS & LIMITATIONS (must remain honestly disclosed):');
    for (const item of bundle.negative_results_and_limitations.slice(0, maxItems)) {
      lines.push(`  * [${item.kind}] ${item.summary} (${item.source_ref})`);
    }
  }

  if (bundle.prior_risks_and_conflicts.length > 0) {
    lines.push('- PRIOR UPSTREAM RISKS & CONFLICTS:');
    for (const risk of bundle.prior_risks_and_conflicts.slice(0, maxItems)) {
      lines.push(`  * [${risk.severity}/${risk.source_kind}] ${risk.title}: ${risk.detail}`);
    }
  }

  if (bundle.literature_catalog.length > 0) {
    const keys = bundle.literature_catalog
      .slice(0, 30)
      .map((entry) => entry.bibtex_key)
      .join(', ');
    lines.push(
      `- GROUNDED BIBTEX KEYS (${bundle.literature_catalog.length} total, ${bundle.fulltext_excerpts.length} excerpts): ${keys}`,
    );
  }

  if (bundle.audit_checkpoints.length > 0) {
    lines.push(
      `- UPSTREAM AUDIT CHECKPOINTS: ${bundle.audit_checkpoints.map((cp) => `${cp.checkpoint_kind}=${cp.machine_verdict}(signed=${cp.signed_off})`).join(', ')}`,
    );
  }

  return lines.join('\n');
}
