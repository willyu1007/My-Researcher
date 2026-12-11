/**
 * Fastify HTTP controller for the Paper Writing & Multi-Round Review Workbench (T-160 Phase 3A).
 *
 * Strictly consumes `PaperWritingWorkspaceRepository` and Phase 1–2 domain services
 * (never imports Prisma directly).
 */

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  PAPER_WRITING_VENUE_IDS,
  type PaperWritingReviewerRole,
  type PaperWritingVenueId,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';
import type { KnowledgeQuerySection } from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-knowledge-contracts';
import { sha256Prefixed } from '@paper-engineering-assistant/shared/research-lifecycle/research-debate-convergence-primitives';
import { AppError } from '../errors/app-error.js';
import {
  createDefaultHeterogeneousPanelLineup,
  createDefaultHeterogeneousRunnerRegistry,
  createMockedPanelLineup,
  importLocalPaperDirectory,
  MultiRoundReviewPanelService,
  PaperWritingOrchestratorService,
  queryKnowledgeBundle,
  runDeterministicSubmissionGates,
  UpstreamKnowledgeCompilationError,
  type DeterministicGateRunner,
  type HeterogeneousRunnerRegistry,
  type PaperWritingWorkspaceRepository,
  type UpstreamKnowledgeCompilerService,
  type UpstreamKnowledgeRawSnapshot,
} from '../services/paper-writing/index.js';
import { spawnSync } from 'node:child_process';

function mapCompilerError(error: unknown): never {
  if (error instanceof UpstreamKnowledgeCompilationError) {
    const status = error.code === 'UPSTREAM_WORKSPACE_NOT_FOUND' ? 404 : 409;
    throw new AppError(status, error.code, error.message);
  }
  throw error;
}

export interface PaperWritingControllerDependencies {
  repository: PaperWritingWorkspaceRepository;
  upstreamCompiler: UpstreamKnowledgeCompilerService;
  artifactRoot: string;
  runnerRegistry?: HeterogeneousRunnerRegistry;
  gateRunner?: DeterministicGateRunner;
}

export class PaperWritingController {
  private readonly repository: PaperWritingWorkspaceRepository;
  private readonly upstreamCompiler: UpstreamKnowledgeCompilerService;
  private readonly artifactRoot: string;
  private readonly runnerRegistry?: HeterogeneousRunnerRegistry;
  private readonly gateRunner: DeterministicGateRunner;

  constructor(deps: PaperWritingControllerDependencies) {
    this.repository = deps.repository;
    this.upstreamCompiler = deps.upstreamCompiler;
    this.artifactRoot = path.resolve(deps.artifactRoot);
    this.runnerRegistry = deps.runnerRegistry;
    this.gateRunner = deps.gateRunner ?? runDeterministicSubmissionGates;
  }

  preflight = async (_req: FastifyRequest, reply: FastifyReply) => {
    const registry = this.runnerRegistry ?? createDefaultHeterogeneousRunnerRegistry();
    const runners = await registry.checkAllPreflight();
    const texTools = ['pdflatex', 'bibtex', 'pdfinfo', 'pdftotext', 'pdftoppm', 'python3'];
    const deterministicTools = texTools.map((tool) => {
      const res = spawnSync('which', [tool], { encoding: 'utf8' });
      return {
        tool,
        available: res.status === 0,
        path: res.status === 0 ? res.stdout.trim() : null,
      };
    });
    return reply.send({
      ok: runners.some((r) => r.available) && deterministicTools.every((t) => t.available),
      runners,
      deterministic_tools: deterministicTools,
    });
  };

