/**
 * Cross-model 3-family heterogeneous CLI runner layer (T-160 Phase 1).
 *
 * Extends the `F-003` product-driven CLI provenance & isolation pattern to:
 * - `codex`: `codex exec` with isolated product `CODEX_HOME`, `-s read-only|workspace-write`,
 *   `--ephemeral`, `--skip-git-repo-check`, `--json`, `--output-schema`, `-o`, prompt via stdin;
 * - `claude`: `claude --print --output-format json --json-schema ... --restricted --no-session-persistence`,
 *   with explicit `--tools` enforcing read-only (`Read,Grep,Glob`) vs scoped write (`Read,Edit,Write,Grep,Glob`);
 * - `gemini`: `gemini -o json --approval-mode plan --skip-trust -p ""` (read-only plan mode) with
 *   prompt via stdin and strict AJV schema validation of the extracted JSON response;
 * - `mocked`: deterministic in-process adapter for CI & scenario testing.
 *
 * Every run returns a non-throwing `HeterogeneousRunnerOutcome` (`succeeded | failed`) with
 * observed CLI version, sandbox mode, usage, stderr tail, and persisted trace artifact reference.
 */

import { spawn } from 'node:child_process';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Ajv } from 'ajv';
import type {
  HeterogeneousRunnerOutcome,
  HeterogeneousRunnerUsage,
  PaperWritingReasoningEffort,
  PaperWritingRoleSlot,
  PaperWritingRunnerErrorCode,
  PaperWritingRunnerFamily,
  PaperWritingSandboxMode,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';

const ajv = new Ajv({ allErrors: true, strict: false });

export interface SubprocessExecRequest {
  binary: string;
  args: readonly string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  stdinText?: string;
  timeoutMs: number;
}

export interface SubprocessExecResult {
  exitCode: number | null;
  timedOut: boolean;
  spawnErrorCode: string | null;
  spawnErrorMessage: string | null;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export type SubprocessExecutor = (request: SubprocessExecRequest) => Promise<SubprocessExecResult>;

export const defaultSubprocessExecutor: SubprocessExecutor = (request) =>
  new Promise((resolve) => {
    const startedAt = Date.now();
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;

    const child = spawn(request.binary, [...request.args], {
      cwd: request.cwd,
      env: request.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const timer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      child.kill('SIGTERM');
      setTimeout(() => {
        if (!settled) {
          child.kill('SIGKILL');
        }
      }, 3000).unref();
    }, request.timeoutMs);

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });

    child.on('error', (error: NodeJS.ErrnoException) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        exitCode: null,
        timedOut: false,
        spawnErrorCode: error.code ?? 'SPAWN_ERROR',
        spawnErrorMessage: error.message,
        stdout,
        stderr,
        durationMs: Date.now() - startedAt,
      });
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        exitCode: code,
        timedOut,
        spawnErrorCode: null,
        spawnErrorMessage: null,
        stdout,
        stderr,
        durationMs: Date.now() - startedAt,
      });
    });

    if (request.stdinText !== undefined) {
      child.stdin.write(request.stdinText, 'utf8');
    }
    child.stdin.end();
  });

export interface HeterogeneousRunnerInvocation {
  role_slot: PaperWritingRoleSlot;
  sandbox_mode: PaperWritingSandboxMode;
  workspace_root: string;
  prompt: string;
  output_schema: Record<string, unknown>;
  model_id?: string;
  reasoning_effort?: PaperWritingReasoningEffort;
  attached_images?: readonly string[];
  timeout_ms?: number;
  save_trace: (artifactName: string, payload: unknown) => Promise<string>;
}

export interface RunnerPreflightReport {
  runner_family: PaperWritingRunnerFamily;
  available: boolean;
  binary: string;
  version: string | null;
  config_home: string | null;
  config_home_present: boolean;
  detail: string;
}

export interface HeterogeneousRunnerAdapter {
  readonly family: PaperWritingRunnerFamily;
  checkPreflight(): Promise<RunnerPreflightReport>;
  invoke(input: HeterogeneousRunnerInvocation): Promise<HeterogeneousRunnerOutcome>;
}

function tailText(input: string, maxChars = 1200): string {
  const trimmed = input.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return trimmed.slice(-maxChars);
}

