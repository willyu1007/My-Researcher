/**
 * External Local-Directory Import Parity Adapter (T-160 Phase 2).
 *
 * Compiles any local CS English LaTeX paper directory (`.tex`, `.bib`, optional companion proof
 * note, optional supplement scripts/JSON result artifacts, optional `claim-ledger.json`) into the
 * exact same `WritingProjectContext` + `CompiledWritingKnowledgeBundle` schema produced by
 * `UpstreamKnowledgeCompilerService`, guaranteeing 100% downstream parity in gating, querying,
 * and cross-model multi-round review.
 */

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  PAPER_WRITING_PROJECT_CONTEXT_SCHEMA_VERSION,
  PAPER_WRITING_VENUE_PRESETS,
  type ClaimEvidenceEntry,
  type DebateEvidenceRef,
  type PaperWritingVenueId,
  type VenueProfile,
  type WritingProjectContext,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';
import {
  PAPER_WRITING_KNOWLEDGE_BUNDLE_SCHEMA_VERSION,
  type CompiledAdmittedClaim,
  type CompiledFulltextExcerpt,
  type CompiledLiteratureEntry,
  type CompiledMotivationEntry,
  type CompiledWritingKnowledgeBundle,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-knowledge-contracts';
import { sha256Prefixed } from '@paper-engineering-assistant/shared/research-lifecycle/research-debate-convergence-primitives';

const SKIPPED_DIRS = new Set([
  '.git',
  'node_modules',
  '__pycache__',
  '.venv',
  'venv',
  'dist',
  'build',
]);

export interface ImportLocalPaperDirectoryOptions {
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
}

export interface ImportedLocalPaperResult {
  project_context: WritingProjectContext;
  knowledge_bundle: CompiledWritingKnowledgeBundle;
  discovered_bib_files: string[];
  discovered_supplement_artifacts: string[];
}

function stripLatexBraces(input: string): string {
  return input
    .replace(/\\[a-zA-Z]+\*?\{([^{}]*)\}/g, '$1')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractBibField(block: string, fieldName: string): string | null {
  const regex = new RegExp(`\\b${fieldName}\\s*=\\s*`, 'i');
  const match = regex.exec(block);
  if (!match) return null;
  let pos = match.index + match[0].length;
  const first = block[pos];
  if (!first) return null;

  let raw = '';
  if (first === '{') {
    let depth = 0;
    pos += 1;
    const start = pos;
    while (pos < block.length) {
      const ch = block[pos];
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        if (depth === 0) {
          raw = block.slice(start, pos);
          break;
        }
        depth -= 1;
      }
      pos += 1;
    }
  } else if (first === '"') {
    pos += 1;
    const start = pos;
    while (pos < block.length) {
      if (block[pos] === '"' && block[pos - 1] !== '\\') {
        raw = block.slice(start, pos);
        break;
      }
      pos += 1;
    }
  } else {
    const bare = block.slice(pos).match(/^([^,\r\n}]+)/);
    raw = bare?.[1] ?? '';
  }

  const cleaned = raw.replace(/\s+/g, ' ').trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function parseBibtexCatalog(bibText: string, sourceFileRel: string): CompiledLiteratureEntry[] {
  const entries: CompiledLiteratureEntry[] = [];
  const entryStartRegex = /@(article|inproceedings|proceedings|misc|book|incollection|phdthesis)\s*\{\s*([^,\s]+)\s*,/gi;
  const matches = Array.from(bibText.matchAll(entryStartRegex));

  for (let i = 0; i < matches.length; i += 1) {
    const current = matches[i]!;
    const rawType = (current[1] ?? 'misc').toLowerCase();
    const key = (current[2] ?? '').trim();
    if (!key) continue;

    const startIdx = current.index ?? 0;
    const endIdx = i + 1 < matches.length ? (matches[i + 1]!.index ?? bibText.length) : bibText.length;
    const block = bibText.slice(startIdx, endIdx);

    const title = extractBibField(block, 'title');
    if (!title) continue;

    const authorRaw = extractBibField(block, 'author');
    const authors = authorRaw
      ? authorRaw
          .split(/\s+and\s+/i)
          .map((a) => stripLatexBraces(a))
          .filter(Boolean)
      : [];
    const yearStr = extractBibField(block, 'year');
    const parsedYear = yearStr && /^\d{4}$/.test(yearStr) ? Number.parseInt(yearStr, 10) : null;
    const venue = extractBibField(block, 'booktitle') ?? extractBibField(block, 'journal');
    const doi = extractBibField(block, 'doi');
    const arxivId = extractBibField(block, 'eprint');

    const entryType: CompiledLiteratureEntry['entry_type'] =
      rawType === 'article'
        ? 'article'
        : rawType === 'inproceedings' || rawType === 'incollection'
          ? 'inproceedings'
          : 'misc';

    entries.push({
      literature_id: `local_bib:${sourceFileRel}#${key}`,
      bibtex_key: key.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 79),
      entry_type: entryType,
      title: stripLatexBraces(title),
      authors,
      year: parsedYear,
      venue: venue ? stripLatexBraces(venue) : null,
      doi,
      arxiv_id: arxivId,
      rights_class: 'LOCAL_IMPORT',
      citation_status: 'cited_local_bib',
      abstract_text: null,
      key_content_digest: null,
      fulltext_excerpt_count: 0,
      source_sha256: sha256Prefixed(block.trim()),
    });
  }

  return entries;
}

export function extractLatexStructure(
  texContent: string,
  texRelPath: string,
  texSha256: string,
): {
  inferred_title: string | null;
  sections: CompiledMotivationEntry[];
  structural_claims: CompiledAdmittedClaim[];
  ledger_entries: ClaimEvidenceEntry[];
  bib_stems: string[];
} {
  const titleMatch = texContent.match(/\\title(?:\[[^\]]*\])?\{([\s\S]*?)\}/);
  const inferredTitle = titleMatch && titleMatch[1] ? stripLatexBraces(titleMatch[1]) : null;

  const bibStems: string[] = [];
  for (const match of texContent.matchAll(/\\(?:bibliography|addbibresource)\{([^}]+)\}/g)) {
    const rawList = match[1] ?? '';
    for (const stem of rawList.split(',')) {
      const cleaned = stem.trim();
      if (cleaned) bibStems.push(cleaned);
    }
  }

  const lines = texContent.split(/\r?\n/);
  const sections: CompiledMotivationEntry[] = [];
  const structuralClaims: CompiledAdmittedClaim[] = [];
  const ledgerEntries: ClaimEvidenceEntry[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const lineNo = i + 1;

    const secMatch = line.match(/\\section\*?\{([^}]+)\}/);
    if (secMatch && secMatch[1]) {
      const heading = stripLatexBraces(secMatch[1]);
      if (heading && !/^references$/i.test(heading)) {
        const snippet = lines
          .slice(i + 1, Math.min(lines.length, i + 8))
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith('%') && !l.startsWith('\\label'))
          .join(' ')
          .slice(0, 260);
        sections.push({
          motive_id: `local_sec_${sections.length + 1}`,
          source_kind: 'local_section',
          short_name: heading,
          motivation_claim: snippet || heading,
          problem_pressure: '',
          current_solution_insufficiency: '',
          unmet_or_failure_mechanism: '',
          expected_contribution_path: '',
          maximum_allowed_claim: null,
          forbidden_overclaims: [],
          non_goals: [],
          source_ref: `${texRelPath}:${lineNo}`,
        });
      }
    }

    const envMatch = line.match(
      /\\begin\{(theorem|proposition|lemma|corollary|table\*?)\}(?:\[([^\]]+)\])?/,
    );
    if (envMatch && envMatch[1]) {
      const envKind = envMatch[1].replace('*', '');
      const optTitle = envMatch[2] ? stripLatexBraces(envMatch[2]) : null;
      const bodyLines: string[] = [];
      let endLine = lineNo;
      for (let j = i + 1; j < Math.min(lines.length, i + 25); j += 1) {
        const candidate = lines[j] ?? '';
        endLine = j + 1;
        if (candidate.includes(`\\end{${envMatch[1]}}`)) break;
        const captionMatch = candidate.match(/\\caption\{([^}]+)\}/);
        if (captionMatch && captionMatch[1]) {
          bodyLines.unshift(stripLatexBraces(captionMatch[1]));
        } else if (!candidate.trim().startsWith('%')) {
          bodyLines.push(candidate.trim());
        }
      }
      const claimId = `LOCAL-${envKind.toUpperCase()}-${structuralClaims.length + 1}`;
      const locator = `${texRelPath}:${lineNo}-${endLine}`;
      const statement =
        optTitle ||
        stripLatexBraces(bodyLines.filter(Boolean).join(' ')).slice(0, 240) ||
        `${envKind} at ${locator}`;

      const evidenceRef: DebateEvidenceRef = {
        ref_kind: envKind === 'table' ? 'manuscript_line' : 'theorem_step',
        locator,
        summary: `Extracted local ${envKind} block from ${texRelPath}`,
        sha256: texSha256,
      };

      structuralClaims.push({
        claim_id: claimId,
        claim_type: envKind === 'table' ? 'empirical_finding' : 'method_claim',
        claim_statement: statement,
        claim_strength: 'unverified_local_import',
        claim_status: 'proposed',
        boundary_gate_status: 'allow_tentative',
        population_scope: 'local_import',
        method_scope: envKind,
        dataset_scope: 'local_import',
        metric_scope: 'local_import',
        negative_scope_notes: [],
        excluded_scope_notes: [],
        forbidden_overclaims: [],
        evidence_refs: [evidenceRef],
      });

      ledgerEntries.push({
        claim_id: claimId,
        manuscript_locator: locator,
        claim_text: statement,
        evidence_refs: [evidenceRef],
        numeric_assertions: [],
      });
    }
  }

  return {
    inferred_title: inferredTitle,
    sections,
    structural_claims: structuralClaims,
    ledger_entries: ledgerEntries,
    bib_stems: bibStems,
  };
}

