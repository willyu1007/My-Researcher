/**
 * Strictly read-only Upstream Knowledge Compiler for Paper Writing (T-160 Phase 2).
 *
 * Projects accumulated upstream `My-Researcher` records across:
 *   1. `literature-processing` (metadata, BibTeX generation, fulltext sections/paragraphs)
 *   2. `topic-selection` (TopicPackage, EvidenceMap conflict sets, AcceptedRisks, DecisionMemories)
 *   3. `paper-implementation` motives (CoreMotiveIdentity + CoreMotiveVersion)
 *   4. `paper-implementation` dossiers, claims, sealed `ScientificWritingDelivery`, and audit checkpoints
 * into schema-valid `WritingProjectContext` + `CompiledWritingKnowledgeBundle` with intact
 * provenance hashes and zero silent numeric drift.
 *
 * Supports both live narrow repository interfaces (`Pick<..., ...>`) and offline JSON snapshots.
 * Never mutates any upstream repository.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  PAPER_WRITING_PROJECT_CONTEXT_SCHEMA_VERSION,
  PAPER_WRITING_VENUE_PRESETS,
  type ClaimEvidenceEntry,
  type ClaimNumericAssertion,
  type DebateEvidenceRef,
  type PaperWritingVenueId,
  type VenueProfile,
  type WritingProjectContext,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';
import {
  PAPER_WRITING_KNOWLEDGE_BUNDLE_SCHEMA_VERSION,
  type CompiledAdmittedClaim,
  type CompiledAuditCheckpointSummary,
  type CompiledFulltextExcerpt,
  type CompiledLiteratureEntry,
  type CompiledMotivationEntry,
  type CompiledNegativeResultEntry,
  type CompiledRiskOrConflictEntry,
  type CompiledSealedNumericRow,
  type CompiledWritingKnowledgeBundle,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-knowledge-contracts';
import { sha256Prefixed } from '@paper-engineering-assistant/shared/research-lifecycle/research-debate-convergence-primitives';
import type { PaperWorkspaceRecord } from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type { TopicSelectionEvidenceConflictSetRecord } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-evidence-map-contracts';
import type { TopicSelectionTopicPackageRecord } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-topic-package-contracts';
import type {
  TopicSelectionAcceptedRiskRecord,
  TopicSelectionDecisionMemoryEntryRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-recheck-risk-memory-contracts';
import type { CoreMotiveVersion } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-motive-contracts';
import type {
  ClaimCandidate,
  ImplementationDossier,
  PaperImplementationWritingEntryPacket,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import type { ScientificWritingDelivery } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-writing-delivery-contracts';
import type { AuditCheckpointRecord } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-audit-checkpoint-contracts';
import type {
  LiteratureFulltextParagraphRecord,
  LiteratureFulltextSectionRecord,
  LiteratureRecord,
  LiteratureRepository,
  PaperLiteratureLinkRecord,
} from '../../repositories/literature-repository.js';
import type { PaperWorkspaceRepository } from '../../repositories/paper-workspace-repository.js';
import type { TopicSelectionEvidenceMapRepository } from '../../repositories/topic-selection-evidence-map.repository.js';
import type { TopicSelectionV1bTopicPackageRepository } from '../../repositories/topic-selection-v1b-topic-package.repository.js';
import type { TopicSelectionRecheckRiskMemoryRepository } from '../../repositories/topic-selection-recheck-risk-memory.repository.js';
import type { PaperImplementationMotiveRepository } from '../../repositories/paper-implementation-motive.repository.js';
import type { PaperImplementationResultClaimDossierRepository } from '../../repositories/paper-implementation-result-claim-dossier.repository.js';
import type { PaperImplementationAuditCheckpointRepository } from '../../repositories/paper-implementation-audit-checkpoint.repository.js';
import { readScientificWritingDelivery } from '../paper-implementation-writing-delivery-service.js';

export type UpstreamKnowledgeCompilationErrorCode =
  | 'UPSTREAM_WORKSPACE_NOT_FOUND'
  | 'UPSTREAM_DOSSIER_BLOCKED'
  | 'UPSTREAM_WRITING_PACKET_BLOCKED'
  | 'UPSTREAM_DOSSIER_HASH_DRIFT'
  | 'UPSTREAM_SCIENTIFIC_DELIVERY_DRIFT';

export class UpstreamKnowledgeCompilationError extends Error {
  constructor(
    public readonly code: UpstreamKnowledgeCompilationErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'UpstreamKnowledgeCompilationError';
  }
}

export interface UpstreamFulltextLiteraturePayload {
  literature: LiteratureRecord;
  citation_status?: string;
  sections?: LiteratureFulltextSectionRecord[];
  paragraphs?: LiteratureFulltextParagraphRecord[];
}

export interface UpstreamKnowledgeRawSnapshot {
  workspace?: PaperWorkspaceRecord | null;
  literatures?: UpstreamFulltextLiteraturePayload[];
  topic_packages?: TopicSelectionTopicPackageRecord[];
  evidence_conflict_sets?: TopicSelectionEvidenceConflictSetRecord[];
  accepted_risks?: TopicSelectionAcceptedRiskRecord[];
  decision_memories?: TopicSelectionDecisionMemoryEntryRecord[];
  motive_versions?: CoreMotiveVersion[];
  claim_candidates?: ClaimCandidate[];
  dossiers?: ImplementationDossier[];
  writing_entry_packets?: PaperImplementationWritingEntryPacket[];
  audit_checkpoints?: AuditCheckpointRecord[];
}

export interface UpstreamKnowledgeRepositoryPorts {
  paperWorkspace?: Pick<PaperWorkspaceRepository, 'findWorkspaceById'>;
  literature?: Pick<
    LiteratureRepository,
    | 'listTopicScopesByTopicId'
    | 'listPaperLiteratureLinksByPaperId'
    | 'listLiteraturesByIds'
    | 'listFulltextDocumentsByLiteratureId'
    | 'listFulltextSectionsByDocumentId'
    | 'listFulltextParagraphsByDocumentId'
  >;
  topicEvidenceMap?: Pick<
    TopicSelectionEvidenceMapRepository,
    'listEvidenceMapsByTitleCardId' | 'listConflictSetsByEvidenceMapId'
  >;
  topicPackage?: Pick<TopicSelectionV1bTopicPackageRepository, 'listPackagesByTitleCardId'>;
  topicRiskMemory?: Pick<
    TopicSelectionRecheckRiskMemoryRepository,
    'listAcceptedRisksByTitleCardId' | 'listDecisionMemoryEntriesByTitleCardId'
  >;
  motive?: Pick<
    PaperImplementationMotiveRepository,
    'listMotiveIdentities' | 'findCoreMotiveVersionById'
  >;
  dossier?: Pick<
    PaperImplementationResultClaimDossierRepository,
    'listClaimCandidates' | 'listImplementationDossiers' | 'listWritingEntryPackets'
  >;
  auditCheckpoint?: Pick<
    PaperImplementationAuditCheckpointRepository,
    'listAuditCheckpointRecords'
  >;
}

export interface CompileUpstreamKnowledgeOptions {
  project_id: string;
  title?: string;
  venue_id?: PaperWritingVenueId;
  venue_profile?: VenueProfile;
  workspace_root: string;
  manuscript_entry_tex: string;
  proof_note_tex?: string | null;
  supplement_root?: string | null;
  forbidden_identity_terms?: readonly string[];
  repro_command?: string | null;
  repro_timeout_ms?: number;
  max_rounds?: number;
  /** Optional relative path inside workspace_root to write the grounded BibTeX catalog. */
  write_bibtex_rel_path?: string | null;
  /** Max fulltext paragraphs retained per literature item (default: 6). */
  max_excerpts_per_literature?: number;
}

