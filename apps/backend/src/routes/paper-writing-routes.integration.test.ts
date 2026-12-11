import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildApp } from '../app.js';
import { InMemoryLiteratureRepository } from '../repositories/in-memory-literature-repository.js';
import { InMemoryPaperWorkspaceRepository } from '../repositories/in-memory-paper-workspace-repository.js';
import {
  HeterogeneousRunnerRegistry,
  MockedHeterogeneousRunnerAdapter,
} from '../services/paper-writing/index.js';
import type {
  AuthorTriageOutput,
  PanelistReviewOutput,
  PaperWritingReviewerRole,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';

test('/paper-writing HTTP API supports live upstream compile, local import, knowledge query, deterministic gates, multi-round review, escalation sign-off, and export', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'pw-routes-int-'));
  const artifactRoot = path.join(tmpDir, 'pw-artifacts');
  const localPaperDir = path.join(tmpDir, 'local-paper');
  const upstreamPaperDir = path.join(tmpDir, 'upstream-paper');
  await mkdir(localPaperDir, { recursive: true });
  await mkdir(upstreamPaperDir, { recursive: true });

  await writeFile(
    path.join(localPaperDir, 'main.tex'),
    [
      '\\documentclass{article}',
      '\\title{HTTP Integration Test Manuscript}',
      '\\begin{document}',
      '\\section{Introduction}',
      'Clean single-page manuscript body for HTTP API test.',
      '\\clearpage',
      '\\section*{REFERENCES}',
      '[1] Anonymous Reference 2026.',
      '\\end{document}',
      '',
    ].join('\n'),
    'utf8',
  );
  await writeFile(
    path.join(localPaperDir, 'refs.bib'),
    '@inproceedings{anon2026test,\n  title={Test Baseline},\n  author={Jane Doe},\n  booktitle={SIGIR},\n  year={2026}\n}\n',
    'utf8',
  );
  await writeFile(
    path.join(upstreamPaperDir, 'main.tex'),
    '\\documentclass{article}\\begin{document}Upstream paper.\\clearpage\\section*{REFERENCES}[1] Ref.\\end{document}\n',
    'utf8',
  );

  // Seed live in-memory PaperWorkspace + Literature repositories for live compile-upstream test
  const paperWorkspaceRepo = new InMemoryPaperWorkspaceRepository();
  const literatureRepo = new InMemoryLiteratureRepository();
  await paperWorkspaceRepo.createWorkspace({
    id: 'ws_http_test',
    display_title: 'Paper 2 Live Upstream HTTP Test',
    workspace_dir: upstreamPaperDir,
    shelf_status: 'active',
    lineage_kind: 'topic_card',
    title_card_id: 'tc_http',
    literature_topic_id: 'topic_http',
    paper_project_id: 'pp_http',
    implementation_project_id: 'impl_http',
    default_provider: 'codex',
    default_autonomy_mode: 'stop_at_human_gates',
    now: '2026-12-11T15:00:00.000Z',
  });
  await literatureRepo.createLiterature({
    id: 'lit_http_1',
    title: 'Adaptive Multi-Hop Retrieval with Conformal Guarantees',
    abstractText: 'Distribution-free risk control.',
    keyContentDigest: 'Controls stopping error rate at alpha=0.05.',
    authors: ['Alice Researcher'],
    year: 2026,
    doiNormalized: '10.1145/1000.2000',
    arxivId: null,
    normalizedTitle: 'adaptive multi-hop retrieval with conformal guarantees',
    titleAuthorsYearHash: null,
    rightsClass: 'OA',
    tags: ['SIGIR'],
    activeEmbeddingVersionId: null,
    createdAt: '2026-12-11T15:00:00.000Z',
    updatedAt: '2026-12-11T15:00:00.000Z',
  });
  await literatureRepo.upsertTopicScope({
    id: 'ts_http_1',
    topicId: 'topic_http',
    literatureId: 'lit_http_1',
    scopeStatus: 'in_scope',
    reason: 'core',
    activationStatus: 'active',
    activationReason: null,
    activationScore: 0.95,
    activatedAt: '2026-12-11T15:00:00.000Z',
    createdAt: '2026-12-11T15:00:00.000Z',
    updatedAt: '2026-12-11T15:00:00.000Z',
  });

  // Mocked runner that triggers human-scope escalation on project `local-esc-proj` and converges on `local-conv-proj`
  const mockedAdapter = new MockedHeterogeneousRunnerAdapter(async (input) => {
    const isEsc = input.prompt.includes('Escalation HTTP Paper');
    if (input.role_slot === 'author_triage') {
      const out: AuthorTriageOutput = {
        round_index: 1,
        dispositions: [
          {
            finding_id: 'R1-SCOPE-HTTP',
            verified_severity: 'P1',
            disposition: 'deferred_human_scope',
            factual_verification: 'Requires PI decision on extra full-corpus GPU baseline.',
            evidence_refs: [
              {
                ref_kind: 'manuscript_line',
                locator: 'main.tex:5',
                summary: 'Scope boundary statement.',
                sha256: null,
              },
            ],
            edit_summary: null,
            off_limits_after_close: false,
          },
        ],
        delta_summary: 'Deferred scope decision to Human PI.',
        requires_manuscript_edit: false,
      };
      return { status: 'succeeded', structured_output: out };
    }
    const role = input.role_slot as PaperWritingReviewerRole;
    const out: PanelistReviewOutput = {
      reviewer_role: role,
      runner_family: 'mocked',
      model_id: 'mocked-http',
      overall_verdict: isEsc && role === 'venue_area_chair' ? 'borderline' : 'weak_accept',
      summary: `HTTP mocked ${role}`,
      findings:
        isEsc && role === 'venue_area_chair'
          ? [
              {
                finding_id: 'R1-SCOPE-HTTP',
                reviewer_role: role,
                runner_family: 'mocked',
                severity: 'P1',
                category: 'protocol_scope',
                title: 'Full-corpus baseline scope decision required',
                locator: 'main.tex:5',
                claim_or_issue: 'Requires PI scope approval or new experiment.',
                reviewer_challenge: 'Approve narrowed scope or run new experiment?',
                falsifiable_evidence: [
                  {
                    ref_kind: 'manuscript_line',
                    locator: 'main.tex:5',
                    summary: 'Quoted scope sentence.',
                    sha256: null,
                  },
                ],
                suggested_fix: 'Escalate to PI.',
                requires_human_scope_decision: true,
              },
            ]
          : [],
      checked_off_limits_ids: [],
    };
    return { status: 'succeeded', structured_output: out };
  });

  const app = buildApp({
    backgroundWorkEnabled: false,
    paperWorkspaceRepository: paperWorkspaceRepo,
    literatureRepository: literatureRepo,
    paperWritingArtifactRoot: artifactRoot,
    paperWritingRunnerRegistry: new HeterogeneousRunnerRegistry([mockedAdapter]),
  });

  try {
    // 1. Preflight
    const preflightRes = await app.inject({ method: 'GET', url: '/paper-writing/preflight' });
    assert.equal(preflightRes.statusCode, 200);
    assert.equal(preflightRes.json().ok, true);

    // 2. Live compile-upstream from backend PaperWorkspace + Literature repositories
    const upstreamRes = await app.inject({
      method: 'POST',
      url: '/paper-writing/projects/compile-upstream',
      payload: {
        project_id: 'upstream-live-proj',
        paper_workspace_id: 'ws_http_test',
        venue_id: 'sigir',
        workspace_root: upstreamPaperDir,
        manuscript_entry_tex: 'main.tex',
        write_bibtex_rel_path: 'compiled-references.bib',
      },
    });
    assert.equal(upstreamRes.statusCode, 201, upstreamRes.body);
    const upstreamBody = upstreamRes.json();
    assert.equal(upstreamBody.project.source_mode, 'my_researcher_upstream');
    assert.equal(upstreamBody.knowledge_bundle.literature_catalog.length, 1);
    assert.ok(upstreamBody.bibtex_written_path);

    // 3. Query compiled upstream knowledge via HTTP
    const queryRes = await app.inject({
      method: 'POST',
      url: '/paper-writing/projects/upstream-live-proj/knowledge/query',
      payload: { section: 'literature', query: 'Conformal' },
    });
    assert.equal(queryRes.statusCode, 200);
    assert.equal(queryRes.json().total_matches, 1);

    // 4. Local import + real deterministic gates + mocked autonomous convergence
    const importRes = await app.inject({
      method: 'POST',
      url: '/paper-writing/projects/import-local',
      payload: {
        project_id: 'local-conv-proj',
        venue_id: 'custom',
        workspace_root: localPaperDir,
        manuscript_entry_tex: 'main.tex',
        forbidden_identity_terms: ['secretauthor'],
      },
    });
    assert.equal(importRes.statusCode, 201, importRes.body);
    assert.equal(importRes.json().knowledge_bundle.literature_catalog.length, 1);

    const gatesRes = await app.inject({
      method: 'POST',
      url: '/paper-writing/projects/local-conv-proj/gates',
      payload: { render_pages: false },
    });
    assert.equal(gatesRes.statusCode, 200, gatesRes.body);
    assert.equal(gatesRes.json().all_gates_passed, true);

    const reviewRes = await app.inject({
      method: 'POST',
      url: '/paper-writing/projects/local-conv-proj/review',
      payload: { mode: 'mocked', review_only: true, render_pages: false },
    });
    assert.equal(reviewRes.statusCode, 200, reviewRes.body);
    assert.equal(reviewRes.json().final_status, 'converged');

    // Trace inspection endpoint works
    const traceRes = await app.inject({
      method: 'GET',
      url: '/paper-writing/projects/local-conv-proj/rounds/1/traces/code_table_auditor_mocked',
    });
    assert.equal(traceRes.statusCode, 200);
    assert.equal(traceRes.json().payload.role_slot, 'code_table_auditor');

    // 5. Escalation + explicit human PI resolution + submission package export
    const escImport = await app.inject({
      method: 'POST',
      url: '/paper-writing/projects/import-local',
      payload: {
        project_id: 'local-esc-proj',
        title: 'Escalation HTTP Paper',
        venue_id: 'custom',
        workspace_root: localPaperDir,
        manuscript_entry_tex: 'main.tex',
      },
    });
    assert.equal(escImport.statusCode, 201);

    const escReview = await app.inject({
      method: 'POST',
      url: '/paper-writing/projects/local-esc-proj/review',
      payload: { mode: 'mocked', review_only: true, render_pages: false },
    });
    assert.equal(escReview.statusCode, 200);
    assert.equal(escReview.json().final_status, 'escalated_to_human');
    assert.equal(escReview.json().escalation_packet.reason, 'human_scope_decision_required');

    const resolveRes = await app.inject({
      method: 'POST',
      url: '/paper-writing/projects/local-esc-proj/escalation/resolve',
      payload: {
        resolution_action: 'approve_judged_pool_scope',
        resolution_note: 'Scope claims strictly to judged candidate pools per Section 3.3.',
      },
    });
    assert.equal(resolveRes.statusCode, 200);
    assert.equal(resolveRes.json().escalation_state.resolution_action, 'approve_judged_pool_scope');

    // 6. Export verified submission package
    const exportRes = await app.inject({
      method: 'POST',
      url: '/paper-writing/projects/local-conv-proj/export-package',
    });
    assert.equal(exportRes.statusCode, 201, exportRes.body);
    const exportBody = exportRes.json();
    assert.match(exportBody.manifest.manifest_sha256, /^sha256:[a-f0-9]{64}$/);
    const manifestOnDisk = JSON.parse(await readFile(exportBody.files[0], 'utf8'));
    assert.equal(manifestOnDisk.project_id, 'local-conv-proj');
    assert.equal(manifestOnDisk.latest_decision, 'converged');

    // 7. Project listing & filter by paper_workspace_id
    const listFiltered = await app.inject({
      method: 'GET',
      url: '/paper-writing/projects?paper_workspace_id=ws_http_test',
    });
    assert.equal(listFiltered.statusCode, 200);
    assert.equal(listFiltered.json().items.length, 1);
    assert.equal(listFiltered.json().items[0].project.project_id, 'upstream-live-proj');
  } finally {
    await app.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});