function classifyCliError(
  result: SubprocessExecResult,
): { code: PaperWritingRunnerErrorCode; message: string } {
  if (result.spawnErrorCode === 'ENOENT') {
    return {
      code: 'CLI_BINARY_NOT_FOUND',
      message: result.spawnErrorMessage ?? 'CLI binary not found in PATH.',
    };
  }
  if (result.timedOut) {
    return {
      code: 'CLI_TIMEOUT',
      message: `CLI invocation timed out after ${result.durationMs}ms.`,
    };
  }
  const combined = `${result.stderr}\n${result.stdout}`.toLowerCase();
  if (
    combined.includes('quota') ||
    combined.includes('rate limit') ||
    combined.includes('resource_exhausted') ||
    combined.includes('unauthorized') ||
    combined.includes('authentication') ||
    combined.includes('authenticate') ||
    combined.includes('auth method') ||
    combined.includes('oauth') ||
    combined.includes('access token') ||
    combined.includes('api_key') ||
    combined.includes('login required') ||
    combined.includes('not logged in') ||
    combined.includes('sign in again') ||
    combined.includes('401') ||
    combined.includes('429')
  ) {
    return {
      code: 'CLI_AUTH_OR_QUOTA_ERROR',
      message: tailText(result.stderr || result.stdout || 'Authentication or quota failure.', 400),
    };
  }
  return {
    code: 'CLI_EXIT_FAILURE',
    message: `CLI exited with code ${result.exitCode ?? 'null'}: ${tailText(result.stderr || result.stdout, 400)}`,
  };
}

export function extractJsonPayloadFromText(rawText: string): unknown {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Empty model output.');
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    // Fall back to fenced ```json ... ``` or outermost {...} extraction.
  }

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    return JSON.parse(fenced[1].trim());
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
  }

  throw new Error('No parseable JSON object found in model output.');
}

