import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  PaperWorkspaceAutonomyMode,
  PaperWorkspaceCommandClass,
  PaperWorkspaceOrchestratorTraceStep,
  PaperWorkspaceProposalKind,
  PaperWorkspaceProvider,
  PaperWorkspaceProjection,
  PaperWorkspaceRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type { TopicSelectionResearchContinuationEffectClass } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-research-checkpoint-contracts';
import {
  assertPathNotN7Protected,
  N7ProtectedAccessError,
  readUnprotectedFile,
  readUnprotectedFileWithIdentity,
} from '@paper-engineering-assistant/shared/research-lifecycle/n7-protected-access-guard';
import { AppError } from '../errors/app-error.js';
import { getActiveWriterLeaseManager } from '../repositories/prisma/writer-lease.js';
import { LlmConfigLoader, type LlmConfigReader } from './llm-config-loader.js';
import type {
  TopicSelectionCodexCliRunInput,
  TopicSelectionCodexCliRunOutcome,
} from './topic-selection-codex-cli-runner-service.js';

export interface CodexWorkspaceCliRunner {
  run(input: TopicSelectionCodexCliRunInput): Promise<TopicSelectionCodexCliRunOutcome>;
}

/**
 * Narrow whitelist of non-human Broker actions allowed to be proposed or invoked by an operator.
 * Human authority endpoints (recordDecision, N2/N5 human submit, promotion-decisions,
 * loopback-budget-raises) are architecturally excluded.
 */
export const BROKER_ALLOWED_ACTION_SCOPES = [
  'topic_selection.advance_single_step',
  'topic_selection.preview_delegated_promotion_candidate',
  'workspace.write_file',
] as const;

export type BrokerAllowedActionScope = (typeof BROKER_ALLOWED_ACTION_SCOPES)[number];

/**
 * Forbidden keys that interactive operator agents may NEVER supply or smuggle into
 * topic-selection workflow advance requests.
 */
const FORBIDDEN_ADVANCE_PAYLOAD_KEYS = new Set([
  'bootstrap_request',
  'refinement_payload',
  'draft_payload',
  'support_payloads',
  'role_outputs',
  'loopback_budget_per_node',
  'run_mode',
  'created_by',
]);

/**
 * Validates and sanitizes an interactive Broker v1b advance payload.
 * Enforces max_steps = 1 and rejects any smuggled human/bootstrap/refinement/draft keys.
 */
export function validateBrokerAdvanceRequest(rawPayload: unknown): {
  workflow_run_id: string;
  expected_target_node_id: string;
  expected_source_hash: string;
  max_steps: 1;
  retry_node_id?: string;
  execution_spec?: { execution_mode: 'codex_cli'; model_option_id: string | null };
} {
  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    throw new AppError(400, 'INVALID_PAYLOAD', 'Broker advance request must be a JSON object.');
  }
  const obj = rawPayload as Record<string, unknown>;

  const scanForbidden = (node: unknown, pathLabel: string): void => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach((item, idx) => scanForbidden(item, `${pathLabel}[${idx}]`));
      return;
    }
    for (const [key, val] of Object.entries(node as Record<string, unknown>)) {
      if (FORBIDDEN_ADVANCE_PAYLOAD_KEYS.has(key)) {
        throw new AppError(
          403,
          'FORBIDDEN',
          `Operator Broker forbids caller-supplied field "${pathLabel ? `${pathLabel}.` : ''}${key}".`,
          { forbidden_field: key },
        );
      }
      scanForbidden(val, pathLabel ? `${pathLabel}.${key}` : key);
    }
  };
  scanForbidden(obj, '');

  const allowedTopKeys = new Set([
    'workflow_run_id',
    'expected_target_node_id',
    'expected_source_hash',
    'max_steps',
    'retry_node_id',
    'execution_spec',
  ]);
  for (const key of Object.keys(obj)) {
    if (!allowedTopKeys.has(key)) {
      throw new AppError(
        400,
        'INVALID_PAYLOAD',
        `Unknown Broker advance field "${key}" rejected by narrow whitelist.`,
      );
    }
  }

  const workflowRunId = typeof obj.workflow_run_id === 'string' ? obj.workflow_run_id.trim() : '';
  const targetNodeId =
    typeof obj.expected_target_node_id === 'string' ? obj.expected_target_node_id.trim() : '';
  const sourceHash =
    typeof obj.expected_source_hash === 'string' ? obj.expected_source_hash.trim() : '';

  if (!workflowRunId || !targetNodeId || !sourceHash) {
    throw new AppError(
      400,
      'INVALID_PAYLOAD',
      'Broker advance requires non-empty workflow_run_id, expected_target_node_id, and expected_source_hash.',
    );
  }

  if (obj.max_steps !== undefined && obj.max_steps !== 1) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Operator Broker strictly enforces max_steps: 1 per turn.',
    );
  }

  let retryNodeId: string | undefined;
  if (obj.retry_node_id !== undefined && obj.retry_node_id !== null) {
    if (typeof obj.retry_node_id !== 'string' || obj.retry_node_id.trim().length === 0) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'retry_node_id must be a non-empty string.');
    }
    retryNodeId = obj.retry_node_id.trim();
  }

  let executionSpec: { execution_mode: 'codex_cli'; model_option_id: string | null } | undefined;
  if (obj.execution_spec !== undefined) {
    if (
      !obj.execution_spec
      || typeof obj.execution_spec !== 'object'
      || Array.isArray(obj.execution_spec)
    ) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'execution_spec must be an object.');
    }
    const specObj = obj.execution_spec as Record<string, unknown>;
    if (specObj.execution_mode !== 'codex_cli') {
      throw new AppError(400, 'INVALID_PAYLOAD', 'Only execution_mode="codex_cli" is permitted.');
    }
    executionSpec = {
      execution_mode: 'codex_cli',
      model_option_id:
        typeof specObj.model_option_id === 'string' ? specObj.model_option_id : null,
    };
  }

  return {
    workflow_run_id: workflowRunId,
    expected_target_node_id: targetNodeId,
    expected_source_hash: sourceHash,
    max_steps: 1,
    ...(retryNodeId ? { retry_node_id: retryNodeId } : {}),
    ...(executionSpec ? { execution_spec: executionSpec } : {}),
  };
}

