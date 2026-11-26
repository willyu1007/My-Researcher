import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  isAllowedLoopbackHttpAuthority,
  normalizeLoopbackHost,
} from '@paper-engineering-assistant/shared/research-lifecycle/loopback-authority';
import {
  PAPER_WORKSPACE_TOTAL_LEAF_COUNT,
  type PaperWorkspaceProjection,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import { buildApp, getBackendAppControl } from '../app.js';
import { InMemoryPaperWorkspaceRepository } from '../repositories/in-memory-paper-workspace-repository.js';
import { InMemoryWriterLeaseManager } from '../repositories/prisma/writer-lease.js';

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

describe('Paper Workspace Slice 3.1 — loopback, mixed-store, D12 status, 52-leaf projection, diffs', () => {
  it('normalizes loopback hosts across IPv4/IPv6 and rejects non-loopback hosts', () => {
    assert.deepEqual(normalizeLoopbackHost('localhost'), {
      bindHost: '127.0.0.1',
      fileKey: '127.0.0.1',
      urlHost: '127.0.0.1',
    });
    assert.deepEqual(normalizeLoopbackHost('127.0.0.1'), {
      bindHost: '127.0.0.1',
      fileKey: '127.0.0.1',
      urlHost: '127.0.0.1',
    });
    assert.deepEqual(normalizeLoopbackHost('[::1]'), {
      bindHost: '::1',
      fileKey: 'ipv6-loopback',
      urlHost: '[::1]',
    });
    assert.throws(() => normalizeLoopbackHost('0.0.0.0'), /NON_LOOPBACK_HOST_REJECTED|forbidden/i);
    assert.throws(() => normalizeLoopbackHost('192.168.1.10'), /forbidden/i);

    assert.equal(isAllowedLoopbackHttpAuthority('127.0.0.1:3000', [3000]), true);
    assert.equal(isAllowedLoopbackHttpAuthority('[::1]:3000', [3000]), true);
    assert.equal(isAllowedLoopbackHttpAuthority('attacker.example:3000', [3000]), false);
    assert.equal(isAllowedLoopbackHttpAuthority('127.0.0.1:9999', [3000]), false);
  });

  it('rejects mixed prisma/memory store configuration at startup', () => {
    const prevPw = process.env.PAPER_WORKSPACE_REPOSITORY;
    const prevTc = process.env.TITLE_CARD_REPOSITORY;
    try {
      process.env.PAPER_WORKSPACE_REPOSITORY = 'prisma';
      process.env.TITLE_CARD_REPOSITORY = 'memory';
      assert.throws(
        () => buildApp({ backgroundWorkEnabled: false }),
        (err: unknown) =>
          typeof err === 'object'
          && err !== null
          && 'errorCode' in err
          && (err as { errorCode: string }).errorCode === 'PAPER_WORKSPACE_MIXED_STORE_FORBIDDEN',
      );
    } finally {
      if (prevPw === undefined) delete process.env.PAPER_WORKSPACE_REPOSITORY;
      else process.env.PAPER_WORKSPACE_REPOSITORY = prevPw;
      if (prevTc === undefined) delete process.env.TITLE_CARD_REPOSITORY;
      else process.env.TITLE_CARD_REPOSITORY = prevTc;
    }
  });

  it('creates workspace, projects 3 phases x 16 steps x 52 leaves, enforces dir overlap, and supports D12 status lifecycle', async () => {
    const rootDir = await makeTempDir('t158-slice31-');
    const wsDirA = path.join(rootDir, 'paper-a');
    const wsDirNested = path.join(wsDirA, 'nested-child');
    const wsDirB = path.join(rootDir, 'paper-b');

    const app = buildApp({
      backgroundWorkEnabled: false,
      runtimeDir: path.join(rootDir, 'runtime'),
    });
    try {
      assert.equal(PAPER_WORKSPACE_TOTAL_LEAF_COUNT, 52);

      // 1. Create workspace
      const createRes = await app.inject({
        method: 'POST',
        url: '/paper-workspaces',
        payload: {
          display_title: '多跳检索鲁棒性研究',
          workspace_dir: wsDirA,
          brief: '探索多跳检索中的组合证据约束。',
        },
      });
      assert.equal(createRes.statusCode, 201, createRes.body);
      const created = createRes.json() as {
        workspace: { id: string; title_card_id: string; display_title: string; shelf_status: string };
        thread: { id: string; title: string };
        projection: PaperWorkspaceProjection;
      };
      assert.ok(created.workspace.title_card_id);
      assert.equal(created.projection.total_leaf_count, 52);
      assert.equal(created.projection.phases.length, 3);
      const stepCount = created.projection.phases.reduce((acc, p) => acc + p.steps.length, 0);
      assert.equal(stepCount, 16);
      assert.equal(created.projection.delete_eligibility.can_delete, true);

      // 2. Reject overlapping nested directory
      const overlapRes = await app.inject({
        method: 'POST',
        url: '/paper-workspaces',
        payload: {
          display_title: '嵌套目录冲突测试',
          workspace_dir: wsDirNested,
        },
      });
      assert.equal(overlapRes.statusCode, 409);
      assert.equal(overlapRes.json().error.code, 'WORKSPACE_DIR_OVERLAP');

      // 3. D12 rename & park syncs back to TitleCard
      const renameRes = await app.inject({
        method: 'PATCH',
        url: `/paper-workspaces/${created.workspace.id}`,
        payload: {
          display_title: '多跳检索与证据定位研究',
          shelf_status: 'parked',
        },
      });
      assert.equal(renameRes.statusCode, 200);
      assert.equal(renameRes.json().workspace.display_title, '多跳检索与证据定位研究');
      assert.equal(renameRes.json().workspace.shelf_status, 'parked');

      const cardRes = await app.inject({
        method: 'GET',
        url: `/title-cards/${created.workspace.title_card_id}`,
      });
      assert.equal(cardRes.statusCode, 200);
      assert.equal(cardRes.json().working_title, '多跳检索与证据定位研究');
      assert.equal(cardRes.json().status, 'parked');

      // 4. D12 archive-hide hides from default list but retains when include_archived=true
      const archiveRes = await app.inject({
        method: 'PATCH',
        url: `/paper-workspaces/${created.workspace.id}`,
        payload: { archived: true },
      });
      assert.equal(archiveRes.statusCode, 200);
      assert.ok(archiveRes.json().workspace.archived_at);

      const listDefault = await app.inject({ method: 'GET', url: '/paper-workspaces' });
      assert.equal(listDefault.json().items.length, 0);

      const listAll = await app.inject({
        method: 'GET',
        url: '/paper-workspaces?include_archived=true',
      });
      assert.equal(listAll.json().items.length, 1);

      // 5. D12 branch-new-direction creates fresh workspace without mutating source
      const branchRes = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${created.workspace.id}/branch-new-direction`,
        payload: {
          display_title: '新方向：证据重排稀疏化',
          workspace_dir: wsDirB,
        },
      });
      assert.equal(branchRes.statusCode, 201);
      assert.notEqual(branchRes.json().workspace.id, created.workspace.id);

      // 6. D12 guarded delete requires confirm_delete=true, then deletes cleanly
      const delNoConfirm = await app.inject({
        method: 'DELETE',
        url: `/paper-workspaces/${created.workspace.id}`,
        payload: { confirm_delete: false },
      });
      assert.equal(delNoConfirm.statusCode, 400);

      const delOk = await app.inject({
        method: 'DELETE',
        url: `/paper-workspaces/${created.workspace.id}`,
        payload: { confirm_delete: true },
      });
      assert.equal(delOk.statusCode, 200);
      assert.equal(delOk.json().deleted_workspace_id, created.workspace.id);
    } finally {
      await app.close();
    }
  });

  it('verifies baseline diff staleness, thread snapshot consistency, startup orphan scan, and lease-loss 503', async () => {
    const rootDir = await makeTempDir('t158-slice31-diff-');
    const wsDir = path.join(rootDir, 'paper-diff');
    const repo = new InMemoryPaperWorkspaceRepository();
    const lease = new InMemoryWriterLeaseManager();
    await lease.acquireOrFailFast();

    const app = buildApp({
      backgroundWorkEnabled: false,
      paperWorkspaceRepository: repo,
      writerLeaseManager: lease,
      runtimeDir: path.join(rootDir, 'runtime'),
    });
    const control = getBackendAppControl(app);

    try {
      const createRes = await app.inject({
        method: 'POST',
        url: '/paper-workspaces',
        payload: {
          display_title: '基线 Diff 与快照一致性测试',
          workspace_dir: wsDir,
        },
      });
      assert.equal(createRes.statusCode, 201);
      const { workspace, thread } = createRes.json();

      // Write a file and save a diff snapshot matching its hash
      const filePath = path.join(wsDir, 'notes.md');
      const v1 = Buffer.from('# Notes\nInitial draft\n', 'utf8');
      await fs.writeFile(filePath, v1);
      const sha1 = crypto.createHash('sha256').update(v1).digest('hex');

      await repo.createFileDiffSnapshot({
        id: 'diff_1',
        workspace_id: workspace.id,
        rel_path: 'notes.md',
        before_sha256: null,
        after_sha256: sha1,
        unified_diff_text: '+++ notes.md\n+# Notes\n+Initial draft\n',
        captured_at: new Date().toISOString(),
      });

      const diffFresh = await app.inject({
        method: 'GET',
        url: `/paper-workspaces/${workspace.id}/materials/diff?path=notes.md`,
      });
      assert.equal(diffFresh.statusCode, 200);
      assert.equal(diffFresh.json().stale_external_edit, false);

      // Externally modify disk file -> diff must report stale_external_edit: true
      await fs.writeFile(filePath, '# Notes\nModified outside app\n', 'utf8');
      const diffStale = await app.inject({
        method: 'GET',
        url: `/paper-workspaces/${workspace.id}/materials/diff?path=notes.md`,
      });
      assert.equal(diffStale.statusCode, 200);
      assert.equal(diffStale.json().stale_external_edit, true);

      // Seed an active running run + claimed command -> orphan recovery must mark ambiguous
      const now = new Date().toISOString();
      const run = await repo.createOperatorRun({
        id: 'run_orphan_1',
        workspace_id: workspace.id,
        thread_id: thread.id,
        origin_channel: 'desktop_privileged',
        provider: 'codex',
        run_status: 'running',
        now,
      });
      await repo.createCommandLedger({
        id: 'cmd_orphan_1',
        operator_run_id: run.id,
        workspace_id: workspace.id,
        thread_id: thread.id,
        action_scope: 'topic_selection.advance',
        target_source_hash: 'abc123',
        idempotency_key: 'idemp_orphan_1',
        canonical_request: { step: 1 },
        request_hash: 'req_hash_1',
        now,
      });

      const recovery = await control.paperWorkspaceService.reconcileOrphanedOnStartup();
      assert.equal(recovery.ambiguous_commands_marked, 1);
      assert.equal(recovery.interrupted_runs_marked, 1);

      const snapshotRes = await app.inject({
        method: 'GET',
        url: `/paper-workspaces/${workspace.id}/threads/${thread.id}/snapshot`,
      });
      assert.equal(snapshotRes.statusCode, 200);
      assert.equal(snapshotRes.json().ambiguous_commands.length, 1);
      assert.equal(snapshotRes.json().active_run.run_status, 'interrupted_ambiguous');

      // Lease loss must fail-closed with 503 on mutating requests while allowing GET
      lease.forceSimulateLeaseLoss('unit test simulated disconnect');
      const blockedWrite = await app.inject({
        method: 'POST',
        url: `/paper-workspaces/${workspace.id}/threads`,
        payload: { title: 'Should fail' },
      });
      assert.equal(blockedWrite.statusCode, 503);
      assert.equal(blockedWrite.json().error.code, 'WORKSPACE_WRITER_LEASE_LOST');

      const allowedRead = await app.inject({
        method: 'GET',
        url: `/paper-workspaces/${workspace.id}`,
      });
      assert.equal(allowedRead.statusCode, 200);
    } finally {
      await app.close();
    }
  });

  it('Phase 3 review hardening: global catalog, topic scope + local_path PDF, atomic overlap rollback, and concurrent turn claim', async () => {
    const rootDir = await makeTempDir('pw-batch-d-');
    const wsDirA = path.join(rootDir, 'paper-a');
    const wsDirOverlap = path.join(wsDirA, 'nested-overlap');
    const fakePdfPath = path.join(rootDir, 'sample.pdf');
    await fs.writeFile(fakePdfPath, Buffer.from('%PDF-1.4\n%fake-test-pdf\n', 'utf8'));

    const repo = new InMemoryPaperWorkspaceRepository();
    const lease = new InMemoryWriterLeaseManager();
    await lease.acquireOrFailFast();

    let releaseFirstTurn: (() => void) | null = null;
    const slowAdapter = {
      provider: 'codex' as const,
      async runTurn() {
        await new Promise<void>((resolve) => {
          releaseFirstTurn = resolve;
          setTimeout(resolve, 120);
        });
        return {
          assistant_markdown: 'Turn completed cleanly.',
          orchestrator_trace: [],
          provider_thread_id: 'thread_live_1',
          provider_turn_id: 'turn_live_1',
          pending_proposal_id: null,
          waiting_human: false,
        };
      },
      async interruptTurn() {},
    };

    const app = buildApp({
      backgroundWorkEnabled: false,
      paperWorkspaceRepository: repo,
      writerLeaseManager: lease,
      paperWorkspaceOperatorAdapter: slowAdapter,
      runtimeDir: path.join(rootDir, 'runtime'),
    });

    try {
      // 1. Workspace creation auto-binds a real literature_topic_id
      const createA = await app.inject({
        method: 'POST',
        url: '/paper-workspaces',
        payload: {
          display_title: '全局文献与快速添加测试论文',
          workspace_dir: wsDirA,
        },
      });
      assert.equal(createA.statusCode, 201);
      const { workspace: wsA, thread: threadA } = createA.json();
      assert.ok(
        typeof wsA.literature_topic_id === 'string' && wsA.literature_topic_id.startsWith('TOPIC-'),
        `expected auto-bound TOPIC-* id, got ${String(wsA.literature_topic_id)}`,
      );

      // 2. Overlapping directory creation must fail 409 and leave zero orphan TitleCards
      const beforeCards = (await app.inject({ method: 'GET', url: '/title-cards' })).json().items.length;
      const overlapRes = await app.inject({
        method: 'POST',
        url: '/paper-workspaces',
        payload: {
          display_title: '应被拒绝的重叠目录论文',
          workspace_dir: wsDirOverlap,
        },
      });
      assert.equal(overlapRes.statusCode, 409);
      const afterCards = (await app.inject({ method: 'GET', url: '/title-cards' })).json().items.length;
      assert.equal(afterCards, beforeCards, 'failed createWorkspace must not leak orphan TitleCard');

      // 3. Quick Add flow: global import -> GET /literature/catalog -> POST /topics/:topicId/literature-scope -> local_path PDF
      const importRes = await app.inject({
        method: 'POST',
        url: '/literature/collections/import',
        payload: {
          items: [
            {
              provider: 'arxiv',
              external_id: '2501.09999',
              title: 'Atomic Evidence Verification in Paper Workspaces',
              authors: ['Alice Chen', 'Bob Wu'],
              year: 2025,
              source_url: 'https://arxiv.org/abs/2501.09999',
              rights_class: 'OA',
            },
          ],
          skip_auto_advance: true,
        },
      });
      assert.equal(importRes.statusCode, 200);
      const litId = importRes.json().results[0].literature_id as string;
      assert.ok(litId);

      // Read-only global catalog must be accessible even with browser Origin header
      const catalogRes = await app.inject({
        method: 'GET',
        url: '/literature/catalog',
        headers: { origin: 'http://127.0.0.1:5173' },
      });
      assert.equal(catalogRes.statusCode, 200);
      assert.equal(catalogRes.json().total_count, 1);
      assert.equal(catalogRes.json().items[0].literature_id, litId);

      // Attach to current paper's real topic via registered /literature-scope route
      const scopeRes = await app.inject({
        method: 'POST',
        url: `/topics/${encodeURIComponent(wsA.literature_topic_id)}/literature-scope`,
        payload: {
          actions: [{ literature_id: litId, scope_status: 'in_scope', reason: 'Quick add test' }],
        },
      });
      assert.equal(scopeRes.statusCode, 200);

      const overviewRes = await app.inject({
        method: 'GET',
        url: `/literature/overview?topic_id=${encodeURIComponent(wsA.literature_topic_id)}`,
      });
      assert.equal(overviewRes.statusCode, 200);
      assert.equal(overviewRes.json().items.length, 1);
      assert.equal(overviewRes.json().items[0].literature_id, litId);

      // Attach local PDF using supported source_kind: 'local_path'
      const pdfRes = await app.inject({
        method: 'POST',
        url: `/literature/${encodeURIComponent(litId)}/content-assets`,
        payload: {
          asset_kind: 'raw_fulltext',
          source_kind: 'local_path',
          local_path: fakePdfPath,
          mime_type: 'application/pdf',
          rights_class: 'OA',
        },
      });
      assert.equal(pdfRes.statusCode, 200);
      assert.equal(pdfRes.json().item.source_kind, 'local_path');

      // 4. Concurrent turn claim must atomically reject second turn with 409 CONCURRENT_TURN_ACTIVE
      const [turn1, turn2] = await Promise.all([
        app.inject({
          method: 'POST',
          url: `/paper-workspaces/${wsA.id}/threads/${threadA.id}/turns`,
          payload: { content_markdown: 'First turn' },
        }),
        app.inject({
          method: 'POST',
          url: `/paper-workspaces/${wsA.id}/threads/${threadA.id}/turns`,
          payload: { content_markdown: 'Second racing turn' },
        }),
      ]);
      if (releaseFirstTurn) (releaseFirstTurn as () => void)();
      const statuses = [turn1.statusCode, turn2.statusCode].sort((a, b) => a - b);
      assert.deepEqual(statuses, [201, 409]);
      const conflictRes = turn1.statusCode === 409 ? turn1 : turn2;
      assert.equal(conflictRes.json().error.code, 'CONCURRENT_TURN_ACTIVE');

      // 5. N5 4-decision HTTP route accepts non-select decision schemas without 400 validation error
      const n5ParkRes = await app.inject({
        method: 'POST',
        url: '/topic-selection/v1b/research-slice-option-sets/missing_set_1/human-selection',
        payload: {
          decision: 'park',
          selected_option_id: null,
          selection_rationale: 'Parking pending new corpus',
          actor: { actor_type: 'human', actor_id: 'desktop_researcher' },
        },
      });
      assert.equal(n5ParkRes.statusCode, 404, `expected 404 NOT_FOUND (passed schema validation), got ${n5ParkRes.statusCode}: ${n5ParkRes.body}`);

      // 6. R2-P2-9: GET /literature/catalog supports server-side q filter + offset/limit pagination
      await app.inject({
        method: 'POST',
        url: '/literature/collections/import',
        payload: {
          items: [
            {
              provider: 'arxiv',
              external_id: '2501.00001',
              title: 'Pagination Alpha Retrieval',
              authors: ['Alice'],
              year: 2025,
              arxiv_id: '2501.00001',
              source_url: 'https://arxiv.org/abs/2501.00001',
              rights_class: 'OA',
            },
            {
              provider: 'crossref',
              external_id: '10.1000/pag-beta',
              title: 'Pagination Beta Alignment',
              authors: ['Bob'],
              year: 2025,
              doi: '10.1000/pag-beta',
              source_url: 'https://doi.org/10.1000/pag-beta',
              rights_class: 'OA',
            },
            {
              provider: 'manual',
              external_id: 'manual-pag-gamma',
              title: 'Pagination Gamma Verification',
              authors: ['Carol'],
              year: 2025,
              source_url: 'https://example.org/pag-gamma',
              rights_class: 'OA',
            },
          ],
          skip_auto_advance: true,
        },
      });
      const page1 = await app.inject({
        method: 'GET',
        url: '/literature/catalog?q=Pagination&limit=2&offset=0',
      });
      assert.equal(page1.statusCode, 200, page1.body);
      assert.equal(page1.json().total_count, 3);
      assert.equal(page1.json().items.length, 2);

      const page2 = await app.inject({
        method: 'GET',
        url: '/literature/catalog?q=Pagination&limit=2&offset=2',
      });
      assert.equal(page2.statusCode, 200, page2.body);
      assert.equal(page2.json().total_count, 3);
      assert.equal(page2.json().items.length, 1);
      assert.notEqual(page2.json().items[0].literature_id, page1.json().items[0].literature_id);

      // 7. R2-P1-7: PATCH /paper-workspaces/:id validates accepted_bridge_id against authoritative bridge store
      const missingBridgeRes = await app.inject({
        method: 'PATCH',
        url: `/paper-workspaces/${wsA.id}`,
        payload: { accepted_bridge_id: 'bridge_does_not_exist' },
      });
      assert.equal(missingBridgeRes.statusCode, 404, missingBridgeRes.body);
    } finally {
      await app.close();
    }
  });

  it('enforces required_thread_autonomy_modes atomically inside createCommandLedger (R49-P1-1)', async () => {
    const { InMemoryPaperWorkspaceRepository } = await import(
      '../repositories/in-memory-paper-workspace-repository.js'
    );
    const repo = new InMemoryPaperWorkspaceRepository();
    const now = new Date().toISOString();
    const ws = await repo.createWorkspace({
      id: 'pws_r49_atomic',
      display_title: 'Atomic Autonomy Guard',
      workspace_dir: '/tmp/r49-atomic-autonomy',
      lineage_kind: 'topic_card',
      title_card_id: 'tc_r49_atomic',
      shelf_status: 'active',
      default_provider: 'codex',
      default_autonomy_mode: 'stop_at_human_gates',
      now,
    });
    const th = await repo.createThread({
      id: 'pwth_r49_atomic',
      workspace_id: ws.id,
      title: 'Main',
      provider: 'codex',
      autonomy_mode: 'discuss_only',
      now,
    });
    await assert.rejects(
      () =>
        repo.createCommandLedger({
          id: 'pwcl_r49_blocked',
          operator_run_id: 'pwor_r49_1',
          workspace_id: ws.id,
          thread_id: th.id,
          action_scope: 'topic_selection.advance_single_step',
          target_source_hash: 'hash_r49',
          idempotency_key: 'auto:r49:1',
          canonical_request: {},
          request_hash: 'req_r49',
          required_thread_autonomy_modes: ['stop_at_human_gates', 'auto_safe'],
          now,
        }),
      (err: unknown) =>
        Boolean(
          err
          && typeof err === 'object'
          && 'statusCode' in err
          && (err as { statusCode: number; details?: { reason_code?: string } }).statusCode === 409
          && (err as { details?: { reason_code?: string } }).details?.reason_code
            === 'THREAD_AUTONOMY_MODE_RESTRICTED',
        ),
    );
  });

  it('guards GET /experiment-foundation/v2/provider-identity with pairing token (0 whoami on 403), keeps projection pure local-DB, and supports Phase 4 5-state auth & Axis A/B', async () => {
    const rootDir = await makeTempDir('t158-phase4-ef-');
    let whoamiCalls = 0;
    let identityMode: 'ok' | 'throw' = 'ok';
    const app = buildApp({
      backgroundWorkEnabled: false,
      runtimeDir: path.join(rootDir, 'runtime'),
      paperImplementationExperimentV2CutoverCommitted: () => true,
      experimentFoundationV2ExecutionAuthorizationEnabled: () => true,
      experimentFoundationV2HfJobsIdentityResolver: async () => {
        whoamiCalls += 1;
        if (identityMode === 'throw') {
          throw new Error('HF_UNAVAILABLE');
        }
        return { name: 'lab-researcher-org' };
      },
    });
    try {
      const control = getBackendAppControl(app);
      assert.ok(control);
      const token = control.privilegedAuth.getToken();

      // 1. Missing/invalid pairing token -> 403 BEFORE any HF whoami() probe
      const unauthRes = await app.inject({
        method: 'GET',
        url: '/experiment-foundation/v2/provider-identity',
      });
      assert.equal(unauthRes.statusCode, 403, unauthRes.body);
      assert.equal(whoamiCalls, 0);

      const wrongTokenRes = await app.inject({
        method: 'GET',
        url: '/experiment-foundation/v2/provider-identity',
        headers: { 'x-desktop-privileged-token': 'bad-token' },
      });
      assert.equal(wrongTokenRes.statusCode, 403, wrongTokenRes.body);
      assert.equal(whoamiCalls, 0);

      // 2. Valid pairing token -> verified provider_namespace without exposing token
      const okRes = await app.inject({
        method: 'GET',
        url: '/experiment-foundation/v2/provider-identity',
        headers: { 'x-desktop-privileged-token': token },
      });
      assert.equal(okRes.statusCode, 200, okRes.body);
      assert.deepEqual(okRes.json(), {
        provider: 'hf_jobs',
        verified: true,
        provider_namespace: 'lab-researcher-org',
      });
      assert.equal(whoamiCalls, 1);

      // 3. Unavailable HF identity -> verified: false, deterministic reason_code
      identityMode = 'throw';
      const unavailRes = await app.inject({
        method: 'GET',
        url: '/experiment-foundation/v2/provider-identity',
        headers: { 'x-desktop-privileged-token': token },
      });
      assert.equal(unavailRes.statusCode, 200, unavailRes.body);
      assert.deepEqual(unavailRes.json(), {
        provider: 'hf_jobs',
        verified: false,
        reason_code: 'EXECUTION_AUTHORIZATION_IDENTITY_UNAVAILABLE',
      });
      assert.equal(whoamiCalls, 2);

      // 4. Read-only native queue review preview rejects unknown run without mutating DB
      const previewMissingRes = await app.inject({
        method: 'POST',
        url: '/experiment-foundation/v2/runs/run_missing/native-queue-review-preview',
        payload: { business_idempotency_key: 'preview_key_1' },
      });
      assert.equal(previewMissingRes.statusCode, 409, previewMissingRes.body);
      assert.equal(whoamiCalls, 2);

      // 5. Paper Workspace projection never calls HF whoami() and classifies 5-state auth + Axis A/B
      const { InMemoryExperimentFoundationExecutionAuthorizationV2Repository } = await import(
        '../repositories/in-memory-experiment-foundation-execution-authorization-v2-repository.js'
      );
      const { buildExperimentAndWritingProjection } = await import(
        '../services/paper-workspace-experiment-projection.js'
      );
      const authRepo = new InMemoryExperimentFoundationExecutionAuthorizationV2Repository();
      const nowIso = new Date().toISOString();
      const futureIso = new Date(Date.now() + 3600_000).toISOString();
      const pastIso = new Date(Date.now() - 3600_000).toISOString();

      // State 1: none
      const noneProj = await buildExperimentAndWritingProjection(
        { efAuthRepo: authRepo },
        'impl_p4_test',
        [],
      );
      assert.equal(noneProj.experiment?.identity_verification_state, 'not_checked_in_projection');
      assert.equal(noneProj.experiment?.authorization_state.flow_state, 'none');

      // State 2: single_usable_pending_identity
      const issued1 = await authRepo.issue(
        {
          business_idempotency_key: 'auth_p4_1',
          implementation_project_id: 'impl_p4_test',
          provider_namespace: 'lab-researcher-org',
          spend_ceiling_micro_usd: 5_000_000,
          allowed_flavors: ['l4x1'],
          max_concurrency: 2,
          max_timeout_seconds: 3600,
          expires_at: futureIso,
        },
        nowIso,
        async () => {},
      );
      const usableProj = await buildExperimentAndWritingProjection(
        { efAuthRepo: authRepo },
        'impl_p4_test',
        [],
      );
      assert.equal(usableProj.experiment?.authorization_state.flow_state, 'single_usable_pending_identity');
      assert.equal(usableProj.experiment?.authorization_state.active_authorizations[0]?.settled_micro_usd, 0);
      assert.equal(usableProj.experiment?.authorization_state.active_authorizations[0]?.active_reserved_micro_usd, 0);

      // State 3: revoke valid auth and issue an expired auth -> single_invalid_replace
      await authRepo.revoke(
        issued1.authorization.authorization_id,
        { business_idempotency_key: 'revoke_p4_1', reason: 'test replace state' },
        nowIso,
      );
      const earlierIso = new Date(Date.now() - 7200_000).toISOString();
      const issued2 = await authRepo.issue(
        {
          business_idempotency_key: 'auth_p4_2',
          implementation_project_id: 'impl_p4_test',
          provider_namespace: 'lab-researcher-org',
          spend_ceiling_micro_usd: 2_000_000,
          allowed_flavors: ['l4x1'],
          max_concurrency: 1,
          max_timeout_seconds: 1800,
          expires_at: pastIso,
        },
        earlierIso,
        async () => {},
      );
      const replaceProj = await buildExperimentAndWritingProjection(
        { efAuthRepo: authRepo },
        'impl_p4_test',
        [],
      );
      assert.equal(replaceProj.experiment?.authorization_state.flow_state, 'single_invalid_replace');
      assert.ok(
        replaceProj.experiment?.authorization_state.active_authorizations[0]?.static_issues.includes(
          'AUTHORIZATION_EXPIRED',
        ),
      );

      // State 4: legacy/ambiguous multi-active authorizations -> ambiguous_multiple
      const ambigProj = await buildExperimentAndWritingProjection(
        {
          efAuthRepo: {
            listByImplementationProject: async () => [
              { authorization: issued1.authorization, usage: issued1.usage },
              { authorization: issued2.authorization, usage: issued2.usage },
            ],
            findByExecutionAttempt: async () => null,
            listReservationsByAuthorizationId: async () => [],
          },
        },
        'impl_p4_test',
        [],
      );
      assert.equal(ambigProj.experiment?.authorization_state.flow_state, 'ambiguous_multiple');
      assert.equal(ambigProj.experiment?.authorization_state.active_count, 2);
      assert.equal(whoamiCalls, 2);

      // P2-5: Branch ranking prefers scientific template branch over alphabetically earlier diagnostic branch
      const rankedProj = await buildExperimentAndWritingProjection(
        {
          piExperimentLineageV2Repo: {
            listProjectValidationCycles: async () => ({
              implementation_project_id: 'impl_p4_branch',
              cycles: [
                {
                  validation_cycle_id: 'vc_1',
                  lifecycle_status: 'active',
                  target_ref_type: 'validation_cycle',
                  target_ref_id: 'vc_1',
                  target_version_id: null,
                  created_at: nowIso,
                  closure: {
                    closed: false,
                    kind: null,
                    disposition: null,
                    closed_at: null,
                  },
                  branch_count: 2,
                  admitted_branch_count: 2,
                  total_run_count: 1,
                  active_real_attempt_count: 0,
                },
              ],
            }),
            findValidationCycleExperimentLineage: async () => ({
              implementation_project_id: 'impl_p4_branch',
              validation_cycle_id: 'vc_1',
              lifecycle_status: 'active',
              target_ref_type: 'validation_cycle',
              target_ref_id: 'vc_1',
              target_version_id: null,
              created_at: nowIso,
              closure: {
                closed: false,
                kind: null,
                disposition: null,
                closed_at: null,
              },
              branches: [
                {
                  branch_id: 'br_diag',
                  branch_key: 'a-diag-branch',
                  parent_branch_key: null,
                  current_admitted_revision_id: 'rev_diag',
                  current_admitted_revision_hash: 'h_diag',
                  current_admitted_revision_sequence: 1,
                  head_revision_id: 'rev_diag',
                  head_revision_sequence: 1,
                  head_run_id: null,
                  head_run_manifest_hash: null,
                  head_run: null,
                },
                {
                  branch_id: 'br_sci',
                  branch_key: 'z-sci-branch',
                  parent_branch_key: null,
                  current_admitted_revision_id: 'rev_sci',
                  current_admitted_revision_hash: 'h_sci',
                  current_admitted_revision_sequence: 2,
                  head_revision_id: 'rev_sci',
                  head_revision_sequence: 2,
                  head_run_id: null,
                  head_run_manifest_hash: null,
                  head_run: null,
                },
              ],
            }),
          },
          piExperimentSpineV2Repo: {
            findRevisionBundle: async (branchId) =>
              ({
                revision: {
                  work_order_revision: {
                    work_order_schema_version: 'v2',
                    preparation_binding: {
                      preparation_id: branchId === 'br_diag' ? 'prep_diag' : 'prep_sci',
                    },
                  },
                },
              }) as never,
          },
          experimentPreparationRepo: {
            find: async (prepId) =>
              ({
                preparation_id: prepId,
                branch_key: prepId === 'prep_diag' ? 'a-diag-branch' : 'z-sci-branch',
                confirmation_record_id: `conf_${prepId}`,
                completed_branch_id: prepId === 'prep_diag' ? 'br_diag' : 'br_sci',
                completed_revision_id: prepId === 'prep_diag' ? 'rev_diag' : 'rev_sci',
                last_error_code: null,
                accepted_at: nowIso,
                preview: {
                  preview_hash: 'p'.repeat(64),
                  source_hash: 's'.repeat(64),
                  intent: {
                    template_id:
                      prepId === 'prep_diag'
                        ? 'hf-jobs-roundtrip-diagnostic@v1'
                        : 'hf-ag-news-lora@v1',
                    execution_intent: 'prepare_only',
                    resources: {
                      execution_flavor: prepId === 'prep_diag' ? 'cpu-basic' : 'l4x1',
                      timeout_seconds: prepId === 'prep_diag' ? 600 : 3600,
                    },
                  },
                },
              }) as never,
          },
        },
        'impl_p4_branch',
        [],
      );
      assert.equal(rankedProj.experiment?.active_branch_id, 'br_sci');
      assert.equal(rankedProj.experiment?.template_id, 'hf-ag-news-lora@v1');
      assert.equal(rankedProj.experiment?.branches.length, 2);
      assert.equal(rankedProj.experiment?.branches[0]?.is_selected, true);
    } finally {
      await app.close();
    }
  });

  it('Phase 5: losslessly adopts sibling direct PaperProjects sharing one TitleCard via POST /paper-workspaces/adopt', async () => {
    const rootDir = await makeTempDir('t158-phase5-adopt-');
    const app = buildApp({
      backgroundWorkEnabled: false,
      runtimeDir: path.join(rootDir, 'runtime'),
    });
    try {
      const control = getBackendAppControl(app);
      assert.ok(control);
      const token = control.privilegedAuth.getToken();

      // Seed one TitleCard and two direct PaperProjects sharing it
      const tcRes = await app.inject({
        method: 'POST',
        url: '/title-cards',
        payload: {
          working_title: '共享选题卡的多论文直建项目',
          brief: '验证存量库多直建论文无损纳管',
        },
      });
      assert.equal(tcRes.statusCode, 201, tcRes.body);
      const titleCardId = (tcRes.json() as { title_card_id: string }).title_card_id;

      const paper1Res = await app.inject({
        method: 'POST',
        url: '/paper-projects',
        payload: {
          title_card_id: titleCardId,
          title: '直建论文 A（方法主线）',
          created_by: 'human',
          initial_context: { literature_evidence_ids: ['lit_phase5_1'] },
        },
      });
      assert.equal(paper1Res.statusCode, 201, paper1Res.body);
      const paper1Json = paper1Res.json() as { id?: string; paper_id?: string };
      const paper1Id = paper1Json.id ?? paper1Json.paper_id ?? '';
      assert.ok(paper1Id);

      const paper2Res = await app.inject({
        method: 'POST',
        url: '/paper-projects',
        payload: {
          title_card_id: titleCardId,
          title: '直建论文 B（对照延伸）',
          created_by: 'human',
          initial_context: { literature_evidence_ids: ['lit_phase5_2'] },
        },
      });
      assert.equal(paper2Res.statusCode, 201, paper2Res.body);
      const paper2Json = paper2Res.json() as { id?: string; paper_id?: string };
      const paper2Id = paper2Json.id ?? paper2Json.paper_id ?? '';
      assert.ok(paper2Id);

      // Adopt TitleCard itself + both sibling PaperProjects without collision
      const adoptTc = await app.inject({
        method: 'POST',
        url: '/paper-workspaces/adopt',
        headers: { 'x-desktop-privileged-token': token },
        payload: {
          title_card_id: titleCardId,
          workspace_dir: path.join(rootDir, 'ws-tc'),
        },
      });
      assert.equal(adoptTc.statusCode, 201, adoptTc.body);
      const wsTc = adoptTc.json() as { workspace: { id: string; lineage_kind: string }; adopted_existing: boolean };
      assert.equal(wsTc.adopted_existing, false);

      const adoptP1 = await app.inject({
        method: 'POST',
        url: '/paper-workspaces/adopt',
        headers: { 'x-desktop-privileged-token': token },
        payload: {
          title_card_id: titleCardId,
          paper_project_id: paper1Id,
          workspace_dir: path.join(rootDir, 'ws-p1'),
        },
      });
      assert.equal(adoptP1.statusCode, 201, adoptP1.body);
      const wsP1 = adoptP1.json() as { workspace: { id: string; paper_project_id: string }; adopted_existing: boolean };
      assert.equal(wsP1.adopted_existing, false);
      assert.equal(wsP1.workspace.paper_project_id, paper1Id);

      const adoptP2 = await app.inject({
        method: 'POST',
        url: '/paper-workspaces/adopt',
        headers: { 'x-desktop-privileged-token': token },
        payload: {
          title_card_id: titleCardId,
          paper_project_id: paper2Id,
          workspace_dir: path.join(rootDir, 'ws-p2'),
        },
      });
      assert.equal(adoptP2.statusCode, 201, adoptP2.body);
      const wsP2 = adoptP2.json() as { workspace: { id: string; paper_project_id: string }; adopted_existing: boolean };
      assert.equal(wsP2.adopted_existing, false);
      assert.equal(wsP2.workspace.paper_project_id, paper2Id);

      assert.notEqual(wsTc.workspace.id, wsP1.workspace.id);
      assert.notEqual(wsP1.workspace.id, wsP2.workspace.id);

      // Idempotent re-adoption returns existing workspace without creating duplicates
      const reAdoptP1 = await app.inject({
        method: 'POST',
        url: '/paper-workspaces/adopt',
        headers: { 'x-desktop-privileged-token': token },
        payload: {
          paper_project_id: paper1Id,
          workspace_dir: path.join(rootDir, 'ws-p1-ignored'),
        },
      });
      assert.equal(reAdoptP1.statusCode, 200, reAdoptP1.body);
      assert.equal(reAdoptP1.json().adopted_existing, true);
      assert.equal(reAdoptP1.json().workspace.id, wsP1.workspace.id);
    } finally {
      await app.close();
    }
  });
});