function validateStructuredOutput(
  schema: Record<string, unknown>,
  data: unknown,
): { ok: true } | { ok: false; message: string } {
  const validate = ajv.compile(schema);
  if (validate(data)) {
    return { ok: true };
  }
  const message = (validate.errors ?? [])
    .slice(0, 6)
    .map((err) => `${err.instancePath || '/'} ${err.message ?? 'invalid'}`)
    .join('; ');
  return { ok: false, message: message || 'Schema validation failed.' };
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function probeBinaryVersion(
  executor: SubprocessExecutor,
  binary: string,
  env: NodeJS.ProcessEnv,
): Promise<string | null> {
  const res = await executor({
    binary,
    args: ['--version'],
    cwd: os.tmpdir(),
    env,
    timeoutMs: 10_000,
  });
  if (res.exitCode !== 0) return null;
  const line = (res.stdout || res.stderr).trim().split(/\r?\n/)[0]?.trim();
  return line || null;
}

// ---------------------------------------------------------------------------
// 1. Codex CLI Adapter (isolated CODEX_HOME, strict read-only / workspace-write)
// ---------------------------------------------------------------------------

export interface CodexCliAdapterOptions {
  binary?: string;
  codexHome?: string;
  defaultModel?: string;
  defaultEffort?: PaperWritingReasoningEffort;
  defaultTimeoutMs?: number;
  executor?: SubprocessExecutor;
}

export class CodexHeterogeneousRunnerAdapter implements HeterogeneousRunnerAdapter {
  readonly family = 'codex' as const;
  private readonly binary: string;
  private readonly codexHome: string;
  private readonly defaultModel: string;
  private readonly defaultEffort: PaperWritingReasoningEffort;
  private readonly defaultTimeoutMs: number;
  private readonly executor: SubprocessExecutor;

  constructor(options: CodexCliAdapterOptions = {}) {
    this.binary = options.binary ?? 'codex';
    this.codexHome = path.resolve(
      options.codexHome ?? path.join(os.homedir(), '.codex-my-researcher'),
    );
    this.defaultModel = options.defaultModel ?? 'gpt-6.2-sol';
    this.defaultEffort = options.defaultEffort ?? 'high';
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 300_000;
    this.executor = options.executor ?? defaultSubprocessExecutor;
  }

  private buildEnv(): NodeJS.ProcessEnv {
    return {
      ...process.env,
      CODEX_HOME: this.codexHome,
    };
  }

  async checkPreflight(): Promise<RunnerPreflightReport> {
    const env = this.buildEnv();
    const [version, homePresent] = await Promise.all([
      probeBinaryVersion(this.executor, this.binary, env),
      pathExists(this.codexHome),
    ]);
    const available = version !== null && homePresent;
    return {
      runner_family: this.family,
      available,
      binary: this.binary,
      version,
      config_home: this.codexHome,
      config_home_present: homePresent,
      detail: available
        ? `Codex CLI ready (${version}) with isolated CODEX_HOME=${this.codexHome}.`
        : `Codex preflight incomplete: version=${version ?? 'missing'}, home_present=${homePresent}.`,
    };
  }

  async invoke(input: HeterogeneousRunnerInvocation): Promise<HeterogeneousRunnerOutcome> {
    const modelId = input.model_id ?? this.defaultModel;
    const effort = input.reasoning_effort ?? this.defaultEffort;
    const timeoutMs = input.timeout_ms ?? this.defaultTimeoutMs;
    const env = this.buildEnv();
    const version = (await probeBinaryVersion(this.executor, this.binary, env)) ?? 'unknown';

    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'paper-writing-codex-'));
    const schemaPath = path.join(tempDir, 'output-schema.json');
    const lastMessagePath = path.join(tempDir, 'last-message.txt');
    const artifactName = `${input.role_slot}_codex`;

    try {
      await writeFile(schemaPath, JSON.stringify(input.output_schema, null, 2), 'utf8');
      const args: string[] = [
        'exec',
        '-C',
        path.resolve(input.workspace_root),
        '-s',
        input.sandbox_mode,
        '--ephemeral',
        '--skip-git-repo-check',
        '--json',
        '--output-schema',
        schemaPath,
        '-o',
        lastMessagePath,
        '-m',
        modelId,
        '-c',
        `model_reasoning_effort=${effort}`,
      ];
      for (const imagePath of input.attached_images ?? []) {
        args.push('-i', path.resolve(imagePath));
      }

      const execResult = await this.executor({
        binary: this.binary,
        args,
        cwd: path.resolve(input.workspace_root),
        env,
        stdinText: input.prompt,
        timeoutMs,
      });

      const lastMessageFileText = await readFile(lastMessagePath, 'utf8').catch(() => '');
      const parsedEvents = parseJsonLines(execResult.stdout);
      const usage = extractCodexUsage(parsedEvents, execResult.durationMs);

      const traceRef = await input.save_trace(artifactName, {
        runner_family: this.family,
        runner_version: version,
        codex_home: this.codexHome,
        model_id: modelId,
        role_slot: input.role_slot,
        sandbox_mode: input.sandbox_mode,
        reasoning_effort: effort,
        args,
        exit_code: execResult.exitCode,
        timed_out: execResult.timedOut,
        usage,
        events_count: parsedEvents.length,
        stderr_tail: tailText(execResult.stderr),
        raw_last_message: lastMessageFileText.slice(0, 8000),
      });

      if (execResult.exitCode !== 0 || execResult.timedOut || execResult.spawnErrorCode) {
        const err = classifyCliError(execResult);
        return {
          status: 'failed',
          runner_family: this.family,
          runner_version: version,
          model_id: modelId,
          role_slot: input.role_slot,
          sandbox_mode: input.sandbox_mode,
          reasoning_effort: effort,
          error_code: err.code,
          error_message: err.message,
          usage,
          trace_artifact_ref: traceRef,
          stderr_tail: tailText(execResult.stderr),
        };
      }

      const rawMessage =
        lastMessageFileText.trim() || extractCodexFinalMessageFromEvents(parsedEvents) || execResult.stdout;
      let structuredOutput: unknown;
      try {
        structuredOutput = extractJsonPayloadFromText(rawMessage);
      } catch (parseErr) {
        return {
          status: 'failed',
          runner_family: this.family,
          runner_version: version,
          model_id: modelId,
          role_slot: input.role_slot,
          sandbox_mode: input.sandbox_mode,
          reasoning_effort: effort,
          error_code: 'CLI_INVALID_JSON_OUTPUT',
          error_message: `Codex output was not valid JSON: ${String(parseErr)}`,
          usage,
          trace_artifact_ref: traceRef,
          stderr_tail: tailText(execResult.stderr),
        };
      }

      const validation = validateStructuredOutput(input.output_schema, structuredOutput);
      if (!validation.ok) {
        return {
          status: 'failed',
          runner_family: this.family,
          runner_version: version,
          model_id: modelId,
          role_slot: input.role_slot,
          sandbox_mode: input.sandbox_mode,
          reasoning_effort: effort,
          error_code: 'CLI_SCHEMA_VALIDATION_FAILED',
          error_message: `Codex output violated schema: ${validation.message}`,
          usage,
          trace_artifact_ref: traceRef,
          stderr_tail: tailText(execResult.stderr),
        };
      }

      return {
        status: 'succeeded',
        runner_family: this.family,
        runner_version: version,
        model_id: modelId,
        role_slot: input.role_slot,
        sandbox_mode: input.sandbox_mode,
        reasoning_effort: effort,
        structured_output: structuredOutput,
        raw_message: rawMessage,
        usage,
        trace_artifact_ref: traceRef,
        stderr_tail: tailText(execResult.stderr),
      };
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  }
}