export interface CompiledUpstreamWritingOutput {
  project_context: WritingProjectContext;
  knowledge_bundle: CompiledWritingKnowledgeBundle;
  bibtex_written_path: string | null;
}

function escapeBibtexValue(input: string): string {
  return input.replaceAll('{', '\\{').replaceAll('}', '\\}').replace(/\s+/g, ' ').trim();
}

export function buildDeterministicBibtexKey(
  record: Pick<LiteratureRecord, 'id' | 'authors' | 'year' | 'title'>,
  usedKeys: Set<string>,
): string {
  const firstAuthor = (record.authors[0] ?? 'anon')
    .trim()
    .split(/\s+/)
    .pop()
    ?.toLowerCase()
    .replace(/[^a-z0-9]/g, '') || 'anon';
  const yearPart = record.year ? String(record.year) : 'nd';
  const titleWord =
    record.title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .find((word) => word.length >= 4 && !STOP_WORDS.has(word)) ?? 'paper';

  const baseKey = `${firstAuthor}${yearPart}${titleWord}`.slice(0, 64);
  if (!usedKeys.has(baseKey)) {
    usedKeys.add(baseKey);
    return baseKey;
  }
  const suffix = sha256Prefixed(record.id).slice(7, 13);
  const disambiguated = `${baseKey}_${suffix}`.slice(0, 79);
  usedKeys.add(disambiguated);
  return disambiguated;
}

const STOP_WORDS = new Set([
  'with',
  'from',
  'that',
  'this',
  'into',
  'over',
  'under',
  'using',
  'toward',
  'towards',
  'study',
  'analysis',
]);