async function collectFilesByExtension(
  rootDir: string,
  extensions: ReadonlySet<string>,
  maxFiles = 80,
): Promise<string[]> {
  const results: string[] = [];
  async function walk(dir: string): Promise<void> {
    if (results.length >= maxFiles) return;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= maxFiles) break;
      if (SKIPPED_DIRS.has(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile() && extensions.has(path.extname(entry.name).toLowerCase())) {
        results.push(fullPath);
      }
    }
  }
  await walk(rootDir);
  return results.sort();
}

export async function importLocalPaperDirectory(
  options: ImportLocalPaperDirectoryOptions,
): Promise<ImportedLocalPaperResult> {
  const compiledAt = new Date().toISOString();
  const resolvedWorkspace = path.resolve(options.workspace_root);
  const resolvedTexPath = path.isAbsolute(options.manuscript_entry_tex)
    ? options.manuscript_entry_tex
    : path.join(resolvedWorkspace, options.manuscript_entry_tex);
  const texRelPath = path.relative(resolvedWorkspace, resolvedTexPath).replaceAll('\\', '/');

  const texContent = await readFile(resolvedTexPath, 'utf8');
  const texSha256 = sha256Prefixed(texContent);
  const structure = extractLatexStructure(texContent, texRelPath, texSha256);

  // Discover and parse BibTeX files in manuscript directory
  const texDir = path.dirname(resolvedTexPath);
  const candidateBibPaths = new Set<string>();
  for (const stem of structure.bib_stems) {
    const fileName = stem.endsWith('.bib') ? stem : `${stem}.bib`;
    candidateBibPaths.add(path.resolve(texDir, fileName));
  }
  for (const siblingBib of await collectFilesByExtension(texDir, new Set(['.bib']), 10)) {
    candidateBibPaths.add(siblingBib);
  }

  const discoveredBibFiles: string[] = [];
  const literatureCatalog: CompiledLiteratureEntry[] = [];
  const rawBibChunks: string[] = [];
  const seenBibKeys = new Set<string>();

  for (const bibPath of Array.from(candidateBibPaths).sort()) {
    const rawBib = await readFile(bibPath, 'utf8').catch(() => null);
    if (rawBib === null) continue;
    const relBib = path.relative(resolvedWorkspace, bibPath).replaceAll('\\', '/');
    discoveredBibFiles.push(relBib);
    rawBibChunks.push(rawBib.trim());
    for (const entry of parseBibtexCatalog(rawBib, relBib)) {
      if (seenBibKeys.has(entry.bibtex_key)) continue;
      seenBibKeys.add(entry.bibtex_key);
      literatureCatalog.push(entry);
    }
  }

  // Index optional proof note and supplement JSON/code artifacts into fulltext_excerpts for on-demand lookup
  const fulltextExcerpts: CompiledFulltextExcerpt[] = [];
  const discoveredSupplementArtifacts: string[] = [];

  if (options.proof_note_tex) {
    const proofPath = path.isAbsolute(options.proof_note_tex)
      ? options.proof_note_tex
      : path.join(resolvedWorkspace, options.proof_note_tex);
    const proofContent = await readFile(proofPath, 'utf8').catch(() => null);
    if (proofContent !== null) {
      const relProof = path.relative(resolvedWorkspace, proofPath).replaceAll('\\', '/');
      fulltextExcerpts.push({
        excerpt_id: 'local_proof_note',
        literature_id: 'local_manuscript',
        bibtex_key: 'proof_note',
        section_title: 'Companion Proof Note',
        locator: relProof,
        text: proofContent.slice(0, 1200).trim(),
        checksum: sha256Prefixed(proofContent),
      });
    }
  }

  const ledgerEntries: ClaimEvidenceEntry[] = [...structure.ledger_entries];
  if (options.supplement_root) {
    const resolvedSupplement = path.isAbsolute(options.supplement_root)
      ? options.supplement_root
      : path.join(resolvedWorkspace, options.supplement_root);
    const suppFiles = await collectFilesByExtension(
      resolvedSupplement,
      new Set(['.json', '.py', '.md']),
      40,
    );
    for (const filePath of suppFiles) {
      const content = await readFile(filePath, 'utf8').catch(() => null);
      if (content === null) continue;
      const relPath = path.relative(resolvedWorkspace, filePath).replaceAll('\\', '/');
      discoveredSupplementArtifacts.push(relPath);
      const fileHash = sha256Prefixed(content);

      // Optional explicit claim-ledger.json supplied by local project
      if (path.basename(filePath) === 'claim-ledger.json') {
        try {
          const parsed = JSON.parse(content) as unknown;
          if (Array.isArray(parsed)) {
            for (const entry of parsed) {
              if (
                entry &&
                typeof entry === 'object' &&
                typeof (entry as ClaimEvidenceEntry).claim_id === 'string' &&
                typeof (entry as ClaimEvidenceEntry).claim_text === 'string'
              ) {
                ledgerEntries.push(entry as ClaimEvidenceEntry);
              }
            }
          }
        } catch {
          // Ignore malformed optional claim-ledger.json; reviewer will inspect raw file.
        }
      }

      fulltextExcerpts.push({
        excerpt_id: `supp_${discoveredSupplementArtifacts.length}`,
        literature_id: 'local_supplement',
        bibtex_key: 'supplement_artifact',
        section_title: path.basename(filePath),
        locator: relPath,
        text: content.slice(0, 800).trim() || `(empty artifact ${relPath})`,
        checksum: fileHash,
      });
    }
  }

  const venueProfile =
    options.venue_profile ?? PAPER_WRITING_VENUE_PRESETS[options.venue_id ?? 'sigir'];
  const resolvedTitle = options.title ?? structure.inferred_title ?? options.project_id;

  const bundleContentWithoutHash: Omit<CompiledWritingKnowledgeBundle, 'bundle_hash'> = {
    schema_version: PAPER_WRITING_KNOWLEDGE_BUNDLE_SCHEMA_VERSION,
    project_id: options.project_id,
    source_mode: 'local_import',
    compiled_at: compiledAt,
    upstream_anchors: {
      workspace_id: null,
      title_card_id: null,
      literature_topic_id: null,
      paper_project_id: null,
      implementation_project_id: null,
      topic_package_id: null,
      dossier_id: null,
      dossier_hash: null,
      writing_entry_packet_id: null,
      scientific_delivery_content_hash: null,
    },
    claim_ceiling: null,
    global_forbidden_overclaims: [],
    literature_catalog: literatureCatalog,
    fulltext_excerpts: fulltextExcerpts,
    compiled_bibtex: rawBibChunks.length > 0 ? `${rawBibChunks.join('\n\n')}\n` : '',
    motivation_and_problem: structure.sections,
    prior_risks_and_conflicts: [],
    admitted_claims: structure.structural_claims,
    rejected_claim_summaries: [],
    sealed_numeric_rows: [],
    negative_results_and_limitations: [],
    audit_checkpoints: [],
  };

  const knowledgeBundle: CompiledWritingKnowledgeBundle = {
    ...bundleContentWithoutHash,
    bundle_hash: sha256Prefixed({
      ...bundleContentWithoutHash,
      compiled_at: 'canonical',
    }),
  };

  const projectContext: WritingProjectContext = {
    schema_version: PAPER_WRITING_PROJECT_CONTEXT_SCHEMA_VERSION,
    project_id: options.project_id,
    title: resolvedTitle,
    source_mode: 'local_import',
    venue_profile: venueProfile,
    workspace_root: resolvedWorkspace,
    manuscript_entry_tex: texRelPath,
    proof_note_tex: options.proof_note_tex ?? null,
    supplement_root: options.supplement_root ?? null,
    claim_evidence_ledger: ledgerEntries,
    forbidden_identity_terms: [...(options.forbidden_identity_terms ?? [])],
    repro_command: options.repro_command ?? null,
    repro_timeout_ms: options.repro_timeout_ms ?? 120_000,
    max_rounds: options.max_rounds ?? venueProfile.default_max_rounds,
    created_at: compiledAt,
  };

  return {
    project_context: projectContext,
    knowledge_bundle: knowledgeBundle,
    discovered_bib_files: discoveredBibFiles,
    discovered_supplement_artifacts: discoveredSupplementArtifacts,
  };
}