function parseJsonLines(stdout: string): unknown[] {
  const events: unknown[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      events.push(JSON.parse(trimmed));
    } catch {
      // Ignore non-JSON log lines
    }
  }
  return events;
}

function extractCodexUsage(events: readonly unknown[], durationMs: number): HeterogeneousRunnerUsage {
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  let cachedInputTokens: number | null = null;

  for (const event of events) {
    if (!event || typeof event !== 'object') continue;
    const record = event as Record<string, unknown>;
    const usageObj =
      record.usage && typeof record.usage === 'object'
        ? (record.usage as Record<string, unknown>)
        : null;
    if (usageObj) {
      if (typeof usageObj.input_tokens === 'number') inputTokens = usageObj.input_tokens;
      if (typeof usageObj.output_tokens === 'number') outputTokens = usageObj.output_tokens;
      if (typeof usageObj.cached_input_tokens === 'number') {
        cachedInputTokens = usageObj.cached_input_tokens;
      }
    }
  }

  return {
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    cached_input_tokens: cachedInputTokens,
    duration_ms: durationMs,
  };
}

function extractCodexFinalMessageFromEvents(events: readonly unknown[]): string {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const record = events[i] as Record<string, unknown> | null;
    if (!record || typeof record !== 'object') continue;
    const item = record.item as Record<string, unknown> | undefined;
    if (item && item.type === 'agent_message' && typeof item.text === 'string') {
      return item.text;
    }
    if (typeof record.message === 'string') {
      return record.message;
    }
  }
  return '';
}

// ---------------------------------------------------------------------------
// 2. Claude Code CLI Adapter (--print --restricted --json-schema --no-session-persistence)
// ---------------------------------------------------------------------------

export interface ClaudeCliAdapterOptions {
  binary?: string;
  configHome?: string;
  defaultModel?: string;
  defaultEffort?: PaperWritingReasoningEffort;
  defaultTimeoutMs?: number;
  executor?: SubprocessExecutor;
}

export class ClaudeHeterogeneousRunnerAdapter implements HeterogeneousRunnerAdapter {
  readonly family = 'claude' as const;
  private readonly binary: string;
  private readonly configHome: string;
  private readonly defaultModel: string;
  private readonly defaultEffort: PaperWritingReasoningEffort;
  private readonly defaultTimeoutMs: number;
  private readonly executor: SubprocessExecutor;

  constructor(options: ClaudeCliAdapterOptions = {}) {
    this.binary = options.binary ?? 'claude';
    this.configHome = path.resolve(options.configHome ?? path.join(os.homedir(), '.claude'));
    this.defaultModel = options.defaultModel ?? 'opus';
    this.defaultEffort = options.defaultEffort ?? 'high';
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 300_000;
    this.executor = options.executor ?? defaultSubprocessExecutor;
  }

  async checkPreflight(): Promise<RunnerPreflightReport> {
    const [version, homePresent] = await Promise.all([
      probeBinaryVersion(this.executor, this.binary, process.env),
      pathExists(this.configHome),
    ]);
    const available = version !== null && homePresent;
    return {
      runner_family: this.family,
      available,
      binary: this.binary,
      version,
      config_home: this.configHome,
      config_home_present: homePresent,
      detail: available
        ? `Claude CLI ready (${version}) with config home ${this.configHome}.`
        : `Claude preflight incomplete: version=${version ?? 'missing'}, home_present=${homePresent}.`,
    };
  }