export function formatBibtexEntry(entry: CompiledLiteratureEntry): string {
  const fields: Array<[string, string]> = [
    ['title', `{${escapeBibtexValue(entry.title)}}`],
    [
      'author',
      `{${entry.authors.length > 0 ? entry.authors.map(escapeBibtexValue).join(' and ') : 'Anonymous'}}`,
    ],
  ];
  if (entry.year !== null) {
    fields.push(['year', `{${entry.year}}`]);
  }
  if (entry.venue) {
    fields.push([
      entry.entry_type === 'article' ? 'journal' : 'booktitle',
      `{${escapeBibtexValue(entry.venue)}}`,
    ]);
  }
  if (entry.doi) {
    fields.push(['doi', `{${escapeBibtexValue(entry.doi)}}`]);
  }
  if (entry.arxiv_id) {
    fields.push(['eprint', `{${escapeBibtexValue(entry.arxiv_id)}}`]);
    fields.push(['archivePrefix', '{arXiv}']);
  }
  fields.push(['note', `{My-Researcher literature_id=${entry.literature_id}}`]);

  return `@${entry.entry_type}{${entry.bibtex_key},\n${fields
    .map(([k, v]) => `  ${k} = ${v}`)
    .join(',\n')}\n}`;
}

function dedupeStrings(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function selectPrimaryDossier(dossiers: readonly ImplementationDossier[]): ImplementationDossier | null {
  if (dossiers.length === 0) return null;
  const sorted = [...dossiers].sort(
    (a, b) => b.dossier_version - a.dossier_version || b.created_at.localeCompare(a.created_at),
  );
  return sorted[0] ?? null;
}

function selectPrimaryWritingPacket(
  packets: readonly PaperImplementationWritingEntryPacket[],
): PaperImplementationWritingEntryPacket | null {
  if (packets.length === 0) return null;
  const current = packets.filter((p) => p.packet_status === 'current');
  const pool = current.length > 0 ? current : [...packets];
  pool.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return pool[0] ?? null;
}

function formatFunctionalRef(ref: {
  ref_type: string;
  ref_id: string;
  version_id?: string | null;
}): string {
  return ref.version_id
    ? `${ref.ref_type}:${ref.ref_id}@${ref.version_id}`
    : `${ref.ref_type}:${ref.ref_id}`;
}

/**
 * Pure deterministic compiler from an `UpstreamKnowledgeRawSnapshot` to a
 * schema-valid `WritingProjectContext` + `CompiledWritingKnowledgeBundle`.
 */
export function compileUpstreamSnapshotToWritingArtifacts(
  snapshot: UpstreamKnowledgeRawSnapshot,
  options: CompileUpstreamKnowledgeOptions,
): Omit<CompiledUpstreamWritingOutput, 'bibtex_written_path'> {
  const compiledAt = new Date().toISOString();
  const venueProfile =
    options.venue_profile ?? PAPER_WRITING_VENUE_PRESETS[options.venue_id ?? 'sigir'];
  const maxExcerptsPerLit = options.max_excerpts_per_literature ?? 6;

  const primaryDossier = selectPrimaryDossier(snapshot.dossiers ?? []);
  const primaryPacket = selectPrimaryWritingPacket(snapshot.writing_entry_packets ?? []);

  // Fail-closed integrity checks against upstream dossier & writing delivery hashes.
  if (primaryDossier && primaryDossier.dossier_status === 'blocked') {
    throw new UpstreamKnowledgeCompilationError(
      'UPSTREAM_DOSSIER_BLOCKED',
      `ImplementationDossier ${primaryDossier.dossier_id} has status "blocked" and cannot be compiled into a writing context.`,
    );
  }
  if (primaryPacket && primaryPacket.packet_status === 'blocked') {
    throw new UpstreamKnowledgeCompilationError(
      'UPSTREAM_WRITING_PACKET_BLOCKED',
      `WritingEntryPacket ${primaryPacket.writing_entry_packet_id} has status "blocked".`,
    );
  }
  if (
    primaryDossier &&
    primaryPacket &&
    (primaryPacket.dossier_id !== primaryDossier.dossier_id ||
      primaryPacket.dossier_hash !== primaryDossier.dossier_hash)
  ) {
    throw new UpstreamKnowledgeCompilationError(
      'UPSTREAM_DOSSIER_HASH_DRIFT',
      `WritingEntryPacket ${primaryPacket.writing_entry_packet_id} dossier binding (${primaryPacket.dossier_id}@${primaryPacket.dossier_hash}) does not match ImplementationDossier (${primaryDossier.dossier_id}@${primaryDossier.dossier_hash}).`,
    );
  }

  let verifiedDelivery: ScientificWritingDelivery | null = null;
  if (primaryPacket && primaryPacket.packet_payload?.scientific_delivery !== undefined) {
    try {
      verifiedDelivery = readScientificWritingDelivery(primaryPacket);
    } catch (error) {
      throw new UpstreamKnowledgeCompilationError(
        'UPSTREAM_SCIENTIFIC_DELIVERY_DRIFT',
        `ScientificWritingDelivery integrity check failed for packet ${primaryPacket.writing_entry_packet_id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (primaryDossier && verifiedDelivery.dossier.dossier_hash !== primaryDossier.dossier_hash) {
      throw new UpstreamKnowledgeCompilationError(
        'UPSTREAM_SCIENTIFIC_DELIVERY_DRIFT',
        `ScientificWritingDelivery dossier_hash drifted from ImplementationDossier ${primaryDossier.dossier_id}.`,
      );
    }
  }

  // 1. Literature & fulltext excerpts + grounded BibTeX catalog
  const usedBibKeys = new Set<string>();
  const literatureCatalog: CompiledLiteratureEntry[] = [];
  const fulltextExcerpts: CompiledFulltextExcerpt[] = [];

  for (const item of snapshot.literatures ?? []) {
    const lit = item.literature;
    const bibtexKey = buildDeterministicBibtexKey(lit, usedBibKeys);
    const sectionMap = new Map<string, string>(
      (item.sections ?? []).map((sec) => [sec.sectionId, sec.title]),
    );
    const selectedParagraphs = (item.paragraphs ?? [])
      .filter((p) => p.text.trim().length > 0)
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .slice(0, maxExcerptsPerLit);

    for (const para of selectedParagraphs) {
      fulltextExcerpts.push({
        excerpt_id: para.id,
        literature_id: lit.id,
        bibtex_key: bibtexKey,
        section_title: sectionMap.get(para.sectionId) ?? null,
        locator: `literature:${lit.id}#doc:${para.documentId}#p:${para.paragraphId}`,
        text: para.text.trim(),
        checksum: para.checksum,
      });
    }

    const entryType: CompiledLiteratureEntry['entry_type'] = lit.doiNormalized
      ? 'inproceedings'
      : lit.arxivId
        ? 'misc'
        : 'article';

    literatureCatalog.push({
      literature_id: lit.id,
      bibtex_key: bibtexKey,
      entry_type: entryType,
      title: lit.title,
      authors: [...lit.authors],
      year: lit.year,
      venue: lit.tags.find((t) => /^(SIGIR|ACL|EMNLP|VLDB|WWW|NeurIPS|ICML|ICLR|KDD)/i.test(t)) ?? null,
      doi: lit.doiNormalized,
      arxiv_id: lit.arxivId,
      rights_class: lit.rightsClass,
      citation_status: item.citation_status ?? 'scoped',
      abstract_text: lit.abstractText,
      key_content_digest: lit.keyContentDigest,
      fulltext_excerpt_count: selectedParagraphs.length,
      source_sha256: sha256Prefixed({
        id: lit.id,
        title: lit.title,
        authors: lit.authors,
        year: lit.year,
        doi: lit.doiNormalized,
        arxiv: lit.arxivId,
      }),
    });
  }

  const compiledBibtex =
    literatureCatalog.length > 0
      ? `${literatureCatalog.map(formatBibtexEntry).join('\n\n')}\n`
      : '';

  // 2. Motivation & Problem Formulation (TopicPackages + CoreMotiveVersions)
  const motivationAndProblem: CompiledMotivationEntry[] = [];
  const globalForbiddenOverclaims: string[] = [];

  for (const pkg of snapshot.topic_packages ?? []) {
    motivationAndProblem.push({
      motive_id: pkg.topic_package_id,
      source_kind: 'topic_package',
      short_name: pkg.title_candidates[0] ?? pkg.topic_package_id,
      motivation_claim: pkg.contribution_summary,
      problem_pressure: pkg.research_background,
      current_solution_insufficiency: pkg.evaluation_plan,
      unmet_or_failure_mechanism: pkg.candidate_methods.join('; '),
      expected_contribution_path: pkg.contribution_summary,
      maximum_allowed_claim: null,
      forbidden_overclaims: [],
      non_goals: [...pkg.non_goals],
      source_ref: formatFunctionalRef(pkg.topic_package_ref),
    });
  }

  for (const motive of snapshot.motive_versions ?? []) {
    motivationAndProblem.push({
      motive_id: motive.motive_id,
      source_kind: 'core_motive_version',
      short_name: motive.motive_contract.short_name,
      motivation_claim: motive.motive_contract.motivation_claim,
      problem_pressure: motive.motive_contract.problem_pressure,
      current_solution_insufficiency: motive.motive_contract.current_solution_insufficiency,
      unmet_or_failure_mechanism: motive.motive_contract.unmet_or_failure_mechanism,
      expected_contribution_path: motive.motive_contract.expected_contribution_path,
      maximum_allowed_claim: motive.claim_boundary.maximum_allowed_claim,
      forbidden_overclaims: [...motive.claim_boundary.forbidden_overclaims],
      non_goals: [...motive.scope_contract.non_goals],
      source_ref: `core_motive_version:${motive.core_motive_version_id}`,
    });
    globalForbiddenOverclaims.push(...motive.claim_boundary.forbidden_overclaims);
  }

  // 3. Prior Debate Risks, Conflicts & Decision Memories
  const priorRisksAndConflicts: CompiledRiskOrConflictEntry[] = [];

  for (const conflict of snapshot.evidence_conflict_sets ?? []) {
    priorRisksAndConflicts.push({
      entry_id: conflict.evidence_conflict_set_id,
      source_kind: 'evidence_conflict_set',
      severity: conflict.severity,
      title: `Evidence conflict (${conflict.conflict_type})`,
      detail: `issue_codes=[${conflict.issue_codes.join(', ')}]; support=${conflict.support_unit_refs.length}, challenge=${conflict.challenge_unit_refs.length}`,
      mitigation_or_rationale: 'Reconcile conflicting literature/baseline evidence explicitly in Related Work and Limitations.',
      status: 'active',
      source_ref: `evidence_conflict_set:${conflict.evidence_conflict_set_id}`,
    });
  }

  for (const risk of snapshot.accepted_risks ?? []) {
    priorRisksAndConflicts.push({
      entry_id: risk.accepted_risk_id,
      source_kind: 'accepted_risk',
      severity: risk.severity,
      title: `Accepted risk: ${risk.risk_type}`,
      detail: risk.rationale,
      mitigation_or_rationale: risk.recheck_condition ?? risk.expiry_condition ?? risk.rationale,
      status: risk.status,
      source_ref: `accepted_risk:${risk.accepted_risk_id}`,
    });
  }

  for (const mem of snapshot.decision_memories ?? []) {
    priorRisksAndConflicts.push({
      entry_id: mem.decision_memory_entry_id,
      source_kind: 'decision_memory',
      severity: mem.severity,
      title: `Decision memory (${mem.memory_type})`,
      detail: mem.rationale,
      mitigation_or_rationale: `effect_policy=${mem.effect_policy}; stage=${mem.source_stage}`,
      status: mem.status,
      source_ref: `decision_memory:${mem.decision_memory_entry_id}`,
    });
  }

  for (const pkg of snapshot.topic_packages ?? []) {
    pkg.key_risks.forEach((riskText, idx) => {
      priorRisksAndConflicts.push({
        entry_id: `${pkg.topic_package_id}:key_risk:${idx}`,
        source_kind: 'topic_key_risk',
        severity: 'warning',
        title: `Topic package risk #${idx + 1}`,
        detail: riskText,
        mitigation_or_rationale: 'Address proactively in Method / Limitations.',
        status: 'active',
        source_ref: `topic_package:${pkg.topic_package_id}#key_risk:${idx}`,
      });
    });
  }

  // 4. Sealed Quantitative Rows (verbatim from ScientificWritingDelivery — zero reaggregation!)
  const sealedNumericRows: CompiledSealedNumericRow[] = [];
  if (verifiedDelivery) {
    for (const row of verifiedDelivery.rows) {
      sealedNumericRows.push({
        row_key: row.row_key,
        value: row.value,
        unit: row.unit,
        display_value: row.display_value,
        display_unit: row.display_unit,
        source_locator: `scientific_writing_delivery:${verifiedDelivery.writing_entry_packet_id}#row:${row.row_key}`,
        observation_hashes: row.observation_refs.map((obs) => obs.observation_hash),
        delivery_content_hash: verifiedDelivery.content_hash,
      });
    }
  }

  // 5. Admitted & Rejected Claims + Forbidden Overclaims -> ClaimEvidenceLedger
  const admittedClaims: CompiledAdmittedClaim[] = [];
  const rejectedClaimSummaries: Array<{ claim_id: string; statement: string; reason: string }> = [];
  const claimEvidenceLedger: ClaimEvidenceEntry[] = [];

  if (primaryDossier) {
    globalForbiddenOverclaims.push(...primaryDossier.claim_section.forbidden_overclaims);
  }

  const sealedNumericAssertions: ClaimNumericAssertion[] = sealedNumericRows.map((row) => ({
    label: row.row_key,
    manuscript_value: `${row.display_value} (${row.display_unit})`,
    source_value: `${row.display_value} (${row.display_unit}; raw=${row.value} ${row.unit})`,
    source_locator: row.source_locator,
    verified: true,
  }));

  for (const candidate of snapshot.claim_candidates ?? []) {
    globalForbiddenOverclaims.push(...candidate.boundary.forbidden_overclaims);
    if (candidate.claim_status === 'rejected' || candidate.boundary_gate_status === 'blocked') {
      rejectedClaimSummaries.push({
        claim_id: candidate.claim_candidate_id,
        statement: candidate.claim_statement,
        reason: `${candidate.claim_status} / ${candidate.boundary_gate_status}: ${candidate.boundary.rationale}`,
      });
      continue;
    }

    const evidenceRefs: DebateEvidenceRef[] = candidate.support_refs.map((ref) => ({
      ref_kind: 'upstream_record',
      locator: formatFunctionalRef(ref),
      summary: `Upstream support ref for ${candidate.claim_candidate_id} (${candidate.claim_strength})`,
      sha256: verifiedDelivery?.content_hash ?? primaryDossier?.dossier_hash ?? null,
    }));
    if (evidenceRefs.length === 0) {
      evidenceRefs.push({
        ref_kind: 'upstream_record',
        locator: `claim_candidate:${candidate.claim_candidate_id}`,
        summary: `Admitted upstream claim (${candidate.claim_strength}, gate=${candidate.boundary_gate_status})`,
        sha256: primaryDossier?.dossier_hash ?? null,
      });
    }

    admittedClaims.push({
      claim_id: candidate.claim_candidate_id,
      claim_type: candidate.claim_type,
      claim_statement: candidate.claim_statement,
      claim_strength: candidate.claim_strength,
      claim_status: candidate.claim_status,
      boundary_gate_status: candidate.boundary_gate_status,
      population_scope: candidate.scope.population_scope,
      method_scope: candidate.scope.method_scope,
      dataset_scope: candidate.scope.dataset_scope,
      metric_scope: candidate.scope.metric_scope,
      negative_scope_notes: [...candidate.scope.negative_scope_notes],
      excluded_scope_notes: [...candidate.scope.excluded_scope_notes],
      forbidden_overclaims: [...candidate.boundary.forbidden_overclaims],
      evidence_refs: evidenceRefs,
    });

    claimEvidenceLedger.push({
      claim_id: candidate.claim_candidate_id,
      manuscript_locator: `upstream:${candidate.claim_candidate_id}`,
      claim_text: candidate.claim_statement,
      evidence_refs: evidenceRefs,
      numeric_assertions:
        candidate.claim_type === 'empirical_finding' ? [...sealedNumericAssertions] : [],
    });
  }

  // Ensure sealed numeric rows always appear in the ClaimEvidenceLedger even when no ClaimCandidate is typed empirical_finding
  if (
    sealedNumericAssertions.length > 0 &&
    !claimEvidenceLedger.some((entry) => entry.numeric_assertions.length > 0) &&
    verifiedDelivery
  ) {
    claimEvidenceLedger.push({
      claim_id: `DELIVERY-${verifiedDelivery.writing_entry_packet_id}`,
      manuscript_locator: `scientific_writing_delivery:${verifiedDelivery.writing_entry_packet_id}`,
      claim_text: `Sealed ScientificWritingDelivery numeric authority (${sealedNumericAssertions.length} rows, zero reaggregation).`,
      evidence_refs: [
        {
          ref_kind: 'upstream_record',
          locator: `scientific_writing_delivery:${verifiedDelivery.writing_entry_packet_id}`,
          summary: `Verified ScientificWritingDelivery content_hash=${verifiedDelivery.content_hash}`,
          sha256: verifiedDelivery.content_hash,
        },
      ],
      numeric_assertions: sealedNumericAssertions,
    });
  }

  // 6. Negative Results, Failed/Inconclusive Runs & Experiment Limitations
  const negativeResultsAndLimitations: CompiledNegativeResultEntry[] = [];
  if (primaryDossier) {
    for (const ref of primaryDossier.experiment_section.failed_run_refs) {
      negativeResultsAndLimitations.push({
        entry_id: `failed:${ref.ref_id}`,
        kind: 'failed_run',
        summary: `Failed upstream experiment run retained for honesty: ${formatFunctionalRef(ref)}`,
        source_ref: formatFunctionalRef(ref),
      });
    }
    for (const ref of primaryDossier.experiment_section.inconclusive_run_refs) {
      negativeResultsAndLimitations.push({
        entry_id: `inconclusive:${ref.ref_id}`,
        kind: 'inconclusive_run',
        summary: `Inconclusive upstream experiment run: ${formatFunctionalRef(ref)}`,
        source_ref: formatFunctionalRef(ref),
      });
    }
    for (const ref of primaryDossier.experiment_section.negative_result_refs) {
      negativeResultsAndLimitations.push({
        entry_id: `negative:${ref.ref_id}`,
        kind: 'negative_result',
        summary: `Negative experimental result retained: ${formatFunctionalRef(ref)}`,
        source_ref: formatFunctionalRef(ref),
      });
    }
    primaryDossier.experiment_section.experiment_limitations.forEach((limitation, idx) => {
      negativeResultsAndLimitations.push({
        entry_id: `${primaryDossier.dossier_id}:limitation:${idx}`,
        kind: 'experiment_limitation',
        summary: limitation,
        source_ref: `dossier:${primaryDossier.dossier_id}#limitation:${idx}`,
      });
    });
  }

  // 7. Audit Checkpoints
  const auditCheckpoints: CompiledAuditCheckpointSummary[] = (snapshot.audit_checkpoints ?? []).map(
    (cp) => ({
      audit_checkpoint_id: cp.audit_checkpoint_id,
      checkpoint_kind: cp.checkpoint_kind,
      machine_verdict: cp.machine_verdict,
      summary: cp.summary,
      record_content_hash: cp.record_content_hash,
      signed_off: Boolean(cp.signed_off_at && cp.confirmation_record_id),
    }),
  );

  const primaryTopicPackage = (snapshot.topic_packages ?? [])[0] ?? null;
  const upstreamAnchors = {
    workspace_id: snapshot.workspace?.id ?? null,
    title_card_id: snapshot.workspace?.title_card_id ?? primaryTopicPackage?.title_card_id ?? null,
    literature_topic_id: snapshot.workspace?.literature_topic_id ?? null,
    paper_project_id: snapshot.workspace?.paper_project_id ?? null,
    implementation_project_id:
      snapshot.workspace?.implementation_project_id ??
      primaryDossier?.implementation_project_id ??
      null,
    topic_package_id: primaryTopicPackage?.topic_package_id ?? null,
    dossier_id: primaryDossier?.dossier_id ?? null,
    dossier_hash: primaryDossier?.dossier_hash ?? null,
    writing_entry_packet_id: primaryPacket?.writing_entry_packet_id ?? null,
    scientific_delivery_content_hash: verifiedDelivery?.content_hash ?? null,
  };

  const bundleContentWithoutHash: Omit<CompiledWritingKnowledgeBundle, 'bundle_hash'> = {
    schema_version: PAPER_WRITING_KNOWLEDGE_BUNDLE_SCHEMA_VERSION,
    project_id: options.project_id,
    source_mode: 'my_researcher_upstream',
    compiled_at: compiledAt,
    upstream_anchors: upstreamAnchors,
    claim_ceiling: primaryDossier?.claim_section.claim_ceiling ?? null,
    global_forbidden_overclaims: dedupeStrings(globalForbiddenOverclaims),
    literature_catalog: literatureCatalog,
    fulltext_excerpts: fulltextExcerpts,
    compiled_bibtex: compiledBibtex,
    motivation_and_problem: motivationAndProblem,
    prior_risks_and_conflicts: priorRisksAndConflicts,
    admitted_claims: admittedClaims,
    rejected_claim_summaries: rejectedClaimSummaries,
    sealed_numeric_rows: sealedNumericRows,
    negative_results_and_limitations: negativeResultsAndLimitations,
    audit_checkpoints: auditCheckpoints,
  };

  const bundleHash = sha256Prefixed({
    ...bundleContentWithoutHash,
    compiled_at: 'canonical',
  });

  const knowledgeBundle: CompiledWritingKnowledgeBundle = {
    ...bundleContentWithoutHash,
    bundle_hash: bundleHash,
  };

  const resolvedTitle =
    options.title ??
    snapshot.workspace?.display_title ??
    primaryTopicPackage?.title_candidates[0] ??
    options.project_id;

  const projectContext: WritingProjectContext = {
    schema_version: PAPER_WRITING_PROJECT_CONTEXT_SCHEMA_VERSION,
    project_id: options.project_id,
    title: resolvedTitle,
    source_mode: 'my_researcher_upstream',
    venue_profile: venueProfile,
    workspace_root: path.resolve(options.workspace_root),
    manuscript_entry_tex: options.manuscript_entry_tex,
    proof_note_tex: options.proof_note_tex ?? null,
    supplement_root: options.supplement_root ?? null,
    claim_evidence_ledger: claimEvidenceLedger,
    forbidden_identity_terms: [...(options.forbidden_identity_terms ?? [])],
    repro_command: options.repro_command ?? null,
    repro_timeout_ms: options.repro_timeout_ms ?? 120_000,
    max_rounds: options.max_rounds ?? venueProfile.default_max_rounds,
    created_at: compiledAt,
  };

  return {
    project_context: projectContext,
    knowledge_bundle: knowledgeBundle,
  };
}