export interface OperatorProposedAction {
  proposal_kind: PaperWorkspaceProposalKind;
  command_class: PaperWorkspaceCommandClass;
  target_action_scope: BrokerAllowedActionScope;
  source_hash: string;
  preview_hash?: string | null;
  payload: Record<string, unknown>;
}

export interface ResolvedWorkflowAdvanceTarget {
  workflow_run_id: string;
  expected_target_node_id: string;
  expected_source_hash: string;
  retry_node_id?: string;
  execution_spec?: { execution_mode: 'codex_cli'; model_option_id: string | null };
  requested_effects?: TopicSelectionResearchContinuationEffectClass[];
  summary_hint?: string;
}

export interface AuthorizedRoutineChainResult {
  executed_steps: Array<{ target_node_id: string; summary: string; receipt: Record<string, unknown> }>;
  next_confirmation_target: ResolvedWorkflowAdvanceTarget | null;
  stopped_reason: string;
}

export interface OperatorConversationTurnMessage {
  role: 'user' | 'assistant' | 'system';
  content_markdown: string;
}

export interface OperatorTurnInput {
  run_id: string;
  workspace: PaperWorkspaceRecord;
  thread_id: string;
  user_message: string;
  conversation_history?: OperatorConversationTurnMessage[];
  autonomy_mode: PaperWorkspaceAutonomyMode;
  projection: PaperWorkspaceProjection;
  signal: AbortSignal;
  emitTrace: (step: PaperWorkspaceOrchestratorTraceStep) => Promise<void>;
  emitTextDelta: (delta: string) => Promise<void>;
  proposeAction: (proposal: OperatorProposedAction) => Promise<string>;
  resolveWorkflowAdvanceTarget?: (
    requestedRunId: string | null,
  ) => Promise<ResolvedWorkflowAdvanceTarget | null>;
  executeAuthorizedRoutineChain?: (
    requestedRunId: string | null,
  ) => Promise<AuthorizedRoutineChainResult>;
}

export interface OperatorTurnResult {
  assistant_markdown: string;
  provider_thread_id: string | null;
  provider_turn_id: string | null;
  pending_proposal_id: string | null;
  waiting_human: boolean;
}

export interface OperatorProviderAdapter {
  readonly provider: PaperWorkspaceProvider;
  runTurn(input: OperatorTurnInput): Promise<OperatorTurnResult>;
  interruptTurn(runId: string): Promise<void>;
}

const CODEX_OPERATOR_TURN_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['assistant_markdown', 'proposed_action'],
  properties: {
    assistant_markdown: { type: 'string', minLength: 1 },
    proposed_action: {
      type: 'object',
      additionalProperties: false,
      required: [
        'kind',
        'summary',
        'rel_path',
        'content',
        'workflow_run_id',
        'retry_node_id',
        'read_scope',
      ],
      properties: {
        kind: {
          type: 'string',
          enum: ['none', 'workspace_write', 'workflow_advance', 'read_context'],
        },
        summary: { type: 'string' },
        rel_path: { type: ['string', 'null'] },
        content: { type: ['string', 'null'] },
        workflow_run_id: { type: ['string', 'null'] },
        retry_node_id: { type: ['string', 'null'] },
        read_scope: { type: ['string', 'null'], enum: ['paper_workspace', 'product_repo', null] },
      },
    },
  },
};

