import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import test from 'node:test';
import {
  panelistReviewOutputSchema,
  type PanelistReviewOutput,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';
import {
  ClaudeHeterogeneousRunnerAdapter,
  CodexHeterogeneousRunnerAdapter,
  GeminiHeterogeneousRunnerAdapter,
  type SubprocessExecRequest,
  type SubprocessExecutor,
} from './heterogeneous-cli-runner.js';

function makeValidPanelOutput(
  family: 'codex' | 'claude' | 'gemini',
  role: 'code_table_auditor' | 'theory_math_referee' | 'venue_area_chair',
): PanelistReviewOutput {
  return {
    reviewer_role: role,
    runner_family: family,
    model_id: `${family}-test-model`,
    overall_verdict: 'weak_accept',
    summary: 'Clean cold-read review.',
    findings: [],
    checked_off_limits_ids: ['R0-CLOSED'],
  };
}

test('CodexHeterogeneousRunnerAdapter enforces isolated CODEX_HOME, read-only sandbox, stdin prompt, and structured output validation', async () => {
  const calls: SubprocessExecRequest[] = [];
  const fakeExecutor: SubprocessExecutor = async (req) => {
    calls.push(req);
    if (req.args.includes('--version')) {
      return {
        exitCode: 0,
        timedOut: false,
        spawnErrorCode: null,
        spawnErrorMessage: null,
        stdout: 'codex-cli 0.174.0\n',
        stderr: '',
        durationMs: 10,
      };
    }
    const outputFileIndex = req.args.indexOf('-o');
    const outputFilePath = outputFileIndex >= 0 ? req.args[outputFileIndex + 1] : null;
    assert.ok(outputFilePath, 'Codex invocation must pass -o last-message file');
    await writeFile(
      outputFilePath,
      JSON.stringify(makeValidPanelOutput('codex', 'code_table_auditor')),
      'utf8',
    );
    return {
      exitCode: 0,
      timedOut: false,
      spawnErrorCode: null,
      spawnErrorMessage: null,
      stdout: '{"type":"turn.completed","usage":{"input_tokens":500,"output_tokens":120,"cached_input_tokens":80}}\n',
      stderr: '',
      durationMs: 250,
    };
  };

  const adapter = new CodexHeterogeneousRunnerAdapter({
    codexHome: '/tmp/isolated-codex-home',
    executor: fakeExecutor,
  });

  const savedTraces: Array<{ name: string; payload: unknown }> = [];
  const outcome = await adapter.invoke({
    role_slot: 'code_table_auditor',
    sandbox_mode: 'read-only',
    workspace_root: '/tmp/paper-workspace',
    prompt: 'Audit scripts against tables.',
    output_schema: panelistReviewOutputSchema,
    attached_images: ['/tmp/paper-workspace/page-01.png'],
    save_trace: async (name, payload) => {
      savedTraces.push({ name, payload });
      return `rounds/r01/traces/${name}.json`;
    },
  });

  assert.equal(outcome.status, 'succeeded');
  assert.equal(outcome.runner_version, 'codex-cli 0.174.0');
  assert.equal(outcome.usage.input_tokens, 500);
  assert.equal(savedTraces.length, 1);

  const execCall = calls.find((call) => call.args[0] === 'exec');
  assert.ok(execCall);
  assert.equal(execCall.env.CODEX_HOME, '/tmp/isolated-codex-home');
  assert.ok(execCall.args.includes('-s'));
  assert.equal(execCall.args[execCall.args.indexOf('-s') + 1], 'read-only');
  assert.ok(execCall.args.includes('--ephemeral'));
  assert.ok(execCall.args.includes('-i'));
  assert.equal(execCall.stdinText, 'Audit scripts against tables.');
});

test('ClaudeHeterogeneousRunnerAdapter enforces --restricted, --no-session-persistence, read-only tools, and schema validation', async () => {
  const calls: SubprocessExecRequest[] = [];
  const fakeExecutor: SubprocessExecutor = async (req) => {
    calls.push(req);
    if (req.args.includes('--version')) {
      return {
        exitCode: 0,
        timedOut: false,
        spawnErrorCode: null,
        spawnErrorMessage: null,
        stdout: '2.1.289 (Claude Code)\n',
        stderr: '',
        durationMs: 10,
      };
    }
    return {
      exitCode: 0,
      timedOut: false,
      spawnErrorCode: null,
      spawnErrorMessage: null,
      stdout: JSON.stringify({
        is_error: false,
        structured_output: makeValidPanelOutput('claude', 'theory_math_referee'),
        usage: { input_tokens: 900, output_tokens: 300, cache_read_input_tokens: 100 },
      }),
      stderr: '',
      durationMs: 320,
    };
  };

  const adapter = new ClaudeHeterogeneousRunnerAdapter({ executor: fakeExecutor });
  const outcome = await adapter.invoke({
    role_slot: 'theory_math_referee',
    sandbox_mode: 'read-only',
    workspace_root: '/tmp/paper-workspace',
    prompt: 'Verify Theorem 2.3.',
    output_schema: panelistReviewOutputSchema,
    save_trace: async (name) => `rounds/r01/traces/${name}.json`,
  });

  assert.equal(outcome.status, 'succeeded');
  assert.equal(outcome.usage.cached_input_tokens, 100);
  const runCall = calls.find((call) => call.args.includes('--print'));
  assert.ok(runCall);
  assert.ok(runCall.args.includes('--restricted'));
  assert.ok(runCall.args.includes('--no-session-persistence'));
  assert.equal(runCall.args[runCall.args.indexOf('--tools') + 1], 'Read,Grep,Glob');
});

test('GeminiHeterogeneousRunnerAdapter enforces --approval-mode plan for read-only reviewers and classifies quota failures without throwing', async () => {
  const calls: SubprocessExecRequest[] = [];
  const quotaExecutor: SubprocessExecutor = async (req) => {
    calls.push(req);
    if (req.args.includes('--version')) {
      return {
        exitCode: 0,
        timedOut: false,
        spawnErrorCode: null,
        spawnErrorMessage: null,
        stdout: '0.70.0\n',
        stderr: '',
        durationMs: 5,
      };
    }
    return {
      exitCode: 1,
      timedOut: false,
      spawnErrorCode: null,
      spawnErrorMessage: null,
      stdout: '',
      stderr: 'Error 429 RESOURCE_EXHAUSTED: quota exceeded',
      durationMs: 80,
    };
  };

  const adapter = new GeminiHeterogeneousRunnerAdapter({ executor: quotaExecutor });
  const outcome = await adapter.invoke({
    role_slot: 'venue_area_chair',
    sandbox_mode: 'read-only',
    workspace_root: '/tmp/paper-workspace',
    prompt: 'Assess SIGIR borderline readiness.',
    output_schema: panelistReviewOutputSchema,
    save_trace: async (name) => `rounds/r01/traces/${name}.json`,
  });

  assert.equal(outcome.status, 'failed');
  assert.equal(outcome.error_code, 'CLI_AUTH_OR_QUOTA_ERROR');
  assert.equal(outcome.trace_artifact_ref, 'rounds/r01/traces/venue_area_chair_gemini.json');

  const runCall = calls.find((call) => call.args.includes('--approval-mode'));
  assert.ok(runCall);
  assert.equal(runCall.args[runCall.args.indexOf('--approval-mode') + 1], 'plan');
  assert.ok(runCall.args.includes('--skip-trust'));
});

test('Claude and Gemini expired OAuth / missing auth-method errors classify as CLI_AUTH_OR_QUOTA_ERROR', async () => {
  const claudeExpired = new ClaudeHeterogeneousRunnerAdapter({
    executor: async (req) =>
      req.args.includes('--version')
        ? { exitCode: 0, timedOut: false, spawnErrorCode: null, spawnErrorMessage: null, stdout: '2.1.289', stderr: '', durationMs: 5 }
        : {
            exitCode: 1,
            timedOut: false,
            spawnErrorCode: null,
            spawnErrorMessage: null,
            stdout: JSON.stringify({
              is_error: true,
              result: 'Failed to authenticate: OAuth session expired and could not be refreshed',
            }),
            stderr: '',
            durationMs: 25,
          },
  });
  const claudeOut = await claudeExpired.invoke({
    role_slot: 'theory_math_referee',
    sandbox_mode: 'read-only',
    workspace_root: '/tmp/paper-workspace',
    prompt: 'Audit proof.',
    output_schema: panelistReviewOutputSchema,
    save_trace: async (name) => `rounds/r01/traces/${name}.json`,
  });
  assert.equal(claudeOut.status, 'failed');
  assert.equal(claudeOut.error_code, 'CLI_AUTH_OR_QUOTA_ERROR');

  const geminiUnauth = new GeminiHeterogeneousRunnerAdapter({
    executor: async (req) =>
      req.args.includes('--version')
        ? { exitCode: 0, timedOut: false, spawnErrorCode: null, spawnErrorMessage: null, stdout: '0.70.0', stderr: '', durationMs: 5 }
        : {
            exitCode: 41,
            timedOut: false,
            spawnErrorCode: null,
            spawnErrorMessage: null,
            stdout: '',
            stderr: 'Please set an Auth method in your ~/.gemini/settings.json or specify GEMINI_API_KEY',
            durationMs: 20,
          },
  });
  const geminiOut = await geminiUnauth.invoke({
    role_slot: 'venue_area_chair',
    sandbox_mode: 'read-only',
    workspace_root: '/tmp/paper-workspace',
    prompt: 'Review venue fit.',
    output_schema: panelistReviewOutputSchema,
    save_trace: async (name) => `rounds/r01/traces/${name}.json`,
  });
  assert.equal(geminiOut.status, 'failed');
  assert.equal(geminiOut.error_code, 'CLI_AUTH_OR_QUOTA_ERROR');
});