export class UpstreamKnowledgeCompilerService {
  constructor(private readonly ports: UpstreamKnowledgeRepositoryPorts = {}) {}

  async compileFromSnapshot(
    snapshot: UpstreamKnowledgeRawSnapshot,
    options: CompileUpstreamKnowledgeOptions,
  ): Promise<CompiledUpstreamWritingOutput> {
    const compiled = compileUpstreamSnapshotToWritingArtifacts(snapshot, options);
    const bibtexWrittenPath = await this.maybeWriteBibtex(
      compiled.project_context.workspace_root,
      compiled.knowledge_bundle.compiled_bibtex,
      options.write_bibtex_rel_path,
    );
    return { ...compiled, bibtex_written_path: bibtexWrittenPath };
  }

  async compileFromWorkspace(
    workspaceId: string,
    options: CompileUpstreamKnowledgeOptions,
  ): Promise<CompiledUpstreamWritingOutput> {
    if (!this.ports.paperWorkspace) {
      throw new UpstreamKnowledgeCompilationError(
        'UPSTREAM_WORKSPACE_NOT_FOUND',
        'PaperWorkspaceRepository port is not configured on UpstreamKnowledgeCompilerService.',
      );
    }
    const workspace = await this.ports.paperWorkspace.findWorkspaceById(workspaceId);
    if (!workspace) {
      throw new UpstreamKnowledgeCompilationError(
        'UPSTREAM_WORKSPACE_NOT_FOUND',
        `PaperWorkspace not found: ${workspaceId}`,
      );
    }

    const snapshot = await this.collectSnapshotFromRepositories(workspace);
    return this.compileFromSnapshot(snapshot, options);
  }

