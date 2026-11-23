import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  assertPathOutsideStaticRoots,
  N7ProtectedAccessError,
  readUnprotectedFile,
  readUnprotectedFileWithIdentity,
  readUnprotectedFileWithInputRevalidation,
  registerN7ProtectedIdentity,
  reservePathInProtocol,
  releasePathReservation,
} from '@paper-engineering-assistant/shared/research-lifecycle/n7-protected-access-guard';
import { buildApp, getBackendAppControl } from '../app.js';
import {
  DESKTOP_PRIVILEGED_TOKEN_HEADER,
  DesktopPrivilegedAuthManager,
} from '../services/desktop-privileged-auth.js';
import { validateBrokerAdvanceRequest } from '../services/paper-workspace-operator-adapter.js';
import { InMemoryPaperWorkspaceRepository } from '../repositories/in-memory-paper-workspace-repository.js';

const tmpDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
});

describe('Slice 3.2 — Shared pure-ESM N7 guard, Fastify security boundary, and Operator Broker', () => {
  it('blocks N7 protected paths, hardlink inode aliases, symlinks, static-root leakage, and input revalidation drift', async () => {
    const root = await makeTempDir('t158-n7-guard-');
    const journalPath = path.join(root, 'n7-journal.jsonl');
    const secretFile = path.join(root, 'heldout-confirmation.json');
    const hardlinkAlias = path.join(root, 'innocent-copy.json');
    const normalFile = path.join(root, 'normal.txt');
    const symlinkToNormal = path.join(root, 'link-normal.txt');
    const repoRoot = path.join(root, 'repo');

    await fs.mkdir(repoRoot, { recursive: true });
    await fs.writeFile(secretFile, '{"score": 0.99}\n', 'utf8');
    await fs.writeFile(normalFile, 'hello workspace\n', 'utf8');
    await fs.link(secretFile, hardlinkAlias);
    await fs.symlink(normalFile, symlinkToNormal);

    // 1. Register N7 protected target into sibling .<basename>.identities.json
    const reg = await registerN7ProtectedIdentity(secretFile, {
      journalPath,
      staticRoots: [repoRoot],
    });
    assert.ok(reg && reg.fileId);

    // 2. Direct path read blocked
    await assert.rejects(
      () => readUnprotectedFile(secretFile, { journalPath }),
      (err: unknown) =>
        err instanceof N7ProtectedAccessError && err.code === 'N7_PROTECTED_PATH_ACCESS_DENIED',
    );

    // 3. Hardlink alias read blocked via dev:ino inode verification!
    await assert.rejects(
      () => readUnprotectedFile(hardlinkAlias, { journalPath }),
      (err: unknown) =>
        err instanceof N7ProtectedAccessError && err.code === 'N7_PROTECTED_PATH_ACCESS_DENIED',
    );

    // 4. Symlink blocked via O_NOFOLLOW
    await assert.rejects(
      () => readUnprotectedFile(symlinkToNormal, { journalPath }),
      (err: unknown) =>
        err instanceof N7ProtectedAccessError && err.code === 'N7_SYMLINK_REJECTED',
    );

    // 5. Normal unprotected file succeeds and returns identity
    const normalRead = await readUnprotectedFileWithIdentity(normalFile, { journalPath });
    assert.equal(normalRead.content.toString('utf8'), 'hello workspace\n');

    // 6. Snapshot input revalidation rejects if an input inode later becomes N7 protected
    await assert.rejects(
      () =>
        readUnprotectedFileWithInputRevalidation(
          normalFile,
          [{ canonicalPath: hardlinkAlias, fileId: reg.fileId! }],
          { journalPath },
        ),
      (err: unknown) =>
        err instanceof N7ProtectedAccessError && err.code === 'N7_PROTECTED_PATH_ACCESS_DENIED',
    );

    // 7. Static root containment check blocks N7/runtime inside repo root
    assert.throws(
      () => assertPathOutsideStaticRoots(path.join(repoRoot, 'runtime'), [repoRoot]),
      (err: unknown) =>
        err instanceof N7ProtectedAccessError
        && err.code === 'N7_MANAGED_PATH_IN_STATIC_SERVING_ROOT',
    );

    // 8. Cross-process path reservation protocol blocks overlapping paths
    const runtimeDir = path.join(root, 'runtime');
    const wsA = path.join(root, 'ws-a');
    await fs.mkdir(wsA, { recursive: true });
    await reservePathInProtocol(
      { ownerId: 'ws_1', kind: 'workspace_dir', path: wsA },
      { runtimeDir },
    );
    await assert.rejects(
      () =>
        reservePathInProtocol(
          { ownerId: 'ws_2', kind: 'workspace_dir', path: path.join(wsA, 'nested') },
          { runtimeDir },
        ),
      (err: unknown) =>
        err instanceof N7ProtectedAccessError && err.code === 'N7_PATH_RESERVATION_CONFLICT',
    );
    await releasePathReservation('ws_1', 'workspace_dir', { runtimeDir });
  });

  it('rejects forbidden smuggled keys and max_steps != 1 in Broker advance whitelist', () => {
    const valid = validateBrokerAdvanceRequest({
      workflow_run_id: 'wf_1',
      expected_target_node_id: 'topic-selection.v1b.plan-research-slices.v1',
      expected_source_hash: 'a'.repeat(64),
      max_steps: 1,
    });
    assert.equal(valid.max_steps, 1);

    assert.throws(
      () =>
        validateBrokerAdvanceRequest({
          workflow_run_id: 'wf_1',
          expected_target_node_id: 'N4',
          expected_source_hash: 'h',
          bootstrap_request: { fake: true },
        }),
      /forbids caller-supplied field/i,
    );

    assert.throws(
      () =>
        validateBrokerAdvanceRequest({
          workflow_run_id: 'wf_1',
          expected_target_node_id: 'N7',
          expected_source_hash: 'h',
          execution_spec: { execution_mode: 'codex_cli', refinement_payload: { actor: { actor_type: 'human' } } },
        }),
      /forbids caller-supplied field/i,
    );

    assert.throws(
      () =>
        validateBrokerAdvanceRequest({
          workflow_run_id: 'wf_1',
          expected_target_node_id: 'N4',
          expected_source_hash: 'h',
          max_steps: 3,
        }),
      /max_steps: 1/i,
    );
  });

  it('enforces Fastify DNS-rebinding Host check, browser-write block, audited GET whitelist, and browser_fallback isolation', async () => {
    const root = await makeTempDir('t158-sec-http-');
    const wsDir = path.join(root, 'paper-sec');
    const dataRoot = path.join(root, 'data-root');
    const repoRoot = path.join(root, 'repo-root');
    await fs.mkdir(repoRoot, { recursive: true });

    const authManager = new DesktopPrivilegedAuthManager({
      repoRoot,
      env: { ...process.env, PAPER_ENGINEER_LOCAL_DATA_ROOT: dataRoot },
    });
    const tokenFile = await authManager.publishForListener('127.0.0.1', 3000);
    const tokenJson = JSON.parse(await fs.readFile(tokenFile, 'utf8'));
    assert.equal(tokenJson.token, authManager.getToken());

    const app = buildApp({
      backgroundWorkEnabled: false,
      loopbackSecurityGuardEnabled: true,
      loopbackBoundPort: 3000,
      devServerPort: 5173,
      privilegedAuthManager: authManager,
    });

    try {
      // 1. DNS-rebinding Host header rejected even on GET /paper-workspaces
      const dnsRebindRes = await app.inject({
        method: 'GET',
        url: '/paper-workspaces',
        headers: { host: 'attacker.example:3000' },
      });
      assert.equal(dnsRebindRes.statusCode, 403);

      // 2. Browser-originated POST to native route rejected unconditionally
      const nativePostRes = await app.inject({
        method: 'POST',
        url: '/title-cards',
        headers: {
          host: '127.0.0.1:3000',
          origin: 'http://127.0.0.1:5173',
          'sec-fetch-site': 'same-origin',
        },
        payload: { working_title: 'Evil', brief: 'Evil' },
      });
      assert.equal(nativePostRes.statusCode, 403);

      // 3. Browser GET outside audited zero-write whitelist blocked (even with Sec-Fetch-Site: none)
      const nonWhitelistedGet = await app.inject({
        method: 'GET',
        url: '/literature/lit_abc/content-processing',
        headers: {
          host: '127.0.0.1:3000',
          'sec-fetch-site': 'none',
          'sec-fetch-mode': 'navigate',
        },
      });
      assert.equal(nonWhitelistedGet.statusCode, 403);

      // 4. Create workspace from trusted desktop (node:http -> no browser headers)
      const createRes = await app.inject({
        method: 'POST',
        url: '/paper-workspaces',
        headers: {
          host: '127.0.0.1:3000',
          [DESKTOP_PRIVILEGED_TOKEN_HEADER]: authManager.getToken(),
        },
        payload: {
          display_title: '安全边界测试论文',
          workspace_dir: wsDir,
        },
      });
      assert.equal(createRes.statusCode, 201, createRes.body);
      const { workspace, thread } = createRes.json();

      // 5. Audited whitelisted browser GET succeeds
      const whitelistedGet = await app.inject({
        method: 'GET',
        url: `/paper-workspaces/${workspace.id}/projection`,
        headers: {
          host: '127.0.0.1:3000',
          origin: 'http://127.0.0.1:5173',
          'sec-fetch-site': 'same-origin',
        },
      });
      assert.equal(whitelistedGet.statusCode, 200);

      // 6. Browser fallback turn from exact same-origin dev server is clamped to discuss_only
      const fallbackTurn = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers: {
          host: '127.0.0.1:3000',
          origin: 'http://127.0.0.1:5173',
          'sec-fetch-site': 'same-origin',
        },
        payload: {
          content_markdown: '起草 notes/blocked.md',
          autonomy_mode: 'stop_at_human_gates',
        },
      });
      assert.equal(fallbackTurn.statusCode, 201, fallbackTurn.body);
      assert.equal(fallbackTurn.json().clamped_autonomy_mode, 'discuss_only');
      assert.equal(fallbackTurn.json().pending_proposal_id, null);

      // 7. Browser fallback from cross-site origin is rejected
      const evilTurn = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers: {
          host: '127.0.0.1:3000',
          origin: 'https://evil.example',
          'sec-fetch-site': 'cross-site',
        },
        payload: { content_markdown: 'hi' },
      });
      assert.equal(evilTurn.statusCode, 403);

      // 8. Desktop-privileged turn creates a workspace_write_confirm proposal; approval requires token!
      const desktopTurn = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers: {
          host: '127.0.0.1:3000',
          [DESKTOP_PRIVILEGED_TOKEN_HEADER]: authManager.getToken(),
        },
        payload: {
          content_markdown: '起草 notes/outline.md',
          autonomy_mode: 'stop_at_human_gates',
        },
      });
      assert.equal(desktopTurn.statusCode, 201, desktopTurn.body);
      const proposalId = desktopTurn.json().pending_proposal_id as string;
      assert.ok(proposalId);

      // Approve WITHOUT token -> 403
      const unauthApprove = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/proposals/${proposalId}/approve`,
        headers: { host: '127.0.0.1:3000' },
        payload: {},
      });
      assert.equal(unauthApprove.statusCode, 403);

      // Approve WITH token -> atomic write + diff snapshot recorded!
      const authApprove = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/proposals/${proposalId}/approve`,
        headers: {
          host: '127.0.0.1:3000',
          [DESKTOP_PRIVILEGED_TOKEN_HEADER]: authManager.getToken(),
        },
        payload: {},
      });
      assert.equal(authApprove.statusCode, 200, authApprove.body);
      assert.equal(authApprove.json().proposal.status, 'consumed');
      assert.equal(authApprove.json().diff_snapshot.rel_path, 'notes/outline.md');

      const diskText = await fs.readFile(path.join(wsDir, 'notes/outline.md'), 'utf8');
      assert.ok(diskText.includes('安全边界测试论文'));

      // 9. SSE replay endpoint streams monotonic events
      const sseRes = await app.inject({
        method: 'GET',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/events?after_seq=0&once=1`,
        headers: { host: '127.0.0.1:3000' },
      });
      assert.equal(sseRes.statusCode, 200);
      assert.ok(sseRes.body.includes('event: workspace_file_written'));

      // 10. Privileged BibTeX import parser parses safely and requires token
      const bibFile = path.join(root, 'sample.bib');
      await fs.writeFile(
        bibFile,
        '@article{smith2025, title={Robust Multi-Hop Retrieval}, author={Alice Smith and Bob Lee}, year={2025}, doi={10.1000/test}}\n',
        'utf8',
      );
      const unauthBib = await app.inject({
        method: 'POST',
        url: '/paper-workspaces/literature-intake/parse-import-file',
        headers: { host: '127.0.0.1:3000' },
        payload: { file_path: bibFile },
      });
      assert.equal(unauthBib.statusCode, 403);

      const authBib = await app.inject({
        method: 'POST',
        url: '/paper-workspaces/literature-intake/parse-import-file',
        headers: {
          host: '127.0.0.1:3000',
          [DESKTOP_PRIVILEGED_TOKEN_HEADER]: authManager.getToken(),
        },
        payload: { file_path: bibFile },
      });
      assert.equal(authBib.statusCode, 200);
      assert.equal(authBib.json().format, 'bibtex');
      assert.equal(authBib.json().items[0].title, 'Robust Multi-Hop Retrieval');
      assert.deepEqual(authBib.json().items[0].authors, ['Alice Smith', 'Bob Lee']);
    } finally {
      await app.close();
      // Pairing file must be cleanly revoked on close
      await assert.rejects(() => fs.access(tokenFile));
    }
  });

  it('never exempts HUMAN_DECISION_BOUNDARY_REACHED on workflow_continuing proposal approval and leaves proposal unconsumed', async () => {
    const root = await makeTempDir('t158-envelope-');
    const wsDir = path.join(root, 'paper-env');
    const repo = new InMemoryPaperWorkspaceRepository();
    let evalCalls = 0;

    const app = buildApp({
      backgroundWorkEnabled: false,
      paperWorkspaceRepository: repo,
      evaluateContinuationEnvelope: async ({ attempt }) => {
        evalCalls += 1;
        if (attempt === 0) {
          return { decision: 'refresh_envelope', blockers: ['ENVELOPE_STALE'] };
        }
        return {
          decision: 'stop_for_human',
          blockers: ['CONFIRMATION_REQUIRED_EFFECT', 'HUMAN_DECISION_BOUNDARY_REACHED'],
        };
      },
    });
    const control = getBackendAppControl(app);

    try {
      const createRes = await app.inject({
        method: 'POST',
        url: '/paper-workspaces',
        payload: { display_title: 'Envelope Boundary Test', workspace_dir: wsDir },
      });
      const { workspace, thread } = createRes.json();
      const now = new Date().toISOString();
      const run = await repo.createOperatorRun({
        id: 'run_env_1',
        workspace_id: workspace.id,
        thread_id: thread.id,
        origin_channel: 'desktop_privileged',
        provider: 'codex',
        run_status: 'waiting_human',
        now,
      });
      const prop = await repo.createPendingProposal({
        id: 'prop_env_1',
        workspace_id: workspace.id,
        thread_id: thread.id,
        operator_run_id: run.id,
        proposal_kind: 'domain_action_confirm',
        command_class: 'workflow_continuing',
        target_action_scope: 'topic_selection.advance_single_step',
        payload: { workflow_run_id: 'wf_1' },
        source_hash: 'h'.repeat(64),
        now,
      });

      const approveRes = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/proposals/${prop.id}/approve`,
        headers: { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: control.privilegedAuth.getToken() },
        payload: {},
      });
      assert.equal(approveRes.statusCode, 409);
      assert.equal(evalCalls, 2); // Auto-refreshed ENVELOPE_STALE once, then hit HUMAN_DECISION_BOUNDARY_REACHED
      const reloaded = await repo.findPendingProposalById(prop.id);
      assert.equal(reloaded?.status, 'pending'); // MUST stay unconsumed!

      // Also verify browser_fallback cannot interrupt a desktop_privileged running run
      const activeRun = await repo.createOperatorRun({
        id: 'run_priv_active',
        workspace_id: workspace.id,
        thread_id: thread.id,
        origin_channel: 'desktop_privileged',
        provider: 'codex',
        run_status: 'running',
        now,
      });
      assert.equal(activeRun.origin_channel, 'desktop_privileged');
      const interruptRes = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/interrupt`,
        // No privileged token -> browser_fallback
      });
      assert.equal(interruptRes.statusCode, 403);
    } finally {
      await app.close();
    }
  });
});
