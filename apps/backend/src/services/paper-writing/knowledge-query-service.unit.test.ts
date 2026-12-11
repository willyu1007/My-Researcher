import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Ajv } from 'ajv';
import {
  PAPER_WRITING_PROJECT_CONTEXT_SCHEMA_VERSION,
  PAPER_WRITING_VENUE_PRESETS,
  type DeterministicSubmissionGateReport,
  type PanelistReviewOutput,
  type PaperWritingReviewerRole,
  type WritingProjectContext,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';
import {
  PAPER_WRITING_KNOWLEDGE_BUNDLE_SCHEMA_VERSION,
  knowledgeQueryResultSchema,
  type CompiledWritingKnowledgeBundle,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-knowledge-contracts';
import { sha256Prefixed } from '@paper-engineering-assistant/shared/research-lifecycle/research-debate-convergence-primitives';
import {
  HeterogeneousRunnerRegistry,
  MockedHeterogeneousRunnerAdapter,
} from './heterogeneous-cli-runner.js';
import {
  queryKnowledgeBundle,
  renderKnowledgePromptDigest,
} from './knowledge-query-service.js';
import {
  createMockedPanelLineup,
  MultiRoundReviewPanelService,
} from './multi-round-review-panel-service.js';
import { PaperWritingOrchestratorService } from './paper-writing-orchestrator-service.js';
import { FilePaperWritingWorkspaceRepository } from './workspace-repository.js';

const ajv = new Ajv({ allErrors: true, strict: false });
const validateQueryResult = ajv.compile(knowledgeQueryResultSchema);

function makeSampleBundle(): CompiledWritingKnowledgeBundle {
  return {
    schema_version: PAPER_WRITING_KNOWLEDGE_BUNDLE_SCHEMA_VERSION,
    project_id: 'query-grounding-test',
    source_mode: 'my_researcher_upstream',
    compiled_at: '2026-12-11T14:40:00.000Z',
    upstream_anchors: {
      workspace_id: 'ws_q',
      title_card_id: 'tc_q',
      literature_topic_id: 'topic_q',
      paper_project_id: 'pp_q',
      implementation_project_id: 'impl_q',
      topic_package_id: 'pkg_q',
      dossier_id: 'dossier_q',
      dossier_hash: sha256Prefixed('dossier_q'),
      writing_entry_packet_id: 'wep_q',
      scientific_delivery_content_hash: sha256Prefixed('delivery_q'),
    },
    claim_ceiling: 'moderate',
    global_forbidden_overclaims: ['Never claim full-corpus optimality without unjudged retrieval.'],
    literature_catalog: [
      {
        literature_id: 'lit_1',
        bibtex_key: 'robertson2009bm25',
        entry_type: 'article',
        title: 'The Probabilistic Relevance Framework: BM25 and Beyond',
        authors: ['Stephen Robertson', 'Hugo Zaragoza'],
        year: 2009,
        venue: 'FnTIR',
        doi: '10.1561/1500000019',
        arxiv_id: null,
        rights_class: 'OA_FULLTEXT',
        citation_status: 'cited',
        abstract_text: 'Canonical BM25 derivation.',
        key_content_digest: 'BM25 IDF depends on collection size and average document length.',
        fulltext_excerpt_count: 1,
        source_sha256: sha256Prefixed('lit_1'),
      },
    ],
    fulltext_excerpts: [
      {
        excerpt_id: 'ex_1',
        literature_id: 'lit_1',
        bibtex_key: 'robertson2009bm25',
        section_title: 'Section 3.3',
        locator: 'lit_1#doc_1#p_5',
        text: 'Average document length normalization changes under topic-scoped pools.',
        checksum: sha256Prefixed('p_5'),
      },
    ],
    compiled_bibtex: '@article{robertson2009bm25, title={BM25}}',
    motivation_and_problem: [
      {
        motive_id: 'm_1',
        source_kind: 'core_motive_version',
        short_name: 'Order preservation under disjunction',
        motivation_claim: 'Continuous fusion breaks legal-side order.',
        problem_pressure: 'Systematic reviews require exact recall and rank stability.',
        current_solution_insufficiency: 'Linear fusion introduces legal-side spread.',
        unmet_or_failure_mechanism: 'Bilinear margin collapses quadratically in k.',
        expected_contribution_path: 'Discrete predicate pushdown.',
        maximum_allowed_claim: 'Exact top-h prefix preservation on judged pools.',
        forbidden_overclaims: [],
        non_goals: [],
        source_ref: 'core_motive_version:cmv_1',
      },
    ],
    prior_risks_and_conflicts: [
      {
        entry_id: 'risk_pool',
        source_kind: 'accepted_risk',
        severity: 'warning',
        title: 'TREC candidate pool uses judged keys',
        detail: 'BM25 is indexed per topic over judged documents.',
        mitigation_or_rationale: 'State judged-pool scope explicitly in Section 3.3.',
        status: 'active',
        source_ref: 'accepted_risk:risk_pool',
      },
    ],
    admitted_claims: [
      {
        claim_id: 'C-01',
        claim_type: 'empirical_finding',
        claim_statement: 'Discrete pushdown achieves +0.44 conditional nDCG@10 on TREC-COVID.',
        claim_strength: 'moderate',
        claim_status: 'supported',
        boundary_gate_status: 'allow_moderate',
        population_scope: '50 TREC-COVID topics',
        method_scope: 'Discrete pushdown',
        dataset_scope: 'TREC-COVID',
        metric_scope: 'conditional nDCG@10',
        negative_scope_notes: ['Unconditional nDCG can drop on 2/7 ranker pairs.'],
        excluded_scope_notes: ['Unjudged full CORD-19 corpus'],
        forbidden_overclaims: [],
        evidence_refs: [
          {
            ref_kind: 'upstream_record',
            locator: 'scientific_writing_delivery:wep_q#row:trec_delta',
            summary: 'Sealed delta row.',
            sha256: sha256Prefixed('delivery_q'),
          },
        ],
      },
    ],
    rejected_claim_summaries: [],
    sealed_numeric_rows: [
      {
        row_key: 'trec_delta',
        value: 440000,
        unit: 'ppm',
        display_value: '44.0000',
        display_unit: 'percentage_points',
        source_locator: 'scientific_writing_delivery:wep_q#row:trec_delta',
        observation_hashes: [sha256Prefixed('obs_1')],
        delivery_content_hash: sha256Prefixed('delivery_q'),
      },
    ],
    negative_results_and_limitations: [
      {
        entry_id: 'neg_uncond',
        kind: 'negative_result',
        summary: 'Strict qualification can lower unconditional human nDCG on 2/7 configurations.',
        source_ref: 'dossier:dossier_q#neg:0',
      },
    ],
    audit_checkpoints: [
      {
        audit_checkpoint_id: 'cp1_q',
        checkpoint_kind: 'data_vocab',
        machine_verdict: 'passed',
        summary: 'Vocabulary audit passed.',
        record_content_hash: sha256Prefixed('cp1_q'),
        signed_off: true,
      },
    ],
    bundle_hash: sha256Prefixed('bundle_q'),
  };
}

test('queryKnowledgeBundle returns schema-valid filtered hits across exact_id, section, and keyword queries', () => {
  const bundle = makeSampleBundle();

  const exactBib = queryKnowledgeBundle(bundle, {
    section: 'literature',
    exact_id: 'robertson2009bm25',
  });
  assert.equal(validateQueryResult(exactBib), true, JSON.stringify(validateQueryResult.errors));
  assert.equal(exactBib.total_matches, 1);
  assert.equal(exactBib.hits[0]?.id, 'robertson2009bm25');

  const numericHit = queryKnowledgeBundle(bundle, {
    section: 'numeric_rows',
    query: 'trec_delta',
  });
  assert.equal(validateQueryResult(numericHit), true);
  assert.equal(numericHit.hits[0]?.sha256, bundle.upstream_anchors.scientific_delivery_content_hash);

  const crossSection = queryKnowledgeBundle(bundle, {
    section: 'all',
    query: 'unconditional',
    limit: 5,
  });
  assert.equal(validateQueryResult(crossSection), true);
  assert.ok(crossSection.total_matches >= 2); // admitted claim negative_scope + negative_results
});

test('PaperWritingOrchestratorService loads persisted knowledge bundle and grounds panelist prompts with claim ceilings, sealed numbers, and forbidden overclaims', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'paper-writing-knowledge-grounding-'));
  try {
    const workspaceDir = path.join(tmpDir, 'workspace');
    await mkdir(workspaceDir, { recursive: true });
    await writeFile(
      path.join(workspaceDir, 'main.tex'),
      '\\documentclass{article}\\begin{document}Grounded draft.\\end{document}\n',
      'utf8',
    );

    const repo = new FilePaperWritingWorkspaceRepository(path.join(tmpDir, 'storage'));
    const bundle = makeSampleBundle();
    const project: WritingProjectContext = {
      schema_version: PAPER_WRITING_PROJECT_CONTEXT_SCHEMA_VERSION,
      project_id: bundle.project_id,
      title: 'Grounded Review Fixture',
      source_mode: 'my_researcher_upstream',
      venue_profile: PAPER_WRITING_VENUE_PRESETS.sigir,
      workspace_root: workspaceDir,
      manuscript_entry_tex: 'main.tex',
      proof_note_tex: null,
      supplement_root: null,
      claim_evidence_ledger: [],
      forbidden_identity_terms: [],
      repro_command: null,
      repro_timeout_ms: 30_000,
      max_rounds: 2,
      created_at: '2026-12-11T14:40:00.000Z',
    };
    await repo.createProject(project);
    await repo.saveKnowledgeBundle(bundle);

    const digest = renderKnowledgePromptDigest(bundle);
    assert.match(digest, /FORBIDDEN OVERCLAIMS/);
    assert.match(digest, /trec_delta/);
    assert.match(digest, /robertson2009bm25/);

    const capturedPrompts: string[] = [];
    const mocked = new MockedHeterogeneousRunnerAdapter(async (input) => {
      capturedPrompts.push(input.prompt);
      const out: PanelistReviewOutput = {
        reviewer_role: input.role_slot as PaperWritingReviewerRole,
        runner_family: 'mocked',
        model_id: 'mocked-v1',
        overall_verdict: 'weak_accept',
        summary: 'Verified against upstream knowledge bundle.',
        findings: [],
        checked_off_limits_ids: [],
      };
      return { status: 'succeeded', structured_output: out };
    });

    const passingGate: DeterministicSubmissionGateReport = {
      checked_at: '2026-12-11T14:41:00.000Z',
      manuscript_tex_path: path.join(workspaceDir, 'main.tex'),
      compiled_pdf_path: path.join(workspaceDir, 'main.pdf'),
      compile_ok: true,
      compile_errors: [],
      overfull_hbox_count: 0,
      overfull_hbox_warnings: [],
      total_page_count: 10,
      body_page_count: 9,
      references_start_page: 10,
      page_budget_ok: true,
      page_budget_detail: 'OK',
      rendered_page_pngs: [],
      blind_leak_hits: [],
      blind_hygiene_ok: true,
      repro_check_status: 'skipped',
      repro_check_detail: 'skipped',
      all_gates_passed: true,
    };

    const orchestrator = new PaperWritingOrchestratorService({
      repository: repo,
      panelService: new MultiRoundReviewPanelService(
        new HeterogeneousRunnerRegistry([mocked]),
        createMockedPanelLineup(),
      ),
      gateRunner: async () => passingGate,
    });

    const result = await orchestrator.runMultiRoundCycle(project.project_id);
    assert.equal(result.final_status, 'converged');
    assert.equal(capturedPrompts.length, 4);
    for (const prompt of capturedPrompts) {
      assert.match(prompt, /Never claim full-corpus optimality without unjudged retrieval/);
      assert.match(prompt, /trec_delta: display=44\.0000 \(percentage_points\)/);
      assert.match(prompt, /robertson2009bm25/);
      assert.match(prompt, /Strict qualification can lower unconditional human nDCG/);
    }
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});