  async invoke(input: HeterogeneousRunnerInvocation): Promise<HeterogeneousRunnerOutcome> {
    const modelId = input.model_id ?? this.defaultModel;
    const effort = input.reasoning_effort ?? this.defaultEffort;
    const cliEffort = effort === 'xhigh' ? 'max' : effort;
    const timeoutMs = input.timeout_ms ?? this.defaultTimeoutMs;
    const version = (await probeBinaryVersion(this.executor, this.binary, process.env)) ?? 'unknown';
    const artifactName = `${input.role_slot}_claude`;

    const allowedTools =
      input.sandbox_mode === 'read-only' ? 'Read,Grep,Glob' : 'Read,Edit,Write,Grep,Glob';

    const args: string[] = [
      '--print',
      '--output-format',
      'json',
      '--json-schema',
      JSON.stringify(input.output_schema),
      '--restricted',
      '--no-session-persistence',
      '--tools',
      allowedTools,
      '--effort',
      cliEffort,
    ];
    if (modelId) {
      args.push('--model', modelId);
    }

    const promptWithImages =
      input.attached_images && input.attached_images.length > 0
        ? `${input.prompt}\n\nAttached page PNG files available to inspect with Read:\n${input.attached_images.map((p) => `- ${path.resolve(p)}`).join('\n')}`
        : input.prompt;

    const execResult = await this.executor({
      binary: this.binary,
      args,
      cwd: path.resolve(input.workspace_root),
      env: process.env,
      stdinText: promptWithImages,
      timeoutMs,
    });

    let envelope: Record<string, unknown> | null = null;
    try {
      const parsed = JSON.parse(execResult.stdout.trim());
      if (parsed && typeof parsed === 'object') {
        envelope = parsed as Record<string, unknown>;
      }
    } catch {
      envelope = null;
    }

    const usageObj =
      envelope?.usage && typeof envelope.usage === 'object'
        ? (envelope.usage as Record<string, unknown>)
        : null;
    const usage: HeterogeneousRunnerUsage = {
      input_tokens: typeof usageObj?.input_tokens === 'number' ? usageObj.input_tokens : null,
      output_tokens: typeof usageObj?.output_tokens === 'number' ? usageObj.output_tokens : null,
      cached_input_tokens:
        typeof usageObj?.cache_read_input_tokens === 'number'
          ? usageObj.cache_read_input_tokens
          : null,
      duration_ms: execResult.durationMs,
    };

    const traceRef = await input.save_trace(artifactName, {
      runner_family: this.family,
      runner_version: version,
      model_id: modelId,
      role_slot: input.role_slot,
      sandbox_mode: input.sandbox_mode,
      reasoning_effort: effort,
      tools: allowedTools,
      exit_code: execResult.exitCode,
      timed_out: execResult.timedOut,
      usage,
      is_error: envelope?.is_error ?? null,
      stderr_tail: tailText(execResult.stderr),
      raw_stdout_head: execResult.stdout.slice(0, 8000),
    });

    if (
      execResult.exitCode !== 0 ||
      execResult.timedOut ||
      execResult.spawnErrorCode ||
      envelope?.is_error === true
    ) {
      const err = classifyCliError({
        ...execResult,
        stderr:
          execResult.stderr ||
          (typeof envelope?.result === 'string' ? envelope.result : ''),
      });
      return {
        status: 'failed',
        runner_family: this.family,
        runner_version: version,
        model_id: modelId,
        role_slot: input.role_slot,
        sandbox_mode: input.sandbox_mode,
        reasoning_effort: effort,
        error_code: err.code,
        error_message: err.message,
        usage,
        trace_artifact_ref: traceRef,
        stderr_tail: tailText(execResult.stderr),
      };
    }

    let structuredOutput: unknown = envelope?.structured_output;
    const rawMessage =
      typeof envelope?.result === 'string'
        ? envelope.result
        : structuredOutput !== undefined
          ? JSON.stringify(structuredOutput)
          : execResult.stdout;

    if (structuredOutput === undefined || structuredOutput === null) {
      try {
        structuredOutput = extractJsonPayloadFromText(rawMessage);
      } catch (parseErr) {
        return {
          status: 'failed',
          runner_family: this.family,
          runner_version: version,
          model_id: modelId,
          role_slot: input.role_slot,
          sandbox_mode: input.sandbox_mode,
          reasoning_effort: effort,
          error_code: 'CLI_INVALID_JSON_OUTPUT',
          error_message: `Claude output lacked valid structured JSON: ${String(parseErr)}`,
          usage,
          trace_artifact_ref: traceRef,
          stderr_tail: tailText(execResult.stderr),
        };
      }
    }

    const validation = validateStructuredOutput(input.output_schema, structuredOutput);
    if (!validation.ok) {
      return {
        status: 'failed',
        runner_family: this.family,
        runner_version: version,
        model_id: modelId,
        role_slot: input.role_slot,
        sandbox_mode: input.sandbox_mode,
        reasoning_effort: effort,
        error_code: 'CLI_SCHEMA_VALIDATION_FAILED',
        error_message: `Claude output violated schema: ${validation.message}`,
        usage,
        trace_artifact_ref: traceRef,
        stderr_tail: tailText(execResult.stderr),
      };
    }

    return {
      status: 'succeeded',
      runner_family: this.family,
      runner_version: version,
      model_id: modelId,
      role_slot: input.role_slot,
      sandbox_mode: input.sandbox_mode,
      reasoning_effort: effort,
      structured_output: structuredOutput,
      raw_message: rawMessage,
      usage,
      trace_artifact_ref: traceRef,
      stderr_tail: tailText(execResult.stderr),
    };
  }
}

