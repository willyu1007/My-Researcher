import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import {
  PAPER_WRITING_KNOWLEDGE_BUNDLE_SCHEMA_VERSION,
  compiledWritingKnowledgeBundleSchema,
  knowledgeQueryRequestSchema,
  knowledgeQueryResultSchema,
  type CompiledWritingKnowledgeBundle,
  type KnowledgeQueryRequest,
  type KnowledgeQueryResult,
} from './paper-writing-knowledge-contracts.js';
import { sha256Prefixed } from './research-debate-convergence-primitives.js';

async function validatesBody(schema: Record<string, unknown>, body: unknown): Promise<boolean> {
  const app = Fastify({
    ajv: {
      customOptions: {
        allErrors: true,
        removeAdditional: false,
      },
    },
  });
  app.post('/validate', { schema: { body: schema } }, async () => ({ ok: true }));
  try {
    const result = await app.inject({
      method: 'POST',
      url: '/validate',
      payload: body as Record<string, unknown>,
    });
    return result.statusCode === 200;
  } finally {
    await app.close();
  }
}

test('CompiledWritingKnowledgeBundle and KnowledgeQuery schemas validate strictly', async () => {
  const bundle: CompiledWritingKnowledgeBundle = {
    schema_version: PAPER_WRITING_KNOWLEDGE_BUNDLE_SCHEMA_VERSION,
    project_id: 'paper2-fixed-budget-dynamic',
    source_mode: 'my_researcher_upstream',
    compiled_at: '2026-12-11T14:35:00.000Z',
    upstream_anchors: {
      workspace_id: 'ws_paper2',
      title_card_id: 'tc_paper2',
      literature_topic_id: 'topic_paper2',
      paper_project_id: 'pp_paper2',
      implementation_project_id: 'impl_paper2',
      topic_package_id: 'pkg_paper2',
      dossier_id: 'dossier_paper2',
      dossier_hash: sha256Prefixed('dossier_paper2'),
      writing_entry_packet_id: 'wep_paper2',
      scientific_delivery_content_hash: sha256Prefixed('delivery_paper2'),
    },
    claim_ceiling: 'moderate',
    global_forbidden_overclaims: ['Do not claim universal full-corpus optimality without index audit.'],
    literature_catalog: [
      {
        literature_id: 'lit_01',
        bibtex_key: 'smith2025retrieval',
        entry_type: 'inproceedings',
        title: 'Multi-Hop Compositional Retrieval under Fixed Round Budgets',
        authors: ['Alice Smith', 'Bob Lee'],
        year: 2025,
        venue: 'SIGIR',
        doi: '10.1145/1234567.1234568',
        arxiv_id: '2501.01234',
        rights_class: 'OA_FULLTEXT',
        citation_status: 'cited',
        abstract_text: 'Studies compositional multi-hop retrieval.',
        key_content_digest: 'Shows fixed-budget iteration beats single-shot retrieval on 3-hop queries.',
        fulltext_excerpt_count: 1,
        source_sha256: sha256Prefixed('lit_01'),
      },
    ],
    fulltext_excerpts: [
      {
        excerpt_id: 'ex_01',
        literature_id: 'lit_01',
        bibtex_key: 'smith2025retrieval',
        section_title: '4 Experiments',
        locator: 'lit_01#doc_1#p_12',
        text: 'Fixed round budget r=3 improves recall@20 by +11.4 points.',
        checksum: sha256Prefixed('p_12'),
      },
    ],
    compiled_bibtex: '@inproceedings{smith2025retrieval,\n  title={Multi-Hop Compositional Retrieval under Fixed Round Budgets}\n}\n',
    motivation_and_problem: [
      {
        motive_id: 'm_01',
        source_kind: 'core_motive_version',
        short_name: 'Fixed-budget state drift',
        motivation_claim: 'Iterative expansion loses qualification invariance across rounds.',
        problem_pressure: 'Multi-hop clinical and QA benchmarks require exact multi-constraint tracking.',
        current_solution_insufficiency: 'Naive query rewriting drops earlier constraint clauses.',
        unmet_or_failure_mechanism: 'Unconstrained score fusion accumulates rank inversions.',
        expected_contribution_path: 'Fixed-budget r-round discrete-state pushdown.',
        maximum_allowed_claim: 'Outperforms naive iterative fusion on fixed-budget r<=3 benchmarks.',
        forbidden_overclaims: ['Do not claim zero latency overhead at r>5.'],
        non_goals: ['Adaptive stopping policy optimization (deferred to Work 3).'],
        source_ref: 'core_motive_version:cmv_01',
      },
    ],
    prior_risks_and_conflicts: [
      {
        entry_id: 'risk_01',
        source_kind: 'accepted_risk',
        severity: 'warning',
        title: 'Synthetic multi-hop bridge sensitivity',
        detail: 'Synthetic hop bridges may overstate lexical overlap.',
        mitigation_or_rationale: 'Include real HotpotQA + BioASQ evaluation splits.',
        status: 'active',
        source_ref: 'accepted_risk:risk_01',
      },
    ],
    admitted_claims: [
      {
        claim_id: 'claim_01',
        claim_type: 'empirical_finding',
        claim_statement: 'Discrete state pushdown improves exact-match@10 by +12.40 pp at r=2.',
        claim_strength: 'moderate',
        claim_status: 'supported',
        boundary_gate_status: 'allow_moderate',
        population_scope: 'HotpotQA + MuSiQue dev splits',
        method_scope: 'Fixed-budget r=2 retrieval',
        dataset_scope: 'HotpotQA, MuSiQue',
        metric_scope: 'EM@10, nDCG@10',
        negative_scope_notes: ['Gains diminish on single-hop queries.'],
        excluded_scope_notes: ['Open-web unindexed corpora'],
        forbidden_overclaims: ['Do not generalize to unbounded adaptive loops.'],
        evidence_refs: [
          {
            ref_kind: 'upstream_record',
            locator: 'scientific_writing_delivery:wep_paper2#row:delta_em_at_10',
            summary: 'Sealed comparison delta = +12.4000 percentage_points.',
            sha256: sha256Prefixed('delivery_paper2'),
          },
        ],
      },
    ],
    rejected_claim_summaries: [],
    sealed_numeric_rows: [
      {
        row_key: 'delta_em_at_10',
        value: 124000,
        unit: 'ppm',
        display_value: '12.4000',
        display_unit: 'percentage_points',
        source_locator: 'scientific_writing_delivery:wep_paper2#row:delta_em_at_10',
        observation_hashes: [sha256Prefixed('obs_left'), sha256Prefixed('obs_right')],
        delivery_content_hash: sha256Prefixed('delivery_paper2'),
      },
    ],
    negative_results_and_limitations: [
      {
        entry_id: 'lim_01',
        kind: 'experiment_limitation',
        summary: 'Single-hop queries incur 1.15x overhead without recall gain.',
        source_ref: 'dossier:dossier_paper2#limitation:0',
      },
    ],
    audit_checkpoints: [
      {
        audit_checkpoint_id: 'cp1_01',
        checkpoint_kind: 'data_vocab',
        machine_verdict: 'passed',
        summary: 'Zero label leakage across splits.',
        record_content_hash: sha256Prefixed('cp1_01'),
        signed_off: true,
      },
    ],
    bundle_hash: sha256Prefixed('bundle_paper2'),
  };

  const queryReq: KnowledgeQueryRequest = {
    section: 'numeric_rows',
    query: 'delta_em',
    limit: 5,
  };
  const queryRes: KnowledgeQueryResult = {
    project_id: 'paper2-fixed-budget-dynamic',
    bundle_hash: bundle.bundle_hash,
    section: 'numeric_rows',
    query: 'delta_em',
    total_matches: 1,
    hits: [
      {
        section: 'numeric_rows',
        id: 'delta_em_at_10',
        title: 'delta_em_at_10 = 12.4000 percentage_points',
        snippet: 'raw=124000 ppm',
        provenance_ref: 'scientific_writing_delivery:wep_paper2#row:delta_em_at_10',
        sha256: sha256Prefixed('delivery_paper2'),
        payload: { display_value: '12.4000' },
      },
    ],
  };

  assert.equal(await validatesBody(compiledWritingKnowledgeBundleSchema, bundle), true);
  assert.equal(await validatesBody(compiledWritingKnowledgeBundleSchema, { ...bundle, bogus: 1 }), false);
  assert.equal(await validatesBody(knowledgeQueryRequestSchema, queryReq), true);
  assert.equal(await validatesBody(knowledgeQueryResultSchema, queryRes), true);
});
