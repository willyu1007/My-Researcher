#!/usr/bin/env node
/**
 * Paper Writing & Heterogeneous Multi-Round Review Panel CLI (T-160 Phase 1).
 *
 * Self-re-executes under `apps/backend` `tsx` loader so it can consume backend
 * TypeScript services directly with zero build step (matching repo .mjs ESM convention).
 *
 * Usage (from repository root):
 *   node scripts/paper-writing-cli.mjs preflight
 *   node scripts/paper-writing-cli.mjs init --storage <dir> --project-id <id> --title <title> \
 *     --venue sigir --workspace <dir> --tex <rel-path.tex> [--proof-note <rel>] \
 *     [--supplement <rel>] [--forbidden a,b,c] [--repro-command <cmd>] [--max-rounds 4]
 *   node scripts/paper-writing-cli.mjs gates --storage <dir> --project-id <id> [--no-render]
 *   node scripts/paper-writing-cli.mjs review --storage <dir> --project-id <id> \
 *     [--mode live|mocked] [--review-only] [--max-rounds 4] [--no-render] [--timeout-ms 240000]
 *   node scripts/paper-writing-cli.mjs status --storage <dir> --project-id <id>
 */

import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(SCRIPT_PATH), '..');
const TS_CHILD_ENV_FLAG = 'PAPER_WRITING_CLI_TS_CHILD';
const CALLER_CWD_ENV = 'PAPER_WRITING_CLI_CALLER_CWD';

if (!process.env[TS_CHILD_ENV_FLAG]) {
  const result = spawnSync(
    process.execPath,
    ['--no-warnings', '--import', 'tsx', SCRIPT_PATH, ...process.argv.slice(2)],
    {
      cwd: path.join(REPO_ROOT, 'apps/backend'),
      stdio: 'inherit',
      env: {
        ...process.env,
        [TS_CHILD_ENV_FLAG]: '1',
        [CALLER_CWD_ENV]: process.cwd(),
      },
    },
  );
  process.exit(result.status ?? 1);
}

const callerCwd = process.env[CALLER_CWD_ENV] || REPO_ROOT;

function resolveFromCaller(inputPath) {
  return path.isAbsolute(inputPath) ? inputPath : path.resolve(callerCwd, inputPath);
}

function parseCliArgs(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i];
    if (!token || !token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = rest[i + 1];
    if (!next || next.startsWith('--')) {
      flags[key] = true;
    } else {
      flags[key] = next;
      i += 1;
    }
  }
  return { command, flags };
}