  listProjects = async (
    req: FastifyRequest<{ Querystring: { paper_workspace_id?: string } }>,
    reply: FastifyReply,
  ) => {
    const projects = await this.repository.listProjects(
      req.query.paper_workspace_id
        ? { paperWorkspaceId: req.query.paper_workspace_id }
        : undefined,
    );
    const items = await Promise.all(
      projects.map(async (project) => {
        const [bundle, rounds, escalationState] = await Promise.all([
          this.repository.loadKnowledgeBundle(project.project_id),
          this.repository.listRoundRecords(project.project_id),
          this.repository.loadEscalationState(project.project_id),
        ]);
        const latestRound = rounds[rounds.length - 1] ?? null;
        return {
          project,
          knowledge_summary: bundle
            ? {
                bundle_hash: bundle.bundle_hash,
                claim_ceiling: bundle.claim_ceiling,
                literature_count: bundle.literature_catalog.length,
                claims_count: bundle.admitted_claims.length,
                sealed_numeric_rows_count: bundle.sealed_numeric_rows.length,
                risks_conflicts_count: bundle.prior_risks_and_conflicts.length,
              }
            : null,
          rounds_count: rounds.length,
          latest_round_decision: latestRound?.evaluation.decision ?? null,
          latest_all_gates_passed: latestRound
            ? (latestRound.post_edit_gate_report ?? latestRound.pre_review_gate_report).all_gates_passed
            : null,
          escalation_status: !escalationState
            ? 'none'
            : escalationState.resolved_at
              ? 'resolved'
              : 'open',
        };
      }),
    );
    return reply.send({ items });
  };

  getProjectDetail = async (
    req: FastifyRequest<{ Params: { projectId: string } }>,
    reply: FastifyReply,
  ) => {
    const { projectId } = req.params;
    const project = await this.repository.loadProject(projectId);
    if (!project) {
      throw new AppError(404, 'PAPER_WRITING_PROJECT_NOT_FOUND', `Paper writing project not found: ${projectId}`);
    }
    const [knowledgeBundle, rounds, escalationState] = await Promise.all([
      this.repository.loadKnowledgeBundle(projectId),
      this.repository.listRoundRecords(projectId),
      this.repository.loadEscalationState(projectId),
    ]);
    return reply.send({
      project,
      knowledge_bundle: knowledgeBundle,
      rounds,
      escalation_state: escalationState,
    });
  };

  compileUpstream = async (
    req: FastifyRequest<{
      Body: {
        project_id: string;
        paper_workspace_id?: string;
        snapshot?: UpstreamKnowledgeRawSnapshot;
        title?: string;
        venue_id?: PaperWritingVenueId;
        workspace_root: string;
        manuscript_entry_tex: string;
        proof_note_tex?: string | null;
        supplement_root?: string | null;
        forbidden_identity_terms?: string[];
        repro_command?: string | null;
        max_rounds?: number;
        write_bibtex_rel_path?: string | null;
      };
    }>,
    reply: FastifyReply,
  ) => {
    const body = req.body;
    if (!body.paper_workspace_id && !body.snapshot) {
      throw new AppError(
        400,
        'PAPER_WRITING_UPSTREAM_SOURCE_REQUIRED',
        'Either paper_workspace_id or snapshot must be supplied.',
      );
    }

    let compiled;
    try {
      const compileOpts = {
        project_id: body.project_id,
        title: body.title,
        venue_id: body.venue_id ?? 'sigir',
        workspace_root: body.workspace_root,
        manuscript_entry_tex: body.manuscript_entry_tex,
        proof_note_tex: body.proof_note_tex ?? null,
        supplement_root: body.supplement_root ?? null,
        forbidden_identity_terms: body.forbidden_identity_terms ?? [],
        repro_command: body.repro_command ?? null,
        max_rounds: body.max_rounds,
        write_bibtex_rel_path: body.write_bibtex_rel_path ?? null,
      };
      compiled = body.paper_workspace_id
        ? await this.upstreamCompiler.compileFromWorkspace(body.paper_workspace_id, compileOpts)
        : await this.upstreamCompiler.compileFromSnapshot(body.snapshot!, compileOpts);
    } catch (error) {
      mapCompilerError(error);
    }

    await this.repository.createProject(compiled.project_context, {
      paperWorkspaceId: body.paper_workspace_id ?? compiled.knowledge_bundle.upstream_anchors.workspace_id,
    });
    await this.repository.saveKnowledgeBundle(compiled.knowledge_bundle);

    return reply.code(201).send({
      project: compiled.project_context,
      knowledge_bundle: compiled.knowledge_bundle,
      bibtex_written_path: compiled.bibtex_written_path,
    });
  };