// ---------------------------------------------------------------------------
// 3. Gemini CLI Adapter (-o json --approval-mode plan --skip-trust)
// ---------------------------------------------------------------------------

export interface GeminiCliAdapterOptions {
  binary?: string;
  configHome?: string;
  defaultModel?: string;
  defaultEffort?: PaperWritingReasoningEffort;
  defaultTimeoutMs?: number;
  executor?: SubprocessExecutor;
}

export class GeminiHeterogeneousRunnerAdapter implements HeterogeneousRunnerAdapter {
  readonly family = 'gemini' as const;
  private readonly binary: string;
  private readonly configHome: string;
  private readonly defaultModel: string;
  private readonly defaultEffort: PaperWritingReasoningEffort;
  private readonly defaultTimeoutMs: number;
  private readonly executor: SubprocessExecutor;

  constructor(options: GeminiCliAdapterOptions = {}) {
    this.binary = options.binary ?? 'gemini';
    this.configHome = path.resolve(options.configHome ?? path.join(os.homedir(), '.gemini'));
    this.defaultModel = options.defaultModel ?? '';
    this.defaultEffort = options.defaultEffort ?? 'high';
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 300_000;
    this.executor = options.executor ?? defaultSubprocessExecutor;
  }

  async checkPreflight(): Promise<RunnerPreflightReport> {
    const [version, homePresent] = await Promise.all([
      probeBinaryVersion(this.executor, this.binary, process.env),
      pathExists(this.configHome),
    ]);
    const available = version !== null && homePresent;
    return {
      runner_family: this.family,
      available,
      binary: this.binary,
      version,
      config_home: this.configHome,
      config_home_present: homePresent,
      detail: available
        ? `Gemini CLI ready (${version}) with config home ${this.configHome}.`
        : `Gemini preflight incomplete: version=${version ?? 'missing'}, home_present=${homePresent}.`,
    };
  }