function requireFlag(flags, key) {
  const value = flags[key];
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Missing required flag: --${key}`);
  }
  return value.trim();
}

function printUsage() {
  console.log(
    [
      'Usage: node scripts/paper-writing-cli.mjs <command> [options]',
      '',
      'Commands:',
      '  preflight         Check local codex, claude, gemini CLIs and TeX Live / Poppler tools',
      '  init              Create a bare WritingProjectContext in file-backed storage',
      '  import-local      Import a local CS LaTeX directory into WritingProjectContext + KnowledgeBundle',
      '  compile-upstream  Compile a My-Researcher upstream snapshot JSON into WritingProjectContext + KnowledgeBundle',
      '  query-knowledge   Read-only on-demand lookup over a project CompiledWritingKnowledgeBundle',
      '  gates             Run deterministic LaTeX/Overfull/page-budget/double-blind/repro gates',
      '  review            Execute bounded multi-round heterogeneous review panel',
      '  status            Print project context, knowledge bundle summary, round history, and escalation status',
    ].join('\n'),
  );
}

async function run() {
  const { command, flags } = parseCliArgs(process.argv.slice(2));
  if (!command || command === '--help' || command === '-h' || flags.help) {
    printUsage();
    return;
  }

  const contracts = await import(
    pathToFileURL(
      path.join(REPO_ROOT, 'packages/shared/src/research-lifecycle/paper-writing-contracts.ts'),
    ).href
  );
  const paperWriting = await import(
    pathToFileURL(path.join(REPO_ROOT, 'apps/backend/src/services/paper-writing/index.ts')).href
  );

  if (command === 'preflight') {
    const registry = paperWriting.createDefaultHeterogeneousRunnerRegistry();
    const runnerReports = await registry.checkAllPreflight();
    const texTools = ['pdflatex', 'bibtex', 'pdfinfo', 'pdftotext', 'pdftoppm', 'python3'];
    const toolStatus = texTools.map((tool) => {
      const res = spawnSync('which', [tool], { encoding: 'utf8' });
      return {
        tool,
        available: res.status === 0,
        path: res.status === 0 ? res.stdout.trim() : null,
      };
    });
    console.log(
      JSON.stringify(
        {
          ok: runnerReports.some((r) => r.available) && toolStatus.every((t) => t.available),
          runners: runnerReports,
          deterministic_tools: toolStatus,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (command === 'init') {
    const storageRoot = resolveFromCaller(requireFlag(flags, 'storage'));
    const projectId = requireFlag(flags, 'project-id');
    const title = requireFlag(flags, 'title');
    const venueId = typeof flags.venue === 'string' ? flags.venue : 'sigir';
    const workspaceRoot = resolveFromCaller(requireFlag(flags, 'workspace'));
    const texRelPath = requireFlag(flags, 'tex');
    const preset = contracts.PAPER_WRITING_VENUE_PRESETS[venueId];
    if (!preset) {
      throw new Error(
        `Unknown --venue "${venueId}". Supported: ${contracts.PAPER_WRITING_VENUE_IDS.join(', ')}`,
      );
    }

    const forbiddenTerms =
      typeof flags.forbidden === 'string'
        ? flags.forbidden
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean)
        : [];
    const maxRounds =
      typeof flags['max-rounds'] === 'string'
        ? Number.parseInt(flags['max-rounds'], 10)
        : preset.default_max_rounds;

    const repo = new paperWriting.FilePaperWritingWorkspaceRepository(storageRoot);
    const context = {
      schema_version: contracts.PAPER_WRITING_PROJECT_CONTEXT_SCHEMA_VERSION,
      project_id: projectId,
      title,
      source_mode: 'local_import',
      venue_profile: preset,
      workspace_root: workspaceRoot,
      manuscript_entry_tex: texRelPath,
      proof_note_tex: typeof flags['proof-note'] === 'string' ? flags['proof-note'] : null,
      supplement_root: typeof flags.supplement === 'string' ? flags.supplement : null,
      claim_evidence_ledger: [],
      forbidden_identity_terms: forbiddenTerms,
      repro_command: typeof flags['repro-command'] === 'string' ? flags['repro-command'] : null,
      repro_timeout_ms: 120_000,
      max_rounds: maxRounds,
      created_at: new Date().toISOString(),
    };
    await repo.createProject(context);
    console.log(JSON.stringify({ ok: true, storage_root: storageRoot, project: context }, null, 2));
    return;
  }

  if (command === 'import-local') {
    const storageRoot = resolveFromCaller(requireFlag(flags, 'storage'));
    const projectId = requireFlag(flags, 'project-id');
    const workspaceRoot = resolveFromCaller(requireFlag(flags, 'workspace'));
    const texRelPath = requireFlag(flags, 'tex');
    const venueId = typeof flags.venue === 'string' ? flags.venue : 'sigir';
    const forbiddenTerms =
      typeof flags.forbidden === 'string'
        ? flags.forbidden
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean)
        : [];
    const maxRounds =
      typeof flags['max-rounds'] === 'string'
        ? Number.parseInt(flags['max-rounds'], 10)
        : undefined;

    const imported = await paperWriting.importLocalPaperDirectory({
      project_id: projectId,
      title: typeof flags.title === 'string' ? flags.title : undefined,
      venue_id: venueId,
      workspace_root: workspaceRoot,
      manuscript_entry_tex: texRelPath,
      proof_note_tex: typeof flags['proof-note'] === 'string' ? flags['proof-note'] : null,
      supplement_root: typeof flags.supplement === 'string' ? flags.supplement : null,
      forbidden_identity_terms: forbiddenTerms,
      repro_command: typeof flags['repro-command'] === 'string' ? flags['repro-command'] : null,
      max_rounds: maxRounds,
    });

    const repo = new paperWriting.FilePaperWritingWorkspaceRepository(storageRoot);
    await repo.createProject(imported.project_context);
    const bundleRef = await repo.saveKnowledgeBundle(imported.knowledge_bundle);
    console.log(
      JSON.stringify(
        {
          ok: true,
          project_id: imported.project_context.project_id,
          source_mode: imported.project_context.source_mode,
          title: imported.project_context.title,
          venue: imported.project_context.venue_profile.venue_id,
          knowledge_bundle_ref: bundleRef,
          bundle_hash: imported.knowledge_bundle.bundle_hash,
          literature_count: imported.knowledge_bundle.literature_catalog.length,
          excerpts_count: imported.knowledge_bundle.fulltext_excerpts.length,
          claims_count: imported.knowledge_bundle.admitted_claims.length,
          discovered_bib_files: imported.discovered_bib_files,
          discovered_supplement_artifacts: imported.discovered_supplement_artifacts,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (command === 'compile-upstream') {
    const storageRoot = resolveFromCaller(requireFlag(flags, 'storage'));
    const projectId = requireFlag(flags, 'project-id');
    const snapshotPath = resolveFromCaller(requireFlag(flags, 'snapshot'));
    const workspaceRoot = resolveFromCaller(requireFlag(flags, 'workspace'));
    const texRelPath = requireFlag(flags, 'tex');
    const venueId = typeof flags.venue === 'string' ? flags.venue : 'sigir';
    const forbiddenTerms =
      typeof flags.forbidden === 'string'
        ? flags.forbidden
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean)
        : [];
    const rawSnapshot = JSON.parse(await readFile(snapshotPath, 'utf8'));
    const compiler = new paperWriting.UpstreamKnowledgeCompilerService();
    const compiled = await compiler.compileFromSnapshot(rawSnapshot, {
      project_id: projectId,
      title: typeof flags.title === 'string' ? flags.title : undefined,
      venue_id: venueId,
      workspace_root: workspaceRoot,
      manuscript_entry_tex: texRelPath,
      proof_note_tex: typeof flags['proof-note'] === 'string' ? flags['proof-note'] : null,
      supplement_root: typeof flags.supplement === 'string' ? flags.supplement : null,
      forbidden_identity_terms: forbiddenTerms,
      repro_command: typeof flags['repro-command'] === 'string' ? flags['repro-command'] : null,
      write_bibtex_rel_path:
        typeof flags['write-bibtex'] === 'string' ? flags['write-bibtex'] : null,
    });

    const repo = new paperWriting.FilePaperWritingWorkspaceRepository(storageRoot);
    await repo.createProject(compiled.project_context);
    const bundleRef = await repo.saveKnowledgeBundle(compiled.knowledge_bundle);
    console.log(
      JSON.stringify(
        {
          ok: true,
          project_id: compiled.project_context.project_id,
          source_mode: compiled.project_context.source_mode,
          title: compiled.project_context.title,
          knowledge_bundle_ref: bundleRef,
          bundle_hash: compiled.knowledge_bundle.bundle_hash,
          bibtex_written_path: compiled.bibtex_written_path,
          claim_ceiling: compiled.knowledge_bundle.claim_ceiling,
          literature_count: compiled.knowledge_bundle.literature_catalog.length,
          claims_count: compiled.knowledge_bundle.admitted_claims.length,
          sealed_numeric_rows_count: compiled.knowledge_bundle.sealed_numeric_rows.length,
          risks_conflicts_count: compiled.knowledge_bundle.prior_risks_and_conflicts.length,
          negative_results_count: compiled.knowledge_bundle.negative_results_and_limitations.length,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (command === 'query-knowledge') {
    const storageRoot = resolveFromCaller(requireFlag(flags, 'storage'));
    const projectId = requireFlag(flags, 'project-id');
    const repo = new paperWriting.FilePaperWritingWorkspaceRepository(storageRoot);
    const bundle = await repo.loadKnowledgeBundle(projectId);
    if (!bundle) {
      throw new Error(`No compiled knowledge bundle found for project: ${projectId}`);
    }
    const result = paperWriting.queryKnowledgeBundle(bundle, {
      section: typeof flags.section === 'string' ? flags.section : 'all',
      query: typeof flags.query === 'string' ? flags.query : undefined,
      exact_id: typeof flags['exact-id'] === 'string' ? flags['exact-id'] : undefined,
      limit: typeof flags.limit === 'string' ? Number.parseInt(flags.limit, 10) : 10,
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === 'gates') {
    const storageRoot = resolveFromCaller(requireFlag(flags, 'storage'));
    const projectId = requireFlag(flags, 'project-id');
    const repo = new paperWriting.FilePaperWritingWorkspaceRepository(storageRoot);
    const project = await repo.loadProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }
    const artifactDir = path.join(storageRoot, projectId, 'manual-gate-check');
    const report = await paperWriting.runDeterministicSubmissionGates({
      workspaceRoot: project.workspace_root,
      manuscriptEntryTex: project.manuscript_entry_tex,
      venueProfile: project.venue_profile,
      artifactDir,
      forbiddenIdentityTerms: project.forbidden_identity_terms,
      supplementRoot: project.supplement_root,
      reproCommand: project.repro_command,
      reproTimeoutMs: project.repro_timeout_ms,
      renderPages: !flags['no-render'],
    });
    console.log(JSON.stringify(report, null, 2));
    if (!report.all_gates_passed) {
      process.exitCode = 2;
    }
    return;
  }

  if (command === 'review') {
    const storageRoot = resolveFromCaller(requireFlag(flags, 'storage'));
    const projectId = requireFlag(flags, 'project-id');
    const mode = typeof flags.mode === 'string' ? flags.mode : 'live';
    const reviewOnly = Boolean(flags['review-only']);
    const renderPages = !flags['no-render'];
    const timeoutMs =
      typeof flags['timeout-ms'] === 'string'
        ? Number.parseInt(flags['timeout-ms'], 10)
        : 240_000;
    const maxRoundsOverride =
      typeof flags['max-rounds'] === 'string'
        ? Number.parseInt(flags['max-rounds'], 10)
        : undefined;

    const repo = new paperWriting.FilePaperWritingWorkspaceRepository(storageRoot);
    let registry;
    let lineup;

    if (mode === 'mocked') {
      registry = paperWriting.createDefaultHeterogeneousRunnerRegistry({
        mockedHandler: async (input) => {
          if (input.role_slot === 'author_triage') {
            return {
              status: 'succeeded',
              structured_output: {
                round_index: 1,
                dispositions: [],
                delta_summary: 'No findings to triage in mocked dry run.',
                requires_manuscript_edit: false,
              },
            };
          }
          if (input.role_slot === 'manuscript_writer') {
            return {
              status: 'succeeded',
              structured_output: {
                round_index: 1,
                applied_finding_ids: [],
                modified_files: [],
                revision_summary: 'Mocked dry run — no edits applied.',
                notes_for_next_delta_review: [],
              },
            };
          }
          return {
            status: 'succeeded',
            structured_output: {
              reviewer_role: input.role_slot,
              runner_family: 'mocked',
              model_id: 'mocked-dry-run-v1',
              overall_verdict: 'weak_accept',
              summary: `Mocked ${input.role_slot} cold-read completed with zero blocking defects.`,
              findings: [],
              checked_off_limits_ids: [],
            },
          };
        },
      });
      lineup = paperWriting.createMockedPanelLineup();
    } else {
      registry = paperWriting.createDefaultHeterogeneousRunnerRegistry({
        codex: {
          defaultTimeoutMs: timeoutMs,
          ...(typeof flags['codex-model'] === 'string' ? { defaultModel: flags['codex-model'] } : {}),
        },
        claude: {
          defaultTimeoutMs: timeoutMs,
          ...(typeof flags['claude-model'] === 'string' ? { defaultModel: flags['claude-model'] } : {}),
        },
        gemini: {
          defaultTimeoutMs: timeoutMs,
          ...(typeof flags['gemini-model'] === 'string' ? { defaultModel: flags['gemini-model'] } : {}),
        },
      });
      lineup = paperWriting.createDefaultHeterogeneousPanelLineup();
      if (typeof flags['panel-roles'] === 'string') {
        const selected = new Set(
          flags['panel-roles']
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        );
        lineup = {
          ...lineup,
          panelists: lineup.panelists.filter((slot) => selected.has(slot.role_slot)),
          min_successful_panelists: Math.min(lineup.min_successful_panelists, selected.size),
        };
      }
    }

    const panelService = new paperWriting.MultiRoundReviewPanelService(registry, lineup);
    const orchestrator = new paperWriting.PaperWritingOrchestratorService({
      repository: repo,
      panelService,
    });
    const result = await orchestrator.runMultiRoundCycle(projectId, {
      reviewOnly,
      maxRoundsOverride,
      renderPages,
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === 'status') {
    const storageRoot = resolveFromCaller(requireFlag(flags, 'storage'));
    const projectId = requireFlag(flags, 'project-id');
    const repo = new paperWriting.FilePaperWritingWorkspaceRepository(storageRoot);
    const [project, knowledgeBundle, rounds, escalation] = await Promise.all([
      repo.loadProject(projectId),
      repo.loadKnowledgeBundle(projectId),
      repo.listRoundRecords(projectId),
      repo.loadEscalation(projectId),
    ]);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }
    console.log(
      JSON.stringify(
        {
          project_id: project.project_id,
          source_mode: project.source_mode,
          title: project.title,
          venue: project.venue_profile.venue_id,
          knowledge_bundle: knowledgeBundle
            ? {
                bundle_hash: knowledgeBundle.bundle_hash,
                claim_ceiling: knowledgeBundle.claim_ceiling,
                literature_count: knowledgeBundle.literature_catalog.length,
                excerpts_count: knowledgeBundle.fulltext_excerpts.length,
                claims_count: knowledgeBundle.admitted_claims.length,
                sealed_numeric_rows_count: knowledgeBundle.sealed_numeric_rows.length,
                risks_conflicts_count: knowledgeBundle.prior_risks_and_conflicts.length,
              }
            : null,
          rounds_count: rounds.length,
          rounds_summary: rounds.map((r) => ({
            round_index: r.round_index,
            decision: r.evaluation.decision,
            open_p0_p1_count: r.evaluation.open_p0_p1_count,
            off_limits_count: r.evaluation.next_off_limits_finding_ids.length,
            all_gates_passed: (r.post_edit_gate_report ?? r.pre_review_gate_report).all_gates_passed,
            loop_transcript_hash: r.evaluation.loop_transcript_hash,
          })),
          escalation,
        },
        null,
        2,
      ),
    );
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

run().catch((error) => {
  console.error(`[paper-writing-cli] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
