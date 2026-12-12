import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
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
  releasePathReservation,
  reservePathInProtocol,
  verifyWindowsPrivateSddl,
} from '@paper-engineering-assistant/shared/research-lifecycle/n7-protected-access-guard';
import { buildApp, getBackendAppControl } from '../app.js';
import {
  DESKTOP_PRIVILEGED_TOKEN_HEADER,
  DesktopPrivilegedAuthManager,
} from '../services/desktop-privileged-auth.js';
import {
  CodexWorkspaceOperatorAdapter,
  readGuardedOperatorContextFile,
  validateBrokerAdvanceRequest,
  type CodexWorkspaceCliRunner,
} from '../services/paper-workspace-operator-adapter.js';
import { InMemoryPaperWorkspaceRepository } from '../repositories/in-memory-paper-workspace-repository.js';
import { InMemoryLiteratureRepository } from '../repositories/in-memory-literature-repository.js';
import { LiteratureFlowArtifactRuntime } from '../services/literature-flow/literature-flow-artifact-runtime.js';
import { LiteratureGrobidFulltextParser } from '../services/literature-flow/literature-grobid-fulltext-parser.js';
import {
  buildLiteratureDoiResolverUrl,
  normalizeLiteratureDoi,
} from '../services/literature-work-identity.js';
import { PaperWorkspaceProjectionService } from '../services/paper-workspace-projection-service.js';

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