  async invoke(input: HeterogeneousRunnerInvocation): Promise<HeterogeneousRunnerOutcome> {
    const modelId = input.model_id ?? (this.defaultModel || 'gemini-default');
    const effort = input.reasoning_effort ?? this.defaultEffort;
    const timeoutMs = input.timeout_ms ?? this.defaultTimeoutMs;
    const version = (await probeBinaryVersion(this.executor, this.binary, process.env)) ?? 'unknown';
    const artifactName = `${input.role_slot}_gemini`;

    const approvalMode = input.sandbox_mode === 'read-only' ? 'plan' : 'auto_edit';
    const args: string[] = [
      '-o',
      'json',
      '--approval-mode',
      approvalMode,
      '--skip-trust',
      '-p',
      'Return ONLY a single valid JSON object matching the required JSON Schema appended below. Do not wrap in commentary.',
    ];
    if (input.model_id || this.defaultModel) {
      args.push('-m', input.model_id ?? this.defaultModel);
    }

    const fullStdinPrompt = [
      input.prompt,
      '',
      'STRICT_JSON_OUTPUT_SCHEMA:',
      JSON.stringify(input.output_schema),
    ].join('\n');

    const execResult = await this.executor({
      binary: this.binary,
      args,
      cwd: path.resolve(input.workspace_root),
      env: process.env,
      stdinText: fullStdinPrompt,
      timeoutMs,
    });

    let envelope: Record<string, unknown> | null = null;
    try {
      const parsed = extractJsonPayloadFromText(execResult.stdout);
      if (parsed && typeof parsed === 'object') {
        envelope = parsed as Record<string, unknown>;
      }
    } catch {
      envelope = null;
    }

    const usage = extractGeminiUsage(envelope, execResult.durationMs);
    const traceRef = await input.save_trace(artifactName, {
      runner_family: this.family,
      runner_version: version,
      model_id: modelId,
      role_slot: input.role_slot,
      sandbox_mode: input.sandbox_mode,
      approval_mode: approvalMode,
      reasoning_effort: effort,
      exit_code: execResult.exitCode,
      timed_out: execResult.timedOut,
      usage,
      stderr_tail: tailText(execResult.stderr),
      raw_stdout_head: execResult.stdout.slice(0, 8000),
    });

    if (
      execResult.exitCode !== 0 ||
      execResult.timedOut ||
      execResult.spawnErrorCode ||
      envelope?.error
    ) {
      const err = classifyCliError({
        ...execResult,
        stderr:
          execResult.stderr ||
          (envelope?.error ? JSON.stringify(envelope.error) : ''),
      });
      return {
        status: 'failed',
        runner_family: this.family,
        runner_version: version,
        model_id: modelId,
        role_slot: input.role_slot,
        sandbox_mode: input.sandbox_mode,
        reasoning_effort: effort,
        error_code: err.code,
        error_message: err.message,
        usage,
        trace_artifact_ref: traceRef,
        stderr_tail: tailText(execResult.stderr),
      };
    }

    const rawResponseText =
      typeof envelope?.response === 'string' ? envelope.response : execResult.stdout;
    let structuredOutput: unknown;
    try {
      structuredOutput = extractJsonPayloadFromText(rawResponseText);
    } catch (parseErr) {
      return {
        status: 'failed',
        runner_family: this.family,
        runner_version: version,
        model_id: modelId,
        role_slot: input.role_slot,
        sandbox_mode: input.sandbox_mode,
        reasoning_effort: effort,
        error_code: 'CLI_INVALID_JSON_OUTPUT',
        error_message: `Gemini response did not contain valid JSON: ${String(parseErr)}`,
        usage,
        trace_artifact_ref: traceRef,
        stderr_tail: tailText(execResult.stderr),
      };
    }

    const validation = validateStructuredOutput(input.output_schema, structuredOutput);
    if (!validation.ok) {
      return {
        status: 'failed',
        runner_family: this.family,
        runner_version: version,
        model_id: modelId,
        role_slot: input.role_slot,
        sandbox_mode: input.sandbox_mode,
        reasoning_effort: effort,
        error_code: 'CLI_SCHEMA_VALIDATION_FAILED',
        error_message: `Gemini output violated schema: ${validation.message}`,
        usage,
        trace_artifact_ref: traceRef,
        stderr_tail: tailText(execResult.stderr),
      };
    }

    return {
      status: 'succeeded',
      runner_family: this.family,
      runner_version: version,
      model_id: modelId,
      role_slot: input.role_slot,
      sandbox_mode: input.sandbox_mode,
      reasoning_effort: effort,
      structured_output: structuredOutput,
      raw_message: rawResponseText,
      usage,
      trace_artifact_ref: traceRef,
      stderr_tail: tailText(execResult.stderr),
    };
  }
}

function extractGeminiUsage(
  envelope: Record<string, unknown> | null,
  durationMs: number,
): HeterogeneousRunnerUsage {
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  let cachedTokens: number | null = null;

  const stats = envelope?.stats as Record<string, unknown> | undefined;
  const models = stats?.models as Record<string, Record<string, unknown>> | undefined;
  if (models && typeof models === 'object') {
    for (const modelStat of Object.values(models)) {
      const tokens = modelStat?.tokens as Record<string, unknown> | undefined;
      if (tokens) {
        if (typeof tokens.prompt === 'number') inputTokens = (inputTokens ?? 0) + tokens.prompt;
        if (typeof tokens.candidates === 'number') {
          outputTokens = (outputTokens ?? 0) + tokens.candidates;
        }
        if (typeof tokens.cached === 'number') {
          cachedTokens = (cachedTokens ?? 0) + tokens.cached;
        }
      }
    }
  }

  return {
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    cached_input_tokens: cachedTokens,
    duration_ms: durationMs,
  };
}

// ---------------------------------------------------------------------------
// 4. Mocked Deterministic Adapter (for CI & multi-round scenario tests)
// ---------------------------------------------------------------------------

export type MockedRunnerHandler = (
  input: HeterogeneousRunnerInvocation,
) => Promise<
  | { status: 'succeeded'; structured_output: unknown; model_id?: string }
  | { status: 'failed'; error_code: PaperWritingRunnerErrorCode; error_message: string }
>;

export class MockedHeterogeneousRunnerAdapter implements HeterogeneousRunnerAdapter {
  readonly family = 'mocked' as const;
  private readonly handler: MockedRunnerHandler;

