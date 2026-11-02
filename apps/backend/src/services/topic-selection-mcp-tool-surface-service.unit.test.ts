// T-151 Phase 2 guards. These are the invariants the tool surface exists to hold: a handle only
// reaches its own scope, and the server is the thing that stops an agentic loop.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  TOPIC_SELECTION_MCP_RESEARCH_ROLE_SCOPE,
  TopicSelectionMcpScopeStore,
  createTopicSelectionResearchRoleTools,
  TopicSelectionMcpToolSurfaceService,
  type TopicSelectionMcpToolHandler,
} from './topic-selection-mcp-tool-surface-service.js';

const RESEARCH = 'research_role';
const ORCHESTRATION = 'orchestration';

function surface(): {
  service: TopicSelectionMcpToolSurfaceService;
  scopes: TopicSelectionMcpScopeStore;
  calls: string[];
} {
  const calls: string[] = [];
  const handlers: TopicSelectionMcpToolHandler[] = [
    {
      scope_id: RESEARCH,
      definition: { name: 'list_evidence', description: 'index', inputSchema: { type: 'object' } },
      reads: () => 0,
      run: async () => { calls.push('list_evidence'); return 'EVIDENCE-001 | 12mo'; },
    },
    {
      scope_id: RESEARCH,
      definition: { name: 'read_evidence', description: 'fetch', inputSchema: { type: 'object' } },
      reads: (args) => (Array.isArray(args.ids) ? args.ids.length : 0),
      run: async (args) => {
        calls.push('read_evidence');
        if ((args.ids as string[]).includes('BOOM')) {
          throw new Error('handler exploded');
        }
        return `read ${String((args.ids as string[]).length)}`;
      },
    },
    {
      scope_id: ORCHESTRATION,
      definition: { name: 'request_promotion', description: 'gated write', inputSchema: { type: 'object' } },
      reads: () => 0,
      run: async () => { calls.push('request_promotion'); return 'requested'; },
    },
  ];
  let seq = 0;
  const scopes = new TopicSelectionMcpScopeStore(() => `handle_${++seq}`);
  return { service: new TopicSelectionMcpToolSurfaceService(handlers, scopes), scopes, calls };
}

function researchScope(scopes: TopicSelectionMcpScopeStore, budget = 3) {
  return scopes.mint({
    invocation_attempt_id: 'attempt_1',
    workflow_run_id: 'run_1',
    scope_id: RESEARCH,
    read_budget: budget,
  evidence: [],
  });
}

void test('a research handle cannot reach a tool that advances the workflow', async () => {
  const { service, scopes, calls } = surface();
  const scope = researchScope(scopes);

  const result = await service.call('request_promotion', { handle: scope.handle });

  assert.equal(result.status, 'refused');
  if (result.status !== 'refused') { return; }
  assert.equal(result.refusal, 'SCOPE_MISMATCH');
  // The refusal happens before the handler, so the tool never observed the attempt at all.
  assert.deepEqual(calls, []);
});

void test('a released handle stops working, so it cannot outlive its attempt', async () => {
  const { service, scopes } = surface();
  const scope = researchScope(scopes);
  assert.equal((await service.call('list_evidence', { handle: scope.handle })).status, 'ok');

  scopes.release(scope.handle);

  const after = await service.call('list_evidence', { handle: scope.handle });
  assert.equal(after.status, 'refused');
  if (after.status !== 'refused') { return; }
  assert.equal(after.refusal, 'UNKNOWN_HANDLE');
});

function researchSurface(units: Array<{ id: string; index_fields: Record<string, string | number>; body: string }>, budget = 3) {
  const scopes = new TopicSelectionMcpScopeStore(() => 'handle_research');
  const service = new TopicSelectionMcpToolSurfaceService(createTopicSelectionResearchRoleTools(), scopes);
  const scope = scopes.mint({
    invocation_attempt_id: 'a1',
    workflow_run_id: 'r1',
    scope_id: TOPIC_SELECTION_MCP_RESEARCH_ROLE_SCOPE,
    read_budget: budget,
    evidence: units,
  });
  return { service, scope };
}

const UNITS = [
  { id: 'EVIDENCE-001', index_fields: { followup_months: 3, n: 97 }, body: 'unit one body' },
  { id: 'EVIDENCE-002', index_fields: { followup_months: 24, n: 104 }, body: 'unit two body' },
];

void test('a unit outside the attempt is reported as unavailable, not leaked', async () => {
  const { service, scope } = researchSurface(UNITS);

  const read = await service.call('read_evidence', { handle: scope.handle, ids: ['EVIDENCE-999'] });
  assert.equal(read.status, 'ok');
  if (read.status !== 'ok') { return; }
  // The bundle travels with the handle, so another attempt's evidence is not reachable at all.
  assert.match(read.text, /No evidence unit EVIDENCE-999 is available for this task/);
});

void test('concurrent calls cannot both be served against a budget that covers only one', async () => {
  const { service, scopes } = surface();
  const scope = researchScope(scopes, 1);

  // Both calls pass the remaining-budget check before either handler runs; the reservation is
  // what turns that into exactly one served read.
  const results = await Promise.all([
    service.call('read_evidence', { handle: scope.handle, ids: ['A'] }),
    service.call('read_evidence', { handle: scope.handle, ids: ['B'] }),
  ]);
  assert.deepEqual(results.map((result) => result.status).sort(), ['ok', 'refused']);
  assert.equal(scopes.resolve(scope.handle)?.reads_used, 1);
});

void test('a handler that throws refunds its reservation', async () => {
  const { service, scopes } = surface();
  const scope = researchScope(scopes, 2);

  await assert.rejects(service.call('read_evidence', { handle: scope.handle, ids: ['BOOM'] }), /exploded/);
  assert.equal(scopes.resolve(scope.handle)?.reads_used, 0);
  // The budget is still fully available afterwards.
  assert.equal((await service.call('read_evidence', { handle: scope.handle, ids: ['A', 'B'] })).status, 'ok');
});
