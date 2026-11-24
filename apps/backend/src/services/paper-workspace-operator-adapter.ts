import crypto from 'node:crypto';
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
import {
  N7ProtectedAccessError,
  readUnprotectedFile,
} from '@paper-engineering-assistant/shared/research-lifecycle/n7-protected-access-guard';
import { AppError } from '../errors/app-error.js';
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
  summary_hint?: string;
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
      required: ['kind', 'summary', 'rel_path', 'content', 'workflow_run_id', 'retry_node_id'],
      properties: {
        kind: { type: 'string', enum: ['none', 'workspace_write', 'workflow_advance'] },
        summary: { type: 'string' },
        rel_path: { type: ['string', 'null'] },
        content: { type: ['string', 'null'] },
        workflow_run_id: { type: ['string', 'null'] },
        retry_node_id: { type: ['string', 'null'] },
      },
    },
  },
};

interface CodexOperatorTurnOutput {
  assistant_markdown: string;
  proposed_action: {
    kind: 'none' | 'workspace_write' | 'workflow_advance';
    summary: string;
    rel_path: string | null;
    content: string | null;
    workflow_run_id: string | null;
    retry_node_id: string | null;
  };
}

export interface CodexWorkspaceOperatorAdapterOptions {
  codexCliRunner?: CodexWorkspaceCliRunner | null;
  llmConfig?: LlmConfigReader;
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

  constructor(options: CodexWorkspaceOperatorAdapterOptions = {}) {
    this.codexCliRunner = options.codexCliRunner ?? null;
    this.llmConfig = options.llmConfig ?? new LlmConfigLoader();
  }

  private buildOperatorPrompt(input: OperatorTurnInput): string {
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
      ...historyLines,
      '',
      `Current user message: ${input.user_message.trim()}`,
    ].join('\n');
  }

  async runTurn(input: OperatorTurnInput): Promise<OperatorTurnResult> {
    const localAbort = new AbortController();
    this.activeAbortControllers.set(input.run_id, localAbort);
    const onParentAbort = () => localAbort.abort(input.signal.reason);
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

      await input.emitTrace({
        id: `trace_${crypto.randomUUID().slice(0, 8)}`,
        label: '调用 Codex 会话引擎',
        status: 'running',
        detail: `模式：${input.autonomy_mode}`,
        recorded_at: now(),
      });

      const outcome = await this.codexCliRunner.run({
        prompt: this.buildOperatorPrompt(input),
        output_schema: CODEX_OPERATOR_TURN_OUTPUT_SCHEMA,
        invocation_attempt_id: input.run_id,
        reasoning_tier: 'standard',
        signal: localAbort.signal,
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

      let parsed: CodexOperatorTurnOutput;
      try {
        parsed = JSON.parse(outcome.final_message) as CodexOperatorTurnOutput;
      } catch (err) {
        throw new AppError(
          502,
          'CODEX_OPERATOR_UNPARSABLE_OUTPUT',
          `Codex operator returned non-JSON structured output: ${(err as Error).message}`,
        );
      }

      if (
        !parsed
        || typeof parsed.assistant_markdown !== 'string'
        || !parsed.assistant_markdown.trim()
        || !parsed.proposed_action
      ) {
        throw new AppError(
          502,
          'CODEX_OPERATOR_UNPARSABLE_OUTPUT',
          'Codex operator output missed required assistant_markdown or proposed_action fields.',
        );
      }

      const gate = input.projection.active_gate;
      let pendingProposalId: string | null = null;
      let waitingHuman = gate.gate_kind !== 'none';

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
          // Resolve target strictly through the backend's trusted domain state resolver
          // (supports existing v1b runs, v1b intake bootstrap, and new-workspace v1a seed bootstrap).
          const requestedRunId =
            action.workflow_run_id?.trim()
            || input.workspace.adopted_waiting_workflow_run_id
            || null;
          const resolved = input.resolveWorkflowAdvanceTarget
            ? await input.resolveWorkflowAdvanceTarget(requestedRunId)
            : requestedRunId
              ? {
                  workflow_run_id: requestedRunId,
                  expected_target_node_id: action.retry_node_id?.trim() || 'frontier',
                  expected_source_hash: crypto
                    .createHash('sha256')
                    .update(`${input.workspace.id}:${requestedRunId}:${action.retry_node_id?.trim() || 'frontier'}`)
                    .digest('hex'),
                }
              : null;
          if (resolved) {
            const validated = validateBrokerAdvanceRequest({
              workflow_run_id: resolved.workflow_run_id,
              expected_target_node_id: resolved.expected_target_node_id,
              expected_source_hash: resolved.expected_source_hash,
              max_steps: 1,
              ...(resolved.retry_node_id ? { retry_node_id: resolved.retry_node_id } : {}),
              ...(resolved.execution_spec ? { execution_spec: resolved.execution_spec } : {}),
            });
            // Keep display summary OUTSIDE command_request so strict broker whitelist validation
            // inspects only command_request at both creation and approval.
            pendingProposalId = await input.proposeAction({
              proposal_kind: 'domain_action_confirm',
              command_class: 'workflow_continuing',
              target_action_scope: 'topic_selection.advance_single_step',
              source_hash: validated.expected_source_hash,
              payload: {
                summary: action.summary || resolved.summary_hint || '推进当前选题工作流一步',
                command_request: validated,
              },
            });
            waitingHuman = true;
            await input.emitTrace({
              id: `trace_${crypto.randomUUID().slice(0, 8)}`,
              label: '已生成受限工作流单步推进提案',
              status: 'completed',
              detail: `target=${validated.expected_target_node_id}`,
              recorded_at: now(),
            });
          }
        }
      }

      const fullText = parsed.assistant_markdown.trim();
      const chunkSize = 128;
      for (let offset = 0; offset < fullText.length; offset += chunkSize) {
        if (localAbort.signal.aborted) {
          throw new AppError(409, 'CONCURRENT_ADVANCE', 'Operator turn was interrupted.');
        }
        await input.emitTextDelta(fullText.slice(offset, offset + chunkSize));
      }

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