describe('Paper Workspace Security, N7 Guard, Broker & Pipeline Core Guarantees', () => {
  it('blocks N7 paths/hardlinks/symlinks/static-roots, isolates repo secrets, bounds reads, and fails closed on permissive Windows ACLs', async () => {
    const root = await makeTempDir('t158-n7-guard-');
    const journalPath = path.join(root, 'n7-journal.jsonl');
    const secretFile = path.join(root, 'heldout-confirmation.json');
    const hardlinkAlias = path.join(root, 'innocent-copy.json');
    const normalFile = path.join(root, 'normal.txt');
    const symlinkToNormal = path.join(root, 'link-normal.txt');
    const repoRoot = path.join(root, 'repo');

    await fs.mkdir(path.join(repoRoot, 'env', '.secrets-store'), { recursive: true });
    await fs.mkdir(path.join(repoRoot, 'secrets'), { recursive: true });
    await fs.writeFile(secretFile, '{"score": 0.99}\n', 'utf8');
    await fs.writeFile(normalFile, 'hello workspace\n', 'utf8');
    await fs.writeFile(path.join(repoRoot, 'AGENTS.md'), '# Repo Rules\n', 'utf8');
    await fs.writeFile(path.join(repoRoot, 'env', '.secrets-store', 'local.env'), 'OPENAI_API_KEY=sk-secret\n', 'utf8');
    await fs.writeFile(path.join(repoRoot, 'secrets', 'api.key'), 'private-key\n', 'utf8');
    await fs.writeFile(path.join(repoRoot, 'unlisted-root.txt'), 'not allowlisted\n', 'utf8');
    await fs.link(secretFile, hardlinkAlias);
    await fs.symlink(normalFile, symlinkToNormal);

    const testRuntimeDir = path.join(root, 'runtime');
    const reg = await registerN7ProtectedIdentity(secretFile, {
      journalPath,
      runtimeDir: testRuntimeDir,
      staticRoots: [repoRoot],
    });
    assert.ok(reg && reg.fileId);

    // Direct path, hardlink inode alias, symlink, and snapshot revalidation drift
    await assert.rejects(
      () => readUnprotectedFile(secretFile, { journalPath, runtimeDir: testRuntimeDir }),
      (err: unknown) =>
        err instanceof N7ProtectedAccessError && err.code === 'N7_PROTECTED_PATH_ACCESS_DENIED',
    );
    await assert.rejects(
      () => readUnprotectedFile(hardlinkAlias, { journalPath, runtimeDir: testRuntimeDir }),
      (err: unknown) =>
        err instanceof N7ProtectedAccessError && err.code === 'N7_PROTECTED_PATH_ACCESS_DENIED',
    );
    await assert.rejects(
      () => readUnprotectedFile(symlinkToNormal, { journalPath, runtimeDir: testRuntimeDir }),
      (err: unknown) =>
        err instanceof N7ProtectedAccessError && err.code === 'N7_SYMLINK_REJECTED',
    );
    await assert.rejects(
      () =>
        readUnprotectedFileWithInputRevalidation(
          normalFile,
          [{ canonicalPath: hardlinkAlias, fileId: reg.fileId! }],
          { journalPath, runtimeDir: testRuntimeDir },
        ),
      (err: unknown) =>
        err instanceof N7ProtectedAccessError && err.code === 'N7_PROTECTED_PATH_ACCESS_DENIED',
    );

    const normalRead = await readUnprotectedFileWithIdentity(normalFile, {
      journalPath,
      runtimeDir: testRuntimeDir,
    });
    assert.equal(normalRead.content.toString('utf8'), 'hello workspace\n');

    // Static root containment & cross-process path reservation overlap
    assert.throws(
      () => assertPathOutsideStaticRoots(path.join(repoRoot, 'runtime'), [repoRoot]),
      (err: unknown) =>
        err instanceof N7ProtectedAccessError
        && err.code === 'N7_MANAGED_PATH_IN_STATIC_SERVING_ROOT',
    );
    const wsA = path.join(root, 'ws-a');
    await fs.mkdir(wsA, { recursive: true });
    await reservePathInProtocol(
      { ownerId: 'ws_1', kind: 'workspace_dir', path: wsA },
      { runtimeDir: testRuntimeDir },
    );
    await assert.rejects(
      () =>
        reservePathInProtocol(
          { ownerId: 'ws_2', kind: 'workspace_dir', path: path.join(wsA, 'nested') },
          { runtimeDir: testRuntimeDir },
        ),
      (err: unknown) =>
        err instanceof N7ProtectedAccessError && err.code === 'N7_PATH_RESERVATION_CONFLICT',
    );
    await releasePathReservation('ws_1', 'workspace_dir', { runtimeDir: testRuntimeDir });

    // Product repo secret isolation & bounded workspace context reads
    const okRepoRead = await readGuardedOperatorContextFile('product_repo', 'AGENTS.md', {
      workspaceDir: wsA,
      productRepoRoot: repoRoot,
    });
    assert.equal(okRepoRead.ok, true);
    for (const blockedPath of ['env/.secrets-store/local.env', 'secrets/api.key', 'unlisted-root.txt']) {
      const blocked = await readGuardedOperatorContextFile('product_repo', blockedPath, {
        workspaceDir: wsA,
        productRepoRoot: repoRoot,
      });
      assert.equal(blocked.ok, false, `Expected product_repo read of "${blockedPath}" to be denied`);
    }

    const largeFilePath = path.join(wsA, 'large.txt');
    await fs.writeFile(largeFilePath, 'A'.repeat(40 * 1024), 'utf8');
    const guardedContext = await readGuardedOperatorContextFile('paper_workspace', 'large.txt', {
      workspaceDir: wsA,
      productRepoRoot: repoRoot,
    });
    assert.equal(guardedContext.ok, true);
    if (guardedContext.ok) {
      assert.equal(guardedContext.truncated, true);
      assert.equal(Buffer.byteLength(guardedContext.content, 'utf8'), 24 * 1024);
    }

    // Windows SDDL ACL verifier + fail-closed pairing token publication before writing bytes
    const userSid = 'S-1-5-21-100-200-300-1001';
    assert.equal(verifyWindowsPrivateSddl(`D:PAI(A;OICI;FA;;;${userSid})`, userSid).ok, true);
    assert.equal(verifyWindowsPrivateSddl(`D:AI(A;OICI;FA;;;${userSid})`, userSid).ok, false);
    const permissive = verifyWindowsPrivateSddl(
      `D:P(A;OICI;FA;;;${userSid})(A;OICI;RX;;;BU)(A;;FR;;;WD)`,
      userSid,
    );
    assert.equal(permissive.ok, false);
    assert.ok(permissive.extraneousPrincipals.includes('S-1-5-32-545'));

    const winBadRoot = path.join(root, 'win-bad-data-root');
    const badAuthMgr = new DesktopPrivilegedAuthManager({
      env: { PAPER_ENGINEER_LOCAL_DATA_ROOT: winBadRoot },
      privateAclOptions: {
        platform: 'win32',
        execFileSync: (cmd, args) => {
          if (cmd === 'whoami') return `"DESKTOP\\\\user","${userSid}"\r\n`;
          if (cmd === 'icacls' && args[1] === '/save' && args[2]) {
            const content = Buffer.concat([
              Buffer.from([0xff, 0xfe]),
              Buffer.from(`${args[0]}\r\nD:P(A;OICI;FA;;;${userSid})(A;OICI;RX;;;BU)\r\n`, 'utf16le'),
            ]);
            fsSync.writeFileSync(args[2], content);
            return '';
          }
          return '';
        },
      },
    });
    await assert.rejects(
      () => badAuthMgr.publishForListener('127.0.0.1', 39991),
      (err: unknown) => err instanceof N7ProtectedAccessError && err.code === 'WINDOWS_ACL_VERIFICATION_FAILED',
    );
    const badRuntimeEntries = await fs.readdir(path.join(winBadRoot, 'runtime')).catch(() => []);
    assert.equal(badRuntimeEntries.filter((f) => f.endsWith('.token')).length, 0);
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

  it('enforces Fastify DNS-rebinding Host check, browser-write block, audited GET whitelist, browser_fallback isolation, and privileged BibTeX/CSV import', async () => {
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
      runtimeDir: path.join(root, 'runtime'),
      loopbackSecurityGuardEnabled: true,
      loopbackBoundPort: 3000,
      devServerPort: 5173,
      privilegedAuthManager: authManager,
      paperWorkspaceOperatorAdapter: new CodexWorkspaceOperatorAdapter({
        codexCliRunner: scriptedCodexRunner,
      }),
    });

    try {
      // 1. DNS-rebinding Host rejected; browser POST & non-whitelisted GET blocked
      assert.equal(
        (await app.inject({ method: 'GET', url: '/paper-workspaces', headers: { host: 'attacker.example:3000' } })).statusCode,
        403,
      );
      assert.equal(
        (await app.inject({
          method: 'POST',
          url: '/title-cards',
          headers: { host: '127.0.0.1:3000', origin: 'http://127.0.0.1:5173', 'sec-fetch-site': 'same-origin' },
          payload: { working_title: 'Evil', brief: 'Evil' },
        })).statusCode,
        403,
      );
      assert.equal(
        (await app.inject({
          method: 'GET',
          url: '/literature/lit_abc/content-processing',
          headers: { host: '127.0.0.1:3000', 'sec-fetch-site': 'none', 'sec-fetch-mode': 'navigate' },
        })).statusCode,
        403,
      );

      // 2. Trusted desktop create + audited browser GET + clamped browser fallback turn
      const createRes = await app.inject({
        method: 'POST',
        url: '/paper-workspaces',
        headers: {
          host: '127.0.0.1:3000',
          [DESKTOP_PRIVILEGED_TOKEN_HEADER]: authManager.getToken(),
        },
        payload: { display_title: '安全边界测试论文', workspace_dir: wsDir },
      });
      assert.equal(createRes.statusCode, 201, createRes.body);
      const { workspace, thread } = createRes.json();

      assert.equal(
        (await app.inject({
          method: 'GET',
          url: `/paper-workspaces/${workspace.id}/projection`,
          headers: { host: '127.0.0.1:3000', origin: 'http://127.0.0.1:5173', 'sec-fetch-site': 'same-origin' },
        })).statusCode,
        200,
      );

      const fallbackTurn = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers: { host: '127.0.0.1:3000', origin: 'http://127.0.0.1:5173', 'sec-fetch-site': 'same-origin' },
        payload: { content_markdown: '起草 notes/blocked.md', autonomy_mode: 'stop_at_human_gates' },
      });
      assert.equal(fallbackTurn.statusCode, 201, fallbackTurn.body);
      assert.equal(fallbackTurn.json().clamped_autonomy_mode, 'discuss_only');
      assert.equal(fallbackTurn.json().pending_proposal_id, null);

      assert.equal(
        (await app.inject({
          method: 'POST',
          url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
          headers: { host: '127.0.0.1:3000', origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
          payload: { content_markdown: 'hi' },
        })).statusCode,
        403,
      );

      // 3. Desktop-privileged turn creates proposal; approval requires token & writes atomically + SSE event
      const desktopTurn = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers: {
          host: '127.0.0.1:3000',
          [DESKTOP_PRIVILEGED_TOKEN_HEADER]: authManager.getToken(),
        },
        payload: { content_markdown: '起草 notes/outline.md', autonomy_mode: 'stop_at_human_gates' },
      });
      assert.equal(desktopTurn.statusCode, 201, desktopTurn.body);
      const proposalId = desktopTurn.json().pending_proposal_id as string;
      assert.ok(proposalId);

      assert.equal(
        (await app.inject({
          method: 'POST',
          url: `/paper-workspaces/${workspace.id}/proposals/${proposalId}/approve`,
          headers: { host: '127.0.0.1:3000' },
          payload: {},
        })).statusCode,
        403,
      );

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
      assert.ok((await fs.readFile(path.join(wsDir, 'notes/outline.md'), 'utf8')).includes('安全边界测试论文'));

      const sseRes = await app.inject({
        method: 'GET',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/events?after_seq=0&once=1`,
        headers: { host: '127.0.0.1:3000' },
      });
      assert.equal(sseRes.statusCode, 200);
      assert.ok(sseRes.body.includes('event: workspace_file_written'));

      // 4. Privileged BibTeX & multiline quoted CSV import parsers require token
      const bibFile = path.join(root, 'sample.bib');
      await fs.writeFile(
        bibFile,
        '@article{smith2025, title={Robust {Multi-Hop} Retrieval}, author={Alice Smith and Bob Lee}, year={2025}, doi={10.1000/test}}\n',
        'utf8',
      );
      assert.equal(
        (await app.inject({
          method: 'POST',
          url: '/paper-workspaces/literature-intake/parse-import-file',
          headers: { host: '127.0.0.1:3000' },
          payload: { file_path: bibFile },
        })).statusCode,
        403,
      );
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
      assert.deepEqual(authBib.json().items[0].authors, ['Alice Smith', 'Bob Lee']);

      const csvFile = path.join(root, 'multiline.csv');
      await fs.writeFile(
        csvFile,
        'title,authors,year,doi\n"Line 1\nLine 2 Title","Alice Smith; Bob Lee",2025,10.1000/csv-multi\n',
        'utf8',
      );
      const authCsv = await app.inject({
        method: 'POST',
        url: '/paper-workspaces/literature-intake/parse-import-file',
        headers: {
          host: '127.0.0.1:3000',
          [DESKTOP_PRIVILEGED_TOKEN_HEADER]: authManager.getToken(),
        },
        payload: { file_path: csvFile },
      });
      assert.equal(authCsv.statusCode, 200);
      assert.equal(authCsv.json().items.length, 1);
      assert.equal(authCsv.json().items[0].doi, '10.1000/csv-multi');
    } finally {
      await app.close();
      await assert.rejects(() => fs.access(tokenFile));
    }
  });

  it('never exempts HUMAN_DECISION_BOUNDARY_REACHED on workflow_continuing proposal approval and blocks cross-channel interrupt', async () => {
    const root = await makeTempDir('t158-envelope-');
    const wsDir = path.join(root, 'paper-env');
    const repo = new InMemoryPaperWorkspaceRepository();
    let evalCalls = 0;

    const app = buildApp({
      backgroundWorkEnabled: false,
      runtimeDir: path.join(root, 'runtime'),
      paperWorkspaceRepository: repo,
      evaluateContinuationEnvelope: async ({ attempt }) => {
        evalCalls += 1;
        if (attempt === 0) return { decision: 'refresh_envelope', blockers: ['ENVELOPE_STALE'] };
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
      assert.equal(evalCalls, 2);
      assert.equal((await repo.findPendingProposalById(prop.id))?.status, 'pending');

      await repo.createOperatorRun({
        id: 'run_priv_active',
        workspace_id: workspace.id,
        thread_id: thread.id,
        origin_channel: 'desktop_privileged',
        provider: 'codex',
        run_status: 'running',
        now,
      });
      assert.equal(
        (await app.inject({
          method: 'POST',
          url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/interrupt`,
        })).statusCode,
        403,
      );
    } finally {
      await app.close();
    }
  });

  it('fails closed without Codex CLI, claims concurrent turns atomically, deduplicates client_submission_id, reconciles native claims, avoids orphan title cards, and honors registrationSeq', async () => {
    const root = await makeTempDir('t158-batch-ab-');
    const wsDir = path.join(root, 'paper-ab');
    const wsOverlapDir = path.join(wsDir, 'child');

    // 1. Unconfigured Codex operator fails closed (503) & overlap leaves zero orphan TitleCards
    const unconfiguredApp = buildApp({
      backgroundWorkEnabled: false,
      runtimeDir: path.join(root, 'runtime'),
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
      assert.ok(workspace.literature_topic_id && workspace.literature_topic_id.startsWith('TOPIC-'));

      const turnRes = await unconfiguredApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers: { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: unconfiguredControl.privilegedAuth.getToken() },
        payload: { content_markdown: '帮我推进选题', autonomy_mode: 'stop_at_human_gates' },
      });
      assert.equal(turnRes.statusCode, 503, turnRes.body);
      assert.equal(turnRes.json().error.code, 'CODEX_OPERATOR_NOT_CONFIGURED');

      assert.equal(
        (await unconfiguredApp.inject({
          method: 'POST',
          url: '/paper-workspaces/native-codex-claims/nonexistent_claim_id/reconcile',
          headers: { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: unconfiguredControl.privilegedAuth.getToken() },
          payload: { disposition: 'mark_failed_recoverable', rationale: 'Unsupported disposition.' },
        })).statusCode,
        400,
      );
      assert.equal(
        (await unconfiguredApp.inject({
          method: 'POST',
          url: '/paper-workspaces/native-codex-claims/nonexistent_claim_id/reconcile',
          headers: { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: unconfiguredControl.privilegedAuth.getToken() },
          payload: { disposition: 'mark_failed_terminal', rationale: 'Verified absent in logs.' },
        })).statusCode,
        404,
      );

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

    // 2. Concurrent turn claim atomicity & idempotent client_submission_id dedup
    let releaseFirstTurn: (() => void) | null = null;
    const firstTurnGate = new Promise<void>((resolve) => {
      releaseFirstTurn = resolve;
    });
    let runnerCalls = 0;
    const slowCodexRunner: CodexWorkspaceCliRunner = {
      async run() {
        runnerCalls += 1;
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
    const raceApp = buildApp({
      backgroundWorkEnabled: false,
      runtimeDir: path.join(root, 'runtime'),
      paperWorkspaceOperatorAdapter: new CodexWorkspaceOperatorAdapter({
        codexCliRunner: slowCodexRunner,
      }),
    });
    const raceControl = getBackendAppControl(raceApp);
    try {
      const created = await raceApp.inject({
        method: 'POST',
        url: '/paper-workspaces',
        payload: { display_title: '并发占用测试', workspace_dir: path.join(root, 'paper-race') },
      });
      const { workspace, thread } = created.json();
      const headers = { [DESKTOP_PRIVILEGED_TOKEN_HEADER]: raceControl.privilegedAuth.getToken() };
      const p1 = raceApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers,
        payload: {
          content_markdown: 'Turn 1',
          autonomy_mode: 'stop_at_human_gates',
          client_submission_id: 'sub_idem_1',
        },
      });
      const p2 = raceApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers,
        payload: { content_markdown: 'Turn 2', autonomy_mode: 'stop_at_human_gates' },
      });
      setTimeout(() => releaseFirstTurn?.(), 30);
      const [r1, r2] = await Promise.all([p1, p2]);
      assert.deepEqual([r1.statusCode, r2.statusCode].sort(), [201, 409]);
      const winnerBody = (r1.statusCode === 201 ? r1 : r2).json();

      // Replay with exact same client_submission_id returns existing turn without re-invoking Codex CLI
      const callsBeforeReplay = runnerCalls;
      const replay = await raceApp.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/turns`,
        headers,
        payload: {
          content_markdown: 'Turn 1',
          autonomy_mode: 'stop_at_human_gates',
          client_submission_id: 'sub_idem_1',
        },
      });
      assert.equal(replay.statusCode, 201, replay.body);
      assert.equal(runnerCalls, callsBeforeReplay);
      assert.equal(replay.json().run.id, winnerBody.run.id);
      assert.equal(replay.json().user_message_id, winnerBody.user_message_id);
    } finally {
      await raceApp.close();
    }

    // 3. Fail-closed delete eligibility on read error
    const failClosedProjection = new PaperWorkspaceProjectionService({
      workspaceRepo: new InMemoryPaperWorkspaceRepository(),
      titleCardReader: {
        async getTitleCard() {
          throw new Error('DB read error');
        },
      },
    });
    const elig = await failClosedProjection.evaluateDeleteEligibility({
      id: 'pw_fc_1',
      display_title: 'Fail Closed Check',
      workspace_dir: '/tmp/fc',
      shelf_status: 'active',
      lineage_kind: 'topic_card',
      title_card_id: 'tc_1',
      literature_topic_id: null,
      accepted_bridge_id: null,
      paper_project_id: null,
      implementation_project_id: null,
      adopted_waiting_workflow_run_id: null,
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      last_active_thread_id: null,
      archived_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    assert.equal(elig.can_delete, false);
    assert.ok(elig.blocked_reason_codes.includes('DELETE_ELIGIBILITY_UNVERIFIED'));

    // 4. registrationSeq selects authoritative fulltext over older asset with newer updatedAt
    const litRepo = new InMemoryLiteratureRepository();
    const oldFile = path.join(root, 'old.txt');
    const newFile = path.join(root, 'new.txt');
    const oldContent = 'OLD FULLTEXT BODY CONTENT FOR TESTING';
    const newContent = 'NEW AUTHORITATIVE FULLTEXT BODY CONTENT';
    await fs.writeFile(oldFile, oldContent, 'utf8');
    await fs.writeFile(newFile, newContent, 'utf8');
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
      checksum: crypto.createHash('sha256').update(oldContent, 'utf8').digest('hex'),
      mimeType: 'text/plain',
      byteSize: Buffer.byteLength(oldContent, 'utf8'),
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
      checksum: crypto.createHash('sha256').update(newContent, 'utf8').digest('hex'),
      mimeType: 'text/plain',
      byteSize: Buffer.byteLength(newContent, 'utf8'),
      rightsClass: 'OA',
      status: 'registered',
      metadata: {},
      createdAt: nowIso,
      updatedAt: nowIso,
    })).record;
    assert.ok(BigInt(secondAsset.registrationSeq!) > BigInt(firstAsset.registrationSeq!));
    await litRepo.upsertContentAsset({ ...firstAsset, status: 'ready', updatedAt: '2099-01-01T00:00:00.000Z' });
    const runtime = new LiteratureFlowArtifactRuntime(litRepo, {
      refreshPipelineState: async () =>
        (await litRepo.findPipelineStateByLiteratureId(lit.id)) ?? {
          id: 'ps_1',
          literatureId: lit.id,
          citationComplete: true,
          abstractReady: true,
          keyContentReady: false,
          dedupStatus: 'unique',
          updatedAt: nowIso,
        },
    });
    const prep = await runtime.ensureFulltextPreprocessed(lit);
    assert.equal(prep.ready, true);
    if (prep.ready) assert.equal(prep.sourceAssetId, secondAsset.id);
  });

  it('preserves GROBID teiHeader abstract sections and keeps DOI ?/# normalization idempotent without double encoding', () => {
    const grobidParser = new LiteratureGrobidFulltextParser();
    const teiXml = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <profileDesc>
      <abstract><p>This study introduces evidence-grounded retrieval verification for CS papers.</p></abstract>
    </profileDesc>
  </teiHeader>
  <text>
    <body>
      <div><head>Introduction</head><p>Scientific claim checking faces grounding challenges.</p></div>
    </body>
  </text>
</TEI>`;
    const parsedTei = grobidParser.parseTei(teiXml);
    const abstractSection = parsedTei.sections.find((s) => /\babstract\b/i.test(s.title));
    assert.ok(abstractSection);
    assert.ok(
      parsedTei.paragraphs.some(
        (p) => p.sectionId === abstractSection.sectionId && p.text.includes('evidence-grounded retrieval verification'),
      ),
    );
    assert.ok(parsedTei.sections.some((s) => s.title === 'Introduction'));

    assert.equal(normalizeLiteratureDoi('https://doi.org/10.1000/abc%3Fpart1?utm_source=x#top'), '10.1000/abc?part1');
    assert.equal(normalizeLiteratureDoi('10.1000/abc?part1'), '10.1000/abc?part1');
    assert.equal(normalizeLiteratureDoi('https://doi.org/10.1000/abc%23v2#sec-2'), '10.1000/abc#v2');
    assert.equal(buildLiteratureDoiResolverUrl('https://doi.org/10.1000/abc%3Fpart1?utm_source=x'), 'https://doi.org/10.1000/abc%3Fpart1');
    assert.equal(buildLiteratureDoiResolverUrl('10.1000/abc#v2'), 'https://doi.org/10.1000/abc%23v2');
  });

  it('never invokes Codex CLI when AbortSignal is already aborted before turn execution', async () => {
    let calls = 0;
    const adapter = new CodexWorkspaceOperatorAdapter({
      codexCliRunner: {
        async run() {
          calls += 1;
          throw new Error('Must not be called when signal is pre-aborted');
        },
      },
    });
    const ac = new AbortController();
    ac.abort();
    await assert.rejects(() =>
      adapter.runTurn({
        run_id: 'run_aborted_1',
        workspace: {
          id: 'pw_aborted',
          display_title: 'Aborted Test',
          workspace_dir: os.tmpdir(),
          shelf_status: 'active',
          lineage_kind: 'topic_card',
          title_card_id: 'tc_aborted',
          literature_topic_id: null,
          accepted_bridge_id: null,
          paper_project_id: null,
          implementation_project_id: null,
          adopted_waiting_workflow_run_id: null,
          default_provider: 'codex',
          default_autonomy_mode: 'stop_at_human_gates',
          last_active_thread_id: null,
          archived_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        thread_id: 'pwt_aborted',
        user_message: 'hello',
        autonomy_mode: 'discuss_only',
        projection: {
          workspace_id: 'pw_aborted',
          lineage_kind: 'topic_card',
          shelf_status: 'active',
          current_phase: 'topic_selection',
          current_stage_label: '选题',
          status_badge: '就绪',
          next_stop_label: '继续',
          active_gate: {
            gate_kind: 'none',
            label: '无',
            checkpoint_id: null,
            workflow_run_id: null,
            option_set_id: null,
            requires_rematerialize: false,
            allowed_actions: [],
            summary: '',
          },
          alerts: [],
          delete_eligibility: { can_delete: true, recommended_action: 'delete', blocked_reason_codes: [] },
          total_leaf_count: 52,
          completed_leaf_count: 0,
          phases: [],
        },
        signal: ac.signal,
        emitTrace: async () => {},
        emitTextDelta: async () => {},
        proposeAction: async () => 'prop_unused',
      }),
    );
    assert.equal(calls, 0);
  });

  it('revalidates snapshot inputs concurrently under large N7 reservation registries without lock timeout while still enforcing path overlap', async () => {
    const root = await makeTempDir('t160-n7-reval-scale-');
    const rtDir = path.join(root, 'runtime');
    const snapDir = path.join(root, 'snapshot');
    const srcDir = path.join(root, 'src');
    const secretDir = path.join(root, 'protected');
    await fs.mkdir(rtDir, { recursive: true });
    await fs.mkdir(snapDir, { recursive: true });
    await fs.mkdir(srcDir, { recursive: true });
    await fs.mkdir(secretDir, { recursive: true });

    const htmlFile = path.join(snapDir, 'index.html');
    const jsFile = path.join(snapDir, 'index.js');
    const cssFile = path.join(snapDir, 'index.css');
    await fs.writeFile(htmlFile, '<!doctype html>', 'utf8');
    await fs.writeFile(jsFile, 'console.log(1);', 'utf8');
    await fs.writeFile(cssFile, 'body{color:#111}', 'utf8');

    const protectedFile = path.join(secretDir, 'heldout.json');
    await fs.writeFile(protectedFile, '{"secret":true}\n', 'utf8');

    const historicalEntries = Array.from({ length: 1000 }, (_, i) => ({
      ownerId: `n7_identity:${path.join(root, 'deleted-runs', `run-${i}`, 'heldout.json')}`,
      kind: 'n7_protected',
      canonicalPath: path.join(root, 'deleted-runs', `run-${i}`, 'heldout.json'),
      fileId: `999999:${100000 + i}`,
      updatedAt: '2026-11-24T00:00:00.000Z',
    }));
    historicalEntries.push({
      ownerId: `n7_identity:${protectedFile}`,
      kind: 'n7_protected',
      canonicalPath: await fs.realpath(protectedFile),
      fileId: '999999:999999',
      updatedAt: '2026-12-12T00:00:00.000Z',
    });
    await fs.writeFile(
      path.join(rtDir, 'path-reservations.json'),
      JSON.stringify({ version: 1, entries: historicalEntries }, null, 2),
      'utf8',
    );

    const safeInputs = Array.from({ length: 200 }, (_, i) => ({
      canonicalPath: path.join(srcDir, `module-${i}.ts`),
      fileId: `888888:${i}`,
    }));
    // Sibling prefix sharing basename prefix with protected file must NOT false-positive.
    safeInputs.push({
      canonicalPath: `${protectedFile}-sibling`,
      fileId: '888888:9999',
    });

    const t0 = performance.now();
    const results = await Promise.all(
      [htmlFile, jsFile, cssFile].map((asset) =>
        readUnprotectedFileWithInputRevalidation(asset, safeInputs, {
          runtimeDir: rtDir,
          lockTimeoutMs: 2500,
        }),
      ),
    );
    const elapsedMs = performance.now() - t0;
    assert.equal(results.length, 3);
    assert.equal(results[2]!.content.toString('utf8'), 'body{color:#111}');
    assert.ok(elapsedMs < 2000, `Expected concurrent revalidation < 2000ms, got ${elapsedMs.toFixed(1)}ms`);

    // Exact match, ancestor directory, and descendant path must still be denied.
    for (const overlappingInputPath of [
      protectedFile,
      secretDir,
      path.join(protectedFile, 'child'),
    ]) {
      await assert.rejects(
        () =>
          readUnprotectedFileWithInputRevalidation(
            cssFile,
            [...safeInputs, { canonicalPath: overlappingInputPath, fileId: '777777:1' }],
            { runtimeDir: rtDir },
          ),
        (err: unknown) =>
          err instanceof N7ProtectedAccessError && err.code === 'N7_PROTECTED_PATH_ACCESS_DENIED',
      );
    }
  });
});
