import crypto from 'node:crypto';
import type {
  PaperWorkspaceAutonomyMode,
  PaperWorkspaceCommandClass,
  PaperWorkspaceOrchestratorTraceStep,
  PaperWorkspaceProposalKind,
  PaperWorkspaceProvider,
  PaperWorkspaceProjection,
  PaperWorkspaceRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import { AppError } from '../errors/app-error.js';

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
    execution_spec: executionSpec,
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

export interface OperatorTurnInput {
  run_id: string;
  workspace: PaperWorkspaceRecord;
  thread_id: string;
  user_message: string;
  autonomy_mode: PaperWorkspaceAutonomyMode;
  projection: PaperWorkspaceProjection;
  signal: AbortSignal;
  emitTrace: (step: PaperWorkspaceOrchestratorTraceStep) => Promise<void>;
  emitTextDelta: (delta: string) => Promise<void>;
  proposeAction: (proposal: OperatorProposedAction) => Promise<string>;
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

/**
 * Default Codex operator adapter grounded directly in real live workspace projection.
 * Respects discuss_only (zero proposals/writes), active human gates (stops cleanly without
 * fabricating approvals), and proposes typed workspace_write_confirm or advance proposals
 * when permitted.
 */
export class CodexWorkspaceOperatorAdapter implements OperatorProviderAdapter {
  readonly provider: PaperWorkspaceProvider = 'codex';
  private readonly activeAbortControllers = new Map<string, AbortController>();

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

      const gate = input.projection.active_gate;
      let pendingProposalId: string | null = null;
      let waitingHuman = false;
      const lines: string[] = [];

      if (input.autonomy_mode === 'discuss_only') {
        lines.push(
          `当前处于「仅讨论」模式（不会触发任何状态推进或文件改写）。`,
          '',
          `- **当前论文**：${input.workspace.display_title}`,
          `- **当前阶段**：${input.projection.current_stage_label}（已完成 ${input.projection.completed_leaf_count}/${input.projection.total_leaf_count} 项）`,
          `- **下一停顿点**：${input.projection.next_stop_label}`,
        );
        if (gate.gate_kind !== 'none') {
          lines.push(`- **待处理人工关卡**：${gate.label} — ${gate.summary}`);
        }
        lines.push('', `针对你的说明「${input.user_message.trim()}」，我们可以继续围绕研究边界、反证准则与文献证据进行讨论；需要正式落盘或推进时请切换为「关键节点停顿」模式。`);
      } else if (gate.gate_kind !== 'none') {
        waitingHuman = true;
        await input.emitTrace({
          id: `trace_${crypto.randomUUID().slice(0, 8)}`,
          label: `检测到人工研究判断关卡：${gate.label}`,
          status: 'blocked',
          detail: gate.summary,
          recorded_at: now(),
        });
        lines.push(
          `当前推进已停在人工判断边界：**${gate.label}**。`,
          '',
          gate.summary,
          '',
          `请直接在上方/当前对话中的决策卡片完成逐项核验与决定，系统不会代为提交任何人工研究判断。`,
        );
      } else {
        // Check if user explicitly asks to draft/write a workspace note
        const writeMatch = input.user_message.match(/(?:写入|起草|保存|创建)\s*([A-Za-z0-9_./-]+\.md)/i);
        if (writeMatch) {
          const relPath = writeMatch[1].replace(/^\/+/, '');
          const draftBody = `# ${input.workspace.display_title}\n\n> 由研究助手起草于 ${now()}\n\n## 当前阶段\n${input.projection.current_stage_label}\n\n## 研究说明\n${input.user_message.trim()}\n`;
          const sourceHash = crypto
            .createHash('sha256')
            .update(`${input.workspace.id}:${relPath}`)
            .digest('hex');
          pendingProposalId = await input.proposeAction({
            proposal_kind: 'workspace_write_confirm',
            command_class: 'workspace_write',
            target_action_scope: 'workspace.write_file',
            source_hash: sourceHash,
            preview_hash: crypto.createHash('sha256').update(draftBody).digest('hex'),
            payload: {
              rel_path: relPath,
              before_sha256: null,
              content: draftBody,
              summary: `写入工作区材料 ${relPath}`,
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
          lines.push(
            `已为你准备好 \`${relPath}\` 的草稿写入提案。为保护本地工作区材料，文件落盘需要你确认批准后才会原子写入并生成可追溯 Diff。`,
          );
        } else {
          await input.emitTrace({
            id: `trace_${crypto.randomUUID().slice(0, 8)}`,
            label: '核对工作区状态与下一步研究动作',
            status: 'completed',
            detail: input.projection.status_badge,
            recorded_at: now(),
          });
          lines.push(
            `已同步论文「${input.workspace.display_title}」的最新状态（当前阶段：**${input.projection.current_stage_label}**，进度 ${input.projection.completed_leaf_count}/${input.projection.total_leaf_count}）。`,
            '',
            `结合你的指令「${input.user_message.trim()}」，你可以：`,
            `- 在左侧文献库或顶部「+」为本论文快速补充检索文献；`,
            `- 推进当前选题流程并在人工判断关卡处直接审阅确认；`,
            `- 让我起草研究备忘或大纲文件（例如「起草 notes/outline.md」），经你确认后原子写入工作区并记录 Diff。`,
          );
        }
      }

      const fullText = lines.join('\n');
      // Stream in clean semantic chunks so SSE snapshot/delta contract is exercised end-to-end
      const chunkSize = 64;
      for (let offset = 0; offset < fullText.length; offset += chunkSize) {
        if (localAbort.signal.aborted) {
          throw new AppError(409, 'CONCURRENT_ADVANCE', 'Operator turn was interrupted.');
        }
        await input.emitTextDelta(fullText.slice(offset, offset + chunkSize));
      }

      return {
        assistant_markdown: fullText,
        provider_thread_id: `codex_thread_${input.thread_id}`,
        provider_turn_id: `codex_turn_${input.run_id}`,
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