  importLocal = async (
    req: FastifyRequest<{
      Body: {
        project_id: string;
        paper_workspace_id?: string | null;
        title?: string;
        venue_id?: PaperWritingVenueId;
        workspace_root: string;
        manuscript_entry_tex: string;
        proof_note_tex?: string | null;
        supplement_root?: string | null;
        forbidden_identity_terms?: string[];
        repro_command?: string | null;
        max_rounds?: number;
      };
    }>,
    reply: FastifyReply,
  ) => {
    const body = req.body;
    const venueId = body.venue_id ?? 'sigir';
    if (!PAPER_WRITING_VENUE_IDS.includes(venueId)) {
      throw new AppError(400, 'INVALID_VENUE_ID', `Unsupported venue_id: ${venueId}`);
    }

    let imported;
    try {
      imported = await importLocalPaperDirectory({
        project_id: body.project_id,
        title: body.title,
        venue_id: venueId,
        workspace_root: body.workspace_root,
        manuscript_entry_tex: body.manuscript_entry_tex,
        proof_note_tex: body.proof_note_tex ?? null,
        supplement_root: body.supplement_root ?? null,
        forbidden_identity_terms: body.forbidden_identity_terms ?? [],
        repro_command: body.repro_command ?? null,
        max_rounds: body.max_rounds,
      });
    } catch (error) {
      throw new AppError(
        400,
        'PAPER_WRITING_LOCAL_IMPORT_FAILED',
        `Local directory import failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    await this.repository.createProject(imported.project_context, {
      paperWorkspaceId: body.paper_workspace_id ?? null,
    });
    await this.repository.saveKnowledgeBundle(imported.knowledge_bundle);

    return reply.code(201).send({
      project: imported.project_context,
      knowledge_bundle: imported.knowledge_bundle,
      discovered_bib_files: imported.discovered_bib_files,
      discovered_supplement_artifacts: imported.discovered_supplement_artifacts,
    });
  };

  getKnowledgeBundle = async (
    req: FastifyRequest<{ Params: { projectId: string } }>,
    reply: FastifyReply,
  ) => {
    const bundle = await this.repository.loadKnowledgeBundle(req.params.projectId);
    if (!bundle) {
      throw new AppError(
        404,
        'PAPER_WRITING_KNOWLEDGE_BUNDLE_NOT_FOUND',
        `Knowledge bundle not found for project: ${req.params.projectId}`,
      );
    }
    return reply.send(bundle);
  };

  queryKnowledge = async (
    req: FastifyRequest<{
      Params: { projectId: string };
      Body: {
        section: KnowledgeQuerySection;
        query?: string;
        exact_id?: string;
        limit?: number;
      };
    }>,
    reply: FastifyReply,
  ) => {
    const bundle = await this.repository.loadKnowledgeBundle(req.params.projectId);
    if (!bundle) {
      throw new AppError(
        404,
        'PAPER_WRITING_KNOWLEDGE_BUNDLE_NOT_FOUND',
        `Knowledge bundle not found for project: ${req.params.projectId}`,
      );
    }
    const result = queryKnowledgeBundle(bundle, req.body);
    return reply.send(result);
  };

  runGates = async (
    req: FastifyRequest<{
      Params: { projectId: string };
      Body?: { render_pages?: boolean };
    }>,
    reply: FastifyReply,
  ) => {
    const project = await this.repository.loadProject(req.params.projectId);
    if (!project) {
      throw new AppError(
        404,
        'PAPER_WRITING_PROJECT_NOT_FOUND',
        `Paper writing project not found: ${req.params.projectId}`,
      );
    }
    const artifactDir = path.join(this.artifactRoot, project.project_id, 'manual-gate-check');
    const report = await this.gateRunner({
      workspaceRoot: project.workspace_root,
      manuscriptEntryTex: project.manuscript_entry_tex,
      venueProfile: project.venue_profile,
      artifactDir,
      forbiddenIdentityTerms: project.forbidden_identity_terms,
      supplementRoot: project.supplement_root,
      reproCommand: project.repro_command,
      reproTimeoutMs: project.repro_timeout_ms,
      renderPages: req.body?.render_pages ?? true,
    });
    return reply.send(report);
  };

  runReview = async (
    req: FastifyRequest<{
      Params: { projectId: string };
      Body?: {
        mode?: 'live' | 'mocked';
        review_only?: boolean;
        max_rounds?: number;
        render_pages?: boolean;
        panel_roles?: PaperWritingReviewerRole[];
        timeout_ms?: number;
      };
    }>,
    reply: FastifyReply,
  ) => {
    const project = await this.repository.loadProject(req.params.projectId);
    if (!project) {
      throw new AppError(
        404,
        'PAPER_WRITING_PROJECT_NOT_FOUND',
        `Paper writing project not found: ${req.params.projectId}`,
      );
    }

    const mode = req.body?.mode ?? 'live';
    const timeoutMs = req.body?.timeout_ms ?? 240_000;
    let registry: HeterogeneousRunnerRegistry;
    let lineup;

    if (mode === 'mocked') {
      if (this.runnerRegistry?.get('mocked')) {
        registry = this.runnerRegistry;
      } else {
        registry = createDefaultHeterogeneousRunnerRegistry({
          mockedHandler: async (input) => {
            if (input.role_slot === 'author_triage') {
              return {
                status: 'succeeded',
                structured_output: {
                  round_index: 1,
                  dispositions: [],
                  delta_summary: 'Mocked triage: zero blocking findings.',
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
                  revision_summary: 'Mocked revision: no edits needed.',
                  notes_for_next_delta_review: [],
                },
              };
            }
            return {
              status: 'succeeded',
              structured_output: {
                reviewer_role: input.role_slot,
                runner_family: 'mocked',
                model_id: 'mocked-api-v1',
                overall_verdict: 'weak_accept',
                summary: `Mocked ${input.role_slot} completed cleanly.`,
                findings: [],
                checked_off_limits_ids: [],
              },
            };
          },
        });
      }
      lineup = createMockedPanelLineup();
    } else {
      registry =
        this.runnerRegistry ??
        createDefaultHeterogeneousRunnerRegistry({
          codex: { defaultTimeoutMs: timeoutMs },
          claude: { defaultTimeoutMs: timeoutMs },
          gemini: { defaultTimeoutMs: timeoutMs },
        });
      lineup = createDefaultHeterogeneousPanelLineup();
    }

    if (req.body?.panel_roles && req.body.panel_roles.length > 0) {
      const selected = new Set<string>(req.body.panel_roles);
      lineup = {
        ...lineup,
        panelists: lineup.panelists.filter((slot) => selected.has(slot.role_slot)),
        min_successful_panelists: Math.min(lineup.min_successful_panelists, selected.size),
      };
    }

    const panelService = new MultiRoundReviewPanelService(registry, lineup);
    const orchestrator = new PaperWritingOrchestratorService({
      repository: this.repository,
      panelService,
      gateRunner: this.gateRunner,
    });

    const result = await orchestrator.runMultiRoundCycle(project.project_id, {
      reviewOnly: req.body?.review_only ?? false,
      maxRoundsOverride: req.body?.max_rounds,
      renderPages: req.body?.render_pages ?? true,
    });

    return reply.send(result);
  };

  listRounds = async (
    req: FastifyRequest<{ Params: { projectId: string } }>,
    reply: FastifyReply,
  ) => {
    const project = await this.repository.loadProject(req.params.projectId);
    if (!project) {
      throw new AppError(
        404,
        'PAPER_WRITING_PROJECT_NOT_FOUND',
        `Paper writing project not found: ${req.params.projectId}`,
      );
    }
    const rounds = await this.repository.listRoundRecords(req.params.projectId);
    return reply.send({ project_id: project.project_id, rounds });
  };

  getTraceArtifact = async (
    req: FastifyRequest<{
      Params: { projectId: string; roundIndex: string; artifactName: string };
    }>,
    reply: FastifyReply,
  ) => {
    const roundNum = Number.parseInt(req.params.roundIndex, 10);
    if (!Number.isInteger(roundNum) || roundNum < 1) {
      throw new AppError(400, 'INVALID_ROUND_INDEX', `Invalid roundIndex: ${req.params.roundIndex}`);
    }
    const trace = await this.repository.loadTraceArtifact(
      req.params.projectId,
      roundNum,
      req.params.artifactName,
    );
    if (trace === null) {
      throw new AppError(
        404,
        'PAPER_WRITING_TRACE_NOT_FOUND',
        `Trace artifact not found: ${req.params.projectId} r${roundNum} ${req.params.artifactName}`,
      );
    }
    return reply.send({
      project_id: req.params.projectId,
      round_index: roundNum,
      artifact_name: req.params.artifactName,
      payload: trace,
    });
  };

  getEscalation = async (
    req: FastifyRequest<{ Params: { projectId: string } }>,
    reply: FastifyReply,
  ) => {
    const escalationState = await this.repository.loadEscalationState(req.params.projectId);
    return reply.send({
      project_id: req.params.projectId,
      escalation_state: escalationState,
    });
  };

  resolveEscalation = async (
    req: FastifyRequest<{
      Params: { projectId: string };
      Body: { resolution_action: string; resolution_note: string };
    }>,
    reply: FastifyReply,
  ) => {
    const existing = await this.repository.loadEscalationState(req.params.projectId);
    if (!existing) {
      throw new AppError(
        404,
        'PAPER_WRITING_ESCALATION_NOT_FOUND',
        `No active escalation found for project: ${req.params.projectId}`,
      );
    }
    const updated = await this.repository.resolveEscalation(req.params.projectId, {
      resolution_action: req.body.resolution_action,
      resolution_note: req.body.resolution_note,
    });
    return reply.send({
      project_id: req.params.projectId,
      escalation_state: updated,
    });
  };

  exportSubmissionPackage = async (
    req: FastifyRequest<{ Params: { projectId: string } }>,
    reply: FastifyReply,
  ) => {
    const project = await this.repository.loadProject(req.params.projectId);
    if (!project) {
      throw new AppError(
        404,
        'PAPER_WRITING_PROJECT_NOT_FOUND',
        `Paper writing project not found: ${req.params.projectId}`,
      );
    }
    const [bundle, rounds, escalationState] = await Promise.all([
      this.repository.loadKnowledgeBundle(project.project_id),
      this.repository.listRoundRecords(project.project_id),
      this.repository.loadEscalationState(project.project_id),
    ]);

    const latestRound = rounds[rounds.length - 1] ?? null;
    const latestGate = latestRound
      ? latestRound.post_edit_gate_report ?? latestRound.pre_review_gate_report
      : null;

    const exportId = `export_${Date.now()}`;
    const exportDir = path.join(this.artifactRoot, project.project_id, 'exports', exportId);
    await mkdir(exportDir, { recursive: true });

    const manifestBody = {
      export_id: exportId,
      exported_at: new Date().toISOString(),
      project_id: project.project_id,
      title: project.title,
      venue_id: project.venue_profile.venue_id,
      source_mode: project.source_mode,
      manuscript_entry_tex: project.manuscript_entry_tex,
      proof_note_tex: project.proof_note_tex,
      supplement_root: project.supplement_root,
      knowledge_bundle_hash: bundle?.bundle_hash ?? null,
      upstream_anchors: bundle?.upstream_anchors ?? null,
      rounds_completed: rounds.length,
      latest_decision: latestRound?.evaluation.decision ?? null,
      latest_loop_transcript_hash: latestRound?.evaluation.loop_transcript_hash ?? null,
      latest_gate_certificate: latestGate
        ? {
            all_gates_passed: latestGate.all_gates_passed,
            compile_ok: latestGate.compile_ok,
            overfull_hbox_count: latestGate.overfull_hbox_count,
            body_page_count: latestGate.body_page_count,
            references_start_page: latestGate.references_start_page,
            page_budget_ok: latestGate.page_budget_ok,
            blind_hygiene_ok: latestGate.blind_hygiene_ok,
            repro_check_status: latestGate.repro_check_status,
            compiled_pdf_path: latestGate.compiled_pdf_path,
          }
        : null,
      escalation_resolved: escalationState ? Boolean(escalationState.resolved_at) : true,
      escalation_resolution_action: escalationState?.resolution_action ?? null,
    };

    const manifest = {
      ...manifestBody,
      manifest_sha256: sha256Prefixed(manifestBody),
    };

    const filesWritten: string[] = [];
    const manifestPath = path.join(exportDir, 'submission-manifest.json');
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    filesWritten.push(manifestPath);

    if (bundle?.compiled_bibtex.trim()) {
      const bibPath = path.join(exportDir, 'compiled-references.bib');
      await writeFile(bibPath, bundle.compiled_bibtex, 'utf8');
      filesWritten.push(bibPath);
    }

    return reply.code(201).send({
      export_id: exportId,
      export_dir: exportDir,
      files: filesWritten,
      manifest,
    });
  };
}
