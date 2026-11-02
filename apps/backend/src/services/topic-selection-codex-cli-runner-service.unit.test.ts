// Guards for the codex_cli runner. The App Server child is injected, so these run without a Codex
// installation and without credentials; the live checks re-establish behaviour on a real binary.

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  TopicSelectionCodexCliRunnerService,
  buildCodexThreadConfig,
} from './topic-selection-codex-cli-runner-service.js';
import {
  fakeAppServers,
  type FakeAppServerTurnScript,
} from './test-fixtures/topic-selection-codex-cli-fake-app-server.js';

const SCHEMA = { type: 'object', required: ['verdict'], properties: { verdict: { type: 'string' } } };

const NO_APPROVALS = {
  granular: { sandbox_approval: false, rules: false, skill_approval: false, request_permissions: false, mcp_elicitations: false },
};

async function makeRunner(options: { turn?: FakeAppServerTurnScript; recycle_after?: number } = {}) {
  const home = await mkdtemp(path.join(tmpdir(), 'codex-cli-runner-'));
  const { factory, servers } = fakeAppServers(options.turn);
  const runner = new TopicSelectionCodexCliRunnerService(
    { codex_home: home, model: 'gpt-6-astra', reasoning_effort: 'high', app_server_recycle_after: options.recycle_after },
    factory,
  );
  return { runner, servers, home };
}

void test('codex_cli runner grants only its own MCP servers and disables every unscoped native tool', () => {
  const config = buildCodexThreadConfig([
    { name: 'research', url: 'http://127.0.0.1:3000/topic-selection/mcp' },
    { name: 'local', command: 'node', args: ['/srv/local.mjs'], env: { ATTEMPT: 'a1' } },
  ]);
  // The empirically verified shape: `approve`, not `auto`, is what lets a tool call through.
  assert.deepEqual(config.mcp_servers, {
    research: { url: 'http://127.0.0.1:3000/topic-selection/mcp', default_tools_approval_mode: 'approve' },
    local: { command: 'node', args: ['/srv/local.mjs'], env: { ATTEMPT: 'a1' }, default_tools_approval_mode: 'approve' },
  });
  assert.equal(config.web_search, 'disabled');
  const features = config.features as Record<string, unknown>;
  for (const capability of ['apps', 'shell_tool', 'browser_use', 'computer_use',
    'image_generation', 'view_image', 'multi_agent', 'plugins', 'remote_plugin', 'skill_search', 'skill_mcp_dependency_install', 'hooks']) {
    assert.equal(features?.[capability], false, `${capability} must not bypass product evidence scope`);
  }

  // Codex keys servers as bare TOML keys, so anything else is refused up front.
  assert.throws(() => buildCodexThreadConfig([{ name: 'bad.name]', url: 'http://x' }]), /bare TOML key/);
  assert.throws(() => buildCodexThreadConfig([{ name: 'ok', command: 'node', args: [], env: { 'A B': 'x' } }]), /bare TOML key/);
});

void test('codex_cli runner starts one ephemeral thread per attempt, never resumes or forks, and leaves nothing behind', async () => {
  const { runner, servers, home } = await makeRunner();
  const first = await runner.run({
    prompt: 'first', output_schema: SCHEMA, invocation_attempt_id: 'attempt_1',
    mcp_servers: [{ name: 'research', url: 'http://127.0.0.1:1/mcp' }],
  });
  const second = await runner.run({ prompt: 'second', output_schema: SCHEMA, invocation_attempt_id: 'attempt_2' });

  // One child serves both attempts; each attempt is its own ephemeral thread, closed with the attempt.
  assert.equal(servers.length, 1);
  const server = servers[0]!;
  assert.equal(server.thread_starts.length, 2);
  for (const start of server.thread_starts) {
    assert.equal(start.ephemeral, true);
    assert.equal(start.sandbox, 'read-only');
    assert.deepEqual(start.approvalPolicy, NO_APPROVALS);
    assert.equal(start.model, 'gpt-6-astra');
    // Each attempt works in its own scratch directory, removed afterwards; the home is never one.
    assert.notEqual(start.cwd, home);
    assert.ok(!existsSync(start.cwd!));
  }
  assert.deepEqual(server.thread_starts[0]!.config, buildCodexThreadConfig([{ name: 'research', url: 'http://127.0.0.1:1/mcp' }]));
  assert.deepEqual(server.thread_starts[1]!.config, buildCodexThreadConfig([]));
  assert.deepEqual(server.turns.map((turn) => turn.input), [
    [{ type: 'text', text: 'first', text_elements: [] }],
    [{ type: 'text', text: 'second', text_elements: [] }],
  ]);
  assert.ok(server.turns.every((turn) => turn.outputSchema === SCHEMA && turn.effort === 'high'));
  assert.ok(!server.methods.some((method) => method === 'thread/resume' || method === 'thread/fork'));
  assert.equal(server.methods.filter((method) => method === 'thread/unsubscribe').length, 2);
  // The home holds the credential; a run never writes into it.
  assert.deepEqual(await readdir(home), []);

  assert.equal(first.status, 'succeeded');
  assert.equal(second.status, 'succeeded');
  if (first.status !== 'succeeded' || second.status !== 'succeeded') { return; }
  assert.notEqual(first.thread_id, second.thread_id);
  // The isolation proof is what the server answered, not what the configuration said.
  assert.equal(first.codex_home, home);
});

void test('codex_cli runner replaces a child at the recycle bound exactly once under concurrent attempts, and shares one spawn', async () => {
  const { runner, servers } = await makeRunner({ recycle_after: 2 });
  // Two concurrent first attempts share the one spawn.
  await Promise.all([
    runner.run({ prompt: 'first', output_schema: SCHEMA, invocation_attempt_id: 'attempt_1' }),
    runner.run({ prompt: 'second', output_schema: SCHEMA, invocation_attempt_id: 'attempt_2' }),
  ]);
  assert.equal(servers.length, 1);
  assert.equal(servers[0]!.thread_starts.length, 2);

  // Both see the first child at its bound; exactly one replacement is spawned and serves both.
  const outcomes = await Promise.all([
    runner.run({ prompt: 'third', output_schema: SCHEMA, invocation_attempt_id: 'attempt_3' }),
    runner.run({ prompt: 'fourth', output_schema: SCHEMA, invocation_attempt_id: 'attempt_4' }),
  ]);
  assert.ok(outcomes.every((outcome) => outcome.status === 'succeeded'));
  assert.equal(servers.length, 2);
  assert.equal(servers[1]!.thread_starts.length, 2);
  assert.equal(servers[0]!.closed, true);
  await runner.shutdown();
  assert.equal(servers[1]!.closed, true);
});