  private async collectSnapshotFromRepositories(
    workspace: PaperWorkspaceRecord,
  ): Promise<UpstreamKnowledgeRawSnapshot> {
    const literatures: UpstreamFulltextLiteraturePayload[] = [];
    if (this.ports.literature) {
      const litIdSet = new Set<string>();
      const citationStatusByLitId = new Map<string, string>();

      if (workspace.literature_topic_id) {
        const scopes = await this.ports.literature.listTopicScopesByTopicId(
          workspace.literature_topic_id,
        );
        for (const scope of scopes) {
          if (scope.scopeStatus !== 'excluded') {
            litIdSet.add(scope.literatureId);
            citationStatusByLitId.set(scope.literatureId, scope.scopeStatus);
          }
        }
      }
      if (workspace.paper_project_id) {
        const links: PaperLiteratureLinkRecord[] =
          await this.ports.literature.listPaperLiteratureLinksByPaperId(workspace.paper_project_id);
        for (const link of links) {
          litIdSet.add(link.literatureId);
          citationStatusByLitId.set(link.literatureId, link.citationStatus);
        }
      }

      const litIds = Array.from(litIdSet).sort();
      if (litIds.length > 0) {
        const records = await this.ports.literature.listLiteraturesByIds(litIds);
        for (const lit of records) {
          const docs = await this.ports.literature.listFulltextDocumentsByLiteratureId(lit.id);
          const readyDoc = docs.find((d) => d.status === 'READY' || d.status === 'PARTIAL_READY');
          const [sections, paragraphs] = readyDoc
            ? await Promise.all([
                this.ports.literature.listFulltextSectionsByDocumentId(readyDoc.id),
                this.ports.literature.listFulltextParagraphsByDocumentId(readyDoc.id),
              ])
            : [[], []];
          literatures.push({
            literature: lit,
            citation_status: citationStatusByLitId.get(lit.id) ?? 'scoped',
            sections,
            paragraphs,
          });
        }
      }
    }

    const titleCardId = workspace.title_card_id;
    const topicPackages =
      titleCardId && this.ports.topicPackage
        ? await this.ports.topicPackage.listPackagesByTitleCardId(titleCardId)
        : [];

    const conflictSets: TopicSelectionEvidenceConflictSetRecord[] = [];
    if (titleCardId && this.ports.topicEvidenceMap) {
      const maps = await this.ports.topicEvidenceMap.listEvidenceMapsByTitleCardId(titleCardId);
      const latestMap = maps[0];
      if (latestMap) {
        conflictSets.push(
          ...(await this.ports.topicEvidenceMap.listConflictSetsByEvidenceMapId(
            latestMap.evidence_map_id,
          )),
        );
      }
    }

    const [acceptedRisks, decisionMemories] =
      titleCardId && this.ports.topicRiskMemory
        ? await Promise.all([
            this.ports.topicRiskMemory.listAcceptedRisksByTitleCardId(titleCardId),
            this.ports.topicRiskMemory.listDecisionMemoryEntriesByTitleCardId(titleCardId),
          ])
        : [[], []];

    const implId = workspace.implementation_project_id;
    const motiveVersions: CoreMotiveVersion[] = [];
    if (implId && this.ports.motive) {
      const identities = await this.ports.motive.listMotiveIdentities(implId);
      for (const identity of identities) {
        if (!identity.current_version_id) continue;
        const version = await this.ports.motive.findCoreMotiveVersionById(
          implId,
          identity.current_version_id,
        );
        if (version) motiveVersions.push(version);
      }
    }

    const [claimCandidates, dossiers, writingEntryPackets] =
      implId && this.ports.dossier
        ? await Promise.all([
            this.ports.dossier.listClaimCandidates(implId),
            this.ports.dossier.listImplementationDossiers(implId),
            this.ports.dossier.listWritingEntryPackets(implId),
          ])
        : [[], [], []];

    const auditCheckpoints =
      implId && this.ports.auditCheckpoint
        ? await this.ports.auditCheckpoint.listAuditCheckpointRecords(implId)
        : [];

    return {
      workspace,
      literatures,
      topic_packages: topicPackages,
      evidence_conflict_sets: conflictSets,
      accepted_risks: acceptedRisks,
      decision_memories: decisionMemories,
      motive_versions: motiveVersions,
      claim_candidates: claimCandidates,
      dossiers,
      writing_entry_packets: writingEntryPackets,
      audit_checkpoints: auditCheckpoints,
    };
  }

  private async maybeWriteBibtex(
    workspaceRoot: string,
    compiledBibtex: string,
    relPath?: string | null,
  ): Promise<string | null> {
    if (!relPath || !compiledBibtex.trim()) return null;
    const targetPath = path.isAbsolute(relPath) ? relPath : path.join(workspaceRoot, relPath);
    await mkdir(path.dirname(targetPath), { recursive: true });
    await writeFile(targetPath, compiledBibtex, 'utf8');
    return targetPath;
  }
}
