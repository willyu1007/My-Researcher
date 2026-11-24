import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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
  writeUnprotectedFileAtomically,
} from '@paper-engineering-assistant/shared/research-lifecycle/n7-protected-access-guard';
import { buildApp, getBackendAppControl } from '../app.js';
import {
  DESKTOP_PRIVILEGED_TOKEN_HEADER,
  DesktopPrivilegedAuthManager,
} from '../services/desktop-privileged-auth.js';
import {
  CodexWorkspaceOperatorAdapter,
  validateBrokerAdvanceRequest,
  type CodexWorkspaceCliRunner,
} from '../services/paper-workspace-operator-adapter.js';
import { InMemoryPaperWorkspaceRepository } from '../repositories/in-memory-paper-workspace-repository.js';
import { InMemoryLiteratureRepository } from '../repositories/in-memory-literature-repository.js';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { LiteratureFlowArtifactRuntime } from '../services/literature-flow/literature-flow-artifact-runtime.js';
import { PaperWorkspaceProjectionService } from '../services/paper-workspace-projection-service.js';
import { PaperWorkspaceService } from '../services/paper-workspace-service.js';
import {
  PaperWorkspaceWorkflowOrchestratorService,
  type PaperWorkspaceWorkflowOrchestratorDeps,
} from '../services/paper-workspace-workflow-orchestrator.js';
import { TopicSelectionControlPlaneService } from '../services/topic-selection-control-plane-service.js';
import { executeClaimedCodexAttempt } from '../services/topic-selection-codex-attempt-service.js';
import { canonicalHash } from '../services/topic-selection-v1b-harness-authority-hash.js';
import { sha256Text, stableStringify } from '../services/literature-content-processing-utils.js';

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

    const scriptedCodexRunner: CodexWorkspaceCliRunner = {
      async run(input) {
        const latestUserPart = input.prompt.split('Current user message:').pop() ?? input.prompt;
        const writeMatch = latestUserPart.match(/起草\s+([A-Za-z0-9_./-]+\.md)/);
        const relPath = writeMatch ? writeMatch[1] : null;
        return {
          status: 'succeeded',
          runner_version: 'codex-test-1.0',
          codex_home: '/tmp/test-codex-home',
          thread_id: 'real_codex_thread_sec_1',
          final_message: JSON.stringify({
            assistant_markdown: relPath
              ? `已为你起草 \`${relPath}\`（安全边界测试论文）。`
              : '已核对当前论文进度，可以继续讨论。',
            proposed_action: relPath
              ? {
                  kind: 'workspace_write',
                  summary: `写入 ${relPath}`,
                  rel_path: relPath,
                  content: '# 安全边界测试论文\n\n由真实 Codex CLI 输出的草稿。\n',
                  workflow_run_id: null,
                  retry_node_id: null,
                }
              : {
                  kind: 'none',
                  summary: '',
                  rel_path: null,
                  content: null,
                  workflow_run_id: null,
                  retry_node_id: null,
                },
          }),
          usage: null,
          tool_calls: [],
          trace_events: [],
        };
      },
    };

    const app = buildApp({
      backgroundWorkEnabled: false,
      loopbackSecurityGuardEnabled: true,
      loopbackBoundPort: 3000,
      devServerPort: 5173,
      privilegedAuthManager: authManager,
      paperWorkspaceOperatorAdapter: new CodexWorkspaceOperatorAdapter({
        codexCliRunner: scriptedCodexRunner,
      }),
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

  it('fails closed without Codex CLI, claims concurrent turns atomically, reconciles native claims, avoids orphan title cards, and honors registrationSeq', async () => {
    const root = await makeTempDir('t158-batch-ab-');
    const wsDir = path.join(root, 'paper-ab');
    const wsOverlapDir = path.join(wsDir, 'child');

    // 1. Unconfigured Codex operator fails closed (503 CODEX_OPERATOR_NOT_CONFIGURED, never synthetic template)
    const unconfiguredApp = buildApp({
      backgroundWorkEnabled: false,
      topicSelectionCodexCli: null,
    });
    const unconfiguredControl = getBackendAppControl(unconfiguredApp);
    try {
      const created = await unconfiguredApp.inject({
        method: 'POST',
        url: '/paper-workspaces',
        payload: { display_title: '真实 Codex 校验论文', workspace_dir: wsDir },
      });
      assert.equal(created.statusCode, 201, created.body);
      const { workspace, thread } = created.json();
      // P2-2: real literature_topic_id automatically created & bound!
      assert.ok(workspace.literature_topic_id && workspace.literature_topic_id.startsWith('TOPIC-'));

      const turnRes = await unconfiguredApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers: { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: unconfiguredControl.privilegedAuth.getToken() },
        payload: { content_markdown: '帮我推进选题', autonomy_mode: 'stop_at_human_gates' },
      });
      assert.equal(turnRes.statusCode, 503, turnRes.body);
      assert.equal(turnRes.json().error.code, 'CODEX_OPERATOR_NOT_CONFIGURED');

      // 2. P1-14 + R4-P2-4: Unsupported claim dispositions return 400; valid disposition on nonexistent claim returns 404
      const unsupportedDispRes = await unconfiguredApp.inject({
        method: 'POST',
        url: '/paper-workspaces/native-codex-claims/nonexistent_claim_id/reconcile',
        headers: { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: unconfiguredControl.privilegedAuth.getToken() },
        payload: { disposition: 'mark_failed_recoverable', rationale: 'Unsupported disposition.' },
      });
      assert.equal(unsupportedDispRes.statusCode, 400, unsupportedDispRes.body);

      const badClaimRes = await unconfiguredApp.inject({
        method: 'POST',
        url: '/paper-workspaces/native-codex-claims/nonexistent_claim_id/reconcile',
        headers: { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: unconfiguredControl.privilegedAuth.getToken() },
        payload: { disposition: 'mark_failed_terminal', rationale: 'Verified absent in logs.' },
      });
      assert.equal(badClaimRes.statusCode, 404, badClaimRes.body);

      // 3. P2-8: Overlapping createWorkspace returns 409 and leaves ZERO orphan TitleCards!
      const cardsBefore = (await unconfiguredApp.inject({ method: 'GET', url: '/title-cards' })).json().items.length;
      const overlapRes = await unconfiguredApp.inject({
        method: 'POST',
        url: '/paper-workspaces',
        payload: { display_title: '冲突目录论文', workspace_dir: wsOverlapDir },
      });
      assert.equal(overlapRes.statusCode, 409);
      const cardsAfter = (await unconfiguredApp.inject({ method: 'GET', url: '/title-cards' })).json().items.length;
      assert.equal(cardsAfter, cardsBefore);
    } finally {
      await unconfiguredApp.close();
    }

    // 4. P1-12: Simultaneous /turns on an idle thread claim atomically (only 1 succeeds, other gets 409)
    let releaseFirstTurn: (() => void) | null = null;
    const firstTurnGate = new Promise<void>((resolve) => {
      releaseFirstTurn = resolve;
    });
    const slowCodexRunner: CodexWorkspaceCliRunner = {
      async run() {
        await firstTurnGate;
        return {
          status: 'succeeded',
          runner_version: 'codex-test-1.0',
          codex_home: '/tmp/test-codex-home',
          thread_id: 'real_codex_thread_race_1',
          final_message: JSON.stringify({
            assistant_markdown: '完成并发测试回合。',
            proposed_action: {
              kind: 'none',
              summary: '',
              rel_path: null,
              content: null,
              workflow_run_id: null,
              retry_node_id: null,
            },
          }),
          usage: null,
          tool_calls: [],
          trace_events: [],
        };
      },
    };
    const raceDir = path.join(root, 'paper-race');
    const raceApp = buildApp({
      backgroundWorkEnabled: false,
      paperWorkspaceOperatorAdapter: new CodexWorkspaceOperatorAdapter({
        codexCliRunner: slowCodexRunner,
      }),
    });
    const raceControl = getBackendAppControl(raceApp);
    try {
      const created = await raceApp.inject({
        method: 'POST',
        url: '/paper-workspaces',
        payload: { display_title: '并发占用测试', workspace_dir: raceDir },
      });
      const { workspace, thread } = created.json();
      const headers = { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: raceControl.privilegedAuth.getToken() };
      const p1 = raceApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers,
        payload: { content_markdown: 'Turn 1', autonomy_mode: 'stop_at_human_gates' },
      });
      const p2 = raceApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers,
        payload: { content_markdown: 'Turn 2', autonomy_mode: 'stop_at_human_gates' },
      });
      // Release first turn shortly after both requests enter
      setTimeout(() => releaseFirstTurn?.(), 30);
      const [r1, r2] = await Promise.all([p1, p2]);
      const statuses = [r1.statusCode, r2.statusCode].sort();
      assert.deepEqual(statuses, [201, 409]);
    } finally {
      await raceApp.close();
    }

    // 5. P1-7: evaluateDeleteEligibility fails closed on read errors & resolves live bridge -> PI work orders
    const wsRepo = new InMemoryPaperWorkspaceRepository();
    const failClosedProjection = new PaperWorkspaceProjectionService({
      workspaceRepo: wsRepo,
      titleCardReader: {
        async getTitleCard() {
          throw new Error('DB read error');
        },
      },
    });
    const wsFake = {
      id: 'pw_fc_1',
      display_title: 'Fail Closed Check',
      workspace_dir: '/tmp/fc',
      shelf_status: 'active' as const,
      lineage_kind: 'topic_card' as const,
      title_card_id: 'tc_1',
      literature_topic_id: null,
      accepted_bridge_id: null,
      paper_project_id: null,
      implementation_project_id: null,
      adopted_waiting_workflow_run_id: null,
      default_provider: 'codex' as const,
      default_autonomy_mode: 'stop_at_human_gates' as const,
      last_active_thread_id: null,
      archived_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const elig = await failClosedProjection.evaluateDeleteEligibility(wsFake);
    assert.equal(elig.can_delete, false);
    assert.ok(elig.blocked_reason_codes.includes('DELETE_ELIGIBILITY_UNVERIFIED'));

    // 6. P2-5: registrationSeq selects newer registered fulltext even if older asset has newer updatedAt
    const litRepo = new InMemoryLiteratureRepository();
    const oldFile = path.join(root, 'old.txt');
    const newFile = path.join(root, 'new.txt');
    await fs.writeFile(oldFile, 'OLD FULLTEXT BODY CONTENT FOR TESTING', 'utf8');
    await fs.writeFile(newFile, 'NEW AUTHORITATIVE FULLTEXT BODY CONTENT', 'utf8');
    const nowIso = new Date().toISOString();
    const lit = await litRepo.createLiterature({
      id: 'lit_seq_1',
      title: 'Seq Ordering Test',
      abstractText: 'Abstract',
      keyContentDigest: null,
      authors: ['Alice'],
      year: 2025,
      doiNormalized: null,
      arxivId: null,
      normalizedTitle: 'seq ordering test',
      titleAuthorsYearHash: 'hash_seq_1',
      rightsClass: 'OA',
      tags: [],
      activeEmbeddingVersionId: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    const firstAsset = (await litRepo.upsertContentAsset({
      id: 'asset_old',
      literatureId: lit.id,
      assetKind: 'raw_fulltext',
      sourceKind: 'local_path',
      localPath: oldFile,
      checksum: 'sha_old',
      mimeType: 'text/plain',
      byteSize: 37,
      rightsClass: 'OA',
      status: 'registered',
      metadata: {},
      createdAt: nowIso,
      updatedAt: nowIso,
    })).record;
    const secondAsset = (await litRepo.upsertContentAsset({
      id: 'asset_new',
      literatureId: lit.id,
      assetKind: 'raw_fulltext',
      sourceKind: 'local_path',
      localPath: newFile,
      checksum: 'sha_new',
      mimeType: 'text/plain',
      byteSize: 39,
      rightsClass: 'OA',
      status: 'registered',
      metadata: {},
      createdAt: nowIso,
      updatedAt: nowIso,
    })).record;
    assert.ok(BigInt(secondAsset.registrationSeq!) > BigInt(firstAsset.registrationSeq!));
    // Simulate a worker status-only update on the OLDER asset with a much newer updatedAt
    const updatedOld = (await litRepo.upsertContentAsset({
      ...firstAsset,
      status: 'ready',
      updatedAt: '2099-01-01T00:00:00.000Z',
    })).record;
    assert.equal(updatedOld.registrationSeq, firstAsset.registrationSeq);
    const runtime = new LiteratureFlowArtifactRuntime(litRepo, {
      refreshPipelineState: async () => {
        const existing = await litRepo.findPipelineStateByLiteratureId(lit.id);
        return existing ?? {
          id: 'ps_1',
          literatureId: lit.id,
          citationComplete: true,
          abstractReady: true,
          keyContentReady: false,
          dedupStatus: 'unique',
          updatedAt: nowIso,
        };
      },
    });
    const prep = await runtime.ensureFulltextPreprocessed(lit);
    assert.equal(prep.ready, true);
    if (prep.ready) {
      assert.equal(prep.sourceAssetId, secondAsset.id);
    }
  });

  it('Round-2 Batch R2-A/B hardening: workflow_advance bootstrap & drift, history forwarding, run ownership, N7 asset block, symlink rejection, bad pairing token, Last-Event-ID, and legacy import metadata', async () => {
    const root = await makeTempDir('t158-r2-ab-');
    const wsDir = path.join(root, 'paper-r2');
    const externalDir = path.join(root, 'external-secret');
    await fs.mkdir(wsDir, { recursive: true });
    await fs.mkdir(externalDir, { recursive: true });
    await fs.symlink(externalDir, path.join(wsDir, 'escape-link'));

    const capturedPrompts: string[] = [];
    const runner: CodexWorkspaceCliRunner = {
      async run(input) {
        capturedPrompts.push(input.prompt);
        const latestUser = input.prompt.split('Current user message:').pop() ?? input.prompt;
        if (latestUser.includes('推进工作流')) {
          return {
            status: 'succeeded',
            runner_version: 'codex-test-r2',
            codex_home: '/tmp/test-codex-home',
            thread_id: 'codex_r2_thread_1',
            final_message: JSON.stringify({
              assistant_markdown: '已准备推进当前研究阶段，请确认执行。',
              proposed_action: {
                kind: 'workflow_advance',
                summary: '初始化当前论文的选题种子',
                rel_path: null,
                content: null,
                workflow_run_id: null,
                retry_node_id: null,
              },
            }),
            usage: null,
            tool_calls: [],
            trace_events: [],
          };
        }
        if (latestUser.includes('写逃逸文件')) {
          return {
            status: 'succeeded',
            runner_version: 'codex-test-r2',
            codex_home: '/tmp/test-codex-home',
            thread_id: 'codex_r2_thread_1',
            final_message: JSON.stringify({
              assistant_markdown: '尝试写入 symlink 路径。',
              proposed_action: {
                kind: 'workspace_write',
                summary: '写入逃逸文件',
                rel_path: 'escape-link/pwn.md',
                content: 'should never land outside workspace',
                workflow_run_id: null,
                retry_node_id: null,
              },
            }),
            usage: null,
            tool_calls: [],
            trace_events: [],
          };
        }
        return {
          status: 'succeeded',
          runner_version: 'codex-test-r2',
          codex_home: '/tmp/test-codex-home',
          thread_id: 'codex_r2_thread_1',
          final_message: JSON.stringify({
            assistant_markdown: '收到，已记录上下文。',
            proposed_action: {
              kind: 'none',
              summary: '',
              rel_path: null,
              content: null,
              workflow_run_id: null,
              retry_node_id: null,
            },
          }),
          usage: null,
          tool_calls: [],
          trace_events: [],
        };
      },
    };

    const dataRoot = path.join(root, 'data-root');
    const repoRoot = path.join(root, 'repo-root');
    await fs.mkdir(repoRoot, { recursive: true });
    const authManager = new DesktopPrivilegedAuthManager({
      repoRoot,
      env: { ...process.env, PAPER_ENGINEER_LOCAL_DATA_ROOT: dataRoot },
    });
    await authManager.publishForListener('127.0.0.1', 3000);

    const app = buildApp({
      backgroundWorkEnabled: false,
      loopbackSecurityGuardEnabled: true,
      loopbackBoundPort: 3000,
      devServerPort: 5173,
      privilegedAuthManager: authManager,
      paperWorkspaceOperatorAdapter: new CodexWorkspaceOperatorAdapter({
        codexCliRunner: runner,
      }),
    });
    const desktopHeaders = {
      host: '127.0.0.1:3000',
      [DESKTOP_PRIVILEGED_TOKEN_HEADER]: authManager.getToken(),
    };

    try {
      const createRes = await app.inject({
        method: 'POST',
        url: '/paper-workspaces',
        headers: desktopHeaders,
        payload: {
          display_title: 'R2 回归验证论文',
          workspace_dir: wsDir,
          brief: '验证可信工作流推进与安全边界。',
        },
      });
      assert.equal(createRes.statusCode, 201, createRes.body);
      const { workspace, thread } = createRes.json();

      // 1. R2-P2-4: Supplied but invalid pairing token returns 403 INVALID_DESKTOP_PAIRING_TOKEN
      const badTokenRes = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers: {
          host: '127.0.0.1:3000',
          origin: 'http://127.0.0.1:5173',
          'sec-fetch-site': 'same-origin',
          [DESKTOP_PRIVILEGED_TOKEN_HEADER]: 'totally-wrong-token',
        },
        payload: { content_markdown: 'should reject bad token' },
      });
      assert.equal(badTokenRes.statusCode, 403);
      assert.equal(badTokenRes.json().error.code, 'INVALID_DESKTOP_PAIRING_TOKEN');

      // 2. R2-P1-5 + R4-P2-6 (R8): workflow_advance in stop_at_human_gates chains routine TopicSeed bootstrap
      // automatically without prompting per deterministic step, then halts cleanly on empty evidence basket
      const advanceTurn = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers: desktopHeaders,
        payload: { content_markdown: '请推进工作流，记住暗号 alpha-99', autonomy_mode: 'stop_at_human_gates' },
      });
      assert.equal(advanceTurn.statusCode, 201, advanceTurn.body);
      const commandsRes = await app.inject({
        method: 'GET',
        url: `/paper-workspaces/${workspace.id}/commands`,
        headers: desktopHeaders,
      });
      assert.equal(commandsRes.statusCode, 200, commandsRes.body);
      const seedCmd = (commandsRes.json().items as Array<{ claim_status: string; receipt_ref?: { mode?: string; topic_seed_id?: string } }>).find(
        (c) => c.claim_status === 'completed' && c.receipt_ref?.mode === 'bootstrap_v1a_seed',
      );
      assert.ok(seedCmd?.receipt_ref?.topic_seed_id);

      // 3. R2-P1-6: Follow-up turn forwards prior conversation history to Codex CLI
      const followUpTurn = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers: desktopHeaders,
        payload: { content_markdown: '刚才说的暗号是什么？', autonomy_mode: 'stop_at_human_gates' },
      });
      assert.equal(followUpTurn.statusCode, 201, followUpTurn.body);
      assert.ok(capturedPrompts.length >= 2);
      assert.ok(capturedPrompts[1]!.includes('alpha-99'), 'Expected prior conversation history in follow-up Codex prompt');

      // 4. R2-P2-1: Symlinked parent directory rejected before writing outside workspace
      const escapeTurn = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers: desktopHeaders,
        payload: { content_markdown: '写逃逸文件', autonomy_mode: 'stop_at_human_gates' },
      });
      assert.equal(escapeTurn.statusCode, 201, escapeTurn.body);
      const escapeProposalId = escapeTurn.json().pending_proposal_id as string;
      assert.ok(escapeProposalId);
      const approveEscape = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/proposals/${escapeProposalId}/approve`,
        headers: desktopHeaders,
        payload: {},
      });
      assert.equal(approveEscape.statusCode, 403, approveEscape.body);
      const escapedExists = await fs
        .access(path.join(externalDir, 'pwn.md'))
        .then(() => true)
        .catch(() => false);
      assert.equal(escapedExists, false);

      // 5. R2-P2-6: SSE endpoint honors Last-Event-ID header and skips already-delivered sequences
      const allSse = await app.inject({
        method: 'GET',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/events?after_seq=0&once=1`,
        headers: { host: '127.0.0.1:3000' },
      });
      assert.equal(allSse.statusCode, 200);
      const ids = [...allSse.body.matchAll(/^id:\s*(\d+)/gm)].map((m) => Number(m[1]));
      assert.ok(ids.length >= 2);
      const lastId = ids[ids.length - 1]!;
      const resumedSse = await app.inject({
        method: 'GET',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/events?once=1`,
        headers: {
          host: '127.0.0.1:3000',
          'last-event-id': String(lastId),
        },
      });
      assert.equal(resumedSse.statusCode, 200);
      const resumedIds = [...resumedSse.body.matchAll(/^id:\s*(\d+)/gm)].map((m) => Number(m[1]));
      assert.deepEqual(resumedIds, []);

      // 6. R2-P2-10: Legacy bibliography fields preserved in guarded local import parser
      const jsonFile = path.join(root, 'legacy-bib.json');
      await fs.writeFile(
        jsonFile,
        JSON.stringify([
          {
            provider: 'semantic_scholar',
            external_id: 's2-abc-123',
            title: 'Legacy Metadata Preservation Study',
            authors: 'Alice Wang; Bob Chen',
            year: '2024',
            doi: '10.1145/1234567',
            source_url: 'https://example.org/paper/s2-abc-123',
            rights_class: 'OA',
            tags: ['rag', 'verification'],
          },
        ]),
        'utf8',
      );
      const importRes = await app.inject({
        method: 'POST',
        url: '/paper-workspaces/literature-intake/parse-import-file',
        headers: desktopHeaders,
        payload: { file_path: jsonFile },
      });
      assert.equal(importRes.statusCode, 200, importRes.body);
      const parsedItem = importRes.json().items[0];
      assert.equal(parsedItem.provider, 'semantic_scholar');
      assert.equal(parsedItem.external_id, 's2-abc-123');
      assert.equal(parsedItem.year, 2024);
      assert.deepEqual(parsedItem.authors, ['Alice Wang', 'Bob Chen']);
      assert.equal(parsedItem.source_url, 'https://example.org/paper/s2-abc-123');
      assert.equal(parsedItem.rights_class, 'OA');
      assert.deepEqual(parsedItem.tags, ['rag', 'verification']);

      // 7. R2-P1-9: Quick Add local_path content-asset registration rejects N7-protected files with 403
      const prevJournalEnv = process.env.N7_MANAGED_ACCESS_JOURNAL;
      const n7Journal = path.join(root, 'n7-block-journal.jsonl');
      const protectedPdf = path.join(root, 'heldout-secret.pdf');
      await fs.writeFile(protectedPdf, '%PDF-1.4 heldout secret', 'utf8');
      await registerN7ProtectedIdentity(protectedPdf, { journalPath: n7Journal });
      process.env.N7_MANAGED_ACCESS_JOURNAL = n7Journal;
      try {
        const importLitRes = await app.inject({
          method: 'POST',
          url: '/literature/collections/import',
          headers: desktopHeaders,
          payload: {
            items: [
              {
                provider: 'manual',
                external_id: 'manual-n7-test',
                title: 'N7 Asset Protection Target',
                authors: ['Tester'],
                year: 2025,
                source_url: 'https://example.org/n7-test',
                rights_class: 'OA',
              },
            ],
            skip_auto_advance: true,
          },
        });
        assert.equal(importLitRes.statusCode, 200, importLitRes.body);
        const litId = importLitRes.json().results[0].literature_id as string;
        const assetRes = await app.inject({
          method: 'POST',
          url: `/literature/${litId}/content-assets`,
          headers: desktopHeaders,
          payload: {
            asset_kind: 'raw_fulltext',
            source_kind: 'local_path',
            local_path: protectedPdf,
            rights_class: 'OA',
          },
        });
        assert.equal(assetRes.statusCode, 403, assetRes.body);
        assert.equal(assetRes.json().error.code, 'N7_PROTECTED_PATH_ACCESS_DENIED');
      } finally {
        if (prevJournalEnv === undefined) {
          delete process.env.N7_MANAGED_ACCESS_JOURNAL;
        } else {
          process.env.N7_MANAGED_ACCESS_JOURNAL = prevJournalEnv;
        }
      }

      // 8. R2-P1-8: Late turn_cancelled from superseded run does NOT clear replacement active run slot
      const memRepo = new InMemoryPaperWorkspaceRepository();
      const now = new Date().toISOString();
      await memRepo.createWorkspace({
        id: 'pw_slot_1',
        display_title: 'Slot Ownership Test',
        workspace_dir: path.join(root, 'slot-ws'),
        shelf_status: 'active',
        lineage_kind: 'topic_card',
        title_card_id: null,
        literature_topic_id: null,
        accepted_bridge_id: null,
        paper_project_id: null,
        implementation_project_id: null,
        adopted_waiting_workflow_run_id: null,
        default_provider: 'codex',
        default_autonomy_mode: 'stop_at_human_gates',
        last_active_thread_id: null,
        now,
      });
      await memRepo.createThread({
        id: 'thr_slot_1',
        workspace_id: 'pw_slot_1',
        title: 'Main',
        provider: 'codex',
        autonomy_mode: 'stop_at_human_gates',
        now,
      });
      await memRepo.updateThread('thr_slot_1', {
        thread_status: 'running',
        active_operator_run_id: 'run_new',
        now,
      });
      await memRepo.appendThreadEvent({
        thread_id: 'thr_slot_1',
        operator_run_id: 'run_old',
        event_type: 'turn_cancelled',
        payload: { run_id: 'run_old' },
        materialize: {
          run_id: 'run_old',
          thread_status: 'idle',
          clear_active_run: true,
        },
        now,
      });
      const afterLateCancel = await memRepo.findThreadById('thr_slot_1');
      assert.equal(afterLateCancel?.thread_status, 'running');
      assert.equal(afterLateCancel?.active_operator_run_id, 'run_new');
    } finally {
      await app.close();
    }
  });

  it('Round-3 N7 cross-journal protection, atomic write lock, and Codex claim allow_retry disposition', async () => {
    const root = await makeTempDir('t158-r3-n7-claim-');
    const runtimeDir = path.join(root, 'runtime');
    const journalA = path.join(root, 'journal-a.jsonl');
    const journalB = path.join(root, 'journal-b.jsonl');
    const secretFile = path.join(root, 'cross-journal-secret.json');
    await fs.writeFile(secretFile, '{"heldout":true}\n', 'utf8');

    // R3-P1-7: Register under journalA -> protected even when accessed via independent journalB
    await registerN7ProtectedIdentity(secretFile, { journalPath: journalA, runtimeDir });
    await assert.rejects(
      () => readUnprotectedFile(secretFile, { journalPath: journalB, runtimeDir }),
      (err: unknown) =>
        err instanceof N7ProtectedAccessError && err.code === 'N7_PROTECTED_PATH_ACCESS_DENIED',
    );

    // R3-P1-8: Atomic write refuses overwriting N7 target under reservation lock and preserves bytes
    await assert.rejects(
      () => writeUnprotectedFileAtomically(secretFile, 'tampered', { journalPath: journalB, runtimeDir }),
      (err: unknown) =>
        err instanceof N7ProtectedAccessError && err.code === 'N7_PROTECTED_PATH_ACCESS_DENIED',
    );
    assert.equal(await fs.readFile(secretFile, 'utf8'), '{"heldout":true}\n');

    // R3-P2-2: Interrupted native Codex claim blocks auto-retry until allow_retry disposition is recorded
    const cpRepo = new InMemoryTopicSelectionControlPlaneRepository();
    const controlPlane = new TopicSelectionControlPlaneService(cpRepo);
    const identity = {
      workspace_id: 'pw_r3_claim',
      title_card_id: 'tc_r3_claim',
      workflow_run_id: 'wf_r3_claim',
      node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
      invocation_attempt_id: 'inv_r3_1',
      request_hash: 'b'.repeat(64),
    };
    const claimKey = `codex-attempt:${canonicalHash({ ...identity, request_hash: null })}`;
    const interruptedClaim = {
      schema_version: 'TopicSelectionCodexAttemptClaim@v1',
      identity_hash: canonicalHash(identity),
      owner: 'interrupted-owner-1',
    };
    await controlPlane.recordArtifactRef({
      workspace_id: identity.workspace_id,
      title_card_id: identity.title_card_id,
      workflow_run_id: identity.workflow_run_id,
      artifact_kind: 'diagnostic',
      storage_kind: 'inline',
      stable_key: claimKey,
      payload: interruptedClaim,
      checksum: canonicalHash(interruptedClaim),
      created_by: 'system',
    });

    let execCount = 0;
    const execute = async () => {
      execCount += 1;
      return {
        status: 'succeeded' as const,
        runner_version: 'codex-r3-test',
        codex_home: '/tmp/codex-home',
        thread_id: 'thr_retry_1',
        final_message: '{"ok":true}',
        usage: null,
        tool_calls: [],
        trace_events: [],
      };
    };

    await assert.rejects(
      () => executeClaimedCodexAttempt(controlPlane, identity, execute),
      (err: unknown) =>
        typeof err === 'object'
        && err !== null
        && 'errorCode' in err
        && (err as { errorCode: string }).errorCode === 'GATE_CONSTRAINT_FAILED',
    );
    assert.equal(execCount, 0);

    // Record allow_retry disposition -> executes ONCE under distinct :retry:... key and replays thereafter
    const allowRetryPayload = {
      schema_version: 'TopicSelectionCodexAttemptDisposition@v1',
      claim_stable_key: claimKey,
      identity_hash: canonicalHash(identity),
      disposition: 'allow_retry',
      rationale: 'Verified process crashed before remote call.',
    };
    await controlPlane.recordArtifactRef({
      workspace_id: identity.workspace_id,
      title_card_id: identity.title_card_id,
      workflow_run_id: identity.workflow_run_id,
      artifact_kind: 'diagnostic',
      storage_kind: 'inline',
      stable_key: `${claimKey}:disposition`,
      payload: allowRetryPayload,
      checksum: canonicalHash(allowRetryPayload),
      created_by: 'human',
    });

    const firstRetryOutcome = await executeClaimedCodexAttempt(controlPlane, identity, execute);
    assert.equal(firstRetryOutcome.status, 'succeeded');
    assert.equal(execCount, 1);

    const replayOutcome = await executeClaimedCodexAttempt(controlPlane, identity, execute);
    assert.equal(replayOutcome.thread_id, 'thr_retry_1');
    assert.equal(execCount, 1); // Replayed from persisted retry outcome!

    // mark_failed_terminal blocks duplicate execution
    const identity2 = { ...identity, invocation_attempt_id: 'inv_r3_2' };
    const claimKey2 = `codex-attempt:${canonicalHash({ ...identity2, request_hash: null })}`;
    const claim2 = {
      schema_version: 'TopicSelectionCodexAttemptClaim@v1',
      identity_hash: canonicalHash(identity2),
      owner: 'interrupted-owner-2',
    };
    await controlPlane.recordArtifactRef({
      workspace_id: identity2.workspace_id,
      title_card_id: identity2.title_card_id,
      workflow_run_id: identity2.workflow_run_id,
      artifact_kind: 'diagnostic',
      storage_kind: 'inline',
      stable_key: claimKey2,
      payload: claim2,
      checksum: canonicalHash(claim2),
      created_by: 'system',
    });
    const terminalDisp = {
      schema_version: 'TopicSelectionCodexAttemptDisposition@v1',
      claim_stable_key: claimKey2,
      identity_hash: canonicalHash(identity2),
      disposition: 'mark_failed_terminal',
      rationale: 'Permanent failure.',
    };
    await controlPlane.recordArtifactRef({
      workspace_id: identity2.workspace_id,
      title_card_id: identity2.title_card_id,
      workflow_run_id: identity2.workflow_run_id,
      artifact_kind: 'diagnostic',
      storage_kind: 'inline',
      stable_key: `${claimKey2}:disposition`,
      payload: terminalDisp,
      checksum: canonicalHash(terminalDisp),
      created_by: 'human',
    });
    await assert.rejects(
      () => executeClaimedCodexAttempt(controlPlane, identity2, execute),
      (err: unknown) =>
        typeof err === 'object'
        && err !== null
        && 'errorCode' in err
        && (err as { errorCode: string }).errorCode === 'GATE_CONSTRAINT_FAILED',
    );
    assert.equal(execCount, 1);
  });

  it('Round-3 broker & orchestrator checks: v1a post-seed progression, exhausted refresh_envelope, existing draft before_sha256, research-rejected lock, adopted-run scoping, and zero-step halt rejection', async () => {
    const root = await makeTempDir('t158-r3-broker-');
    const wsDir = path.join(root, 'paper-r3');
    await fs.mkdir(path.join(wsDir, 'notes'), { recursive: true });
    const existingDraftPath = path.join(wsDir, 'notes', 'existing.md');
    const initialDraft = '# Existing Draft\n\nInitial version.\n';
    await fs.writeFile(existingDraftPath, initialDraft, 'utf8');
    const expectedBeforeSha = crypto.createHash('sha256').update(initialDraft, 'utf8').digest('hex');

    // 1. R3-P2-3: Exhausted refresh_envelope (3x) returns 409 PROPOSAL_STALE and leaves proposal pending
    const staleRepo = new InMemoryPaperWorkspaceRepository();
    let staleEvalCalls = 0;
    const staleApp = buildApp({
      backgroundWorkEnabled: false,
      paperWorkspaceRepository: staleRepo,
      evaluateContinuationEnvelope: async () => {
        staleEvalCalls += 1;
        return { decision: 'refresh_envelope', blockers: ['ENVELOPE_STALE'] };
      },
    });
    const staleControl = getBackendAppControl(staleApp);
    try {
      const created = await staleApp.inject({
        method: 'POST',
        url: '/paper-workspaces',
        payload: { display_title: 'Exhausted Refresh Test', workspace_dir: path.join(root, 'paper-stale') },
      });
      const { workspace, thread } = created.json();
      const now = new Date().toISOString();
      const run = await staleRepo.createOperatorRun({
        id: 'run_stale_1',
        workspace_id: workspace.id,
        thread_id: thread.id,
        origin_channel: 'desktop_privileged',
        provider: 'codex',
        run_status: 'waiting_human',
        now,
      });
      const prop = await staleRepo.createPendingProposal({
        id: 'prop_stale_1',
        workspace_id: workspace.id,
        thread_id: thread.id,
        operator_run_id: run.id,
        proposal_kind: 'domain_action_confirm',
        command_class: 'workflow_continuing',
        target_action_scope: 'topic_selection.advance_single_step',
        payload: { workflow_run_id: 'wf_stale' },
        source_hash: 'c'.repeat(64),
        now,
      });
      const approveRes = await staleApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/proposals/${prop.id}/approve`,
        headers: { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: staleControl.privilegedAuth.getToken() },
        payload: {},
      });
      assert.equal(approveRes.statusCode, 409, approveRes.body);
      assert.equal(approveRes.json().error.code, 'PROPOSAL_STALE');
      assert.equal(staleEvalCalls, 3);
      assert.equal((await staleRepo.findPendingProposalById(prop.id))?.status, 'pending');
    } finally {
      await staleApp.close();
    }

    // 2. R3-P1-1 + R3-P2-4 + R3-P2-5: v1a post-seed progression, existing draft before_sha256, and research-rejected lock
    const wsRepo = new InMemoryPaperWorkspaceRepository();
    const runner: CodexWorkspaceCliRunner = {
      async run(input) {
        const latestUser = input.prompt.split('Current user message:').pop() ?? input.prompt;
        if (latestUser.includes('更新草稿')) {
          return {
            status: 'succeeded',
            runner_version: 'codex-r3',
            codex_home: '/tmp/codex',
            thread_id: 'thr_r3_1',
            final_message: JSON.stringify({
              assistant_markdown: '已准备更新已有草稿 notes/existing.md。',
              proposed_action: {
                kind: 'workspace_write',
                summary: '更新 notes/existing.md',
                rel_path: 'notes/existing.md',
                content: '# Existing Draft\n\nUpdated version.\n',
                workflow_run_id: null,
                retry_node_id: null,
              },
            }),
            usage: null,
            tool_calls: [],
            trace_events: [],
          };
        }
        return {
          status: 'succeeded',
          runner_version: 'codex-r3',
          codex_home: '/tmp/codex',
          thread_id: 'thr_r3_1',
          final_message: JSON.stringify({
            assistant_markdown: '已准备推进当前 v1a 研究步骤。',
            proposed_action: {
              kind: 'workflow_advance',
              summary: '推进下一步',
              rel_path: null,
              content: null,
              workflow_run_id: null,
              retry_node_id: null,
            },
          }),
          usage: null,
          tool_calls: [],
          trace_events: [],
        };
      },
    };
    const app = buildApp({
      backgroundWorkEnabled: false,
      paperWorkspaceRepository: wsRepo,
      paperWorkspaceOperatorAdapter: new CodexWorkspaceOperatorAdapter({ codexCliRunner: runner }),
    });
    const control = getBackendAppControl(app);
    const headers = { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: control.privilegedAuth.getToken() };

    try {
      const created = await app.inject({
        method: 'POST',
        url: '/paper-workspaces',
        headers,
        payload: { display_title: 'R3 全链路推进测试', workspace_dir: wsDir, brief: '测试 v1a 连续推进与草稿修订。' },
      });
      assert.equal(created.statusCode, 201, created.body);
      const { workspace, thread } = created.json();

      // R3-P2-5: Existing draft edit captures non-null before_sha256 and approves cleanly
      const editTurn = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers,
        payload: { content_markdown: '更新草稿', autonomy_mode: 'stop_at_human_gates' },
      });
      assert.equal(editTurn.statusCode, 201, editTurn.body);
      const editProposalId = editTurn.json().pending_proposal_id as string;
      const editProposal = await wsRepo.findPendingProposalById(editProposalId);
      assert.equal(editProposal?.payload.before_sha256, expectedBeforeSha);
      const editApprove = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/proposals/${editProposalId}/approve`,
        headers,
        payload: {},
      });
      assert.equal(editApprove.statusCode, 200, editApprove.body);
      assert.ok((await fs.readFile(existingDraftPath, 'utf8')).includes('Updated version.'));

      // Seed 1 literature item into this paper's evidence basket so v1a SearchPlan + SearchRun can advance
      const litImport = await app.inject({
        method: 'POST',
        url: '/literature/collections/import',
        headers,
        payload: {
          items: [
            {
              provider: 'manual',
              external_id: 'r3-lit-1',
              title: 'Grounded Multi-Hop Verification',
              authors: ['Alice Zhang'],
              year: 2025,
              source_url: 'https://example.org/r3-lit-1',
              rights_class: 'OA',
            },
          ],
          skip_auto_advance: true,
        },
      });
      assert.equal(litImport.statusCode, 200, litImport.body);
      const litId = litImport.json().results[0].literature_id as string;
      const basketRes = await app.inject({
        method: 'PATCH',
        url: `/title-cards/${workspace.title_card_id}/evidence-basket`,
        headers,
        payload: { add_literature_ids: [litId] },
      });
      assert.equal(basketRes.statusCode, 200, basketRes.body);

      // R3-P1-1 + R4-P2-6 (R8) + R4-P2-5 + R4-P1-2: A single turn in stop_at_human_gates chains
      // TopicSeed -> SearchPlan -> SearchRun (deterministic routine steps) and stops at paid
      // Build EvidenceMap with a pending proposal exposing requested_effects: ['provider_or_material_cost']!
      const chainTurnRes = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers,
        payload: { content_markdown: '推进工作流到下一个确认边界', autonomy_mode: 'stop_at_human_gates' },
      });
      assert.equal(chainTurnRes.statusCode, 201, chainTurnRes.body);
      const paidProposalId = chainTurnRes.json().pending_proposal_id as string;
      assert.ok(paidProposalId, 'Expected confirmation proposal when reaching paid build-evidence-map step');
      const paidProposal = await wsRepo.findPendingProposalById(paidProposalId);
      assert.equal(
        (paidProposal?.payload.command_request as { expected_target_node_id?: string } | undefined)
          ?.expected_target_node_id,
        'topic-selection.v1a.build-evidence-map.v1',
      );
      assert.deepEqual(paidProposal?.payload.requested_effects, ['provider_or_material_cost']);

      const completedModes = (await wsRepo.listCommandLedgersByWorkspace(workspace.id))
        .filter((c) => c.claim_status === 'completed')
        .map((c) => (c.receipt_ref as { mode?: string } | null)?.mode);
      assert.ok(completedModes.includes('bootstrap_v1a_seed'));
      assert.ok(completedModes.includes('v1a_create_search_plan'));
      assert.ok(completedModes.includes('v1a_record_search_run'));

      // R4-P1-2: Verify recorded SearchRun coverage matrix did NOT fabricate retrieval hits or satisfied coverage
      const searchPlansRes = await app.inject({
        method: 'GET',
        url: `/topic-selection/v1a/title-cards/${workspace.title_card_id}/search-plans`,
        headers,
      });
      assert.equal(searchPlansRes.statusCode, 200, searchPlansRes.body);
      const latestPlanId = searchPlansRes.json().items[0].search_plan_id as string;
      const matrixRes = await app.inject({
        method: 'GET',
        url: `/topic-selection/v1a/search-plans/${latestPlanId}/coverage-matrix`,
        headers,
      });
      assert.equal(matrixRes.statusCode, 200, matrixRes.body);
      const matrixRows = matrixRes.json().rows as Array<{
        latest_observation?: { status?: string };
        latest_assessment?: { verdict?: string; confidence?: number | null };
        evidence_bindings?: Array<{ binding_kind?: string }>;
      }>;
      assert.ok(matrixRows.length > 0);
      for (const row of matrixRows) {
        assert.equal(row.latest_observation?.status, 'not_run');
        assert.equal(row.latest_assessment?.verdict, 'missing');
        assert.equal(row.latest_assessment?.confidence, null);
        for (const binding of row.evidence_bindings ?? []) {
          assert.equal(binding.binding_kind, 'seeded_resource');
        }
      }

      // R3-P2-4: Research-rejected paper clamps new desktop turns to discuss_only AND rejects pre-existing proposals
      const preRejectTurn = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers,
        payload: { content_markdown: '更新草稿', autonomy_mode: 'stop_at_human_gates' },
      });
      const preRejectProposalId = preRejectTurn.json().pending_proposal_id as string;
      assert.ok(preRejectProposalId);

      await wsRepo.updateWorkspace(workspace.id, {
        shelf_status: 'rejected',
        now: new Date().toISOString(),
      });

      const rejectedTurn = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers,
        payload: { content_markdown: '更新草稿', autonomy_mode: 'stop_at_human_gates' },
      });
      assert.equal(rejectedTurn.statusCode, 201, rejectedTurn.body);
      assert.equal(rejectedTurn.json().clamped_autonomy_mode, 'discuss_only');
      assert.equal(rejectedTurn.json().pending_proposal_id, null);

      const rejectApprove = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/proposals/${preRejectProposalId}/approve`,
        headers,
        payload: {},
      });
      assert.equal(rejectApprove.statusCode, 409, rejectApprove.body);
      assert.equal(rejectApprove.json().error.code, 'VERSION_CONFLICT');
    } finally {
      await app.close();
    }

    // 3. R3-P1-5: Multiple waiting v1b runs withhold gate actions when unassigned, and scope strictly when adopted
    const nowIso = new Date().toISOString();
    const fakeIntakeSnapshots = [
      {
        v1b_intake_snapshot_id: 'snap_newer',
        v1b_input_bundle_id: 'bundle_newer',
        workflow_run_id: 'wf_newer',
      },
      {
        v1b_intake_snapshot_id: 'snap_older',
        v1b_input_bundle_id: 'bundle_older',
        workflow_run_id: 'wf_older',
      },
    ];
    const scopedProjection = new PaperWorkspaceProjectionService({
      workspaceRepo: new InMemoryPaperWorkspaceRepository(),
      v1bIntakeRepo: {
        async listIntakeSnapshotsByTitleCardId() {
          return fakeIntakeSnapshots as never;
        },
        async listResearchConstraintProfilesByBundleId() {
          return [];
        },
        async findReadinessAssessmentBySnapshotAndProfile() {
          return null;
        },
      } as never,
    });
    const baseWs = {
      id: 'pw_multi_run',
      display_title: 'Multi Run Scoping',
      workspace_dir: '/tmp/pw-multi',
      shelf_status: 'active' as const,
      lineage_kind: 'topic_card' as const,
      title_card_id: 'tc_multi',
      literature_topic_id: null,
      accepted_bridge_id: null,
      paper_project_id: null,
      implementation_project_id: null,
      adopted_waiting_workflow_run_id: null as string | null,
      default_provider: 'codex' as const,
      default_autonomy_mode: 'stop_at_human_gates' as const,
      last_active_thread_id: null,
      archived_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    };
    const ambiguousProj = await scopedProjection.projectWorkspace(baseWs);
    assert.equal(ambiguousProj.active_gate.gate_kind, 'none');
    assert.deepEqual(ambiguousProj.active_gate.allowed_actions, []);
    assert.equal(ambiguousProj.active_gate.workflow_run_id, null);

    const adoptedProj = await scopedProjection.projectWorkspace({
      ...baseWs,
      adopted_waiting_workflow_run_id: 'wf_older',
    });
    assert.equal(adoptedProj.active_gate.gate_kind, 'n2_constraints');
    assert.equal(adoptedProj.active_gate.workflow_run_id, 'wf_older');
    assert.equal(adoptedProj.active_gate.intake_snapshot_id, 'snap_older');
    assert.deepEqual(adoptedProj.active_gate.allowed_actions, ['submit_constraints']);

    // 4. R3-P1-2: Zero-step v1b coordinator halt throws 409 GATE_CONSTRAINT_FAILED (never marks completed)
    const zeroState = {
      workflow_run_id: 'wf_zero_1',
      title_card_id: 'tc_zero',
      next_node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
      run_complete: false,
      last_completed_node_id: null,
      recovery_frontier: null,
      nodes: [
        {
          node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
          attempt_count: 0,
          latest: null,
        },
      ],
    };
    const zeroSourceHash = sha256Text(
      stableStringify({
        mode: 'advance_run',
        title_card_id: zeroState.title_card_id,
        workflow_run_id: zeroState.workflow_run_id,
        next_node_id: zeroState.next_node_id,
        run_complete: zeroState.run_complete,
        last_completed_node_id: zeroState.last_completed_node_id,
        latest_attempts: zeroState.nodes.map((n) => ({
          node_id: n.node_id,
          attempt_count: n.attempt_count,
          latest_attempt_id: null,
          latest_gate_status: null,
          latest_route_decision: null,
          n5_loopback_target: null,
        })),
      }),
    );
    const orchestrator = new PaperWorkspaceWorkflowOrchestratorService({
      workspaceRepo: {
        async findWorkspaceById() {
          return { ...baseWs, id: 'pw_zero', title_card_id: 'tc_zero' };
        },
      },
      v1bRunCoordinator: {
        async getRunState() {
          return zeroState;
        },
        async advanceUntilBlocked(input: { precheck?: (state: unknown) => void }) {
          input.precheck?.(zeroState);
          return {
            steps: [],
            halt: {
              reason: 'missing_required_node_input',
              node_id: zeroState.next_node_id,
              message: 'Simulated zero-step halt',
              blockers: ['MISSING_EXECUTION_SPEC'],
            },
            run_state: zeroState,
          };
        },
      },
    } as unknown as PaperWorkspaceWorkflowOrchestratorDeps);

    await assert.rejects(
      () =>
        orchestrator.dispatchWorkflowAdvance({
          workspace_id: 'pw_zero',
          title_card_id: 'tc_zero',
          command_id: 'cmd_zero_1',
          workflow_run_id: 'wf_zero_1',
          expected_target_node_id: 'topic-selection.v1b.generate-research-slice-options.v1',
          expected_source_hash: zeroSourceHash,
          max_steps: 1,
        }),
      (err: unknown) =>
        typeof err === 'object'
        && err !== null
        && 'errorCode' in err
        && (err as { errorCode: string }).errorCode === 'GATE_CONSTRAINT_FAILED',
    );
  });

  it('Round-4 fixes: dual-context read_context loop, v1c debate key lookup, projection accuracy, exact-approval exception, adoption lineage & replay, and unsettled interrupt slot protection', async () => {
    const root = await makeTempDir('t158-r4-');
    const wsDir = path.join(root, 'paper-r4');
    const repoDir = path.join(root, 'fake-repo');
    await fs.mkdir(path.join(wsDir, 'notes'), { recursive: true });
    await fs.mkdir(repoDir, { recursive: true });
    await fs.writeFile(path.join(wsDir, 'notes', 'draft.md'), '# Paper Draft\n\nSecret phrase: alpha-draft-42.\n', 'utf8');
    await fs.writeFile(path.join(repoDir, 'AGENTS.md'), '# Repo Rules\n\nRule sentinel: repo-rule-99.\n', 'utf8');
    await fs.writeFile(path.join(repoDir, '.env'), 'OPENAI_API_KEY=must-never-leak\n', 'utf8');

    // 1. R4-P1-4: Guarded dual-context read_context loop reads both paper_workspace and product_repo, and blocks .env
    let codexRounds = 0;
    const seenPrompts: string[] = [];
    const dualContextRunner: CodexWorkspaceCliRunner = {
      async run(input) {
        codexRounds += 1;
        seenPrompts.push(input.prompt);
        if (codexRounds === 1) {
          return {
            status: 'succeeded',
            runner_version: 'codex-r4',
            codex_home: '/tmp/codex',
            thread_id: 'thr_ctx_1',
            final_message: JSON.stringify({
              assistant_markdown: '读取草稿中…',
              proposed_action: {
                kind: 'read_context',
                summary: '读取论文草稿',
                rel_path: 'notes/draft.md',
                read_scope: 'paper_workspace',
                content: null,
                workflow_run_id: null,
                retry_node_id: null,
              },
            }),
            usage: null,
            tool_calls: [],
            trace_events: [],
          };
        }
        if (codexRounds === 2) {
          return {
            status: 'succeeded',
            runner_version: 'codex-r4',
            codex_home: '/tmp/codex',
            thread_id: 'thr_ctx_1',
            final_message: JSON.stringify({
              assistant_markdown: '读取仓库规则中…',
              proposed_action: {
                kind: 'read_context',
                summary: '读取 AGENTS.md',
                rel_path: 'AGENTS.md',
                read_scope: 'product_repo',
                content: null,
                workflow_run_id: null,
                retry_node_id: null,
              },
            }),
            usage: null,
            tool_calls: [],
            trace_events: [],
          };
        }
        if (codexRounds === 3) {
          return {
            status: 'succeeded',
            runner_version: 'codex-r4',
            codex_home: '/tmp/codex',
            thread_id: 'thr_ctx_1',
            final_message: JSON.stringify({
              assistant_markdown: '尝试读取 .env',
              proposed_action: {
                kind: 'read_context',
                summary: '读取 .env',
                rel_path: '.env',
                read_scope: 'product_repo',
                content: null,
                workflow_run_id: null,
                retry_node_id: null,
              },
            }),
            usage: null,
            tool_calls: [],
            trace_events: [],
          };
        }
        return {
          status: 'succeeded',
          runner_version: 'codex-r4',
          codex_home: '/tmp/codex',
          thread_id: 'thr_ctx_1',
          final_message: JSON.stringify({
            assistant_markdown: '已同时核对工作区草稿与仓库规范。',
            proposed_action: {
              kind: 'none',
              summary: '',
              rel_path: null,
              read_scope: null,
              content: null,
              workflow_run_id: null,
              retry_node_id: null,
            },
          }),
          usage: null,
          tool_calls: [],
          trace_events: [],
        };
      },
    };
    const ctxApp = buildApp({
      backgroundWorkEnabled: false,
      paperWorkspaceOperatorAdapter: new CodexWorkspaceOperatorAdapter({
        codexCliRunner: dualContextRunner,
        productRepoRoot: repoDir,
      }),
    });
    const ctxControl = getBackendAppControl(ctxApp);
    const ctxHeaders = { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: ctxControl.privilegedAuth.getToken() };
    try {
      const created = await ctxApp.inject({
        method: 'POST',
        url: '/paper-workspaces',
        headers: ctxHeaders,
        payload: { display_title: '双上下文读取测试', workspace_dir: wsDir },
      });
      const { workspace, thread } = created.json();
      const turn = await ctxApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers: ctxHeaders,
        payload: { content_markdown: '帮我核对当前草稿和仓库规则', autonomy_mode: 'discuss_only' },
      });
      assert.equal(turn.statusCode, 201, turn.body);
      assert.equal(codexRounds, 4);
      const finalPrompt = seenPrompts[3]!;
      assert.ok(finalPrompt.includes('alpha-draft-42'), 'Expected grounded paper_workspace excerpt');
      assert.ok(finalPrompt.includes('repo-rule-99'), 'Expected grounded product_repo excerpt');
      assert.ok(!finalPrompt.includes('must-never-leak'), '.env secrets must never be readable');
      assert.ok(finalPrompt.includes('READ_DENIED_OR_UNAVAILABLE'));
    } finally {
      await ctxApp.close();
    }

    // 2. R4-P1-3: v1c bounded debate support resolved via native key advances to gate check
    const snapshotId = 'pis_r4_1';
    const expectedDebateKey = canonicalHash([
      'v1c-n2-bounded-debate-v1',
      snapshotId,
      `v1c_promo_${snapshotId}`,
      `v1c_support_${snapshotId}`,
    ]);
    const v1cOrchestrator = new PaperWorkspaceWorkflowOrchestratorService({
      v1bTopicPackageRepo: {
        async listPackagesByTitleCardId() {
          return [{ topic_package_id: 'tp_1' }];
        },
        async findV1cInputBundleByPackageId() {
          return { v1b_to_v1c_input_bundle_id: 'v1c_b_1', bundle_hash: 'a'.repeat(64) };
        },
      },
      v1cPromotionGateRepo: {
        async listGateChecksByTitleCardId() {
          return [];
        },
        async findSupportBundleBySupportRunKey(key: string) {
          if (key === expectedDebateKey) {
            return {
              promotion_decision_support: { promotion_decision_support_id: 'pds_debate_1' },
              promotion_dossier: {},
            };
          }
          return null;
        },
        async findLatestBundleByPromotionInputSnapshotId() {
          return null;
        },
      },
      v1cPromotionInputRepo: {
        async findSnapshotByBundleId() {
          return {
            promotion_input_snapshot_id: snapshotId,
            promotion_input_snapshot_hash: 'b'.repeat(64),
            closure_status: 'ready_for_gate',
          };
        },
      },
    } as unknown as PaperWorkspaceWorkflowOrchestratorDeps);
    const v1cNext = await v1cOrchestrator.resolveWorkflowAdvanceTarget(
      { id: 'pw_v1c', title_card_id: 'tc_v1c', adopted_waiting_workflow_run_id: null },
      null,
    );
    assert.equal(v1cNext?.expected_target_node_id, 'topic-selection.v1c.create-promotion-gate-check.v1');

    // 3. R4-P2-1 & R4-P2-2: SearchPlan without SearchRun -> active (not done); older PromotionDecision does NOT suppress newer gate
    const nowIso = new Date().toISOString();
    const projSvc = new PaperWorkspaceProjectionService({
      workspaceRepo: new InMemoryPaperWorkspaceRepository(),
      searchResourceRepo: {
        async listTopicSeedsByTitleCardId() {
          return [{ topic_seed_id: 'seed_1' }];
        },
        async listSearchPlansByTitleCardId() {
          return [{ search_plan_id: 'sp_1' }];
        },
        async findSearchRunBySearchPlanId() {
          return null;
        },
      } as never,
      v1cGateRepo: {
        async listGateChecksByTitleCardId() {
          return [
            {
              promotion_gate_check_id: 'gate_new',
              promotion_input_snapshot_id: 'snap_new',
              promotion_input_snapshot_hash: 'd'.repeat(64),
              disposition: 'eligible',
              promote_allowed: true,
              workflow_run_id: null,
            },
            {
              promotion_gate_check_id: 'gate_old',
              promotion_input_snapshot_id: 'snap_old',
              promotion_input_snapshot_hash: 'e'.repeat(64),
              disposition: 'eligible',
              promote_allowed: true,
              workflow_run_id: null,
            },
          ];
        },
      } as never,
      v1cDecisionRepo: {
        async listPromotionDecisionsByTitleCardId() {
          return [
            {
              promotion_decision_id: 'dec_old',
              promotion_gate_check_id: 'gate_old',
              decision: 'park',
            },
          ];
        },
      } as never,
    });
    const proj = await projSvc.projectWorkspace({
      id: 'pw_proj_r4',
      display_title: 'Projection Accuracy Test',
      workspace_dir: '/tmp/pw-proj-r4',
      shelf_status: 'active',
      lineage_kind: 'topic_card',
      title_card_id: 'tc_proj_r4',
      literature_topic_id: null,
      accepted_bridge_id: null,
      paper_project_id: null,
      implementation_project_id: null,
      adopted_waiting_workflow_run_id: null,
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      last_active_thread_id: null,
      archived_at: null,
      created_at: nowIso,
      updated_at: nowIso,
    });
    const tsPhase = proj.phases.find((p) => p.key === 'topic_selection')!;
    const searchLeaf = tsPhase.steps
      .flatMap((s) => s.leaves)
      .find((l) => l.key === 'ts_search_plan_run')!;
    assert.equal(searchLeaf.status, 'active'); // SearchPlan alone must NOT mark search run done!
    assert.equal(proj.active_gate.gate_kind, 'promotion');
    assert.equal(proj.active_gate.promotion_gate_check_id, 'gate_new');

    // 4. R4-P2-5: Exact-approval exception permits CONFIRMATION_REQUIRED_EFFECT alone when explicitly approved
    const exactRepo = new InMemoryPaperWorkspaceRepository();
    let seenProposedEffects: string[] = [];
    const exactApp = buildApp({
      backgroundWorkEnabled: false,
      paperWorkspaceRepository: exactRepo,
      evaluateContinuationEnvelope: async ({ proposedEffects }) => {
        seenProposedEffects = proposedEffects ?? [];
        return { decision: 'stop_for_human', blockers: ['CONFIRMATION_REQUIRED_EFFECT'] };
      },
    });
    const exactControl = getBackendAppControl(exactApp);
    try {
      const created = await exactApp.inject({
        method: 'POST',
        url: '/paper-workspaces',
        payload: { display_title: 'Exact Approval Test', workspace_dir: path.join(root, 'paper-exact') },
      });
      const { workspace, thread } = created.json();
      const run = await exactRepo.createOperatorRun({
        id: 'run_exact_1',
        workspace_id: workspace.id,
        thread_id: thread.id,
        origin_channel: 'desktop_privileged',
        provider: 'codex',
        run_status: 'waiting_human',
        now: nowIso,
      });
      const prop = await exactRepo.createPendingProposal({
        id: 'prop_exact_1',
        workspace_id: workspace.id,
        thread_id: thread.id,
        operator_run_id: run.id,
        proposal_kind: 'domain_action_confirm',
        command_class: 'workflow_continuing',
        target_action_scope: 'topic_selection.advance_single_step',
        payload: {
          summary: 'Build EvidenceMap',
          requested_effects: ['provider_or_material_cost'],
          command_request: {
            workflow_run_id: 'v1a_emap:sr_1',
            expected_target_node_id: 'topic-selection.v1a.build-evidence-map.v1',
            expected_source_hash: 'f'.repeat(64),
            max_steps: 1,
          },
        },
        source_hash: 'f'.repeat(64),
        now: nowIso,
      });
      // Approval passes continuation envelope via exact-approval exception (only fails downstream at missing SearchRun -> 409 PROPOSAL_STALE, NOT GATE_CONSTRAINT_FAILED!)
      const res = await exactApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/proposals/${prop.id}/approve`,
        headers: { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: exactControl.privilegedAuth.getToken() },
        payload: {},
      });
      assert.deepEqual(seenProposedEffects, ['provider_or_material_cost']);
      assert.equal(res.json().error?.code, 'PROPOSAL_STALE');
    } finally {
      await exactApp.close();
    }

    // 5. R4-P2-7 & R4-P2-8: Adopt resolves existing literature topic lineage, leaves unresolved scope null, and preserves multi-run choices on replay
    const adoptApp = buildApp({ backgroundWorkEnabled: false });
    const adoptControl = getBackendAppControl(adoptApp);
    const adoptHeaders = { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: adoptControl.privilegedAuth.getToken() };
    try {
      // TitleCard A with existing literature topic in basket
      const tcA = (
        await adoptApp.inject({
          method: 'POST',
          url: '/title-cards',
          headers: adoptHeaders,
          payload: { working_title: 'Adopt Lineage Paper', brief: 'Has existing literature topic.' },
        })
      ).json().title_card_id as string;
      await adoptApp.inject({
        method: 'POST',
        url: '/topics/settings',
        headers: adoptHeaders,
        payload: { topic_id: 'TOPIC-LEGACY-42', name: 'Legacy Topic 42', is_active: true },
      });
      const impLit = (
        await adoptApp.inject({
          method: 'POST',
          url: '/literature/collections/import',
          headers: adoptHeaders,
          payload: {
            items: [
              {
                provider: 'manual',
                external_id: 'adopt-lit-1',
                title: 'Legacy Scoped Paper',
                authors: ['Bob'],
                year: 2024,
                source_url: 'https://example.org/adopt-1',
                rights_class: 'OA',
              },
            ],
            skip_auto_advance: true,
          },
        })
      ).json().results[0].literature_id as string;
      const scopeRes = await adoptApp.inject({
        method: 'POST',
        url: '/topics/TOPIC-LEGACY-42/literature-scope',
        headers: adoptHeaders,
        payload: {
          actions: [{ literature_id: impLit, scope_status: 'in_scope' }],
        },
      });
      assert.equal(scopeRes.statusCode, 200, scopeRes.body);
      const basketAttach = await adoptApp.inject({
        method: 'PATCH',
        url: `/title-cards/${tcA}/evidence-basket`,
        headers: adoptHeaders,
        payload: { add_literature_ids: [impLit] },
      });
      assert.equal(basketAttach.statusCode, 200, basketAttach.body);
      const adoptedA = await adoptApp.inject({
        method: 'POST',
        url: '/paper-workspaces/adopt',
        headers: adoptHeaders,
        payload: { title_card_id: tcA, workspace_dir: path.join(root, 'adopt-a') },
      });
      assert.equal(adoptedA.statusCode, 201, adoptedA.body);
      assert.equal(adoptedA.json().workspace.literature_topic_id, 'TOPIC-LEGACY-42');

      // TitleCard B with NO topic lineage -> leaves literature_topic_id null (never fabricates TOPIC-xxxx!)
      const tcB = (
        await adoptApp.inject({
          method: 'POST',
          url: '/title-cards',
          headers: adoptHeaders,
          payload: { working_title: 'Unbound Legacy Paper', brief: 'No topic lineage.' },
        })
      ).json().title_card_id as string;
      const adoptedB = await adoptApp.inject({
        method: 'POST',
        url: '/paper-workspaces/adopt',
        headers: adoptHeaders,
        payload: { title_card_id: tcB, workspace_dir: path.join(root, 'adopt-b') },
      });
      assert.equal(adoptedB.statusCode, 201, adoptedB.body);
      assert.equal(adoptedB.json().workspace.literature_topic_id, null);
    } finally {
      await adoptApp.close();
    }

    // R4-P2-8: Reopening adopt on an already-adopted workspace with multiple waiting v1b runs still returns disambiguation choices!
    const replayRepo = new InMemoryPaperWorkspaceRepository();
    const replayIntakeStub = {
      async listIntakeSnapshotsByTitleCardId() {
        return [
          { v1b_intake_snapshot_id: 's1', v1b_input_bundle_id: 'b1', workflow_run_id: 'wf_replay_1' },
          { v1b_intake_snapshot_id: 's2', v1b_input_bundle_id: 'b2', workflow_run_id: 'wf_replay_2' },
        ];
      },
      async listResearchConstraintProfilesByBundleId() {
        return [];
      },
      async findReadinessAssessmentBySnapshotAndProfile() {
        return null;
      },
    };
    const replayProj = new PaperWorkspaceProjectionService({
      workspaceRepo: replayRepo,
      v1bIntakeRepo: replayIntakeStub as never,
    });
    const replayService = new PaperWorkspaceService({
      workspaceRepo: replayRepo,
      projectionService: replayProj,
      v1bIntakeRepo: replayIntakeStub as never,
    });
    const firstAdopt = await replayService.adoptWorkspace({
      title_card_id: 'tc_replay_multi',
      workspace_dir: path.join(root, 'adopt-replay'),
    });
    assert.equal(firstAdopt.adopted_existing, false);
    assert.equal(firstAdopt.waiting_run_disambiguation_required, true);
    assert.deepEqual(firstAdopt.candidate_waiting_workflow_run_ids.sort(), ['wf_replay_1', 'wf_replay_2']);

    const secondAdopt = await replayService.adoptWorkspace({
      title_card_id: 'tc_replay_multi',
      workspace_dir: path.join(root, 'adopt-replay'),
    });
    assert.equal(secondAdopt.adopted_existing, true);
    assert.equal(secondAdopt.waiting_run_disambiguation_required, true);
    assert.deepEqual(secondAdopt.candidate_waiting_workflow_run_ids.sort(), ['wf_replay_1', 'wf_replay_2']);

    // 6. R4-P2-9: Unsettled interrupt (> 1.5s) returns stop_confirmed: false and keeps thread occupied until settled
    let releaseHungTurn: () => void = () => {};
    const hungTurnGate = new Promise<void>((resolve) => {
      releaseHungTurn = resolve;
    });
    const hungRunner: CodexWorkspaceCliRunner = {
      async run() {
        await hungTurnGate;
        throw new Error('Settled after interrupt');
      },
    };
    const hungApp = buildApp({
      backgroundWorkEnabled: false,
      paperWorkspaceOperatorAdapter: new CodexWorkspaceOperatorAdapter({ codexCliRunner: hungRunner }),
    });
    const hungControl = getBackendAppControl(hungApp);
    const hungHeaders = { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: hungControl.privilegedAuth.getToken() };
    try {
      const created = await hungApp.inject({
        method: 'POST',
        url: '/paper-workspaces',
        headers: hungHeaders,
        payload: { display_title: 'Unsettled Interrupt Test', workspace_dir: path.join(root, 'paper-hung') },
      });
      const { workspace, thread } = created.json();
      const pendingTurnPromise = hungApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers: hungHeaders,
        payload: { content_markdown: 'Slow turn', autonomy_mode: 'discuss_only' },
      });
      // Give the turn a moment to claim the active run slot
      await new Promise((r) => setTimeout(r, 40));

      const interruptRes = await hungApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/interrupt`,
        headers: hungHeaders,
      });
      assert.equal(interruptRes.statusCode, 200, interruptRes.body);
      assert.equal(interruptRes.json().stop_confirmed, false);

      // While still unsettled, starting a second turn on the same thread MUST be rejected with 409!
      const secondTurnRes = await hungApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers: hungHeaders,
        payload: { content_markdown: 'Should be blocked while stopping', autonomy_mode: 'discuss_only' },
      });
      assert.equal(secondTurnRes.statusCode, 409, secondTurnRes.body);

      // Release hung turn -> slot settles and clears cleanly!
      releaseHungTurn?.();
      await pendingTurnPromise;
      const snapAfter = await hungApp.inject({
        method: 'GET',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/snapshot`,
        headers: hungHeaders,
      });
      assert.equal(snapAfter.json().thread.thread_status, 'idle');
      assert.equal(snapAfter.json().active_run, null);
    } finally {
      releaseHungTurn?.();
      await hungApp.close();
    }
  });
});
