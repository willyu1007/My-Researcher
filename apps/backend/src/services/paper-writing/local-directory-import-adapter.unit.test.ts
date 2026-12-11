import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Ajv } from 'ajv';
import { writingProjectContextSchema } from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';
import { compiledWritingKnowledgeBundleSchema } from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-knowledge-contracts';
import { importLocalPaperDirectory } from './local-directory-import-adapter.js';

const ajv = new Ajv({ allErrors: true, strict: false });
const validateProjectContext = ajv.compile(writingProjectContextSchema);
const validateKnowledgeBundle = ajv.compile(compiledWritingKnowledgeBundleSchema);

test('importLocalPaperDirectory compiles external LaTeX + BibTeX + proof note + supplement JSON into schema-valid parity contracts', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'paper-writing-local-import-'));
  try {
    const manuscriptDir = path.join(tmpDir, 'manuscript');
    const supplementDir = path.join(tmpDir, 'supplement');
    await mkdir(manuscriptDir, { recursive: true });
    await mkdir(supplementDir, { recursive: true });

    await writeFile(
      path.join(manuscriptDir, 'paper.tex'),
      [
        '\\documentclass{article}',
        '\\title{Order-Preserving Fusion Boundaries}',
        '\\begin{document}',
        '\\section{Introduction}',
        'Continuous score fusion breaks order preservation under disjunctions.',
        '\\begin{theorem}[Separation Collapse]',
        'For any k >= 2, constrained separation obeys Gamma <= 27(1+rho)/(2k^2).',
        '\\end{theorem}',
        '\\begin{table}',
        '\\caption{Main CLEF 2017 TAR exact prefix match results across 24 reviews.}',
        '\\end{table}',
        '\\bibliography{refs}',
        '\\end{document}',
      ].join('\n'),
      'utf8',
    );

    await writeFile(
      path.join(manuscriptDir, 'refs.bib'),
      [
        '@inproceedings{cormack2009rrf,',
        '  title={Reciprocal Rank Fusion Outperforms Condorcet and Individual Rank Learning Methods},',
        '  author={Gordon V. Cormack and Charles L. A. Clarke and Stefan B{\\"u}ttcher},',
        '  booktitle={SIGIR},',
        '  year={2009},',
        '  doi={10.1145/1571941.1572114}',
        '}',
      ].join('\n'),
      'utf8',
    );

    await writeFile(
      path.join(supplementDir, 'proof_note.tex'),
      '\\section{Complete Proof of Theorem 2.3}\nDetailed Hahn-free ternary noise construction.\n',
      'utf8',
    );

    await writeFile(
      path.join(supplementDir, 'results_summary.json'),
      JSON.stringify({ exact_match_uncapped: '0/24', exact_match_pushdown: '24/24' }, null, 2),
      'utf8',
    );

    const imported = await importLocalPaperDirectory({
      project_id: 'paper1-local-import',
      venue_id: 'sigir',
      workspace_root: tmpDir,
      manuscript_entry_tex: 'manuscript/paper.tex',
      proof_note_tex: 'supplement/proof_note.tex',
      supplement_root: 'supplement',
      forbidden_identity_terms: ['secretauthor'],
    });

    assert.equal(validateProjectContext(imported.project_context), true, JSON.stringify(validateProjectContext.errors));
    assert.equal(validateKnowledgeBundle(imported.knowledge_bundle), true, JSON.stringify(validateKnowledgeBundle.errors));

    assert.equal(imported.project_context.title, 'Order-Preserving Fusion Boundaries');
    assert.equal(imported.project_context.source_mode, 'local_import');
    assert.equal(imported.knowledge_bundle.source_mode, 'local_import');
    assert.equal(imported.knowledge_bundle.literature_catalog.length, 1);
    assert.equal(imported.knowledge_bundle.literature_catalog[0]?.bibtex_key, 'cormack2009rrf');
    assert.match(imported.knowledge_bundle.literature_catalog[0]?.authors[2] ?? '', /Stefan B.*ttcher/);
    assert.equal(imported.knowledge_bundle.motivation_and_problem.length, 1);
    assert.equal(imported.knowledge_bundle.admitted_claims.length, 2); // theorem + table
    assert.equal(imported.project_context.claim_evidence_ledger.length, 2);
    assert.equal(imported.discovered_bib_files.length, 1);
    assert.ok(imported.discovered_supplement_artifacts.includes('supplement/results_summary.json'));
    assert.ok(imported.knowledge_bundle.fulltext_excerpts.some((e) => e.excerpt_id === 'local_proof_note'));
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
