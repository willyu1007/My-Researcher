// T-151 Phase 2 protocol guards. The load-bearing one is equivalence: if a tool can behave
// differently depending on which revision reached it, the shim has stopped being a translation and
// become a second implementation.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  TOPIC_SELECTION_MCP_NATIVE_REVISION,
  TopicSelectionMcpProtocolService,
} from './topic-selection-mcp-protocol-service.js';
import {
  TopicSelectionMcpScopeStore,
  TopicSelectionMcpToolSurfaceService,
  type TopicSelectionMcpToolHandler,
} from './topic-selection-mcp-tool-surface-service.js';

const RESEARCH = 'research_role';

function makeProtocol() {
  const handlers: TopicSelectionMcpToolHandler[] = [{
    scope_id: RESEARCH,
    definition: { name: 'read_evidence', description: 'fetch', inputSchema: { type: 'object' } },
    reads: (args) => (Array.isArray(args.ids) ? args.ids.length : 0),
    run: async (args) => `read ${(args.ids as string[]).join(',')}`,
  }];
  let seq = 0;
  const scopes = new TopicSelectionMcpScopeStore(() => `handle_${++seq}`);
  const surface = new TopicSelectionMcpToolSurfaceService(handlers, scopes);
  return { protocol: new TopicSelectionMcpProtocolService(surface), scopes };
}

const nativeMeta = { _meta: { 'io.modelcontextprotocol/protocolVersion': TOPIC_SELECTION_MCP_NATIVE_REVISION } };

function resultOf(response: unknown): Record<string, unknown> {
  assert.ok(response && typeof response === 'object' && 'result' in response);
  return (response as { result: Record<string, unknown> }).result;
}

void test('the same tool call returns the same content natively and through the shim', async () => {
  const { protocol, scopes } = makeProtocol();
  const scope = scopes.mint({
    invocation_attempt_id: 'a1', workflow_run_id: 'r1', scope_id: RESEARCH, read_budget: 10, evidence: [],
  });
  const args = { name: 'read_evidence', arguments: { handle: scope.handle, ids: ['A', 'B'] } };

  const shim = resultOf(await protocol.handle({ id: 1, method: 'tools/call', params: args }));
  const native = resultOf(await protocol.handle({ id: 2, method: 'tools/call', params: { ...args, ...nativeMeta } }));

  assert.deepEqual(shim.content, native.content);
  assert.equal(shim.isError, native.isError);
  // The envelope is the only difference: the current revision requires resultType on every result,
  // and clients of the older revisions must treat its absence as complete.
  assert.equal(shim.resultType, undefined);
  assert.equal(native.resultType, 'complete');
});