interface CodexOperatorTurnOutput {
  assistant_markdown: string;
  proposed_action: {
    kind: 'none' | 'workspace_write' | 'workflow_advance' | 'read_context';
    summary: string;
    rel_path: string | null;
    content: string | null;
    workflow_run_id: string | null;
    retry_node_id: string | null;
    read_scope?: 'paper_workspace' | 'product_repo' | null;
  };
}

const GUARDED_CONTEXT_MAX_BYTES = 24 * 1024;
const GUARDED_WORKSPACE_LIST_LIMIT = 40;
const GUARDED_CONTEXT_MAX_ROUNDS = 3;
// R10-P1-3: Exclude secret stores, environment directories, runtime state, and credential files
// across both paper_workspace and product_repo scopes, and restrict product_repo reads to an
// explicit allowlist of approved source and documentation paths.
const FORBIDDEN_CONTEXT_SEGMENTS = new Set([
  '.git',
  'node_modules',
  'runtime',
  '.renderer-snapshots',
  'env',
  '.secrets-store',
  '.secrets',
  'secrets',
  '.aws',
  '.ssh',
  '.gnupg',
  '.codex',
]);
const FORBIDDEN_CONTEXT_FILE_PATTERNS = [
  /^\.env(?:\..+)?$/i,
  /^desktop-privileged\..+\.token$/i,
  /^\..+\.identities\.json$/i,
  /^path-reservations\.(?:json|lock)$/i,
  /\.(?:pem|key|p12|pfx|jks|secret|secrets)$/i,
  /^(?:\.npmrc|\.netrc|\.pypirc|id_rsa(?:\..+)?|id_ed25519(?:\..+)?|credentials(?:\..+)?|secrets(?:\..+)?)$/i,
];
const ALLOWED_PRODUCT_REPO_ROOT_DIRS = new Set([
  'apps',
  'packages',
  'docs',
  'ui',
  'prisma',
  'dev-docs',
]);
const ALLOWED_PRODUCT_REPO_ROOT_FILES = new Set([
  'AGENTS.md',
  'README.md',
  'package.json',
]);

const CASE_INSENSITIVE_FS = process.platform === 'darwin' || process.platform === 'win32';
const FORBIDDEN_CONTEXT_SEGMENTS_LOWER = new Set(
  Array.from(FORBIDDEN_CONTEXT_SEGMENTS, (seg) => seg.toLowerCase()),
);
const ALLOWED_PRODUCT_REPO_ROOT_DIRS_LOWER = new Set(
  Array.from(ALLOWED_PRODUCT_REPO_ROOT_DIRS, (dir) => dir.toLowerCase()),
);
const ALLOWED_PRODUCT_REPO_ROOT_FILES_LOWER = new Set(
  Array.from(ALLOWED_PRODUCT_REPO_ROOT_FILES, (file) => file.toLowerCase()),
);

function isForbiddenContextRelPath(relPath: string): boolean {
  const segments = relPath.split('/').filter(Boolean);
  if (segments.length === 0) return true;
  for (const seg of segments) {
    const lower = seg.toLowerCase();
    if (
      seg === '.'
      || seg === '..'
      || FORBIDDEN_CONTEXT_SEGMENTS.has(seg)
      || FORBIDDEN_CONTEXT_SEGMENTS_LOWER.has(lower)
      || lower.includes('secret')
    ) {
      return true;
    }
  }
  const base = segments[segments.length - 1]!;
  return FORBIDDEN_CONTEXT_FILE_PATTERNS.some((re) => re.test(base));
}

function isAllowedProductRepoRelPath(relPath: string): boolean {
  const segments = relPath.split('/').filter(Boolean);
  if (segments.length === 0) return false;
  if (segments.length === 1) {
    const first = segments[0]!;
    return CASE_INSENSITIVE_FS
      ? ALLOWED_PRODUCT_REPO_ROOT_FILES_LOWER.has(first.toLowerCase())
      : ALLOWED_PRODUCT_REPO_ROOT_FILES.has(first);
  }
  const first = segments[0]!;
  return CASE_INSENSITIVE_FS
    ? ALLOWED_PRODUCT_REPO_ROOT_DIRS_LOWER.has(first.toLowerCase())
    : ALLOWED_PRODUCT_REPO_ROOT_DIRS.has(first);
}

async function listGuardedWorkspaceFiles(workspaceDir: string): Promise<string[]> {
  const results: string[] = [];
  const rootAbs = path.resolve(workspaceDir);
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 3 || results.length >= GUARDED_WORKSPACE_LIST_LIMIT) return;
    let entries: import('node:fs').Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= GUARDED_WORKSPACE_LIST_LIMIT) break;
      if (entry.isSymbolicLink()) continue;
      if (entry.name.startsWith('.') || FORBIDDEN_CONTEXT_SEGMENTS.has(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      const rel = path.relative(rootAbs, abs).split(path.sep).join('/');
      if (isForbiddenContextRelPath(rel)) continue;
      if (entry.isDirectory()) {
        await walk(abs, depth + 1);
      } else if (entry.isFile()) {
        try {
          await assertPathNotN7Protected(abs);
          results.push(rel);
        } catch {
          // Never reveal N7 protected entries in operator listings
        }
      }
    }
  };
  await walk(rootAbs, 0);
  return results.sort();
}