  constructor(handler: MockedRunnerHandler) {
    this.handler = handler;
  }

  async checkPreflight(): Promise<RunnerPreflightReport> {
    return {
      runner_family: 'mocked',
      available: true,
      binary: 'mocked-in-process',
      version: 'mocked-1.0.0',
      config_home: null,
      config_home_present: true,
      detail: 'Deterministic in-process mocked runner ready.',
    };
  }

  async invoke(input: HeterogeneousRunnerInvocation): Promise<HeterogeneousRunnerOutcome> {
    const startedAt = Date.now();
    const effort = input.reasoning_effort ?? 'high';
    const result = await this.handler(input);
    const durationMs = Date.now() - startedAt;
    const modelId =
      result.status === 'succeeded' && result.model_id
        ? result.model_id
        : input.model_id ?? 'mocked-model-v1';

    const traceRef = await input.save_trace(`${input.role_slot}_mocked`, {
      runner_family: 'mocked',
      role_slot: input.role_slot,
      sandbox_mode: input.sandbox_mode,
      status: result.status,
      duration_ms: durationMs,
    });

    const usage: HeterogeneousRunnerUsage = {
      input_tokens: 100,
      output_tokens: 50,
      cached_input_tokens: 0,
      duration_ms: durationMs,
    };

    if (result.status === 'failed') {
      return {
        status: 'failed',
        runner_family: 'mocked',
        runner_version: 'mocked-1.0.0',
        model_id: modelId,
        role_slot: input.role_slot,
        sandbox_mode: input.sandbox_mode,
        reasoning_effort: effort,
        error_code: result.error_code,
        error_message: result.error_message,
        usage,
        trace_artifact_ref: traceRef,
        stderr_tail: result.error_message,
      };
    }

    const validation = validateStructuredOutput(input.output_schema, result.structured_output);
    if (!validation.ok) {
      return {
        status: 'failed',
        runner_family: 'mocked',
        runner_version: 'mocked-1.0.0',
        model_id: modelId,
        role_slot: input.role_slot,
        sandbox_mode: input.sandbox_mode,
        reasoning_effort: effort,
        error_code: 'CLI_SCHEMA_VALIDATION_FAILED',
        error_message: `Mocked output violated schema: ${validation.message}`,
        usage,
        trace_artifact_ref: traceRef,
        stderr_tail: validation.message,
      };
    }

    return {
      status: 'succeeded',
      runner_family: 'mocked',
      runner_version: 'mocked-1.0.0',
      model_id: modelId,
      role_slot: input.role_slot,
      sandbox_mode: input.sandbox_mode,
      reasoning_effort: effort,
      structured_output: result.structured_output,
      raw_message: JSON.stringify(result.structured_output),
      usage,
      trace_artifact_ref: traceRef,
      stderr_tail: '',
    };
  }
}

export class HeterogeneousRunnerRegistry {
  private readonly adapters = new Map<PaperWritingRunnerFamily, HeterogeneousRunnerAdapter>();

  constructor(adapters: readonly HeterogeneousRunnerAdapter[]) {
    for (const adapter of adapters) {
      this.adapters.set(adapter.family, adapter);
    }
  }

  get(family: PaperWritingRunnerFamily): HeterogeneousRunnerAdapter | null {
    return this.adapters.get(family) ?? null;
  }

  listFamilies(): PaperWritingRunnerFamily[] {
    return Array.from(this.adapters.keys());
  }

  async checkAllPreflight(): Promise<RunnerPreflightReport[]> {
    return Promise.all(
      Array.from(this.adapters.values()).map((adapter) => adapter.checkPreflight()),
    );
  }
}

export function createDefaultHeterogeneousRunnerRegistry(options: {
  codex?: CodexCliAdapterOptions;
  claude?: ClaudeCliAdapterOptions;
  gemini?: GeminiCliAdapterOptions;
  mockedHandler?: MockedRunnerHandler;
} = {}): HeterogeneousRunnerRegistry {
  const adapters: HeterogeneousRunnerAdapter[] = [
    new CodexHeterogeneousRunnerAdapter(options.codex),
    new ClaudeHeterogeneousRunnerAdapter(options.claude),
    new GeminiHeterogeneousRunnerAdapter(options.gemini),
  ];
  if (options.mockedHandler) {
    adapters.push(new MockedHeterogeneousRunnerAdapter(options.mockedHandler));
  }
  return new HeterogeneousRunnerRegistry(adapters);
}