export async function readGuardedOperatorContextFile(
  scope: 'paper_workspace' | 'product_repo',
  rawRelPath: string,
  roots: { workspaceDir: string; productRepoRoot: string },
): Promise<{ ok: true; scope: 'paper_workspace' | 'product_repo'; rel_path: string; content: string; truncated: boolean } | { ok: false; reason: string }> {
  const normalized = path.posix.normalize(rawRelPath.replace(/\\/g, '/')).replace(/^\/+/, '');
  if (
    !normalized
    || normalized.startsWith('..')
    || path.isAbsolute(rawRelPath)
    || isForbiddenContextRelPath(normalized)
    || (scope === 'product_repo' && !isAllowedProductRepoRelPath(normalized))
  ) {
    return { ok: false, reason: `Path "${rawRelPath}" is outside the allowed read-only scope.` };
  }
  const baseRoot = path.resolve(scope === 'paper_workspace' ? roots.workspaceDir : roots.productRepoRoot);
  const absPath = path.resolve(baseRoot, normalized);
  const relCheck = path.relative(baseRoot, absPath);
  if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
    return { ok: false, reason: `Path "${rawRelPath}" escapes root boundary.` };
  }
  try {
    // Reject symlink parent directories before guarded open AND re-apply context access rules
    // against the canonical relative path so in-root directory aliases cannot reach excluded subtrees.
    const realRoot = await fs.realpath(baseRoot).catch(() => baseRoot);
    const realParent = await fs.realpath(path.dirname(absPath));
    const parentRel = path.relative(realRoot, realParent);
    if (parentRel.startsWith('..') || path.isAbsolute(parentRel)) {
      return { ok: false, reason: `Path "${rawRelPath}" traverses symlink outside root boundary.` };
    }
    const canonicalRelBeforeOpen = path
      .relative(realRoot, path.join(realParent, path.basename(absPath)))
      .split(path.sep)
      .join('/');
    if (
      !canonicalRelBeforeOpen
      || canonicalRelBeforeOpen.startsWith('..')
      || isForbiddenContextRelPath(canonicalRelBeforeOpen)
      || (scope === 'product_repo' && !isAllowedProductRepoRelPath(canonicalRelBeforeOpen))
    ) {
      return {
        ok: false,
        reason: `Canonical path "${canonicalRelBeforeOpen}" is outside the allowed read-only scope.`,
      };
    }
    // R33-P2-3: Bound guarded disk I/O and allocation under the shared lock directly at the
    // handle level rather than buffering unbounded files before truncating to 24 KiB.
    const readResult = await readUnprotectedFileWithIdentity(absPath, {
      maxBytes: GUARDED_CONTEXT_MAX_BYTES,
    });
    const canonicalRelAfterOpen = path
      .relative(realRoot, readResult.canonicalPath)
      .split(path.sep)
      .join('/');
    if (
      !canonicalRelAfterOpen
      || canonicalRelAfterOpen.startsWith('..')
      || path.isAbsolute(canonicalRelAfterOpen)
      || isForbiddenContextRelPath(canonicalRelAfterOpen)
      || (scope === 'product_repo' && !isAllowedProductRepoRelPath(canonicalRelAfterOpen))
    ) {
      return {
        ok: false,
        reason: `Canonical path "${canonicalRelAfterOpen}" is outside the allowed read-only scope.`,
      };
    }
    const truncated =
      readResult.size > GUARDED_CONTEXT_MAX_BYTES
      || readResult.content.byteLength > GUARDED_CONTEXT_MAX_BYTES;
    const text = readResult.content.subarray(0, GUARDED_CONTEXT_MAX_BYTES).toString('utf8');
    return { ok: true, scope, rel_path: canonicalRelAfterOpen, content: text, truncated };
  } catch (err) {
    if (err instanceof N7ProtectedAccessError) {
      return { ok: false, reason: `Access denied by N7 guard (${err.code}).` };
    }
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

function extractReferencedPathsFromMessage(message: string): string[] {
  const matches = message.match(/(?:^|[\s`"'（(])([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*\.(?:md|txt|json|ts|tsx|mjs|yaml|yml|prisma|css))(?=$|[\s`"'）),，。！？])/g);
  if (!matches) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of matches) {
    const cleaned = m.trim().replace(/^[`"'（(]+|[`"'）),，。！？]+$/g, '');
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      out.push(cleaned);
      if (out.length >= 2) break;
    }
  }
  return out;
}

export interface CodexWorkspaceOperatorAdapterOptions {
  codexCliRunner?: CodexWorkspaceCliRunner | null;
  llmConfig?: LlmConfigReader;
  productRepoRoot?: string;
  /** R14-P1-3: Live writer-lease verifier checked right before dispatching Codex `turn/start`. */
  verifyWriterLease?: () => Promise<void>;
}

/**
 * Real Codex operator adapter backed by `TopicSelectionCodexCliRunnerService` (codex app-server).
 * - Loads shipped static operator instructions from `.ai/llm/paper-workspace-operator` via LlmConfigLoader.
 * - Never fabricates template responses or synthetic `codex_thread_*` / `codex_turn_*` IDs when
 *   Codex CLI is not configured — fails closed with 503 CODEX_OPERATOR_NOT_CONFIGURED.
 * - Passes bounded conversation history from the selected workspace thread so follow-up turns
 *   maintain continuity, and forwards AbortSignal to cancel the live App Server turn.
 * - Respects `discuss_only` (zero proposals/writes), active human gates (stops cleanly without
 *   fabricating human approvals), and binds `workflow_advance` proposals to server-resolved domain state.
 */
export class CodexWorkspaceOperatorAdapter implements OperatorProviderAdapter {
  readonly provider: PaperWorkspaceProvider = 'codex';
  private readonly activeAbortControllers = new Map<string, AbortController>();
  private readonly codexCliRunner: CodexWorkspaceCliRunner | null;
  private readonly llmConfig: LlmConfigReader;
  private readonly productRepoRoot: string;
  private readonly verifyWriterLease: () => Promise<void>;

  constructor(options: CodexWorkspaceOperatorAdapterOptions = {}) {
    this.codexCliRunner = options.codexCliRunner ?? null;
    this.llmConfig = options.llmConfig ?? new LlmConfigLoader();
    this.productRepoRoot = path.resolve(options.productRepoRoot ?? process.cwd());
    this.verifyWriterLease =
      options.verifyWriterLease
      ?? (() => getActiveWriterLeaseManager()?.verifyHeldOrThrow() ?? Promise.resolve());
  }

  private buildOperatorPrompt(
    input: OperatorTurnInput,
    workspaceFiles: string[],
    groundedExcerpts: Array<{ scope: 'paper_workspace' | 'product_repo'; rel_path: string; content: string; truncated?: boolean }>,
  ): string {
    const systemPrompt = this.llmConfig
      .getPrompt('topic-selection', 'paper-workspace-operator-turn')
      .system.trim();
    const gate = input.projection.active_gate;
    const history = input.conversation_history ?? [];
    const historyLines =
      history.length > 0
        ? [
            '',
            'Recent conversation history (oldest to newest):',
            ...history.map((m) => `[${m.role}]: ${m.content_markdown}`),
          ]
        : [];
    const workspaceFileSection = [
      '',
      'Guarded read-only contexts available via proposed_action.kind="read_context":',
      `1. paper_workspace files (${workspaceFiles.length}): ${workspaceFiles.length > 0 ? workspaceFiles.join(', ') : '(empty)'}`,
      '2. product_repo key authority docs: AGENTS.md, docs/context/INDEX.md, docs/context/ui/current-state-alignment.md',
    ];
    const excerptLines =
      groundedExcerpts.length > 0
        ? [
            '',
            'Grounded read-only file excerpts (loaded via N7-guarded broker):',
            ...groundedExcerpts.flatMap((ex) => [
              `--- [${ex.scope}] ${ex.rel_path}${ex.truncated ? ' (truncated)' : ''} ---`,
              ex.content,
            ]),
          ]
        : [];
    return [
      systemPrompt,
      '',
      'Paper context:',
      `Paper title: ${input.workspace.display_title}`,
      `Workspace dir: ${input.workspace.workspace_dir}`,
      `Autonomy mode: ${input.autonomy_mode}`,
      `Current stage: ${input.projection.current_stage_label} (${input.projection.completed_leaf_count}/${input.projection.total_leaf_count})`,
      `Active human gate: ${gate.gate_kind} (${gate.label}) — ${gate.summary}`,
      `Active workflow_run_id: ${gate.workflow_run_id ?? input.workspace.adopted_waiting_workflow_run_id ?? 'none'}`,
      ...workspaceFileSection,
      ...excerptLines,
      ...historyLines,
      '',
      `Current user message: ${input.user_message.trim()}`,
    ].join('\n');
  }

  async runTurn(input: OperatorTurnInput): Promise<OperatorTurnResult> {
    const localAbort = new AbortController();
    this.activeAbortControllers.set(input.run_id, localAbort);
    const onParentAbort = () => localAbort.abort(input.signal.reason);
    // R6-P1-5: If parent signal aborted BEFORE adapter entry (while broker was loading projection/history),
    // addEventListener will NOT replay the abort event — abort locally and fail closed immediately!
    if (input.signal.aborted) {
      localAbort.abort(input.signal.reason);
      this.activeAbortControllers.delete(input.run_id);
      throw new AppError(409, 'CONCURRENT_ADVANCE', 'Operator turn was interrupted.');
    }
    input.signal.addEventListener('abort', onParentAbort, { once: true });

    try {
      const now = () => new Date().toISOString();
      await input.emitTrace({
        id: `trace_${crypto.randomUUID().slice(0, 8)}`,
        label: '读取当前论文权威进度与停顿边界',
        status: 'completed',
        detail: `${input.projection.completed_leaf_count}/${input.projection.total_leaf_count} 项已完成`,
        recorded_at: now(),
      });

      if (localAbort.signal.aborted) {
        throw new AppError(409, 'CONCURRENT_ADVANCE', 'Operator turn was interrupted.');
      }

      if (!this.codexCliRunner) {
        throw new AppError(
          503,
          'CODEX_OPERATOR_NOT_CONFIGURED',
          'Codex CLI operator is not configured (set TOPIC_SELECTION_CODEX_HOME and TOPIC_SELECTION_CODEX_MODEL).',
        );
      }

      const contextRoots = {
        workspaceDir: input.workspace.workspace_dir,
        productRepoRoot: this.productRepoRoot,
      };
      const workspaceFiles = await listGuardedWorkspaceFiles(input.workspace.workspace_dir);
      const groundedExcerpts: Array<{
        scope: 'paper_workspace' | 'product_repo';
        rel_path: string;
        content: string;
        truncated?: boolean;
      }> = [];
      const loadedKeys = new Set<string>();

      // Proactively preload explicitly referenced paths from either workspace or product repo
      for (const candidateRel of extractReferencedPathsFromMessage(input.user_message)) {
        const wsTry = await readGuardedOperatorContextFile('paper_workspace', candidateRel, contextRoots);
        if (wsTry.ok) {
          loadedKeys.add(`paper_workspace:${wsTry.rel_path}`);
          groundedExcerpts.push(wsTry);
          await input.emitTrace({
            id: `trace_${crypto.randomUUID().slice(0, 8)}`,
            label: `已读取工作区文件：${wsTry.rel_path}`,
            status: 'completed',
            detail: 'paper_workspace',
            recorded_at: now(),
          });
          continue;
        }
        const repoTry = await readGuardedOperatorContextFile('product_repo', candidateRel, contextRoots);
        if (repoTry.ok) {
          loadedKeys.add(`product_repo:${repoTry.rel_path}`);
          groundedExcerpts.push(repoTry);
          await input.emitTrace({
            id: `trace_${crypto.randomUUID().slice(0, 8)}`,
            label: `已读取仓库文件：${repoTry.rel_path}`,
            status: 'completed',
            detail: 'product_repo',
            recorded_at: now(),
          });
        }
      }

      let outcome: TopicSelectionCodexCliRunOutcome | null = null;
      let parsed: CodexOperatorTurnOutput | null = null;

      for (let round = 0; round <= GUARDED_CONTEXT_MAX_ROUNDS; round += 1) {
        if (localAbort.signal.aborted || input.signal.aborted) {
          throw new AppError(409, 'CONCURRENT_ADVANCE', 'Operator turn was interrupted.');
        }
        await input.emitTrace({
          id: `trace_${crypto.randomUUID().slice(0, 8)}`,
          label: round === 0 ? '调用 Codex 会话引擎' : `基于已读上下文继续推理（第 ${round + 1} 轮）`,
          status: 'running',
          detail: `模式：${input.autonomy_mode}`,
          recorded_at: now(),
        });

        // R14-P1-3: Re-verify single-writer lease immediately before Codex dispatch and again
        // inside the app-server client right before writing JSON-RPC `turn/start`.
        await this.verifyWriterLease();
        outcome = await this.codexCliRunner.run({
          prompt: this.buildOperatorPrompt(input, workspaceFiles, groundedExcerpts),
          output_schema: CODEX_OPERATOR_TURN_OUTPUT_SCHEMA,
          invocation_attempt_id: round === 0 ? input.run_id : `${input.run_id}_ctx_${round}`,
          reasoning_tier: 'standard',
          signal: localAbort.signal,
          before_turn_start: () => this.verifyWriterLease(),
        });

        if (localAbort.signal.aborted) {
          throw new AppError(409, 'CONCURRENT_ADVANCE', 'Operator turn was interrupted.');
        }

        if (outcome.status !== 'succeeded') {
          throw new AppError(
            502,
            'CODEX_OPERATOR_TURN_FAILED',
            `Codex operator turn failed (${outcome.error_code}): ${outcome.message}`,
            {
              error_code: outcome.error_code,
              provider_thread_id: outcome.thread_id,
            },
          );
        }

        let currentParsed: CodexOperatorTurnOutput;
        try {
          currentParsed = JSON.parse(outcome.final_message) as CodexOperatorTurnOutput;
        } catch (err) {
          throw new AppError(
            502,
            'CODEX_OPERATOR_UNPARSABLE_OUTPUT',
            `Codex operator returned non-JSON structured output: ${(err as Error).message}`,
          );
        }

        if (
          !currentParsed
          || typeof currentParsed.assistant_markdown !== 'string'
          || !currentParsed.assistant_markdown.trim()
          || !currentParsed.proposed_action
        ) {
          throw new AppError(
            502,
            'CODEX_OPERATOR_UNPARSABLE_OUTPUT',
            'Codex operator output missed required assistant_markdown or proposed_action fields.',
          );
        }

        parsed = currentParsed;

        // Bounded broker read loop for paper_workspace and product_repo contexts
        if (
          currentParsed.proposed_action.kind === 'read_context'
          && round < GUARDED_CONTEXT_MAX_ROUNDS
          && currentParsed.proposed_action.rel_path
        ) {
          const scope: 'paper_workspace' | 'product_repo' =
            currentParsed.proposed_action.read_scope === 'product_repo'
              ? 'product_repo'
              : 'paper_workspace';
          const relPath = currentParsed.proposed_action.rel_path.trim();
          const key = `${scope}:${relPath}`;
          if (loadedKeys.has(key)) {
            break;
          }
          loadedKeys.add(key);
          const readRes = await readGuardedOperatorContextFile(scope, relPath, contextRoots);
          if (readRes.ok) {
            groundedExcerpts.push(readRes);
            await input.emitTrace({
              id: `trace_${crypto.randomUUID().slice(0, 8)}`,
              label:
                scope === 'paper_workspace'
                  ? `已读取工作区文件：${readRes.rel_path}`
                  : `已读取仓库文件：${readRes.rel_path}`,
              status: 'completed',
              detail: readRes.truncated ? '已截断前 24KB' : `${readRes.content.length} 字符`,
              recorded_at: now(),
            });
          } else {
            groundedExcerpts.push({
              scope,
              rel_path: relPath,
              content: `[READ_DENIED_OR_UNAVAILABLE]: ${readRes.reason}`,
            });
            await input.emitTrace({
              id: `trace_${crypto.randomUUID().slice(0, 8)}`,
              label: `受限上下文读取未通过：${relPath}`,
              status: 'blocked',
              detail: readRes.reason,
              recorded_at: now(),
            });
          }
          continue;
        }
        break;
      }

      if (!outcome || !parsed) {
        throw new AppError(502, 'CODEX_OPERATOR_TURN_FAILED', 'Codex operator produced no output.');
      }

      const gate = input.projection.active_gate;
      let pendingProposalId: string | null = null;
      let waitingHuman = gate.gate_kind !== 'none';
      const executedAutoSteps: string[] = [];

      if (input.autonomy_mode !== 'discuss_only' && gate.gate_kind === 'none') {
        const action = parsed.proposed_action;
        if (action.kind === 'workspace_write' && action.rel_path && typeof action.content === 'string') {
          const relPath = action.rel_path.replace(/^\/+/, '');
          const absTarget = path.resolve(input.workspace.workspace_dir, relPath);
          const relCheck = path.relative(path.resolve(input.workspace.workspace_dir), absTarget);
          let beforeSha256: string | null = null;
          if (!relCheck.startsWith('..') && !path.isAbsolute(relCheck)) {
            try {
              const existingBuf = await readUnprotectedFile(absTarget);
              beforeSha256 = crypto.createHash('sha256').update(existingBuf).digest('hex');
            } catch (err) {
              if (err instanceof N7ProtectedAccessError) {
                throw new AppError(403, 'N7_PROTECTED_PATH_ACCESS_DENIED', err.message, err.details);
              }
              if (!(err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'ENOENT')) {
                throw err;
              }
              beforeSha256 = null;
            }
          }
          const sourceHash = crypto
            .createHash('sha256')
            .update(`${input.workspace.id}:${relPath}:${beforeSha256 ?? 'new'}`)
            .digest('hex');
          pendingProposalId = await input.proposeAction({
            proposal_kind: 'workspace_write_confirm',
            command_class: 'workspace_write',
            target_action_scope: 'workspace.write_file',
            source_hash: sourceHash,
            preview_hash: crypto.createHash('sha256').update(action.content).digest('hex'),
            payload: {
              rel_path: relPath,
              before_sha256: beforeSha256,
              content: action.content,
              summary: action.summary || `写入工作区材料 ${relPath}`,
            },
          });
          waitingHuman = true;
          await input.emitTrace({
            id: `trace_${crypto.randomUUID().slice(0, 8)}`,
            label: `已生成工作区写入待确认提案：${relPath}`,
            status: 'completed',
            detail: '等待研究者确认落盘',
            recorded_at: now(),
          });
        } else if (action.kind === 'workflow_advance') {
          const requestedRunId =
            action.workflow_run_id?.trim()
            || input.workspace.adopted_waiting_workflow_run_id
            || null;

          // R8: In authorized autonomy modes (stop_at_human_gates / auto_safe), chain
          // safe deterministic one-step dispatches until hitting a human gate or an effect
          // requiring explicit confirmation (e.g. provider_or_material_cost).
          let proposalTarget: ResolvedWorkflowAdvanceTarget | null = null;
          if (input.executeAuthorizedRoutineChain) {
            const chain = await input.executeAuthorizedRoutineChain(requestedRunId);
            for (const step of chain.executed_steps) {
              executedAutoSteps.push(step.summary || step.target_node_id);
            }
            if (localAbort.signal.aborted || chain.stopped_reason === 'interrupted') {
              throw new AppError(409, 'CONCURRENT_ADVANCE', 'Operator turn was interrupted.');
            }
            proposalTarget = chain.next_confirmation_target;
            if (chain.stopped_reason === 'human_gate_reached') {
              waitingHuman = true;
            }
          } else if (input.resolveWorkflowAdvanceTarget) {
            proposalTarget = await input.resolveWorkflowAdvanceTarget(requestedRunId);
          } else if (requestedRunId) {
            proposalTarget = {
              workflow_run_id: requestedRunId,
              expected_target_node_id: action.retry_node_id?.trim() || 'frontier',
              expected_source_hash: crypto
                .createHash('sha256')
                .update(`${input.workspace.id}:${requestedRunId}:${action.retry_node_id?.trim() || 'frontier'}`)
                .digest('hex'),
              requested_effects: ['deterministic_local_write'],
            };
          }

          if (proposalTarget) {
            const validated = validateBrokerAdvanceRequest({
              workflow_run_id: proposalTarget.workflow_run_id,
              expected_target_node_id: proposalTarget.expected_target_node_id,
              expected_source_hash: proposalTarget.expected_source_hash,
              max_steps: 1,
              ...(proposalTarget.retry_node_id ? { retry_node_id: proposalTarget.retry_node_id } : {}),
              ...(proposalTarget.execution_spec ? { execution_spec: proposalTarget.execution_spec } : {}),
            });
            const requestedEffects = proposalTarget.requested_effects ?? ['deterministic_local_write'];
            // Keep display summary and requested_effects OUTSIDE command_request so strict broker
            // whitelist validation inspects only command_request at both creation and approval.
            pendingProposalId = await input.proposeAction({
              proposal_kind: 'domain_action_confirm',
              command_class: 'workflow_continuing',
              target_action_scope: 'topic_selection.advance_single_step',
              source_hash: validated.expected_source_hash,
              payload: {
                summary:
                  proposalTarget.summary_hint
                  || action.summary
                  || '推进当前选题工作流一步',
                requested_effects: requestedEffects,
                command_request: validated,
              },
            });
            waitingHuman = true;
            await input.emitTrace({
              id: `trace_${crypto.randomUUID().slice(0, 8)}`,
              label: '已生成需确认工作流推进提案',
              status: 'completed',
              detail: `${validated.expected_target_node_id}（effects: ${requestedEffects.join(', ')}）`,
              recorded_at: now(),
            });
          }
        }
      }

      let fullText = parsed.assistant_markdown.trim();
      if (executedAutoSteps.length > 0) {
        const suffix = `\n\n已按授权连续完成 ${executedAutoSteps.length} 项常规推进：${executedAutoSteps.join(' → ')}。`;
        if (!fullText.includes(executedAutoSteps[0]!)) {
          fullText += suffix;
        }
      }
      if (localAbort.signal.aborted) {
        throw new AppError(409, 'CONCURRENT_ADVANCE', 'Operator turn was interrupted.');
      }
      // Emit assistant text only once available (no artificial post-completion slicing)
      await input.emitTextDelta(fullText);

      return {
        assistant_markdown: fullText,
        provider_thread_id: outcome.thread_id,
        provider_turn_id: null,
        pending_proposal_id: pendingProposalId,
        waiting_human: waitingHuman,
      };
    } finally {
      input.signal.removeEventListener('abort', onParentAbort);
      this.activeAbortControllers.delete(input.run_id);
    }
  }

  async interruptTurn(runId: string): Promise<void> {
    const ctrl = this.activeAbortControllers.get(runId);
    if (ctrl && !ctrl.signal.aborted) {
      ctrl.abort(new Error('Interrupted by user'));
    }
  }
}

export class OperatorAdapterRegistry {
  private readonly adapters = new Map<PaperWorkspaceProvider, OperatorProviderAdapter>();

  constructor(initialAdapters: OperatorProviderAdapter[] = [new CodexWorkspaceOperatorAdapter()]) {
    for (const adapter of initialAdapters) {
      this.adapters.set(adapter.provider, adapter);
    }
  }

  getAdapter(provider: PaperWorkspaceProvider): OperatorProviderAdapter {
    const adapter = this.adapters.get(provider);
    if (!adapter) {
      throw new AppError(
        400,
        'INVALID_PAYLOAD',
        `Operator provider "${provider}" is not configured in this build. Available: ${Array.from(this.adapters.keys()).join(', ')}.`,
      );
    }
    return adapter;
  }
}
